const el = (id) => document.getElementById(id);
const login = el("login"),
	notice = el("notice"),
	sections = el("sections");
const post = (path, headers = {}) => fetch(path, { method: "POST", headers, redirect: "error" });
const date = (value) =>
	new Date(value).toLocaleDateString(undefined, {
		month: "short",
		year: "numeric",
		day: "numeric",
	});
let generation = 0;
function clear() {
	generation++;
	sections.replaceChildren();
	el("verdict").textContent = "";
	el("logout").hidden = el("statement").hidden = true;
	login.hidden = false;
}
async function session() {
	const response = await post("/session");
	if (!response.ok) throw Error("Sign in to see your billing statement.");
	const { sessionId, accessToken, baseUrl } = await response.json();
	return async (path, body) => {
		const response = await fetch(`${baseUrl}/v1/customer-sessions/${sessionId}/${path}`, {
			credentials: "omit",
			redirect: "error",
			headers: {
				Authorization: `Bearer ${accessToken}`,
				...(body ? { "Content-Type": "application/json" } : {}),
			},
			...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
		});
		if (!response.ok) throw Error("Refresh your statement or sign in again.");
		return response.json();
	};
}
function section(title, rows, empty) {
	const group = document.createElement("section"),
		heading = document.createElement("h2"),
		list = document.createElement("dl");
	heading.textContent = title;
	for (const [name, value] of rows) {
		const row = document.createElement("div"),
			label = document.createElement("dt"),
			amount = document.createElement("dd");
		label.textContent = name;
		amount.textContent = value;
		row.append(label, amount);
		list.append(row);
	}
	group.append(heading);
	if (rows.length) group.append(list);
	else {
		const hint = document.createElement("small");
		hint.textContent = empty;
		group.append(hint);
	}
	sections.append(group);
}
function textNode(tag, text) {
	const node = document.createElement(tag);
	node.textContent = text;
	return node;
}
function money(n, currency) {
	if (n === null || !currency) return "Available at checkout";
	const format = new Intl.NumberFormat(undefined, { style: "currency", currency });
	return format.format(n / 10 ** format.resolvedOptions().maximumFractionDigits);
}
function cadence(unit, count) {
	return !unit ? "" : count === 1 ? ` / ${unit}` : ` / ${count} ${unit}s`;
}
const reasons = {
	meter_limit_conflict: "An add-on uses a different usage limit scope. Contact support.",
	multiple_subscriptions: "Contact support to choose a subscription.",
	externally_managed: "Manage this subscription with your original provider.",
	pending_change: "Another plan change is pending.",
	schedule_managed: "A schedule controls this subscription.",
	subscription_unavailable: "Resolve the current subscription status first.",
	provider_unavailable: "Online previews are temporarily unavailable.",
	currency_unavailable: "Unavailable in your billing currency.",
	price_unavailable: "Online pricing is unavailable.",
	period_missing: "The renewal date is unavailable.",
};
async function checkout(action, fields = {}) {
	const response = await fetch("/checkout", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action, ...fields }),
		redirect: "error",
	});
	if (response.status === 403 && action === "status") return null;
	if (!response.ok) throw Error("Checkout unavailable");
	return response.json();
}
function checkoutPanel(order) {
	const panel = document.createElement("section");
	panel.setAttribute("aria-live", "polite");
	panel.append(textNode("h2", order.planKey + " subscription"));
	const descriptions = {
		open: "Checkout is open until " + new Date(order.expiresAt).toLocaleString() + ".",
		processing: "Verifying payment and access. Please do not pay again.",
		creating: "Preparing Stripe Checkout…",
		activated: "Your subscription was activated.",
		expired: "Checkout expired. Review your plan to start again.",
		failed: "Checkout could not be completed. Review your plan to retry.",
		requires_review: "Contact billing support about this purchase. Please do not pay again.",
	};
	panel.append(textNode("p", descriptions[order.status]));
	for (const action of order.status === "open"
		? order.canResume
			? ["resume", "expire"]
			: ["expire"]
		: []) {
		const button = textNode("button", action === "resume" ? "Resume checkout" : "Close checkout");
		button.type = "button";
		button.onclick = async () => {
			const current = generation;
			button.disabled = true;
			try {
				const { checkout: next } = await checkout(action, { id: order.id });
				if (current !== generation || !button.isConnected) return;
				if (next.url && action === "resume") location.assign(next.url);
				else await load();
			} catch {
				if (current !== generation) return;
				notice.textContent = "Refresh to check your purchase before trying again.";
			} finally {
				button.disabled = false;
			}
		};
		panel.append(button);
	}
	sections.append(panel);
}
const changeRequest = (action, fields) => billingRequest("/change", action, fields);
async function billingRequest(path, action, fields = {}) {
	const response = await fetch(path, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action, ...fields }),
		redirect: "error",
	});
	if (response.status === 403 && action === "status") return null;
	if (!response.ok) throw Error("Billing action unavailable");
	return response.json();
}
function changeAction(panel, label, action, id, path = "/change") {
	const button = textNode("button", label);
	const key = crypto.randomUUID();
	button.type = "button";
	button.onclick = async () => {
		// Invalidate status timers before awaiting an action. Its result owns the next refresh.
		const current = ++generation;
		button.disabled = true;
		const grid = button.closest(".offers");
		if (grid) grid.inert = true;
		try {
			const { change } = await billingRequest(path, action, { id, key });
			if (generation !== current || !button.isConnected) return;
			if (action === "resume" && change.url) {
				location.assign(change.url);
				return;
			}
			await load();
		} catch {
			if (generation !== current) return;
			await load();
			if (generation === current + 1)
				notice.textContent =
					"Check your subscription before trying again. Review a fresh quote if it has expired.";
		}
	};
	panel.append(button);
}
function changePanel(change) {
	const panel = document.createElement("section");
	panel.setAttribute("aria-live", "polite");
	const copy = {
		processing: "Checking your plan change. Please do not pay again.",
		payment_required: "Your current plan stays active while payment is outstanding.",
		scheduled: `Your downgrade starts on ${date(change.effectiveAt)}. Your current plan stays active until then.`,
		applied: "Your new plan is active.",
		cancelled: "Downgrade undone. Your current plan will renew.",
		expired: "Payment expired. Review a new quote to try again.",
		failed: "The plan change failed. Review a new quote to try again.",
		requires_review: "Contact billing support about this change. Please do not pay again.",
	};
	panel.append(
		textNode("h2", `${change.planKey} · ${change.action}`),
		textNode("p", copy[change.status]),
	);
	if (change.canResume) changeAction(panel, "Resume payment", "resume", change.id);
	if (change.canUndo) changeAction(panel, "Undo downgrade", "undo", change.id);
	sections.append(panel);
}
function invoiceAmount(minor, currency) {
	if (minor === null || minor === undefined) return "Unavailable";
	// Stripe accepts two-decimal amounts ending in 00 for these zero-decimal currencies.
	if (["isk", "ugx"].includes(currency))
		return new Intl.NumberFormat(undefined, {
			style: "currency",
			currency,
			maximumFractionDigits: 0,
		}).format(minor / 100);
	return money(minor, currency);
}
function invoiceHistory(first) {
	const panel = document.createElement("section");
	const body = document.createElement("div");
	body.className = "invoice-history";
	panel.append(textNode("h2", "Invoice history"), body);
	sections.append(panel);
	const label = textNode("label", "Status");
	label.htmlFor = "invoice-status";
	const select = document.createElement("select");
	select.id = label.htmlFor;
	select.append(new Option("All issued invoices", ""));
	for (const status of ["open", "paid", "void", "uncollectible"])
		select.append(new Option(status[0].toUpperCase() + status.slice(1), status));
	const list = document.createElement("div");
	const detail = document.createElement("div");
	const message = textNode("p", "");
	message.setAttribute("role", "status");
	body.append(label, select, message, list, detail);
	let serial = 0;
	const action = (title, run) => {
		const button = textNode("button", title);
		button.type = "button";
		button.onclick = run;
		return button;
	};
	async function request(kind, params, apply) {
		const current = generation;
		const attempt = ++serial;
		body.setAttribute("aria-busy", "true");
		message.textContent = "Loading…";
		detail.replaceChildren();
		try {
			const result = await billingRequest("/invoice", kind, params);
			if (!body.isConnected || current !== generation || attempt !== serial) return;
			if (!result) throw Error();
			message.textContent = "";
			apply(result);
		} catch {
			if (body.isConnected && current === generation && attempt === serial)
				message.textContent = "Could not verify this invoice. Refresh to try again.";
		} finally {
			if (attempt === serial) {
				body.removeAttribute("aria-busy");
				if (current !== generation) message.textContent = "";
			}
		}
	}
	function show(invoice) {
		const heading = textNode(
			"h3",
			invoice.number ? `Invoice ${invoice.number}` : "Invoice details",
		);
		heading.tabIndex = -1;
		const format = (n) => invoiceAmount(n, invoice.currency);
		const totals = document.createElement("dl");
		for (const [name, value] of [
			["Status", invoice.status],
			["Issued", date(invoice.createdAt)],
			["Due", invoice.dueAt ? date(invoice.dueAt) : "—"],
			["Paid on", invoice.paidAt ? date(invoice.paidAt) : "—"],
			["Subtotal", format(invoice.subtotalMinor)],
			["Discounts", format(invoice.discountMinor)],
			["Billing credits", format(invoice.creditBalanceMinor)],
			["Tax", format(invoice.taxMinor)],
			["Invoice total", format(invoice.totalMinor)],
			["Credit notes", format(invoice.creditNoteMinor)],
			["Amount due", format(invoice.amountDueMinor)],
			["Paid", format(invoice.amountPaidMinor)],
			["Refunded", format(invoice.refundedMinor)],
			["Remaining", format(invoice.amountRemainingMinor)],
		])
			totals.append(textNode("dt", name), textNode("dd", value));
		detail.replaceChildren(heading, totals, textNode("h4", "Line items"));
		for (const line of invoice.lines) {
			const parts = [line.description ?? "Item"];
			if (line.quantity !== null) parts.push(`Qty ${line.quantity}`);
			if (line.periodStart && line.periodEnd)
				parts.push(`${date(line.periodStart)} – ${date(line.periodEnd)}`);
			if (line.proration) parts.push("Prorated");
			parts.push(format(line.amountMinor));
			detail.append(textNode("p", parts.join(" · ")));
		}
		if (invoice.linesTruncated)
			detail.append(
				textNode(
					"p",
					"Only part of this invoice is available here. Check the original invoice for all items.",
				),
			);
		else if (!invoice.lines.length) detail.append(textNode("p", "No line items."));
		if (invoice.canPay) {
			detail.append(
				textNode(
					"p",
					"Review and pay the remaining balance on Stripe. Return here and refresh to check payment status.",
				),
				action("Pay invoice", () =>
					request("pay", { id: invoice.id }, ({ url }) => location.assign(url)),
				),
			);
		} else if (invoice.status === "open" && invoice.amountRemainingMinor > 0) {
			detail.append(
				textNode(
					"p",
					"Payment is unavailable here. A payment may already be processing. Refresh before trying again.",
				),
			);
		}
		if (invoice.canDownloadPdf)
			detail.append(
				action("Download PDF", () =>
					request("pdf", { id: invoice.id }, ({ url }) => location.assign(url)),
				),
			);
		const close = action("Close details", () => {
			detail.replaceChildren();
			select.focus();
		});
		close.className = "secondary";
		detail.append(close);
		heading.focus();
	}
	function display(page, cursors = [undefined]) {
		const navigate = (next) =>
			request("status", { status: select.value || undefined, cursor: next.at(-1) }, (result) => {
				display(result, next);
				list.querySelector("button")?.focus();
			});
		list.replaceChildren();
		for (const entry of page.items) {
			const title = entry.number ?? date(entry.createdAt);
			const line = action(
				`${title} · ${entry.status} · ${invoiceAmount(entry.totalMinor, entry.currency)}`,
				() => request("get", { id: entry.id }, show),
			);
			line.className = "invoice-row";
			list.append(line);
		}
		if (!page.items.length) message.textContent = "No invoices match this filter.";
		if (cursors.length > 1)
			list.append(action("Previous invoices", () => navigate(cursors.slice(0, -1))));
		if (page.nextCursor)
			list.append(action("More invoices", () => navigate([...cursors, page.nextCursor])));
	}
	select.onchange = () => {
		list.replaceChildren();
		request("status", { status: select.value || undefined }, (page) => display(page));
	};
	display(first);
}

