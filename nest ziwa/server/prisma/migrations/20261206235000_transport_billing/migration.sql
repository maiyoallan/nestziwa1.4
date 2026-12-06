CREATE UNIQUE INDEX "JournalEntry_schoolId_id_key" ON "JournalEntry"("schoolId", "id");

CREATE TABLE "TransportBilling" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "studentRecordId" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "billingCycle" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "dueAt" TIMESTAMP(3),
  "feeRecordId" TEXT NOT NULL,
  "journalEntryId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransportBilling_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransportBilling_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportBilling_schoolId_assignmentId_fkey" FOREIGN KEY ("schoolId", "assignmentId") REFERENCES "TransportAssignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportBilling_schoolId_studentRecordId_fkey" FOREIGN KEY ("schoolId", "studentRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportBilling_schoolId_feeRecordId_fkey" FOREIGN KEY ("schoolId", "feeRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportBilling_schoolId_journalEntryId_fkey" FOREIGN KEY ("schoolId", "journalEntryId") REFERENCES "JournalEntry"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportBilling_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TransportBilling_feeRecordId_key" ON "TransportBilling"("feeRecordId");
CREATE UNIQUE INDEX "TransportBilling_schoolId_journalEntryId_key" ON "TransportBilling"("schoolId", "journalEntryId");
CREATE UNIQUE INDEX "TransportBilling_schoolId_assignmentId_periodKey_key" ON "TransportBilling"("schoolId", "assignmentId", "periodKey");
CREATE INDEX "TransportBilling_schoolId_periodKey_billingCycle_idx" ON "TransportBilling"("schoolId", "periodKey", "billingCycle");
CREATE INDEX "TransportBilling_studentRecordId_periodStart_idx" ON "TransportBilling"("studentRecordId", "periodStart");

CREATE FUNCTION reject_transport_billing_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Transport billing history is append-only';
END;
$$;
CREATE TRIGGER "TransportBilling_append_only"
  BEFORE UPDATE OR DELETE ON "TransportBilling"
  FOR EACH ROW EXECUTE FUNCTION reject_transport_billing_mutation();
