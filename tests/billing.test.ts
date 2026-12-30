import { describe, expect, it } from "bun:test";
import { createQuotum } from "../src/index.js";

const origin = "https://app.example.test";
const id = "bf16ec41-9415-4567-a296-f6938c152109";
const token = `qsr_${"a".repeat(43)}`;
function client(fetcher: NonNullable<Parameters<typeof createQuotum>[0]["fetch"]>) {
	return createQuotum({
		baseUrl: "https://api.example.test",
		apiKey: "test",
		fetch: fetcher,
	}).account("a/b");
}
describe("billing sessions", () => {
	it("never retries either secret disclosure, even with an override", async () => {
		let calls = 0;
		const { sessions } = client(async () => {
			calls++;
			throw new Error("lost");
		});
		await expect(sessions.create({ origin }, { maxRetries: 2 })).rejects.toMatchObject({
			code: "NETWORK_ERROR",
			retryable: false,
		});
		await expect(sessions.refresh(id, token, { maxRetries: 2 })).rejects.toMatchObject({
			code: "NETWORK_ERROR",
			retryable: false,
		});
		expect(calls).toBe(2);
		const busy = client(async () =>
			Response.json({}, { status: 503, headers: { "retry-after": "1" } }),
		);
		await expect(busy.sessions.refresh(id, token)).rejects.toMatchObject({
			retryable: false,
			retryAfterMs: null,
		});
	});
	it("validates origin, session, token and resource arguments before sending", async () => {
		let calls = 0;
		const account = client(async () => {
			calls++;
			return new Response();
		});
		for (const bad of [
			"*",
			"https://*.example.test",
			"http://example.test",
			`${origin}/`,
			"https://name@example.test",
		]) {
			await expect(account.sessions.create({ origin: bad })).rejects.toThrow();
		}
		await expect(account.sessions.refresh(id, "invalid")).rejects.toThrow();
		await expect(account.sessions.revoke("../")).rejects.toThrow();
		await expect(account.invoices.list({ limit: 101 })).rejects.toThrow();
		await expect(account.balances.get("..")).rejects.toThrow();
		expect(calls).toBe(0);
	});
	it("rejects mismatched responses and never reflects a refresh credential", async () => {
		const account = client(async () =>
			Response.json({ success: true, data: { billingAccountId: "else" } }),
		);
		for (const read of [
			() => account.billingSummary(),
			() => account.entitlements(),
			() => account.balances.get("seats"),
			() => account.invoices.list(),
			() => account.sessions.refresh(id, token),
		]) {
			await expect(read()).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
		}
		const bad = client(async () => Response.json({ error: { message: token } }, { status: 401 }));
		await expect(bad.sessions.refresh(id, token)).rejects.toMatchObject({
			message: "Quotum returned HTTP 401",
		});
	});
});
