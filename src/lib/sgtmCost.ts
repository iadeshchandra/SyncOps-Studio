/**
 * Server-side GTM cost estimator engine — pure, unit-tested by
 * scripts/test-tools.mjs. Prices live in src/data/tools.ts (STAPE_PLANS,
 * CLOUD_RUN_USD), date-stamped and sourced there.
 */
import { CLOUD_RUN_USD, STAPE_PLANS } from '../data/tools';

export function requestsFromSessions(sessions: number, perSession: number): number {
  const s = Math.max(0, Math.floor(sessions) || 0);
  const p = Math.max(0, perSession) || 0;
  return Math.round(s * p);
}

export interface StapeEstimate {
  /** Plan name, or null when the volume exceeds every published plan. */
  plan: string | null;
  monthlyUsd: number | null;
  annualMonthlyUsd: number | null;
  /** Cost per million requests at the plan price, when priced. */
  perMillionUsd: number | null;
  custom: boolean;
}

export interface SgtmEstimate {
  requests: number;
  stape: StapeEstimate;
  cloudRun: { testUsd: number; productionUsd: number };
  /** Which route is cheaper at this volume, on headline figures. */
  cheaper: 'stape' | 'cloud-run' | 'equal';
}

export function estimateSgtm(monthlyRequests: number): SgtmEstimate {
  const requests = Math.max(0, Math.round(monthlyRequests) || 0);
  const plan = STAPE_PLANS.find((p) => requests <= p.requests) ?? null;
  const stape: StapeEstimate = plan
    ? {
        plan: plan.name,
        monthlyUsd: plan.monthly,
        annualMonthlyUsd: plan.annual,
        perMillionUsd: requests > 0 && plan.monthly > 0 ? (plan.monthly / requests) * 1_000_000 : plan.monthly === 0 ? 0 : null,
        custom: false,
      }
    : { plan: null, monthlyUsd: null, annualMonthlyUsd: null, perMillionUsd: null, custom: true };

  const stapeHeadline = stape.monthlyUsd ?? Number.POSITIVE_INFINITY;
  const cheaper: SgtmEstimate['cheaper'] =
    stapeHeadline < CLOUD_RUN_USD.productionTotal
      ? 'stape'
      : stapeHeadline > CLOUD_RUN_USD.productionTotal
        ? 'cloud-run'
        : 'equal';

  return {
    requests,
    stape,
    cloudRun: { testUsd: CLOUD_RUN_USD.testTotal, productionUsd: CLOUD_RUN_USD.productionTotal },
    cheaper,
  };
}
