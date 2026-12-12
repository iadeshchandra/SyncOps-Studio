import { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Plus, RefreshCw, Send, Sparkles, Trash2, XCircle } from 'lucide-react';
import { firestoreSdk, getDb, isDemoMode } from '../../lib/firebase';
import {
  configuredProviders,
  loadAiConfig,
  saveAiConfig,
  testProvider,
  type AiConfig,
} from '../../lib/aiRouter';
import {
  AI_ROLES,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  usageMonthKey,
  type AiProviderId,
  type AiRole,
  type AiRouting,
} from '../../lib/aiProviders';
import { logAudit } from '../../lib/admin';
import { cx } from '../../lib/format';
import { saveSiteConfig, useSiteConfig } from '../../lib/siteConfig';
import { LEAD_ALERT_EVENT, pingLeadAlert } from '../../lib/leadAlert';
import { getBrevoFormUrl, getBrevoQuoteFormUrl } from '../../lib/siteConfig';

export interface KeyEntry {
  id: string;
  name: string;
  scope: 'client' | 'server';
  value: string;
  enabled: boolean;
  createdAt: number;
  /** Persisted live-test health (Test live button): when the provider was
   * last asked directly, and what it said. Optional — older entries simply
   * have never been live-tested. */
  lastCheckedAt?: number;
  lastCheckOk?: boolean;
  lastCheckNote?: string;
}

const LS_KEY = 'syncops_apikeys';

async function loadKeys(): Promise<KeyEntry[]> {
  const liveDb = await getDb();
  if (isDemoMode || !liveDb) {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') as unknown;
      return Array.isArray(raw) ? (raw as KeyEntry[]) : [];
    } catch {
      return [];
    }
  }
  const { doc, getDoc } = await firestoreSdk();
  const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
  const data = snap.data() as { keys?: KeyEntry[] } | undefined;
  return Array.isArray(data?.keys) ? (data.keys as KeyEntry[]) : [];
}

async function persistKeys(keys: KeyEntry[]): Promise<void> {
  const liveDb = await getDb();
  if (isDemoMode || !liveDb) {
    localStorage.setItem(LS_KEY, JSON.stringify(keys));
    return;
  }
  const { doc, setDoc } = await firestoreSdk();
  await setDoc(doc(liveDb, 'platformConfig', 'apiKeys'), { keys, updatedAt: Date.now() }, { merge: true });
}

/**
 * Client-safe key lookup for future in-app consumers (e.g. live-darshan
 * detection). Returns the value only for enabled, client-scoped keys —
 * server-scoped keys are never exposed through this helper.
 */
export async function getClientApiKey(name: string): Promise<string | null> {
  const keys = await loadKeys();
  const hit = keys.find((k) => k.name === name && k.scope === 'client' && k.enabled);
  return hit ? hit.value : null;
}

const PROVIDER_PRESETS = [
  { label: 'Google Gemini', hint: 'geminiApiKey', note: 'Powers the Studio Assistant in this console (Gemini free tier).' },
  { label: 'Brevo', hint: 'brevoFormUrl', note: 'Public form endpoint for the lead auto-reply — the working slot is the Brevo card below; paste the URL there, not here.' },
  { label: 'Brevo Relay URL', hint: 'brevoRelayUrl', note: 'The Cloudflare Worker relay address for one-tap follow-up sends.' },
  { label: 'Brevo Relay Token', hint: 'brevoRelayToken', note: 'Shared secret the console presents to the relay. SERVER-ONLY — never client-safe.' },
  { label: 'Custom', hint: 'myApiKey', note: 'Any third-party integration.' },
  { label: 'YouTube Data', hint: 'youtubeApiKey', note: 'Enables live-darshan detection on client sites.' },
  { label: 'Meta Graph', hint: 'metaGraphToken', note: 'Server-side Graph API dispatch probes.' },
  { label: 'TikTok Events', hint: 'tiktokEventsToken', note: 'TikTok Events API relay authentication.' },
  { label: 'Google Ads', hint: 'googleAdsToken', note: 'Enhanced Conversions API access.' },
] as const;

function maskValue(v: string): string {
  if (v.length <= 6) return '••••••••';
  return `${v.slice(0, 4)}••••••••${v.slice(-2)}`;
}

/** Keys the console can live-test: those named for Gemini or the Assistant
 * (the same predicate the Studio Assistant uses to find its key). */
function isGeminiKey(k: KeyEntry): boolean {
  return /gemini|assistant/i.test(k.name);
}

/** Documented Gemini free-tier limits — a static reference line, never a
 * usage reading. Date-stamped like the tools data file; live usage lives in
 * Google AI Studio. */
const GEMINI_LIMITS_CHECKED = '30 Nov 2026';
const GEMINI_FREE_TIER =
  '10 requests/min · 250 requests/day · 250,000 tokens/min on Flash models.';

