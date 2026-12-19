-- Rule 13 of the schema: the history is append-only. The database itself refuses to change or delete an event,
-- whatever the client (the API, a script, a SQL console). Only a superuser who drops the trigger can bypass it.
CREATE OR REPLACE FUNCTION document_events_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document_events is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER document_events_no_update_delete
  BEFORE UPDATE OR DELETE ON document_events
  FOR EACH ROW EXECUTE FUNCTION document_events_append_only();
--> statement-breakpoint
CREATE TRIGGER document_events_no_truncate
  BEFORE TRUNCATE ON document_events
  FOR EACH STATEMENT EXECUTE FUNCTION document_events_append_only();
