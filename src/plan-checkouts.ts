import { invalid } from "./errors.js";
import { validatedSelection } from "./plans.js";
import { operationIdentifier } from "./reservations.js";
import type { Transport } from "./transport.js";
import type { AccountHandle, PlanCheckout, RequestOptions } from "./types.js";
import {
	identifier,
	knownKeys,
	object,
	protocol,
	segment,
	string,
	timestamp,
} from "./validation.js";

export function buyer(actor: string) {
	if (!/^[!-\x7e]{1,200}$/u.test(identifier(actor, "actor", 200)))
		invalid("Use an opaque billing actor identifier");
	return actor;
}
export function hostedLink(value: string) {
	if (!value.startsWith("https://")) return false;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !!url.hostname && !url.username && !url.password;
	} catch {
		return false;
	}
}
function receipt(value: unknown, expected?: string, allowUrl = false): PlanCheckout {
	if (
		!object(value) ||
		!string(value.id) ||
		(expected && value.id !== expected) ||
		!string(value.planKey) ||
		!Number.isSafeInteger(value.version) ||
		Number(value.version) < 1 ||
		!timestamp(value.expiresAt) ||
		![
			"creating",
			"open",
			"processing",
			"activated",
			"expired",
			"failed",
			"requires_review",
		].includes(String(value.status)) ||
		typeof value.canResume !== "boolean" ||
		(value.canResume && value.status !== "open") ||
		(value.url !== null &&
			(!allowUrl ||
				!string(value.url) ||
				!hostedLink(value.url) ||
				!value.canResume ||
				value.status !== "open"))
	)
		protocol();
	return value as unknown as PlanCheckout;
}
export function accountPlanCheckouts(
	transport: Transport,
	account: string,
): AccountHandle["planCheckouts"] {
	const base = `${account}/plan-checkouts`;
	function byId(action: "" | "resume" | "expire") {
		return (id: string, actor: string, options?: RequestOptions) =>
			transport.send(
				{
					path: `${base}/${segment(id)}${action ? `/${action}` : ""}`,
					actor: buyer(actor),
					method: action ? "POST" : "GET",
					singleUse: !!action,
					validate: (v) => receipt(v, id, action === "resume"),
				},
				options,
			);
	}
	return Object.freeze<AccountHandle["planCheckouts"]>({
		start(input, actor, key, options) {
			knownKeys(input, [
				"planKey",
				"version",
				"quantities",
				"currency",
				"includePrivatePlans",
				"reviewFingerprint",
			]);
			const selection = validatedSelection(input);
			if (!string(input.reviewFingerprint) || !/^[a-f0-9]{64}$/u.test(input.reviewFingerprint))
				invalid("Use reviewed plan terms");
			return transport.send(
				{
					path: base,
					method: "POST",
					body: { ...selection, reviewFingerprint: input.reviewFingerprint },
					idempotencyKey: operationIdentifier(key),
					actor: buyer(actor),
					validate: (v) => {
						const result = receipt(v, undefined, true);
						if (result.planKey !== selection.planKey || result.version !== selection.version)
							protocol();
						return result;
					},
				},
				options,
			);
		},
		current(actor, options) {
			return transport.send(
				{
					path: `${base}/current`,
					actor: buyer(actor),
					validate: (v) => (v === null ? null : receipt(v)),
				},
				options,
			);
		},
		get: byId(""),
		resume: byId("resume"),
		expire: byId("expire"),
	});
}
