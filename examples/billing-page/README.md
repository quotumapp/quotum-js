# Customer billing page

This local example uses the backend SDK and a plain browser page. It binds to
`127.0.0.1` and serves one configured sandbox account. The sign-in password and
in-memory session store are for a single-process demonstration.

## Run locally

Use Node.js 22 or 24, Bun 1.4, and a matching sandbox API with the plan routes and an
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
quantities and request a preview. Editing a quantity clears the estimate. The example
only displays the estimate. It cannot change a subscription or collect payment.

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
