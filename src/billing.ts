import { accountBuyerInvoices } from "./buyer-invoices.js";
import { invalid } from "./errors.js";
import { accountPaymentMethods } from "./payment-methods.js";
import { accountPlanChanges, accountSeatChanges } from "./plan-changes.js";
import { accountPlanCheckouts } from "./plan-checkouts.js";
import { accountPlans, privatePlans } from "./plans.js";
import { accountPurchases } from "./purchases.js";
import { accountRenewalChanges } from "./renewal-changes.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	BillingSummary,
	CustomerSession,
	Entitlements,
	FeatureBalance,
	InvoicePage,
} from "./types.js";
import {
	identifier,
	knownKeys,
	nullableString,
	numeric,
	object,
	protocol,
	segment,
	string,
	timestamp,
} from "./validation.js";

const sessionId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const refresh = /^qsr_[\w-]{43}$/u;
function grant(value: unknown, expected?: string): CustomerSession {
	if (
		!object(value) ||
		!string(value.sessionId) ||
		!sessionId.test(value.sessionId) ||
		(expected !== undefined && expected !== value.sessionId) ||
		!string(value.accessToken) ||
		!/^qsa_[\w-]{43}$/u.test(value.accessToken) ||
		!string(value.refreshToken) ||
		!refresh.test(value.refreshToken) ||
		!timestamp(value.accessExpiresAt) ||
		!timestamp(value.expiresAt) ||
		Date.parse(value.accessExpiresAt) > Date.parse(value.expiresAt)
	)
		protocol();
	return {
		sessionId: value.sessionId,
		accessToken: value.accessToken,
		refreshToken: value.refreshToken,
		accessExpiresAt: value.accessExpiresAt,
		expiresAt: value.expiresAt,
	};
}
function sessionPath(base: string, id: string) {
	if (!string(id) || !sessionId.test(id)) invalid("Expected a customer session ID");
	return `${base}/${id}`;
}
function date(value: unknown) {
	return value === null || timestamp(value);
}
function available(item: Record<string, unknown>) {
	return (
		string(item.featureKey) &&
		string(item.unit) &&
		numeric(item.held) &&
		(item.unlimited === true
			? item.available === null
			: item.unlimited === undefined && numeric(item.available))
	);
}
function summary(value: unknown, account: string): BillingSummary {
	if (
		!object(value) ||
		value.billingAccountId !== account ||
		value.schemaVersion !== 1 ||
		typeof value.customerExists !== "boolean" ||
		!timestamp(value.generatedAt) ||
		!Array.isArray(value.subscriptions) ||
		!value.subscriptions.every(
			(x) =>
				object(x) &&
				string(x.id) &&
				string(x.status) &&
				string(x.provider) &&
				nullableString(x.planKey) &&
				date(x.currentPeriodStart) &&
				date(x.currentPeriodEnd) &&
				typeof x.cancelAtPeriodEnd === "boolean",
		) ||
		!Array.isArray(value.balances) ||
		!value.balances.every((x) => object(x) && available(x) && date(x.expiresAt)) ||
		!Array.isArray(value.usage) ||
		!value.usage.every(
			(x) =>
				object(x) &&
				string(x.featureKey) &&
				string(x.unit) &&
				numeric(x.quantity) &&
				timestamp(x.windowStart) &&
				timestamp(x.windowEnd),
		) ||
		!Array.isArray(value.recentInvoices) ||
		!value.recentInvoices.every(invoice)
	)
		protocol();
	return value as unknown as BillingSummary;
}
function invoice(item: unknown) {
	return (
		object(item) &&
		string(item.id) &&
		string(item.externalInvoiceId) &&
		string(item.status) &&
		Number.isSafeInteger(item.amountPaidMinor) &&
		string(item.currency) &&
		timestamp(item.createdAt) &&
		date(item.paidAt)
	);
}
function balance(value: unknown, feature: string): FeatureBalance {
	if (
		!object(value) ||
		value.featureKey !== feature ||
		!available(value) ||
		!Number.isInteger(value.scale) ||
		!numeric(value.consumed) ||
		!(value.unlimited === true ? value.granted === null : numeric(value.granted)) ||
		!Array.isArray(value.breakdown) ||
		!value.breakdown.every(
			(x) =>
				object(x) &&
				string(x.allocationId) &&
				nullableString(x.entityId) &&
				string(x.sourceKind) &&
				string(x.sourceKey) &&
				numeric(x.quantity) &&
				numeric(x.reversed) &&
				numeric(x.consumed) &&
				numeric(x.held) &&
				numeric(x.available) &&
				date(x.expiresAt) &&
				timestamp(x.createdAt),
		)
	)
		protocol();
	return value as unknown as FeatureBalance;
}
export function billing(
	transport: Transport,
	account: string,
	path: string,
): Pick<
	AccountHandle,
	| "planChanges"
	| "seatChanges"
	| "paymentMethods"
	| "purchases"
	| "renewalChanges"
	| "planCheckouts"
	| "plans"
	| "sessions"
	| "billingSummary"
	| "entitlements"
	| "invoices"
	| "balances"
