import { invalid } from "./errors.js";
import { buyer, hostedLink } from "./plan-checkouts.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	Purchase,
	PurchaseOffer,
	PurchaseQuote,
	RequestOptions,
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
	string(v) &&
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(v);
function purchaseId(v: unknown) {
	if (!uuid(v)) invalid("Expected a purchase UUID");
	return v.toLowerCase();
}
function currencyCode(v: unknown) {
	if (v === undefined) return;
	if (!string(v) || !/^[a-z]{3}$/iu.test(v)) invalid("Expected a three-letter currency");
	return v.toUpperCase();
}
const positive = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0;
const cadence = (v: unknown) =>
	string(v) && ["day", "week", "month", "quarter", "semi_annual", "year"].includes(v);
function offer(v: unknown, currency?: string) {
	if (
		!object(v) ||
		!string(v.key) ||
		!v.key ||
		!positive(v.version) ||
		!string(v.name) ||
		!v.name ||
		!string(v.currency) ||
		!/^[A-Z]{3}$/u.test(v.currency) ||
		(currency && v.currency !== currency) ||
		!positive(v.unitAmountMinor)
	)
		protocol();
	if (v.kind === "addon") {
		if (!cadence(v.interval) || !positive(v.intervalCount) || v.credits !== null) protocol();
	} else if (v.kind === "credit_pack") {
		const c = v.credits;
		if (
			v.interval !== null ||
			v.intervalCount !== null ||
			!object(c) ||
			!string(c.featureKey) ||
			!c.featureKey ||
			!string(c.quantity) ||
			!/^\d{1,19}(?:\.\d{1,9})?$/u.test(c.quantity) ||
			!/[1-9]/u.test(c.quantity) ||
			!positive(c.expiryIntervalCount) ||
			(c.expiresAfterSeconds !== null && !positive(c.expiresAfterSeconds)) ||
			(c.expiryInterval === null
				? c.expiryIntervalCount !== 1
				: c.expiresAfterSeconds !== null ||
					!(cadence(c.expiryInterval) || c.expiryInterval === "hour"))
		)
			protocol();
	} else protocol();
	return v as PurchaseOffer;
}
function receipt(v: unknown, expected?: string, allowLink = false) {
	if (
		!object(v) ||
		!uuid(v.id) ||
		(expected && v.id !== expected) ||
		!timestamp(v.expiresAt) ||
		!string(v.status) ||
		![
			"creating",
			"open",
			"processing",
			"activated",
			"expired",
			"failed",
			"requires_review",
		].includes(v.status) ||
		typeof v.canResume !== "boolean" ||
		(v.canResume && v.status !== "open") ||
		(v.url !== null && (!allowLink || !v.canResume || !string(v.url) || !hostedLink(v.url)))
	)
		protocol();
	offer(v.offer);
	return v as Purchase;
}

export function accountPurchases(
	transport: Transport,
	account: string,
): AccountHandle["purchases"] {
	const base = `${account}/purchases`;
	function byId(action: "" | "resume" | "expire") {
		return (id: string, actor: string, options?: RequestOptions) => {
			const expected = purchaseId(id);
			return transport.send(
				{
					path: `${base}/${segment(expected)}${action ? `/${action}` : ""}`,
					method: action ? "POST" : "GET",
					actor: buyer(actor),
					singleUse: !!action,
					validate: (v) => receipt(v, expected, action === "resume"),
				},
				options,
			);
		};
	}
	return Object.freeze<AccountHandle["purchases"]>({
		list(actor, filters = {}, options) {
			knownKeys(filters, ["currency"]);
			const currency = currencyCode(filters.currency);
			return transport.send(
				{
					path: currency ? `${base}?currency=${currency}` : base,
					actor: buyer(actor),
					validate: (v) => {
						if (!Array.isArray(v)) protocol();
						return v.map((item) => offer(item, currency));
					},
				},
				options,
			);
		},
		preview(input, actor, options) {
			knownKeys(input, ["kind", "key", "version", "currency"]);
			const { kind, version } = input,
				key = identifier(input.key, "key"),
				currency = currencyCode(input.currency);
			if ((kind !== "addon" && kind !== "credit_pack") || !positive(version))
				invalid("Expected an add-on or credit pack version");
			return transport.send(
				{
					path: `${base}/preview`,
					method: "POST",
					actor: buyer(actor),
					singleUse: true,
					body: { key, kind, version, ...(currency ? { currency } : {}) },
					validate: (v) => {
						if (
							!object(v) ||
							!uuid(v.quoteId) ||
							!timestamp(v.expiresAt) ||
							typeof v.automaticTax !== "boolean"
						)
							protocol();
						const target = offer(v.offer, currency);
						if (target.key !== key || target.version !== version || target.kind !== kind)
							protocol();
						return v as PurchaseQuote;
					},
				},
				options,
			);
		},
		confirm(quoteId, actor, key, options) {
			const expected = purchaseId(quoteId);
			return transport.send(
				{
					path: base,
					method: "POST",
					actor: buyer(actor),
					body: { quoteId: expected },
					idempotencyKey: operationIdentifier(key),
					validate: (v) => receipt(v, expected, true),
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
						const pending = receipt(v);
						if (!["creating", "open", "processing", "requires_review"].includes(pending.status))
							protocol();
						return pending;
					},
				},
				options,
			);
		},
		get: byId(""),
		resume: byId("resume"),
		expire: byId("expire"),
	});
}
