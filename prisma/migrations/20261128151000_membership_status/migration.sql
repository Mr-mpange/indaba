ALTER TABLE "Membership" ADD COLUMN "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE';

CREATE INDEX "Membership_organisationId_status_idx" ON "Membership"("organisationId", "status");
