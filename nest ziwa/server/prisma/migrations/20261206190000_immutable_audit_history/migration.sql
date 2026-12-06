-- Keep audit and record-history evidence immutable. Existing rows are not changed.
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_userId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_schoolId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecordHistory" DROP CONSTRAINT "RecordHistory_recordId_fkey";
ALTER TABLE "RecordHistory" ADD CONSTRAINT "RecordHistory_recordId_fkey"
  FOREIGN KEY ("recordId") REFERENCES "ModuleRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RecordHistory" DROP CONSTRAINT "RecordHistory_userId_fkey";
ALTER TABLE "RecordHistory" ADD CONSTRAINT "RecordHistory_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION reject_audit_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit and record-history rows are append-only';
END;
$$;

CREATE TRIGGER "AuditLog_append_only"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_history_mutation();
CREATE TRIGGER "RecordHistory_append_only"
  BEFORE UPDATE OR DELETE ON "RecordHistory"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_history_mutation();
