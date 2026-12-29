import { expect, it } from "bun:test";
import { createOperator, createQuotum } from "../src/index.js";

const baseUrl = "https://api.example.org";
const apiKey = "project-key";
const dimensions = { gpu: "H100", spot: true, generation: 2 };
it("only sends validated dimensions on usage operations", async () => {
	const calls: unknown[] = [];
	const account = createQuotum({
		baseUrl,
		apiKey,
		maxRetries: 0,
		fetch: async (_, init) => {
			calls.push(JSON.parse(String(init.body)).dimensions);
			return Response.json({ error: { code: "INVALID_REQUEST" } }, { status: 400 });
		},
	}).account("acme");
	const input = { featureId: "gpu_hours", value: "10", dimensions };
	for (const bad of [{ gpu: 1.2 }, { gpu: Number.POSITIVE_INFINITY }, { "": true }, { gpu: "" }])
		await expect(account.check({ ...input, dimensions: bad })).rejects.toThrow();
	await expect(account.check(input)).rejects.toThrow();
	await expect(account.consume({ ...input, operationId: "c1" })).rejects.toThrow();
	await expect(account.entity("e").reserve({ ...input, operationId: "r1" })).rejects.toThrow();
	expect(calls).toEqual([dimensions, dimensions, dimensions]);
});
it("keeps currency on commercial previews and uses only reviewed tokens on execution", async () => {
	const calls: string[] = [];
	const commercial = createQuotum({
		baseUrl,
		apiKey,
		fetch: async (url, init) => {
			const headers = new Headers(init.headers);
			expect(headers.has("x-billing-operator-key")).toBe(false);
			calls.push(String(init.body));
			if (url.endsWith("/preview"))
				return Response.json({
					success: true,
					data: { billingAccountId: "acme", previewToken: "reviewed" },
				});
			expect(headers.get("idempotency-key")).toBe("order1");
			return Response.json(
				{ success: true, data: { kind: "checkout", sessionId: "test" } },
				{ status: 202 },
			);
		},
	}).account("acme").commercial;
	const input = { intent: { kind: "checkout_plan" as const, planKey: "pro", currency: "EUR" } };
	const { previewToken } = await commercial.preview(input);
	await commercial.execute({ previewToken }, "order1");
	expect(calls).toEqual([JSON.stringify(input), JSON.stringify({ previewToken })]);
});
it("keeps operator keys out of error messages", async () => {
	const operator = createOperator({
		baseUrl,
		apiKey,
		operatorKey: "project-key-private",
		actor: "operator",
		fetch: async () =>
			Response.json(
				{ error: { code: "FORBIDDEN", message: "project-key-private project-key" } },
				{ status: 403 },
			),
	});
	await expect(operator.pricing.preview()).rejects.toThrow("[redacted] [redacted]");
});
