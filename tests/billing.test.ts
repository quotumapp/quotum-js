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

it("pins the offer, actor and quote throughout a self-service credit purchase", async () => {
	const selection = { kind: "credit_pack", key: "credits", version: 2 } as const;
	const credits = {
		featureKey: "tokens",
		quantity: "10.5",
		expiresAfterSeconds: 86400,
		expiryInterval: null,
		expiryIntervalCount: 1,
	};
	const pack = {
		...selection,
		name: "AI credits",
		unitAmountMinor: 499,
		currency: "USD",
		interval: null,
		intervalCount: null,
		credits,
	};
	const addon = {
		...pack,
		kind: "addon" as const,
		key: "team_reports",
		name: "Reports",
		credits: null,
		interval: "month",
		intervalCount: 1,
	};
	const expiresAt = "2030-02-01T00:00:00Z",
		url = "https://checkout.stripe.test/buy";
	let invalid = "",
		calls = 0;
	const purchases = client(async (input, init) => {
		const path = String(input).split("/purchases")[1] ?? "";
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("buyer");
		calls++;
		if (path === "?currency=USD") return Response.json({ success: true, data: [addon, pack] });
		if (path === "/preview") {
			expect(JSON.parse(String(init?.body))).toEqual(selection);
			return Response.json({
				success: true,
				data: {
					quoteId: id,
					expiresAt,
					offer: invalid === "swap" ? addon : pack,
					automaticTax: false,
				},
			});
		}
		if (path === "") {
			expect(JSON.parse(String(init?.body))).toEqual({ quoteId: id });
			expect(headers.get("idempotency-key")).toBe("purchase-once");
		}
		const expired = path.endsWith("/expire");
		return Response.json({
			success: true,
			data: {
				id,
				status: expired ? "expired" : "open",
				canResume: !expired,
				expiresAt,
				offer: invalid === "quantity" ? { ...pack, credits: { ...credits, quantity: "0" } } : pack,
				url:
					invalid === "user"
						? "https://buyer:password@example.org"
						: !path || path.endsWith("/resume") || invalid === "url"
							? url
							: null,
			},
		});
	}).purchases;
	expect(() => purchases.preview({ ...selection, version: 0 }, "buyer")).toThrow();
	expect(() => purchases.confirm("bad", "buyer", "key")).toThrow();
	expect(() => purchases.list("other buyer")).toThrow();
	expect(calls).toBe(0);
	expect(await purchases.list("buyer", { currency: "usd" })).toEqual([addon, pack]);
	const quote = await purchases.preview(selection, "buyer");
	expect(quote.offer).toEqual(pack);
	const purchase = await purchases.confirm(quote.quoteId.toUpperCase(), "buyer", "purchase-once");
	expect(purchase.url).toBe(url);
	expect(await purchases.current("buyer")).toEqual({ ...purchase, url: null });
	expect((await purchases.get(id, "buyer")).url).toBeNull();
	expect((await purchases.resume(id, "buyer")).url).toBe(url);
	expect((await purchases.expire(id, "buyer")).status).toBe("expired");
	invalid = "swap";
	await expect(purchases.preview(selection, "buyer")).rejects.toMatchObject({
		code: "PROTOCOL_ERROR",
	});
	for (invalid of ["quantity", "url", "user"]) {
		await expect(
			invalid === "user" ? purchases.resume(id, "buyer") : purchases.get(id, "buyer"),
		).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	}
});