function paymentMethodPanel(state, existing) {
	if (state === null) {
		existing?.remove();
		return;
	}
	const panel = existing ?? document.createElement("section");
	const content = document.createElement("div");
	content.className = "billing-actions";
	content.setAttribute("aria-live", "polite");
	panel.replaceChildren(textNode("h2", "Payment method"), content);
	if (!existing) sections.append(panel);
	if (state === undefined) {
		content.append(textNode("p", "Card details are unavailable. Refresh to try again."));
		return;
	}
	function method(summary) {
		const { card, overrides, overrideCount, hasDefault } = summary;
		content.append(
			textNode(
				"strong",
				card
					? `${card.brand.toUpperCase()} •••• ${card.last4}`
					: hasDefault
						? "Other default payment method"
						: "No default card",
			),
		);
		if (card)
			content.append(
				textNode("small", `Expires ${String(card.expMonth).padStart(2, "0")}/${card.expYear}`),
			);
		if (overrideCount) {
			const plans = overrides.map((s) => s.planKey);
			const other = overrideCount - plans.length;
			if (other > 0) plans.push(`${other} other ${other === 1 ? "subscription" : "subscriptions"}`);
			content.append(
				textNode(
					"p",
					`Separate payment method · ${plans.join(", ")}. Changing the account card leaves these subscriptions unchanged.`,
				),
			);
		}
	}
	function control(label, action, id) {
		const button = textNode("button", label);
		button.type = "button";
		content.append(button);
		button.onclick = async () => {
			const current = ++generation;
			content.inert = true;
			try {
				const result = await billingRequest("/payment-method", action, { id });
				if (generation !== current) return;
				if (action === "preview") {
					content.replaceChildren(textNode("h3", "Review account card change"));
					method(result.summary);
					content.append(
						textNode(
							"p",
							"Stripe will save your new default card for future charges. This step does not pay an outstanding invoice.",
						),
					);
					control("Continue to Stripe", "confirm", result.id);
					const back = textNode("button", "Cancel");
					back.className = "secondary";
					back.type = "button";
					back.onclick = load;
					content.append(back);
					content.querySelector("h3").tabIndex = -1;
					content.inert = false;
					content.querySelector("h3").focus();
				} else if (result.url) {
					location.assign(result.url);
				} else await load();
			} catch {
				if (current === generation) {
					content.inert = false;
					content.replaceChildren(
						textNode("p", "Refresh to check your card and any pending setup before trying again."),
					);
				}
			}
		};
	}
	method(state.summary);
	const receipt = state.receipt;
	if (receipt) {
		const messages = {
			creating: "Preparing a secure Stripe setup link.",
			awaiting_customer: receipt.canResume
				? `Card setup is open until ${date(receipt.expiresAt)}.`
				: "Checking whether the setup link expired.",
			applying_default: "Verifying the new card with Stripe.",
			needs_attention: "Contact billing support to check the pending setup.",
			expired: "The setup link expired.",
			completed: "Card setup completed.",
		};
		content.append(textNode("p", messages[receipt.status]));
		if (receipt.canResume) control("Resume card setup", "resume", receipt.id);
		if (["creating", "awaiting_customer", "applying_default"].includes(receipt.status)) {
			// Only read the saved receipt until something changes. A return URL is never proof.
			async function poll() {
				if (!content.isConnected || content.inert) return;
				try {
					const next = await billingRequest("/payment-method", "poll", { id: receipt.id });
					if (!content.isConnected || content.inert) return;
					if (next.status !== receipt.status || next.canResume !== receipt.canResume) {
						const state = await billingRequest("/payment-method", "status");
						if (content.isConnected && !content.inert) paymentMethodPanel(state, panel);
						return;
					}
					setTimeout(poll, 4000);
				} catch {
					if (content.isConnected && !content.inert) paymentMethodPanel(undefined, panel);
				}
			}
			setTimeout(poll, 4000);
		}
		if (!["expired", "completed"].includes(receipt.status)) return;
	}
	control(state.summary.hasDefault ? "Update card" : "Add card", "preview");
}

