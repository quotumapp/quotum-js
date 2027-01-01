import { invalid } from "./errors.js";
import type { Transport } from "./transport.js";
import type {
	AccountHandle,
	AccountPlans,
	PlanFilters,
	PlanPreview,
	PlanPreviewInput,
} from "./types.js";
import { identifier, knownKeys, object, protocol, string, timestamp } from "./validation.js";

export function privatePlans(value?: boolean) {
	if (value !== undefined && typeof value !== "boolean")
		invalid("Expected includePrivatePlans to be a boolean");
	return value;
}
function filters(input: PlanFilters) {
	const { currency } = input;
	if (currency !== undefined && (!string(currency) || !/^[a-z]{3}$/iu.test(currency)))
		invalid("Expected a three-letter currency");
	return { currency, includePrivatePlans: privatePlans(input.includePrivatePlans) };
}
export function validatedSelection(input: PlanPreviewInput) {
	const planKey = identifier(input.planKey, "planKey");
	const { version, quantities } = input;
	if (!Number.isSafeInteger(version) || version < 1) invalid("Expected a positive plan version");
	if (quantities !== undefined) {
		if (!object(quantities)) invalid("Expected licensed quantities");
		for (const [key, n] of Object.entries(quantities)) {
			identifier(key, "featureKey");
			if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) invalid("Invalid licensed quantity");
		}
	}
	return { planKey, version, quantities: quantities && { ...quantities }, ...filters(input) };
}
const currencyCode = (value: unknown) => string(value) && /^[A-Z]{3}$/u.test(value);
const timing = (value: unknown) => value === "immediate" || value === "period_end";
const minor = (x: unknown) => x === null || Number.isSafeInteger(x);
const action = (x: unknown) => x === "activate" || x === "upgrade" || x === "downgrade";
function validChange(p: Record<string, unknown>) {
	return (
		typeof p.changeEligible === "boolean" &&
		(p.changeEligible
			? p.changeBlockedReason === null && ["upgrade", "downgrade"].includes(String(p.action))
			: string(p.changeBlockedReason)) &&
		object(p.changeQuantities) &&
		Object.values(p.changeQuantities).every((n) => Number.isSafeInteger(n) && Number(n) > 0)
	);
}
function plans(value: unknown): AccountPlans {
	if (!object(value) || typeof value.externallyManaged !== "boolean" || !Array.isArray(value.plans))
		protocol();
	for (const p of value.plans) {
		if (
			!object(p) ||
			!string(p.planKey) ||
			!string(p.name) ||
			!Number.isSafeInteger(p.version) ||
			(p.action !== "none" && !action(p.action)) ||
			typeof p.current !== "boolean" ||
			!validChange(p) ||
			typeof p.checkoutEligible !== "boolean" ||
			(p.trialEndBehavior !== "pause" && p.trialEndBehavior !== "cancel") ||
			typeof p.metered !== "boolean" ||
			!(p.currency === null || currencyCode(p.currency)) ||
			!(p.reason === null || string(p.reason)) ||
			!(p.effectiveMode === null || timing(p.effectiveMode)) ||
			!minor(p.trialDays) ||
			typeof p.trialRequiresPaymentMethod !== "boolean" ||
			typeof p.trialAvailable !== "boolean" ||
			!(p.scheduledAt === null || timestamp(p.scheduledAt)) ||
			!Array.isArray(p.prices) ||
			!p.prices.every(
				(line: unknown) =>
					object(line) &&
					minor(line.unitAmountMinor) &&
					(line.kind === "base" || line.kind === "licensed") &&
					(line.featureKey === null || string(line.featureKey)) &&
					(line.pricingModel === "flat" ||
						line.pricingModel === "graduated" ||
						line.pricingModel === "volume") &&
					Number.isSafeInteger(line.intervalCount) &&
					Number.isSafeInteger(line.minimumQuantity) &&
					minor(line.maximumQuantity) &&
					string(line.interval),
			)
		)
			protocol();
	}
	return value as unknown as AccountPlans;
}

export function accountPlans(transport: Transport, path: string): AccountHandle["plans"] {
	const base = `${path}/plans`;
	return {
		async list(input = {}, options) {
			knownKeys(input, ["currency", "includePrivatePlans"]);
			const { currency, includePrivatePlans } = filters(input);
			const query = new URLSearchParams();
			if (currency) query.set("currency", currency);
			if (includePrivatePlans) query.set("includePrivatePlans", "true");
			return transport.send(
				{ path: query.size ? `${base}?${query}` : base, validate: plans },
				options,
			);
		},
		async preview(input, options) {
			knownKeys(input, ["planKey", "version", "quantities", "currency", "includePrivatePlans"]);
			const { planKey, version, ...terms } = validatedSelection(input);
			return transport.send(
				{
					method: "POST",
					path: `${base}/preview`,
					body: { planKey, version, ...terms },
					singleUse: true,
					validate(value): PlanPreview {
						if (
							!object(value) ||
							value.planKey !== planKey ||
							value.version !== version ||
							(value.action !== "none" && !action(value.action)) ||
							!validChange(value) ||
							typeof value.checkoutEligible !== "boolean" ||
							!string(value.reviewFingerprint) ||
							!/^[a-f0-9]{64}$/u.test(value.reviewFingerprint) ||
							!currencyCode(value.currency) ||
							(input.currency !== undefined && value.currency !== input.currency.toUpperCase()) ||
							(value.effectiveMode !== null && !timing(value.effectiveMode)) ||
							!minor(value.trialDays) ||
							(value.interval !== null && !string(value.interval)) ||
							!minor(value.intervalCount) ||
							!(
								value.prorationBehavior === null ||
								value.prorationBehavior === "always_invoice" ||
								value.prorationBehavior === "create_prorations" ||
								value.prorationBehavior === "none"
							) ||
							(value.amountStatus === "no_charge" && value.dueNowMinor !== 0) ||
							"previewToken" in value ||
							!minor(value.dueNowMinor) ||
							!minor(value.prorationMinor) ||
							!minor(value.recurringMinor) ||
							(value.amountStatus !== "estimate" &&
								value.amountStatus !== "no_charge" &&
								value.amountStatus !== "unavailable") ||
							(value.amountStatus === "unavailable") !== (value.dueNowMinor === null) ||
							(value.effectiveAt !== null && !timestamp(value.effectiveAt))
						)
							protocol();
						return value as unknown as PlanPreview;
					},
				},
				options,
			);
		},
	};
}
