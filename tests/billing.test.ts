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
	it("lists account offers, sends seat quantities and validates the returned plan", async () => {
		const input = {
			planKey: "team",
			version: 2,
			quantities: { seats: 8 },
			includePrivatePlans: true,
		};
		let unavailable = false;
		const requests: string[] = [];
		const account = client(async (url, init) => {
			requests.push(String(url));
			if (init?.method === "POST") {
				expect(JSON.parse(String(init.body))).toEqual(input);
				return Response.json({
					success: true,
					data: {
						planKey: "team",
						version: 2,
						action: unavailable ? "none" : "upgrade",
						checkoutEligible: false,
						changeEligible: false,
						changeBlockedReason: "changes_disabled",
						changeQuantities: {},
						reviewFingerprint: "b".repeat(64),
						amountStatus: "estimate",
						effectiveMode: unavailable ? null : "immediate",
						trialDays: null,
						interval: "month",
						intervalCount: 1,
						prorationBehavior: "always_invoice",
						dueNowMinor: 400,
						prorationMinor: 400,
						recurringMinor: 1800,
						currency: "USD",
						effectiveAt: "2026-12-31T12:00:00Z",
					},
				});
			}
			return Response.json({ success: true, data: { plans: [], externallyManaged: false } });
		});
		expect(
			(await account.plans.list({ includePrivatePlans: true, currency: "USD" })).plans,
		).toEqual([]);
		expect((await account.plans.preview(input)).dueNowMinor).toBe(400);
		unavailable = true;
		expect(await account.plans.preview(input)).toMatchObject({
			action: "none",
			effectiveMode: null,
		});
		expect(requests[0]).toEndWith("/a%2Fb/plans?currency=USD&includePrivatePlans=true");
		expect(requests[1]).toEndWith("/a%2Fb/plans/preview");
	});
	it("refuses a preview for a stale version and invalid private plan scope", async () => {
		let calls = 0;
		const account = client(async () => {
			calls++;
			return Response.json({ success: true, data: { planKey: "team", version: 1 } });
		});
		await expect(
			account.sessions.create({ origin, entityId: "entity", includePrivatePlans: true }),
		).rejects.toThrow();
		await expect(account.plans.list({ currency: "US" })).rejects.toThrow();
		await expect(
			account.plans.preview({ planKey: "team", version: 2, quantities: { seats: 0 } }),
		).rejects.toThrow();
		expect(calls).toBe(0);
		await expect(account.plans.preview({ planKey: "team", version: 2 })).rejects.toMatchObject({
			code: "PROTOCOL_ERROR",
		});
		expect(calls).toBe(1);
	});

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

it("binds checkout operations to a trusted account and actor and uses the start key only once", async () => {
	const seen: string[] = [];
	const account = client(async (url, init) => {
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("buyer");
		seen.push(String(url).split("plan-checkouts")[1] ?? "");
		expect(headers.get("idempotency-key")).toBe(seen.length === 1 ? "order-1" : null);
		return Response.json({
			success: true,
			data: {
				id,
				version: 2,
				planKey: "team",
				status: "open",
				canResume: true,
				url: null,
				expiresAt: "2030-01-01T00:00:00Z",
			},
		});
	});
	const orders = account.planCheckouts;
	await orders.start(
		{ planKey: "team", version: 2, reviewFingerprint: "a".repeat(64) },
		"buyer",
		"order-1",
	);
	await orders.current("buyer");
	await orders.get(id, "buyer");
	await orders.resume(id, "buyer");
	await orders.expire(id, "buyer");
	expect(seen).toEqual(["", "/current", `/${id}`, `/${id}/resume`, `/${id}/expire`]);
	expect(() => orders.get("..", "buyer")).toThrow();
});

