import type { operations } from "./generated/http.js";

type Data<T> = T extends {
	responses: { 200: { content: { "application/json": { data: infer D } } } };
}
	? D
	: T extends { responses: { 201: { content: { "application/json": { data: infer D } } } } }
		? D
		: never;

export type CustomerDirectory = Data<operations["getV1AdminCustomers"]>;
export type CustomerFilters = NonNullable<operations["getV1AdminCustomers"]["parameters"]["query"]>;
export type CustomerProfile = Data<operations["getV1CustomerProfile"]>;
export type CustomerUpdate =
	operations["patchV1CustomerProfile"]["requestBody"]["content"]["application/json"];
export type CustomerDetails = Pick<CustomerUpdate, "name" | "email" | "metadata">;
export type EntityEdit =
	operations["patchV1CustomerEntity"]["requestBody"]["content"]["application/json"];
export type EntityUpdate = Omit<Extract<EntityEdit, { action: "update" }>, "action">;
export type EntityVersion = { version: number };
export type BillingAccount = Data<operations["getV1BillingAccountsByBillingAccountId"]>;
export type Entity = Data<operations["getV1BillingAccountsByBillingAccountIdEntitiesByEntityId"]>;
export type CheckResult = Data<operations["postV1BillingAccountsByBillingAccountIdUsageCheck"]>;
export type ConsumeResult = Data<operations["postV1BillingAccountsByBillingAccountIdUsageConsume"]>;
export type TrackResult = Data<operations["postV1BillingAccountsByBillingAccountIdUsageTrack"]>;
export type ReserveResult = Data<
	operations["postV1BillingAccountsByBillingAccountIdUsageReservations"]
>;
export type ConfirmResult = Data<
	operations["postV1BillingAccountsByBillingAccountIdUsageReservationsByReservationIdConfirm"]
>;
export type ReleaseResult = Data<
	operations["postV1BillingAccountsByBillingAccountIdUsageReservationsByReservationIdRelease"]
>;
export type Reservation = Data<
	operations["getV1BillingAccountsByBillingAccountIdUsageReservationsByReservationId"]
>;
export type UsageReceipt = Data<
	operations["getV1BillingAccountsByBillingAccountIdUsageReceiptsByReceiptId"]
>;
export type ReceiptDeductionPage = Data<
	operations["getV1BillingAccountsByBillingAccountIdUsageReceiptsByReceiptIdDeductions"]
>;
export type UsageOperation = "consume" | "track" | "reserve" | "confirm" | "release";
export interface UsageOutcomes {
	consume: ConsumeResult;
	track: TrackResult;
	reserve: ReserveResult;
	confirm: ConfirmResult;
	release: ReleaseResult;
}
export type OperationResult<K extends UsageOperation = UsageOperation> = {
	[P in K]: { operation: P; operationId: string } & (
		| { status: "processing"; outcome: null; completedAt: null }
		| { status: "completed"; outcome: UsageOutcomes[P]; completedAt: string }
	);
}[K];

export type Value = string | number | bigint;
export type Fetch = (input: string, init: RequestInit) => Promise<Response>;
export interface RequestOptions {
	signal?: AbortSignal;
	timeoutMs?: number;
	maxRetries?: number;
	requestId?: string;
}
export interface QuotumOptions {
	baseUrl: string;
	apiKey: string;
	fetch?: Fetch;
	timeoutMs?: number;
	maxRetries?: number;
}
type Body<K extends keyof operations> = operations[K] extends {
	requestBody: { content: { "application/json": infer B } };
}
	? B
	: never;
export type PricingStatus = Data<operations["getPricing"]>;
export type SimulationInput = Body<"simulatePricing">;
export type Dimensions = NonNullable<SimulationInput["dimensions"]>;
export type Simulation = Data<operations["simulatePricing"]>;
export type PricingReview = Body<"previewPricing">;
export type PricingExecution = Body<"executePricing">;
export type Catalog = Data<operations["getV1Catalog"]>;
export type CatalogFilters = NonNullable<operations["getV1Catalog"]["parameters"]["query"]>;
export type CommercialInput =
	Body<"postV1BillingAccountsByBillingAccountIdCommercialActionsPreview">;
export type CommercialPreview = Data<
	operations["postV1BillingAccountsByBillingAccountIdCommercialActionsPreview"]
>;
export type CommercialExecution = Body<"postV1BillingAccountsByBillingAccountIdCommercialActions">;
type ExecuteResponses =
	operations["postV1BillingAccountsByBillingAccountIdCommercialActions"]["responses"];
