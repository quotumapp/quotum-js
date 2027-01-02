# Customer billing page

This local example uses the backend SDK and a plain browser page. It binds to
`127.0.0.1` and serves one configured sandbox account. The sign-in password and
in-memory session store are for a single-process demonstration.

## View issued invoices

Enable **Plans → Customer billing → Invoice history** in sandbox. Set
`DEMO_BILLING_MANAGER=true` and `DEMO_ALLOW_INVOICE_HISTORY=true` on
the demo server. Filter issued invoices by status, page through them and
inspect line items, credits, taxes and amounts remaining. The demo flags
incomplete invoices. A PDF click asks the backend to verify and retrieve
a link for the selected invoice. Keep those links out of logs, caches
and analytics. Turning this setting off leaves the recent summary.
Authorize the signed-in manager against the account on every request
in your own application.

## Pay an outstanding invoice

Configure the Stripe invoice mirror, including verified `invoice.sent`,
`invoice.payment_failed`, `invoice.payment_action_required` and `invoice.paid`
events. With invoice history enabled, switch on **Invoice payments** in
sandbox and set `DEMO_ALLOW_INVOICE_PAYMENTS=true` as well. **Pay invoice**
opens Stripe for an eligible remaining balance. Unpaid PDFs require the
same permission. Leave a pending payment alone and refresh after settlement.
The page ignores success parameters. In production, derive both permissions
from the current signed-in manager and account on every request.

## Update the account card

Enable **Plans → Customer billing → Card updates** in sandbox. Set
`DEMO_BILLING_MANAGER=true` and `DEMO_ALLOW_PAYMENT_METHODS=true` on
the demo server. `DEMO_BILLING_CURRENCY` defaults to `usd`. Start with
a known billing account and configure Stripe Checkout to return to
`/return` on the demo origin. Review the current card and any subscription
exceptions, then continue to Stripe. Use Stripe test cards only.

The demo keeps the buyer, review and retry key on the server. Returning
from Stripe reloads the receipt. An unfinished setup offers **Resume card
setup** across logins. While a setup is pending the example checks the saved
receipt every four seconds. A completed setup changes the customer default for
future charges. Existing invoices remain separate. Replace the demo role
flag with your app's billing-manager authorization for every request.

## Buy add-ons and credit packs

Set `DEMO_ALLOW_PURCHASES=true` for this single sandbox billing manager.
Configure the Stripe Checkout return URLs, run the API and workers and opt
in a published add-on under Plans or credit pack under Top-ups. The page
shows the recurring cadence or the pack quantity and expiry before the buyer
continues to Stripe. A buyer can compare different offers in the same
login. Each quote has its own ID and only one checkout can be pending.
The page recovers an unfinished checkout after sign-in and ignores payment
claims in the return URL. Only verified activation changes
the account. Store the confirmation ID and operation key durably per buyer
and account in a real application. Keep payment links out of storage.

## Stop or keep renewal

Enable renewal on a subscribed Stripe version in **Plans → Subscription
controls** and set `DEMO_ALLOW_RENEWAL_CHANGES=true` on the demo server.
Review **Cancel subscription**, check the end date and confirm. Reload the
page and use **Keep subscription** to restore renewal before the period ends.
The server remembers the last receipt across logins during this process.
Persist the quote ID and retry key per account and buyer in your own backend.
A lost response can still mean success. Read the receipt before retrying.

## Adjust seats

Set `DEMO_ALLOW_SEAT_CHANGES=true` independently of plan switching and enable
**Seat changes** on the subscribed version. Choose a total within the limits.
Review the current seats, assignments, amount due and renewal total. An increase
can require **Resume seat payment** after signing back in. A scheduled reduction
offers **Undo seat reduction** until renewal. Always check the receipt after
returning from payment.

## Switch a subscription

