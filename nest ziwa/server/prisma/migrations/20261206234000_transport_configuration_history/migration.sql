CREATE UNIQUE INDEX "TransportRoute_schoolId_id_key" ON "TransportRoute"("schoolId", "id");
CREATE UNIQUE INDEX "Vehicle_schoolId_id_key" ON "Vehicle"("schoolId", "id");

CREATE TABLE "TransportRouteHistory" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "routeId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransportRouteHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransportRouteHistory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportRouteHistory_schoolId_routeId_fkey" FOREIGN KEY ("schoolId", "routeId") REFERENCES "TransportRoute"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportRouteHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "TransportRouteHistory_schoolId_routeId_createdAt_idx" ON "TransportRouteHistory"("schoolId", "routeId", "createdAt");

CREATE TABLE "TransportVehicleHistory" (
  "id" TEXT NOT NULL,
  "schoolId" TEXT NOT NULL,
  "vehicleId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TransportVehicleHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TransportVehicleHistory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportVehicleHistory_schoolId_vehicleId_fkey" FOREIGN KEY ("schoolId", "vehicleId") REFERENCES "Vehicle"("schoolId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "TransportVehicleHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "TransportVehicleHistory_schoolId_vehicleId_createdAt_idx" ON "TransportVehicleHistory"("schoolId", "vehicleId", "createdAt");

CREATE FUNCTION reject_transport_configuration_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Transport configuration history rows are append-only';
END;
$$;

CREATE TRIGGER "TransportRouteHistory_append_only"
  BEFORE UPDATE OR DELETE ON "TransportRouteHistory"
  FOR EACH ROW EXECUTE FUNCTION reject_transport_configuration_history_mutation();
CREATE TRIGGER "TransportVehicleHistory_append_only"
  BEFORE UPDATE OR DELETE ON "TransportVehicleHistory"
  FOR EACH ROW EXECUTE FUNCTION reject_transport_configuration_history_mutation();
