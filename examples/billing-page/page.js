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
async function load() {
	const current = ++generation;
	try {
		const read = await session();
		const [{ data: summary }, { data: invoices }, { data: events }] = await Promise.all([
			read("summary"),
			read("invoices?limit=5"),
			read("usage/events?limit=10"),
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
		section(
			"Recent invoices",
			invoices.map((i) => [
				i.number ?? date(i.createdAt),
				`${i.status} · ${i.totalMinor ?? i.amountPaidMinor} ${i.currency.toUpperCase()} minor units`,
			]),
			"No invoices yet.",
		);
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
