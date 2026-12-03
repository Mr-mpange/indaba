import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from './common/prisma/prisma.service';
import { AuditService } from './common/audit/audit.service';
import { OutboxService } from './common/outbox/outbox.service';
import { AiClientService } from './common/ai/ai-client.service';
import { PrivateStorageService } from './common/storage/private-storage.service';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { OrganisationModule } from './modules/organisations/organisation.module';
import { SourcingModule } from './modules/sourcing/sourcing.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { AiAdminModule } from './modules/ai-admin/ai-admin.module';
import { OperationsModule } from './modules/operations/operations.module';
import { SecretBoxService } from './common/security/secret-box.service';
import { AccountingModule } from './modules/accounting/accounting.module';
import { SourcingIntelligenceModule } from './modules/sourcing-intelligence/sourcing-intelligence.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { WorkersModule } from './modules/workers/workers.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { CopilotModule } from './modules/copilot/copilot.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { ReportsModule } from './modules/reports/reports.module';
import { AdministrationModule } from './modules/administration/administration.module';
import { FinanceModule } from './modules/finance/finance.module';
import { AiUsageService } from './common/ai/ai-usage.service';
import { EntitlementService } from './common/subscriptions/entitlement.service';
import { BackgroundQueueService } from './common/queue/background-queue.service';
import { PlatformModule } from './modules/platform/platform.module';
import { WhatsAppAutomationModule } from './modules/whatsapp-automation/whatsapp-automation.module';
import { SnippePaymentsModule } from './modules/snippe/snippe-payments.module';

@Global() @Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), JwtModule.register({}), HealthModule, AuthModule, OrganisationModule, PlatformModule, SourcingModule, PaymentsModule, ReconciliationModule, DocumentsModule, AiAdminModule, OperationsModule, AccountingModule, SourcingIntelligenceModule, WarehousesModule, WorkersModule, SubscriptionsModule, IntegrationsModule, CopilotModule, ProcurementModule, ReportsModule, AdministrationModule, FinanceModule, SnippePaymentsModule, WhatsAppAutomationModule],
  providers: [PrismaService, AuditService, OutboxService, AiClientService, PrivateStorageService, SecretBoxService, AiUsageService, EntitlementService, BackgroundQueueService],
  exports: [PrismaService, AuditService, OutboxService, AiClientService, PrivateStorageService, SecretBoxService, AiUsageService, EntitlementService, BackgroundQueueService],
})
export class AppModule {}
