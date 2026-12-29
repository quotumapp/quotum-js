export async function exercise(createQuotum, QuotumAmbiguousOperationError) {
	let assertions = 0;
	const assert = (condition, message) => {
		assertions++;
		if (!condition) throw new Error(message);
	};
	const outcome = {
		featureId: "credits",
		entityId: "child",
		operation: "consume",
		operationId: "job/packed",
		usage: { featureId: "credits", unit: "credit", value: "1" },
		rated: { featureId: "credits", unit: "credit", value: "1" },
		balance: {
			featureId: "credits",
			unit: "credit",
			granted: "5",
			consumed: "1",
			held: "0",
			available: "4",
		},
		allowed: true,
		receiptId: "ur_test",
		usageEventId: "1",
		recordedAt: "2026-10-02T12:00:00.000Z",
	};
	const ok = (data) => Response.json({ success: true, data });
	const calls = [];
	const quotum = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		maxRetries: 0,
		fetch: async (url, init) => {
			calls.push({ url, init });
			if (url.endsWith("/usage/consume")) {
				assert(
					init.body === JSON.stringify({ featureId: "credits", value: "1", entityId: "child" }),
					"canonical body",
				);
				assert(
					new Headers(init.headers).get("idempotency-key") === "job/packed",
					"caller operation key",
				);
				throw new Error("response lost after commit");
			}
			return ok({
				operation: "consume",
				operationId: "job/packed",
				status: "completed",
				completedAt: outcome.recordedAt,
				outcome,
			});
		},
	});
	const account = quotum.account("payer/a");
	const entity = account.entity("child");
	assert(calls.length === 0 && Object.isFrozen(entity), "zero I/O immutable handles");
	const { consume } = entity;
	const result = await consume({
		featureId: "credits",
		value: "0001.000",
		operationId: "job/packed",
	});
	assert(JSON.stringify(result) === JSON.stringify(outcome), "lookup recovers original outcome");
	assert(
		calls.length === 2 && calls[1].url.includes("job%2Fpacked?entityId=child"),
		"scoped recovery route",
	);
	assert(
		calls[0].url.includes("payer%2Fa") && calls[0].init.redirect === "error",
		"encoded identity and credential-safe redirects",
	);
	const before = calls.length;
	for (const value of [0, 0.1, Number.MAX_SAFE_INTEGER + 1]) {
		try {
			await consume({ featureId: "credits", value, operationId: "invalid" });
			throw new Error("expected input refusal");
		} catch (error) {
			assert(error.code === "INVALID_REQUEST", "unsafe number refused");
		}
	}
	for (const operationId of [".", ".."]) {
		try {
			await consume({ featureId: "credits", value: 1, operationId });
			throw new Error("expected invalid operation ID");
		} catch (error) {
			assert(error.code === "INVALID_REQUEST", "unrecoverable operation ID refused");
		}
	}
	assert(calls.length === before, "invalid input dispatches nothing");
	const controller = new AbortController();
	controller.abort();
	try {
		await consume(
			{ featureId: "credits", value: 1n, operationId: "aborted" },
			{ signal: controller.signal },
		);
		throw new Error("expected abort");
	} catch (error) {
		assert(error.code === "REQUEST_ABORTED", "pre-dispatch abort");
	}
	const ambiguous = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		maxRetries: 0,
		fetch: async (_, init) => {
			if (init.method === "POST") throw new Error("lost");
			return Response.json(
				{ success: false, error: { code: "OPERATION_NOT_FOUND", message: "Absent" } },
				{ status: 404 },
			);
		},
	});
	try {
		await ambiguous
			.account("payer")
			.consume({ featureId: "credits", value: 1, operationId: "uncertain" });
		throw new Error("expected ambiguity");
	} catch (error) {
		assert(
			error instanceof QuotumAmbiguousOperationError && error.latestState === "not_found",
			"absence is not rollback",
		);
	}
	const conflicting = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		maxRetries: 0,
		fetch: async (_, init) => {
			if (init.method === "POST") throw new Error("lost");
			return ok({
				operation: outcome.operation,
				operationId: outcome.operationId,
				status: "completed",
				completedAt: outcome.recordedAt,
				outcome,
			});
		},
	});
	try {
		await conflicting.account("payer/a").entity("child").consume({
			featureId: outcome.featureId,
			value: 10,
			operationId: outcome.operationId,
		});
		throw new Error("expected ambiguous quantity");
	} catch (error) {
		assert(
			error instanceof QuotumAmbiguousOperationError && error.operationId === outcome.operationId,
			"a recovered one-unit receipt cannot authorize ten units",
		);
	}
	const timed = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		timeoutMs: 10,
		fetch: async () => new Promise(() => {}),
	});
	try {
		await timed.account("payer").get();
		throw new Error("expected deadline");
	} catch (error) {
		assert(error.code === "REQUEST_TIMEOUT", "deadline bounds an ignoring fetch");
	}
	let retryCalls = 0;
	const retried = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		maxRetries: 1,
		fetch: async () => {
			retryCalls++;
			if (retryCalls === 1) return new Response("temporarily unavailable", { status: 503 });
			return ok({ id: "payer", createdAt: "2026-10-01T00:00:00.000Z" });
		},
	});
	assert(
		(await retried.account("payer").get()).id === "payer" && retryCalls === 2,
		"bounded transient retry",
	);
	const context = {
		featureId: outcome.featureId,
		entityId: outcome.entityId,
		usage: outcome.usage,
		rated: outcome.rated,
		balance: outcome.balance,
	};
	const reservation = {
		...context,
		billingAccountId: "payer",
		reservationId: "hold",
		status: "active",
		createdAt: outcome.recordedAt,
		expiresAt: outcome.recordedAt,
		finalizedAt: null,
		confirmedValue: null,
		receiptId: null,
	};
	const reserved = {
		...context,
		operation: "reserve",
		operationId: "ai-job",
		allowed: true,
		reservationId: "hold",
		status: "active",
		expiresAt: outcome.recordedAt,
	};
	const confirmed = {
		...outcome,
		operation: "confirm",
		operationId: "ai-job",
		reservationId: "hold",
		status: "confirmed",
	};
	const released = {
		featureId: outcome.featureId,
		entityId: outcome.entityId,
		operation: "release",
		operationId: "ai-job",
		reservationId: "hold",
		status: "released",
		finalizedAt: outcome.recordedAt,
	};
	for (const [operation, expected] of [
		["reserve", reserved],
		["confirm", confirmed],
		["release", released],
	]) {
		const scoped = createQuotum({
			baseUrl: "https://example.test",
			apiKey: "fake-test-key",
			maxRetries: 0,
			fetch: async (url, init) => {
				if (init.method === "POST") {
					assert(
						new Headers(init.headers).get("idempotency-key") === "ai-job",
						"stable reservation operation identity",
					);
					throw new Error("Committed reservation response lost");
				}
				if (url.includes("/operations/")) {
					assert(url.includes(`/operations/${operation}/`), "operation-specific recovery route");
					return ok({
						operation,
						operationId: "ai-job",
						status: "completed",
						completedAt: outcome.recordedAt,
						outcome: expected,
					});
				}
				return ok(reservation);
			},
		})
			.account("payer")
			.entity("child");
		const result =
			operation === "reserve"
				? await scoped.reserve({ featureId: "credits", value: 1n, operationId: "ai-job" })
				: operation === "confirm"
					? await scoped.confirm({ reservationId: "hold", value: "1", operationId: "ai-job" })
					: await scoped.release({ reservationId: "hold", operationId: "ai-job" });
		assert(
			JSON.stringify(result) === JSON.stringify(expected),
			"reservation mutation recovers its exact outcome",
		);
		assert(
			(await scoped.getReservation("hold")).entityId === "child",
			"reservation reads retain entity scope",
		);
	}

	const { usage } = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "fake-test-key",
		fetch: async (url) => {
			const parsed = new URL(url);
			assert(
				parsed.searchParams.get("dimensions") === '{"spot":false}',
				"preserve typed usage filter",
			);
			const meta = {
				interval: "week",
				from: "2026-10-05T00:00:00Z",
				to: "2026-10-12T00:00:00Z",
				nextCursor: "more",
			};
			const row = {
				quantity: "-2.000000001",
				featureKey: "tokens",
				featureUnit: "token",
				walletQuantity: "-0.1",
				walletFeatureKey: "credits",
				walletUnit: "credit",
				periodStart: meta.from,
				eventCount: 1,
				groupValue: null,
			};
			return Response.json(
				parsed.pathname.endsWith("/series")
					? { success: true, data: [row], meta }
					: { success: true, data: [], pagination: { nextCursor: null } },
			);
		},
	}).account("payer");
	const filters = { featureKey: "tokens", dimensions: { spot: false } };
	const summary = await usage.series({ ...filters, interval: "week", groupBy: "entity" });
	assert(
		summary.nextCursor === "more" && summary.items[0].quantity === "-2.000000001",
		"exact signed series page",
	);
	const events = await usage.listEvents({ ...filters, accountOnly: true });
	assert(events.nextCursor === null, "usage event pagination");
	const originalFetch = globalThis.fetch;
	try {
		globalThis.fetch = async function () {
			assert(this === globalThis, "global fetch retains its receiver");
			return ok({ id: "payer", createdAt: "2026-10-01T00:00:00.000Z" });
		};
		const standard = createQuotum({ baseUrl: "https://example.test", apiKey: "fake-test-key" });
		assert((await standard.account("payer").get()).id === "payer", "global fetch path");
	} finally {
		globalThis.fetch = originalFetch;
	}
	Object.defineProperty(globalThis, "document", { value: {}, configurable: true });
	try {
		try {
			createQuotum({ baseUrl: "https://example.test", apiKey: "fake-test-key" });
			throw new Error("expected browser refusal");
		} catch (error) {
			assert(error.code === "UNSUPPORTED_RUNTIME", "DOM browser refusal");
		}
	} finally {
		Reflect.deleteProperty(globalThis, "document");
	}
	const { track } = createQuotum({
		baseUrl: "https://example.test",
		apiKey: "test",
		fetch: async (url, init) => {
			assert(url.endsWith("/usage/track") && init.method === "POST", "track operation");
			assert(new Headers(init.headers).get("idempotency-key") === "job/packed", "track key");
			const body = JSON.parse(init.body);
			assert(body.value === "1" && body.entityId === "child", "scoped tracking input");
			const tracked = { ...outcome, operation: "track" };
			delete tracked.allowed;
			return ok(tracked);
		},
	})
		.account("payer/a")
		.entity("child");
	const report = await track({ featureId: "credits", value: 1n, operationId: "job/packed" });
	assert(report.receiptId === "ur_test" && !("allowed" in report), "post-fact receipt");
	return { assertions };
}