export type CommercialResult = ExecuteResponses[200 | 202]["content"]["application/json"]["data"];
export interface CheckInput {
	dimensions?: Dimensions;
	featureId: string;
	value?: Value;
	occurredAt?: string;
}
export interface ConsumeInput extends CheckInput {
	value: Value;
	operationId: string;
}
export type TrackInput = ConsumeInput;
export interface ReserveInput {
	dimensions?: Dimensions;
	featureId: string;
	value: Value;
	operationId: string;
	expiresInSeconds?: number;
}
export interface ReleaseInput {
	reservationId: string;
	operationId: string;
}
export interface ConfirmInput extends ReleaseInput {
	value: Value;
}
export interface GetOperationInput<K extends UsageOperation = UsageOperation> {
	operation: K;
	operationId: string;
}
export interface ReceiptDeductionsInput {
	receiptId: string;
	cursor?: string;
	limit?: number;
}
export interface UsageHandle {
	check(input: CheckInput, options?: RequestOptions): Promise<CheckResult>;
	consume(input: ConsumeInput, options?: RequestOptions): Promise<ConsumeResult>;
	track(input: TrackInput, options?: RequestOptions): Promise<TrackResult>;
	reserve(input: ReserveInput, options?: RequestOptions): Promise<ReserveResult>;
	confirm(input: ConfirmInput, options?: RequestOptions): Promise<ConfirmResult>;
	release(input: ReleaseInput, options?: RequestOptions): Promise<ReleaseResult>;
	getReservation(reservationId: string, options?: RequestOptions): Promise<Reservation>;
	getOperation<K extends UsageOperation>(
		input: GetOperationInput<K>,
		options?: RequestOptions,
	): Promise<OperationResult<K>>;
	getReceipt(receiptId: string, options?: RequestOptions): Promise<UsageReceipt>;
	listReceiptDeductions(
		input: ReceiptDeductionsInput,
		options?: RequestOptions,
	): Promise<ReceiptDeductionPage>;
}
export interface EntityHandle extends UsageHandle {
	update(input: EntityUpdate, options?: RequestOptions): Promise<Entity>;
	archive(input: EntityVersion, options?: RequestOptions): Promise<Entity>;
	restore(input: EntityVersion, options?: RequestOptions): Promise<Entity>;
	create(
		input: { kind: string; metadata?: Record<string, unknown> },
		options?: RequestOptions,
	): Promise<Entity>;
	get(options?: RequestOptions): Promise<Entity>;
}
export type ScheduleList = Data<operations["listSubscriptionSchedules"]>;
export type SubscriptionSchedule = Data<operations["getSubscriptionSchedule"]>;
export type ScheduleOperation = Data<operations["getScheduleOperation"]>;
export type ScheduleIntent = Extract<
	CommercialInput["intent"],
	{ kind: "subscription_schedule" | "subscription_composite" }
>;
export type ScheduleReceipt = Extract<CommercialResult, { kind: "subscription_schedule" }>;
type SeriesResponse =
	operations["getV1BillingAccountsByBillingAccountIdUsageSeries"]["responses"][200]["content"]["application/json"];
export type UsagePoint = SeriesResponse["data"][number];
export type UsageEvent = Data<
	operations["getV1BillingAccountsByBillingAccountIdUsageEvents"]
>[number];
export type UsageSeriesPage = SeriesResponse["meta"] & {
	items: UsagePoint[];
	nextCursor: string | null;
};
export type UsageEventPage = { items: UsageEvent[]; nextCursor: string | null };
interface AnalyticsFilters {
	featureKey?: string;
	walletFeatureKey?: string;
	entityId?: string;
	accountOnly?: true;
	dimensions?: Record<string, string | boolean | number | null>;
	from?: string;
	to?: string;
	limit?: number;
	cursor?: string;
}
export interface UsageSeriesInput extends AnalyticsFilters {
	interval?: SeriesResponse["meta"]["interval"];
	groupBy?: "entity" | `dimension.${string}`;
}
export interface UsageEventsInput extends AnalyticsFilters {
	operation?: UsageEvent["operation"];
}
export type CustomerSession = Data<operations["createCustomerSession"]>;
export type SessionInput = Body<"createCustomerSession">;
export type BillingSummary = Data<
	operations["getV1BillingAccountsByBillingAccountIdBillingSummary"]
>;
export type Entitlements = Data<operations["getV1BillingAccountsByBillingAccountIdEntitlements"]>;
export type FeatureBalance = Data<
	operations["getV1BillingAccountsByBillingAccountIdBalancesByFeatureKey"]
>;
type ListInvoices = operations["getV1BillingAccountsByBillingAccountIdInvoices"];
export type BuyerInvoiceFilters = NonNullable<
	operations["listBuyerInvoices"]["parameters"]["query"]