it("keeps card setup with the initiating manager and rejects unsafe data and unreviewed inputs", async () => {
	const reviewFingerprint = "a".repeat(64),
		currency = "usd";
	const card = { brand: "visa", last4: "4242", expMonth: 3, expYear: 2031 };
	const summary = {
		card,
		hasDefault: true,
		overrides: [{ subscriptionId: id, planKey: "team" }],
		overrideCount: 1,
	};
	const quote = { ...summary, currency, reviewFingerprint };
	const url = "https://checkout.stripe.test/session";
	const receipt = {
		id,
		status: "awaiting_customer" as const,
		canResume: true,
		url: null,
		card: null,
		expiresAt: "2031-02-01T00:00:00Z",
	};
	let bad: unknown,
		calls = 0;
	const methods = client(async (input, init) => {
		calls++;
		const headers = new Headers(init?.headers);
		expect(headers.get("x-billing-actor")).toBe("manager");
		const base = "https://api.example.test/v1/billing-accounts/a%2Fb/payment-methods";
		expect(String(input).startsWith(base)).toBe(true);
		const suffix = String(input).slice(base.length);
		if (bad !== undefined) return Response.json({ success: true, data: bad });
		let data: unknown = receipt;
		if (!suffix && init?.method === "POST") {
			expect(JSON.parse(String(init.body))).toEqual({ currency, reviewFingerprint });
			expect(headers.get("idempotency-key")).toBe("save");
			data = { ...receipt, url };
		} else if (!suffix) data = summary;
		else if (suffix === "/preview") {
			expect(JSON.parse(String(init?.body))).toEqual({ currency });
			data = quote;
		} else if (suffix === "/" + id + "/resume") {
			expect(init?.method).toBe("POST");
			data = { ...receipt, url };
		} else expect(["/current", "/" + id]).toContain(suffix);
		return Response.json({ success: true, data });
	}).paymentMethods;
	expect(() => methods.summary("bad actor")).toThrow();
	expect(() => methods.preview({ currency: "US" }, "manager")).toThrow();
	expect(() =>
		methods.confirm({ currency, reviewFingerprint: "nope" }, "manager", "save"),
	).toThrow();
	expect(() => methods.resume("a/b", "manager")).toThrow();
	expect(calls).toBe(0);
	expect(await methods.summary("manager")).toEqual(summary);
	expect(await methods.preview({ currency: "USD" }, "manager")).toEqual(quote);
	expect(await methods.confirm({ currency, reviewFingerprint }, "manager", "save")).toEqual({
		...receipt,
		url,
	});
	expect(await methods.current("manager")).toEqual(receipt);
	expect(await methods.get(id, "manager")).toEqual(receipt);
	expect((await methods.resume(id, "manager")).url).toBe(url);
	for (bad of [
		{ ...summary, url },
		{ ...summary, card: { ...card, number: "4242" } },
		{ ...summary, overrideCount: 0 },
		{ ...summary, card: { ...card, last4: "12345" } },
	])
		await expect(methods.summary("manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	for (bad of [
		{ ...receipt, url: "http://unsafe.test" },
		{ ...receipt, url: "https://buyer@unsafe.test" },
		{ ...receipt, url, status: "completed" },
		{ ...receipt, url, canResume: false },
	]) {
		await expect(methods.resume(id, "manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	}
	bad = { ...receipt, url };
	await expect(methods.get(id, "manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	bad = null;
	expect(await methods.current("manager")).toBeNull();
});

it("only exposes explicitly requested invoice PDFs and customer-safe fields", async () => {
	const row = {
		id,
		number: "Q-103",
		status: "paid",
		currency: "jpy",
		amountPaidMinor: 400,
		totalMinor: 400,
		amountRemainingMinor: 0,
		amountDueMinor: 400,
		createdAt: "2026-03-04T00:00:00.000000Z",
		paidAt: null,
		dueAt: null,
		periodStart: null,
		periodEnd: null,
		collectionMethod: "send_invoice",
	} as const;
	const detail = {
		...row,
		linesTruncated: false,
		lines: [
			{
				description: "Seats",
				amountMinor: 400,
				quantity: 4,
				periodStart: null,
				periodEnd: null,
				proration: false,
			},
		],
		canDownloadPdf: true,
		canPay: false,
		subtotalMinor: 400,
		refundedMinor: 0,
		creditNoteMinor: 0,
		creditBalanceMinor: null,
		taxMinor: null,
		discountMinor: 0,
	};
	const page = { items: [row], nextCursor: "next" };
	const pdf = { url: "https://invoice.stripe.com/i/secure/pdf?s=token" };
	let override: unknown;
	const calls: string[] = [];
	const history = client(async (input, init) => {
		const path = String(input).split("/self-service/invoices")[1] ?? "";
		expect(new Headers(init?.headers).get("x-billing-actor")).toBe("manager");
		calls.push(path);
		const download = path.endsWith("/pdf");
		if (download || path.endsWith("/payment-link")) {
			expect(init?.method).toBe("POST");
			expect(JSON.parse(String(init.body))).toEqual({});
		}
		return Response.json({
			success: true,
			data: override ?? (download ? pdf : path.startsWith("?") ? page : detail),
		});
	}).invoices.selfService;
	expect(() => history.list("not authorized")).toThrow();
	expect(() => history.list("manager", { limit: 101 })).toThrow();
	expect(() => history.get("../invoice", "manager")).toThrow();
	expect(calls).toHaveLength(0);
	expect(await history.list("manager", { limit: 1, status: "paid", cursor: "abc" })).toEqual(page);
	expect(await history.get(id, "manager")).toEqual(detail);
	expect(await history.pdf(id, "manager")).toEqual(pdf);
	expect(calls).toEqual(["?limit=1&status=paid&cursor=abc", "/" + id, "/" + id + "/pdf"]);
	for (override of [
		{ ...detail, hostedInvoiceUrl: pdf.url },
		{ ...detail, canPay: true },
		{ ...detail, canPay: true, status: "open", amountRemainingMinor: 0 },
		{ ...detail, canPay: false, status: "open", canDownloadPdf: true },
		{ ...detail, lines: [{ ...detail.lines[0], priceId: "price" }] },
		{ ...detail, taxMinor: "-1" },
		{ ...detail, status: "draft" },
		{ ...detail, id: crypto.randomUUID() },
	])
		await expect(history.get(id, "manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	for (override of [
		{ url: "http://invoice.stripe.com/i/secure/pdf" },
		{ url: "https://invoice.stripe.com.attacker.test/i/secure/pdf" },
		{ url: "https://invoice.stripe.com/i/secure" },
		{ ...pdf, metadata: {} },
	])
		await expect(history.pdf(id, "manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	override = { ...detail, status: "open", canPay: true, amountRemainingMinor: 150 };
	expect(await history.get(id, "manager")).toMatchObject({
		canPay: true,
		amountRemainingMinor: 150,
	});
	expect(() => history.pay("../secret", "manager")).toThrow();
	override = { url: "https://invoice.stripe.com/i/secure" };
	expect(await history.pay(id, "manager")).toEqual({ url: "https://invoice.stripe.com/i/secure" });
	expect(calls.at(-1)).toBe(`/${id}/payment-link`);
	for (override of [
		pdf,
		{ url: "https://invoice.stripe.com.evil.test/i/secure" },
		{ url: "https://checkout.stripe.com/i/secure" },
		{ url: "https://invoice.stripe.com/other" },
		{ url: "https://buyer@invoice.stripe.com/i/secure" },
		{ url: "https://invoice.stripe.com/i/secure", metadata: {} },
	])
		await expect(history.pay(id, "manager")).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	override = page;
	await expect(history.list("manager", { status: "open" })).rejects.toMatchObject({
		code: "PROTOCOL_ERROR",
	});
});
