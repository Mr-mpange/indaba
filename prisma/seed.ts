import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const platformAdminEmails = (process.env.PLATFORM_ADMIN_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
  if (platformAdminEmails.length) await prisma.user.updateMany({ where: { email: { in: platformAdminEmails } }, data: { platformAdmin: true } });
  // Development-only seed intentionally creates no payment, supplier, or transaction records.
  const existing = await prisma.role.findFirst({ where: { organisationId: null, name: 'Platform Super Administrator' } });
  if (!existing) await prisma.role.create({ data: { name: 'Platform Super Administrator', permissions: ['*'] } });
  await prisma.subscriptionPlan.upsert({ where: { code: 'TRIAL' }, update: { features: { copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true } }, create: { code: 'TRIAL', name: 'Trial', currency: 'TZS', monthlyPriceMinor: 0n, features: { copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true }, quotas: { ai_requests: 100 } } });
  await prisma.subscriptionPlan.upsert({ where: { code: 'PROFESSIONAL' }, update: { features: { copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true } }, create: { code: 'PROFESSIONAL', name: 'Professional', currency: 'TZS', monthlyPriceMinor: 1500000n, features: { copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true }, quotas: { ai_requests: 1000 } } });
  const organisations = await prisma.organisation.findMany({ select: { id: true } });
  for (const organisation of organisations) {
    await prisma.account.createMany({ data: ['TZS', 'CNY', 'USD'].flatMap(currency => [
      { organisationId: organisation.id, code: currency === 'TZS' ? '1000' : `1000-${currency}`, name: `Cash and Bank (${currency})`, type: 'ASSET', currency },
      { organisationId: organisation.id, code: currency === 'TZS' ? '1100' : `1100-${currency}`, name: `Accounts Receivable (${currency})`, type: 'ASSET', currency },
      { organisationId: organisation.id, code: currency === 'TZS' ? '2000' : `2000-${currency}`, name: `Accounts Payable (${currency})`, type: 'LIABILITY', currency },
      { organisationId: organisation.id, code: currency === 'TZS' ? '4000' : `4000-${currency}`, name: `Revenue (${currency})`, type: 'REVENUE', currency },
      { organisationId: organisation.id, code: currency === 'TZS' ? '5000' : `5000-${currency}`, name: `Operating Expenses (${currency})`, type: 'EXPENSE', currency },
    ]), skipDuplicates: true });
  }
}
main().finally(() => prisma.$disconnect());
