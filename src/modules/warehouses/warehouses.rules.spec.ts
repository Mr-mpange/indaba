import { BadRequestException } from '@nestjs/common';
import { parseMinor } from './warehouses.module';
import { WarehouseDto } from '../operations/operations.module';
import { WarehouseBookingListQueryDto, WarehouseSearchQueryDto, warehouseAvailabilityFits, warehouseBookingTransitionWhere, warehouseCurrency, warehousePriceCurrencyMatches, occupancyBookingStatuses } from './warehouses.module';
import { validate } from 'class-validator';

describe('warehouse monetary input', () => {
  it('preserves large quoted and maximum price values', () => {
    expect(parseMinor('9007199254740993', 'quotedPriceMinor')).toBe(9007199254740993n);
    expect(parseMinor('0', 'maxPriceMinor')).toBe(0n);
  });

  it('rejects malformed warehouse prices', () => {
    expect(() => parseMinor('-1', 'quotedPriceMinor')).toThrow(BadRequestException);
    expect(() => parseMinor('10.5', 'maxPriceMinor')).toThrow(BadRequestException);
    expect(() => parseMinor('9223372036854775808', 'maxPriceMinor')).toThrow(BadRequestException);
  });

  it('keeps warehouse decimal and minor-unit inputs string-safe', async () => {
    const dto = Object.assign(new WarehouseDto(), { name: 'W', country: 'TZ', city: 'Dar', capacitySqm: 1, monthlyPriceMinor: 9007199254740993 });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['capacitySqm', 'monthlyPriceMinor']));
  });

  it('validates bounded booking queue pagination', async () => {
    const dto = Object.assign(new WarehouseBookingListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
    const invalid = Object.assign(new WarehouseBookingListQueryDto(), { status: 'UNKNOWN' });
    expect((await validate(invalid)).map(error => error.property)).toContain('status');
  });

  it('validates bounded warehouse search filters and pagination', async () => {
    const dto = Object.assign(new WarehouseSearchQueryDto(), { city: 'x'.repeat(121), page: 0, pageSize: 0 });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['city', 'page', 'pageSize']));
  });

  it('normalizes and validates warehouse currencies before persistence', () => {
    expect(warehouseCurrency(' tzs ')).toBe('TZS');
    expect(() => warehouseCurrency('TZ')).toThrow(BadRequestException);
    expect(() => warehouseCurrency('EUR')).toThrow('TZS, CNY or USD');
  });

  it('scopes booking transitions to the observed organisation and status', () => {
    expect(warehouseBookingTransitionWhere('booking-1', 'org-1', 'REQUESTED')).toEqual({ id: 'booking-1', organisationId: 'org-1', status: 'REQUESTED' });
  });

  it('requires every booking segment to fit the persisted availability schedule', () => {
    const availability = [{ dayOfWeek: 1, startTime: '08:00', endTime: '18:00' }, { dayOfWeek: 2, startTime: '08:00', endTime: '18:00' }];
    expect(warehouseAvailabilityFits(availability, new Date('2026-11-30T09:00:00Z'), new Date('2026-12-01T17:00:00Z'))).toBe(true);
    expect(warehouseAvailabilityFits(availability, new Date('2026-11-30T19:00:00Z'), new Date('2026-12-01T17:00:00Z'))).toBe(false);
    expect(warehouseAvailabilityFits(availability, new Date('2026-11-30T09:00:00Z'), new Date('2026-12-02T17:00:00Z'))).toBe(false);
  });

  it('treats pending and approved bookings as occupancy reservations', () => {
    expect(occupancyBookingStatuses).toEqual(['REQUESTED', 'APPROVED']);
  });

  it('requires warehouse price comparisons to use the same currency', () => {
    expect(warehousePriceCurrencyMatches(' tzs ', 'TZS')).toBe(true);
    expect(warehousePriceCurrencyMatches('USD', 'CNY')).toBe(false);
  });
});
