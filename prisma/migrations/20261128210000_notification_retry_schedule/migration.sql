ALTER TABLE "Notification" ADD COLUMN "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "Notification_organisationId_status_nextAttemptAt_idx" ON "Notification"("organisationId", "status", "nextAttemptAt");
