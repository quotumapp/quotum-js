import type { CheckResult, ConsumeResult, HttpOperations, Quotum } from "../src/index.js";

export async function previewUpgrade(quotum: Quotum) {
	const account = quotum.account("payer");
	const { plans } = await account.plans.list({ includePrivatePlans: true });
	const choice = plans.find((p) => p.action === "upgrade");
	if (!choice) return;
	const { planKey, version } = choice;
	const estimate = await account.plans.preview({
		planKey,
		version,
		includePrivatePlans: true,
		quantities: { seats: 8 },
	});
	estimate.dueNowMinor satisfies number | null;
	// @ts-expect-error Advisory estimates carry no execution token.
	estimate.previewToken;
	// @ts-expect-error The selected version is required to detect catalog changes.
	await account.plans.preview({ planKey });
	// @ts-expect-error Entity sessions cannot access account pricing.
	await account.entity("member").plans.list();
}

export async function reporting(quotum: Quotum) {
	const account = quotum.account("billing");
	const input = { featureId: "requests", value: 25n, operationId: "job" };
	const receipt = await account.track(input);
	const result = await account
		.entity("worker")
		.getOperation({ operation: "track", operationId: "job" });
	if (result.status === "completed") result.outcome.receiptId satisfies string;
	// @ts-expect-error Tracking never returns an authorization verdict.
	receipt.allowed;
	// @ts-expect-error Tracking requires a positive value.
	await account.track({ operationId: "job", featureId: "requests" });
	// @ts-expect-error Entity identity is bound by the handle.
	await account.entity("worker").track({ ...input, entityId: "other" });
	return receipt.operation satisfies "track";
}

export function plannedHttpTypes(
	quotum: Quotum,
	summary: HttpOperations["getV1AffiliatesByAffiliateKeySummary"]["responses"][200],
	redemption: HttpOperations["postV1BillingAccountsReferralRedemptions"]["requestBody"],
	reconcile: HttpOperations["postV1AdminReconciliationSubscriptionsRun"]["parameters"],
) {
	const customers: number = summary.content["application/json"].data.customers;
	const channel: "web" | "ios" | "android" = redemption.content["application/json"].channel;
	const actor: string = reconcile.header["X-Billing-Actor"];
	// @ts-expect-error Affiliate HTTP types are available ahead of runtime methods.
	quotum.affiliates.summary("partner");
	// @ts-expect-error Account referral methods are still planned.
	quotum.account("payer").referrals.list();
	return { customers, channel, actor };
}

export async function customerAssertions(quotum: Quotum) {
	const page = await quotum.support.customers.list({
		provider: "stripe",
		status: "active",
		limit: 10,
	});
	for (const row of page.items) {
		const account = quotum.account(row.billingAccountId);
		const profile = await account.getProfile();
		await account.update({ version: profile.version, name: null, removeMetadata: ["obsolete"] });
		// @ts-expect-error Updates need a version.
		await account.update({ email: "test@example.org" });
		// @ts-expect-error The bound account ID cannot change.
		await account.update({ version: 1, billingAccountId: "other" });
		// @ts-expect-error Entity IDs remain stable too.
		await account.entity("seat").update({ version: 1, externalId: "other" });
	}
}
export function typeAssertions(quotum: Quotum, result: ConsumeResult, check: CheckResult) {
	quotum.account("payer").consume({ featureId: "credits", value: "0.125", operationId: "job" });
	quotum.account("payer").consume({ featureId: "credits", value: 1n, operationId: "job" });
	// @ts-expect-error Every consume needs a caller-owned operationId.
	quotum.account("payer").consume({ featureId: "credits", value: 1 });
	// @ts-expect-error Legacy wire names are not public aliases.
	quotum.account("payer").check({ featureKey: "credits", quantity: "1" });
	quotum.account("payer").consume({
		featureId: "credits",
		value: 1,
		operationId: "job",
		// @ts-expect-error No caller metadata on usage.
		metadata: {},
	});
	if (result.allowed) {
		const receipt: string = result.receiptId;
		const usageEventId: string = result.usageEventId;
		void receipt;
		void usageEventId;
		// @ts-expect-error Allowed results omit reason.
		result.reason;
	} else {
		const reason: string = result.reason;
		void reason;
		// @ts-expect-error Denials have no receipt identity.
		result.receiptId;
		// @ts-expect-error Denials record no usage event.
		result.usageEventId;
	}
	// An unlimited quota grants no finite amount.
	const granted: string | null = result.balance.granted;
	const available: string | null = result.balance.available;
	// @ts-expect-error A finite amount may be absent.
	const finite: string = result.balance.available;
	void granted;
	void available;
	void finite;
	if (check.kind === "boolean") {
		// @ts-expect-error Boolean checks have no metered balance.
		check.balance;
	}
}

export async function reservationTypes(quotum: Quotum) {
	const account = quotum.account("payer");
	const reserved = await account.reserve({ featureId: "tokens", value: 100n, operationId: "job" });
	if (reserved.allowed) {
		await account.confirm({
			reservationId: reserved.reservationId,
			value: "60",
			operationId: "job",
		});
	} else {
		// @ts-expect-error A denied reservation has no hold identity.
		reserved.reservationId;
	}
	const result = await account.getOperation({ operation: "confirm", operationId: "job" });
	if (result.status === "completed" && result.outcome.allowed) {
		const receipt: string = result.outcome.receiptId;
		void receipt;
	}
	const released = await account.release({ reservationId: "hold", operationId: "job" });
	// @ts-expect-error Release reports state, not an authorization verdict.
	released.allowed;
	// @ts-expect-error Confirm always needs an actual value.
	account.confirm({ reservationId: "hold", operationId: "job" });
	account.entity("child").reserve({
		featureId: "tokens",
		value: 100,
		operationId: "job",
		// @ts-expect-error Entity scope is bound by the handle, never overridden.
		entityId: "other",
	});
}

export async function pricingAssertions(quotum: Quotum) {
	const account = quotum.account("payer");
	const dimensions = { gpu: "H100", spot: true, region: 3 };
	const meter = { featureId: "gpu_hours", value: "10", dimensions };
	const checked = await account.check(meter);
	if (checked.kind === "metered") checked.pricing?.multipliers.map((rule) => rule.factor);
	await account.entity("workspace").consume({ ...meter, operationId: "consumption" });
	await account.reserve({ ...meter, operationId: "reserve" });
	// @ts-expect-error Confirmations use the saved selection.
	await account.confirm({ reservationId: "hold", operationId: "confirm", value: 1, dimensions });
	// @ts-expect-error Values must be typed scalars.
	await account.check({ ...meter, dimensions: { gpu: ["H100"] } });
	// @ts-expect-error The regular project client has no operator approval method.
	await quotum.pricing.execute({ reviewHash: "review" }, "key");
	const preview = await account.commercial.preview({
		intent: { kind: "checkout_plan", planKey: "pro", currency: "EUR" },
	});
	await account.commercial.execute({ previewToken: preview.previewToken }, "purchase");
}