function purchaseDetails(offer) {
	const details = document.createElement("div");
	const credits = offer.credits;
	details.append(textNode("strong", credits ? `${credits.quantity} ${offer.name}` : offer.name));
	const price = money(offer.unitAmountMinor, offer.currency);
	details.append(
		textNode(
			"p",
			credits
				? `${price} · One-time payment`
				: price + cadence(offer.interval, offer.intervalCount),
		),
	);
	if (!credits) details.append(textNode("p", "Billed separately. Renews until cancelled."));
	else {
		const seconds = credits.expiresAfterSeconds;
		const lifetime = seconds
			? seconds % 86400 === 0
				? `${seconds / 86400} day${seconds === 86400 ? "" : "s"}`
				: `${seconds} seconds`
			: credits.expiryInterval
				? `${credits.expiryIntervalCount} ${credits.expiryInterval}${credits.expiryIntervalCount === 1 ? "" : "s"}`
				: null;
		details.append(
			textNode("p", lifetime ? `Valid for ${lifetime} after payment.` : "Credits do not expire."),
		);
	}
	return details;
}
function purchasePanel(state) {
	if (!state || (!state.receipt && !state.offers.length)) return;
	const panel = document.createElement("section"),
		grid = document.createElement("div");
	panel.className = "comparison";
	panel.setAttribute("aria-live", "polite");
	panel.append(textNode("h2", "Add-ons and credit packs"));
	grid.className = "offers";
	sections.append(panel);
	function actionButton(label, action, id) {
		const button = textNode("button", label),
			operationKey = crypto.randomUUID();
		button.type = "button";
		button.onclick = async () => {
			const current = ++generation;
			for (const control of panel.querySelectorAll("button")) control.disabled = true;
			try {
				const result = await billingRequest("/purchase", action, { id, operationKey });
				if (current !== generation || !button.isConnected) return;
				if (result.url && action !== "expire") location.assign(result.url);
				else await load();
			} catch {
				if (current !== generation) return;
				notice.textContent = "Checking the purchase before another payment.";
				await load();
			}
		};
		return button;
	}
	if (state.receipt) {
		const r = state.receipt;
		const descriptions = {
			open: `Payment is open until ${new Date(r.expiresAt).toLocaleString()}.`,
			creating: "Preparing Stripe Checkout…",
			processing: "Checking payment. Please do not pay again.",
			activated: r.offer.credits ? "Your credits were added." : "Your add-on is active.",
			expired: "Checkout closed. Review the offer to buy again.",
			failed: "Purchase failed. Refresh the offer before trying again.",
			requires_review: "Contact billing support about this purchase. Please do not pay again.",
		};
		panel.append(textNode("p", `${r.offer.name} · ${descriptions[r.status]}`));
		if (r.status === "open") {
			if (r.canResume) panel.append(actionButton("Resume purchase", "resume", r.id));
			panel.append(actionButton("Close purchase", "expire", r.id));
		}
		if (!["activated", "expired", "failed"].includes(r.status)) return;
	}
	panel.append(grid);
	for (const offer of state.offers) {
		const card = document.createElement("article");
		card.className = "offer";
		const review = textNode("button", offer.credits ? "Review credit pack" : "Review add-on");
		review.type = "button";
		card.append(purchaseDetails(offer), review);
		grid.append(card);
		review.onclick = async () => {
			const current = ++generation;
			notice.textContent = "";
			review.disabled = true;
			try {
				const { kind, key, version } = offer;
				const q = await billingRequest("/purchase", "preview", { kind, key, version });
				if (current !== generation || !review.isConnected) return;
				const cancel = textNode("button", "Back to offers");
				cancel.type = "button";
				cancel.onclick = () => load();
				grid.replaceChildren(card);
				card.classList.add("current");
				card.replaceChildren(
					textNode("h3", "Review purchase"),
					purchaseDetails(q.offer),
					textNode(
						"p",
						q.automaticTax
							? "Stripe calculates tax at checkout."
							: "Payment is collected at checkout.",
					),
					textNode("small", `Offer expires ${new Date(q.expiresAt).toLocaleString()}.`),
					actionButton("Continue to Stripe", "confirm", q.quoteId),
					cancel,
				);
				card.querySelector("button").focus();
			} catch {
				if (current === generation)
					notice.textContent = "Could not load the offer. Try again or refresh the page.";
			} finally {
				if (review.isConnected) review.disabled = false;
			}
		};
	}
}

