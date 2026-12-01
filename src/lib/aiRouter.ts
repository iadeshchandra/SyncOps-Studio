/**
 * AI router — the impure half of the multi-provider layer.
 *
 * The Studio Assistant no longer depends on a single Gemini key: eight
 * providers (Gemini, Groq, OpenRouter, OpenAI, Anthropic, DeepSeek,
 * Kimi, and a generic Custom slot for any OpenAI-compatible endpoint)
 * sit behind one complete() call, routed per role with automatic
 * fallback. The
 * pure shapes (requests, parsers, chain resolution) live in
 * lib/aiProviders.ts; this module owns storage and the network.
 *
 * Storage mirrors the API Keys desk exactly: the same owner-only
 * platformConfig/apiKeys document (Firestore rules make it unreadable
 * to anyone but the owner), under an `ai` field beside the desk's
 * `keys` array. The Gemini key the owner already saved in the desk is
 * picked up as the Gemini provider's key until he saves one in the AI
 * section itself. In demo mode the desk's keys live in the browser
 * mirror (as they always have), but the AI blob itself is kept in
 * memory only — router keys are never written to localStorage, and
 * no key is ever logged.
 */

import { firestoreSdk, getDb, isDemoMode } from './firebase';
import {
  DRAFT_SYSTEM_PROMPT,
  generateWithGemini,
  type GeminiContent,
} from './assistant';
import {
  AiProviderError,
  DEFAULT_MODELS,
  DEFAULT_ROUTING,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  buildRequest,
  parseResponse,
  providerErrorMessage,
  resolveChain,
  runChain,
  usageMonthKey,
  type AiCallOpts,
  type AiProviderId,
  type AiResult,
  type AiRole,
  type AiRouting,
} from './aiProviders';

export type {
  AiCallOpts,
  AiProviderId,
  AiResult,
  AiRole,
  AiRouting,
} from './aiProviders';
export {
  AI_ROLES,
  DEFAULT_MODELS,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  usageMonthKey,
} from './aiProviders';

export interface AiConfig {
  keys: Partial<Record<AiProviderId, string>>;
  models: Record<AiProviderId, string>;
  /** Per-provider endpoint base URL — only the Custom slot reads it;
   * the other providers' hosts are fixed in the registry. */
  baseUrls: Partial<Record<AiProviderId, string>>;
  routing: AiRouting;
  usage: Record<string, Partial<Record<AiProviderId, number>>>;
}

interface StoredAiBlob {
  keys?: Partial<Record<AiProviderId, string>>;
  models?: Partial<Record<AiProviderId, string>>;
  baseUrls?: Partial<Record<AiProviderId, string>>;
  routing?: Partial<AiRouting>;
  usage?: Record<string, Partial<Record<AiProviderId, number>>>;
}

interface DeskKey {
  name: string;
  value: string;
  enabled?: boolean;
}

const KEYS_LS = 'syncops_apikeys'; // the API Keys desk's demo-mode mirror

/** Demo mode only: the AI blob lives here, in memory, for the
 * session. Router keys are never persisted to localStorage. */
let demoBlob: StoredAiBlob | null = null;

async function readAiStore(): Promise<{ blob: StoredAiBlob; legacyGemini: string | null }> {
  let deskKeys: DeskKey[] = [];
  let blob: StoredAiBlob = {};
  if (isDemoMode) {
    blob = demoBlob ?? {};
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS_LS) ?? '[]') as unknown;
      if (Array.isArray(raw)) deskKeys = raw as DeskKey[];
    } catch {
      deskKeys = [];
    }
  } else {
    const liveDb = await getDb();
    if (!liveDb) return { blob: {}, legacyGemini: null };
    const { doc, getDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
    const data = snap.data() as { keys?: DeskKey[]; ai?: StoredAiBlob } | undefined;
    deskKeys = data?.keys ?? [];
    blob = data?.ai ?? {};
  }
  const legacy = deskKeys.find(
    (k) => /gemini|assistant/i.test(k.name) && k.enabled !== false && k.value.trim(),
  );
  return { blob, legacyGemini: legacy ? legacy.value.trim() : null };
}

