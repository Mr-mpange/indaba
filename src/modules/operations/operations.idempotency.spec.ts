import { BadRequestException } from '@nestjs/common';
import { ExchangeDto, OperationsService, SupplierPaymentDto } from './operations.module';

function serviceWith(prisma: any) {
  return new OperationsService(
    prisma,
    { record: jest.fn().mockResolvedValue({}) } as any,
    { enqueue: jest.fn().mockResolvedValue({}) } as any,
    {} as any,
    {} as any,
    { assertAllowed: jest.fn().mockResolvedValue(undefined) } as any,
    {} as any,
  );
}

describe('operations idempotency race recovery', () => {
  it('replays an identical supplier-payment request after a unique-key race', async () => {
    const existing = {
      id: 'payment-1',
      organisationId: 'org-1',
      supplierId: null,
      amountMinor: 12500n,
      currency: 'TZS',
      purpose: 'Invoice 42',
      beneficiary: { account: '123', bank: 'Example Bank' },
    };
    const tx = {
      supplierPaymentRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue({ code: 'P2002' }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (value: any) => unknown) => callback(tx)),
      supplierPaymentRequest: { findFirst: jest.fn().mockResolvedValue(existing) },
    };
    const service = serviceWith(prisma);
    const dto = Object.assign(new SupplierPaymentDto(), {
      amountMinor: '12500',
      currency: ' tzs ',
      purpose: 'Invoice 42',
      beneficiary: JSON.stringify({ bank: 'Example Bank', account: '123' }),
      idempotencyKey: ' payment-key-1 ',
    });

    await expect(service.supplierPayment({ organisationId: 'org-1', userId: 'user-1' } as any, dto)).resolves.toMatchObject({ id: 'payment-1', idempotent: true });
    expect(prisma.supplierPaymentRequest.findFirst).toHaveBeenCalledWith({ where: { organisationId: 'org-1', idempotencyKey: 'payment-key-1' } });
  });

  it('rejects a supplier-payment idempotency key when the raced payload differs', async () => {
    const tx = { supplierPaymentRequest: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockRejectedValue({ code: 'P2002' }) } };
    const prisma = { $transaction: jest.fn(async (callback: (value: any) => unknown) => callback(tx)), supplierPaymentRequest: { findFirst: jest.fn().mockResolvedValue({ supplierId: null, amountMinor: 12500n, currency: 'TZS', purpose: 'Different', beneficiary: { account: '123' } }) } };
    const service = serviceWith(prisma);
    const dto = Object.assign(new SupplierPaymentDto(), { amountMinor: '12500', currency: 'TZS', purpose: 'Invoice 42', beneficiary: '{"account":"123"}', idempotencyKey: 'payment-key-1' });

    await expect(service.supplierPayment({ organisationId: 'org-1', userId: 'user-1' } as any, dto)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('replays an identical exchange request after a unique-key race', async () => {
    const existing = { id: 'exchange-1', organisationId: 'org-1', fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: 100000n, feeMinor: 500n, indicativeRate: { toString: () => '0.019' }, quoteExpiresAt: new Date('2030-01-01T00:00:00.000Z'), exchangeRate: { id: 'rate-1' } };
    const tx = { exchangeRate: { create: jest.fn().mockResolvedValue({ id: 'rate-raced' }) }, exchangeRequest: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockRejectedValue({ code: 'P2002' }) } };
    const prisma = { $transaction: jest.fn(async (callback: (value: any) => unknown) => callback(tx)), exchangeRequest: { findFirst: jest.fn().mockResolvedValue(existing) } };
    const service = serviceWith(prisma);
    const dto = Object.assign(new ExchangeDto(), { sourceAmountMinor: '100000', feeMinor: '500', fromCurrency: 'tzs', toCurrency: 'cny', indicativeRate: '0.019', quoteExpiresAt: '2030-01-01T00:00:00.000Z', idempotencyKey: ' exchange-key-1 ' });

    await expect(service.exchange({ organisationId: 'org-1', userId: 'user-1' } as any, dto)).resolves.toMatchObject({ id: 'exchange-1', idempotent: true });
    expect(prisma.exchangeRequest.findFirst).toHaveBeenCalledWith({ where: { organisationId: 'org-1', idempotencyKey: 'exchange-key-1' }, include: { exchangeRate: true } });
  });
});
