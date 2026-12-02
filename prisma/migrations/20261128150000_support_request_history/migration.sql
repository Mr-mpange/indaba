CREATE TABLE "SupportRequestHistory" (
    "id" UUID NOT NULL,
    "supportRequestId" UUID NOT NULL,
    "actorId" UUID,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportRequestHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SupportRequestHistory_supportRequestId_createdAt_idx" ON "SupportRequestHistory"("supportRequestId", "createdAt");

ALTER TABLE "SupportRequestHistory" ADD CONSTRAINT "SupportRequestHistory_supportRequestId_fkey" FOREIGN KEY ("supportRequestId") REFERENCES "SupportRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupportRequestHistory" ADD CONSTRAINT "SupportRequestHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
