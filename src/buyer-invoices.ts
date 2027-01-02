import { exact, uuid } from "./buyer-billing.js";
import { invalid } from "./errors.js";
import { buyer, hostedLink } from "./plan-checkouts.js";
import type { Transport } from "./transport.js";
import type { AccountHandle, BuyerInvoice, BuyerInvoiceLink, BuyerInvoicePage } from "./types.js";
import {
	identifier,
	knownKeys,
	nullableString,
	protocol,
	string,
	timestamp,
} from "./validation.js";

const states = ["open", "paid", "void", "uncollectible"];
const amounts = ["amountPaidMinor", "amountDueMinor", "totalMinor", "amountRemainingMinor"];
const times = ["paidAt", "dueAt", "periodStart", "periodEnd"];
const fields = [
	"id",
	"number",
	"status",
	"currency",
	"createdAt",
	"collectionMethod",
	...amounts,
	...times,
];
const totals = [
	"taxMinor",
	"discountMinor",
	"subtotalMinor",
	"creditNoteMinor",
	"creditBalanceMinor",
	"refundedMinor",
];
const detailFields = [...fields, ...totals, "lines", "linesTruncated", "canDownloadPdf", "canPay"];
const minor = (v: unknown) => v === null || Number.isSafeInteger(v);
const when = (v: unknown) => v === null || timestamp(v);
function invoiceId(id: string) {
	if (!uuid(id)) invalid("Expected an invoice UUID");
	return id.toLowerCase();
}
function row(item: unknown, expected?: string) {
	if (
		!exact(item, expected ? detailFields : fields) ||
		!uuid(item.id) ||
		(expected && expected !== item.id) ||
		!nullableString(item.number) ||
		!string(item.status) ||
		!states.includes(item.status) ||
		!timestamp(item.createdAt) ||
		!string(item.currency) ||
		!/^[a-z]{3}$/u.test(item.currency) ||
		!amounts.every((key) => minor(item[key])) ||
		!times.every((key) => when(item[key])) ||
		(item.collectionMethod !== null &&
			item.collectionMethod !== "send_invoice" &&
			item.collectionMethod !== "charge_automatically")
	)
		protocol();
	return item;
}
function invoice(v: unknown, expected: string): BuyerInvoice {
	const detail = row(v, expected);
	if (
		!totals.every((k) => minor(detail[k])) ||
		typeof detail.linesTruncated !== "boolean" ||
		typeof detail.canDownloadPdf !== "boolean" ||
		typeof detail.canPay !== "boolean" ||
		(detail.canPay &&
			(detail.status !== "open" ||
				typeof detail.amountRemainingMinor !== "number" ||
				detail.amountRemainingMinor <= 0)) ||
		(detail.canDownloadPdf &&
			detail.status !== "paid" &&
			detail.status !== "void" &&
			!detail.canPay) ||
		!Array.isArray(detail.lines) ||
		!detail.lines.every(
			(line) =>
				exact(line, [
					"description",
					"quantity",
					"amountMinor",
					"periodStart",
					"periodEnd",
					"proration",
				]) &&
				nullableString(line.description) &&
				minor(line.quantity) &&
				minor(line.amountMinor) &&
				when(line.periodStart) &&
				when(line.periodEnd) &&
				(line.proration === null || typeof line.proration === "boolean"),
		)
	)
		protocol();
	return detail as BuyerInvoice;
}
function invoiceLink(v: unknown, pdf: boolean): BuyerInvoiceLink {
	if (!exact(v, ["url"]) || !string(v.url) || !hostedLink(v.url)) protocol();
	const url = new URL(v.url);
	if (
		!["invoice.stripe.com", "pay.stripe.com"].includes(url.hostname) ||
		url.port ||
		(pdf
			? !url.pathname.endsWith("/pdf")
			: !!url.hash ||
				!/^\/(?:i|invoice)\/[^/]/u.test(url.pathname) ||
				url.pathname.endsWith("/pdf"))
	)
		protocol();
	return { url: v.url };
}

export function accountBuyerInvoices(
	transport: Transport,
	path: string,
): AccountHandle["invoices"]["selfService"] {
	const base = `${path}/self-service/invoices`;
	return Object.freeze<AccountHandle["invoices"]["selfService"]>({
		list(actor, input = {}, options) {
			knownKeys(input, ["limit", "cursor", "status"]);
			const { limit = 25, cursor, status } = input;
			if (!Number.isInteger(limit) || limit < 1 || limit > 100)
				invalid("Expected invoice limit from 1 to 100");
			const query = new URLSearchParams({ limit: String(limit) });
			if (status !== undefined) {
				if (!states.includes(status)) invalid("Invalid issued invoice status");
				query.set("status", status);
			}
			if (cursor !== undefined) query.set("cursor", identifier(cursor, "cursor", 4096));
			return transport.send(
				{
					path: `${base}?${query}`,
					actor: buyer(actor),
					validate(v) {
						if (
							!exact(v, ["items", "nextCursor"]) ||
							!Array.isArray(v.items) ||
							v.items.length > limit ||
							!(
								v.nextCursor === null ||
								(string(v.nextCursor) &&
									v.nextCursor &&
									v.nextCursor !== cursor &&
									v.items.length === limit)
							) ||
							v.items.some((i) => {
								const entry = row(i);
								return status !== undefined && entry.status !== status;
							})
						)
							protocol();
						return v as BuyerInvoicePage;
					},
				},
				options,
			);
		},
		get(id, actor, options) {
			const expected = invoiceId(id);
			return transport.send(
				{ path: `${base}/${expected}`, actor: buyer(actor), validate: (v) => invoice(v, expected) },
				options,
			);
		},
		pay(id, actor, options) {
			return transport.send(
				{
					path: `${base}/${invoiceId(id)}/payment-link`,
					actor: buyer(actor),
					method: "POST",
					singleUse: true,
					body: {},
					validate: (value) => invoiceLink(value, false),
				},
				options,
			);
		},
		pdf(id, actor, options) {
			return transport.send(
				{
					path: `${base}/${invoiceId(id)}/pdf`,
					actor: buyer(actor),
					method: "POST",
					singleUse: true,
					body: {},
					validate: (value) => invoiceLink(value, true),
				},
				options,
			);
		},
	});
}
