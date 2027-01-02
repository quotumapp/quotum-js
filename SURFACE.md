# SDK operation surface

Generated from the pinned HTTP contract and the authored method inventory. Only rows marked
`preview` have runtime methods. `account` means `quotum.account(id)`; `account.entity` means
`account.entity(id)`; `operator.account` is a future operator-scoped handle. All other rows
are reviewed targets, not stubs or promises that their current wire is already final.

Generated `HttpOperations[operationId]` defines each operation's HTTP inputs/responses; see
[the machine-readable coverage](contracts/v1/coverage.json) for its exact operation ID. Public
methods bind path scope, take an input object for the remaining domain fields and final request
options, and return a promise of the unwrapped data. Reads with no remaining inputs omit that
object. Existing preview signatures are authoritative in [src/types.ts](src/types.ts).

| Public method | Client | Delivery | HTTP operation |
| --- | --- | --- | --- |
| operator.account.debits.list | operator | planned | `GET /v1/admin/administrative-debits/{billingAccountId}` |
| operator.account.debits.create | operator | planned | `POST /v1/admin/administrative-debits/{billingAccountId}` |
| operator.account.autoTopup.reset | operator | planned | `POST /v1/admin/auto-topups/{billingAccountId}/{policyId}/reset` |
| operator.account.invoices.execute | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/invoice-actions` |
| operator.account.invoices.preview | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/invoice-actions/preview` |
| operator.account.invoices.getBillingDetails | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/invoice-preferences` |
| operator.account.invoices.setPreferences | operator | planned | `PUT /v1/admin/billing-accounts/{billingAccountId}/invoice-preferences` |
| operator.account.planChanges.inspect | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/plan-changes/{changeId}` |
| operator.account.planChanges.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/plan-changes/{changeId}/reconcile` |
| operator.account.planCheckouts.inspect | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/plan-checkouts/{checkoutId}` |
| operator.account.planCheckouts.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/plan-checkouts/{checkoutId}/reconcile` |
| operator.account.providerOperations.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/provider-operations/{operationId}/reconcile` |
| operator.account.purchases.inspect | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/purchases/{purchaseId}` |
| operator.account.purchases.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/purchases/{purchaseId}/reconcile` |
| operator.account.renewalChanges.inspect | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/renewal-changes/{changeId}` |
| operator.account.renewalChanges.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/renewal-changes/{changeId}/reconcile` |
| operator.account.schedules.retry | operator | preview | `POST /v1/admin/billing-accounts/{billingAccountId}/schedule-operations/{operationId}/retry` |
| operator.account.seatChanges.inspect | operator | planned | `GET /v1/admin/billing-accounts/{billingAccountId}/seat-changes/{changeId}` |
| operator.account.seatChanges.reconcile | operator | planned | `POST /v1/admin/billing-accounts/{billingAccountId}/seat-changes/{changeId}/reconcile` |
| quotum.catalog.getPublished | application | planned | `GET /v1/admin/catalog` |
| operator.catalogMigrations.preview | operator | planned | `POST /v1/admin/catalog-migrations/preview` |
| operator.catalogMigrations.publish | operator | planned | `POST /v1/admin/catalog-migrations/publish` |
| operator.catalog.listBindings | operator | planned | `GET /v1/admin/catalog/bindings` |
| operator.catalog.adoptBindings | operator | planned | `POST /v1/admin/catalog/bindings/adopt` |
| operator.catalog.listBuyerBillingPermissions | operator | planned | `GET /v1/admin/catalog/customer-billing` |
| operator.catalog.setBuyerBillingPermission | operator | planned | `POST /v1/admin/catalog/customer-billing` |
| operator.catalog.listChangePermissions | operator | planned | `GET /v1/admin/catalog/plan-changes` |
| operator.catalog.setChangePermission | operator | planned | `POST /v1/admin/catalog/plan-changes` |
| operator.catalog.preview | operator | planned | `POST /v1/admin/catalog/preview` |
| operator.pricing.execute | operator | preview | `POST /v1/admin/catalog/pricing/execute` |
| operator.pricing.preview | operator | preview | `POST /v1/admin/catalog/pricing/preview` |
| operator.catalog.listProducts | operator | planned | `GET /v1/admin/catalog/products` |
| operator.catalog.publish | operator | planned | `POST /v1/admin/catalog/publish` |
| operator.catalog.listPurchasePermissions | operator | planned | `GET /v1/admin/catalog/purchases` |
| operator.catalog.setPurchasePermission | operator | planned | `POST /v1/admin/catalog/purchases` |
| operator.catalog.listRenewalChangePermissions | operator | planned | `GET /v1/admin/catalog/renewal-changes` |
| operator.catalog.setRenewalChangePermission | operator | planned | `POST /v1/admin/catalog/renewal-changes` |
| operator.catalog.listSeatChangePermissions | operator | planned | `GET /v1/admin/catalog/seat-changes` |
| operator.catalog.setSeatChangePermission | operator | planned | `POST /v1/admin/catalog/seat-changes` |
| operator.catalog.listCheckoutPermissions | operator | planned | `GET /v1/admin/catalog/self-service` |
| operator.catalog.setCheckoutPermission | operator | planned | `POST /v1/admin/catalog/self-service` |
| operator.catalog.listStoreProducts | operator | planned | `GET /v1/admin/catalog/store-products` |
| operator.account.contracts.list | operator | planned | `GET /v1/admin/contracts/{billingAccountId}` |
| operator.account.contracts.remove | operator | planned | `DELETE /v1/admin/contracts/{billingAccountId}/{contractId}` |
| operator.contracts.preview | operator | planned | `POST /v1/admin/contracts/preview` |
| operator.contracts.publish | operator | planned | `POST /v1/admin/contracts/publish` |
| operator.customerErasures.create | operator | planned | `POST /v1/admin/customer-erasures` |
| operator.customerErasures.get | operator | planned | `GET /v1/admin/customer-erasures/{erasureId}` |
| operator.customerErasures.preview | operator | planned | `POST /v1/admin/customer-erasures/preview` |
| quotum.support.customers.list | application | preview | `GET /v1/admin/customers` |
| quotum.support.customers.get | application | planned | `GET /v1/admin/customers/{customerId}` |
| quotum.support.customers.listProjectionJobs | application | planned | `GET /v1/admin/customers/{customerId}/projection-jobs` |
| quotum.support.customers.listPurchases | application | planned | `GET /v1/admin/customers/{customerId}/purchases` |
| quotum.support.customers.listStoreEvents | application | planned | `GET /v1/admin/customers/{customerId}/store-events` |
| quotum.support.customers.listSubscriptions | application | planned | `GET /v1/admin/customers/{customerId}/subscriptions` |
| account.support.getCustomer | application | planned | `GET /v1/admin/customers/by-billing-account/{billingAccountId}` |
| quotum.support.customers.search | application | planned | `GET /v1/admin/customers/search` |
| operator.invoices.templates | operator | planned | `GET /v1/admin/invoice-templates` |
| operator.invoices.list | operator | planned | `GET /v1/admin/invoices` |
| operator.metrics | operator | planned | `GET /v1/admin/metrics` |
| operator.account.grants.list | operator | planned | `GET /v1/admin/operator-grants/{billingAccountId}` |
| operator.account.grants.create | operator | planned | `POST /v1/admin/operator-grants/{billingAccountId}` |
| operator.account.grants.get | operator | planned | `GET /v1/admin/operator-grants/{billingAccountId}/{grantId}` |
| operator.account.grants.revoke | operator | planned | `POST /v1/admin/operator-grants/{billingAccountId}/{grantId}/revoke` |
| quotum.support.projectionJobs.list | application | planned | `GET /v1/admin/projection-jobs` |
| operator.projectionJobs.retry | operator | planned | `POST /v1/admin/projection-jobs/{jobId}/retry` |
| operator.promotions.revokeRedemption | operator | planned | `POST /v1/admin/promotion-redemptions/{redemptionId}/revoke` |
| operator.promotions.list | operator | planned | `GET /v1/admin/promotions` |
| operator.promotions.create | operator | planned | `POST /v1/admin/promotions` |
| operator.promotions.get | operator | planned | `GET /v1/admin/promotions/{promotionKey}` |
| operator.promotions.linkAppleOffer | operator | planned | `POST /v1/admin/promotions/{promotionKey}/apple-offers` |
| operator.promotions.retireAppleOffer | operator | planned | `POST /v1/admin/promotions/{promotionKey}/apple-offers/{offerId}/retire` |
| operator.promotions.archive | operator | planned | `POST /v1/admin/promotions/{promotionKey}/archive` |
| operator.promotions.listCodeBatches | operator | planned | `GET /v1/admin/promotions/{promotionKey}/code-batches` |
| operator.promotions.listCodes | operator | planned | `GET /v1/admin/promotions/{promotionKey}/codes` |
| operator.promotions.createCodes | operator | planned | `POST /v1/admin/promotions/{promotionKey}/codes` |
| operator.promotions.deactivateCode | operator | planned | `POST /v1/admin/promotions/{promotionKey}/codes/{codeId}/deactivate` |
| operator.promotions.generateCodes | operator | planned | `POST /v1/admin/promotions/{promotionKey}/codes/generate` |
| operator.promotions.syncProvider | operator | planned | `POST /v1/admin/promotions/{promotionKey}/provider-sync` |
| operator.promotions.listRedemptions | operator | planned | `GET /v1/admin/promotions/{promotionKey}/redemptions` |
| operator.promotions.updateTerms | operator | planned | `POST /v1/admin/promotions/{promotionKey}/terms` |
| operator.account.providerCustomerUnlinks.list | operator | planned | `GET /v1/admin/provider-customer-unlinks/{billingAccountId}` |
| operator.account.providerCustomerUnlinks.create | operator | planned | `POST /v1/admin/provider-customer-unlinks/{billingAccountId}` |
| quotum.providers.capabilities | application | planned | `GET /v1/admin/providers/capabilities` |
| quotum.support.purchases.list | application | planned | `GET /v1/admin/purchases` |
| operator.reconciliation.runSubscriptions | operator | planned | `POST /v1/admin/reconciliation/subscriptions/run` |
| operator.referralPrograms.list | operator | planned | `GET /v1/admin/referral-programs` |
| operator.referralPrograms.create | operator | planned | `POST /v1/admin/referral-programs` |
| operator.referralPrograms.get | operator | planned | `GET /v1/admin/referral-programs/{programKey}` |
| operator.referralPrograms.archive | operator | planned | `POST /v1/admin/referral-programs/{programKey}/archive` |
| operator.referralPrograms.listReferrals | operator | planned | `GET /v1/admin/referral-programs/{programKey}/referrals` |
| quotum.support.stats | application | planned | `GET /v1/admin/stats/summary` |
| quotum.support.storeEvents.list | application | planned | `GET /v1/admin/store-events` |
| quotum.support.storeEvents.get | application | planned | `GET /v1/admin/store-events/{eventId}` |
| operator.storeEvents.replay | operator | planned | `POST /v1/admin/store-events/{eventId}/replay` |
| operator.subscriptionChanges.retry | operator | planned | `POST /v1/admin/subscription-changes/{changeId}/retry` |
| quotum.support.subscriptions.list | application | planned | `GET /v1/admin/subscriptions` |
| quotum.support.usageEvents.list | application | planned | `GET /v1/admin/usage-events` |
| operator.usageInvoiceAdjustments.retry | operator | planned | `POST /v1/admin/usage-invoice-adjustments/{adjustmentId}/retry` |
| operator.usageInvoicePeriods.retry | operator | planned | `POST /v1/admin/usage-invoice-periods/{periodId}/retry` |
| operator.webhookDeliveries.list | operator | planned | `GET /v1/admin/webhook-deliveries` |
| operator.webhookDeliveries.retry | operator | planned | `POST /v1/admin/webhook-deliveries/{deliveryId}/retry` |
| operator.webhookEndpoints.list | operator | planned | `GET /v1/admin/webhook-endpoints` |
| operator.webhookEndpoints.create | operator | planned | `POST /v1/admin/webhook-endpoints` |
| operator.webhookEndpoints.remove | operator | planned | `DELETE /v1/admin/webhook-endpoints/{endpointId}` |
| operator.webhookEndpoints.get | operator | planned | `GET /v1/admin/webhook-endpoints/{endpointId}` |
| operator.webhookEndpoints.update | operator | planned | `PATCH /v1/admin/webhook-endpoints/{endpointId}` |
| operator.webhookEndpoints.replay | operator | planned | `POST /v1/admin/webhook-endpoints/{endpointId}/replay` |
| operator.webhookEndpoints.rotateSecret | operator | planned | `POST /v1/admin/webhook-endpoints/{endpointId}/rotate-secret` |
| operator.webhookEndpoints.test | operator | planned | `POST /v1/admin/webhook-endpoints/{endpointId}/test` |
| operator.webhookEndpoints.eventTypes | operator | planned | `GET /v1/admin/webhook-event-types` |
| quotum.affiliates.customers | application | planned | `GET /v1/affiliates/{affiliateKey}/customers` |
| quotum.affiliates.summary | application | planned | `GET /v1/affiliates/{affiliateKey}/summary` |
| account.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}` |
| account.update | application | preview | `PATCH /v1/billing-accounts/{billingAccountId}` |
| account.create / account.createWithProfile | application | preview | `PUT /v1/billing-accounts/{billingAccountId}` |
| account.autoTopup.get | application | planned | `GET /v1/billing-accounts/{billingAccountId}/auto-topup` |
| account.autoTopup.set | application | planned | `PUT /v1/billing-accounts/{billingAccountId}/auto-topup` |
| account.availableActions | application | planned | `GET /v1/billing-accounts/{billingAccountId}/available-actions` |
| account.balances.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/balances/{featureKey}` |
| account.stripe.getBillingAccount | application | planned | `GET /v1/billing-accounts/{billingAccountId}/billing-account` |
| account.billingSummary | application | preview | `GET /v1/billing-accounts/{billingAccountId}/billing-summary` |
| account.commercial.execute | application | preview | `POST /v1/billing-accounts/{billingAccountId}/commercial-actions` |
| account.commercial.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/commercial-actions/preview` |
| account.controls.get | application | planned | `GET /v1/billing-accounts/{billingAccountId}/controls` |
| account.controls.set | application | planned | `PUT /v1/billing-accounts/{billingAccountId}/controls` |
| account.sessions.create | application | preview | `POST /v1/billing-accounts/{billingAccountId}/customer-sessions` |
| account.sessions.revoke | application | preview | `DELETE /v1/billing-accounts/{billingAccountId}/customer-sessions/{sessionId}` |
| account.sessions.refresh | application | preview | `POST /v1/billing-accounts/{billingAccountId}/customer-sessions/{sessionId}/refresh` |
| account.listEntities | application | preview | `GET /v1/billing-accounts/{billingAccountId}/entities` |
| account.entity.create | application | preview | `POST /v1/billing-accounts/{billingAccountId}/entities` |
| account.entity.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/entities/{entityId}` |
| account.entity.update / account.entity.archive / account.entity.restore | application | preview | `PATCH /v1/billing-accounts/{billingAccountId}/entities/{entityId}` |
| account.entity.licenses.check | application | planned | `GET /v1/billing-accounts/{billingAccountId}/entities/{entityId}/licenses/{featureKey}` |
| account.entitlements | application | preview | `GET /v1/billing-accounts/{billingAccountId}/entitlements` |
| account.promotions.gifts | application | planned | `GET /v1/billing-accounts/{billingAccountId}/gifts` |
| account.invoices.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/invoices` |
| account.invoices.get | application | planned | `GET /v1/billing-accounts/{billingAccountId}/invoices/{invoiceId}` |
| account.licenses.assign | application | planned | `POST /v1/billing-accounts/{billingAccountId}/license-assignments` |
| account.licenses.revoke | application | planned | `DELETE /v1/billing-accounts/{billingAccountId}/license-assignments/{assignmentId}` |
| account.licenses.listPools | application | planned | `GET /v1/billing-accounts/{billingAccountId}/license-pools` |
| account.paymentMethods.summary | application | preview | `GET /v1/billing-accounts/{billingAccountId}/payment-methods` |
| account.paymentMethods.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/payment-methods` |
| account.paymentMethods.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/payment-methods/{setupId}` |
| account.paymentMethods.resume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/payment-methods/{setupId}/resume` |
| account.paymentMethods.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/payment-methods/current` |
| account.paymentMethods.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/payment-methods/preview` |
| account.paymentSetup.getSession | application | planned | `GET /v1/billing-accounts/{billingAccountId}/payment-setup-sessions/{sessionId}` |
| account.planChanges.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-changes` |
| account.planChanges.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/plan-changes/{changeId}` |
| account.planChanges.resume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-changes/{changeId}/resume` |
| account.planChanges.undo | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-changes/{changeId}/undo` |
| account.planChanges.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/plan-changes/current` |
| account.planChanges.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-changes/preview` |
| account.planCheckouts.start | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-checkouts` |
| account.planCheckouts.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/plan-checkouts/{checkoutId}` |
| account.planCheckouts.expire | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-checkouts/{checkoutId}/expire` |
| account.planCheckouts.resume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plan-checkouts/{checkoutId}/resume` |
| account.planCheckouts.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/plan-checkouts/current` |
| account.plans.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/plans` |
| account.plans.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/plans/preview` |
| account.getProfile | application | preview | `GET /v1/billing-accounts/{billingAccountId}/profile` |
| account.promotions.validate | application | planned | `POST /v1/billing-accounts/{billingAccountId}/promotion-codes/validate` |
| account.promotions.listRedemptions | application | planned | `GET /v1/billing-accounts/{billingAccountId}/promotion-redemptions` |
| account.promotions.redeem | application | planned | `POST /v1/billing-accounts/{billingAccountId}/promotion-redemptions` |
| account.promotions.getRedemption | application | planned | `GET /v1/billing-accounts/{billingAccountId}/promotion-redemptions/{redemptionId}` |
| account.promotions.appleSignatures | application | planned | `POST /v1/billing-accounts/{billingAccountId}/promotion-redemptions/{redemptionId}/apple-signatures` |
| account.providerOperations.get | application | planned | `GET /v1/billing-accounts/{billingAccountId}/provider-operations/{operationId}` |
| account.apple.getAccountToken | application | planned | `GET /v1/billing-accounts/{billingAccountId}/providers/apple/account-token` |
| account.google.getAccountLink | application | planned | `GET /v1/billing-accounts/{billingAccountId}/providers/google/account-link` |
| account.paddle.createCheckout | application | planned | `POST /v1/billing-accounts/{billingAccountId}/providers/paddle/checkout-sessions` |
| account.stripe.createCheckout | application | planned | `POST /v1/billing-accounts/{billingAccountId}/providers/stripe/checkout-sessions` |
| account.stripe.getCheckout | application | planned | `GET /v1/billing-accounts/{billingAccountId}/providers/stripe/checkout-sessions/{sessionId}` |
| account.stripe.expireCheckout | application | planned | `POST /v1/billing-accounts/{billingAccountId}/providers/stripe/checkout-sessions/{sessionId}/expire` |
| account.stripe.createPortal | application | planned | `POST /v1/billing-accounts/{billingAccountId}/providers/stripe/portal-sessions` |
| account.purchases.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/purchases` |
| account.purchases.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/purchases` |
| account.purchases.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/purchases/{purchaseId}` |
| account.purchases.expire | application | preview | `POST /v1/billing-accounts/{billingAccountId}/purchases/{purchaseId}/expire` |
| account.purchases.resume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/purchases/{purchaseId}/resume` |
| account.purchases.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/purchases/current` |
| account.purchases.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/purchases/preview` |
| account.referrals.code | application | planned | `PUT /v1/billing-accounts/{billingAccountId}/referral-codes/{programKey}` |
| account.referrals.redeem | application | planned | `POST /v1/billing-accounts/{billingAccountId}/referral-redemptions` |
| account.referrals.list | application | planned | `GET /v1/billing-accounts/{billingAccountId}/referrals` |
| account.refunds.list | application | planned | `GET /v1/billing-accounts/{billingAccountId}/refunds` |
| account.renewalChanges.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/renewal-changes` |
| account.renewalChanges.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/renewal-changes` |
| account.renewalChanges.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/renewal-changes/{changeId}` |
| account.renewalChanges.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/renewal-changes/current` |
| account.renewalChanges.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/renewal-changes/preview` |
| account.schedules.operation | application | preview | `GET /v1/billing-accounts/{billingAccountId}/schedule-operations/{operationId}` |
| account.seatChanges.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/seat-changes` |
| account.seatChanges.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/seat-changes` |
| account.seatChanges.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/seat-changes/{changeId}` |
| account.seatChanges.resume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/seat-changes/{changeId}/resume` |
| account.seatChanges.undo | application | preview | `POST /v1/billing-accounts/{billingAccountId}/seat-changes/{changeId}/undo` |
| account.seatChanges.current | application | preview | `GET /v1/billing-accounts/{billingAccountId}/seat-changes/current` |
| account.seatChanges.preview | application | preview | `POST /v1/billing-accounts/{billingAccountId}/seat-changes/preview` |
| account.invoices.selfService.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/self-service/invoices` |
| account.invoices.selfService.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/self-service/invoices/{invoiceId}` |
| account.invoices.selfService.pay | application | preview | `POST /v1/billing-accounts/{billingAccountId}/self-service/invoices/{invoiceId}/payment-link` |
| account.invoices.selfService.pdf | application | preview | `POST /v1/billing-accounts/{billingAccountId}/self-service/invoices/{invoiceId}/pdf` |
| account.schedules.list | application | preview | `GET /v1/billing-accounts/{billingAccountId}/subscription-schedules` |
| account.schedules.get | application | preview | `GET /v1/billing-accounts/{billingAccountId}/subscription-schedules/{scheduleId}` |
| account.subscriptions.change | application | planned | `POST /v1/billing-accounts/{billingAccountId}/subscriptions/{subscriptionId}/changes` |
| account.trials.eligibility | application | planned | `GET /v1/billing-accounts/{billingAccountId}/trial-eligibility` |
| account.trials.list | application | planned | `GET /v1/billing-accounts/{billingAccountId}/trials` |
| account.trials.start | application | planned | `POST /v1/billing-accounts/{billingAccountId}/trials` |
| account.trials.get | application | planned | `GET /v1/billing-accounts/{billingAccountId}/trials/{trialId}` |
| account.trials.end | application | planned | `POST /v1/billing-accounts/{billingAccountId}/trials/{trialId}/end` |
| account.alerts.listEvents | application | planned | `GET /v1/billing-accounts/{billingAccountId}/usage-alert-events` |
| account.alerts.list | application | planned | `GET /v1/billing-accounts/{billingAccountId}/usage-alerts` |
| account.alerts.create | application | planned | `POST /v1/billing-accounts/{billingAccountId}/usage-alerts` |
| account.check / entity.check | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/check` |
| account.consume / entity.consume | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/consume` |
| account.usage.listEvents | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/events` |
| account.usage.correct | application | planned | `POST /v1/billing-accounts/{billingAccountId}/usage/events/{usageEventId}/corrections` |
| account.getOperation / entity.getOperation | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/operations/{operation}/{operationId}` |
| account.getReceipt / entity.getReceipt | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/receipts/{receiptId}` |
| account.listReceiptDeductions / entity.listReceiptDeductions | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/receipts/{receiptId}/deductions` |
| account.reserve / entity.reserve | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/reservations` |
| account.getReservation / entity.getReservation | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/reservations/{reservationId}` |
| account.confirm / entity.confirm | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/reservations/{reservationId}/confirm` |
| account.release / entity.release | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/reservations/{reservationId}/release` |
| account.usage.series | application | preview | `GET /v1/billing-accounts/{billingAccountId}/usage/series` |
| account.track / entity.track | application | preview | `POST /v1/billing-accounts/{billingAccountId}/usage/track` |
| quotum.catalog.list | application | preview | `GET /v1/catalog` |
| Browser access token | customer_session | excluded | `GET /v1/customer-sessions/{sessionId}/invoices` |
| Browser access token | customer_session | excluded | `GET /v1/customer-sessions/{sessionId}/plans` |
| Browser access token | customer_session | excluded | `POST /v1/customer-sessions/{sessionId}/plans/preview` |
| Browser access token | customer_session | excluded | `GET /v1/customer-sessions/{sessionId}/summary` |
| Browser access token | customer_session | excluded | `POST /v1/customer-sessions/{sessionId}/usage/check` |
| Browser access token | customer_session | excluded | `GET /v1/customer-sessions/{sessionId}/usage/events` |
| Browser access token | customer_session | excluded | `GET /v1/customer-sessions/{sessionId}/usage/series` |
| quotum.pricing.get | application | preview | `GET /v1/pricing` |
| quotum.pricing.simulate | application | preview | `POST /v1/pricing/simulate` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/projects/{projectKey}/connections/{versionId}/webhooks/{provider}` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/projects/{projectKey}/webhooks/apple` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/projects/{projectKey}/webhooks/google` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/projects/{projectKey}/webhooks/paddle` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/projects/{projectKey}/webhooks/stripe` |
| account.purchases.verify | application | planned | `POST /v1/purchases/verify` |
| Webhook ingress | excluded_ingress | excluded | `POST /v1/stripe-app/webhooks/{mode}` |