it("rejects inconsistent checkout receipts and invalid quantities", async () => {
	let requests = 0;
	let link = "https://checkout.stripe.test/secret";
	const orders = client(async () => {
		requests++;
		return Response.json({
			success: true,
			data: {
				id,
				version: 2,
				planKey: "team",
				status: "open",
				canResume: true,
				url: link,
				expiresAt: "2030-01-01T00:00:00Z",
			},
		});
	}).planCheckouts;
	const input = { planKey: "team", version: 2, reviewFingerprint: "a".repeat(64) };
	expect(() => orders.start({ ...input, quantities: { seats: 0 } }, "buyer", "key")).toThrow();
	expect(() => orders.start(input, "bad\nactor", "key")).toThrow();
	expect(requests).toBe(0);
	await expect(orders.get(id, "buyer")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	await expect(orders.start({ ...input, version: 3 }, "buyer", "key")).rejects.toMatchObject({
		code: "PROTOCOL_ERROR",
	});
	expect((await orders.resume(id, "buyer")).url).toBe("https://checkout.stripe.test/secret");
	for (link of ["https://", "https://not a url", "https://buyer:password@example.test"]) {
		await expect(orders.resume(id, "buyer")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	}
});

it("binds plan changes to buyer and quote and only accepts an invoice link on resume", async () => {
	const seen: string[] = [];
	let url: string | null = null;
	const changes = client(async (input, init) => {
		const path = String(input).split("plan-changes")[1] ?? "";
		seen.push(path);
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("buyer");
		if (!path) expect(JSON.parse(String(init?.body))).toEqual({ quoteId: id });
		expect(headers.get("idempotency-key")).toBe(
			path === "" ? "confirm" : path.endsWith("undo") ? "undo" : null,
		);
		const status = path === "/preview" ? "quoted" : "payment_required";
		return Response.json({
			success: true,
			data: {
				id,
				quoteId: id,
				planKey: "team",
				sourcePlanKey: "pro",
				version: 2,
				sourceVersion: 1,
				action: "upgrade",
				status,
				quantities: { seats: 7 },
				effectiveMode: "immediate",
				effectiveAt: "2030-01-01T00:00:00Z",
				renewalAt: "2030-02-01T00:00:00Z",
				expiresAt: "2030-01-01T00:15:00Z",
				currency: "USD",
				interval: "month",
				intervalCount: 1,
				dueNowMinor: 350,
				recurringMinor: 2100,
				prorationMinor: 350,
				allowanceEffect: "reset_plan_keep_purchases",
				canUndo: false,
				canResume: status === "payment_required",
				url,
			},
		});
	}).planChanges;
	const quantities = { seats: 7 };
	const pending = changes.preview({ planKey: "team", version: 2, quantities }, "buyer");
	quantities.seats = 8;
	const q = await pending;
	expect(q.quantities).toEqual({ seats: 7 });
	await changes.confirm(q.quoteId, "buyer", "confirm");
	await changes.get(id, "buyer");
	await changes.current("buyer");
	await changes.undo(id, "buyer", "undo");
	url = "https://invoice.stripe.com/i/test";
	expect((await changes.resume(id, "buyer")).url).toBe(url);
	expect(seen).toEqual(["/preview", "", `/${id}`, "/current", `/${id}/undo`, `/${id}/resume`]);
	await expect(changes.get(id, "buyer")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	url = "https://invoice.stripe.com.example.com/i/test";
	await expect(changes.resume(id, "buyer")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	expect(() => changes.confirm(id, "bad actor", "key")).toThrow();
});

it("previews and recovers a renewal change scoped to its subscription, account and buyer", async () => {
	const end = "2027-03-01T00:00:00Z";
	const offer = {
		subscriptionId: id,
		planKey: "starter",
		version: 1,
		kind: "base",
		action: "cancel",
		periodEnd: end,
		postpaidUsageSettlesAt: null,
	};
	let invalid = false;
	const changes = client(async (url, init) => {
		const path = String(url).split("renewal-changes")[1];
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("buyer");
		if (path === "" && init?.method !== "POST")
			return Response.json({ success: true, data: [{ ...offer, blockedReason: null }] });
		if (path === "") {
			expect(headers.get("idempotency-key")).toBe("stop");
			expect(JSON.parse(String(init?.body))).toEqual({ quoteId: id });
		}
		if (path === "/preview")
			expect(JSON.parse(String(init?.body))).toEqual({ subscriptionId: id, action: "cancel" });
		return Response.json({
			success: true,
			data: {
				...offer,
				id,
				quoteId: id,
				expiresAt: end,
				accessEndsAt: invalid ? null : end,
				keepsGrantedAllocations: true,
				status: path === "/preview" ? "quoted" : "processing",
			},
		});
	}).renewalChanges;
	const [first] = await changes.list("buyer");
	expect(first?.subscriptionId).toBe(id);
	const q = await changes.preview({ subscriptionId: id.toUpperCase(), action: "cancel" }, "buyer");
	const r = await changes.confirm(q.quoteId.toUpperCase(), "buyer", "stop");
	expect(await changes.current("buyer")).toEqual(r);
	expect(await changes.get(r.id.toUpperCase(), "buyer")).toEqual(r);
	invalid = true;
	await expect(changes.get(id, "buyer")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	expect(() => changes.confirm(id, "bad actor", "key")).toThrow();
});
it("checks seat limits, identity, change direction and payment links", async () => {
	const end = "2027-04-01T00:00:00.000Z";
	const offer = {
		planKey: "team",
		featureKey: "seats",
		version: 1,
		quantity: 7,
		assigned: 3,
		minimumQuantity: 3,
		maximumQuantity: 20,
		currency: "USD",
		unitAmountMinor: 100,
		interval: "month",
		intervalCount: 1,
		renewalAt: end,
		blockedReason: null,
	};
	let invalid = "";
	const changes = client(async (url, init) => {
		const path = String(url).split("seat-changes")[1] ?? "";
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("manager");
		if (!path && init?.method !== "POST") return Response.json({ success: true, data: [offer] });
		if (path === "/preview")
			expect(JSON.parse(String(init?.body))).toEqual({ featureKey: "seats", quantity: 9 });
		if (!path) expect(headers.get("idempotency-key")).toBe("approve");
		if (path.endsWith("/undo")) expect(headers.get("idempotency-key")).toBe("undo");
		const status =
			path === "/preview" ? "quoted" : path.endsWith("/undo") ? "cancelled" : "payment_required";
		const receipt = {
			...offer,
			id,
			quoteId: id,
			previousQuantity: 7,
			quantity: 9,
			quantities: { seats: 9 },
			status,
			sourcePlanKey: "team",
			sourceVersion: 1,
			action: "increase",
			effectiveMode: "immediate",
			dueNowMinor: 75,
			prorationMinor: 75,
			recurringMinor: 1900,
			expiresAt: end,
			effectiveAt: end,
			canResume: status === "payment_required",
			canUndo: false,
			allowanceEffect: "preserve",
			url: path.endsWith("/resume") ? "https://invoice.stripe.com/i/paid" : null,
		};
		return Response.json({
			success: true,
			data: { ...receipt, ...(invalid ? { [invalid]: null } : {}) },
		});
	}).seatChanges;
	expect(await changes.list("manager")).toEqual([offer]);
	const input = { featureKey: "seats", quantity: 9 };
	for (const n of [0, 1.5, 1_000_001])
		expect(() => changes.preview({ ...input, quantity: n }, "manager")).toThrow();
	const q = await changes.preview(input, "manager");
	expect((await changes.confirm(q.id.toUpperCase(), "manager", "approve")).status).toBe(
		"payment_required",
	);
	expect((await changes.current("manager"))?.quantity).toBe(9);
	expect((await changes.get(q.id.toUpperCase(), "manager")).url).toBeNull();
	expect((await changes.resume(q.id.toUpperCase(), "manager")).url).toBe(
		"https://invoice.stripe.com/i/paid",
	);
	for (invalid of [
		"featureKey",
		"allowanceEffect",
		"quantity",
		"previousQuantity",
		"assigned",
		"action",
		"sourcePlanKey",
	]) {
		await expect(changes.preview(input, "manager")).rejects.toMatchObject({
			code: "PROTOCOL_ERROR",
		});
	}
});
