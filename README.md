# Quotum JavaScript and TypeScript SDK

`@quotumapp/sdk` is the backend client for [Quotum](https://github.com/quotumapp/quotum).
One TypeScript implementation emits ESM JavaScript and declarations, targeting ES2022 with no
runtime dependencies. Licensed under Apache-2.0.

Use SDK `0.1.0-rc.11` with Quotum API and workers v0.55.0 for the billing page.
[Tracking completed work](#record-completed-work) requires at least rc.5 and
[Quotum v0.49.0](https://github.com/quotumapp/quotum/releases/tag/v0.49.0).
Upgrade readers to handle the
`track` operation before sending reports. Older versions can reject a page that contains
a tracked event. The SDK also supports customer usage analytics, subscription schedules,
composite changes, dimensional pricing, multi-currency price books, customer management,
known-cost usage and AI reservations.
Use the matching API and worker release for scheduling and operator recovery.
[`contracts/v1/source.json`](contracts/v1/source.json) records the API revision and digest. A `workingTree` entry identifies a local preview.
The generated HTTP types include affiliates and referrals. Runtime helpers for those operations
remain [planned](SURFACE.md).

## Customer billing page preview

SDK `0.1.0-rc.11` targets Quotum API v0.55.0 for account card updates,
issued invoice details, PDFs and payments on Stripe.
SDK `0.1.0-rc.10` and Quotum API v0.54.0 added renewal controls, seats and purchases.
SDK `0.1.0-rc.9` and Quotum API v0.53.0 added self-service plan changes.
API v0.52.0 added first checkout. Quotum v0.51.0 added
plan comparisons and estimates.
Customer sessions require API v0.50.0 or later. SDK rc.5 predates these features.
Run the
[HTTPS billing page example](examples/billing-page/README.md) to try the flow.

On your backend, use your signed-in user's authorized account and a configured HTTPS origin.
Keep the full project key and the refresh token on the server.

```ts
const account = quotum.account("acme");
const pair = await account.sessions.create({ origin: "https://app.example.com" });
// Store pair securely against the application login. Return only these fields.
const { sessionId, accessToken, accessExpiresAt } = pair;
```

Refresh with `account.sessions.refresh(sessionId, pair.refreshToken)` under a per-login
lock and atomically save the replacement pair. Revoke with `account.sessions.revoke(sessionId)`
on logout. Creation and refresh run once even if retries are configured. A lost refresh
response requires revocation and a new login. Reusing a spent token revokes the session.

For an entity, pass `entityId` alongside `origin`. This limits the browser to its own
usage events, series and feature checks. Only account sessions can read summaries and
invoices. A browser uses ordinary `fetch` and holds access in memory for at most five
minutes. A session expires after 24 hours regardless of refreshes.

For trusted server reads, use `account.billingSummary()`, `account.entitlements()`,
`account.balances.get(featureKey)` or `account.invoices.list({ limit: 25 })`. Invoice pages
return `items` and `nextCursor`. These responses contain server-only fields.

### Compare plans and estimate an upgrade

Use `account.plans.list()` with a read-only or full backend key and `account.plans.preview()`
with a full key. Public plans are the default. Where your application authorizes access
to negotiated prices, pass `includePrivatePlans: true` to both methods. For direct
browser reads this choice is made once on the backend in `account.sessions.create`.

```ts
const { plans } = await account.plans.list();
const plan = plans.find(p => p.action === "upgrade" && p.planKey === "team");
if (plan) {
  const estimate = await account.plans.preview({
    planKey: plan.planKey,
    version: plan.version,
    quantities: { seats: 8 },
  });
  // An unavailable amount is null. A negative proration is a credit.
  console.log(estimate.dueNowMinor, estimate.recurringMinor, estimate.currency);
}
```

Use the licensed feature keys and bounds from `plan.prices`. Omit `quantities` for a
flat base plan. An optional `currency` must match the account's currency lock. Use
the same currency for the list and the estimate. On `PLAN_NOT_AVAILABLE` reload the
list. Estimates never authorize a purchase or return an execution token. For a first subscription, follow the checkout flow below.
For an eligible existing subscription, [quote a plan change](#change-an-existing-stripe-plan).

### Start a Stripe subscription on the backend

Use a full project key. Enable the current base plan version in the merchant catalog.
Show the preview and trial terms first. After explicit confirmation, authorize the
account and purchase again on your backend. Derive a stable buyer ID from the signed-in
user. Keep a unique request key for each confirmed selection and reuse it on retries.

```ts
// Values captured from the reviewed preview and your authenticated server context.
const receipt = await account.planCheckouts.start(
  { planKey, version, quantities, reviewFingerprint },
  buyerId,
  requestKey,
);
if (receipt.status === "open" && receipt.url) {
  // Redirect this buyer privately. Never log or persist the URL.
}
const latest = await account.planCheckouts.get(receipt.id, buyerId);
```

Carry over the same optional currency and server-approved private plan permission.
Use `current(buyerId)` to recover a pending purchase. Only the original buyer can
`resume(id, buyerId)` to retrieve a link. An authorized billing user can request
`expire(id, buyerId)` and must check the returned state. A browser return or local
expiry timer never proves payment. Wait for `activated` and reload entitlements.
Route `requires_review` to support and keep the purchase on hold.

## Buy a recurring add-on or a credit pack

Enable the published Stripe add-on version or credit pack revision in the
merchant catalog. Derive the billing account and buyer on your server and
authorize that buyer for purchases on every call. A fixed-price add-on needs
a compatible paid base and renews separately. A credit pack is paid once
and can be offered without a subscription.

```ts
const purchases = account.purchases;
const options = await purchases.list(buyerId);
const chosen = options.find(item => item.kind === "credit_pack" && item.key === packKey);
if (chosen) {
  const { kind, key, version } = chosen;
  const quote = await purchases.preview({ kind, key, version }, buyerId);
  // Show the price, tax handling, renewal terms or credit quantity and expiry.
  // After explicit approval, persist the quote ID and operation key before sending.
  const receipt = await purchases.confirm(quote.quoteId, buyerId, operationKey);
}
```

When selecting a price book, pass the same `currency` to `list` and `preview`.
Use `purchases.list(buyerId, { currency: "EUR" })` and include `currency: "EUR"`
alongside `kind`, `key` and `version` in the preview input.

A quote expires after ten minutes. Retry uncertain confirmation with the
same buyer, quote and key. Find a pending checkout with `current(buyerId)`.
Use `get(id, buyerId)` for the last confirmed purchase even after it finishes.
Only the initiating buyer can retrieve a fresh link with `resume(id, buyerId)`
while `canResume` is true. Never save or log the URL. A billing manager can
request `expire(id, buyerId)`. Read the resulting status because payment may
already have completed. Wait for `activated` before refreshing access or
balances. Direct `requires_review` to support and avoid starting a replacement.
A full refund before fulfillment closes a credit pack without granting credits.
A later refund can change the balance even if the receipt says `activated`.

## Show issued invoices

Enable **Plans → Customer billing → Invoice history** in the project
environment. Verify the signed-in billing manager and account on your
server for every call. Use a full backend credential.

```ts
const invoices = account.invoices.selfService;
const page = await invoices.list(managerId, { status: "paid", limit: 10 });
if (page.nextCursor) {
  await invoices.list(managerId, { status: "paid", limit: 10, cursor: page.nextCursor });
}
const detail = await invoices.get(invoiceId, managerId);
if (detail.canDownloadPdf && requestedByManager) {
  const { url } = await invoices.pdf(invoiceId, managerId);
  // Redirect immediately. Never log, persist, prefetch or cache this URL.
}
```

Use local invoice UUIDs and the same filter on each page. Supported
statuses are `open`, `paid`, `void` and `uncollectible`. Treat null amounts
as unknown. Format minor units in the invoice currency. Preserve provider
totals and show a warning for `linesTruncated`. Invoice access alone
permits downloads for paid and void invoices. Get a fresh link on each
click and handle a changed or unavailable invoice by refreshing.
Keep the older `GET /invoices/{invoiceId}` merchant response server-side. It
can include confidential provider references and links.

## Offer payment on Stripe

With the Stripe invoice mirror configured, enable **Invoice payments** in
the same environment as **Invoice history**. Recheck account membership
and billing manager permissions server-side. Show the remaining amount
and let the manager choose **Pay invoice**.

```ts
const invoices = account.invoices.selfService;
const invoice = await invoices.get(invoiceId, managerId);
if (invoice.canPay && requestedByManager) {
  const { url } = await invoices.pay(invoice.id, managerId);
  // Redirect to Stripe immediately with no-store and no-referrer headers.
}
```

An issued open invoice requires verified delivery or a failed or
authentication-required automatic payment. The backend checks the
outstanding amount and current payment state again before issuing a
link. An eligible unpaid PDF has the same guard. Never store or log the
URL. The link opens Stripe's hosted invoice page without initiating a
charge. Refresh the invoice after Stripe reports settlement. A card
change, a redirect and query parameters are insufficient proof.

## Update an account card

Enable **Plans → Customer billing → Card updates** and use a full backend
credential. Check the signed-in user's billing role and account membership
on each request. Use the same opaque actor ID throughout.

```ts
const cards = account.paymentMethods;
const summary = await cards.summary(managerId);
const review = await cards.preview({ currency: "usd" }, managerId);
// Show the current card, overrides and future-charge terms before consent.
const { currency, reviewFingerprint } = review;
const setup = await cards.confirm({ currency, reviewFingerprint }, managerId, operationKey);
```

`hasDefault` with a null `card` denotes a different payment method.
Show each subscription in `overrides` and flag any additional ones counted
by `overrideCount`. They keep their separate payment methods.
Redirect the initiating manager to `setup.url` if present. Keep the URL
out of logs and storage. Confirm within ten minutes and reuse the exact
body and key for a retry. Refresh the review if terms changed.

Use `cards.current(managerId)` to find pending work and
`cards.get(setup.id, managerId)` to check status. Only offer
`cards.resume(setup.id, managerId)` when `canResume` is true. Wait for
`completed` and reload the summary even if the return URL claims success.
This updates the Stripe account default for future charges. Outstanding
invoices need a separate payment.

## Cancel or resume renewal

Enable renewal controls on the subscribed Stripe plan or add-on version in
**Plans → Subscription controls**. Check the signed-in buyer's billing role
on the backend before every call. Show the period end, remaining access and
postpaid settlement date before asking for confirmation.

```ts
const renewals = account.renewalChanges;
const options = await renewals.list(buyerId);
const selected = options.find(item => item.subscriptionId === selection);
if (selected && !selected.blockedReason) {
  const { subscriptionId, action } = selected;
  const quote = await renewals.preview({ subscriptionId, action }, buyerId);
  // After explicit approval, persist the quote ID and operation key before sending.
  const receipt = await renewals.confirm(quote.quoteId, buyerId, operationKey);
}
```

`cancel` stops renewal at period end. `resume` keeps the subscription before
that date. Neither issues a refund. Cancel dependent add-ons first and resume
the base first. Retry an uncertain confirmation with the same buyer, quote
and key. Use `renewals.current(buyerId)` for an unresolved attempt and
`renewals.get(quoteId, buyerId)` for its receipt. Only `applied` confirms the
change. Route `requires_review` to support and reload access from Quotum.

## Change licensed seat quantities

Enable **Seat changes** on the subscribed version and authorize the buyer on
your backend before every request. Use the total seats the customer wants.

```ts
const seats = account.seatChanges;
const options = await seats.list(buyerId);
const quote = await seats.preview({ featureKey: "licensed_seats", quantity: 9 }, buyerId);
// After the buyer approves the new total, charges and timing.
const receipt = await seats.confirm(quote.quoteId, buyerId, operationKey);
```

Show the assigned count and allowed range from `options`. Increases require
payment before new seats become available. Reductions take effect at renewal.
New assignments must fit a scheduled reduction. The plan version and current
allowance stay the same. Use `seats.current(buyerId)` and
`seats.get(receipt.id, buyerId)` for recovery. Reuse the same quote, buyer and
key on an uncertain confirmation. Only the buyer can call
`seats.resume(receipt.id, buyerId)` for payment. Never store the link.
When `canUndo` is true, a billing manager can use
`seats.undo(receipt.id, managerId, undoKey)`. Check the resulting receipt
before refreshing capacity. Route `requires_review` to support.

## Change an existing Stripe plan

Use a full project key on the server. Check the buyer's billing role on every
request. Both versions need separate change permission. Choose an offer with
`changeEligible` and preserve the listed seat counts.

```ts
const changes = account.planChanges;
const quote = await changes.preview({
  planKey: offer.planKey, version: offer.version,
  quantities: offer.changeQuantities
}, buyerId);

// After the buyer reviews the amounts, timing, seat counts and allowance reset.
const receipt = await changes.confirm(quote.quoteId, buyerId, operationKey);
```

Keep that key and quote ID for retries. Use `changes.current(buyerId)` to find
an outstanding change or `changes.get(receipt.id, buyerId)` to read its outcome.
When `canResume` is true the buyer can call `changes.resume(receipt.id, buyerId)`
for a fresh payment link. Never log or persist the link. Check for `applied`
before changing access. When `canUndo` is true an authorized manager can send
`changes.undo(receipt.id, managerId, undoKey)` before renewal. `cancelled`
confirms that the downgrade was undone. Route `requires_review` to support.

## Inspect recorded usage

Use an account handle with a read-only or full server key. Select a feature before grouping or
filtering on its declared pricing dimensions. String, integer and boolean values stay distinct.
Use `null` for a missing dimension and `accountOnly: true` for events without an entity.

```ts
const { usage } = quotum.account("acme");
const filters = { featureKey: "tokens", dimensions: { spot: false } };
const query = { ...filters, interval: "week", groupBy: "dimension.gpu" } as const;
const page = await usage.series(query);
const first = page.items[0];
if (first && first.groupValue !== undefined) {
  const events = await usage.listEvents({
    ...filters, from: page.from, to: page.to,
    ...(first.walletFeatureKey === undefined ? {} : { walletFeatureKey: first.walletFeatureKey }),
    dimensions: { ...filters.dimensions, gpu: first.groupValue },
  });
  // events.items and events.nextCursor cover this group across the requested range.
}
if (page.nextCursor) {
  const next = await usage.series({ ...query, cursor: page.nextCursor });
}
```

Series return `items`, `from`, `to`, `interval` and `nextCursor`. A `retainedFrom` value warns
that earlier history may be incomplete. The default is 30 days and the maximum is 90.
UTC weeks start on Monday. Group by `entity` or one `dimension.<key>`. Use exact decimal
arithmetic for signed quantities and keep distinct meters and wallets separate. Request a
smaller `limit` for large events. The SDK reads one page per call.

## Review a subscription schedule

Use a Stripe-linked account and published recurring prices. Each subscription keeps its own invoice.
Review the returned quantities, phase dates and recurring amounts before confirming.

```ts
const account = quotum.account("acme");
const preview = await account.commercial.preview({
  intent: {
    kind: "subscription_schedule",
    change: {
      action: "set",
      externalSubscriptionId: "sub_example",
      phases: [
        { startsAt: "2030-01-01T00:00:00Z", planKey: "team", quantities: { seats: 6 } },
        { startsAt: { afterPeriods: 3 }, planKey: "team", quantities: { seats: 10 } }
      ]
    }
  }
});
// After approval, reuse the same key for any retry of this exact review.
const receipt = await account.commercial.execute({ previewToken: preview.previewToken }, "review-124");
if (receipt.kind === "subscription_schedule") {
  const operation = await account.schedules.operation(receipt.operationId);
  console.log(operation.status, operation.steps);
}
```

For multiple subscriptions use `subscription_composite` and a `changes` array. Inspect
`account.schedules.list()` or `account.schedules.get(scheduleId)` for current status.
For long histories, use `account.schedules.list({ limit: 10 })` and pass the returned
`nextCursor` as `cursor` until it is null. The maximum page size is 25.
Review partial results first. An authorized operator can use
`operator.account(id).schedules.retry(operationId, key)` to retry unresolved steps.
See [subscription schedules](https://github.com/quotumapp/quotum/blob/v0.47.0/docs/subscriptions.md#subscription-schedules-and-composite-changes)
for end dates, release, cancellation and recovery.

## Pricing preview

Send the same typed dimensions to check, consume, track and reserve. Confirm a reservation by
ID and quantity. Its saved rate applies even if the published catalog changes.

```ts
const account = quotum.account("acme");
const meter = { featureId: "gpu_hours", value: "10", dimensions: {gpu: "H100", spot: true} };
const decision = await account.check(meter);
if (decision.kind === "metered") console.log(decision.pricing, decision.rated);
const book = await quotum.catalog.list({ provider: "stripe", channel: "web" });
const status = await quotum.pricing.get({billingAccountId: "acme"});
const preview = await account.commercial.preview({
  intent: {kind: "checkout_plan", planKey: "premium", currency: "EUR"},
});
// After the customer accepts the preview, use a stable key for this purchase.
await account.commercial.execute({ previewToken: preview.previewToken }, purchaseId);
```

Use `quotum.pricing.simulate({catalog, featureKey, quantity, dimensions})` for a draft.
Include a plan key and currency to quote overage. In an authorized operator service,
import `createOperator` and pass `{baseUrl, apiKey, operatorKey, actor}`. Review the result of
`operator.pricing.preview({})` before calling `operator.pricing.execute({reviewHash}, key)`.
To reconcile mixed paid history, include the same billing account ID and currency in
both calls. Each environment needs its own review. See the
[pricing guide](https://github.com/quotumapp/quotum/blob/v0.47.0/docs/pricing.md).

## Installation

The [release workflow](https://github.com/quotumapp/quotum-js/actions/workflows/release.yml)
publishes previews under `next`. Pin the version matching API v0.55.0.

```sh
npm install --save-exact @quotumapp/sdk@0.1.0-rc.11
```

For local testing, run `bun run pack:preview` in this checkout and install the resulting
`quotumapp-sdk-0.1.0-rc.11.tgz` archive in the backend.

## Upgrading from rc.0 or rc.1

The earlier GitHub tarballs used `@quotum/sdk`. Replace that dependency and its imports with
`@quotumapp/sdk`. The two npm scopes belong to different projects. The runtime API is unchanged
from rc.1.

### Additional changes since rc.0

The account and entity method signatures are unchanged. If you use `HttpOperations` or
`HttpPaths` directly, review the [API upgrade notes](https://github.com/quotumapp/quotum/blob/v0.43.0/docs/upgrade-transitions.md#canonical-only-catalogs).
Catalog writes now require canonical fields such as `expiry` for top-ups. Operator calls such as
subscription reconciliation now require `X-Billing-Actor`.

Before upgrading, reconcile any outstanding rc.0 operations whose ID is exactly `.` or `..`.
Use the original client and API with the same operation ID and identical input for any replay.
These IDs cannot be looked up by URL, and rc.1 and later reject them before dispatch. A replacement ID
can charge for the same work twice.

## Record completed work

Choose `track` when work can run without advance approval. A full backend key is required.
The consumable meter must have explicitly allowed postpaid overage or effective unlimited
usage. A finite hard quota, credit wallet, debt block, hard usage limit or applicable spend
limit rules out tracking even if the requested quantity would fit. An unsupported operation
throws `FEATURE_OPERATION_UNSUPPORTED`. Never switch to tracking after a denied authorization.

```ts
const subject = quotum.account("acme").entity("team-a");
const result = await subject.track({
  featureId: "gpu_seconds", value: "12.5", operationId: "render-742",
  dimensions: { gpu: "H100" },
});
const receipt = await subject.getReceipt(result.receiptId);
```

For account usage, call `quotum.account("acme").track(input)` directly. Persist one stable
operation ID and the exact input per completed job before sending. If the result is uncertain,
use the same handle and `getOperation({ operation: "track", operationId })` or replay the
same input. Success carries the event ID, receipt ID, recording time, quantities and balance.
There is no authorization verdict. Optional `occurredAt` records event time within the project's
clock skew (default five minutes). The server bills the current window. Use an audited
correction for an error and filter `account.usage.listEvents({ operation: "track" })` for history.

To try [the Node example](https://github.com/quotumapp/quotum-js/blob/v0.1.0-rc.5/examples/track.mjs), install the SDK in a scratch project
and copy the file there. Set `QUOTUM_BASE_URL`, `QUOTUM_API_KEY`, `QUOTUM_ACCOUNT_ID`,
`QUOTUM_FEATURE_ID` and optionally `QUOTUM_ENTITY_ID` for an existing eligible sandbox meter
that accepts the given value without dimensions. Run `node track.mjs render-742 12` twice
and verify that both runs print the same receipt ID.

## Known-cost usage

```js
import { createQuotum, QuotumAmbiguousOperationError } from '@quotumapp/sdk';

// Supply configuration explicitly from your backend's secret store.
const quotum = createQuotum({ baseUrl, apiKey });
const account = quotum.account('customer-123');
await account.create();
const workspace = account.entity('workspace-456');
await workspace.create({ kind: 'workspace' });

const input = { featureId: 'api_calls', value: '3', operationId: job.id };
try {
  const result = await workspace.consume(input);
  if (result.allowed) {
    await performKnownCostWork();
    const receipt = await workspace.getReceipt(result.receiptId);
    // Save the receipt ID with the business operation if you need later reconciliation.
  } else {
    handleDeniedUsage(result.reason);
  }
} catch (error) {
  if (error instanceof QuotumAmbiguousOperationError) {
    // Do not run or charge again under a new operationId.
    // Reconcile with the same scoped handle and identity when connectivity returns.
    const state = await workspace.getOperation({
      operation: error.operation,
      operationId: error.operationId,
    });
    // Compare the completed outcome with the original input before accepting it.
    reconcileJob(state, input);
  } else {
    throw error;
  }
}
```

The same imports work in TypeScript with inferred discriminated results. `result.receiptId` and
`result.usageEventId` exist only in the allowed branch; denied results expose `reason`. Corrections
address the usage event by `usageEventId`. A balance's `granted` and `available` are `null` when
`unlimited: true`, and a meter-limited balance adds its `scope` with `windowStartAt` and
`windowEndAt`. Account and entity handles are immutable, create no network traffic, and support
destructured methods. `create()` performs network I/O.

## Customer management

```ts
const account = quotum.account("acme");
await account.createWithProfile({ name: "Acme", email: "buyer@example.com" });
const profile = await account.getProfile();
await account.update({ version: profile.version, metadata: { region: "EU" } });
const page = await quotum.support.customers.list({ q: "Acme", limit: 25 });
const workspace = account.entity("workspace-1");
const created = await workspace.create({ kind: "workspace" });
const edited = await workspace.update({ version: created.version, metadata: { team: "west" } });
const archived = await workspace.archive({ version: edited.version });
const all = await account.listEntities({ includeArchived: true });
await workspace.restore({ version: archived.version });
```

Continue a list with `page.nextCursor` and the same filters. Omitted profile fields stay
unchanged. Use `null` to clear a contact field and `removeMetadata` to delete selected keys.
Use `account.create(options)` for an empty create-or-get. Versioned mutations disable automatic
retries. After a conflict or lost response, read the record and compare the saved values before
resubmitting. Account and entity IDs stay fixed. Stripe billing details are managed separately.

## Preview methods

- `account.create()` / `account.get()` explicitly create or retrieve a provider-independent account.
  Creation is idempotent and does not replace its email, metadata or creation time.
- `account.entity(id).create({ kind, metadata? })` / `.get()` use the existing entity resource.
  Entity creation/upsert is not retried automatically.
- `account.check({ featureId, value?, occurredAt? })` and `entity.check(...)` are advisory reads.
  Boolean features omit `value`; metered features require it.
- `account.consume({ featureId, value, operationId, occurredAt? })` and `entity.consume(...)`
  authorize and record known-cost usage before work. These return compact outcomes.
- `account.track({ featureId, value, operationId, occurredAt?, dimensions? })` and `entity.track(...)`
  record completed work and return its receipt identity.
- `reserve({ featureId, value, operationId, expiresInSeconds? })` holds an upper bound before work.
- `confirm({ reservationId, value, operationId })` records positive actual usage up to that bound and
  returns a receipt. Zero usage uses `release({ reservationId, operationId })`.
- `getReservation(reservationId)` reads current logical state. Confirm/release first read and verify
  the handle's exact entity scope. All preflight, retries and recovery share one call deadline.
- `getOperation({ operation: 'consume' | 'track' | 'reserve' | 'confirm' | 'release', operationId })` returns
  processing or the exact completed outcome, with the result type narrowed by operation.
- `getReceipt(receiptId)` returns immutable receipt detail; `listReceiptDeductions({ receiptId,
  cursor?, limit? })` returns one page, default 50 and maximum 100. Receipts and cursors are opaque.

Every network method takes optional `{ signal, timeoutMs, maxRetries, requestId }` as its last
argument. All preview operations use project API keys; read-only keys can call reads and checks.
Accounts and entities must exist before usage. Identifiers are case-sensitive and reject surrounding
whitespace and control characters. Operation IDs are 1–200 printable ASCII characters and travel
unchanged in `Idempotency-Key`. The client rejects `.` and `..` before dispatch because recovery
uses the ID as a URL path segment.

Values accept positive `bigint`, safe-integer `number`, or decimal strings. Fractions require strings;
scientific notation, whitespace, zero and negative usage are rejected. Redundant leading and trailing
zeroes normalize before dispatch. Canonical values
allow at most 19 integer digits and nine fractional places; the server enforces each feature's scale.
`occurredAt`, when used, is an ISO timestamp with a timezone and at most millisecond precision.
Usage writes accept declared pricing dimensions only. Use the analytics reads for filters. Entity resource metadata is separate.

## Failures and recovery

Expected denials are successful HTTP responses with `allowed: false`. Other failures throw
`QuotumError` with `code`, `status`, `requestId`, `retryable` and `retryAfterMs` (unavailable transport
values are `null`). Authentication, configuration, invalid input and conflicts are not retried.

A call has one total deadline, default 10 seconds, including response bodies, backoff and lookup.
At most two retries are allowed. Transient network/408/429/500/502/503/504 failures use jitter and
respect `Retry-After`. Usage mutation retries retain the exact canonical body and operation key. An
uncertain outcome triggers one final lookup within the same deadline, including when retries are zero.
An in-progress response moves directly to lookup. Lookup absence does not establish rollback.

Keep the original input with each operation ID, including any `occurredAt` or `expiresInSeconds`.
A lookup does not echo those fields. A retry that returns `409 IDEMPOTENCY_CONFLICT` stops recovery
and surfaces the conflict. During consume, track, reserve and confirm, including automatic recovery,
the SDK checks the returned `usage.value` against the requested quantity. A mismatch during
recovery leaves the operation ambiguous.

Manual `getOperation` calls have no original input to compare against. Before accepting a completed
outcome, compare its feature, quantity and reservation ID where applicable with your saved request.
If you cannot establish a match, reconcile the operation before running work or recording another charge.

Pre-dispatch cancellation throws `REQUEST_ABORTED`. If a dispatched usage mutation may have committed,
abort, deadline expiry or unresolved recovery throws `QuotumAmbiguousOperationError` with account,
entity, operation ID, last request ID and latest known state. No background retries continue after
cancellation. Account creation is safely retryable; arbitrary entity upserts are not automatically retried.

## AI reservation reference application

The runnable [reference app](examples/ai-reservations.mjs) uses real Quotum HTTP and a deterministic
job, so it needs no AI provider account. Complete steps 1–8 of the
[API quickstart](https://github.com/quotumapp/quotum/blob/v0.43.0/docs/quickstart.md), including
publication of the plan examples, and keep its server running. The example defaults to the
quickstart's `api_calls` feature, rated at one `ai_credits` credit per unit. A fresh account receives
100 monthly credits from the free plan when the example creates it.

In the quickstart shell, export the configuration using its existing `TOKEN`, then change to this
SDK checkout and build the package:

```sh
export QUOTUM_BASE_URL=http://localhost:3000
export QUOTUM_API_KEY="$TOKEN"
export QUOTUM_ACCOUNT_ID="sdk-example-$(date +%s)"

# Run these commands from the SDK checkout.
bun install --frozen-lockfile
bun run build
node examples/ai-reservations.mjs --job generation-1 --drop-response confirm
node examples/ai-reservations.mjs --job generation-2 --crash-after-work
node examples/ai-reservations.mjs --job generation-2
node examples/ai-reservations.mjs --job unused-1 --scenario zero
node examples/ai-reservations.mjs --job refused-1 --scenario denied
node examples/ai-reservations.mjs --job expired-1 --scenario expired
```

The partial job reserves 3 units and confirms 2. These small illustrative quantities also fit the
starter catalog's balance after its sample consumption. An optional `QUOTUM_ENTITY_ID` binds the
workflow to a workspace. To use your own meter, set `QUOTUM_FEATURE_ID` (for example,
`model_tokens`) after publishing that feature and funding its allowance or wallet. The API quickstart
does not create `model_tokens`; the example creates accounts and entities, not catalog features.

Jobs persist their feature, identity and measured usage under `.quotum-example/`; rerunning a
measured job confirms it without running work again. A saved job cannot switch features. Files from
older versions without a recorded feature are preserved and refused: reconcile those jobs using the
original example version and its original inputs before starting new jobs. `--drop-response`
accepts `reserve`, `confirm`, or `release` and simulates a lost response after server commit.
The same job ID can identify all three phases because operation kind separates their identities.
An expired reserve replay is an acceptance snapshot: read current state before starting work.

Replace the deterministic job with a provider only after choosing the meter and accounting for all
billable usage in that feature's units in the upper bound, with a sufficient TTL. TTL defaults to
300 seconds, accepts 1–86,400, and cannot be extended. Failed confirmations retain measurements for
recovery and never trigger release.
The example admits one worker per job; after an actual process kill, establish that the worker has
stopped before removing its stale `.lock` directory. A saved `running` phase requires reconciliation:
it never assumes that unmeasured work was unused. This is a reference workflow, not a job queue.

## Runtimes and development

The packed-artifact matrix covers Node.js 22/24, Bun 1.4+, Cloudflare Workers without `nodejs_compat`,
and Deno 2 npm compatibility. DOM browser construction rejects backend credential use. The SDK
reads no environment variables and accepts an explicit `fetch` implementation.

```sh
bun install --frozen-lockfile
bun run quality
bun run build
bun run api:check
bun run pack:preview
bun run test:packed ./quotumapp-sdk-0.1.0-rc.11.tgz --node-lts
bun run test:http /path/to/quotum-api ./quotumapp-sdk-0.1.0-rc.11.tgz
```

Builds use the committed types and work offline. Contract updates are deliberate:

```sh
bun run api:preview /path/to/quotum-api    # explicitly unreleasable local preview
bun run api:update <full-public-api-sha>  # fetch immutable public contract and regenerate
bun run api:check                        # offline provenance/type/coverage check
```

See [the public design](DESIGN.md) and [operation coverage](contracts/v1/coverage.json) for the
complete target. The API owns HTTP schemas and billing semantics. Generated HTTP types describe
all trusted endpoints; runtime methods only expose the implemented preview slice.
