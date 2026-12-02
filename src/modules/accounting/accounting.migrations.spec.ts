import { readFileSync } from 'fs';
import { join } from 'path';

describe('accounting migration controls', () => {
  it('checks in the append-only guard for posted journal history', () => {
    const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20261128210000_posted_journal_immutability/migration.sql'), 'utf8');
    expect(migration).toContain('prevent_posted_journal_mutation');
    expect(migration).toContain('JournalEntry_posted_immutability_trigger');
    expect(migration).toContain('JournalLine_posted_immutability_trigger');
    expect(migration).toContain("NEW.\"status\" = 'REVERSED'");
    expect(migration).toContain('Posted journal entries are immutable');
  });
});
