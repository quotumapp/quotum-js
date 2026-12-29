import { expect, it } from "bun:test";
import { createOperator, createQuotum, type ScheduleIntent } from "../src/index.js";

const scheduleId = crypto.randomUUID(),
	operationId = crypto.randomUUID();
const baseUrl = "https://example.test";
const updatedAt = "2030-02-01T09:00:00Z";
const record = {
	action: "release",
	planKind: "base",
	currency: "USD",
	phases: [],
	status: "released",
	step: 0,
	operationId,
	scheduleId,
	updatedAt,
	endsAt: null,
	externalSubscriptionId: "sub",
	providerScheduleId: "sched",
	issue: null,
};
const receipt = {
	kind: "subscription_schedule",
	status: "pending",
	operationId,
	scheduleIds: [scheduleId],
};
const snapshot = { ...receipt, status: "applied", steps: [record] };
const ok = (data: unknown) => Response.json({ success: true, data });
it("bounds schedule pages and checks cursor input and output", async () => {
	const cursor = crypto.randomUUID();
	const calls: string[] = [];
	const api = createQuotum({
		baseUrl,
		apiKey: "project",
		fetch: async (url: string) => {
			calls.push(new URL(url).search);
			return ok({ schedules: [record], nextCursor: calls.length === 1 ? cursor : "unknown" });
		},
	}).account("test").schedules;
	expect((await api.list({ limit: 1 })).nextCursor).toBe(cursor);
	await expect(api.list({ cursor })).rejects.toThrow();
	await expect(api.list({ limit: 26 })).rejects.toThrow();
	await expect(api.list({ cursor: "invalid" })).rejects.toThrow();
	expect(calls).toEqual(["?limit=1", `?limit=10&cursor=${cursor}`]);
});
it("uses scoped reads and an independent, attributed recovery request", async () => {
	const calls: string[] = [];
	const options = {
		baseUrl,
		apiKey: "project",
		fetch: async (url: string, init: RequestInit) => {
			const h = new Headers(init.headers);
			const path = new URL(url).pathname;
			calls.push(path);
			const retry = path.endsWith("/retry");
			expect(h.get("x-billing-operator-key")).toBe(retry ? "operator" : null);
			expect(h.get("x-billing-actor")).toBe(retry ? "staff" : null);
			expect(h.get("idempotency-key")).toBe(retry ? "retry" : null);
			expect(init.method).toBe(retry ? "POST" : "GET");
			expect(init.body).toBeUndefined();
			return ok(
				path.endsWith("subscription-schedules")
					? { schedules: [record] }
					: path.endsWith(scheduleId)
						? record
						: snapshot,
			);
		},
	};
	const account = createQuotum(options).account("team/x");
	expect((await account.schedules.list()).schedules[0]?.scheduleId).toBe(scheduleId);
	expect((await account.schedules.get(scheduleId)).status).toBe("released");
	expect((await account.schedules.operation(operationId)).status).toBe("applied");
	const op = createOperator({ ...options, operatorKey: "operator", actor: "staff" }).account(
		"team/x",
	);
	expect((await op.schedules.retry(operationId, "retry")).steps[0]?.operationId).toBe(operationId);
	await expect(op.schedules.retry("bad", "retry")).rejects.toThrow();
	expect(calls).toEqual([
		"/v1/billing-accounts/team%2Fx/subscription-schedules",
		`/v1/billing-accounts/team%2Fx/subscription-schedules/${scheduleId}`,
		`/v1/billing-accounts/team%2Fx/schedule-operations/${operationId}`,
		`/v1/admin/billing-accounts/team%2Fx/schedule-operations/${operationId}/retry`,
	]);
});
it("reviews schedules and submits only a token with a stable execution key", async () => {
	const intent: ScheduleIntent = {
		kind: "subscription_schedule",
		change: { action: "release", scheduleId },
	};
	const account = createQuotum({
		baseUrl,
		apiKey: "app",
		fetch: async (url, init) => {
			if (url.endsWith("/preview")) {
				expect(JSON.parse(String(init.body))).toEqual({ intent });
				return ok({
					billingAccountId: "a",
					action: intent.kind,
					previewToken: "review",
					schedules: [record],
				});
			}
			expect(JSON.parse(String(init.body))).toEqual({ previewToken: "review" });
			expect(new Headers(init.headers).get("idempotency-key")).toBe("execution");
			return ok(receipt);
		},
	}).account("a");
	const { previewToken } = await account.commercial.preview({ intent });
	const result = await account.commercial.execute({ previewToken }, "execution");
	if (result.kind !== "subscription_schedule") throw Error("Expected schedule receipt");
	expect(result.scheduleIds).toEqual([scheduleId]);
});
it("rejects crossed operation IDs, incomplete schedules and malformed receipts", async () => {
	for (const data of [
		{ ...snapshot, operationId: crypto.randomUUID() },
		{ ...snapshot, steps: [] },
		{ ...snapshot, steps: [{ ...record, step: 9 }] },
		{ ...snapshot, steps: [{ ...record, action: "set" }] },
	]) {
		const a = createQuotum({ baseUrl, apiKey: "app", fetch: async () => ok(data) }).account("a");
		await expect(a.schedules.operation(operationId)).rejects.toMatchObject({
			code: "PROTOCOL_ERROR",
		});
	}
	const a = createQuotum({
		baseUrl,
		apiKey: "app",
		fetch: async () => ok({ ...receipt, scheduleIds: ["bad"] }),
	}).account("a");
	await expect(a.commercial.execute({ previewToken: "a" }, "key")).rejects.toThrow();
});