async function writeAiBlob(blob: StoredAiBlob): Promise<void> {
  if (isDemoMode) {
    demoBlob = blob;
    return;
  }
  const liveDb = await getDb();
  if (!liveDb) return;
  const { doc, setDoc } = await firestoreSdk();
  await setDoc(
    doc(liveDb, 'platformConfig', 'apiKeys'),
    { ai: blob, updatedAt: Date.now() },
    { merge: true },
  );
}

function cleanKeys(
  keys: Partial<Record<AiProviderId, string>> | undefined,
): Partial<Record<AiProviderId, string>> {
  const out: Partial<Record<AiProviderId, string>> = {};
  for (const id of PROVIDER_ORDER) {
    const v = keys?.[id]?.trim();
    if (v) out[id] = v;
  }
  return out;
}

function cleanBaseUrls(
  baseUrls: Partial<Record<AiProviderId, string>> | undefined,
): Partial<Record<AiProviderId, string>> {
  const out: Partial<Record<AiProviderId, string>> = {};
  for (const id of PROVIDER_ORDER) {
    const v = baseUrls?.[id]?.trim();
    if (v) out[id] = v;
  }
  return out;
}

/** The full AI configuration with defaults filled: per-provider keys
 * (the desk's existing Gemini key counts until the AI section saves
 * its own), editable models, per-role routing, monthly usage. */
export async function loadAiConfig(): Promise<AiConfig> {
  const { blob, legacyGemini } = await readAiStore();
  const keys = cleanKeys(blob.keys);
  if (!keys.gemini && legacyGemini) keys.gemini = legacyGemini;
  const models = { ...DEFAULT_MODELS };
  for (const id of PROVIDER_ORDER) {
    const m = blob.models?.[id]?.trim();
    if (m) models[id] = m;
  }
  const routing: AiRouting = { ...DEFAULT_ROUTING, ...(blob.routing ?? {}) };
  return {
    keys,
    models,
    baseUrls: cleanBaseUrls(blob.baseUrls),
    routing,
    usage: blob.usage ?? {},
  };
}

export async function saveAiConfig(cfg: AiConfig): Promise<void> {
  await writeAiBlob({
    keys: cleanKeys(cfg.keys),
    models: cfg.models,
    baseUrls: cleanBaseUrls(cfg.baseUrls),
    routing: cfg.routing,
    usage: cfg.usage,
  });
}

/**
 * A provider counts as configured when the router can actually call
 * it: a saved key — and for the Custom slot, also the base URL and
 * the model the owner's endpoint expects (it has no defaults).
 */
export function isProviderConfigured(cfg: AiConfig, id: AiProviderId): boolean {
  if (!cfg.keys[id]?.trim()) return false;
  if (id === 'custom') {
    return !!cfg.baseUrls.custom?.trim() && !!cfg.models.custom?.trim();
  }
  return true;
}

export function configuredProviders(cfg: AiConfig): AiProviderId[] {
  return PROVIDER_ORDER.filter((id) => isProviderConfigured(cfg, id));
}

export function hasAnyProvider(cfg: AiConfig): boolean {
  return configuredProviders(cfg).length > 0;
}

/* ------------------------------ executors ------------------------------ */

