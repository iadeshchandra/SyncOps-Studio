import { LEAKAGE_BAND, RECOVERY_BAND } from '../data/tools';

/**
 * Signal leakage model — pure functions so the golden battery in
 * scripts/test-tools.mjs can prove the page's arithmetic.
 *
 *   reported revenue = monthly ad spend × reported ROAS
 *   true revenue     = reported revenue ÷ (1 − loss rate)
 *   leakage          = true revenue − reported revenue
 *
 * The reported figure is the CAPTURED share of reality: if a platform
 * reports 70% of the conversions that happened, reality is the reported
 * number divided by 0.70. Annual figures are the unrounded monthly
 * figures × 12 (rounding happens only at display), so a monthly leak of
 * $51,428.57… annualises to $617,143, not $51,429 × 12.
 *
 * The honest limit, named on the page: Meta and Google already model
 * some of the missing conversions back into the reported ROAS, so the
 * reported figure is not purely measured conversions. This model treats
 * reported revenue as if every reported conversion were measured, so it
 * can overstate the true revenue. No correction factor is applied — no
 * public number says how much of the gap is already modelled back.
 *
 * The recoverable line is leakage × the 30–50% recovery band the Lost
 * Conversions Calculator uses: the share of the leak server-side
 * tracking typically recovers, never all of it.
 */
export interface SignalLeakageInput {
  /** Monthly ad spend in USD. */
  monthlySpend: number;
  /** Reported blended ROAS, e.g. 2.4 for 2.4x. */
  roas: number;
  /** Loss rate as a fraction, e.g. 0.3 for 30%. */
  lossRate: number;
}

export interface SignalLeakageResult {
  valid: boolean;
  reportedRevenue: number;
  /** Estimated true revenue at the selected loss rate. */
  trueRevenue: number;
  /** Monthly leakage at the selected loss rate. */
  leakage: number;
  /** Annualised leakage at the selected loss rate. */
  leakageYear: number;
  /** Monthly leakage at the band's gentle edge (25%). */
  bandLow: number;
  /** Monthly leakage at the band's heavy edge (35%). */
  bandHigh: number;
  /** Annualised band edges. */
  bandLowYear: number;
  bandHighYear: number;
  /** Monthly leakage server-side tracking typically recovers
   *  (leakage × 30–50%, the Lost Conversions Calculator's band). */
  recoverableLow: number;
  recoverableHigh: number;
  /** Annualised recoverable leakage. */
  recoverableLowYear: number;
  recoverableHighYear: number;
  /** Share of true revenue the platforms do capture (1 − loss rate). */
  capturedShare: number;
}

const atLoss = (reported: number, loss: number) => reported / (1 - loss) - reported;

export function computeSignalLeakage(input: SignalLeakageInput): SignalLeakageResult {
  const spend = Math.max(0, input.monthlySpend || 0);
  const roas = Math.max(0, input.roas || 0);
  // A loss rate at or above 100% would divide by zero or go negative —
  // clamp into the range the model can honestly speak about.
  const loss = Math.min(0.95, Math.max(0, input.lossRate || 0));
  const reported = spend * roas;
  const leakage = atLoss(reported, loss);
  const bandLow = atLoss(reported, LEAKAGE_BAND.low);
  const bandHigh = atLoss(reported, LEAKAGE_BAND.high);
  const recoverableLow = leakage * RECOVERY_BAND.low;
  const recoverableHigh = leakage * RECOVERY_BAND.high;
  return {
    valid: spend > 0 && roas > 0,
    reportedRevenue: reported,
    trueRevenue: reported + leakage,
    leakage,
    leakageYear: leakage * 12,
    bandLow,
    bandHigh,
    bandLowYear: bandLow * 12,
    bandHighYear: bandHigh * 12,
    recoverableLow,
    recoverableHigh,
    recoverableLowYear: recoverableLow * 12,
    recoverableHighYear: recoverableHigh * 12,
    capturedShare: 1 - loss,
  };
}