>;
export type BuyerInvoicePage = Data<operations["listBuyerInvoices"]>;
export type BuyerInvoice = Data<operations["getBuyerInvoice"]>;
export type BuyerInvoiceLink = Data<operations["getBuyerInvoicePdf"]>;
export type InvoicePage = { items: Data<ListInvoices>; nextCursor: string | null };
export type InvoiceFilters = NonNullable<ListInvoices["parameters"]["query"]>;
export type AccountPlans = Data<operations["listAccountPlans"]>;
export type PlanPreview = Data<operations["previewAccountPlan"]>;
export type PlanPreviewInput = Body<"previewAccountPlan">;
export type PlanFilters = Pick<PlanPreviewInput, "currency" | "includePrivatePlans">;
export type PaymentMethodSummary = Data<operations["getPaymentMethodSummary"]>;
export type PaymentMethodReview = Data<operations["previewPaymentMethodUpdate"]>;
export type PaymentMethodUpdate = Data<operations["getPaymentMethodUpdate"]>;
export type PaymentMethodInput = Body<"previewPaymentMethodUpdate">;
export type PaymentMethodConfirmation = Body<"confirmPaymentMethodUpdate">;
export type Purchase = Data<operations["getPurchase"]>;
export type PurchaseInput = Body<"previewPurchase">;
export type PurchaseOffer = Data<operations["listPurchaseOptions"]>[number];
export type PurchaseQuote = Data<operations["previewPurchase"]>;
export type RenewalChange = Data<operations["getRenewalChange"]>;
export type RenewalInput = Body<"previewRenewalChange">;
export type RenewalOption = Data<operations["listRenewalOptions"]>[number];
export type SeatOption = Data<operations["listSeatOptions"]>[number];
export type SeatChange = Data<operations["getSeatChange"]>;
export type SeatChangeInput = Body<"previewSeatChange">;
export type PlanChange = Data<operations["getPlanChange"]>;
export type PlanChangeInput = Body<"previewPlanChange">;
export type PlanCheckout = Data<operations["getPlanCheckout"]>;
export type PlanCheckoutInput = Body<"startPlanCheckout">;
export interface AccountHandle extends UsageHandle {
	/** Trusted application server only. Authorize the billing manager before every call. */
	readonly paymentMethods: {
		summary(actor: string, options?: RequestOptions): Promise<PaymentMethodSummary>;
		preview(
			input: PaymentMethodInput,
			actor: string,
			options?: RequestOptions,
		): Promise<PaymentMethodReview>;
		confirm(
			input: PaymentMethodConfirmation,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<PaymentMethodUpdate>;
		current(actor: string, options?: RequestOptions): Promise<PaymentMethodUpdate | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<PaymentMethodUpdate>;
		resume(id: string, actor: string, options?: RequestOptions): Promise<PaymentMethodUpdate>;
	};
	readonly purchases: {
		list(
			actor: string,
			filters?: Pick<PurchaseInput, "currency">,
			options?: RequestOptions,
		): Promise<PurchaseOffer[]>;
		preview(input: PurchaseInput, actor: string, options?: RequestOptions): Promise<PurchaseQuote>;
		confirm(
			quoteId: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<Purchase>;
		current(actor: string, options?: RequestOptions): Promise<Purchase | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<Purchase>;
		resume(id: string, actor: string, options?: RequestOptions): Promise<Purchase>;
		expire(id: string, actor: string, options?: RequestOptions): Promise<Purchase>;
	};
	readonly renewalChanges: {
		list(actor: string, options?: RequestOptions): Promise<RenewalOption[]>;
		preview(input: RenewalInput, actor: string, options?: RequestOptions): Promise<RenewalChange>;
		confirm(
			quoteId: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<RenewalChange>;
		current(actor: string, options?: RequestOptions): Promise<RenewalChange | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<RenewalChange>;
	};
	readonly planChanges: {
		preview(input: PlanChangeInput, actor: string, options?: RequestOptions): Promise<PlanChange>;
		confirm(
			quoteId: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<PlanChange>;
		current(actor: string, options?: RequestOptions): Promise<PlanChange | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<PlanChange>;
		resume(id: string, actor: string, options?: RequestOptions): Promise<PlanChange>;
		undo(
			id: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<PlanChange>;
	};
	readonly seatChanges: {
		list(actor: string, options?: RequestOptions): Promise<SeatOption[]>;
		preview(input: SeatChangeInput, actor: string, options?: RequestOptions): Promise<SeatChange>;
		confirm(
			quoteId: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<SeatChange>;
		current(actor: string, options?: RequestOptions): Promise<SeatChange | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<SeatChange>;
		resume(id: string, actor: string, options?: RequestOptions): Promise<SeatChange>;
		undo(
			id: string,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<SeatChange>;
	};
	readonly planCheckouts: {
		start(
			input: PlanCheckoutInput,
			actor: string,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<PlanCheckout>;
		current(actor: string, options?: RequestOptions): Promise<PlanCheckout | null>;
		get(id: string, actor: string, options?: RequestOptions): Promise<PlanCheckout>;
		resume(id: string, actor: string, options?: RequestOptions): Promise<PlanCheckout>;
		expire(id: string, actor: string, options?: RequestOptions): Promise<PlanCheckout>;
	};
	readonly plans: {
		list(filters?: PlanFilters, options?: RequestOptions): Promise<AccountPlans>;
		preview(input: PlanPreviewInput, options?: RequestOptions): Promise<PlanPreview>;
	};
	readonly sessions: {
		create(input: SessionInput, options?: RequestOptions): Promise<CustomerSession>;
		refresh(
			sessionId: string,
			refreshToken: string,
			options?: RequestOptions,
		): Promise<CustomerSession>;
		revoke(sessionId: string, options?: RequestOptions): Promise<{ revoked: true }>;
	};
	billingSummary(options?: RequestOptions): Promise<BillingSummary>;
	entitlements(options?: RequestOptions): Promise<Entitlements>;
	readonly balances: { get(featureKey: string, options?: RequestOptions): Promise<FeatureBalance> };
	readonly invoices: {
		/** Only call from a trusted backend after verifying the billing manager for this account. */
		readonly selfService: {
			list(
				actor: string,
				filters?: BuyerInvoiceFilters,
				options?: RequestOptions,
			): Promise<BuyerInvoicePage>;
			get(id: string, actor: string, options?: RequestOptions): Promise<BuyerInvoice>;
			pdf(id: string, actor: string, options?: RequestOptions): Promise<BuyerInvoiceLink>;
			/** Open Stripe's hosted invoice. This does not initiate a charge or confirm settlement. */
			pay(id: string, actor: string, options?: RequestOptions): Promise<BuyerInvoiceLink>;
		};
		list(filters?: InvoiceFilters, options?: RequestOptions): Promise<InvoicePage>;
	};

	readonly usage: {
		series(input?: UsageSeriesInput, options?: RequestOptions): Promise<UsageSeriesPage>;
		listEvents(input?: UsageEventsInput, options?: RequestOptions): Promise<UsageEventPage>;
	};
	readonly schedules: {
		list(
			input?: { limit?: number; cursor?: string },
			options?: RequestOptions,
		): Promise<ScheduleList>;
		get(scheduleId: string, options?: RequestOptions): Promise<SubscriptionSchedule>;
		operation(operationId: string, options?: RequestOptions): Promise<ScheduleOperation>;
	};
	readonly commercial: {
		preview(input: CommercialInput, options?: RequestOptions): Promise<CommercialPreview>;
		execute(
			input: CommercialExecution,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<CommercialResult>;
	};
	createWithProfile(input: CustomerDetails, options?: RequestOptions): Promise<BillingAccount>;
	getProfile(options?: RequestOptions): Promise<CustomerProfile>;
	update(input: CustomerUpdate, options?: RequestOptions): Promise<CustomerProfile>;
	listEntities(input?: { includeArchived?: boolean }, options?: RequestOptions): Promise<Entity[]>;
	create(options?: RequestOptions): Promise<BillingAccount>;
	get(options?: RequestOptions): Promise<BillingAccount>;
	entity(entityId: string): EntityHandle;
}
export interface OperatorOptions extends QuotumOptions {
	operatorKey: string;
	actor: string;
}
export interface Operator {
	account(billingAccountId: string): {
		readonly schedules: {
			retry(
				operationId: string,
				idempotencyKey: string,
				options?: RequestOptions,
			): Promise<ScheduleOperation>;
		};
	};
	readonly pricing: {
		preview(input?: PricingReview, options?: RequestOptions): Promise<PricingStatus>;
		execute(
			input: PricingExecution,
			idempotencyKey: string,
			options?: RequestOptions,
		): Promise<PricingStatus>;
	};
}
export interface Quotum {
	readonly catalog: { list(input?: CatalogFilters, options?: RequestOptions): Promise<Catalog> };
	readonly pricing: {
		get(input?: { billingAccountId?: string }, options?: RequestOptions): Promise<PricingStatus>;
		simulate(input: SimulationInput, options?: RequestOptions): Promise<Simulation>;
	};
	readonly support: {
		readonly customers: {
			list(input?: CustomerFilters, options?: RequestOptions): Promise<CustomerDirectory>;
		};
	};
	account(billingAccountId: string): AccountHandle;
}
