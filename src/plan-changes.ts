import { buyer } from "./plan-checkouts.js";
import { validatedSelection } from "./plans.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type { AccountHandle, PlanChange, RequestOptions } from "./types.js";
import {
	identifier,
	knownKeys,
	object,
	protocol,
	segment,
	string,
	timestamp,
} from "./validation.js";

const positive = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
function receipt(value: unknown, expected?: string, resume = false): PlanChange {
	if (
		!object(value) ||
		!string(value.id) ||
		!value.id ||
		value.id !== value.quoteId ||
		(expected ? value.id !== expected || value.status === "quoted" : false) ||
		!string(value.planKey) ||
		!string(value.sourcePlanKey) ||
		!positive(value.version) ||
		!positive(value.sourceVersion) ||
		!object(value.quantities) ||
		!Object.values(value.quantities).every(positive) ||
		!string(value.currency) ||
		!/^[A-Z]{3}$/u.test(value.currency) ||
		!string(value.interval) ||
		!positive(value.intervalCount) ||
		!positive(value.recurringMinor) ||
		!Number.isSafeInteger(value.dueNowMinor) ||
		Number(value.dueNowMinor) < 0 ||
		!Number.isSafeInteger(value.prorationMinor) ||
		!timestamp(value.expiresAt) ||
		!timestamp(value.effectiveAt) ||
		!timestamp(value.renewalAt) ||
		value.allowanceEffect !== "reset_plan_keep_purchases" ||
		![
			"quoted",
			"processing",
			"payment_required",
			"scheduled",
			"applied",
			"expired",
			"cancelled",
			"failed",
			"requires_review",
		].includes(String(value.status)) ||
		(value.action === "upgrade"
			? value.effectiveMode !== "immediate"
			: value.action !== "downgrade" ||
				value.effectiveMode !== "period_end" ||
				value.dueNowMinor !== 0 ||
				value.prorationMinor !== 0 ||
				value.effectiveAt !== value.renewalAt) ||
		typeof value.canResume !== "boolean" ||
		typeof value.canUndo !== "boolean" ||
		(value.canResume && (value.status !== "payment_required" || value.action !== "upgrade")) ||
		(value.canUndo && (value.status !== "scheduled" || value.action !== "downgrade")) ||
		(value.url !== null &&
			(!resume ||
				!value.canResume ||
				!string(value.url) ||
				!/^https:\/\/invoice\.stripe\.com\//u.test(value.url)))
	)
		protocol();
	return value as unknown as PlanChange;
}
export function accountPlanChanges(
	transport: Transport,
	account: string,
): AccountHandle["planChanges"] {
	const base = `${account}/plan-changes`;
	function byId(
		id: string,
		actor: string,
		action: "get" | "resume" | "undo",
		options?: RequestOptions,
		key?: string,
	) {
		return transport.send(
			{
				path: `${base}/${segment(id)}${action === "get" ? "" : `/${action}`}`,
				method: action === "get" ? "GET" : "POST",
				actor: buyer(actor),
				singleUse: action === "resume",
				...(action === "undo" ? { idempotencyKey: operationIdentifier(key ?? "") } : {}),
				validate: (v) => receipt(v, id, action === "resume"),
			},
			options,
		);
	}
	return Object.freeze<AccountHandle["planChanges"]>({
		preview(input, actor, options) {
			knownKeys(input, ["planKey", "version", "quantities", "currency", "includePrivatePlans"]);
			const body = validatedSelection(input);
			return transport.send(
				{
					path: `${base}/preview`,
					method: "POST",
					body,
					actor: buyer(actor),
					singleUse: true,
					validate: (v) => {
						const r = receipt(v);
						if (
							r.status !== "quoted" ||
							r.planKey !== body.planKey ||
							r.version !== body.version ||
							Object.keys(body.quantities ?? {}).length !== Object.keys(r.quantities).length ||
							Object.entries(r.quantities).some(([k, n]) => body.quantities?.[k] !== n)
						)
							protocol();
						return r;
					},
				},
				options,
			);
		},
		confirm(quoteId, actor, key, options) {
			return transport.send(
				{
					path: base,
					method: "POST",
					body: { quoteId: identifier(quoteId, "quoteId") },
					actor: buyer(actor),
					idempotencyKey: operationIdentifier(key),
					validate: (v) => receipt(v, quoteId),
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
						if (
							!["payment_required", "scheduled", "processing", "requires_review"].includes(r.status)
						)
							protocol();
						return r;
					},
				},
				options,
			);
		},
		get: (id, actor, options) => byId(id, actor, "get", options),
		resume: (id, actor, options) => byId(id, actor, "resume", options),
		undo: (id, actor, key, options) => byId(id, actor, "undo", options, key),
	});
}