/**
 * The real health check: one minimal call to Google's own API (a 1-item
 * model list — no generation quota spent) with the key in a header. The key
 * goes only to Google, is never logged or displayed, and the verdict is
 * Google's own response, in plain words.
 */
async function probeGeminiKey(value: string): Promise<{ ok: boolean; note: string }> {
  let res: Response;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
      headers: { 'x-goog-api-key': value },
    });
  } catch {
    return { ok: false, note: 'Could not reach Google — a network problem; the key was not judged.' };
  }
  if (res.ok) return { ok: true, note: 'Google accepted the key.' };
  let reason = `HTTP ${res.status}`;
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    if (data.error?.message) reason = data.error.message.slice(0, 140);
  } catch {
    /* keep the status as the reason */
  }
  if (res.status === 429) return { ok: false, note: `Free-tier quota reached — ${reason}` };
  return { ok: false, note: reason };
}


function LeadAlertCard() {
  const { config } = useSiteConfig();
  const savedKey = (config.leadAlertKey ?? '').trim();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (value: string) => {
    setBusy(true);
    try {
      await saveSiteConfig({ leadAlertKey: value });
      setDraft('');
      setNote(
        value
          ? 'Saved. From the next new lead on, your phone gets the alert (the IFTTT applet must be live).'
          : 'Lead alerts are off — the key was removed.',
      );
    } catch {
      setNote('Could not save just now — check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const test = () => {
    pingLeadAlert('Test alert', 'console-test', 'Sent from the API Keys desk');
    setNote('Test ping sent. If the applet is live, your phone buzzes within a minute or so.');
  };

  return (
    <section className="glass rounded-lg p-5">
      <div className="flex items-start gap-3">
        <span className="icon-chip">
          <BellRing className="h-4 w-4" />
        </span>
        <div>
          <h3 className="h-display text-base">Lead alerts to your phone — IFTTT</h3>
          <p className="mt-1 text-sm text-slate-400">
            When a new lead lands (homepage auditor or Tracking Checker), the visitor's browser
            pings IFTTT and the IFTTT app notifies your phone. That is why this one key lives in
            the site's <em>public</em> config instead of the owner-only desk above: anonymous
            visitors' browsers must be able to send the ping. Anyone who digs the key out can
            only spam you with fake lead alerts — it opens nothing else, and no client email is
            ever sent to IFTTT. Rotate it any time: paste a new key here and update the applet.
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block">
          <span className="telemetry">IFTTT WEBHOOKS KEY</span>
          <input
            className="input-dark mt-1.5"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={savedKey ? 'Key saved — paste a new one to rotate' : 'Paste your IFTTT Webhooks key'}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !draft.trim()} onClick={() => void save(draft.trim())}>
            {busy ? 'Saving…' : 'Save key'}
          </button>
          <button className="btn-ghost" disabled={!savedKey} onClick={test}>
            Send test ping
          </button>
          {savedKey && (
            <button className="btn-ghost" disabled={busy} onClick={() => void save('')}>
              Remove
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Status: {savedKey ? 'a key is saved — alerts are armed.' : 'no key saved — alerts are off.'}{' '}
        Applet event name (enter it exactly in IFTTT):{' '}
        <span className="font-mono text-cyan-300">{LEAD_ALERT_EVENT}</span>
      </p>
      {note && <p className="mt-2 text-sm text-emerald-300">{note}</p>}
    </section>
  );
}


function BrevoCard() {
  const { config } = useSiteConfig();
  const savedUrl = (config.brevoFormUrl ?? '').trim();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (value: string) => {
    setBusy(true);
    try {
      await saveSiteConfig({ brevoFormUrl: value });
      setDraft('');
      setNote(
        value
          ? 'Saved. From the next new lead on, Brevo also gets the lead and sends the acknowledgment.'
          : 'Auto-reply is off — the endpoint was removed.',
      );
    } catch {
      setNote('Could not save just now — check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass rounded-lg p-5">
      <div className="flex items-start gap-3">
        <span className="icon-chip">
          <Send className="h-4 w-4" />
        </span>
        <div>
          <h3 className="h-display text-base">Lead auto-reply — Brevo</h3>
          <p className="mt-1 text-sm text-slate-400">
            Every saved lead is also posted to Brevo's public form endpoint, and an automation
            replies within seconds: "your full report is being prepared — by hand." The endpoint
            is the form's own action URL (Contacts → Forms → Embed) — public by Brevo's design,
            and it can only subscribe contacts to the leads list. The acknowledgment never claims
            the report is attached or sent — the report itself still goes from this console, and
            the lead's "Report sent" mark stays the truth. There is no test button on purpose: a
            test would subscribe a fake address to your list. The proof leads Muse sends after
            setup are the test.
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block">
          <span className="telemetry">BREVO FORM ENDPOINT URL</span>
          <input
            className="input-dark mt-1.5"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={savedUrl ? 'Endpoint saved — paste a new one to rotate' : 'https://….sibforms.com/serve/…'}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !draft.trim()} onClick={() => void save(draft.trim())}>
            {busy ? 'Saving…' : 'Save endpoint'}
          </button>
          {savedUrl && (
            <button className="btn-ghost" disabled={busy} onClick={() => void save('')}>
              Remove
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Status: {savedUrl ? 'an endpoint is saved — auto-reply armed.' : 'no endpoint saved — auto-reply off.'}
        {savedUrl ? <> Active endpoint: <span className="font-mono text-cyan-300">{getBrevoFormUrl().slice(0, 72)}…</span></> : null}
      </p>
      {note && <p className="mt-2 text-sm text-emerald-300">{note}</p>}
    </section>
  );
}

function BrevoQuoteCard() {
  const { config } = useSiteConfig();
  const savedUrl = (config.brevoQuoteFormUrl ?? '').trim();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (value: string) => {
    setBusy(true);
    try {
      await saveSiteConfig({ brevoQuoteFormUrl: value });
      setDraft('');
      setNote(
        value
          ? 'Saved. From the next quote request on, the requester is also stored on the quote list in Brevo — no email is sent to them by this.'
          : 'Quote-list mirror is off — the endpoint was removed. Quote leads stay in the console only.',
      );
    } catch {
      setNote('Could not save just now — check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass rounded-lg p-5">
      <div className="flex items-start gap-3">
        <span className="icon-chip">
          <Send className="h-4 w-4" />
        </span>
        <div>
          <h3 className="h-display text-base">Quote requests — Brevo list (no auto-reply)</h3>
          <p className="mt-1 text-sm text-slate-400">
            Quote requesters are the studio's hottest leads, but they must never land on the
            list above: its automation answers "your full report is being prepared", and a
            quote requester asked for a price, not a report. So quote requests post to a{' '}
            <strong className="text-slate-200">separate Brevo list with no automation attached</strong> —
            storage only, so the leads exist in Brevo too; their reply still comes from the
            brief, by your tap. To set it up in Brevo: create a new list (e.g. "Quote
            Requests"), build a subscription form on it with EMAIL, SOURCE and DOMAIN fields,
            attach <strong className="text-slate-200">no automation</strong>, and paste that
            form's action URL here. Until an endpoint is saved here, quote leads stay in this
            console only — silently, by design.
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block">
          <span className="telemetry">BREVO QUOTE FORM ENDPOINT URL</span>
          <input
            className="input-dark mt-1.5"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={savedUrl ? 'Endpoint saved — paste a new one to rotate' : 'https://….sibforms.com/serve/…'}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy || !draft.trim()} onClick={() => void save(draft.trim())}>
            {busy ? 'Saving…' : 'Save endpoint'}
          </button>
          {savedUrl && (
            <button className="btn-ghost" disabled={busy} onClick={() => void save('')}>
              Remove
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-400">
        Status: {savedUrl ? 'an endpoint is saved — quote leads are mirrored to the quote list.' : 'no endpoint saved — quote leads stay console-only.'}
        {savedUrl ? <> Active endpoint: <span className="font-mono text-cyan-300">{getBrevoQuoteFormUrl().slice(0, 72)}…</span></> : null}
      </p>
      {note && <p className="mt-2 text-sm text-emerald-300">{note}</p>}
    </section>
  );
}

const AI_ROLE_LABELS: Record<AiRole, string> = {
  drafting: 'Drafting — article drafts, polish pass, SEO kits',
  planning: 'Planning — the weekly content plan',
  screening: 'Screening — comment classification and reply drafts',
  quick: 'Quick help — titles, meta, keyphrases, evidence suggestions',
  assistant: 'Assistant — the Studio Assistant chat',
};

/**
 * AI providers — the multi-provider router's desk (lib/aiRouter).
 * Eight providers, one per row: a write-only key field (the saved key
 * is never rendered back — the field only reports that one exists),
 * an editable model, a live Test that asks that provider alone, and
 * per-role routing under it. The Custom row adds a base-URL field —
 * it is the generic slot for any OpenAI-compatible endpoint, so it
 * only counts as configured once key, base URL and model are all
 * saved. Everything persists into the same owner-only apiKeys
 * document, under its `ai` field; the Gemini key saved in the generic
 * desk below already counts as the Gemini key here until a dedicated
 * one is saved.
 */
function AiProvidersCard() {
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<AiProviderId, string>>>({});
  const [modelDrafts, setModelDrafts] = useState<Partial<Record<AiProviderId, string>>>({});
  const [baseUrlDrafts, setBaseUrlDrafts] = useState<Partial<Record<AiProviderId, string>>>({});
  const [testing, setTesting] = useState<AiProviderId | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<AiProviderId, { ok: boolean; message: string }>>
  >({});
  const [saving, setSaving] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Two-step key removal (2026-12-12 safety batch): deleting a saved
  // provider key was one click; the key itself is unrecoverable.
  const [armedRemoveProvider, setArmedRemoveProvider] = useState<AiProviderId | null>(null);

  const refresh = useCallback(async () => {
    const c = await loadAiConfig();
    setCfg(c);
    setModelDrafts({ ...c.models });
    setBaseUrlDrafts({ ...c.baseUrls });
  }, []);

  useEffect(() => {
    void refresh().catch(() => setCfg(null));
  }, [refresh]);

  if (!cfg) {
    return (
      <section className="glass rounded-lg p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading AI providers…
        </div>
      </section>
    );
  }

  const configured = configuredProviders(cfg);
  const month = usageMonthKey();
  const usageParts = PROVIDER_ORDER.filter(
    (id) => (cfg.usage[month]?.[id] ?? 0) > 0,
  ).map((id) => `${PROVIDER_LABELS[id]} ${cfg.usage[month]?.[id]}`);

  const saveProvider = async (id: AiProviderId) => {
    setSaving(id);
    setNote('');
    try {
      const next: AiConfig = {
        ...cfg,
        keys: { ...cfg.keys },
        models: { ...cfg.models },
        baseUrls: { ...cfg.baseUrls },
      };
      const typed = (keyDrafts[id] ?? '').trim();
      if (typed) next.keys[id] = typed;
      const model = (modelDrafts[id] ?? '').trim();
      if (model) next.models[id] = model;
      if (id === 'custom') {
        const baseUrl = (baseUrlDrafts[id] ?? '').trim();
        if (baseUrl) next.baseUrls[id] = baseUrl;
        else delete next.baseUrls[id];
      }
      await saveAiConfig(next);
      await logAudit('ai.provider.save', PROVIDER_LABELS[id]);
      setKeyDrafts((d) => ({ ...d, [id]: '' }));
      setNote(`${PROVIDER_LABELS[id]} saved.`);
      await refresh();
    } catch {
      setNote('Could not save just now — check the connection and try again.');
    } finally {
      setSaving(null);
    }
  };

  const removeProvider = async (id: AiProviderId) => {
    setSaving(id);
    setNote('');
    try {
      const next: AiConfig = { ...cfg, keys: { ...cfg.keys } };
      delete next.keys[id];
      await saveAiConfig(next);
      await logAudit('ai.provider.remove', PROVIDER_LABELS[id]);
      setKeyDrafts((d) => ({ ...d, [id]: '' }));
      setTestResults((r) => ({ ...r, [id]: undefined }));
      setNote(`${PROVIDER_LABELS[id]} key removed.`);
      await refresh();
    } catch {
      setNote('Could not save just now — check the connection and try again.');
    } finally {
      setSaving(null);
    }
  };

  const runTest = async (id: AiProviderId) => {
    setTesting(id);
    const r = await testProvider(id);
    setTestResults((prev) => ({
      ...prev,
      [id]: r.ok
        ? { ok: true, message: `✓ Answered — model ${r.model}.` }
        : { ok: false, message: r.error ?? 'The test call failed.' },
    }));
    setTesting(null);
  };

  const saveRouting = async (patch: Partial<AiRouting>) => {
    const next: AiConfig = { ...cfg, routing: { ...cfg.routing, ...patch } };
    setCfg(next);
    try {
      await saveAiConfig(next);
      await logAudit('ai.routing', JSON.stringify(patch));
    } catch {
      setNote('Routing could not be saved — check the connection and try again.');
      void refresh();
    }
  };

  return (
    <section className="glass rounded-lg p-5">
      <div className="flex items-start gap-3">
        <span className="icon-chip">
          <Sparkles className="h-4 w-4" />
        </span>
        <div>
          <h3 className="h-display text-base">AI providers — the Studio Assistant&rsquo;s brains</h3>
          <p className="mt-1 text-sm text-slate-400">
            Every AI surface in this console — drafting, planning, comment screening, the
            assistant chat — calls the router, not one provider. Each role tries its chosen
            provider first, then the default, then the rest, and every answer names the
            provider that actually produced it. Free tiers first: Gemini, Groq and
            OpenRouter&rsquo;s free models cost nothing; OpenAI, Anthropic, DeepSeek and
            Kimi (Moonshot) are paid and stay dark until you save their keys — and the
            Custom slot at the end takes any other OpenAI-compatible API by base URL.
            Keys live in this same owner-only document
            and are never shown back — a saved key only reports that it exists.
            {isDemoMode && ' Demo mode: AI settings are kept for this session only.'}
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-5">
        {PROVIDER_ORDER.map((id) => {
          const saved = !!cfg.keys[id];
          const result = testResults[id];
          return (
            <div key={id} className="border-t border-slate-800/80 pt-4 first:border-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-100">{PROVIDER_LABELS[id]}</p>
                {saved ? (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> Saved ✓
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">No key saved</span>
                )}
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label-dark">API key</span>
                  <input
                    type="password"
                    className="input-dark font-mono text-sm"
                    placeholder={saved ? 'Key saved — paste a new one to replace it' : `Paste the ${PROVIDER_LABELS[id]} key`}
                    value={keyDrafts[id] ?? ''}
                    onChange={(e) => setKeyDrafts((d) => ({ ...d, [id]: e.target.value }))}
                    autoComplete="off"
                  />
                </label>
                <label className="block">
                  <span className="label-dark">Model</span>
                  <input
                    className="input-dark font-mono text-sm"
                    placeholder={id === 'custom' ? 'The model name this endpoint expects' : undefined}
                    value={modelDrafts[id] ?? ''}
                    onChange={(e) => setModelDrafts((d) => ({ ...d, [id]: e.target.value }))}
                    autoComplete="off"
                  />
                </label>
              </div>
              {id === 'custom' && (
                <div className="mt-3">
                  <label className="block">
                    <span className="label-dark">Base URL</span>
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="https://api.example.com/v1"
                      value={baseUrlDrafts[id] ?? ''}
                      onChange={(e) => setBaseUrlDrafts((d) => ({ ...d, [id]: e.target.value }))}
                      autoComplete="off"
                    />
                  </label>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    One slot for any OpenAI-compatible API — Mistral, xAI Grok, Together,
                    Perplexity, or your own server. Paste the base URL and the router appends
                    /chat/completions; a pasted URL already ending in /chat/completions is
                    used as-is.
                  </p>
                  {saved && !configured.includes('custom') && (
                    <p className="mt-1 text-xs text-amber-300">
                      Key saved — Custom joins the rotation once a base URL and a model are
                      saved too.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  className="btn-primary !px-3 !py-1.5 text-xs"
                  disabled={saving === id}
                  onClick={() => void saveProvider(id)}
                >
                  {saving === id ? 'Saving…' : 'Save'}
                </button>
                <button
                  className="btn-ghost !px-3 !py-1.5 text-xs"
                  disabled={!saved || testing === id}
                  onClick={() => void runTest(id)}
                >
                  {testing === id ? 'Testing…' : 'Test'}
                </button>
                {saved &&
                  (armedRemoveProvider === id ? (
                    <>
                      <span className="text-xs text-amber-200">Remove this key for good?</span>
                      <button
                        className="btn-ghost !px-3 !py-1.5 text-xs !text-rose-300"
                        disabled={saving === id}
                        onClick={() => {
                          setArmedRemoveProvider(null);
                          void removeProvider(id);
                        }}
                      >
                        Yes — remove
                      </button>
                      <button
                        className="btn-ghost !px-3 !py-1.5 text-xs"
                        disabled={saving === id}
                        onClick={() => setArmedRemoveProvider(null)}
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      disabled={saving === id}
                      onClick={() => setArmedRemoveProvider(id)}
                    >
                      Remove key
                    </button>
                  ))}
                {result && (
                  <span className={cx('text-xs', result.ok ? 'text-emerald-400' : 'text-rose-400')}>
                    {result.message}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 border-t border-slate-800/80 pt-4">
        <p className="text-sm font-semibold text-slate-100">Routing</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          A role with no provider of its own uses the default; a provider with no saved key
          is always skipped.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="label-dark">Default provider</span>
            <select
              className="input-dark"
              value={cfg.routing.default ?? ''}
              onChange={(e) =>
                void saveRouting({
                  default: (e.target.value || null) as AiProviderId | null,
                })
              }
            >
              <option value="">First available</option>
              {configured.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_LABELS[id]}
                </option>
              ))}
            </select>
          </label>
          {AI_ROLES.map((role) => (
            <label key={role} className="block">
              <span className="label-dark">{AI_ROLE_LABELS[role]}</span>
              <select
                className="input-dark"
                value={cfg.routing[role]}
                onChange={(e) =>
                  void saveRouting({
                    [role]: e.target.value as AiRouting[AiRole],
                  })
                }
              >
                <option value="default">Use default</option>
                {configured.map((id) => (
                  <option key={id} value={id}>
                    {PROVIDER_LABELS[id]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {usageParts.length > 0 && (
          <p className="mt-4 text-xs text-slate-400">
            This month: {usageParts.join(' · ')}
          </p>
        )}
        {note && <p className="mt-3 text-sm text-emerald-300">{note}</p>}
      </div>
    </section>
  );
}

export default function ApiKeysTab() {
  const [keys, setKeys] = useState<KeyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [scope, setScope] = useState<'client' | 'server'>('client');
  const [preset, setPreset] = useState<string>(PROVIDER_PRESETS[0].label);
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setKeys(await loadKeys());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = async (next: KeyEntry[], auditAction: string, auditDetail: string) => {
    setBusy(true);
    try {
      await persistKeys(next);
      setKeys(next);
      await logAudit(auditAction, auditDetail);
    } finally {
      setBusy(false);
    }
  };

  const addKey = async () => {
    setFormError(null);
    const n = name.trim() || PROVIDER_PRESETS.find((p) => p.label === preset)?.hint || 'apiKey';
    if (!value.trim()) {
      setFormError('Key value is required.');
      return;
    }
    if (keys.some((k) => k.name === n)) {
      setFormError('A key with this name already exists.');
      return;
    }
    const entry: KeyEntry = {
      id: `key-${Date.now()}`,
      name: n,
      scope,
      value: value.trim(),
      enabled: true,
      createdAt: Date.now(),
    };
    await save([...keys, entry], 'apikeys.add', `${n} (${scope})`);
    setName('');
    setValue('');
  };

  const toggleEnabled = (k: KeyEntry) =>
    save(
      keys.map((x) => (x.id === k.id ? { ...x, enabled: !x.enabled } : x)),
      k.enabled ? 'apikeys.disable' : 'apikeys.enable',
      k.name,
    );

  const deleteKey = (k: KeyEntry) => {
    setConfirmDelete(null);
    void save(
      keys.filter((x) => x.id !== k.id),
      'apikeys.delete',
      k.name,
    );
  };

  /** Read-only probe — validates format locally, never transmits the key. */
  const testKey = (k: KeyEntry) => {
    if (!k.enabled) {
      setTestResults((r) => ({ ...r, [k.id]: { ok: false, message: 'Key is disabled — enable it first.' } }));
      return;
    }
    const min = k.scope === 'client' ? 8 : 12;
    if (!k.value) {
      setTestResults((r) => ({ ...r, [k.id]: { ok: false, message: 'Empty value — nothing stored.' } }));
    } else if (k.value.length < min) {
      setTestResults((r) => ({
        ...r,
        [k.id]: { ok: false, message: `Too short — expected at least ${min} characters.` },
      }));
    } else {
      setTestResults((r) => ({
        ...r,
        [k.id]: {
          ok: true,
          message:
            'Format looks right — local check only; this does not verify the key with its provider.',
        },
      }));
    }
  };

  const [liveTesting, setLiveTesting] = useState<string | null>(null);

  /** Ask the provider directly, then persist the verdict on the entry. */
  const testLive = async (k: KeyEntry) => {
    if (!k.enabled) {
      setTestResults((r) => ({ ...r, [k.id]: { ok: false, message: 'Key is disabled — enable it first.' } }));
      return;
    }
    setLiveTesting(k.id);
    try {
      const r = await probeGeminiKey(k.value);
      const checked: KeyEntry = {
        ...k,
        lastCheckedAt: Date.now(),
        lastCheckOk: r.ok,
        lastCheckNote: r.note,
      };
      await save(
        keys.map((x) => (x.id === k.id ? checked : x)),
        'apikeys.healthcheck',
        `${k.name} — ${r.ok ? 'working' : 'rejected'}`,
      );
      setTestResults((prev) => ({
        ...prev,
        [k.id]: {
          ok: r.ok,
          message: r.ok
            ? 'Live test passed — Google accepted this key just now.'
            : `Live test failed — ${r.note}`,
        },
      }));
    } finally {
      setLiveTesting(null);
    }
  };

  /** Persisted health + the documented-limits line, shared by both layouts. */
  const renderHealth = (k: KeyEntry) => (
    <div className="mt-2 space-y-1 text-xs">
      {k.lastCheckedAt ? (
        <p className={cx('flex items-center gap-1', k.lastCheckOk ? 'text-emerald-400' : 'text-rose-400')}>
          {k.lastCheckOk ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
          Last checked{' '}
          {new Date(k.lastCheckedAt).toLocaleString('en-GB', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}{' '}
          — {k.lastCheckOk ? 'working' : `rejected: ${k.lastCheckNote ?? 'the provider refused the key'}`}
        </p>
      ) : isGeminiKey(k) ? (
        <p className="text-slate-500">Not live-tested yet — “Test live” asks Google directly.</p>
      ) : (
        <p className="text-slate-500">No live test for this provider — format check only.</p>
      )}
      {isGeminiKey(k) && (
        <p className="leading-relaxed text-slate-500">
          Free tier (documented, checked {GEMINI_LIMITS_CHECKED}): {GEMINI_FREE_TIER} Live usage:{' '}
          <a
            href="https://aistudio.google.com"
            target="_blank"
            rel="noreferrer"
            className="text-slate-300 underline decoration-slate-600 underline-offset-2 transition-colors hover:text-emerald-300"
          >
            aistudio.google.com
          </a>
        </p>
      )}
    </div>
  );

  const presetNote = PROVIDER_PRESETS.find((p) => p.label === preset)?.note;

  return (
    <div className="space-y-6">
      <div className="glass-strong rounded-lg p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-display text-lg">API keys</h2>
            <p className="mt-1 text-sm text-slate-400">
              Owner-only document — never exposed to clients. Client-safe keys are readable via{' '}
              <span className="font-mono text-xs text-cyan-400">getClientApiKey()</span>; server-only keys stay
              in this console.
            </p>
          </div>
          <button className="btn-ghost" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} /> Refresh
          </button>
        </div>
      </div>

      <AiProvidersCard />

      <LeadAlertCard />

      <BrevoCard />

      <BrevoQuoteCard />

      {/* Key table */}
      <section className="glass overflow-hidden rounded-lg">
        <div className="grid gap-3 md:hidden">
          {loading ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-10 text-center text-slate-500">
              <Loader2 className="mx-auto h-5 w-5 animate-spin" />
            </div>
          ) : keys.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-10 text-center">
              <KeyRound className="mx-auto h-6 w-6 text-slate-600" />
              <p className="mt-2 text-sm text-slate-400">No keys yet. Add the first one below.</p>
            </div>
          ) : (
            keys.map((k) => (
              <div key={k.id} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="break-all font-mono text-xs font-semibold text-slate-200">{k.name}</p>
                  <span
                    className={cx(
                      'inline-flex shrink-0 items-center rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider',
                      k.scope === 'client'
                        ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-400'
                        : 'border-rose-800/60 bg-rose-950/60 text-rose-400',
                    )}
                  >
                    {k.scope === 'client' ? 'client-safe' : 'server-only'}
                  </span>
                </div>
                <button
                  className="group mt-2 inline-flex max-w-full items-center gap-2 font-mono text-xs text-slate-300"
                  onClick={() => setRevealed((r) => ({ ...r, [k.id]: !r[k.id] }))}
                  title={revealed[k.id] ? 'Mask value' : 'Reveal value'}
                >
                  <span className={cx('break-all text-left', !k.enabled && 'line-through opacity-50')}>
                    {revealed[k.id] ? k.value : maskValue(k.value)}
                  </span>
                  {revealed[k.id] ? (
                    <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-slate-300" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 shrink-0 text-slate-500 group-hover:text-slate-300" />
                  )}
                </button>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  <span className="telemetry">
                    {new Date(k.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                  <span className={cx('telemetry', k.enabled ? 'text-emerald-400' : 'text-slate-500')}>
                    {k.enabled ? '● enabled' : '○ disabled'}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-300"
                    onClick={() => testKey(k)}
                  >
                    Check format
                  </button>
                  {isGeminiKey(k) && (
                    <button
                      className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50"
                      onClick={() => void testLive(k)}
                      disabled={liveTesting === k.id || busy}
                    >
                      {liveTesting === k.id ? 'Testing…' : 'Test live'}
                    </button>
                  )}
                  <button
                    className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-amber-500/60 hover:text-amber-300"
                    onClick={() => void toggleEnabled(k)}
                    disabled={busy}
                  >
                    {k.enabled ? 'Disable' : 'Enable'}
                  </button>
                  {confirmDelete === k.id ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        className="rounded border border-rose-700 bg-rose-950/60 px-2.5 py-1 text-xs font-bold text-rose-300"
                        onClick={() => deleteKey(k)}
                      >
                        Confirm
                      </button>
                      <button
                        className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-400"
                        onClick={() => setConfirmDelete(null)}
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      className="rounded border border-slate-700 p-1.5 text-slate-400 transition-colors hover:border-rose-700 hover:text-rose-300"
                      onClick={() => setConfirmDelete(k.id)}
                      aria-label={`Delete ${k.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {testResults[k.id] && (
                  <p
                    className={cx(
                      'mt-2 flex items-center gap-1 text-xs',
                      testResults[k.id].ok ? 'text-emerald-400' : 'text-rose-400',
                    )}
                  >
                    {testResults[k.id].ok ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <XCircle className="h-3 w-3" />
                    )}
                    {testResults[k.id].message}
                  </p>
                )}
                {renderHealth(k)}
              </div>
            ))
          )}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800">
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Name</th>
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Scope</th>
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Value</th>
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Created</th>
                <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Status</th>
                <th className="px-4 py-3 text-right font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center">
                    <KeyRound className="mx-auto h-6 w-6 text-slate-600" />
                    <p className="mt-2 text-sm text-slate-400">No keys yet. Add the first one below.</p>
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-3 font-mono text-xs text-slate-200">{k.name}</td>
                    <td className="px-4 py-3">
                      <span
                        className={cx(
                          'inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider',
                          k.scope === 'client'
                            ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-400'
                            : 'border-rose-800/60 bg-rose-950/60 text-rose-400',
                        )}
                      >
                        {k.scope === 'client' ? 'client-safe' : 'server-only'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        className="group inline-flex items-center gap-2 font-mono text-xs text-slate-300"
                        onClick={() => setRevealed((r) => ({ ...r, [k.id]: !r[k.id] }))}
                        title={revealed[k.id] ? 'Mask value' : 'Reveal value'}
                      >
                        <span className={cx(!k.enabled && 'line-through opacity-50')}>
                          {revealed[k.id] ? k.value : maskValue(k.value)}
                        </span>
                        {revealed[k.id] ? (
                          <EyeOff className="h-3.5 w-3.5 text-slate-500 group-hover:text-slate-300" />
                        ) : (
                          <Eye className="h-3.5 w-3.5 text-slate-500 group-hover:text-slate-300" />
                        )}
                      </button>
                    </td>
                    <td className="telemetry px-4 py-3">
                      {new Date(k.createdAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                    <td className="px-4 py-3">
                      <span className={cx('telemetry', k.enabled ? 'text-emerald-400' : 'text-slate-500')}>
                        {k.enabled ? '● enabled' : '○ disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-300"
                          onClick={() => testKey(k)}
                        >
                          Check format
                        </button>
                        {isGeminiKey(k) && (
                          <button
                            className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-50"
                            onClick={() => void testLive(k)}
                            disabled={liveTesting === k.id || busy}
                          >
                            {liveTesting === k.id ? 'Testing…' : 'Test live'}
                          </button>
                        )}
                        <button
                          className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-amber-500/60 hover:text-amber-300"
                          onClick={() => void toggleEnabled(k)}
                          disabled={busy}
                        >
                          {k.enabled ? 'Disable' : 'Enable'}
                        </button>
                        {confirmDelete === k.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              className="rounded border border-rose-700 bg-rose-950/60 px-2.5 py-1 text-xs font-bold text-rose-300"
                              onClick={() => deleteKey(k)}
                            >
                              Confirm
                            </button>
                            <button
                              className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-400"
                              onClick={() => setConfirmDelete(null)}
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            className="rounded border border-slate-700 p-1.5 text-slate-400 transition-colors hover:border-rose-700 hover:text-rose-300"
                            onClick={() => setConfirmDelete(k.id)}
                            aria-label={`Delete ${k.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      {testResults[k.id] && (
                        <p
                          className={cx(
                            'mt-1.5 flex items-center gap-1 text-right text-xs',
                            testResults[k.id].ok ? 'text-emerald-400' : 'text-rose-400',
                          )}
                        >
                          {testResults[k.id].ok ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <XCircle className="h-3 w-3" />
                          )}
                          {testResults[k.id].message}
                        </p>
                      )}
                      {renderHealth(k)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add form */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Add key</h3>
        <p className="mt-1 text-sm text-slate-400">
          {isDemoMode
            ? 'Demo mode — keys are stored in this browser only.'
            : 'Live mode — keys are stored in the owner-only platformConfig/apiKeys document.'}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label-dark">Provider preset</span>
            <select className="input-dark" value={preset} onChange={(e) => setPreset(e.target.value)}>
              {PROVIDER_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label-dark">Key name</span>
            <input
              className="input-dark font-mono text-sm"
              placeholder={PROVIDER_PRESETS.find((p) => p.label === preset)?.hint}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block">
            <span className="label-dark">Key value</span>
            <input
              type="password"
              className="input-dark font-mono text-sm"
              placeholder="Paste the secret — it is masked everywhere else"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="block">
            <span className="label-dark">Scope</span>
            <select
              className="input-dark"
              value={scope}
              onChange={(e) => setScope(e.target.value as 'client' | 'server')}
            >
              <option value="client">client-safe — readable by the app at runtime</option>
              <option value="server">server-only — console use only, never shipped to clients</option>
            </select>
          </label>
        </div>
        {presetNote && <p className="mt-3 text-xs text-slate-400">{presetNote}</p>}
        {formError && <p className="mt-3 text-sm text-rose-400">{formError}</p>}
        <button className="btn-primary mt-4" onClick={() => void addKey()} disabled={busy}>
          <Plus className="h-4 w-4" /> Save key
        </button>
      </section>
    </div>
  );
}
