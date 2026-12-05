import { CONSENT_MODE_KEYS, PIXEL_AUDITOR_COVERAGE } from '../data/tools';
import type { SignalFinding } from './trackingChecker';

/**
 * Pixel Auditor funnel logic — pure functions over a finished source
 * scan (scanTracking's outcome), so the page renders and the brief
 * parses without either duplicating the other's reasoning.
 *
 * The honesty rules are the page's own, enforced here:
 *  - The 33-signature picture is built ONLY from PIXEL_AUDITOR_COVERAGE
 *    (the same data the coverage panel counts from — never a second,
 *    hand-kept list).
 *  - A coverage entry the source engine has no detector for is 'blind',
 *    never 'not-found': served source cannot judge a runtime-only tag,
 *    and calling it missing would be a guess dressed as a verdict.
 *  - Nothing here produces a score or a grade. A source read is not an
 *    audit, so the scan is never scored — counts of what was found are
 *    arithmetic on the findings, not an assessment.
 */

/** Which scan findings can judge which coverage entry. Entries absent
 *  from this table have no source detector and render 'blind'. The
 *  Consent family is deliberately unmapped: the engine's consent-banner
 *  finding is one combined CMP detector, so it cannot honestly say
 *  WHICH of OneTrust / Cookiebot / Usercentrics a page runs — the
 *  combined finding is reported separately, as itself. */
const ENTRY_FINDINGS: Record<string, string[]> = {
  Meta: ['meta'],
  'Google Ads & GA4': ['ga4', 'google-ads'],
  TikTok: ['tiktok'],
  Pinterest: ['pinterest'],
  'Bing UET': ['uet'],
  'X (Twitter)': ['x'],
  'LinkedIn Insight': ['linkedin'],
  'Google Tag Manager': ['gtm'],
};

export type CoverageState = 'found' | 'partial' | 'not-found' | 'blind';

export interface CoverageEntryResult {
  name: string;
  identifier: string;
  category: string;
  state: CoverageState;
  /** Public IDs the scan read, shown as evidence where present. */
  ids: string[];
  note: string;
}

export interface CoverageMatrix {
  entries: CoverageEntryResult[];
  /** Entries the source scan could judge at all (state !== 'blind'). */
  evaluable: number;
  /** Entries fully or partly found in the source. */
  found: number;
}

export function coverageMatrix(findings: SignalFinding[]): CoverageMatrix {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const entries: CoverageEntryResult[] = [];
  for (const group of PIXEL_AUDITOR_COVERAGE) {
    for (const e of group.entries) {
      const base = { name: e.name, identifier: e.identifier, category: group.category };
      const ids = ENTRY_FINDINGS[e.name] ?? [];
      if (ids.length === 0) {
        entries.push({
          ...base,
          state: 'blind',
          ids: [],
          note: 'No reliable trace in served source — only the in-browser audit can check this one.',
        });
        continue;
      }
      const fs = ids
        .map((id) => byId.get(id))
        .filter((f): f is SignalFinding => Boolean(f));
      if (fs.length === 0 || fs.some((f) => f.state === 'unknown')) {
        entries.push({
          ...base,
          state: 'blind',
          ids: [],
          note: 'The scan could not judge this from the code it read.',
        });
        continue;
      }
      const foundFs = fs.filter((f) => f.state === 'found');
      const foundIds = [...new Set(foundFs.flatMap((f) => f.ids))];
      if (foundFs.length === fs.length) {
        entries.push({ ...base, state: 'found', ids: foundIds, note: '' });
      } else if (foundFs.length === 0) {
        entries.push({ ...base, state: 'not-found', ids: [], note: '' });
      } else {
        const seen = foundFs.map((f) => f.label).join(' and ');
        const unseen = fs
          .filter((f) => f.state !== 'found')
          .map((f) => f.label)
          .join(' and ');
        entries.push({
          ...base,
          state: 'partial',
          ids: foundIds,
          note: `${seen} in the source · ${unseen} not in the source`,
        });
      }
    }
  }
  return {
    entries,
    evaluable: entries.filter((e) => e.state !== 'blind').length,
    found: entries.filter((e) => e.state === 'found' || e.state === 'partial').length,
  };
}

/** The plain-words gap summary: deterministic sentences built only from
 *  what the scan actually found or failed to find. Every "missing" is
 *  framed as "not visible in the public source" — the read's real
 *  limit — and no figure appears that is not a count of the findings
 *  themselves. */
