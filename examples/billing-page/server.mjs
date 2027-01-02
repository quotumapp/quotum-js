// A single-account, single-process demo. Replace the demo login and Map with your app's
// authenticated session and a per-login lock shared by all your backend instances.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { createQuotum } from "@quotumapp/sdk";

const {
	QUOTUM_BASE_URL: baseUrl,
	QUOTUM_ACCOUNT_ID: accountId,
	QUOTUM_API_KEY: apiKey,
	DEMO_PASSWORD: password,
	TLS_KEY: key,
	TLS_CERT: cert,
} = process.env;
if (!password || password.length < 16 || !key || !cert || !accountId || !baseUrl)
	throw Error("Set the demo password, TLS files and Quotum account settings.");
const api = new URL(baseUrl);
if (api.protocol !== "https:" || api.origin !== baseUrl)
	throw Error("Use an exact HTTPS API origin.");
const includePrivatePlans = process.env.DEMO_INCLUDE_PRIVATE_PLANS === "true";
const account = createQuotum({ baseUrl, apiKey }).account(accountId);
const logins = new Map();
// One demo buyer. In production derive both identity and current spending permission from your app.
const buyer = "sandbox-buyer";
// This server has exactly one configured account and buyer. Keep their last
// confirmation ID across logins, never the hosted payment link.
const changeIds = new Map();
const billingManager = process.env.DEMO_BILLING_MANAGER === "true";
const canInspectInvoices = process.env.DEMO_ALLOW_INVOICE_HISTORY === "true";
const canPayInvoices = canInspectInvoices && process.env.DEMO_ALLOW_INVOICE_PAYMENTS === "true";

const canUpdateCard = process.env.DEMO_ALLOW_PAYMENT_METHODS === "true";
const cardCurrency = process.env.DEMO_BILLING_CURRENCY ?? "usd";
let cardUpdateId;

function managerMay(login, enabled) {
	// Replace with a fresh membership and billing-role check for this account on every request.
	return billingManager && enabled && Date.parse(login.pair.expiresAt) > Date.now();
}

let purchaseId;
const canPurchase = process.env.DEMO_ALLOW_PURCHASES === "true";

const canChangeSeats = process.env.DEMO_ALLOW_SEAT_CHANGES === "true";
let renewalId;
const canRenew = process.env.DEMO_ALLOW_RENEWAL_CHANGES === "true";
async function readAction(req) {
	let body = "";
	for await (const chunk of req) {
		body += chunk;
		if (body.length > 8192) throw Error("Request too large");
	}
	return JSON.parse(body);
}
const canChange = process.env.DEMO_ALLOW_PLAN_CHANGES === "true";
const canBuy = process.env.DEMO_ALLOW_CHECKOUT === "true";

