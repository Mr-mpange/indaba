-- JournalEntry -> JournalLine -> Account relations are individually valid
-- foreign keys, but PostgreSQL cannot express the tenant/currency equality
-- across those relations with a simple CHECK constraint. Enforce it at the
-- database boundary so direct imports cannot create cross-tenant or mixed-
-- currency journals.

CREATE OR REPLACE FUNCTION "check_journal_line_scope"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  entry_id uuid;
  entry_organisation uuid;
  entry_currency text;
BEGIN
  entry_id := CASE
    WHEN TG_TABLE_NAME = 'JournalEntry' THEN NEW."id"
    ELSE NEW."journalEntryId"
  END;

  SELECT "organisationId", "currency"
    INTO entry_organisation, entry_currency
    FROM "JournalEntry"
   WHERE "id" = entry_id;

  IF entry_organisation IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM "JournalLine" line
      JOIN "Account" account ON account."id" = line."accountId"
     WHERE line."journalEntryId" = entry_id
       AND (account."organisationId" <> entry_organisation
            OR upper(account."currency") <> upper(entry_currency))
  ) THEN
    RAISE EXCEPTION 'Journal lines must use accounts from the journal organisation and currency'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "JournalLine_scope_trigger"
AFTER INSERT OR UPDATE OF "accountId", "journalEntryId" ON "JournalLine"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_journal_line_scope"();

CREATE CONSTRAINT TRIGGER "JournalEntry_scope_trigger"
AFTER UPDATE OF "organisationId", "currency" ON "JournalEntry"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_journal_line_scope"();
