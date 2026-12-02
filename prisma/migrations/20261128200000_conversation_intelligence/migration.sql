ALTER TABLE "Conversation" ADD COLUMN "intelligenceStatus" TEXT NOT NULL DEFAULT 'PENDING';
ALTER TABLE "Conversation" ADD COLUMN "intelligence" JSONB;
ALTER TABLE "Conversation" ADD COLUMN "intelligenceUpdatedAt" TIMESTAMP(3);
