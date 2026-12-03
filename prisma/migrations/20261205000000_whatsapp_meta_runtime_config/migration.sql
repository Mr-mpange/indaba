ALTER TABLE "WhatsAppConfig" ADD COLUMN "metaAppId" TEXT;
ALTER TABLE "WhatsAppConfig" ADD COLUMN "metaBusinessId" TEXT;
ALTER TABLE "WhatsAppConfig" ADD COLUMN "graphApiUrl" TEXT NOT NULL DEFAULT 'https://graph.facebook.com';
ALTER TABLE "WhatsAppConfig" ALTER COLUMN "apiVersion" SET DEFAULT 'v25.0';
UPDATE "WhatsAppConfig" SET "apiVersion" = 'v25.0' WHERE "apiVersion" = 'v21.0';
