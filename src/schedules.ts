import { invalid } from "./errors.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	CommercialInput,
	Operator,
	ScheduleOperation,
	SubscriptionSchedule,
} from "./types.js";
import {
	identifier,
	knownKeys,
	object,
	protocol,
	segment,
	string,
	timestamp,
} from "./validation.js";

const uuid = (v: unknown): v is string =>
	string(v) && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
function id(v: string) {
	if (!uuid(v)) invalid("Expected a schedule or operation UUID");
	return v.toLowerCase();
}
function quote(v: unknown) {
	if (
		!object(v) ||
		!["set", "release", "end"].includes(String(v.action)) ||
		!["base", "addon"].includes(String(v.planKind)) ||
		!string(v.currency) ||
		!Array.isArray(v.phases) ||
		v.phases.length > 10 ||
		(v.action === "set") !== v.phases.length > 0
	)
		protocol();
	for (const p of v.phases) {
		if (
			!object(p) ||
			!string(p.planKey) ||
			!string(p.planVersionId) ||
			!(p.startsAt === "now" || timestamp(p.startsAt)) ||
			!(p.endsAt === null || timestamp(p.endsAt)) ||
			!(p.recurringMinor === null || Number.isSafeInteger(p.recurringMinor)) ||
			!Array.isArray(p.items) ||
			!p.items.length
		)
			protocol();
	}
}
export function validateSchedulePreview(
	intent: CommercialInput["intent"],
	v: Record<string, unknown>,
) {
	if (intent.kind !== "subscription_schedule" && intent.kind !== "subscription_composite") return;
	if (
		v.action !== intent.kind ||
		!Array.isArray(v.schedules) ||
		v.schedules.length !== (intent.kind === "subscription_schedule" ? 1 : intent.changes.length)
	)
		protocol();
	v.schedules.forEach(quote);
}
export function validateReceipt(v: Record<string, unknown>) {
	if (
		v.kind !== "subscription_schedule" ||
		!uuid(v.operationId) ||
		!Array.isArray(v.scheduleIds) ||
		!v.scheduleIds.length ||
		v.scheduleIds.length > 10 ||
		!v.scheduleIds.every(uuid) ||
		new Set(v.scheduleIds).size !== v.scheduleIds.length ||
		!["applied", "pending", "partial", "failed", "requires_review"].includes(String(v.status))
	)
		protocol();
	return v.scheduleIds;
}
function record(v: unknown): SubscriptionSchedule {
	if (
		!object(v) ||
		!uuid(v.scheduleId) ||
		!uuid(v.operationId) ||
		!timestamp(v.updatedAt) ||
		!Number.isInteger(v.step) ||
		![
			"pending",
			"processing",
			"scheduled",
			"active",
			"completed",
			"released",
			"cancelled",
			"failed",
			"requires_review",
		].includes(String(v.status))
	)
		protocol();
	quote(v);
	return v as unknown as SubscriptionSchedule;
}
function operation(v: unknown, key: string): ScheduleOperation {
	if (!object(v) || v.operationId !== key || !Array.isArray(v.steps)) protocol();
	const ids = validateReceipt(v);
	if (ids.length !== v.steps.length) protocol();
	for (const [index, item] of v.steps.entries()) {
		const s = record(item);
		if (s.operationId !== key || s.scheduleId !== ids[index] || s.step !== index) protocol();
	}
	return v as unknown as ScheduleOperation;
}
export function schedules(transport: Transport, base: string): AccountHandle["schedules"] {
	const path = `${base}/subscription-schedules`;
	return Object.freeze<AccountHandle["schedules"]>({
		async list(input = {}, options) {
			knownKeys(input, ["limit", "cursor"]);
			const limit = input.limit ?? (input.cursor === undefined ? undefined : 10);
			const query = new URLSearchParams();
			if (limit !== undefined) {
				if (!Number.isInteger(limit) || limit < 1 || limit > 25)
					invalid("limit must be between 1 and 25");
				query.set("limit", String(limit));
			}
			if (input.cursor !== undefined) query.set("cursor", id(input.cursor));
			return transport.send(
				{
					path: limit === undefined ? path : `${path}?${query}`,
					validate(value) {
						if (!object(value) || !Array.isArray(value.schedules)) protocol();
						const schedules = value.schedules.map(record);
						if (limit === undefined) return { schedules };
						if (schedules.length > limit || (value.nextCursor !== null && !uuid(value.nextCursor)))
							protocol();
						return { schedules, nextCursor: value.nextCursor };
					},
				},
				options,
			);
		},
		async get(scheduleId, options) {
			const key = id(scheduleId);
			return transport.send(
				{
					path: `${path}/${key}`,
					validate(value) {
						const s = record(value);
						if (s.scheduleId !== key) protocol();
						return s;
					},
				},
				options,
			);
		},
		async operation(operationId, options) {
			const key = id(operationId);
			return transport.send(
				{ path: `${base}/schedule-operations/${key}`, validate: (value) => operation(value, key) },
				options,
			);
		},
	});
}
export function operatorSchedules(
	transport: Transport,
	operator: { key: string; actor: string },
	account: string,
): ReturnType<Operator["account"]> {
	const base = `/v1/admin/billing-accounts/${segment(identifier(account, "billingAccountId"))}`;
	return Object.freeze({
		schedules: Object.freeze<ReturnType<Operator["account"]>["schedules"]>({
			async retry(operationId, key, options) {
				const op = id(operationId);
				return transport.send(
					{
						path: `${base}/schedule-operations/${op}/retry`,
						method: "POST",
						operator,
						idempotencyKey: operationIdentifier(key),
						validate: (value) => operation(value, op),
					},
					options,
				);
			},
		}),
	});
}
