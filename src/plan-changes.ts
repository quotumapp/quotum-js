import { invalid } from "./errors.js";
import { buyer } from "./plan-checkouts.js";
import { validatedSelection } from "./plans.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type { AccountHandle, PlanChange, RequestOptions, SeatChange, SeatOption } from "./types.js";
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
function changeReceipt(value: unknown, expected?: string, resume = false, seat = false) {
	const increase = seat ? "increase" : "upgrade",
		decrease = seat ? "decrease" : "downgrade";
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
		value.allowanceEffect !== (seat ? "preserve" : "reset_plan_keep_purchases") ||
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
		(value.action === increase
			? value.effectiveMode !== "immediate"
			: value.action !== decrease ||
				value.effectiveMode !== "period_end" ||
				value.dueNowMinor !== 0 ||
				value.prorationMinor !== 0 ||
				value.effectiveAt !== value.renewalAt) ||
		typeof value.canResume !== "boolean" ||
		typeof value.canUndo !== "boolean" ||
		(value.canResume && (value.status !== "payment_required" || value.action !== increase)) ||
		(value.canUndo && (value.status !== "scheduled" || value.action !== decrease)) ||
		(value.url !== null &&
			(!resume ||
				!value.canResume ||
				!string(value.url) ||
				!/^https:\/\/invoice\.stripe\.com\//u.test(value.url)))
	)
		protocol();
	if (
		seat &&
		(value.sourcePlanKey !== value.planKey ||
			value.sourceVersion !== value.version ||
			!string(value.featureKey) ||
			!value.featureKey ||
			!positive(value.quantity) ||
			!positive(value.previousQuantity) ||
			value.quantities[value.featureKey] !== value.quantity ||
			!Number.isSafeInteger(value.assigned) ||
			Number(value.assigned) < 0 ||
			Number(value.assigned) > Number(value.quantity) ||
			(value.action === increase
				? Number(value.quantity) <= Number(value.previousQuantity)
				: Number(value.quantity) >= Number(value.previousQuantity)))
	)
		protocol();
	return value;
}
function seatOption(v: unknown): SeatOption {
	if (
		!object(v) ||
		!string(v.featureKey) ||
		!v.featureKey ||
		!string(v.planKey) ||
		!v.planKey ||
		!positive(v.version) ||
		!positive(v.quantity) ||
		!positive(v.minimumQuantity) ||
		(v.maximumQuantity !== null &&
			(!positive(v.maximumQuantity) || Number(v.maximumQuantity) < Number(v.quantity))) ||
		!Number.isSafeInteger(v.assigned) ||
		Number(v.assigned) < 0 ||
		Number(v.assigned) > Number(v.minimumQuantity) ||
		!positive(v.unitAmountMinor) ||
		!string(v.currency) ||
		!/^[A-Z]{3}$/u.test(v.currency) ||
		!string(v.interval) ||
		!positive(v.intervalCount) ||
		!timestamp(v.renewalAt) ||
		(v.blockedReason !== null && !string(v.blockedReason))
	)
		protocol();
	return v as SeatOption;
}
const planReceipt = (v: unknown, id?: string, resume?: boolean) =>
	changeReceipt(v, id, resume) as PlanChange;
const seatReceipt = (v: unknown, id?: string, resume?: boolean) =>
	changeReceipt(v, id, resume, true) as SeatChange;

function actions<T extends PlanChange | SeatChange>(
	transport: Transport,
	base: string,
	receipt: (v: unknown, id?: string, resume?: boolean) => T,
): {
	confirm: (id: string, actor: string, key: string, options?: RequestOptions) => Promise<T>;
	current: (actor: string, options?: RequestOptions) => Promise<T | null>;
	get: (id: string, actor: string, options?: RequestOptions) => Promise<T>;
	resume: (id: string, actor: string, options?: RequestOptions) => Promise<T>;
	undo: (id: string, actor: string, key: string, options?: RequestOptions) => Promise<T>;
} {
	function byId(
		id: string,
		actor: string,
		action: "get" | "resume" | "undo",
		options?: RequestOptions,
		key?: string,
	) {
		const expected = identifier(id, "id").toLowerCase();
		return transport.send(
			{
				path: `${base}/${segment(expected)}${action === "get" ? "" : `/${action}`}`,
				method: action === "get" ? "GET" : "POST",
				actor: buyer(actor),
				singleUse: action === "resume",
				...(action === "undo" ? { idempotencyKey: operationIdentifier(key ?? "") } : {}),
				validate: (v) => receipt(v, expected, action === "resume"),
			},
			options,
		);
	}
	return {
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
	};
}

export function accountPlanChanges(
	transport: Transport,
	account: string,
): AccountHandle["planChanges"] {
	const base = `${account}/plan-changes`;
	return Object.freeze<AccountHandle["planChanges"]>({
		...actions(transport, base, planReceipt),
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
						const r = planReceipt(v);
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
	});
}

export function accountSeatChanges(
	transport: Transport,
	account: string,
): AccountHandle["seatChanges"] {
	const base = `${account}/seat-changes`;
	return Object.freeze<AccountHandle["seatChanges"]>({
		...actions(transport, base, seatReceipt),
		list(actor, options) {
			return transport.send(
				{
					path: base,
					actor: buyer(actor),
					validate(v) {
						if (!Array.isArray(v)) protocol();
						return v.map(seatOption);
					},
				},
				options,
			);
		},
		preview(input, actor, options) {
			knownKeys(input, ["featureKey", "quantity"]);
			const featureKey = identifier(input.featureKey, "featureKey"),
				quantity = input.quantity;
			if (!positive(quantity) || quantity > 1_000_000)
				invalid("Expected a positive seat quantity up to 1000000");
			return transport.send(
				{
					path: `${base}/preview`,
					method: "POST",
					body: { featureKey, quantity },
					actor: buyer(actor),
					singleUse: true,
					validate(v) {
						const q = seatReceipt(v);
						if (q.status !== "quoted" || q.featureKey !== featureKey || q.quantity !== quantity)
							protocol();
						return q;
					},
				},
				options,
			);
		},
	});
}