const files = new Map([
	["/", ["text/html", "index.html"]],
	["/page.js", ["text/javascript", "page.js"]],
	["/page.css", ["text/css", "page.css"]],
]);
const cookie = "__Host-demo";
const cookieFlags = "; HttpOnly; Secure; Path=/; SameSite=Strict";
const port = Number(process.env.PORT ?? 8443);
let origin;
const server = createServer(
	{ key: readFileSync(key), cert: readFileSync(cert) },
	async (req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader(
			"Content-Security-Policy",
			`default-src 'self'; connect-src 'self' ${api.origin}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
		);
		function end(status, data = {}) {
			res.writeHead(status, { "Content-Type": "application/json" });
			res.end(JSON.stringify(data));
		}
		try {
			if (req.headers.host !== new URL(origin).host) return end(403);
			if (req.method === "GET" && req.url?.split("?")[0] === "/return") {
				res.writeHead(303, { Location: "/" });
				res.end();
				return;
			}
			const file = files.get(req.url);
			if (req.method === "GET" && file) {
				res.writeHead(200, { "Content-Type": `${file[0]}; charset=utf-8` });
				res.end(readFileSync(new URL(file[1], import.meta.url)));
				return;
			}
			if (req.method !== "POST" || req.headers.origin !== origin) return end(403);
			const sid = req.headers.cookie
				?.split(/;\s*/)
				.find((part) => part.startsWith(`${cookie}=`))
				?.slice(cookie.length + 1);
			const login = logins.get(sid);
			if (req.url === "/login") {
				const supplied = Buffer.from(req.headers["x-demo-password"] ?? "");
				const expected = Buffer.from(password);
				if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
					return end(401);
				if (login) {
					await account.sessions.revoke(login.pair.sessionId);
					logins.delete(sid);
				}
				const newId = randomBytes(32).toString("hex");
				const pair = await account.sessions.create({ origin, includePrivatePlans });
				logins.set(newId, { pair, changeQuotes: new Map(), purchaseQuotes: new Map() });
				res.setHeader("Set-Cookie", `${cookie}=${newId}${cookieFlags}; Max-Age=86400`);
				return end(200);
			}
			if (!login) return end(401);
			if (req.url === "/logout") {
				await account.sessions.revoke(login.pair.sessionId);
				logins.delete(sid);
				res.setHeader("Set-Cookie", `${cookie}=${cookieFlags}; Max-Age=0`);
				return end(200);
			}
			if (req.url === "/invoice") {
				if (!managerMay(login, canInspectInvoices)) return end(403);
				const request = await readAction(req);
				const { action, id, status, cursor } = request;
				const history = account.invoices.selfService;
				const fields = action === "status" ? ["action", "status", "cursor"] : ["action", "id"];
				if (Object.keys(request).some((k) => !fields.includes(k))) return end(400);
				function respond(value) {
					if (logins.get(sid) !== login || !managerMay(login, canInspectInvoices)) return end(403);
					return end(200, value);
				}
				try {
					if (action === "status")
						return respond(await history.list(buyer, { limit: 5, status, cursor }));
					if (!id || typeof id !== "string") return end(400);
					if (action === "pay") {
						if (!managerMay(login, canPayInvoices)) return end(403);
						return respond(await history.pay(id, buyer));
					}
					if (action === "get" || action === "pdf") {
						if (!managerMay(login, canPayInvoices)) {
							const detail = await history.get(id, buyer);
							const closed = detail.status === "paid" || detail.status === "void";
							if (action === "get")
								return respond({
									...detail,
									canPay: false,
									canDownloadPdf: closed && detail.canDownloadPdf,
								});
							if (!closed || !detail.canDownloadPdf || !managerMay(login, canInspectInvoices))
								return end(403);
						} else if (action === "get") return respond(await history.get(id, buyer));
						return respond(await history.pdf(id, buyer));
					}
					return end(400);
				} catch (error) {
					if (error.code === "BUYER_BILLING_DISABLED") return end(403);
					return end([400, 404, 409].includes(error.status) ? error.status : 502);
				}
			}

			if (req.url === "/payment-method") {
				if (!managerMay(login, canUpdateCard)) return end(403);
				const request = await readAction(req);
				const { action, id } = request;
				if (!action || Object.keys(request).some((k) => k !== "action" && k !== "id"))
					return end(400);
				const methods = account.paymentMethods;
				function respond(data) {
					if (logins.get(sid) !== login || !managerMay(login, canUpdateCard)) return end(403);
					return end(200, data);
				}
				try {
					if (action === "status") {
						const prior = cardUpdateId;
						let receipt = await methods.current(buyer);
						if (!receipt && prior) {
							try {
								receipt = await methods.get(prior, buyer);
							} catch (error) {
								if (error.status !== 404) throw error;
							}
						}
						const summary = await methods.summary(buyer);
						if (prior !== cardUpdateId) return end(409);
						cardUpdateId = receipt?.id;
						return respond({ summary, receipt });
					}
					if (action === "preview") {
						const { currency, reviewFingerprint, ...summary } = await methods.preview(
							{ currency: cardCurrency },
							buyer,
						);
						const reviewId = randomBytes(16).toString("hex");
						login.cardReview = {
							id: reviewId,
							currency,
							reviewFingerprint,
							until: Date.now() + 600000,
						};
						return respond({ summary, id: reviewId });
					}
					if (typeof id !== "string" || !id) return end(400);
					if (action === "confirm") {
						const review = login.cardReview;
						if (!review || id !== review.id || Date.now() >= review.until) return end(409);
						const { currency, reviewFingerprint } = review;
						// Keep the same backend key on a network retry. Never save the Stripe URL.
						const receipt = await methods.confirm({ currency, reviewFingerprint }, buyer, id);
						cardUpdateId = receipt.id;
						return respond(receipt);
					}
					if (action === "poll" && id === cardUpdateId)
						return respond(await methods.get(id, buyer));
					if (action === "resume" && id === cardUpdateId)
						return respond(await methods.resume(id, buyer));
					return end(400);
				} catch (error) {
					if (error.code === "BUYER_BILLING_DISABLED") return end(403);
					return end(error.status === 409 ? 409 : 502);
				}
			}

			if (req.url === "/purchase") {
				if (!canPurchase || Date.parse(login.pair.expiresAt) <= Date.now()) return end(403);
				const { action, id, kind, key, version, operationKey } = await readAction(req);
				const purchases = account.purchases;
				if (action === "status") {
					const prior = purchaseId;
					let receipt = await purchases.current(buyer);
					if (!receipt && prior) {
						try {
							receipt = await purchases.get(prior, buyer);
						} catch (error) {
							if (error.code !== "PLAN_CHECKOUT_NOT_FOUND") throw error;
						}
					}
					const pending = receipt && !["activated", "expired", "failed"].includes(receipt.status);
					const offers = pending ? [] : await purchases.list(buyer);
					if (prior !== purchaseId) return end(409);
					if (receipt) purchaseId = receipt.id;
					return end(200, { receipt, offers });
				}
				if (action === "preview") {
					const quote = await purchases.preview({ kind, key, version }, buyer);
					// Buyers may compare several offers across tabs on the same login.
					// Remember the IDs only. The API checks expiry and current terms on confirm.
					const now = Date.now();
					for (const [quoteId, expires] of login.purchaseQuotes)
						if (expires <= now) login.purchaseQuotes.delete(quoteId);
					login.purchaseQuotes.set(quote.quoteId, Date.parse(quote.expiresAt));
					return end(200, quote);
				}
				if (action === "confirm" && id && login.purchaseQuotes.has(id)) {
					purchaseId = id;
					return end(200, await purchases.confirm(id, buyer, operationKey));
				}
				if ((action === "expire" || action === "resume") && id && id === purchaseId)
					return end(200, await purchases[action](id, buyer));
				return end(400);
			}

			if (req.url === "/renewal") {
				if (!canRenew || Date.parse(login.pair.expiresAt) <= Date.now()) return end(403);
				const { action, id, subscriptionId, decision, key } = await readAction(req);
				const changes = account.renewalChanges;
				if (action === "status") {
					const prior = renewalId;
					let receipt = await changes.current(buyer);
					if (!receipt && prior) {
						try {
							receipt = await changes.get(prior, buyer);
						} catch (error) {
							if (error.code !== "RENEWAL_CHANGE_NOT_FOUND") throw error;
						}
					}
					const offers = await changes.list(buyer);
					if (prior !== renewalId) return end(409);
					if (receipt) renewalId = receipt.id;
					return end(200, { offers, receipt });
				}
				if (action === "preview") {
					const quote = await changes.preview({ subscriptionId, action: decision }, buyer);
					login.renewalQuote = quote.id;
					return end(200, quote);
				}
				if (action === "confirm" && id && id === login.renewalQuote) {
					renewalId = id;
					return end(200, await changes.confirm(id, buyer, key));
				}
				return end(400);
			}
			if (req.url === "/change" || req.url === "/seats") {
				const seats = req.url === "/seats";
				if (!(seats ? canChangeSeats : canChange) || Date.parse(login.pair.expiresAt) <= Date.now())
					return end(403);
				const { action, id, planKey, version, quantities, key, featureKey, quantity } =
					await readAction(req);
				const changes = seats ? account.seatChanges : account.planChanges;
				const receiptKey = seats ? "seats" : "plan";
				let change;
				if (action === "preview") {
					change = await changes.preview(
						seats
							? { featureKey, quantity }
							: { planKey, version, quantities, includePrivatePlans },
						buyer,
					);
					login.changeQuotes.set(receiptKey, change.quoteId);
				} else if (action === "confirm" && id && id === login.changeQuotes.get(receiptKey)) {
					// The quote becomes the receipt. Save its identity before dispatch so a
					// lost response is recoverable even when payment completes immediately.
					changeIds.set(receiptKey, id);
					change = await changes.confirm(id, buyer, key);
				} else if (action === "status") {
					const prior = changeIds.get(receiptKey);
					change = await changes.current(buyer);
					if (!change && prior) {
						try {
							change = await changes.get(prior, buyer);
						} catch (error) {
							// An unaccepted quote has no receipt. Other read failures must surface.
							if (error.code !== (seats ? "SEAT_CHANGE_NOT_FOUND" : "PLAN_CHANGE_NOT_FOUND"))
								throw error;
						}
					}
					if (prior !== changeIds.get(receiptKey)) return end(409);
					if (change) changeIds.set(receiptKey, change.id);
				} else if (id && id === changeIds.get(receiptKey) && action === "resume") {
					change = await changes.resume(id, buyer);
				} else if (id && id === changeIds.get(receiptKey) && action === "undo") {
					change = await changes.undo(id, buyer, key);
				} else return end(400);
				return end(200, {
					change,
					...(seats && action === "status" ? { offers: await changes.list(buyer) } : {}),
				});
			}
			if (req.url === "/checkout") {
				if (!canBuy || Date.parse(login.pair.expiresAt) <= Date.now()) return end(403);
				let body = "";
				for await (const chunk of req) {
					body += chunk;
					if (body.length > 8192) return end(413);
				}
				const input = JSON.parse(body);
				const checkout = account.planCheckouts;
				let result;
				if (input.action === "start") {
					const { planKey, version, quantities, reviewFingerprint } = input;
					result = await checkout.start(
						{ planKey, version, quantities, reviewFingerprint, includePrivatePlans },
						buyer,
						input.key,
					);
				} else if (input.action === "status") {
					result =
						(await checkout.current(buyer)) ??
						(login.checkoutId ? await checkout.get(login.checkoutId, buyer) : null);
				} else if (
					login.checkoutId &&
					input.id === login.checkoutId &&
					(input.action === "expire" || input.action === "resume")
				) {
					result = await checkout[input.action](login.checkoutId, buyer);
				} else return end(400);
				if (result) login.checkoutId = result.id;
				return end(200, { checkout: result });
			}
			if (req.url !== "/session") return end(404);
			if (Date.parse(login.pair.accessExpiresAt) <= Date.now() + 15000) {
				// Never resend a refresh token after a lost response. Force a new login instead.
				login.rotating ??= account.sessions
					.refresh(login.pair.sessionId, login.pair.refreshToken)
					.then((pair) => {
						login.pair = pair;
						login.rotating = undefined;
					})
					.catch(async () => {
						logins.delete(sid);
						await account.sessions.revoke(login.pair.sessionId);
					});
				await login.rotating;
				if (!logins.has(sid)) return end(401);
			}
			const { sessionId, accessToken, accessExpiresAt } = login.pair;
			return end(200, { sessionId, accessToken, accessExpiresAt, baseUrl });
		} catch {
			return end(502);
		}
	},
);
setInterval(() => {
	for (const [id, { pair }] of logins)
		if (Date.parse(pair.expiresAt) <= Date.now()) logins.delete(id);
}, 60000).unref();
server.listen(port, "127.0.0.1", () => {
	origin = `https://127.0.0.1:${server.address().port}`;
	process.stdout.write(`Open ${origin}\n`);
});
