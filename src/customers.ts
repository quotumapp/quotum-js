import { invalid } from "./errors.js";
import type { Transport } from "./transport.js";
import type {
	CustomerDetails,
	CustomerDirectory,
	CustomerFilters,
	CustomerProfile,
	CustomerUpdate,
	Entity,
	EntityHandle,
	EntityUpdate,
	EntityVersion,
	RequestOptions,
} from "./types.js";
import {
	identifier,
	knownKeys,
	nullableString,
	object,
	protocol,
	string,
	timestamp,
} from "./validation.js";

const contactFields = ["name", "email", "metadata"];
const editFields = ["version", "replaceMetadata", "removeMetadata"];
const version = (n: unknown): n is number =>
	typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function metadata(input: CustomerDetails) {
	if (input.metadata !== undefined && !object(input.metadata))
		invalid("metadata must be an object");
}
function checkEdit(input: CustomerUpdate) {
	if (!version(input.version)) invalid("A current version is required");
	if (input.replaceMetadata !== undefined && typeof input.replaceMetadata !== "boolean")
		invalid("replaceMetadata must be boolean");
	if (input.removeMetadata !== undefined) {
		if (!Array.isArray(input.removeMetadata) || input.removeMetadata.length > 100)
			invalid("removeMetadata must be an array of at most 100 keys");
		for (const key of input.removeMetadata) identifier(key, "metadata key");
	}
	metadata(input);
}
function contact(input: CustomerDetails) {
	if (input.name != null) identifier(input.name, "name");
	if (input.email != null) identifier(input.email, "email", 320);
	metadata(input);
	return input;
}
export function contactBody(input: CustomerDetails) {
	knownKeys(input, contactFields);
	return contact(input);
}
export function editBody(input: CustomerUpdate) {
	knownKeys(input, [...contactFields, ...editFields]);
	checkEdit(input);
	contact(input);
	return input;
}
function identity(value: unknown) {
	return (
		object(value) &&
		string(value.id) &&
		string(value.billingAccountId) &&
		nullableString(value.name) &&
		nullableString(value.email) &&
		version(value.version) &&
		timestamp(value.createdAt) &&
		timestamp(value.updatedAt)
	);
}
export function profileResult(value: unknown, id: string): CustomerProfile {
	if (
		!object(value) ||
		!identity(value) ||
		value.billingAccountId !== id ||
		!object(value.metadata)
	)
		protocol();
	return value as unknown as CustomerProfile;
}
export function directory(transport: Transport) {
	return Object.freeze({
		list: async (input: CustomerFilters = {}, request?: RequestOptions) => {
			knownKeys(input, [
				"cursor",
				"limit",
				"q",
				"sort",
				"provider",
				"status",
				"planKey",
				"from",
				"to",
			]);
			const limit = input.limit ?? 25;
			if (!version(limit) || limit > 100) invalid("limit must be between 1 and 100");
			const query = new URLSearchParams();
			for (const [key, value] of Object.entries(input)) {
				if (value !== undefined)
					query.set(
						key,
						key === "limit" ? String(limit) : identifier(value, key, key === "cursor" ? 512 : 200),
					);
			}
			const search = query.toString();
			return transport.send(
				{
					path: `/v1/admin/customers${search ? `?${search}` : ""}`,
					validate: (value): CustomerDirectory => {
						if (
							!object(value) ||
							!nullableString(value.nextCursor) ||
							!Array.isArray(value.items) ||
							value.items.length > limit ||
							!value.items.every(
								(row: unknown) =>
									object(row) &&
									identity(row) &&
									Array.isArray(row.providers) &&
									row.providers.every(string) &&
									Array.isArray(row.plans) &&
									row.plans.every(
										(plan: unknown) =>
											object(plan) &&
											nullableString(plan.planKey) &&
											nullableString(plan.provider) &&
											string(plan.status),
									),
							)
						)
							protocol();
						return value as unknown as CustomerDirectory;
					},
				},
				request,
			);
		},
	});
}
export function entityMethods(
	transport: Transport,
	path: string,
	parse: (value: unknown) => Entity,
): Pick<EntityHandle, "update" | "archive" | "restore"> {
	async function change(
		action: "update" | "archive" | "restore",
		input: EntityUpdate,
		options?: RequestOptions,
	) {
		knownKeys(input, action === "update" ? [...editFields, "kind", "metadata"] : ["version"]);
		checkEdit(input);
		if (input.kind !== undefined) identifier(input.kind, "kind", 120);
		const body = { ...input, action };
		return transport.send(
			{
				path,
				method: "PATCH",
				body,
				validate: (value) => {
					const row = parse(value);
					if (
						row.version !== body.version + 1 ||
						(action === "archive" ? !timestamp(row.archivedAt) : row.archivedAt !== null)
					)
						protocol();
					return row;
				},
			},
			{ ...options, maxRetries: 0 },
		);
	}
	return {
		update: (input, options) => change("update", input, options),
		archive: (input: EntityVersion, options) => change("archive", input, options),
		restore: (input: EntityVersion, options) => change("restore", input, options),
	};
}
