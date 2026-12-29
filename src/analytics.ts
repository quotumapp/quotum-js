import { invalid } from "./errors.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	UsageEventPage,
	UsageEventsInput,
	UsageSeriesInput,
	UsageSeriesPage,
} from "./types.js";
import {
	dimensionBody,
	identifier,
	knownKeys,
	nullableString,
	numeric,
	object,
	protocol,
	string,
	timestamp,
} from "./validation.js";

const operations = ["consume", "track", "confirm", "correction"];
function query(input: UsageSeriesInput & UsageEventsInput, series: boolean) {
	knownKeys(input as unknown, [
		"from",
		"to",
		"featureKey",
		"walletFeatureKey",
		"entityId",
		"accountOnly",
		"dimensions",
		"limit",
		"cursor",
		...(series ? ["interval", "groupBy"] : ["operation"]),
	]);
	const limit = input.limit ?? (series ? 100 : 25);
	if (!Number.isInteger(limit) || limit < 1 || limit > 200)
		invalid("Expected a limit from 1 to 200");
	if (
		input.accountOnly !== undefined &&
		(input.accountOnly !== true || input.entityId !== undefined)
	)
		invalid("Choose accountOnly or entityId");
	if (
		input.groupBy !== undefined &&
		(typeof input.groupBy !== "string" ||
			!/^(entity|dimension\.[a-zA-Z][a-zA-Z0-9_.-]{0,63})$/u.test(input.groupBy))
	)
		invalid("Invalid grouping");
	if (
		(input.groupBy?.startsWith("dimension.") || input.dimensions !== undefined) &&
		!input.featureKey
	)
		invalid("Pricing dimensions require a featureKey");
	if (input.operation !== undefined && !operations.includes(input.operation))
		invalid("Invalid operation");
	if (input.interval !== undefined && !["hour", "day", "week", "month"].includes(input.interval))
		invalid("Invalid interval");
	const params = new URLSearchParams({ limit: String(limit) });
	for (const key of [
		"featureKey",
		"walletFeatureKey",
		"entityId",
		"cursor",
		"operation",
		"groupBy",
		"interval",
	] as const) {
		const value = input[key];
		if (value !== undefined) params.set(key, identifier(value, key, key === "cursor" ? 4096 : 200));
	}
	for (const key of ["from", "to"] as const) {
		const value = input[key];
		if (value !== undefined) {
			if (!timestamp(value)) invalid("Invalid usage timestamp");
			params.set(key, value);
		}
	}
	if (input.accountOnly) params.set("accountOnly", "true");
	if (input.dimensions !== undefined) {
		const d = input.dimensions;
		if (!object(d) || !Object.keys(d).length) invalid("Expected pricing filters");
		// Null selects records on which a dimension was missing.
		const entries = Object.entries(d);
		dimensionBody(Object.fromEntries(entries.map(([k, v]) => [k, v === null ? false : v])));
		params.set("dimensions", JSON.stringify(Object.fromEntries(entries)));
	}
	return { params, limit };
}
const scalar = (v: unknown) => string(v) || typeof v === "boolean" || Number.isSafeInteger(v);
function values(v: unknown) {
	return (
		object(v) &&
		string(v.featureKey) &&
		string(v.featureUnit) &&
		numeric(v.quantity) &&
		numeric(v.walletQuantity) &&
		(v.walletFeatureKey === undefined || string(v.walletFeatureKey)) &&
		(v.walletUnit === undefined || string(v.walletUnit))
	);
}
export function analytics(transport: Transport, path: string): AccountHandle["usage"] {
	return {
		async series(input = {}, options) {
			const { params, limit } = query(input, true);
			const interval = params.get("interval") ?? "day";
			const grouped = params.has("groupBy");
			return transport.send(
				{
					path: `${path}/usage/series?${params}`,
					envelope: true,
					validate(value): UsageSeriesPage {
						if (
							!object(value) ||
							!object(value.meta) ||
							!timestamp(value.meta.from) ||
							!timestamp(value.meta.to) ||
							value.meta.interval !== interval ||
							!nullableString(value.meta.nextCursor) ||
							(value.meta.retainedFrom !== undefined && !timestamp(value.meta.retainedFrom)) ||
							!Array.isArray(value.data) ||
							value.data.length > limit ||
							!value.data.every(
								(v) =>
									values(v) &&
									timestamp(v.periodStart) &&
									Number.isSafeInteger(v.eventCount) &&
									v.eventCount >= 0 &&
									(grouped
										? v.groupValue === null || scalar(v.groupValue)
										: v.groupValue === undefined),
							)
						)
							protocol();
						return { ...value.meta, items: value.data } as UsageSeriesPage;
					},
				},
				options,
			);
		},
		async listEvents(input = {}, options) {
			const { params, limit } = query(input, false);
			return transport.send(
				{
					path: `${path}/usage/events?${params}`,
					envelope: true,
					validate(value): UsageEventPage {
						if (
							!object(value) ||
							!object(value.pagination) ||
							!nullableString(value.pagination.nextCursor) ||
							!Array.isArray(value.data) ||
							value.data.length > limit ||
							!value.data.every(
								(v) =>
									values(v) &&
									string(v.id) &&
									timestamp(v.recordedAt) &&
									timestamp(v.effectiveAt) &&
									(v.occurredAt === null || timestamp(v.occurredAt)) &&
									nullableString(v.entityId) &&
									nullableString(v.filterKey) &&
									object(v.metadata) &&
									operations.includes(v.operation) &&
									(v.dimensions === undefined ||
										(object(v.dimensions) && Object.values(v.dimensions).every(scalar))),
							)
						)
							protocol();
						return { items: value.data, nextCursor: value.pagination.nextCursor };
					},
				},
				options,
			);
		},
	};
}
