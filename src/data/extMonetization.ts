/**
 * Extension monetization — CODE DEFAULTS + shared types.
 *
 * This module is pure data (no imports): the prerender script
 * transpiles it alongside the other src/data modules to generate the
 * public config JSON at build time, and the runtime lib
 * (src/lib/extMonetization.ts) uses it as the fallback layer.
 *
 * Sovereignty law (MONETIZATION-SYSTEM-DESIGN v2 + CONSOLE-SYSTEM-SPEC
 * §0–§1): the CONSOLE is the only source of truth for plans, prices
 * and the feature matrix. These defaults exist so every surface still
 * renders before the owner has saved anything in the console — they
 * describe the shipped state: no plans, enforcement OFF, nothing
 * published. The defaults NEVER invent a plan, a price or a feature
 * ID: feature IDs arrive from each extension's shipped registry
 * (features.js in the extension package), mirrored into ext_features
 * by the owner's paste in the console.
 *
 * Storage (Firestore, fully separate from services data):
 *   ext_plans/{slug}    — plans + matrix + enforcement + publish flag
 *   ext_features/{slug} — the registry mirror ([{id, label}] + version)
 *   ext_licenses/{hash} — issued keys (src/lib/licenses.ts)
 *   ext_devices/{hash}  — device bindings per license (src/lib/devices.ts)
 *   ext_events/{auto}   — append-only audit log
 */

export type ExtPlanPeriod = 'once' | 'monthly' | 'yearly';

export interface ExtPlan {
  /** Stable id, generated in the console when the plan is created.
   *  The feature matrix and licenses key on this — never on the name,
   *  so the owner can rename a plan freely. */
  id: string;
  /** The owner's own words — the console never presets a name. */
  name: string;
  price: number;
  currency: string;
  period: ExtPlanPeriod;
  checkoutUrl: string;
  active: boolean;
  /** Device-binding limit for this plan (fraud control): how many
   *  browser profiles one license may be activated on at once.
   *  Owner-set in the console; default 3. */
  deviceLimit: number;
  /** Offline leeway, in days, after a validation's window lapses
   *  before gated features lock (the plan's grace). Owner-set;
   *  default 7. */
  graceDays: number;
}

export interface ExtPlansDoc {
  plans: ExtPlan[];
  /** Plan id the extension treats as the default entitlement, or null. */
  defaultPlanId: string | null;
  /** Master switch. While false, everything is free for everyone,
   *  whatever the matrix says (the extension's fail-open law). */
  enforcement: boolean;
  /** When true (and at least one plan is active), the extension's
   *  public page renders a Pricing section from these plans. */
  plansPublished: boolean;
  /** planId -> feature IDs that plan includes. */
  featureMatrix: Record<string, string[]>;
}

export interface ExtFeature {
  id: string;
  label: string;
}

export interface ExtFeaturesDoc {
  features: ExtFeature[];
  /** The extension version whose registry this mirrors (owner-set). */
  registryVersion: string;
}

/** The public config shape served at /api/ext-config/<slug>.json
 *  (spec §1): plans keyed by NAME with their feature IDs, the default
 *  plan's name, the enforcement flag and a version stamp. NO prices —
 *  prices live on the site page and at checkout only. */
export interface ExtPublicConfig {
  enforcement: boolean;
  defaultPlan: string | null;
  /** Plan terms are public product facts (they also render on the
   *  site page): feature IDs, device limit, grace days. Prices are
   *  NOT terms for this purpose — still excluded, as above. */
  plans: Record<string, { features: string[]; deviceLimit: number; graceDays: number }>;
  version: string;
}

export const DEFAULT_EXT_PLANS: ExtPlansDoc = {
  plans: [],
  defaultPlanId: null,
  enforcement: false,
  plansPublished: false,
  featureMatrix: {},
};

