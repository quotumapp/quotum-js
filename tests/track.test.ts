import { expect, it } from "bun:test";
import {
	createQuotum,
	type Fetch,
	QuotumAmbiguousOperationError,
	type TrackResult,
} from "../src/index.js";

const input = { featureId: "tokens", operationId: "job", value: "5", dimensions: { spot: false } };
const quantity = { featureId: "tokens", unit: "token", value: "5" };
const reported = {
	operation: "track",
	operationId: "job",
	featureId: "tokens",
	entityId: null,
	usage: quantity,
	rated: quantity,
	balance: {
		featureId: "tokens",
		unit: "token",
		consumed: "5",
		granted: "2",
		available: "0",
		scope: "account",
		held: "0",
	},
	pricing: {
		dimensions: { spot: false },
		rule: null,
		revision: 1,
		ratePerUnit: "1",
		multipliers: [],
	},
	receiptId: "receipt",
	usageEventId: "event",
	recordedAt: "2026-12-30T00:00:00Z",
} satisfies TrackResult;
const ok = (data: unknown) => Response.json({ success: true, data });
const client = (fetch: Fetch) =>
	createQuotum({ baseUrl: "https://example.test", apiKey: "test", maxRetries: 0, fetch }).account(
		"test",
	);
it("binds the original tracking inputs through lost-response recovery", async () => {
	const original = structuredClone(input);
	const calls: string[] = [];
	const account = client(async (url, init) => {
		calls.push(url);
		if (init.method === "POST") {
			original.value = "9";
			original.dimensions.spot = true;
			throw Error("lost");
		}
		return ok({
			operation: "track",
			operationId: "job",
			status: "completed",
			outcome: reported,
			completedAt: reported.recordedAt,
		});
	});
	expect(await account.track(original)).toEqual(reported);
	expect(calls.map((url) => new URL(url).pathname)).toEqual([
		"/v1/billing-accounts/test/usage/track",
		"/v1/billing-accounts/test/usage/operations/track/job",
	]);
});
it("keeps unverifiable post-fact outcomes ambiguous", async () => {
	for (const changes of [
		{ allowed: true },
		{ reason: "insufficient_balance" },
		{ operation: "consume" },
		{ usageEventId: null },
		{ entityId: "wrong" },
		{ pricing: null },
		{ pricing: { dimensions: { spot: true } } },
		{ usage: { ...quantity, value: "20" } },
	]) {
		const account = client(async (_url, init) => {
			if (init.method === "POST") throw Error("lost");
			return ok({
				operation: "track",
				operationId: "job",
				status: "completed",
				outcome: { ...reported, ...changes },
				completedAt: reported.recordedAt,
			});
		});
		await expect(account.track(input)).rejects.toBeInstanceOf(QuotumAmbiguousOperationError);
	}
});
it("refuses malformed reports locally and propagates unsupported policy without another mutation", async () => {
	let calls = 0;
	const account = client(async () => {
		calls++;
		return Response.json(
			{ success: false, error: { code: "FEATURE_OPERATION_UNSUPPORTED", message: "Capped meter" } },
			{ status: 400 },
		);
	});
	for (const patch of [
		{ value: 0 },
		{ value: undefined },
		{ value: "-1" },
		{ entityId: "wrong" },
		{ metadata: {} },
	]) {
		await expect(account.track({ ...input, ...patch } as typeof input)).rejects.toMatchObject({
			code: "INVALID_REQUEST",
		});
	}
	expect(calls).toBe(0);
	await expect(account.track(input)).rejects.toMatchObject({
		code: "FEATURE_OPERATION_UNSUPPORTED",
	});
	expect(calls).toBe(1);
});
it("checks pricing on direct and recovered reports even without requested dimensions", async () => {
	const plain = { featureId: "tokens", operationId: "job", value: "5" };
	const { pricing, ...unpriced } = reported;
	for (const report of [unpriced, reported]) {
		expect(await client(async () => ok(report)).track(plain)).toEqual(report);
	}
	for (const invalid of [
		42,
		null,
		{ dimensions: {} },
		{ ...pricing, dimensions: { region: [] } },
		{ ...pricing, multipliers: [{ key: "gpu" }] },
		{ ...pricing, ratePerUnit: 1 },
		{ ...pricing, revision: 0.5 },
		{ ...pricing, amountMinor: 1 },
	]) {
		const outcome = { ...reported, pricing: invalid };
		const calls: string[] = [];
		const account = client(async (_url, init) => {
			calls.push(init.method ?? "GET");
			if (init.method === "POST") return ok(outcome);
			return ok({
				operation: "track",
				operationId: "job",
				status: "completed",
				outcome,
				completedAt: reported.recordedAt,
			});
		});
		await expect(account.track(plain)).rejects.toBeInstanceOf(QuotumAmbiguousOperationError);
		expect(calls).toEqual(["POST", "GET"]);
	}
});