Set `DEMO_ALLOW_PLAN_CHANGES=true` on the server to opt in independently
of `DEMO_ALLOW_CHECKOUT`. Use a sandbox account with one active paid Stripe
subscription. Enable plan changes on both versions in the merchant catalog.
Sign in, review the preserved seats and quoted amounts, then confirm. A payment
challenge offers **Resume payment**. Return to the page to check the receipt.
A scheduled downgrade offers **Undo downgrade** until renewal. In a real app
derive the actor and spending permission from the authenticated user on each
request. Never grant access based on a browser redirect.

The demo keeps one confirmation ID for its configured account and buyer across
logins until the server stops. In an application, persist the receipt ID and
idempotency key before dispatch, scoped by account and buyer. Check for a
current change first and look up the saved ID to recover a completed receipt.
Never persist the payment URL.

## Run locally

Use Node.js 22 or 24, Bun 1.4, and the matching Quotum API v0.55.0 in a sandbox with an
existing billing account. Give the page a trusted certificate with an IP subject
alternative name for `127.0.0.1`. The API must also use HTTPS and be trusted by Node
and the browser. For a private development CA, set `NODE_EXTRA_CA_CERTS` to the CA file.

From the SDK repository root, supply `QUOTUM_API_KEY` through your environment using
a full sandbox project key. Set `DEMO_PASSWORD` to a random printable password of at
least 16 characters. Keep both out of files served to the browser.

```sh
bun install --frozen-lockfile
bun run build
export QUOTUM_BASE_URL=https://api.example.test
export QUOTUM_ACCOUNT_ID=acme
export TLS_KEY=/path/to/loopback-key.pem
export TLS_CERT=/path/to/loopback-cert.pem
node examples/billing-page/server.mjs
```

Replace the example API origin and account before starting. Open
`https://127.0.0.1:8443` (or set `PORT`), sign in and enter an existing feature ID.
A check never consumes credit. Sign out to revoke the session.

Under **Compare plans**, choose a published Stripe web base plan, enter any licensed
quantities and request a preview. Editing a quantity clears the estimate. Checkout is disabled by default.

To test the first subscription, connect a Stripe sandbox, run the billing workers
and enable the published plan version in the merchant catalog. Configure
`https://127.0.0.1:8443/return?session_id={CHECKOUT_SESSION_ID}` for success and
`https://127.0.0.1:8443/return` for cancel, adjusting the port as necessary. Add
the page origin to the return allowlist. Set `DEMO_ALLOW_CHECKOUT=true` on
the server and restart. Use only Stripe test payment methods.

Choose **Continue to Stripe** on an eligible preview. The return route discards
query parameters before loading the page. Check for activation or resume an open
attempt. Closing a browser tab leaves the Stripe session open. The demo uses one
buyer ID across logins. Keep a durable link between receipts, account and authorized
buyer in a real application. Recheck the right to spend on every checkout request.
Keep redirects out of logs and use the signed review event for support escalation.

The page shows public offers by default. To test a negotiated price already assigned
to this account, set `DEMO_INCLUDE_PRIVATE_PLANS=true` on the server and sign in again.
In a real integration, decide this permission per user on the backend. Entity sessions
cannot list or preview plans.

## Adapting the example

- Replace the password with application authentication. Authorize the account on
  login and recheck membership before issuing or refreshing access. Revoke on logout
  or removal. Select the exact page origin on the server.
- Bind the grant to the application login with a secure, HTTP-only cookie. Store
  refresh tokens securely on the backend. Serialize rotations per login across
  instances and replace both tokens atomically. A replay invalidates the session.
- The page requests short-lived access from `POST /session` and sends it directly to
  the API using `credentials: "omit"`. Keep tokens out of storage, URLs and telemetry.
  The browser can read account summaries, invoices and usage and check a feature.
  For an entity-only view, mint with `entityId` and omit summary and invoice requests.
- Recheck and enforce usage from the backend before doing billable work. The browser's
  advisory result can be stale or modified by the user.