export function gapSummary(findings: SignalFinding[], duplicates: string[]): string[] {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const core = findings.filter((f) => f.core && f.kind === 'platform');
  const coreFound = core.filter((f) => f.state === 'found');
  const coreMissing = core.filter((f) => f.state === 'not-found');
  const lines: string[] = [];

  if (coreMissing.length > 0) {
    lines.push(
      `Not visible in the public source: ${coreMissing.map((f) => f.label).join(', ')}. ` +
        'A platform whose pixel is not in the code your visitors download — or only loads somewhere this read cannot reach — ' +
        'optimises your ads on the conversions it can see, and guesses at the rest. ' +
        'Not found in the source is not proof a tag is uninstalled; it is proof the public code does not show it.',
    );
  } else if (coreFound.length > 0) {
    lines.push(
      'Every core ad platform’s pixel shows in the public source — the browser half is in place. ' +
        'What no source read can tell you is whether those events arrive, deduplicate and match real people. ' +
        'That is the server half, and it is where the money leaks.',
    );
  }

  const server = byId.get('server-signals');
  if (server?.state === 'not-found') {
    lines.push(
      'No signs of server-side tracking in the code read. Server events travel server-to-server, so a source read can never prove their absence — ' +
        'but if no Conversions API is running, every conversion your pixels lose to Safari, iOS and ad blockers is a conversion no platform ever sees.',
    );
  } else if (server?.state === 'found') {
    lines.push(
      'There are signs of server-side tracking in the code — signs only. Whether the server events actually arrive, ' +
        'and deduplicate against the browser events instead of double-counting them, is settled inside each platform’s own test tools, not from source.',
    );
  }

  const consentMode = byId.get('consent-mode');
  const consentBanner = byId.get('consent-banner');
  if (consentMode?.state === 'partial') {
    const missing = CONSENT_MODE_KEYS.filter((k) => !consentMode.ids.includes(k));
    lines.push(
      `Consent Mode v2 is only partly configured in the source — missing: ${missing.join(', ')}. ` +
        'Without all four keys the setup is not v2, and for EEA and UK visitors the missing signals can quietly switch off ad personalisation and remarketing.',
    );
  }
  const consentGaps: string[] = [];
  if (consentMode?.state === 'not-found') consentGaps.push('no Consent Mode v2 signals');
  if (consentBanner?.state === 'not-found') consentGaps.push('no known consent banner script');
  if (consentGaps.length > 0) {
    lines.push(
      `Consent looks thin in the source: ${consentGaps.join(' and ')}. ` +
        'For EEA and UK visitors, missing consent signals can quietly switch off ad personalisation and remarketing — ' +
        'and a banner that does not hold tags back before consent is a compliance problem, not just a measurement one.',
    );
  }

  if (byId.get('gtm')?.state === 'not-found') {
    lines.push(
      'No Google Tag Manager container in the source. Tracking is likely hard-coded or injected by a platform app — ' +
        'workable, but harder to audit, change and keep honest.',
    );
  }

  if (duplicates.length > 0) {
    lines.push(
      'And the duplicates flagged above matter more than they look: a conversion counted twice teaches the platform to chase the wrong sales.',
    );
  }

  return lines;
}

export type FunnelLineId = 'capi' | 'analytics' | 'deep-test';

export interface LineRecommendation {
  lineId: FunnelLineId;
  /** One plain sentence saying why this door fits THIS scan. */
  reason: string;
}

/** Which order door the scan points at first. Deterministic, from the
 *  findings only: duplicates or an installed-but-serverless setup is a
 *  CAPI job; missing browser basics is an analytics job; a source that
 *  shows everything leaves only verification, which is the Deep Test. */
export function recommendLine(findings: SignalFinding[], duplicates: string[]): LineRecommendation {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const core = findings.filter((f) => f.core && f.kind === 'platform');
  const coreFound = core.filter((f) => f.state === 'found').length;
  const coreMissing = core.filter((f) => f.state === 'not-found');
  const server = byId.get('server-signals');

  if (duplicates.length > 0) {
    return {
      lineId: 'capi',
      reason:
        'The duplicates in this source are a deduplication problem — the fix is the server-side setup that shares one event_id between browser and server, so each conversion counts once.',
    };
  }
  if (coreFound > 0 && server?.state === 'not-found') {
    return {
      lineId: 'capi',
      reason:
        'Your pixels are installed — the half this scan cannot see any sign of is the server side. Closing that half is exactly the CAPI setup.',
    };
  }
  if (coreMissing.length > 0) {
    return {
      lineId: 'analytics',
      reason: `The basics come first: ${coreMissing.map((f) => f.label).join(', ')} not visible in the source. The analytics and pixel setup installs the foundations properly, platform by platform.`,
    };
  }
  return {
    lineId: 'deep-test',
    reason:
      'Everything a source read can see is in place. What remains is proof — events arriving, deduplicating and matching real people — and that is what the Deep Test verifies inside the platforms’ own test tools.',
  };
}

/** The lead label a Pixel Auditor scan lead carries in its `domain`
 *  field — the estimator's record-label convention (" · "-joined
 *  facts), readable by the console and parseable by the brief:
 *  "{host} · source scan: {found} of {evaluable} checks found · missing: {names}".
 *  Counts are of the scan's own findings (never a score). Missing names
 *  are capped at three plus a "+N more" tail so the label stays a
 *  label, and the whole string is length-capped defensively. */
export function scanLeadLabel(host: string, findings: SignalFinding[]): string {
  const evaluable = findings.filter((f) => f.state !== 'unknown');
  const found = evaluable.filter((f) => f.state === 'found').length;
  const missing = findings.filter((f) => f.state === 'not-found').map((f) => f.label);
  const shown = missing.slice(0, 3);
  const tail = missing.length > shown.length ? ` +${missing.length - shown.length} more` : '';
  const missingPart = missing.length === 0 ? 'none' : shown.join(', ') + tail;
  const label = `${host} · source scan: ${found} of ${evaluable.length} checks found · missing: ${missingPart}`;
  return label.length > 200 ? `${label.slice(0, 197)}…` : label;
}

/** Parse a scan lead label back into its facts (brief + console use).
 *  Returns null for anything that is not a scan label. */
export function parseScanLabel(label: string): { host: string; missing: string } | null {
  const parts = label.split(' · ');
  if (parts.length < 3 || !parts[1].startsWith('source scan:')) return null;
  const missing = parts.slice(2).join(' · ').replace(/^missing: /, '');
  return { host: parts[0], missing };
}
