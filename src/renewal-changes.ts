import { invalid } from "./errors.js";
import { buyer } from "./plan-checkouts.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type { AccountHandle, RenewalChange, RenewalOption } from "./types.js";
import {
	identifier,
	knownKeys,
	object,
	protocol,
	segment,
	string,
	timestamp,
} from "./validation.js";

function checkSubscription(v: unknown): asserts v is Record<string, unknown> {
	if (
		!object(v) ||
		!string(v.subscriptionId) ||
		!v.subscriptionId ||
		!string(v.planKey) ||
		!v.planKey ||
		!Number.isSafeInteger(v.version) ||
		Number(v.version) < 1 ||
		(v.action !== "cancel" && v.action !== "resume") ||
		(v.kind !== "base" && v.kind !== "addon") ||
		(v.postpaidUsageSettlesAt !== null && !timestamp(v.postpaidUsageSettlesAt))
	)
		protocol();
}

function option(v: unknown) {
	checkSubscription(v);
	if (
		(v.periodEnd !== null && !timestamp(v.periodEnd)) ||
		(v.blockedReason !== null && !string(v.blockedReason)) ||
		(v.periodEnd === null && !v.blockedReason)
	)
		protocol();
	return v as RenewalOption;
}

function receipt(v: unknown, expected?: string): RenewalChange {
	checkSubscription(v);
	if (
		!string(v.id) ||
		!v.id ||
		v.quoteId !== v.id ||
		!timestamp(v.expiresAt) ||
		!timestamp(v.periodEnd) ||
		!string(v.status) ||
		!["quoted", "processing", "requires_review", "applied", "failed"].includes(v.status) ||
		(expected !== undefined && (v.id !== expected || v.status === "quoted")) ||
		v.keepsGrantedAllocations !== true ||
		v.accessEndsAt !== (v.action === "cancel" ? v.periodEnd : null)
	)
		protocol();
	return v as RenewalChange;
}

export function accountRenewalChanges(
	transport: Transport,
	account: string,
): AccountHandle["renewalChanges"] {
	const base = `${account}/renewal-changes`;
	return Object.freeze<AccountHandle["renewalChanges"]>({
		list(actor, options) {
			return transport.send(
				{
					path: base,
					actor: buyer(actor),
					validate: (v) => {
						if (!Array.isArray(v)) protocol();
						return v.map(option);
					},
				},
				options,
			);
		},
		preview(input, actor, options) {
			knownKeys(input, ["subscriptionId", "action"]);
			const { action } = input;
			if (action !== "cancel" && action !== "resume") invalid("Expected cancel or resume");
			const subscriptionId = identifier(input.subscriptionId, "subscriptionId").toLowerCase();
			return transport.send(
				{
					path: `${base}/preview`,
					method: "POST",
					actor: buyer(actor),
					singleUse: true,
					body: { subscriptionId, action },
					validate: (v) => {
						const r = receipt(v);
						if (r.status !== "quoted" || r.action !== action || r.subscriptionId !== subscriptionId)
							protocol();
						return r;
					},
				},
				options,
			);
		},
		confirm(quoteId, actor, key, options) {
			const expected = identifier(quoteId, "quoteId").toLowerCase();
			return transport.send(
				{
					path: base,
					method: "POST",
					body: { quoteId: expected },
					actor: buyer(actor),
					idempotencyKey: operationIdentifier(key),
					validate: (v) => receipt(v, expected),
				},
				options,
			);
		},
		current(actor, options) {
			return transport.send(
				{
					path: `${base}/current`,
					actor: buyer(actor),
					validate: (v) => {
						if (v === null) return null;
						const r = receipt(v);
						if (r.status !== "processing" && r.status !== "requires_review") protocol();
						return r;
					},
				},
				options,
			);
		},
		get(id, actor, options) {
			const expected = identifier(id, "id").toLowerCase();
			return transport.send(
				{
					path: `${base}/${segment(expected)}`,
					actor: buyer(actor),
					validate: (v) => receipt(v, expected),
				},
				options,
			);
		},
	});
}
