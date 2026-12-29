import { invalid } from "./errors.js";
import { operationIdentifier } from "./reservations.js";
import { operatorSchedules, schedulePreviewValidator, validateReceipt } from "./schedules.js";
import { Transport } from "./transport.js";
import type {
	AccountHandle,
	Catalog,
	CommercialPreview,
	CommercialResult,
	Operator,
	OperatorOptions,
	PricingStatus,
	Quotum,
	Simulation,
} from "./types.js";
import {
	decimal,
	dimensionBody,
	identifier,
	knownKeys,
	nullableString,
	numeric,
	object,
	protocol,
	string,
} from "./validation.js";

function status(value: unknown): PricingStatus {
	if (
		!object(value) ||
		typeof value.enabled !== "boolean" ||
		typeof value.reviewRequired !== "boolean" ||
		!nullableString(value.locked) ||
		!string(value.reviewHash) ||
		!(value.revision === null || Number.isSafeInteger(value.revision)) ||
		![
			value.paidAccounts,
			value.conflicts,
			value.pendingAccounts,
			value.missingBindings,
			value.missingCaps,
		].every(Number.isSafeInteger) ||
		![value.history, value.obligations, value.pending].every(
			(list) => Array.isArray(list) && list.every(string),
		)
	)
		protocol();
	return value as unknown as PricingStatus;
}
function query(input: Record<string, unknown>) {
	const pairs = Object.entries(input)
		.filter(([, value]) => value !== undefined)
		.map(([key, value]) => [key, identifier(value, key)]);
	const search = new URLSearchParams(pairs).toString();
	return search ? `?${search}` : "";
}

export function publicPricing(transport: Transport): Pick<Quotum, "pricing" | "catalog"> {
	return {
		catalog: Object.freeze<Quotum["catalog"]>({
			async list(input = {}, options) {
				knownKeys(input, ["provider", "channel"]);
				return transport.send(
					{
						path: `/v1/catalog${query(input)}`,
						validate(value) {
							if (
								!object(value) ||
								!Array.isArray(value.plans) ||
								!Array.isArray(value.oneTimePurchases)
							)
								protocol();
							return value as unknown as Catalog;
						},
					},
					options,
				);
			},
		}),
		pricing: Object.freeze<Quotum["pricing"]>({
			async get(input = {}, options) {
				knownKeys(input, ["billingAccountId"]);
				return transport.send({ path: `/v1/pricing${query(input)}`, validate: status }, options);
			},
			async simulate(input, options) {
				knownKeys(input, [
					"catalog",
					"featureKey",
					"quantity",
					"dimensions",
					"planKey",
					"currency",
				]);
				if (!object(input.catalog)) invalid("An authored catalog is required");
				const body = {
					...input,
					featureKey: identifier(input.featureKey, "featureKey", 120),
					quantity: decimal(input.quantity),
					...dimensionBody(input.dimensions),
				};
				return transport.send(
					{
						path: "/v1/pricing/simulate",
						method: "POST",
						body,
						validate(value) {
							if (
								!object(value) ||
								!(
									(numeric(value.walletQuantity) && string(value.walletFeatureKey)) ||
									(numeric(value.amountMinor) && string(value.currency))
								)
							)
								protocol();
							return value as Simulation;
						},
					},
					options,
				);
			},
		}),
	};
}

export function commercial(
	transport: Transport,
	billingAccountId: string,
	base: string,
): AccountHandle["commercial"] {
	const path = `${base}/commercial-actions`;
	return Object.freeze<AccountHandle["commercial"]>({
		async preview(input, options) {
			knownKeys(input, ["intent"]);
			if (!object(input.intent) || !string(input.intent.kind))
				invalid("Expected a commercial intent");
			const validatePreview = schedulePreviewValidator(input.intent);
			return transport.send(
				{
					path: `${path}/preview`,
					method: "POST",
					body: input,
					validate(value) {
						if (
							!object(value) ||
							value.billingAccountId !== billingAccountId ||
							!string(value.previewToken)
						)
							protocol();
						validatePreview?.(value);
						return value as unknown as CommercialPreview;
					},
				},
				options,
			);
		},
		async execute(input, key, options) {
			knownKeys(input, ["affiliateKey", "previewToken"]);
			identifier(input.previewToken, "previewToken");
			return transport.send(
				{
					path,
					body: input,
					method: "POST",
					idempotencyKey: operationIdentifier(key),
					validate(value) {
						if (!object(value) || !string(value.kind)) protocol();
						if (value.kind === "subscription_schedule") validateReceipt(value);
						return value as CommercialResult;
					},
				},
				options,
			);
		},
	});
}

export function createOperator(options: OperatorOptions): Operator {
	const transport = new Transport(options);
	const operator = {
		key: identifier(options.operatorKey, "operatorKey", 4096),
		actor: identifier(options.actor, "actor"),
	};
	if (!/^[\x21-\x7e]+$/u.test(operator.key) || !/^[\x20-\x7e]+$/u.test(operator.actor))
		invalid("Expected ASCII operator credentials");
	const base = "/v1/admin/catalog/pricing/";
	return Object.freeze({
		account: (id: string) => operatorSchedules(transport, operator, id),
		pricing: Object.freeze<Operator["pricing"]>({
			async preview(input = {}, request) {
				knownKeys(input, ["billingAccountId", "currency"]);
				return transport.send(
					{ path: `${base}preview`, operator, method: "POST", body: input, validate: status },
					request,
				);
			},
			async execute(input, key, request) {
				knownKeys(input, ["billingAccountId", "currency", "reviewHash"]);
				identifier(input.reviewHash, "reviewHash");
				return transport.send(
					{
						path: `${base}execute`,
						operator,
						method: "POST",
						body: input,
						idempotencyKey: operationIdentifier(key),
						validate: status,
					},
					request,
				);
			},
		}),
	});
}
