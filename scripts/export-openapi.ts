import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { writeFile } from 'node:fs/promises';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { SecretBoxService } from '../src/common/security/secret-box.service';
import { WsAdapter } from '@nestjs/platform-ws';

async function main() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(PrismaService).useValue({}).overrideProvider(SecretBoxService).useValue({}).compile();
  const app = moduleRef.createNestApplication();
  app.useWebSocketAdapter(new WsAdapter(app));
  await app.init();
  app.setGlobalPrefix('api/v1');
  const config = new DocumentBuilder().setTitle('MTC Global API').setDescription('Tenant-aware trade management API').setVersion('1.0').addBearerAuth().build();
  const document = SwaggerModule.createDocument(app, config);
  const queryParameters: Record<string, Array<{ name: string; type: string; required?: boolean; format?: string }>> = {
    '/api/v1/customers': [{ name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/suppliers': [{ name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/warehouses': [{ name: 'city', type: 'string' }, { name: 'country', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/documents/search': [{ name: 'q', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/payment-receipts': [{ name: 'status', type: 'string' }, { name: 'reviewState', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/reconciliation/transactions': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/sourcing-requests': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/sourcing-requests/{id}/quotations': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/purchase-orders': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/shipments': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/conversations': [{ name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/notifications': [{ name: 'status', type: 'string' }, { name: 'type', type: 'string' }, { name: 'channel', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/supplier-payments': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/exchange-requests': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/warehouses/{warehouseId}/bookings': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/warehouses/search/available': [{ name: 'city', type: 'string' }, { name: 'country', type: 'string' }],
    '/api/v1/ai/providers/usage': [{ name: 'feature', type: 'string' }, { name: 'status', type: 'string' }, { name: 'from', type: 'string', format: 'date-time' }, { name: 'to', type: 'string', format: 'date-time' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/finance/invoices': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/finance/expenses': [{ name: 'status', type: 'string' }, { name: 'currency', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/admin/members': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/reports/analytics': [{ name: 'from', type: 'string', format: 'date-time' }, { name: 'to', type: 'string', format: 'date-time' }, { name: 'groupBy', type: 'string' }],
    '/api/v1/accounting/trial-balance': [{ name: 'currency', type: 'string', required: true }, { name: 'from', type: 'string', format: 'date-time' }, { name: 'to', type: 'string', format: 'date-time' }],
    '/api/v1/accounting/financial-statements': [{ name: 'currency', type: 'string', required: true }, { name: 'from', type: 'string', format: 'date-time' }, { name: 'to', type: 'string', format: 'date-time' }],
    '/api/v1/integrations': [{ name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/suppliers/ranking': [{ name: 'productId', type: 'string', required: true }],
    '/api/v1/conversations/{id}/messages/search': [{ name: 'q', type: 'string', required: true }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/whatsapp/deals': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/whatsapp/orders': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/whatsapp/exceptions': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
    '/api/v1/whatsapp/activity': [{ name: 'status', type: 'string' }, { name: 'page', type: 'integer' }, { name: 'pageSize', type: 'integer' }],
  };
  for (const [path, parameters] of Object.entries(queryParameters)) { const operation = (document.paths as any)[path]?.get; if (operation) operation.parameters = [...(operation.parameters ?? []), ...parameters.map(parameter => ({ name: parameter.name, in: 'query', required: parameter.required ?? false, schema: { type: parameter.type, ...(parameter.format ? { format: parameter.format } : {}) } }))]; }
  await writeFile('docs/openapi.json', JSON.stringify(document, null, 2));
  await app.close();
}

main().catch(error => { console.error(error); process.exitCode = 1; });
