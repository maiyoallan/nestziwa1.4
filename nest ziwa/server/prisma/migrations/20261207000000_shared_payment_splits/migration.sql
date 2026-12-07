CREATE TABLE "SharedPayment" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "verifiedById" TEXT,
  "channel" "PaymentChannel" NOT NULL,
  "transactionCode" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestFingerprint" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "cashbook" TEXT NOT NULL DEFAULT 'BANK',
  "explanation" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "statementReference" TEXT,
  "statementAmount" DECIMAL(14,2),
  "verificationNote" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "journalEntryId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SharedPayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SharedPayment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPayment_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPayment_schoolId_journalEntryId_fkey" FOREIGN KEY ("schoolId", "journalEntryId") REFERENCES "JournalEntry"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SharedPayment_idempotencyKey_key" ON "SharedPayment"("idempotencyKey");
CREATE UNIQUE INDEX "SharedPayment_schoolId_id_key" ON "SharedPayment"("schoolId", "id");
CREATE UNIQUE INDEX "SharedPayment_schoolId_channel_transactionCode_key" ON "SharedPayment"("schoolId", "channel", "transactionCode");
CREATE UNIQUE INDEX "SharedPayment_schoolId_journalEntryId_key" ON "SharedPayment"("schoolId", "journalEntryId");
CREATE UNIQUE INDEX "SharedPayment_journalEntryId_key" ON "SharedPayment"("journalEntryId");
CREATE INDEX "SharedPayment_schoolId_status_createdAt_idx" ON "SharedPayment"("schoolId", "status", "createdAt");

CREATE TABLE "SharedPaymentSplit" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "sharedPaymentId" TEXT NOT NULL,
  "studentRecordId" TEXT NOT NULL,
  "paymentTransactionId" TEXT,
  "admissionNumber" TEXT NOT NULL,
  "className" TEXT NOT NULL,
  "allocation" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SharedPaymentSplit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SharedPaymentSplit_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPaymentSplit_schoolId_sharedPaymentId_fkey" FOREIGN KEY ("schoolId", "sharedPaymentId") REFERENCES "SharedPayment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPaymentSplit_schoolId_studentRecordId_fkey" FOREIGN KEY ("schoolId", "studentRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SharedPaymentSplit_schoolId_paymentTransactionId_fkey" FOREIGN KEY ("schoolId", "paymentTransactionId") REFERENCES "PaymentTransaction"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SharedPaymentSplit_paymentTransactionId_key" ON "SharedPaymentSplit"("paymentTransactionId");
CREATE UNIQUE INDEX "SharedPaymentSplit_schoolId_id_key" ON "SharedPaymentSplit"("schoolId", "id");
CREATE UNIQUE INDEX "SharedPaymentSplit_schoolId_sharedPaymentId_studentRecordId_allocation_key" ON "SharedPaymentSplit"("schoolId", "sharedPaymentId", "studentRecordId", "allocation");
CREATE UNIQUE INDEX "SharedPaymentSplit_schoolId_paymentTransactionId_key" ON "SharedPaymentSplit"("schoolId", "paymentTransactionId");
CREATE INDEX "SharedPaymentSplit_schoolId_studentRecordId_createdAt_idx" ON "SharedPaymentSplit"("schoolId", "studentRecordId", "createdAt");

CREATE FUNCTION protect_shared_payment_split() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Shared payment split history cannot be deleted';
  END IF;
  IF OLD."paymentTransactionId" IS NOT NULL OR NEW."paymentTransactionId" IS NULL OR
     ROW(OLD."id", OLD."schoolId", OLD."sharedPaymentId", OLD."studentRecordId", OLD."admissionNumber", OLD."className", OLD."allocation", OLD."amount", OLD."createdAt") IS DISTINCT FROM
     ROW(NEW."id", NEW."schoolId", NEW."sharedPaymentId", NEW."studentRecordId", NEW."admissionNumber", NEW."className", NEW."allocation", NEW."amount", NEW."createdAt") THEN
    RAISE EXCEPTION 'Shared payment split terms are immutable; only the verified receipt link may be added once';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "SharedPaymentSplit_immutable"
  BEFORE UPDATE OR DELETE ON "SharedPaymentSplit"
  FOR EACH ROW EXECUTE FUNCTION protect_shared_payment_split();