> {
	const base = `${path}/customer-sessions`;
	return {
		plans: accountPlans(transport, path),
		paymentMethods: accountPaymentMethods(transport, path),
		purchases: accountPurchases(transport, path),
		renewalChanges: accountRenewalChanges(transport, path),
		planChanges: accountPlanChanges(transport, path),
		seatChanges: accountSeatChanges(transport, path),
		planCheckouts: accountPlanCheckouts(transport, path),
		sessions: {
			async create(input, options) {
				knownKeys(input, ["origin", "entityId", "includePrivatePlans"]);
				const includePrivatePlans = privatePlans(input.includePrivatePlans);
				if (includePrivatePlans && input.entityId !== undefined)
					invalid("Private plans require an account session");
				const origin = identifier(input.origin, "origin", 2048);
				if (
					!URL.canParse(origin) ||
					origin.includes("*") ||
					!origin.startsWith("https://") ||
					new URL(origin).origin !== origin
				)
					invalid("Expected an exact HTTPS origin");
				const entityId =
					input.entityId === undefined ? undefined : identifier(input.entityId, "entityId");
				return transport.send(
					{
						path: base,
						method: "POST",
						body: { origin, entityId, includePrivatePlans },
						singleUse: true,
						validate: (value) => grant(value),
					},
					options,
				);
			},
			async refresh(id, refreshToken, options) {
				if (!string(refreshToken) || !refresh.test(refreshToken))
					invalid("Expected a refresh token");
				return transport.send(
					{
						path: `${sessionPath(base, id)}/refresh`,
						method: "POST",
						body: { refreshToken },
						singleUse: true,
						validate: (value) => {
							const next = grant(value, id);
							if (next.refreshToken === refreshToken) protocol();
							return next;
						},
					},
					options,
				);
			},
			async revoke(id, options) {
				return transport.send(
					{
						path: sessionPath(base, id),
						method: "DELETE",
						validate(value) {
							if (!object(value) || value.revoked !== true) protocol();
							return { revoked: true as const };
						},
					},
					options,
				);
			},
		},
		billingSummary: (options) =>
			transport.send(
				{ path: `${path}/billing-summary`, validate: (value) => summary(value, account) },
				options,
			),
		entitlements: (options) =>
			transport.send(
				{
					path: `${path}/entitlements`,
					validate(value): Entitlements {
						if (
							!object(value) ||
							value.billingAccountId !== account ||
							!timestamp(value.generatedAt) ||
							!Array.isArray(value.entitlements) ||
							!value.entitlements.every(
								(x) =>
									object(x) &&
									string(x.key) &&
									typeof x.active === "boolean" &&
									date(x.expiresAt) &&
									object(x.metadata),
							)
						)
							protocol();
						return value as unknown as Entitlements;
					},
				},
				options,
			),
		balances: {
			async get(key, options) {
				const feature = identifier(key, "featureKey", 120);
				return transport.send(
					{
						path: `${path}/balances/${segment(feature)}`,
						validate: (value) => balance(value, feature),
					},
					options,
				);
			},
		},
		invoices: {
			selfService: accountBuyerInvoices(transport, path),
			async list(input = {}, options) {
				knownKeys(input, ["limit", "cursor", "status"]);
				const limit = input.limit ?? 25;
				if (!Number.isInteger(limit) || limit < 1 || limit > 100)
					invalid("Expected invoice limit from 1 to 100");
				const query = new URLSearchParams({ limit: String(limit) });
				if (input.cursor !== undefined)
					query.set("cursor", identifier(input.cursor, "cursor", 4096));
				if (input.status !== undefined) {
					if (!["draft", "open", "paid", "uncollectible", "void"].includes(input.status))
						invalid("Invalid invoice status");
					query.set("status", input.status);
				}
				return transport.send(
					{
						path: `${path}/invoices?${query}`,
						envelope: true,
						validate(value): InvoicePage {
							if (
								!object(value) ||
								!object(value.pagination) ||
								!nullableString(value.pagination.nextCursor) ||
								!Array.isArray(value.data) ||
								value.data.length > limit ||
								!value.data.every(
									(x) =>
										invoice(x) &&
										(input.status === undefined || input.status === x.status) &&
										string(x.kind) &&
										nullableString(x.number) &&
										[x.totalMinor, x.amountDueMinor].every(
											(n) => n === null || Number.isSafeInteger(n),
										),
								)
							)
								protocol();
							return { items: value.data, nextCursor: value.pagination.nextCursor };
						},
					},
					options,
				);
			},
		},
	};
}