async function callProvider(
  cfg: AiConfig,
  id: AiProviderId,
  prompt: string,
  opts: AiCallOpts,
): Promise<{ text: string; model: string }> {
  const key = cfg.keys[id]?.trim();
  if (!key) {
    throw new AiProviderError(id, 0, `No ${PROVIDER_LABELS[id]} key is configured.`);
  }
  const model = cfg.models[id]?.trim() || DEFAULT_MODELS[id];
  const system = opts.system ?? DRAFT_SYSTEM_PROMPT;

  if (id === 'custom') {
    // The Custom slot has no built-in endpoint or model: name what is
    // missing in plain words instead of letting a raw fetch fail.
    if (!cfg.baseUrls.custom?.trim()) {
      throw new AiProviderError(
        id,
        0,
        'The Custom provider has no base URL saved yet — add the endpoint base URL in the API Keys tab (for example https://api.example.com/v1), save, and try again.',
      );
    }
    if (!cfg.models.custom?.trim()) {
      throw new AiProviderError(
        id,
        0,
        'The Custom provider has no model saved yet — type the model name the endpoint expects in the API Keys tab, save, and try again.',
      );
    }
  }

  if (id === 'gemini') {
    // The proven single-key path: per-key model listing + fall-through
    // in lib/assistant. Its errors already carry Google's own words.
    const contents: GeminiContent[] = [
      ...(opts.history ?? []).map((t) => ({
        role: t.role,
        parts: [{ text: t.text }],
      })),
      { role: 'user', parts: [{ text: prompt }] },
    ];
    const { text, model: used } = await generateWithGemini(key, system, contents, {
      temperature: opts.temperature ?? 0.5,
      maxOutputTokens: opts.maxOutputTokens ?? 700,
    });
    return { text, model: used || model };
  }

  const req = buildRequest(id, key, model, prompt, { ...opts, system }, cfg.baseUrls[id]);
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
    });
  } catch {
    throw new AiProviderError(
      id,
      0,
      `Could not reach ${PROVIDER_LABELS[id]} — check the connection and try again.`,
    );
  }
  if (!res.ok) {
    let detail: string | null = null;
    try {
      detail = providerErrorMessage(await res.clone().json());
    } catch {
      /* keep the status as the detail */
    }
    throw new AiProviderError(
      id,
      res.status,
      `${PROVIDER_LABELS[id]} refused the call (HTTP ${res.status}).${detail ? ` It said: ${detail}` : ''}`,
    );
  }
  const json = (await res.json()) as unknown;
  return { text: parseResponse(id, json), model };
}

/** Monthly usage counter — fire-and-forget, failure-silent by design:
 * a counter write must never break (or slow down) an answer. */
async function bumpUsage(id: AiProviderId): Promise<void> {
  try {
    const cfg = await loadAiConfig();
    const month = usageMonthKey();
    const bucket = { ...(cfg.usage[month] ?? {}) };
    bucket[id] = (bucket[id] ?? 0) + 1;
    cfg.usage = { ...cfg.usage, [month]: bucket };
    await saveAiConfig(cfg);
  } catch {
    /* the counter is a nicety, never a blocker */
  }
}

/* ------------------------------ public API ----------------------------- */

/**
 * One AI completion through the role's provider chain: the role's
 * provider → the configured default → the remaining configured
 * providers in registry order. The result names the provider (and
 * model) that actually answered, with any fallback in its label.
 * When the whole chain fails, the error lists each provider's
 * failure on its own line — the provider's own words, verbatim.
 */
export async function complete(
  role: AiRole,
  prompt: string,
  opts: AiCallOpts = {},
): Promise<AiResult> {
  const cfg = await loadAiConfig();
  const chain = resolveChain(cfg.routing, role, configuredProviders(cfg));
  if (!chain.length) {
    throw new Error(
      'No AI provider key is configured — add one in the API Keys tab and the assistant wakes up.',
    );
  }
  const result = await runChain(chain, (id) => callProvider(cfg, id, prompt, opts));
  void bumpUsage(result.provider);
  return result;
}

/** Test ONE provider directly (no chain): the settings card's Test
 * button. Returns the model that answered, or the error verbatim. */
export async function testProvider(
  id: AiProviderId,
): Promise<{ ok: boolean; model?: string; error?: string }> {
  const cfg = await loadAiConfig();
  if (!cfg.keys[id]?.trim()) {
    return { ok: false, error: `No ${PROVIDER_LABELS[id]} key is saved yet.` };
  }
  if (id === 'custom') {
    if (!cfg.baseUrls.custom?.trim()) {
      return {
        ok: false,
        error:
          'No base URL is saved for the Custom provider yet — paste the endpoint base URL (for example https://api.example.com/v1), save, then test.',
      };
    }
    if (!cfg.models.custom?.trim()) {
      return {
        ok: false,
        error:
          'No model is saved for the Custom provider yet — type the model name the endpoint expects, save, then test.',
      };
    }
  }
  try {
    const { text, model } = await callProvider(cfg, id, 'Reply with exactly: OK', {
      temperature: 0,
      // 512, not a handful: thinking models spend part of the budget
      // on thought before any visible text exists — a 16-token test
      // budget starved Gemini into a guaranteed empty answer.
      maxOutputTokens: 512,
    });
    if (!text.trim()) {
      return { ok: false, error: `${PROVIDER_LABELS[id]} answered with an empty reply.` };
    }
    return { ok: true, model };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'The test call failed.',
    };
  }
}
