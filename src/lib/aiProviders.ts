/**
 * AI providers — the PURE half of the multi-provider router.
 *
 * Everything in this module is a deterministic function of its inputs:
 * request builders, response parsers, chain resolution, provenance
 * labels, and the chain-walking loop (its network attempt is injected).
 * No imports, no fetch, no storage — so the whole surface is covered
 * by a standalone node harness. The impure half (key storage, fetch
 * executors, usage counting) lives in lib/aiRouter.ts.
 *
 * Provider shapes:
 *  - gemini: Google's generateContent (x-goog-api-key header).
 *  - groq / openrouter / openai / deepseek / kimi / custom: the OpenAI
 *    chat-completions shape (Bearer key, { model, messages,
 *    temperature, max_tokens }). `custom` is a generic slot for ANY
 *    OpenAI-compatible endpoint — its URL comes from the owner's
 *    saved base URL instead of a hard-coded host.
 *  - anthropic: the Messages API (x-api-key + anthropic-version,
 *    { model, max_tokens, system?, messages }).
 */

export type AiProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'kimi'
  | 'custom';

export type AiRole = 'drafting' | 'planning' | 'screening' | 'quick' | 'assistant';

export interface AiHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface AiCallOpts {
  maxOutputTokens?: number;
  temperature?: number;
  /** System instruction; the router supplies the drafting default
   * when a caller leaves this unset. */
  system?: string;
  history?: AiHistoryTurn[];
}

export interface AiRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface AiResult {
  text: string;
  provider: AiProviderId;
  model: string;
  /** Display provenance, e.g. "Groq" or "Groq (Gemini failed)". */
  label: string;
}

/** Registry order — the final fallback sequence in every chain. New
 * providers append at the end so the original five keep their order. */
export const PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'openai',
  'anthropic',
  'deepseek',
  'kimi',
  'custom',
];

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  gemini: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  deepseek: 'DeepSeek',
  kimi: 'Kimi (Moonshot)',
  custom: 'Custom (OpenAI-compatible)',
};

/** Conservative editable defaults. The Gemini entry mirrors the first
 * preference the single-key assistant already used; the router's
 * Gemini executor still runs the proven per-key model fall-through,
 * so this value is the label of intent, not a hard pin. */
export const DEFAULT_MODELS: Record<AiProviderId, string> = {
  gemini: 'gemini-3.8-flash',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  deepseek: 'deepseek-chat',
  kimi: 'moonshot-v1-8k',
  // No default: the owner types the model their own endpoint expects.
  custom: '',
};

export const AI_ROLES: AiRole[] = ['drafting', 'planning', 'screening', 'quick', 'assistant'];

export type AiRoleTarget = AiProviderId | 'default';

export interface AiRouting {
  /** The provider every role falls back to first; null = registry order. */
  default: AiProviderId | null;
  drafting: AiRoleTarget;
  planning: AiRoleTarget;
  screening: AiRoleTarget;
  quick: AiRoleTarget;
  assistant: AiRoleTarget;
}

export const DEFAULT_ROUTING: AiRouting = {
  default: null,
  drafting: 'default',
  planning: 'default',
  screening: 'default',
  quick: 'default',
  assistant: 'default',
};

export class AiProviderError extends Error {
  provider: AiProviderId;
  status: number;
  constructor(provider: AiProviderId, status: number, message: string) {
    super(message);
    this.provider = provider;
    this.status = status;
  }
}

export class AiChainError extends Error {
  failures: { provider: AiProviderId; message: string }[];
  constructor(failures: { provider: AiProviderId; message: string }[]) {
    super(
      failures
        .map((f) => `${PROVIDER_LABELS[f.provider]}: ${f.message}`)
        .join('\n'),
    );
    this.failures = failures;
  }
}

const DEFAULT_TEMPERATURE = 0.5;
const DEFAULT_MAX_TOKENS = 700;

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function openAiMessages(prompt: string, opts: AiCallOpts): ChatMessage[] {
  const messages: ChatMessage[] = [];
  if (opts.system) messages.push({ role: 'system', content: opts.system });
  for (const t of opts.history ?? []) {
    messages.push({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text });
  }
  messages.push({ role: 'user', content: prompt });
  return messages;
}

/**
 * The chat-completions URL for the generic Custom slot, from the
 * owner's saved base URL. Tolerates a trailing slash, and a base URL
 * that already IS the full endpoint (…/chat/completions) is used
 * as-is. Returns '' for an empty base — the router refuses to call
 * an unconfigured custom endpoint before it ever gets here.
 */
export function customChatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (!base) return '';
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

/**
 * Build the exact HTTP request for one provider call. Pure: the same
 * inputs always produce the same request, so the harness can pin the
 * wire shape of every provider. `baseUrl` is read only by the Custom
 * slot; every other provider's host is fixed.
 */
