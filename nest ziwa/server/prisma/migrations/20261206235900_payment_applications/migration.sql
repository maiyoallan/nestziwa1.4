CREATE UNIQUE INDEX "PaymentTransaction_schoolId_id_key"
  ON "PaymentTransaction"("schoolId", "id");

CREATE TABLE "PaymentApplication" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "feeRecordId" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentApplication_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentApplication_schoolId_paymentId_fkey" FOREIGN KEY ("schoolId", "paymentId") REFERENCES "PaymentTransaction"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PaymentApplication_schoolId_feeRecordId_fkey" FOREIGN KEY ("schoolId", "feeRecordId") REFERENCES "ModuleRecord"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PaymentApplication_schoolId_paymentId_feeRecordId_key"
  ON "PaymentApplication"("schoolId", "paymentId", "feeRecordId");
CREATE INDEX "PaymentApplication_schoolId_feeRecordId_createdAt_idx"
  ON "PaymentApplication"("schoolId", "feeRecordId", "createdAt");

CREATE FUNCTION reject_payment_application_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Payment applications are append-only';
END;
$$;
CREATE TRIGGER "PaymentApplication_append_only"
  BEFORE UPDATE OR DELETE ON "PaymentApplication"
  FOR EACH ROW EXECUTE FUNCTION reject_payment_application_mutation();
