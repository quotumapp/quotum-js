import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const apiRoot = process.argv[2];
const packagePath = process.argv[3];
if (!apiRoot || !packagePath)
	throw new Error("Usage: bun scripts/test-http.ts <api-checkout> <tarball>");
const api = resolve(apiRoot);
const work = await mkdtemp(join(tmpdir(), "quotum-http-"));
try {
	await writeFile(join(work, "package.json"), JSON.stringify({ private: true, type: "module" }));
	execFileSync(
		"npm",
		["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", resolve(packagePath)],
		{
			cwd: work,
			stdio: "inherit",
			env: { ...process.env, npm_config_cache: join(work, "npm-cache") },
		},
	);
	const sdk = JSON.stringify(join(work, "node_modules/@quotumapp/sdk/dist/index.js"));
	const contract = JSON.parse(
		await readFile(join(work, "node_modules/@quotumapp/sdk/contracts/v1/source.json"), "utf8"),
	);
	const spec = await readFile(join(api, "contracts/v1/openapi.json"));
	if (createHash("sha256").update(spec).digest("hex") !== contract.sha256)
		throw new Error("The packed SDK and HTTP server contracts differ");
	if (!contract.workingTree) {
		const revision = execFileSync("git", ["rev-parse", "HEAD"], {
			cwd: api,
			encoding: "utf8",
		}).trim();
		const dirty = execFileSync(
			"git",
			[
				"status",
				"--porcelain",
				"--",
				"src",
				"scripts",
				"tests",
				"examples",
				"migrations",
				"contracts",
				"bun.lock",
				"package.json",
			],
			{ cwd: api, encoding: "utf8" },
		).trim();
		if (revision !== contract.revision || dirty)
			throw new Error("Conformance must use the clean pinned public API commit");
	}
	const trackingExample = join(work, "track.mjs");
	await cp(new URL("../examples/track.mjs", import.meta.url), trackingExample);
	const example = join(work, "ai-reservations.mjs");
	await cp(new URL("../examples/ai-reservations.mjs", import.meta.url), example);
	const helper = (name: string) => JSON.stringify(join(api, "tests/integration/helpers", name));
	const source = (name: string) => JSON.stringify(join(api, "src", name));
	const harness = `
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createOperator, createQuotum } from ${sdk};
import { parseCatalogImports } from ${source("catalog/import-config.ts")};
import { syncConfiguredCatalog } from ${source("catalog/provision.ts")};
import { createLocalPostgresContext, describeLocalPostgres, integrationProjectContext } from ${helper("local-postgres.ts")};
import { resetAndSeedIntegrationData } from ${helper("catalog-fixtures.ts")};
import { aiCreditsCatalog, publishAiCreditsCatalog } from ${helper("metering-catalog.ts")};
import { createIntegrationApp } from ${helper("app-fixture.ts")};
const lane = describeLocalPostgres(describe, describe.skip);
async function runReferenceApp({baseUrl, apiKey, accountId, stateDirectory, featureId}, ...args) {
 const child = Bun.spawn(["node", ${JSON.stringify(example)}, "--state-dir", stateDirectory, ...args], {
  env: {PATH: process.env.PATH, QUOTUM_BASE_URL: baseUrl, QUOTUM_API_KEY: apiKey, QUOTUM_ACCOUNT_ID: accountId,
   ...(featureId === undefined ? {} : {QUOTUM_FEATURE_ID: featureId})}, stdout: "pipe", stderr: "pipe"});
 const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
 expect(stdout.includes(apiKey) || stderr.includes(apiKey)).toBe(false);
 return {code, stdout, stderr};
}
import { seedOverageSubscriber, overageFeatureKey } from ${helper("overage-fixtures.ts")};
import { linkStripeCustomer, seedPhase3CatalogMigration, seedPhase3ControlCatalog, seedSelfServicePurchases } from ${helper("phase3-fixtures.ts")};
let context, server, account, entity, quotum, credential, fixture;
lane("packed public SDK over real HTTP", () => {
 beforeAll(async () => {
  context = await createLocalPostgresContext();
  await resetAndSeedIntegrationData(context.sql);
  await publishAiCreditsCatalog(context.repository);
  fixture = createIntegrationApp(context);
  server = Bun.serve({hostname: "127.0.0.1", port: 0, fetch: request => fixture.app.handle(request)});
  const authorization = new Headers(fixture.authHeaders()).get("authorization");
  if (!authorization) throw new Error("Missing disposable test credential");
  const dropped = new Set();
  credential = authorization.slice(7);
  quotum = createQuotum({baseUrl: server.url.origin, apiKey: authorization.slice(7), maxRetries: 0,
   fetch: async (url, init) => {
    const response = await fetch(url, init);
    const phase = init.method === "POST" ? url.endsWith("/usage/track") ? "track" : url.endsWith("/usage/consume") ? "consume" : url.endsWith("/reservations") ? "reserve" : url.endsWith("/confirm") ? "confirm" : url.endsWith("/release") ? "release" : null : null;
    if (phase && response.ok && !dropped.has(phase)) {
     dropped.add(phase); await response.text(); throw new Error("Simulated response loss after commit");
    }
    return response;
   }
  });
  account = quotum.account("packed-payer");
  entity = account.entity("workspace/packed");
 });
 afterAll(async () => { server?.stop(true); await context?.sql.close(); });
 it("simulates typed rates, reads the price book and activates through the packed operator client",async()=>{
 const catalog=structuredClone(aiCreditsCatalog);
 catalog.features[1].dimensions=[{key:"gpu",type:"string",values:["A100","H100"]},{key:"spot",type:"boolean",values:[false,true],fallback:false}];
 catalog.rateCards[0].rates=[{key:"h100",when:{gpu:"H100"},ratePerUnit:"20"}];
 catalog.rateCards[0].multipliers=[{key:"spot",when:{spot:true},factor:"0.3"}];
 const input={catalog,featureKey:"model_tokens",quantity:"10",dimensions:{gpu:"H100",spot:true}};
 expect(await quotum.pricing.simulate(input)).toMatchObject({walletQuantity:"60",pricing:{rule:"h100"}});
 expect(await quotum.pricing.simulate({...input,dimensions:{gpu:"H100"}})).toMatchObject({walletQuantity:"200"});
 expect((await quotum.catalog.list({provider:"stripe",channel:"web"})).plans).toBeArray();
 const operator=createOperator({baseUrl:server.url.origin,apiKey:credential,operatorKey:context.env.operatorApiKey,actor:"pricing@example.org"});
 const review=await operator.pricing.preview();
 expect(review.enabled).toBe(false);
 const activate={reviewHash:review.reviewHash};
 expect((await operator.pricing.execute(activate,"activate-sdk")).enabled).toBe(true);
 expect((await quotum.pricing.get()).enabled).toBe(true);
 });
 it("manages a profile and archives and restores the same entity via the packed SDK",async()=>{
 const customer=quotum.account("packed-contact");
 await customer.createWithProfile({name:"Packed Example",email:"owner@example.org",metadata:{team:"sales"}});
 const page=await quotum.support.customers.list({q:"Packed Example",limit:1});
 expect(page.items[0].billingAccountId).toBe("packed-contact");
 const profile=await customer.getProfile();
 const update=await customer.update({version:profile.version,name:"Updated",removeMetadata:["team"]});
 expect(update).toMatchObject({name:"Updated",metadata:{},version:2});
 await expect(customer.update({version:profile.version,name:"Stale"})).rejects.toMatchObject({code:"CUSTOMER_VERSION_CONFLICT"});
 const unit=customer.entity("room/a");
 const created=await unit.create({kind:"team"});
 const edited=await unit.update({version:created.version,kind:"workspace"});
 const archived=await unit.archive({version:edited.version});
 expect(await customer.listEntities()).toHaveLength(0);
 expect((await customer.listEntities({includeArchived:true}))[0].externalId).toBe("room/a");
 expect((await unit.restore({version:archived.version})).id).toBe(created.id);
 });
 it("creates an account and entity, consumes, recovers a lost response and reads exactly one receipt", async () => {
  expect(await account.create()).toMatchObject({id: "packed-payer"});
  expect(await account.get()).toMatchObject({id: "packed-payer"});
  expect(await entity.create({kind: "workspace"})).toMatchObject({externalId: "workspace/packed"});
  expect(await entity.get()).toMatchObject({externalId: "workspace/packed"});
  await context.repository.grantAllocation(integrationProjectContext(), {billingAccountId: "packed-payer", featureKey: "ai_credits", quantity: "10", sourceKind: "credit_grant", sourceKey: "test-grant"});
  expect(await entity.check({featureId: "model_tokens", value: 100n})).toMatchObject({allowed: true, kind: "metered"});
  const result = await entity.consume({featureId: "model_tokens", value: 100, operationId: "packed/job"});
  expect(result).toMatchObject({allowed: true, rated: {value: "0.5"}, balance: {available: "9.5"}});
  expect((await entity.getOperation({operation: "consume", operationId: "packed/job"})).outcome).toEqual(result);
  if (!result.allowed) throw new Error("consume was denied");
  expect(typeof result.usageEventId === "string" && result.usageEventId.length > 0).toBe(true);
  expect(await entity.getReceipt(result.receiptId)).toMatchObject({receiptId: result.receiptId, usageEventId: result.usageEventId, billingAccountId: "packed-payer", entityId: "workspace/packed", deductionCount: 1});
  expect((await entity.listReceiptDeductions({receiptId: result.receiptId, limit: 1})).items).toHaveLength(1);
  await expect(account.getReceipt(result.receiptId)).rejects.toMatchObject({code: "RECEIPT_NOT_FOUND", status: 404});
  expect(await entity.consume({featureId: "model_tokens", value: "100.000", operationId: "packed/job"})).toEqual(result);
  const [count] = await context.sql\x60SELECT count(*)::int AS events FROM usage_events WHERE project_id = \${integrationProjectContext().projectInstanceId} AND customer_id = (SELECT id FROM customers WHERE project_id = \${integrationProjectContext().projectInstanceId} AND billing_account_id = 'packed-payer')\x60;
  expect(count.events).toBe(1);
  const page = await account.usage.series({groupBy:"entity", interval:"week", limit:1});
  expect(page.items).toMatchObject([{groupValue:"workspace/packed",quantity:"100",walletQuantity:"0.5",eventCount:1}]);
  expect(page.nextCursor).toBeNull();
  const events=await account.usage.listEvents({entityId:"workspace/packed",from:page.from,to:page.to});
  expect(events.items.map(e=>e.id)).toEqual([result.usageEventId]);
 });
 it("recovers reserve, confirm and release over HTTP without duplicating holds or usage", async () => {
  const ai = quotum.account("packed-ai");
  await ai.create();
  await context.repository.grantAllocation(integrationProjectContext(), {billingAccountId: "packed-ai", featureKey: "ai_credits", quantity: "10", sourceKind: "credit_grant", sourceKey: "ai-grant"});
  const workspace = ai.entity("ai-workspace");
  await workspace.create({kind: "workspace"});
  const hold = await workspace.reserve({featureId: "model_tokens", value: 100n, operationId: "generation"});
  expect(hold.allowed).toBe(true);
  if (!hold.allowed) throw new Error("reserve was denied");
  expect((await workspace.getOperation({operation: "reserve", operationId: "generation"})).outcome).toEqual(hold);
  await expect(ai.confirm({reservationId: hold.reservationId, value: 60, operationId: "wrong-scope"})).rejects.toMatchObject({code: "RESERVATION_NOT_FOUND"});
  const confirmed = await workspace.confirm({reservationId: hold.reservationId, value: 60, operationId: "generation"});
  expect(confirmed).toMatchObject({allowed: true, status: "confirmed", balance: {held: "0", available: "9.7"}});
  if (!confirmed.allowed) throw new Error("confirm was denied");
  expect(await workspace.getReceipt(confirmed.receiptId)).toMatchObject({operation: "confirm", reservationId: hold.reservationId, entityId: "ai-workspace"});
  expect((await workspace.getOperation({operation: "confirm", operationId: "generation"})).outcome).toEqual(confirmed);
  const unused = await workspace.reserve({featureId: "model_tokens", value: 100, operationId: "unused"});
  if (!unused.allowed) throw new Error("second reserve was denied");
  const released = await workspace.release({reservationId: unused.reservationId, operationId: "unused"});
  expect(released.status).toBe("released");
  expect((await workspace.getOperation({operation: "release", operationId: "unused"})).outcome).toEqual(released);
  expect((await workspace.getReservation(unused.reservationId)).status).toBe("released");
  const [count] = await context.sql\x60SELECT count(*)::int AS events FROM usage_events WHERE project_id = \${integrationProjectContext().projectInstanceId} AND reservation_id = \${hold.reservationId}\x60;
  expect(count.events).toBe(1);
 });
 it("runs the installed reference application through restart, response loss, zero usage, denial and expiry", async () => {
  await quotum.account("reference-app").create();
  await context.repository.grantAllocation(integrationProjectContext(), {billingAccountId: "reference-app", featureKey: "ai_credits", quantity: "10", sourceKind: "credit_grant", sourceKey: "reference-grant"});
  const run = (...args) => runReferenceApp({baseUrl: server.url.origin, apiKey: credential, accountId: "reference-app",
   stateDirectory: ${JSON.stringify(join(work, "jobs"))}, featureId: "model_tokens"}, ...args);
  const stopped = await run("--job", "restart", "--crash-after-work");
  expect(stopped.code).not.toBe(0);
  const restarted = await run("--job", "restart", "--drop-response", "confirm");
  expect(restarted.code).toBe(0);
  expect(JSON.parse(restarted.stdout)).toMatchObject({phase: "confirmed", featureId: "model_tokens", workRuns: 1, actualValue: "2"});
  for (const [scenario, phase] of [["zero", "released"], ["denied", "denied"], ["expired", "expired"]]) {
   const result = await run("--job", scenario, "--scenario", scenario, "--drop-response", scenario === "zero" ? "release" : "reserve");
   expect(result.code).toBe(0);
   expect(JSON.parse(result.stdout)).toMatchObject({phase, workRuns: scenario === "zero" ? 1 : 0});
  }
 });
 it("mints, rotates and revokes an account session through the server SDK",async()=>{
  const target=quotum.account("packed-sessions");
  await target.create();
  expect((await target.billingSummary()).billingAccountId).toBe("packed-sessions");
  expect((await target.entitlements()).entitlements).toBeArray();
  expect((await target.invoices.list({limit:2})).items).toBeArray();
  const origin="https://merchant.test";
  const first=await target.sessions.create({origin});
  const read=({sessionId,accessToken})=>fetch(server.url.origin+"/v1/customer-sessions/"+sessionId+"/summary",{headers:{origin,authorization:"Bearer "+accessToken}});
  expect((await read(first)).status).toBe(200);
  const next=await target.sessions.refresh(first.sessionId,first.refreshToken);
  expect((await read(first)).status).toBe(401);
  expect((await read(next)).status).toBe(200);
  await target.sessions.revoke(next.sessionId);
  expect((await read(next)).status).toBe(401);
 });
 it("recovers a lost tracking response and reconciles the receipt with filtered events",async()=>{
  const payer="packed-usage";
  await seedOverageSubscriber(context.sql,{account:payer,provider:"stripe"});
  const target=quotum.account(payer);
  const subject=target.entity("node-a");
  await subject.create({kind:"worker"});
  const input={featureId:overageFeatureKey(payer),value:"100",operationId:"packed/track"};
  const success=await subject.track(input);
  expect((await target.balances.get(input.featureId)).featureKey).toBe(input.featureId);
  expect(success).toMatchObject({operation:"track",entityId:"node-a",usage:{value:"100"}});
  expect(success).not.toHaveProperty("allowed");
  expect((await subject.getOperation({operation:"track",operationId:input.operationId})).outcome).toEqual(success);
  expect(await subject.getReceipt(success.receiptId)).toMatchObject({operation:"track",usageEventId:success.usageEventId,deductionCount:0});
  expect(await subject.track({...input,value:100n})).toEqual(success);
  await expect(target.track(input)).rejects.toMatchObject({code:"IDEMPOTENCY_CONFLICT"});
  const replay = Bun.spawn(["node", ${JSON.stringify(trackingExample)}, input.operationId, input.value], {
    env: { PATH: process.env.PATH, QUOTUM_BASE_URL: server.url.origin, QUOTUM_API_KEY: credential,
      QUOTUM_ACCOUNT_ID: payer, QUOTUM_ENTITY_ID: "node-a", QUOTUM_FEATURE_ID: input.featureId },
    stdout: "pipe", stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([new Response(replay.stdout).text(), new Response(replay.stderr).text(), replay.exited]);
  expect(stdout.includes(credential) || stderr.includes(credential)).toBe(false);
  expect(code).toBe(0);
  expect(stdout.trim()).toBe(success.receiptId);
  const page=await target.usage.listEvents({operation:"track",entityId:"node-a"});
  expect(page.items.map(item=>item.id)).toEqual([success.usageEventId]);
 });
 it("compares eligible plans and calculates a non-executable seat estimate",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  await linkStripeCustomer(context.sql,"pricing-page");
  const target=quotum.account("pricing-page");
  const {plans}=await target.plans.list();
  expect(plans[0]).toMatchObject({action:"activate",planKey:"migration-plan"});
  const {planKey,version}=plans[0];
  const quote=await target.plans.preview({planKey,version,quantities:{licensed_seats:8}});
  expect(quote).toMatchObject({currency:"USD",recurringMinor:2700,dueNowMinor:2700});
  expect(quote).not.toHaveProperty("previewToken");
 });
 it("changes renewal once per confirmed buyer decision through the packed SDK",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  const name="migration-stripe", external="sub_migrate_stripe";
  await linkStripeCustomer(context.sql,name);
  const changes=quotum.account(name).renewalChanges;
  expect(await changes.list("buyer")).toEqual([]);
  const end=Math.floor(Date.now()/1000)+864000;
  await context.sql\x60UPDATE subscriptions SET current_period_end=to_timestamp(\${end}) WHERE external_subscription_id=\${external}\x60;
  await context.repository.renewalChanges.scope(integrationProjectContext()).permission(
    {planKey:"migration-plan",version:1,enabled:true},"publisher");
  const previous=fixture;
  try {
    fixture=createIntegrationApp(context);
    let writes=0;
    const live={id:external,customer:"cus_migration-stripe",currency:"usd",created:end-2592000,status:"active",
      cancel_at_period_end:false,metadata:{billingAccountId:name},
      items:{data:["base","seats"].map(k=>({id:"si_migrate_"+k,quantity:k==="base"?1:7,
       price:{id:"price_migrate_v1_"+k,product:"prod_migrate_v1_"+k,currency:"usd",unit_amount:k==="base"?1000:100},
       current_period_start:end-2592000,current_period_end:end}))}};
    Object.assign(fixture.stripe.client,{
      retrieveSubscription:async()=>live,listCustomerSubscriptions:async()=>[live],
      updateSubscription:async(id,change)=>{if(id!==external)throw Error("wrong subscription");
        writes++;Object.assign(live,change);throw Error("Response lost");}
    });
    for(const action of ["cancel","resume"]){
      const [option]=await changes.list("buyer");
      expect(option).toMatchObject({action,blockedReason:null,version:1});
      const q=await changes.preview({subscriptionId:option.subscriptionId,action},"buyer");
      expect(q.status).toBe("quoted");
      await expect(changes.confirm(q.id,"other",action)).rejects.toMatchObject({code:"RENEWAL_BUYER_MISMATCH"});
      const receipt=await changes.confirm(q.id,"buyer",action);
      expect(receipt).toMatchObject({status:"applied",action});
      expect(await changes.confirm(q.id,"buyer",action)).toEqual(receipt);
      expect(await changes.get(q.id,"buyer")).toEqual(receipt);
      expect(await changes.current("buyer")).toBeNull();
    }
    expect(writes).toBe(2);
  } finally { fixture=previous; }
 });

 it("recovers a pending seat increase on the subscribed version through the packed SDK",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  const name="migration-stripe",external="sub_migrate_stripe",customer="cus_"+name;
  await linkStripeCustomer(context.sql,name);
  const changes=quotum.account(name).seatChanges;
  expect(await changes.list("buyer")).toEqual([]);
  const end=Math.floor(Date.now()/1000)+864000;
  await context.sql\x60UPDATE subscriptions SET current_period_end=to_timestamp(\${end}) WHERE external_subscription_id=\${external}\x60;
  await context.repository.planChanges.scope(integrationProjectContext()).seatPermission(
    {planKey:"migration-plan",version:1,enabled:true},"publisher");
  const previous=fixture;
  try {
    fixture=createIntegrationApp(context);
    let writes=0;
    const price=id=>({id,active:true,product:id.replace("price_","prod_"),currency:"usd",billing_scheme:"per_unit",
      unit_amount:id.endsWith("base")?1000:100,recurring:{interval:"month",interval_count:1,usage_type:"licensed"}});
    const lines=n=>["base","seats"].map(k=>({id:"si_migrate_"+k,quantity:k==="base"?1:n,
      price:price("price_migrate_v1_"+k),current_period_start:end-2592000,current_period_end:end}));
    const live={id:external,customer,currency:"usd",created:end-2592000,status:"active",collection_method:"charge_automatically",
      metadata:{billingAccountId:name},items:{data:lines(7)},latest_invoice:{id:"in_before",status:"paid",amount_remaining:0,customer}};
    Object.assign(fixture.stripe.client,{
      prices:{retrieve:async id=>price(id)},retrieveSubscription:async()=>live,
      previewPlanInvoice:async p=>({amount_due:150,starting_balance:0,collection_method:"charge_automatically",
        due_date:null,automatic_tax:{enabled:false},customer,currency:"usd",lines:{data:[{amount:150,
          period:{start:p.subscription_details.proration_date},parent:{subscription_item_details:{proration:true,subscription:external}}}]}}),
      updateSubscription:async(id,p)=>{
        expect(id).toBe(external);writes++;
        Object.assign(live,{pending_update:{subscription_items:lines(9),metadata:p.metadata},latest_invoice:{id:"in_increase",
          created:Math.floor(Date.now()/1000),billing_reason:"subscription_update",subscription:external,customer,
          status:"open",amount_due:150,amount_paid:0,amount_remaining:150,currency:"usd",hosted_invoice_url:"https://invoice.stripe.com/i/test"}});
        throw Error("Response lost");
      }
    });
    const [offer]=await changes.list("buyer");
    expect(offer).toMatchObject({featureKey:"licensed_seats",quantity:7,version:1});
    const q=await changes.preview({featureKey:offer.featureKey,quantity:9},"buyer");
    expect(q).toMatchObject({status:"quoted",action:"increase",previousQuantity:7,quantity:9,dueNowMinor:150,recurringMinor:1900});
    const r=await changes.confirm(q.id.toUpperCase(),"buyer","seat-increase");
    expect(r.status).toBe("payment_required");
    expect(await changes.get(q.id,"buyer")).toEqual(r);
    expect(await changes.current("buyer")).toEqual(r);
    expect((await changes.resume(q.id,"buyer")).url).toBe("https://invoice.stripe.com/i/test");
    expect((await changes.confirm(q.id,"buyer","seat-increase")).id).toBe(q.id);
    expect(writes).toBe(1);
  } finally { fixture=previous; }
 });

 it("uses the account invoice history and requests a fresh Stripe PDF only on demand",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  const name="migration-stripe",customer="cus_"+name;
  await linkStripeCustomer(context.sql,name);
  const history=quotum.account(name).invoices.selfService;
  const previous=fixture;
  try {
   fixture=createIntegrationApp(context);
   await expect(history.list("manager")).rejects.toMatchObject({code:"BUYER_BILLING_DISABLED"});
   await context.repository.buyerBilling.scope(integrationProjectContext()).setPermission({action:"invoice_history",enabled:true},"publisher");
   const saved={object:"invoice",id:"in_pdf",status:"paid",customer,livemode:true,currency:"usd",amount_remaining:0,amount_paid:1900,total:1900,invoice_pdf:"https://invoice.stripe.com/i/stale/pdf",lines:{data:[],has_more:false}};
   const [record]=await context.sql\x60INSERT INTO billing_invoices(project_id,customer_id,external_invoice_id,status,amount_paid,currency,provider_created_at,raw_payload) SELECT project_id,id,'in_pdf','paid',1900,'usd',now(),\${JSON.stringify(saved)}::text::jsonb FROM customers WHERE billing_account_id=\${name} AND project_id=\${integrationProjectContext().projectInstanceId} RETURNING id\x60;
   let reads=0;
   const url="https://invoice.stripe.com/i/live/pdf";
   Object.assign(fixture.stripe.client,{async retrieveBuyerInvoice(id){reads++;return {...saved,id,invoice_pdf:url};}});
   const {items}=await history.list("manager",{status:"paid",limit:2});
   expect(items.map(x=>x.id)).toContain(record.id);
   const detail=await history.get(record.id,"manager");
   expect(detail).toMatchObject({amountRemainingMinor:0,canDownloadPdf:true,lines:[]});
   expect(JSON.stringify(detail)).not.toContain("https:");
   expect(reads).toBe(0);
   expect(await history.pdf(record.id,"manager")).toEqual({url});
   expect(reads).toBe(1);
  }finally{fixture=previous;}
 });

 it("requests a hosted payment for a sent invoice and observes settlement only on refresh",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  const name="migration-stripe",customer="cus_"+name;
  await linkStripeCustomer(context.sql,name);
  const history=quotum.account(name).invoices.selfService;
  const previous=fixture;
  const pid=integrationProjectContext().projectInstanceId;
  try {
   fixture=createIntegrationApp({...context,env:{...context.env,invoiceProjects:[pid]}});
   const store=context.repository.buyerBilling.scope(integrationProjectContext());
   await store.setPermission({action:"invoice_history",enabled:true},"publisher",true);
   const saved={object:"invoice",id:"in_payment",status:"open",customer,livemode:true,currency:"usd",collection_method:"send_invoice",status_transitions:{finalized_at:1700000000},amount_due:1900,amount_remaining:1500,amount_paid:400,total:1900,attempt_count:0,lines:{data:[],has_more:false},payments:{data:[],has_more:false}};
   const [record]=await context.sql\x60INSERT INTO billing_invoices(project_id,customer_id,external_invoice_id,status,amount_paid,currency,provider_created_at,raw_payload) SELECT project_id,id,'in_payment','open',400,'usd',now(),\${JSON.stringify(saved)}::text::jsonb FROM customers WHERE billing_account_id=\${name} AND project_id=\${pid} RETURNING id\x60;
   await context.sql\x60INSERT INTO buyer_invoice_payment_signals(project_id,invoice_id,provider_customer_id,sent) SELECT project_id,\${record.id},id,true FROM provider_customers WHERE project_id=\${pid} AND external_customer_id=\${customer}\x60;
   let reads=0;
   const url="https://invoice.stripe.com/i/paid";
   Object.assign(fixture.stripe.client,{async retrieveBuyerInvoice(id){reads++;return {...saved,id,hosted_invoice_url:url};}});
   await expect(history.pay(record.id,"manager")).rejects.toMatchObject({code:"BUYER_BILLING_DISABLED"});
   await store.setPermission({action:"invoice_payments",enabled:true},"publisher",true);
   expect(await history.get(record.id,"manager")).toMatchObject({amountRemainingMinor:1500,canPay:true,canDownloadPdf:false});
   expect(await history.pay(record.id,"manager")).toEqual({url});
   expect(await history.get(record.id,"manager")).toMatchObject({status:"open",canPay:true});
   saved.status="paid";saved.amount_paid=1900;saved.amount_remaining=0;
   await expect(history.pay(record.id,"manager")).rejects.toMatchObject({code:"INVOICE_LINK_UNAVAILABLE"});
   expect(reads).toBe(4);
   await context.sql\x60UPDATE billing_invoices SET status='paid',amount_paid=1900,raw_payload=\${JSON.stringify(saved)}::text::jsonb WHERE id=\${record.id}\x60;
   expect(await history.get(record.id,"manager")).toMatchObject({status:"paid",canPay:false,amountRemainingMinor:0});
  }finally{fixture=previous;}
 });

 it("verifies the customer default and resumes a manager's setup through the packed SDK",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  const name="migration-stripe",customer="cus_"+name;
  await linkStripeCustomer(context.sql,name);
  const methods=quotum.account(name).paymentMethods;
  const previous=fixture;
  try {
   fixture=createIntegrationApp(context);
   await expect(methods.summary("manager")).rejects.toMatchObject({code:"BUYER_BILLING_DISABLED"});
   await context.repository.buyerBilling.scope(integrationProjectContext()).setPermission({action:"payment_methods",enabled:true},"publisher");
   Object.assign(fixture.stripe.client,{
    async retrieveBillingCustomer(id){return {id,livemode:true,invoice_settings:{default_payment_method:null}};},
    async listCustomerSubscriptions(){return [{id:"sub_migrate_stripe",customer,status:"active",default_source:"legacy",livemode:true}];}
   });
   expect(await methods.summary("manager")).toMatchObject({card:null,hasDefault:false,overrideCount:1});
   const {currency,reviewFingerprint}=await methods.preview({currency:"usd"},"manager");
   const body={currency,reviewFingerprint};
   const receipt=await methods.confirm(body,"manager","card-1");
   expect(receipt.status).toBe("awaiting_customer");
   expect(receipt.url.startsWith("https://")).toBe(true);
   expect(await methods.confirm(body,"manager","card-1")).toEqual(receipt);
   expect(await methods.current("other")).toBeNull();
   expect(await methods.current("manager")).toEqual({...receipt,url:null});
   expect(await methods.get(receipt.id,"manager")).toEqual({...receipt,url:null});
   expect((await methods.resume(receipt.id,"manager")).url).toBe(receipt.url);
   expect(fixture.stripe.checkoutSessionParams).toHaveLength(1);
  } finally { fixture=previous; }
 });

 it("pins the buyer, credit pack and paid receipt across retries through the packed SDK",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  await seedSelfServicePurchases(context.sql);
  const name="starter",customer="cus_"+name;
  await linkStripeCustomer(context.sql,name);
  const purchases=quotum.account(name).purchases;
  const previous=fixture;
  try {
    fixture=createIntegrationApp(context);
    const selection={kind:"credit_pack",key:"credits_10",version:1};
    expect(await purchases.list("buyer")).toEqual([]);
    await context.repository.planCheckouts.scope(integrationProjectContext()).setPurchasePermission(
      {...selection,enabled:true},"publisher");
    const [offer]=await purchases.list("buyer");
    expect(offer).toMatchObject({...selection,currency:"USD",unitAmountMinor:499,credits:{quantity:"10",expiresAfterSeconds:86400}});
    const price={id:"price_credits_10",product:"prod_stripe_credits_10",currency:"usd",unit_amount:499,active:true,type:"one_time",billing_scheme:"per_unit"};
    const live={id:"cs_test_integration",customer,client_reference_id:name,mode:"payment",url:"https://checkout.stripe.test/session",status:"open",payment_status:"unpaid"};
    Object.assign(fixture.stripe.client,{
      prices:{retrieve:async()=>price},
      retrieveCheckoutSession:async()=>({...live,metadata:fixture.stripe.checkoutSessionParams[0]?.metadata})
    });
    const q=await purchases.preview(selection,"buyer");
    expect(q.offer).toEqual(offer);
    const purchase=await purchases.confirm(q.quoteId.toUpperCase(),"buyer","pack-once");
    expect(purchase).toMatchObject({id:q.quoteId,status:"open",canResume:true,url:live.url});
    expect(await purchases.current("manager")).toMatchObject({id:q.quoteId,status:"open",canResume:false,url:null});
    await expect(purchases.resume(purchase.id,"manager")).rejects.toMatchObject({code:"CHECKOUT_BUYER_MISMATCH"});
    expect((await purchases.resume(purchase.id,"buyer")).url).toBe(live.url);
    Object.assign(live,{status:"complete",payment_status:"paid",amount_subtotal:499,amount_total:499,currency:"usd",
      payment_intent:{id:"pi_pack",latest_charge:{id:"ch_pack",payment_intent:"pi_pack",customer,paid:true,captured:true,
        status:"succeeded",currency:"usd",amount:499,amount_captured:499,amount_refunded:0,refunded:false,disputed:false},customer,status:"succeeded",created:Math.floor(Date.now()/1000),amount_received:499,currency:"usd"},
      line_items:{has_more:false,data:[{quantity:1,price}]}
    });
    const paid=await purchases.resume(purchase.id,"buyer");
    expect(paid).toMatchObject({status:"activated",canResume:false,url:null});
    expect(await purchases.confirm(q.quoteId,"buyer","pack-once")).toEqual(paid);
    expect(await purchases.get(purchase.id,"buyer")).toEqual(paid);
    expect(await purchases.current("buyer")).toBeNull();
    expect(fixture.stripe.checkoutSessionParams).toHaveLength(1);
    expect(await context.sql\x60SELECT id FROM balance_allocations WHERE source_kind='topup' AND quantity=10\x60).toHaveLength(1);
  } finally {fixture=previous;}
 });

 it("starts and recovers an opted-in purchase through the packed SDK", async () => {
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  await linkStripeCustomer(context.sql, "first");
  const account = quotum.account("first");
  const selection = {planKey:"migration-plan", version:2, quantities:{licensed_seats:8}};
  expect((await account.plans.preview(selection)).checkoutEligible).toBe(false);
  await context.repository.planCheckouts.scope(integrationProjectContext()).permission(
    {planKey:selection.planKey, version:selection.version, enabled:true}, "publisher");
  const previous = fixture;
  try {
    fixture = createIntegrationApp(context);
    let session;
    let calls=0;
    Object.assign(fixture.stripe.client, {
      prices:{retrieve:async id=>({id, product:id.replace("price_","prod_"), active:true, currency:"usd",
        unit_amount:id.endsWith("_seats")?150:1500, recurring:{interval:"month",interval_count:1,usage_type:"licensed"}})},
      createCheckoutSession: async params => {
        calls++;
        session = {...params,id:"cs_sdk",status:"open",payment_status:"unpaid",url:"https://checkout.stripe.test/sdk"};
        return session;
      },
      retrieveCheckoutSession: async () => session,
      expireCheckoutSession: async () => {session.status="expired";},
    });
    const quote=await account.plans.preview(selection);
    expect(quote.checkoutEligible).toBe(true);
    const input={...selection,reviewFingerprint:quote.reviewFingerprint};
    const orders=account.planCheckouts;
    const order=await orders.start(input,"buyer","purchase-1");
    expect(order).toMatchObject({status:"open",url:session.url});
    expect((await orders.start(input,"buyer","purchase-1")).id).toBe(order.id);
    expect(await orders.current("colleague")).toMatchObject({id:order.id,url:null,canResume:false});
    expect((await orders.get(order.id,"buyer")).url).toBeNull();
    expect((await orders.resume(order.id,"buyer")).url).toBe(session.url);
    expect((await orders.expire(order.id,"buyer")).status).toBe("expired");
    expect(await orders.current("buyer")).toBeNull();
    expect(calls).toBe(1);
  } finally { fixture=previous; }
 });
 it("reviews and queues a future ramp, reads it back and retries a failed step as an operator",async()=>{
  await resetAndSeedIntegrationData(context.sql);
  await seedPhase3ControlCatalog(context.sql);
  await seedPhase3CatalogMigration(context.sql);
  await context.sql\x60INSERT INTO provider_plan_bindings(project_id,plan_version_id,store_product_id,provider,channel,status)
    SELECT p.project_id,p.plan_version_id,b.store_product_id,'stripe','web','published'
    FROM price_components p JOIN provider_price_bindings b ON b.project_id=p.project_id AND b.price_component_id=p.id WHERE p.key='base'\x60;
  const payer="sdk-ramp";
  await linkStripeCustomer(context.sql,payer);
  Object.assign(fixture.stripe.client,{
    prices:{retrieve: async id=>({id,active:true,product:id.replace("price_","prod_"),currency:"usd",
      recurring:{interval:"month",interval_count:1,usage_type:"licensed"},
      unit_amount:id.endsWith("seats")?150:1500})},
    schedules:{create:async()=>{throw Error("Must not contact Stripe")}}
  });
  const target=quotum.account(payer);
  const intent={kind:"subscription_schedule",change:{action:"set",phases:[
    {planKey:"migration-plan",startsAt:"2036-01-31T10:00:00Z",quantities:{licensed_seats:7}},
    {planKey:"migration-plan",startsAt:{afterPeriods:1},quantities:{licensed_seats:10}}
  ]}};
  const preview=await target.commercial.preview({intent});
  expect(preview.schedules[0].phases[1].startsAt).toBe("2036-02-29T10:00:00.000Z");
  const queue=()=>target.commercial.execute({previewToken:preview.previewToken},"ramp-once");
  const pending=await queue();
  expect(pending.status).toBe("pending");
  expect(await queue()).toEqual(pending);
  const [id]=pending.scheduleIds;
  const entry=await target.schedules.get(id);
  expect(await target.schedules.list({limit:1})).toEqual({schedules:[entry],nextCursor:null});
  expect((await target.schedules.operation(pending.operationId)).steps).toEqual([entry]);
  await context.sql\x60UPDATE subscription_schedule_steps SET status='failed',issue='Fixture failure' WHERE schedule_id=\${id}\x60;
  const operator=createOperator({baseUrl:server.url.origin,apiKey:credential,operatorKey:context.env.operatorApiKey,actor:"operator@example.org"});
  const retry=await operator.account(payer).schedules.retry(pending.operationId,"retry-ramp");
  expect(retry.steps[0].status).toBe("pending");
  expect(retry.steps[0].scheduleId).toBe(id);
 });
});

lane("packed SDK after the API quickstart", () => {
 let context, server, quotum, credential;
 let usageMutations = 0;
 const stateDirectory = ${JSON.stringify(join(work, "quickstart-jobs"))};
 const fixtureDirectory = ${JSON.stringify(join(api, "examples/quickstart"))};
 const run = (accountId, args, featureId) => runReferenceApp({baseUrl: server.url.origin, apiKey: credential,
  accountId, stateDirectory, featureId}, ...args);
 beforeAll(async () => {
  context = await createLocalPostgresContext();
  await resetAndSeedIntegrationData(context.sql);
  await syncConfiguredCatalog(parseCatalogImports(await readFile(join(fixtureDirectory, "catalog-import.json"), "utf8")),
   context.projectContextResolver, context.db);
  const fixture = createIntegrationApp(context);
  server = Bun.serve({hostname: "127.0.0.1", port: 0, fetch: request => {
   if (request.method === "POST" && new URL(request.url).pathname.includes("/usage/")) usageMutations++;
   return fixture.app.handle(request);
  }});
  const authorization = new Headers(fixture.authHeaders()).get("authorization");
  if (!authorization) throw new Error("Missing disposable test credential");
  credential = authorization.slice(7);
  quotum = createQuotum({baseUrl: server.url.origin, apiKey: credential});
  const headers = {...fixture.authHeaders(), "content-type": "application/json",
   "x-billing-operator-key": context.env.operatorApiKey, "x-billing-actor": "quickstart@example.com"};
  for (const [name, expectedRevision] of [["catalog.json", null], ["catalog-plans.json", 1]]) {
   const catalog = JSON.parse(await readFile(join(fixtureDirectory, name), "utf8"));
   const previewResponse = await fetch(new URL("/v1/admin/catalog/preview", server.url), {
    method: "POST", headers, body: JSON.stringify({expectedRevision, catalog})});
   const preview = await previewResponse.json();
   expect({status: previewResponse.status, error: preview.error}).toEqual({status: 200, error: undefined});
   const published = await fetch(new URL("/v1/admin/catalog/publish", server.url), {
    method: "POST", headers, body: JSON.stringify({expectedRevision, catalog, previewToken: preview.data.previewToken})});
   expect({status: published.status, error: (await published.json()).error}).toEqual({status: 200, error: undefined});
  }
 });
 afterAll(async () => { server?.stop(true); await context?.sql.close(); });
 it("consumes and replays, then runs the unchanged reservation example with the quickstart balance", async () => {
  const account = quotum.account("quickstart-sdk");
  await account.create();
  const input = {featureId: "api_calls", value: "3", operationId: "quickstart-consume"};
  const consumed = await account.consume(input);
  expect(consumed).toMatchObject({allowed: true, balance: {granted: "100", available: "97"}});
  expect(await account.consume(input)).toEqual(consumed);
  const result = await run("quickstart-sdk", ["--job", "quickstart-reservation", "--drop-response", "confirm"]);
  expect({code: result.code, stderr: result.stderr}).toEqual({code: 0, stderr: ""});
  const job = JSON.parse(result.stdout);
  expect(job).toMatchObject({phase: "confirmed", featureId: "api_calls", workRuns: 1, actualValue: "2",
   outcome: {allowed: true, status: "confirmed", balance: {held: "0", available: "95"}}});
  expect(await account.getReservation(job.reservationId)).toMatchObject({status: "confirmed", usage: {value: "3"}, confirmedValue: "2"});
  expect(await account.getReceipt(job.outcome.receiptId)).toMatchObject({operation: "confirm", reservationId: job.reservationId});
  const deductions = await account.listReceiptDeductions({receiptId: job.outcome.receiptId});
  expect(deductions.items).toHaveLength(1);
  expect(deductions.items[0]).toMatchObject({value: "2"});
  const replay = await run("quickstart-sdk", ["--job", "quickstart-reservation"]);
  expect(replay.code).toBe(0);
  expect(JSON.parse(replay.stdout)).toEqual(job);
  expect(await account.check({featureId: "api_calls", value: "1"})).toMatchObject({balance: {held: "0", available: "95"}});
  const [count] = await context.sql\x60SELECT count(*)::int AS events FROM usage_events WHERE project_id = \${integrationProjectContext().projectInstanceId} AND reservation_id = \${job.reservationId}\x60;
  expect(count.events).toBe(1);
 });
 it("never authorizes a changed quantity when the first conflict response is lost", async () => {
  const accountId = "quickstart-conflict";
  const account = quotum.account(accountId);
  await account.create();
  const input = {featureId: "api_calls", value: 1, operationId: "conflicting/job"};
  const original = await account.consume(input);
  expect(original).toMatchObject({allowed: true, usage: {value: "1"}, balance: {available: "99"}});
  for (const maxRetries of [0, 1]) {
   const responses = [];
   const retrying = createQuotum({baseUrl: server.url.origin, apiKey: credential, maxRetries,
    fetch: async (url, init) => {
     const response = await fetch(url, init);
     responses.push([init.method, response.status]);
     if (responses.length === 1) {
      await response.text();
      throw new Error("Lost conflict response");
     }
     return response;
    }
   }).account(accountId);
   await expect(retrying.consume({...input, value: 10})).rejects.toMatchObject(
    maxRetries === 0 ? {code: "AMBIGUOUS_OPERATION", operationId: input.operationId}
     : {code: "IDEMPOTENCY_CONFLICT", status: 409, retryable: false});
   expect(responses).toEqual([["POST", 409], maxRetries === 0 ? ["GET", 200] : ["POST", 409]]);
  }
  expect(await account.consume(input)).toEqual(original);
  expect(await account.check({featureId: input.featureId, value: 1})).toMatchObject({balance: {available: "99"}});
 });
 it("preserves measured jobs and refuses changed features and legacy identities before usage mutations", async () => {
  const accountId = "quickstart-identity";
  const args = ["--job", "guarded-job"];
  const stopped = await run(accountId, [...args, "--crash-after-work"]);
  expect(stopped.code).not.toBe(0);
  const file = join(stateDirectory, createHash("sha256").update("guarded-job").digest("hex") + ".json");
  const saved = await readFile(file, "utf8");
  expect(JSON.parse(saved)).toMatchObject({phase: "measured", featureId: "api_calls", actualValue: "2", workRuns: 1});
  const before = usageMutations;
  const changed = await run(accountId, args, "model_tokens");
  expect(changed.code).not.toBe(0);
  expect(changed.stderr).toContain("Job identity is already bound to other inputs");
  expect(await readFile(file, "utf8")).toBe(saved);
  expect(usageMutations).toBe(before);
  const legacy = JSON.parse(saved);
  delete legacy.featureId;
  const oldState = JSON.stringify(legacy);
  await writeFile(file, oldState);
  const refused = await run(accountId, args);
  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain("Saved job has no feature identity");
  expect(await readFile(file, "utf8")).toBe(oldState);
  expect(usageMutations).toBe(before);
  await writeFile(file, saved);
  const resumed = await run(accountId, args);
  expect(resumed.code).toBe(0);
  expect(JSON.parse(resumed.stdout)).toMatchObject({phase: "confirmed", workRuns: 1});
 });
});
`;
	const test = join(work, "packed-sdk.test.ts");
	await writeFile(test, harness);
	execFileSync("bun", ["run", "test:integration", test], {
		cwd: api,
		stdio: "inherit",
		timeout: 180_000,
	});
	await mkdir(new URL("../artifacts/", import.meta.url), { recursive: true });
	await writeFile(
		new URL("../artifacts/http-report.json", import.meta.url),
		`${JSON.stringify(
			{
				apiRevision: contract.revision,
				apiSha256: contract.sha256,
				workingTree: contract.workingTree === true,
				tarballSha256: createHash("sha256")
					.update(await readFile(resolve(packagePath)))
					.digest("hex"),
				scenarios: [
					"consume recovery",
					"customer reads, rotation and revocation",
					"plan eligibility and seat estimates",
					"track recovery, receipts and filtered usage",
					"weekly usage and entity drill-down",
					"lost idempotency conflict with and without a retry",
					"reservation recovery",
					"confirmation recovery",
					"release recovery",
					"entity isolation",
					"reference application restart",
					"zero usage",
					"denial",
					"logical expiry",
					"quickstart catalog onboarding",
					"quickstart consumption and reservation replay",
					"saved feature identity and legacy state guards",
					"price book activation and dimensional simulation",
					"customer and entity lifecycle",
					"schedule review, idempotent queue, paged reads and operator recovery",
				],
			},
			null,
			2,
		)}\n`,
	);
} finally {
	await rm(work, { recursive: true, force: true });
}
