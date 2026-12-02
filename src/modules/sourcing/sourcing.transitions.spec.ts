import { canTransition } from './sourcing.transitions';
import { CreateSourcingDto, sourcingCurrency, SourcingListQueryDto } from './sourcing.module';
import { validate } from 'class-validator';
describe('sourcing state machine', () => {
  it('allows the documented happy path', () => {
    expect(canTransition('DRAFT', 'SUBMITTED')).toBe(true);
    expect(canTransition('PROCUREMENT_IN_PROGRESS', 'COMPLETED')).toBe(true);
  });
  it('rejects skipping approval or reopening terminal states', () => {
    expect(canTransition('DRAFT', 'COMPLETED')).toBe(false);
    expect(canTransition('COMPLETED', 'DRAFT')).toBe(false);
  });
  it('rejects numeric budgets at the API boundary to preserve minor-unit precision', async () => {
    const dto = Object.assign(new CreateSourcingDto(), { title: 'Goods', description: 'Need goods', budgetMinor: 9007199254740993, currency: 'TZS' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toContain('budgetMinor');
  });

  it('validates bounded sourcing queue pagination', async () => {
    const dto = Object.assign(new SourcingListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });

  it('accepts sourcing search and currency filters', async () => {
    const dto = Object.assign(new SourcingListQueryDto(), { q: 'steel', currency: 'USD', status: 'SUBMITTED' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('enforces the supported financial currency set for sourcing', () => {
    expect(sourcingCurrency(' cny ')).toBe('CNY');
    expect(() => sourcingCurrency('EUR')).toThrow('TZS, CNY or USD');
    expect(() => sourcingCurrency('USD')).not.toThrow();
  });
});
