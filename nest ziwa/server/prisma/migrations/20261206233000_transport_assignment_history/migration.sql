CREATE UNIQUE INDEX "TransportAssignment_schoolId_id_key" ON "TransportAssignment"("schoolId", "id");

CREATE TABLE "TransportAssignmentHistory" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransportAssignmentHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransportAssignmentHistory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportAssignmentHistory_schoolId_assignmentId_fkey" FOREIGN KEY ("schoolId", "assignmentId") REFERENCES "TransportAssignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportAssignmentHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "TransportAssignmentHistory_schoolId_assignmentId_createdAt_idx" ON "TransportAssignmentHistory"("schoolId", "assignmentId", "createdAt");

CREATE FUNCTION reject_transport_assignment_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Transport assignment history rows are append-only';
END;
$$;

CREATE TRIGGER "TransportAssignmentHistory_append_only"
  BEFORE UPDATE OR DELETE ON "TransportAssignmentHistory"
  FOR EACH ROW EXECUTE FUNCTION reject_transport_assignment_history_mutation();
