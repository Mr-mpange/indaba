CREATE TABLE "SubscriptionHistory" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "actorId" UUID,
    "fromPlanId" UUID,
    "toPlanId" UUID NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubscriptionHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SubscriptionHistory_subscriptionId_createdAt_idx" ON "SubscriptionHistory"("subscriptionId", "createdAt");

ALTER TABLE "SubscriptionHistory" ADD CONSTRAINT "SubscriptionHistory_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "OrganisationSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
