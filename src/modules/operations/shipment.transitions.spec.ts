import { canShipmentTransition } from './shipment.transitions';
import { assertFreightQuotationAcceptable, canFreightQuotationTransition, customsStatusClaimWhere, FreightQuotationDto, ShipmentCustomsStatusDto, ShipmentExceptionResolutionDto, ShipmentListQueryDto, shipmentExceptionStatusWhere, shipmentStatusClaimWhere, shipmentSummaryQuestion } from './operations.module';
import { validate } from 'class-validator';
describe('shipment state machine', () => {
  it('requires a valid logistics lifecycle', () => {
    expect(canShipmentTransition('PREPARING', 'IN_TRANSIT')).toBe(false);
    expect(canShipmentTransition('BOOKED', 'IN_TRANSIT')).toBe(true);
    expect(canShipmentTransition('DELIVERED', 'IN_TRANSIT')).toBe(false);
  });

  it('uses organisation-scoped status compare-and-set for shipment events', () => {
    expect(shipmentStatusClaimWhere('shipment-1', 'org-1', 'BOOKED')).toEqual({ id: 'shipment-1', organisationId: 'org-1', status: 'BOOKED' });
  });

  it('claims pending customs records by their observed status', () => {
    expect(customsStatusClaimWhere('customs-1', 'PENDING')).toEqual({ id: 'customs-1', status: 'PENDING' });
  });

  it('claims open shipment exceptions before resolving them', () => {
    expect(shipmentExceptionStatusWhere('exception-1', 'OPEN')).toEqual({ id: 'exception-1', status: 'OPEN' });
  });

  it('validates bounded shipment queue pagination', async () => {
    const dto = Object.assign(new ShipmentListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });

  it('accepts bounded operational shipment search filters', async () => {
    const dto = Object.assign(new ShipmentListQueryDto(), { q: 'SHP-100', origin: 'Dar', destination: 'Shanghai', carrier: 'Carrier A', status: 'IN_TRANSIT' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('instructs shipment AI summaries to use only persisted evidence', () => {
    const prompt = shipmentSummaryQuestion('SHP-100');
    expect(prompt).toContain('SHP-100');
    expect(prompt).toContain('Do not invent');
  });

  it('requires a substantive resolution for shipment exceptions', async () => {
    const dto = Object.assign(new ShipmentExceptionResolutionDto(), { resolution: 'x' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toContain('resolution');
  });

  it('accepts only controlled customs clearance outcomes', async () => {
    const dto = Object.assign(new ShipmentCustomsStatusDto(), { status: 'UNKNOWN' });
    expect((await validate(dto)).map(error => error.property)).toContain('status');
  });

  it('allows only one-way freight quote acceptance', () => {
    expect(canFreightQuotationTransition('QUOTED', 'ACCEPTED')).toBe(true);
    expect(canFreightQuotationTransition('ACCEPTED', 'REJECTED')).toBe(false);
    expect(canFreightQuotationTransition('QUOTED', 'FULFILLED')).toBe(false);
  });

  it('rejects freight acceptance after shipment termination or quote expiry', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    expect(() => assertFreightQuotationAcceptable('IN_TRANSIT', new Date('2026-01-02T00:00:00.000Z'), now)).not.toThrow();
    expect(() => assertFreightQuotationAcceptable('DELIVERED', new Date('2026-01-02T00:00:00.000Z'), now)).toThrow('terminal shipment');
    expect(() => assertFreightQuotationAcceptable('IN_TRANSIT', new Date('2025-12-31T23:59:59.000Z'), now)).toThrow('Expired');
  });

  it('validates freight quotation commercial fields', async () => {
    const dto = Object.assign(new FreightQuotationDto(), { carrier: 'C', method: 'A', totalMinor: '100', currency: 'TZ', validUntil: 'not-a-date' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['carrier', 'method', 'currency', 'validUntil']));
  });
});