export const DEFAULT_EXT_FEATURES: Record<string, ExtFeaturesDoc> = {
  /* Pixel Auditor — mirrored field-for-field from the shipped
   * registry (features.js in the extension package, v3.2.0): feature
   * IDs only, no plan data — which features any plan includes is the
   * owner's console decision, never code. */
  'pixel-auditor': {
    registryVersion: '3.2.0',
    features: [
      { id: 'audit', label: 'Single-page tag audit' },
      { id: 'profiler', label: 'Tech-stack profiler (261 technologies)' },
      { id: 'side_panel', label: 'Side-panel workspace' },
      { id: 'funnel_walk', label: 'Funnel walk (multi-page recording)' },
      { id: 'live_watcher', label: 'Live event watcher' },
      { id: 'consent_test', label: 'Guided reject-all consent test' },
      { id: 'payload_validator', label: 'Purchase / checkout payload validator' },
      { id: 'consent_decode', label: 'Consent Mode v2 decoder' },
      { id: 'health_score', label: 'Tracking health score (published rubric)' },
      { id: 'history', label: 'Local audit history' },
      { id: 'history_diff', label: 'Before / after history diff' },
      { id: 'history_export_import', label: 'History export / import (JSON)' },
      { id: 'client_report', label: 'White-label client report' },
      { id: 'dark_mode', label: 'Dark mode' },
      { id: 'reminders', label: 'Re-check reminders' },
      { id: 'pii_scan', label: 'PII leak scan (names the field, never the value)' },
      { id: 'dedup_check', label: 'Event deduplication readiness check' },
      { id: 'datalayer_timeline', label: 'dataLayer timeline' },
      { id: 'fix_library', label: 'Fix library (step-by-step repairs)' },
    ],
  },
  /* SEO Lens — mirrored field-for-field from the shipped registry
   * (features.js in the extension package, v1.0.1): feature IDs only,
   * no plan data. The three `future` entries carry their marker in
   * the label on purpose — they are planning-only (history,
   * scheduled re-checks, multi-client workspaces) and the page must
   * never promise them; the marker stops anyone including one in a
   * plan matrix thinking it ships. */
  'seo-lens': {
    registryVersion: '1.0.1',
    features: [
      { id: 'seo_audit', label: 'Single-page SEO audit' },
      { id: 'fix_list', label: 'Plain-words fix list, ordered by impact' },
      { id: 'social_preview', label: 'Search + social previews (Google snippet + Open Graph card)' },
      { id: 'schema_view', label: 'Schema / JSON-LD reader' },
      { id: 'tracking_lane', label: 'Tracking lane (GTM, GA4, pixels, consent)' },
      { id: 'rendered_raw', label: 'Rendered vs raw HTML check' },
      { id: 'link_check', label: 'Same-site broken-link check' },
      { id: 'page_weight', label: 'Page-weight hints (no speed score)' },
      { id: 'report_export', label: 'Copy / printable report export' },
      { id: 'side_panel', label: 'Side-panel workspace' },
      { id: 'history', label: 'Local audit history (future — continuity)' },
      { id: 'scheduled_recheck', label: 'Scheduled re-checks (future — continuity)' },
      { id: 'client_workspaces', label: 'Multi-client workspaces (future — continuity)' },
    ],
  },
  /* QA Lens — mirrored field-for-field from the shipped registry
   * (features.js in the extension package, v1.0.0): feature IDs only,
   * no plan data. The two `future` entries carry their marker in the
   * label on purpose — they are planning-only (branded reports,
   * hosted share links) and the page must never promise them; the
   * marker stops anyone including one in a plan matrix thinking it
   * ships. */
  'qa-lens': {
    registryVersion: '1.0.0',
    features: [
      { id: 'capture_fullpage', label: 'Full-page screenshot capture (scroll-and-stitch)' },
      { id: 'annotate_pins', label: 'Pin comments on the screenshot' },
      { id: 'tech_snapshot', label: 'Technical snapshot (URL, viewport, browser, page size)' },
      { id: 'console_capture', label: 'Console errors and warnings, captured from injection onward' },
      { id: 'failed_requests', label: 'Failed requests from the page resource log' },
      { id: 'tags_snapshot', label: 'Tags and pixels present (GTM, GA4, Meta, TikTok, Pinterest)' },
      { id: 'seo_basics', label: 'SEO basics snapshot (title, description, canonical, headings, alt)' },
      { id: 'web_vitals', label: 'Core Web Vitals from this page load, graded on published thresholds' },
      { id: 'report_export', label: 'Printable report / copy-as-text / screenshot download' },
      { id: 'side_panel', label: 'Side-panel workspace' },
      { id: 'local_history', label: 'Local report history on this device' },
      { id: 'branded_reports', label: 'Branded reports (future — continuity)' },
      { id: 'hosted_links', label: 'Hosted share links (future — continuity)' },
    ],
  },
};

export function defaultExtFeatures(slug: string): ExtFeaturesDoc {
  const doc = DEFAULT_EXT_FEATURES[slug];
  return doc ? JSON.parse(JSON.stringify(doc)) as ExtFeaturesDoc : { features: [], registryVersion: '' };
}

export function defaultExtPlans(): ExtPlansDoc {
  return JSON.parse(JSON.stringify(DEFAULT_EXT_PLANS)) as ExtPlansDoc;
}

/**
 * Build the public config (spec §1) from a plans doc + registry.
 * Plans are keyed by name; a plan's feature list is its matrix row,
 * filtered to IDs the registry actually ships (the console never
 * invents feature IDs — a stale matrix row cannot leak an ID the
 * extension does not have). Inactive plans are included: the config
 * is the owner's published intent, and the extension's entitlement
 * reader decides what to enforce (fail-open while enforcement is
 * off). NO prices are ever included.
 */
export function buildExtConfig(
  plansDoc: ExtPlansDoc,
  featuresDoc: ExtFeaturesDoc,
  version: string,
): ExtPublicConfig {
  const known = new Set(featuresDoc.features.map((f) => f.id));
  const plans: Record<string, { features: string[]; deviceLimit: number; graceDays: number }> = {};
  for (const plan of plansDoc.plans) {
    const ids = plansDoc.featureMatrix[plan.id] ?? [];
    plans[plan.name] = {
      features: known.size > 0 ? ids.filter((id) => known.has(id)) : [...ids],
      deviceLimit:
        typeof plan.deviceLimit === 'number' && Number.isFinite(plan.deviceLimit)
          ? plan.deviceLimit
          : 3,
      graceDays:
        typeof plan.graceDays === 'number' && Number.isFinite(plan.graceDays)
          ? plan.graceDays
          : 7,
    };
  }
  const defaultPlan =
    plansDoc.plans.find((p) => p.id === plansDoc.defaultPlanId)?.name ?? null;
  return {
    enforcement: plansDoc.enforcement,
    defaultPlan,
    plans,
    version,
  };
}
