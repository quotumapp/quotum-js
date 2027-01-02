import { object, string } from "./validation.js";

// Only pass explicitly reviewed response fields through to a customer-facing application.
export function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
	return (
		object(value) &&
		Object.keys(value).length === keys.length &&
		keys.every((key) => Object.hasOwn(value, key))
	);
}
export const uuid = (v: unknown): v is string =>
	string(v) &&
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(v);
