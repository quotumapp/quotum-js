import { exact, uuid } from "./buyer-billing.js";
import { invalid } from "./errors.js";
import { buyer, hostedLink } from "./plan-checkouts.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	PaymentMethodReview,
	PaymentMethodSummary,
	PaymentMethodUpdate,
	RequestOptions,
} from "./types.js";
import { knownKeys, protocol, string, timestamp } from "./validation.js";

function currencyCode(value: unknown) {
	if (!string(value) || !/^[a-z]{3}$/iu.test(value)) invalid("Expected a three-letter currency");
	return value.toLowerCase();
}
function fingerprint(v: unknown) {
	return string(v) && /^[0-9a-f]{64}$/u.test(v);
}
function masked(card: unknown, partial = false) {
	return (
		card === null ||
		(exact(card, ["brand", "last4", "expMonth", "expYear"]) &&
			((card.brand === null && partial) || (string(card.brand) && !!card.brand)) &&
			((card.last4 === null && partial) || (string(card.last4) && /^\d{4}$/u.test(card.last4))) &&
			((card.expMonth === null && partial) ||
				(Number.isInteger(card.expMonth) &&
					Number(card.expMonth) > 0 &&
					Number(card.expMonth) <= 12)) &&
			((card.expYear === null && partial) ||
				(Number.isInteger(card.expYear) && Number(card.expYear) >= 2000)))
	);
}
function summary(v: unknown, currency?: string): PaymentMethodSummary {
	const fields = ["card", "hasDefault", "overrides", "overrideCount"];
	if (currency) fields.push("currency", "reviewFingerprint");
	if (
		!exact(v, fields) ||
		typeof v.hasDefault !== "boolean" ||
		!masked(v.card) ||
		(!v.hasDefault && v.card !== null) ||
		!Array.isArray(v.overrides) ||
		!Number.isSafeInteger(v.overrideCount) ||
		Number(v.overrideCount) < v.overrides.length ||
		!v.overrides.every(
			(s) =>
				exact(s, ["subscriptionId", "planKey"]) &&
				uuid(s.subscriptionId) &&
				string(s.planKey) &&
				!!s.planKey,
		) ||
		(currency && (v.currency !== currency || !fingerprint(v.reviewFingerprint)))
	)
		protocol();
	return v as PaymentMethodSummary;
}
function receipt(v: unknown, expected?: string, link = false) {
	if (
		!exact(v, ["id", "status", "expiresAt", "card", "url", "canResume"]) ||
		!uuid(v.id) ||
		(expected && v.id !== expected) ||
		!timestamp(v.expiresAt) ||
		!string(v.status) ||
		![
			"creating",
			"awaiting_customer",
			"applying_default",
			"completed",
			"expired",
			"needs_attention",
		].includes(v.status) ||
		!masked(v.card, true) ||
		(v.card !== null && v.status !== "completed") ||
		typeof v.canResume !== "boolean" ||
		(v.canResume && v.status !== "awaiting_customer") ||
		(v.url !== null && (!link || !v.canResume || !string(v.url) || !hostedLink(v.url))) ||
		(link && v.canResume && !v.url)
	)
		protocol();
	return v as PaymentMethodUpdate;
}
export function accountPaymentMethods(
	transport: Transport,
	path: string,
): AccountHandle["paymentMethods"] {
	const base = `${path}/payment-methods`;
	const byId = (resume: boolean) => (id: string, actor: string, options?: RequestOptions) => {
		if (!uuid(id)) invalid("Expected a setup UUID");
		const expected = id.toLowerCase();
		return transport.send(
			{
				path: `${base}/${expected}${resume ? "/resume" : ""}`,
				actor: buyer(actor),
				...(resume ? { method: "POST" as const, body: {}, singleUse: true } : {}),
				validate: (v) => receipt(v, expected, resume),
			},
			options,
		);
	};
	return Object.freeze<AccountHandle["paymentMethods"]>({
		summary(actor, options) {
			return transport.send(
				{ path: base, actor: buyer(actor), validate: (v) => summary(v) },
				options,
			);
		},
		preview(input, actor, options) {
			knownKeys(input, ["currency"]);
			const currency = currencyCode(input.currency);
			return transport.send(
				{
					path: `${base}/preview`,
					actor: buyer(actor),
					method: "POST",
					singleUse: true,
					body: { currency },
					validate: (v) => summary(v, currency) as PaymentMethodReview,
				},
				options,
			);
		},
		confirm(input, actor, key, options) {
			knownKeys(input, ["currency", "reviewFingerprint"]);
			const currency = currencyCode(input.currency);
			if (!fingerprint(input.reviewFingerprint))
				invalid("Expected a payment method review fingerprint");
			return transport.send(
				{
					path: base,
					actor: buyer(actor),
					method: "POST",
					idempotencyKey: operationIdentifier(key),
					body: { currency, reviewFingerprint: input.reviewFingerprint },
					validate: (v) => receipt(v, undefined, true),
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
						const update = receipt(v);
						if (["completed", "expired"].includes(update.status)) protocol();
						return update;
					},
				},
				options,
			);
		},
		get: byId(false),
		resume: byId(true),
	});
}