function seatPanel(state) {
	if (!state || (!state.change && !state.offers.length)) return;
	const panel = document.createElement("section");
	panel.className = "comparison";
	panel.setAttribute("aria-live", "polite");
	panel.append(textNode("h2", "Licensed seats"));
	sections.append(panel);
	const change = state.change;
	if (change) {
		const status = {
			processing: "Checking your seat change. Please do not pay again.",
			payment_required: "Your current seats stay active while payment is outstanding.",
			scheduled: `Your seat count changes to ${change.quantity} on ${date(change.effectiveAt)}.`,
			applied: `Your subscription now has ${change.quantity} seats.`,
			cancelled: "Seat reduction undone. Your current seats will renew.",
			expired: "Payment expired. Review a fresh quantity before trying again.",
			failed: "The seat change failed. Your current seats remain available.",
			requires_review: "Contact billing support to verify this seat change.",
		};
		panel.append(textNode("p", status[change.status]));
		if (change.canResume) changeAction(panel, "Resume seat payment", "resume", change.id, "/seats");
		if (change.canUndo) changeAction(panel, "Undo seat reduction", "undo", change.id, "/seats");
		if (["processing", "payment_required", "scheduled", "requires_review"].includes(change.status))
			return;
	}
	const grid = document.createElement("div");
	grid.className = "offers";
	panel.append(grid);
	for (const offer of state.offers) {
		const card = document.createElement("form");
		card.className = "offer";
		card.append(
			textNode("h3", offer.featureKey),
			textNode("p", `${offer.quantity} current · ${offer.assigned} assigned`),
			textNode(
				"p",
				`${money(offer.unitAmountMinor, offer.currency)} per seat${cadence(offer.interval, offer.intervalCount)}`,
			),
		);
		grid.append(card);
		if (offer.blockedReason) {
			card.append(textNode("p", "Finish the pending billing change first."));
			continue;
		}
		const label = textNode("label", "New seat count");
		const input = document.createElement("input");
		input.type = "number";
		input.required = true;
		input.min = String(offer.minimumQuantity);
		input.max = String(Math.min(offer.maximumQuantity ?? 1_000_000, 1_000_000));
		input.step = "1";
		input.value = String(offer.quantity);
		label.append(input);
		const review = textNode("button", "Review seat change");
		review.disabled = true;
		const output = document.createElement("output");
		output.setAttribute("aria-live", "polite");
		card.append(label, review, output);
		card.oninput = () => {
			output.replaceChildren();
			review.disabled = !input.validity.valid || input.valueAsNumber === offer.quantity;
		};
		card.onsubmit = async (event) => {
			event.preventDefault();
			const current = ++generation;
			grid.inert = true;
			try {
				const { change: q } = await billingRequest("/seats", "preview", {
					featureKey: offer.featureKey,
					quantity: input.valueAsNumber,
				});
				if (current !== generation || !card.isConnected) return;
				for (const other of grid.children) if (other !== card) other.inert = true;
				input.readOnly = true;
				review.hidden = true;
				const back = textNode("button", "Edit quantity");
				back.type = "button";
				back.onclick = load;
				output.replaceChildren(
					textNode("b", `${q.previousQuantity} → ${q.quantity} seats`),
					textNode(
						"p",
						q.action === "increase"
							? "Additional seats start after payment."
							: `Reduction starts on ${date(q.effectiveAt)}. New assignments must fit the reduced count.`,
					),
					textNode("p", `Due today · ${money(q.dueNowMinor, q.currency)}`),
					textNode("p", `Proration · ${money(q.prorationMinor, q.currency)}`),
					textNode(
						"p",
						`Recurring total · ${money(q.recurringMinor, q.currency)}${cadence(q.interval, q.intervalCount)}`,
					),
					textNode(
						"p",
						`Renewal · ${date(q.renewalAt)}. Your plan and current allowance stay the same.`,
					),
					textNode("small", `Quote expires ${new Date(q.expiresAt).toLocaleString()}.`),
				);
				changeAction(output, "Confirm seat change", "confirm", q.id, "/seats");
				output.append(back);
				grid.inert = false;
				output.querySelector("button").focus();
			} catch {
				if (current === generation) {
					await load();
					if (generation === current + 1)
						notice.textContent = "Seat availability changed. Review your subscription again.";
				}
			}
		};
	}
}

