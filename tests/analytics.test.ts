import { expect, it } from "bun:test";
import { createQuotum, type UsageSeriesInput } from "../src/index.js";

const from = "2026-12-01T00:00:00Z",
	to = "2026-12-02T00:00:00Z";
const row = {
	quantity: "-9007199254740993.000000001",
	walletQuantity: "-0.15",
	featureKey: "tokens",
	featureUnit: "token",
	walletFeatureKey: "credits",
	walletUnit: "credit",
};
it("keeps typed pricing filters and exact signed usage when paging series and events", async () => {
	const requests: URL[] = [];
	const { usage } = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "app",
		fetch: async (url) => {
			const request = new URL(String(url));
			requests.push(request);
			return Response.json(
				request.pathname.endsWith("/series")
					? {
							success: true,
							data: [{ ...row, periodStart: from, groupValue: false, eventCount: 1 }],
							meta: { from, to, interval: "month", retainedFrom: from, nextCursor: "abc" },
						}
					: {
							success: true,
							data: [
								{
									...row,
									id: "e",
									operation: "correction",
									entityId: "a",
									filterKey: null,
									metadata: {},
									dimensions: { spot: false },
									recordedAt: from,
									effectiveAt: from,
									occurredAt: null,
								},
							],
							pagination: { nextCursor: null },
						},
			);
		},
	}).account("team/x");
	const filters = {
		featureKey: "tokens",
		entityId: "a",
		dimensions: { gpu: "H100", spot: false, size: 3, zone: null },
	};
	const page = await usage.series({ ...filters, groupBy: "dimension.spot", interval: "month" });
	expect(page).toMatchObject({
		items: [{ quantity: row.quantity, groupValue: false }],
		retainedFrom: from,
		nextCursor: "abc",
	});
	expect(await usage.listEvents({ ...filters, cursor: "abc" })).toMatchObject({
		items: [{ operation: "correction", dimensions: { spot: false } }],
		nextCursor: null,
	});
	expect(requests[0]?.pathname).toBe("/v1/billing-accounts/team%2Fx/usage/series");
	for (const url of requests)
		expect(JSON.parse(url.searchParams.get("dimensions") ?? "")).toEqual(filters.dimensions);
	expect(requests[1]?.searchParams.get("cursor")).toBe("abc");
});
it("validates an in-flight series against the filters sent before the caller reused the query", async () => {
	const query: UsageSeriesInput = { interval: "week", groupBy: "entity" };
	const { usage } = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "app",
		fetch: async () =>
			Response.json({
				success: true,
				data: [{ ...row, periodStart: from, groupValue: "team", eventCount: 1 }],
				meta: { from, to, interval: "week", nextCursor: null },
			}),
	}).account("a");
	const pending = usage.series(query);
	query.interval = "month";
	delete query.groupBy;
	expect(await pending).toMatchObject({ interval: "week", items: [{ groupValue: "team" }] });
});
it("rejects invalid filters and malformed pagination", async () => {
	const { usage } = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "app",
		fetch: async () => Response.json({ success: true, data: [] }),
	}).account("a");
	for (const input of [
		{ dimensions: { gpu: true } },
		{ limit: 201 },
		{ entityId: "x", accountOnly: true },
	] as const)
		await expect(usage.series(input)).rejects.toThrow();
	await expect(usage.series()).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
	await expect(usage.listEvents()).rejects.toMatchObject({ code: "PROTOCOL_ERROR" });
});
