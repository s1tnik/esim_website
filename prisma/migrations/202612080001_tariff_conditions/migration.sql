-- Additive: old tariffs retain unknown conditions; old orders are not rewritten from today's catalog.
ALTER TABLE "Plan"
  ADD COLUMN "description" VARCHAR(1000),
  ADD COLUMN "unlimited" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "networkTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "hotspotAllowed" BOOLEAN,
  ADD COLUMN "activationWindowDays" INTEGER,
  ADD COLUMN "highSpeedDailyMb" DECIMAL(18,3),
  ADD COLUMN "throttledSpeedValue" DECIMAL(18,3),
  ADD COLUMN "throttledSpeedUnit" VARCHAR(16);
ALTER TABLE "Plan"
  ADD CONSTRAINT "Plan_activation_window_positive" CHECK ("activationWindowDays" IS NULL OR "activationWindowDays" > 0),
  ADD CONSTRAINT "Plan_high_speed_positive" CHECK ("highSpeedDailyMb" IS NULL OR "highSpeedDailyMb" > 0),
  ADD CONSTRAINT "Plan_throttled_speed_valid" CHECK (
    ("throttledSpeedValue" IS NULL AND "throttledSpeedUnit" IS NULL) OR
    ("throttledSpeedValue" IS NOT NULL AND "throttledSpeedValue" > 0 AND "throttledSpeedUnit" IS NOT NULL AND "throttledSpeedUnit" IN ('Kbps', 'Mbps', 'Gbps'))
  );
ALTER TABLE "OrderItem" ADD COLUMN "tariffSnapshot" JSONB;
