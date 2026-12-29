import { createQuotum } from "@quotumapp/sdk";

const {
	QUOTUM_BASE_URL: baseUrl,
	QUOTUM_API_KEY: apiKey,
	QUOTUM_ACCOUNT_ID: accountId,
	QUOTUM_ENTITY_ID: entityId,
	QUOTUM_FEATURE_ID: featureId,
} = process.env;
const [operationId, value] = process.argv.slice(2);
if (!baseUrl || !apiKey || !accountId || !featureId || !operationId || !value) {
	throw new Error("Set the Quotum environment variables and run node track.mjs <job-id> <value>");
}

const account = createQuotum({ baseUrl, apiKey }).account(accountId);
const subject = entityId === undefined ? account : account.entity(entityId);
// Use the same persisted ID and input on every attempt for this completed job.
const result = await subject.track({ featureId, value, operationId });
console.log(result.receiptId);
