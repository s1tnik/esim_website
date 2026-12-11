import type { Plan as StoredPlan } from '@/generated/prisma/client';
// Shared allowlist for catalog and order snapshots. Never include wholesale prices or API identifiers.
export function publicTariffDetails(row: Pick<StoredPlan, 'description' | 'unlimited' | 'networkTypes' | 'hotspotAllowed' | 'activationWindowDays' | 'highSpeedDailyMb' | 'throttledSpeedValue' | 'throttledSpeedUnit'>) {
  return {
    description: row.description,
    unlimited: row.unlimited,
    networkTypes: row.networkTypes,
    hotspotAllowed: row.hotspotAllowed,
    activationWindowDays: row.activationWindowDays,
    highSpeedDailyGb: row.highSpeedDailyMb === null ? null : Number(row.highSpeedDailyMb) / 1024,
    throttledSpeed: row.throttledSpeedValue !== null && row.throttledSpeedUnit !== null
      ? { value: Number(row.throttledSpeedValue), unit: row.throttledSpeedUnit } : null,
  };
}
