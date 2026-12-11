export function trafficSummary(input: { allowanceMb: string | null; usageMb: string | null; daily: boolean; unlimited: boolean }) {
  const allowance = input.allowanceMb === null ? null : Number(input.allowanceMb);
  const used = input.usageMb === null ? null : Number(input.usageMb);
  const valid = (value: number | null): value is number => value !== null && Number.isFinite(value) && value >= 0;
  return {
    allowanceMb: valid(allowance) ? String(allowance) : null,
    remainingMb: !input.daily && !input.unlimited && valid(allowance) && allowance > 0 && valid(used) ? String(Math.max(0, allowance - used)) : null,
    daily: input.daily, unlimited: input.unlimited,
  };
}
