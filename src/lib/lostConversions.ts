import { RECOVERY_BAND } from '../data/tools';

/**
 * Lost-conversions model — pure functions so the golden battery in
 * scripts/test-tools.mjs can prove the page's arithmetic.
 *
 *   missed conversions      = orders × missed share
 *   recoverable conversions = missed × recovery band (30–50%)
 *   recoverable revenue     = recoverable conversions × AOV
 *   blind spend             = ad spend × missed share
 */
export interface LostConversionsInput {
  orders: number;
  aov: number;
  adSpend: number;
  /** Missed share as a fraction, e.g. 0.25 for 25%. */
  missedShare: number;
}

export interface LostConversionsResult {
  valid: boolean;
  missed: number;
  recLow: number;
  recHigh: number;
  revLow: number;
  revHigh: number;
  yearlyLow: number;
  yearlyHigh: number;
  blindSpend: number | null;
}

export function computeLostConversions(input: LostConversionsInput): LostConversionsResult {
  const orders = Math.max(0, input.orders || 0);
  const aov = Math.max(0, input.aov || 0);
  const spend = Math.max(0, input.adSpend || 0);
  const share = Math.min(1, Math.max(0, input.missedShare || 0));
  const missed = orders * share;
  const recLow = missed * RECOVERY_BAND.low;
  const recHigh = missed * RECOVERY_BAND.high;
  const revLow = recLow * aov;
  const revHigh = recHigh * aov;
  return {
    valid: orders > 0 && aov > 0,
    missed,
    recLow,
    recHigh,
    revLow,
    revHigh,
    yearlyLow: revLow * 12,
    yearlyHigh: revHigh * 12,
    blindSpend: spend > 0 ? spend * share : null,
  };
}