it("validates the submitted composite count even after the caller edits its draft", async () => {
	const other = crypto.randomUUID();
	const intent: ScheduleIntent = {
		kind: "subscription_composite",
		changes: [
			{ action: "release", scheduleId },
			{ action: "release", scheduleId: other },
		],
	};
	const client = createQuotum({
		baseUrl,
		apiKey: "app",
		fetch: async (_url, init) => {
			expect(JSON.parse(String(init.body)).intent.changes).toHaveLength(2);
			intent.changes.push({ action: "end", externalSubscriptionId: "sub_late" });
			return ok({
				billingAccountId: "a",
				action: "subscription_composite",
				previewToken: "good",
				schedules: [record, { ...record, scheduleId: other }],
			});
		},
	}).account("a");
	expect((await client.commercial.preview({ intent })).previewToken).toBe("good");
});
it("validates item details, phase proration and all required nullable schedule fields", async () => {
	const item = {
		key: "seats",
		quantity: 5,
		unitAmountMinor: 1200,
		interval: "month",
		intervalCount: 1,
	};
	const phase = {
		planKey: "team",
		planVersionId: "1",
		startsAt: "now",
		endsAt: null,
		recurringMinor: 6000,
		prorationBehavior: "none",
		items: [item],
	};
	const good = { ...record, action: "set", status: "active", phases: [phase] };
	const get = (data: unknown) =>
		createQuotum({ baseUrl, apiKey: "app", fetch: async () => ok(data) })
			.account("a")
			.schedules.get(scheduleId);
	expect(await get(good)).toMatchObject(good);
	for (const bad of [
		{ ...good, endsAt: undefined },
		{ ...good, externalSubscriptionId: 3 },
		{ ...good, providerScheduleId: undefined },
		{ ...good, issue: 42 },
		{ ...good, phases: [{ ...phase, prorationBehavior: "unknown" }] },
		...[
			null,
			{ ...item, key: null },
			{ ...item, quantity: "x" },
			{ ...item, unitAmountMinor: null },
			{ ...item, interval: 7 },
			{ ...item, intervalCount: undefined },
		].map((x) => ({ ...good, phases: [{ ...phase, items: [x] }] })),
	])
		await expect(get(bad)).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
});