export function buildRequest(
  id: AiProviderId,
  key: string,
  model: string,
  prompt: string,
  opts: AiCallOpts = {},
  baseUrl?: string,
): AiRequest {
  const temperature = opts.temperature ?? DEFAULT_TEMPERATURE;
  const maxTokens = opts.maxOutputTokens ?? DEFAULT_MAX_TOKENS;
  switch (id) {
    case 'gemini': {
      const contents = [
        ...(opts.history ?? []).map((t) => ({
          role: t.role,
          parts: [{ text: t.text }],
        })),
        { role: 'user', parts: [{ text: prompt }] },
      ];
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: {
          ...(opts.system
            ? { systemInstruction: { parts: [{ text: opts.system }] } }
            : {}),
          contents,
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        },
      };
    }
    case 'groq':
    case 'openrouter':
    case 'openai':
    case 'deepseek':
    case 'kimi':
    case 'custom': {
      const url =
        id === 'groq'
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : id === 'openrouter'
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : id === 'openai'
              ? 'https://api.openai.com/v1/chat/completions'
              : id === 'deepseek'
                ? 'https://api.deepseek.com/chat/completions'
                : id === 'kimi'
                  ? 'https://api.moonshot.ai/v1/chat/completions'
                  : customChatCompletionsUrl(baseUrl ?? '');
      return {
        url,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: {
          model,
          messages: openAiMessages(prompt, opts),
          temperature,
          max_tokens: maxTokens,
        },
      };
    }
    case 'anthropic': {
      const messages = [
        ...(opts.history ?? []).map((t) => ({
          role: t.role === 'model' ? 'assistant' : 'user',
          content: t.text,
        })),
        { role: 'user' as const, content: prompt },
      ];
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: {
          model,
          max_tokens: maxTokens,
          temperature,
          ...(opts.system ? { system: opts.system } : {}),
          messages,
        },
      };
    }
  }
}

/** Extract the answer text from a provider's success payload.
 * Returns '' when the payload carries no text. */
export function parseResponse(id: AiProviderId, json: unknown): string {
  const data = json as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') return '';
  switch (id) {
    case 'gemini': {
      const candidates = data.candidates as
        | { content?: { parts?: { text?: string }[] } }[]
        | undefined;
      return (candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join('')
        .trim();
    }
    case 'groq':
    case 'openrouter':
    case 'openai':
    case 'deepseek':
    case 'kimi':
    case 'custom': {
      const choices = data.choices as
        | { message?: { content?: string } }[]
        | undefined;
      return (choices?.[0]?.message?.content ?? '').trim();
    }
    case 'anthropic': {
      const blocks = data.content as
        | { type?: string; text?: string }[]
        | undefined;
      return (blocks ?? [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('')
        .trim();
    }
  }
}

/** The provider's own error words from a failure payload, when it
 * sent any. All providers use the { error: { message } } shape. */
export function providerErrorMessage(json: unknown): string | null {
  const data = json as { error?: { message?: string } } | null;
  const msg = data?.error?.message;
  return typeof msg === 'string' && msg.trim() ? msg.trim().slice(0, 300) : null;
}

/**
 * Resolve a role's provider chain: the role's own provider first,
 * then the configured default, then every remaining configured
 * provider in registry order. Unconfigured providers never appear.
 */
export function resolveChain(
  routing: AiRouting,
  role: AiRole,
  configured: AiProviderId[],
): AiProviderId[] {
  const has = new Set(configured);
  const chain: AiProviderId[] = [];
  const push = (id: AiProviderId | null | undefined) => {
    if (id && has.has(id) && !chain.includes(id)) chain.push(id);
  };
  const target = routing[role];
  if (target && target !== 'default') push(target);
  push(routing.default);
  for (const id of PROVIDER_ORDER) push(id);
  return chain;
}

/** "Groq" when it answered first try; "Groq (Gemini failed)" when
 * the chain fell back to it. */
export function provenanceLabel(
  winner: AiProviderId,
  failed: AiProviderId[],
): string {
  const label = PROVIDER_LABELS[winner];
  if (!failed.length) return label;
  return `${label} (${failed.map((f) => PROVIDER_LABELS[f]).join(', ')} failed)`;
}

/**
 * Walk a resolved chain with an injected attempt function. The first
 * non-empty answer wins; an empty answer counts as a failure, exactly
 * like a thrown error. When every provider fails, the thrown
 * AiChainError lists each provider's failure on its own line.
 */
export async function runChain(
  chain: AiProviderId[],
  attempt: (id: AiProviderId) => Promise<{ text: string; model: string }>,
): Promise<AiResult> {
  const failures: { provider: AiProviderId; message: string }[] = [];
  for (const id of chain) {
    try {
      const { text, model } = await attempt(id);
      if (!text.trim()) {
        failures.push({
          provider: id,
          message: `${PROVIDER_LABELS[id]} returned an empty answer.`,
        });
        continue;
      }
      return {
        text,
        provider: id,
        model,
        label: provenanceLabel(
          id,
          failures.map((f) => f.provider),
        ),
      };
    } catch (e) {
      failures.push({
        provider: id,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }
  throw new AiChainError(failures);
}

/** Usage counter bucket: 'YYYY-MM' in local time. */
export function usageMonthKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
