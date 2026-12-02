-- Posted accounting records are append-only. Reversals create a new balanced
-- entry and may only mark the original entry REVERSED through the controlled
-- reversal workflow.
CREATE OR REPLACE FUNCTION "prevent_posted_journal_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  entry_status text;
BEGIN
  IF TG_TABLE_NAME = 'JournalEntry' THEN
    IF TG_OP = 'DELETE' AND OLD."status" IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Posted journal entries cannot be deleted'
        USING ERRCODE = '55000';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD."status" IN ('POSTED', 'REVERSED') THEN
      IF OLD."status" = 'POSTED'
         AND NEW."status" = 'REVERSED'
         AND OLD."reversalOfId" IS NULL
         AND NEW."reversalOfId" IS NOT NULL
         AND NEW."organisationId" = OLD."organisationId"
         AND NEW."periodId" = OLD."periodId"
         AND NEW."createdById" = OLD."createdById"
         AND NEW."reference" = OLD."reference"
         AND NEW."description" = OLD."description"
         AND NEW."currency" = OLD."currency"
         AND NEW."postedAt" = OLD."postedAt"
         AND NEW."createdAt" = OLD."createdAt"
      THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Posted journal entries are immutable; create a reversal instead'
        USING ERRCODE = '55000';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  entry_status := (SELECT "status" FROM "JournalEntry" WHERE "id" = COALESCE(NEW."journalEntryId", OLD."journalEntryId"));
  IF entry_status IN ('POSTED', 'REVERSED') AND TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'Lines of posted journal entries are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER "JournalEntry_posted_immutability_trigger"
BEFORE UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW EXECUTE FUNCTION "prevent_posted_journal_mutation"();

CREATE TRIGGER "JournalLine_posted_immutability_trigger"
BEFORE UPDATE OR DELETE ON "JournalLine"
FOR EACH ROW EXECUTE FUNCTION "prevent_posted_journal_mutation"();