function renewalPanel(state) {
	if (!state || (!state.offers.length && !state.receipt)) return;
	const panel = document.createElement("section");
	panel.className = "comparison";
	panel.setAttribute("aria-live", "polite");
	panel.append(textNode("h2", "Subscription renewal"));
	sections.append(panel);
	const receipt = state.receipt;
	if (receipt?.status === "processing" || receipt?.status === "requires_review") {
		panel.append(
			textNode(
				"p",
				receipt.status === "processing"
					? "Checking renewal with Stripe. Please wait."
					: "Contact billing support to check this renewal.",
			),
		);
		return;
	}
	if (receipt?.status === "failed")
		panel.append(textNode("p", "The renewal change was not applied."));
	const grid = document.createElement("div");
	grid.className = "offers";
	panel.append(grid);
	const reasons = {
		cancel_addons_first: "Cancel each recurring add-on before cancelling the base plan.",
		addon_ends_later:
			"An add-on ends after this billing period. Contact billing support before renewal.",
		resume_base_first: "Keep your base subscription first.",
		pending_change: "Resolve any pending payment, plan change or scheduled downgrade first.",
	};
	for (const item of state.offers) {
		const cancel = item.action === "cancel";
		const card = document.createElement("div");
		card.className = "offer";
		grid.append(card);
		card.append(
			textNode("h3", item.planKey),
			textNode("small", item.kind === "base" ? "Base subscription" : "Recurring add-on"),
		);
		if (item.periodEnd)
			card.append(textNode("p", `${cancel ? "Renews" : "Ends"} ${date(item.periodEnd)}`));
		if (item.blockedReason) {
			card.append(
				textNode("p", reasons[item.blockedReason] ?? "Contact billing support to manage renewal."),
			);
			continue;
		}
		const review = textNode("button", cancel ? "Cancel subscription" : "Keep subscription");
		review.type = "button";
		card.append(review);
		review.onclick = async () => {
			const current = ++generation;
			grid.inert = true;
			try {
				const q = await billingRequest("/renewal", "preview", {
					subscriptionId: item.subscriptionId,
					decision: item.action,
				});
				if (generation !== current || !review.isConnected) return;
				const details = document.createElement("output");
				const end = new Date(q.periodEnd).toLocaleString();
				details.append(
					textNode(
						"strong",
						cancel
							? `Access ends ${end}. No refund will be issued.`
							: `Your subscription will renew on ${end}.`,
					),
					textNode("small", "Granted credits keep their original expiry."),
				);
				if (q.postpaidUsageSettlesAt)
					details.append(
						textNode("small", `Outstanding usage settles on ${date(q.postpaidUsageSettlesAt)}.`),
					);
				const confirm = textNode("button", cancel ? "Confirm cancellation" : "Confirm renewal");
				const back = textNode("button", "Go back");
				back.type = confirm.type = "button";
				back.onclick = load;
				const key = crypto.randomUUID();
				confirm.onclick = async () => {
					const pending = ++generation;
					grid.inert = true;
					try {
						await billingRequest("/renewal", "confirm", { id: q.id, key });
						if (pending === generation) await load();
					} catch {
						if (pending !== generation) return;
						await load();
						if (generation === pending + 1)
							notice.textContent = "Check the renewal date before trying again.";
					}
				};
				for (const other of grid.children) if (other !== card) other.inert = true;
				review.replaceWith(details, confirm, back);
				grid.inert = false;
				confirm.focus();
			} catch {
				if (current === generation) {
					await load();
					if (generation === current + 1)
						notice.textContent = "Renewal details changed. Review your subscription again.";
				}
			}
		};
	}
}
function comparison(data, canBuy, canChange) {
	const panel = document.createElement("section");
	panel.className = "comparison";
	panel.append(textNode("h2", "Compare plans"));
	sections.append(panel);
	if (!data) {
		panel.append(textNode("small", "Pricing is unavailable. Refresh to try again."));
		return;
	}
	if (data.externallyManaged) panel.append(textNode("small", reasons.externally_managed));
	if (!data.plans.length) {
		panel.append(textNode("small", "No plans to compare."));
		return;
	}
	const grid = document.createElement("div");
	grid.className = "offers";
	let quoteOutput;
	panel.append(grid);
	for (const plan of data.plans) {
		const card = document.createElement("form");
		grid.append(card);
		card.className = plan.current ? "offer current" : "offer";
		card.append(textNode("h3", plan.name));
		if (plan.current) card.append(textNode("span", "Current plan"));
		if (plan.scheduledAt) card.append(textNode("span", `Scheduled for ${date(plan.scheduledAt)}`));
		const inputs = new Map();
		for (const line of plan.prices) {
			const license = line.kind === "licensed";
			const price =
				line.unitAmountMinor === null
					? "Tiered pricing"
					: money(line.unitAmountMinor, plan.currency);
			card.append(
				textNode(
					"p",
					price + (license ? " per seat" : "") + cadence(line.interval, line.intervalCount),
				),
			);
			if (license && plan.action !== "none") {
				const label = textNode("label", line.featureKey.replaceAll("_", " "));
				const input = document.createElement("input");
				input.type = "number";
				input.required = true;
				input.min = String(line.minimumQuantity);
				input.max = String(line.maximumQuantity ?? 2147483647);
				input.readOnly = canChange && plan.changeEligible;
				input.value = input.readOnly ? String(plan.changeQuantities[line.featureKey]) : input.min;
				inputs.set(line.featureKey, input);
				label.append(input);
				card.append(label);
			}
		}
		if (plan.metered) card.append(textNode("small", "Metered usage billed separately."));
		if (plan.trialAvailable)
			card.append(
				textNode(
					"small",
					`${plan.trialDays}-day trial${plan.trialRequiresPaymentMethod ? " · Card required" : ""}`,
				),
			);
		if (plan.action === "none") {
			if (!plan.current && !plan.scheduledAt && plan.reason && plan.reason !== "externally_managed")
				card.append(textNode("small", reasons[plan.reason]));
			continue;
		}
		const button = textNode(
			"button",
			plan.action === "activate" ? "Preview subscription" : `Preview ${plan.action}`,
		);
		const output = document.createElement("output");
		output.setAttribute("aria-live", "polite");
		card.append(button, output);
		let attempt = 0;
		card.oninput = () => {
			attempt++;
			output.replaceChildren();
			button.disabled = false;
		};
		card.onsubmit = async (event) => {
			event.preventDefault();
			const selected = ++attempt;
			const quantities = Object.fromEntries(
				[...inputs].map(([key, input]) => [key, input.valueAsNumber]),
			);
			button.disabled = true;
			output.textContent = "Calculating…";
			try {
				if (canChange && plan.changeEligible) {
					// Each login has one confirmable plan quote. Retire the other card before requesting a new one.
					if (quoteOutput && quoteOutput !== output) quoteOutput.replaceChildren();
					quoteOutput = output;
					grid.inert = true;
					const { change: q } = await changeRequest("preview", {
						planKey: plan.planKey,
						version: plan.version,
						quantities,
					});
					if (selected !== attempt || !card.isConnected) return;
					output.replaceChildren(
						textNode(
							"b",
							q.action === "upgrade" ? "Starts after payment" : `Starts ${date(q.effectiveAt)}`,
						),
						textNode("p", `Due today · ${money(q.dueNowMinor, q.currency)}`),
						textNode("p", `Proration · ${money(q.prorationMinor, q.currency)}`),
						textNode(
							"p",
							`Recurring · ${money(q.recurringMinor, q.currency)}${cadence(q.interval, q.intervalCount)}`,
						),
						textNode(
							"p",
							"Your seat count stays the same. Unused plan allowances expire when the plan changes. Purchased top-ups stay available.",
						),
						textNode("small", `Confirm by ${new Date(q.expiresAt).toLocaleString()}.`),
					);
					changeAction(
						output,
						q.action === "upgrade" ? "Confirm upgrade" : "Schedule downgrade",
						"confirm",
						q.quoteId,
					);
					return;
				}
				const read = await session();
				const { data: q } = await read("plans/preview", {
					planKey: plan.planKey,
					version: plan.version,
					quantities,
				});
				if (selected !== attempt || !card.isConnected) return;
				output.replaceChildren(
					textNode(
						"b",
						q.checkoutEligible && canBuy
							? "Starts after Stripe confirmation"
							: q.effectiveMode === "period_end"
								? `Starts ${date(q.effectiveAt)}`
								: "Starts immediately",
					),
				);
				output.append(
					textNode(
						"p",
						q.dueNowMinor === null
							? "Due today unavailable"
							: `Due today · ${money(q.dueNowMinor, q.currency)}`,
					),
				);
				if (q.prorationMinor !== null)
					output.append(
						textNode(
							"p",
							`${q.prorationMinor < 0 ? "Prorated credit" : "Proration"} · ${money(Math.abs(q.prorationMinor), q.currency)}${q.prorationBehavior === "create_prorations" ? " on invoice" : ""}`,
						),
					);
				output.append(
					textNode(
						"p",
						`Recurring · ${money(q.recurringMinor, q.currency)}${cadence(q.interval, q.intervalCount)}`,
					),
					textNode("small", "Estimate only. No changes were made."),
				);
				if (canBuy && q.checkoutEligible) {
					const key = crypto.randomUUID();
					if (q.trialDays)
						output.append(
							textNode(
								"p",
								q.trialDays +
									" days free. " +
									(plan.trialRequiresPaymentMethod
										? "Card required. "
										: "Card optional. Without a payment method the subscription will " +
											plan.trialEndBehavior +
											". ") +
									"Billing starts after the trial with a payment method.",
							),
						);
					output.append(
						textNode("p", "Stripe shows the final total including applicable taxes and credits."),
					);
					const proceed = textNode("button", "Continue to Stripe");
					proceed.type = "button";
					proceed.onclick = async () => {
						const current = generation;
						proceed.disabled = true;
						button.disabled = true;
						for (const field of inputs.values()) field.disabled = true;
						try {
							const { checkout: order } = await checkout("start", {
								key,
								planKey: plan.planKey,
								version: plan.version,
								quantities,
								reviewFingerprint: q.reviewFingerprint,
							});
							if (current !== generation || !card.isConnected) return;
							if (order.url) location.assign(order.url);
							else await load();
						} catch {
							if (current !== generation) return;
							await load();
							if (generation !== current + 1) return;
							notice.textContent =
								"Check your pending purchase or refresh the offer before trying again.";
						}
					};
					output.append(proceed);
				}
			} catch {
				if (selected === attempt)
					output.textContent = "Preview unavailable. Refresh your plans and try again.";
			} finally {
				if (selected === attempt) button.disabled = false;
				if (quoteOutput === output) grid.inert = false;
			}
		};
	}
}
async function load() {
	const current = ++generation;
	try {
		const read = await session();
		// Fetch the statement after observing activation so its balances include the purchase.
		const [history, cardState, purchases, renewals, status, changes, seats] = await Promise.all([
			billingRequest("/invoice", "status").catch(() => undefined),
			billingRequest("/payment-method", "status").catch(() => undefined),
			billingRequest("/purchase", "status").catch(() => undefined),
			billingRequest("/renewal", "status").catch(() => undefined),
			checkout("status").catch(() => undefined),
			changeRequest("status").catch(() => undefined),
			billingRequest("/seats", "status").catch(() => undefined),
		]);
		if (current !== generation) return;
		const [{ data: summary }, { data: invoices }, { data: events }, offers] = await Promise.all([
			read("summary"),
			read("invoices?limit=5"),
			read("usage/events?limit=10"),
			read("plans").catch(() => null),
		]);
		if (current !== generation) return;
		notice.textContent = "";
		login.hidden = true;
		el("logout").hidden = el("statement").hidden = false;
		el("date").textContent = `Updated ${date(summary.generatedAt)}`;
		sections.replaceChildren();
		section(
			"Subscriptions",
			summary.subscriptions.map((s) => [
				s.planKey ?? "Plan",
				s.status +
					(s.currentPeriodEnd
						? ` · ${s.cancelAtPeriodEnd ? "ends" : "period ends"} ${date(s.currentPeriodEnd)}`
						: ""),
			]),
			"No subscriptions yet.",
		);
		paymentMethodPanel(cardState);
		// Status failures must not hide usage and invoices or allow a second mutation.
		if ([purchases, renewals, status, changes, seats].includes(undefined)) {
			notice.textContent = "Could not check billing actions. Retrying shortly.";
			setTimeout(() => {
				if (generation === current) load();
			}, 4000);
		} else {
			purchasePanel(purchases);
			const purchase = purchases?.receipt;
			if (["creating", "open", "processing"].includes(purchase?.status))
				setTimeout(
					() => {
						if (generation === current) load();
					},
					purchase.status === "open" ? 15000 : 4000,
				);

			renewalPanel(renewals);
			if (renewals?.receipt?.status === "processing")
				setTimeout(() => {
					if (generation === current) load();
				}, 4000);
			seatPanel(seats);
			const seatChange = seats?.change;
			if (["processing", "scheduled", "payment_required"].includes(seatChange?.status))
				setTimeout(
					() => {
						if (current === generation) load();
					},
					seatChange.status === "processing" ? 4000 : 30000,
				);
			const change = changes?.change;
			if (change) changePanel(change);
			if (["processing", "scheduled", "payment_required"].includes(change?.status))
				setTimeout(
					() => {
						if (generation === current) load();
					},
					change.status === "processing" ? 4000 : 30000,
				);
			const pending = status?.checkout;
			if (pending) checkoutPanel(pending);
			if (
				(!purchase || ["expired", "activated", "failed"].includes(purchase.status)) &&
				(!seatChange ||
					["applied", "expired", "cancelled", "failed"].includes(seatChange.status)) &&
				!["processing", "requires_review"].includes(renewals?.receipt?.status) &&
				(!pending || ["activated", "expired", "failed"].includes(pending.status)) &&
				(!change || ["applied", "expired", "cancelled", "failed"].includes(change.status))
			)
				comparison(offers?.data, !!status, !!changes);
			if (["creating", "processing", "open"].includes(pending?.status)) {
				setTimeout(
					() => {
						if (generation === current) load();
					},
					pending.status === "open" ? 15000 : 4000,
				);
			}
		}

		section(
			"Balances",
			summary.balances.map((b) => [
				b.featureKey,
				b.unlimited ? "Unlimited" : `${b.available} ${b.unit} available · ${b.held} held`,
			]),
			"No metered allowances.",
		);
		section(
			"Entitlements",
			summary.entitlements.map((e) => [e.key, e.active ? "Active" : "Inactive"]),
			"No entitlements.",
		);
		section(
			"Recent usage",
			events.map((e) => [
				`${date(e.recordedAt)} · ${e.featureKey}`,
				`${e.quantity} ${e.featureUnit}`,
			]),
			"No usage recorded in the last 30 days.",
		);
		if (history) invoiceHistory(history);
		else {
			if (history === undefined)
				sections.append(textNode("p", "Invoice details are temporarily unavailable."));
			section(
				"Recent invoices",
				invoices.map((i) => [
					i.number ?? date(i.createdAt),
					`${i.status} · ${invoiceAmount(i.totalMinor, i.currency)}`,
				]),
				"No invoices yet.",
			);
		}
	} catch {
		if (current !== generation) return;
		clear();
		notice.textContent = "Sign in to see your billing statement.";
	}
}
login.onsubmit = async (event) => {
	event.preventDefault();
	const password = el("password").value;
	login.reset();
	try {
		const res = await post("/login", { "x-demo-password": password });
		if (!res.ok) throw Error();
		await load();
	} catch {
		notice.textContent = "Could not sign in. Check your demo password and connection.";
	}
};
el("check").onsubmit = async (event) => {
	event.preventDefault();
	const current = generation;
	try {
		const read = await session();
		const result = await read("usage/check", {
			featureId: el("feature").value,
			value: el("units").value || undefined,
		});
		if (current === generation)
			el("verdict").textContent = result.data.allowed
				? "Available now. No credit was spent."
				: "Unavailable now. No credit was spent.";
	} catch {
		if (current === generation)
			el("verdict").textContent = "Check the feature ID and refresh your statement.";
	}
};
el("reload").onclick = load;
el("logout").onclick = async () => {
	try {
		const result = await post("/logout");
		if (!result.ok && result.status !== 401) throw Error();
		clear();
		notice.textContent = "Signed out.";
	} catch {
		notice.textContent = "Could not sign out. Try again.";
	}
};
load();
