import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play, Wrench } from 'lucide-react';
import { useAllTools } from '../lib/tools';
import { displayPrice, packagePriceUsd } from '../data/services';
import { usePublicServiceLines } from '../lib/siteConfig';
import { isValidYoutubeId } from '../lib/articles';

/**
 * Article body format v2 — the ONE renderer for field-note bodies,
 * shared by the public note page and the console's live preview.
 *
 * Format (plain text, no HTML anywhere):
 *   - Blank line separates blocks.
 *   - A short line in ALL CAPS renders as a section heading (the v1
 *     convention), sentence-cased with known acronyms preserved.
 *   - A line starting '## ' also renders as a section heading, as typed.
 *   - Consecutive lines starting '- ' render as a bullet list.
 *   - Inline links: [label](/internal/path) or [label](https://…) —
 *     anything else (non-https external, protocol-relative, bare text)
 *     renders as plain text, untouched.
 *   - A line containing only [video: YOUTUBE_ID] renders a tap-to-play
 *     YouTube embed (thumbnail facade, youtube-nocookie iframe on tap).
 *   - A line containing only [cta: SERVICE_LINE_ID] renders a card for
 *     that service line from the public service book; unknown id → nothing.
 *   - A line containing only [tool: TOOL_SLUG] renders a card linking to
 *     that free tool; unknown slug → nothing. Console tool visibility
 *     applies (Tools tab): a hidden tool's card renders nothing and an
 *     inline link to it degrades to plain label text; a coming-soon
 *     tool's card shows unlinked with a Coming soon label, exactly as
 *     on the tools hub, and its inline links degrade the same way.
 *
 * Backward compatibility: v1 bodies (paragraphs + ALL-CAPS headings)
 * parse into exactly the same blocks as the original renderer.
 */

/* ------------------------------ headings ------------------------------ */

/** Acronyms that stay uppercase when an ALL-CAPS heading is sentence-cased. */
const HEADING_ACRONYMS = new Set([
  'EMQ', 'ROAS', 'CAPI', 'GA4', 'GTM', 'UET', 'API', 'URL', 'SEO', 'ID',
  'CRM', 'PHP', 'SQL', 'RLS',
]);

/** The v1 heading test: a short block written entirely in ALL CAPS. */
export function isCapsHeading(block: string): boolean {
  const t = block.trim();
  return t.length > 0 && t.length <= 90 && /[A-Z]/.test(t) && t === t.toUpperCase();
}

/**
 * Sentence-case an ALL-CAPS heading: first character as-is, the rest
 * lowercased — except words in HEADING_ACRONYMS, which stay uppercase
 * ("WHAT EMQ ACTUALLY MEASURES" → "What EMQ actually measures").
 */
export function capsHeadingText(raw: string): string {
  const lowered = raw.charAt(0) + raw.slice(1).toLowerCase();
  return lowered.replace(/[A-Za-z0-9]+/g, (word) => {
    const upper = word.toUpperCase();
    return HEADING_ACRONYMS.has(upper) ? upper : word;
  });
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/* ------------------------------- parsing ------------------------------ */

export type ArticleBlock =
  | { kind: 'heading'; text: string; id: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'video'; youtubeId: string }
  | { kind: 'cta'; lineId: string }
  | { kind: 'tool'; slug: string };

const VIDEO_BLOCK_RE = /^\[video:\s*([A-Za-z0-9_-]{11})\s*\]$/;
const CTA_BLOCK_RE = /^\[cta:\s*([A-Za-z0-9-]+)\s*\]$/;
const TOOL_BLOCK_RE = /^\[tool:\s*([A-Za-z0-9-]+)\s*\]$/;

export function parseArticleBody(body: string): ArticleBlock[] {
  const chunks = (body ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const blocks: ArticleBlock[] = [];
  const headingCounts = new Map<string, number>();
  const pushHeading = (text: string) => {
    const base = slugify(text) || 'section';
    const n = (headingCounts.get(base) ?? 0) + 1;
    headingCounts.set(base, n);
    blocks.push({ kind: 'heading', text, id: n === 1 ? base : `${base}-${n}` });
  };

  for (const chunk of chunks) {
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    // Bullet list: every line in the block starts with '- '.
    if (lines.length > 0 && lines.every((l) => l.startsWith('- '))) {
      blocks.push({ kind: 'list', items: lines.map((l) => l.slice(2).trim()) });
      continue;
    }

    if (lines.length === 1) {
      const line = lines[0];
      const video = line.match(VIDEO_BLOCK_RE);
      if (video) {
        blocks.push({ kind: 'video', youtubeId: video[1] });
        continue;
      }
      const cta = line.match(CTA_BLOCK_RE);
      if (cta) {
        blocks.push({ kind: 'cta', lineId: cta[1] });
        continue;
      }
      const tool = line.match(TOOL_BLOCK_RE);
      if (tool) {
        blocks.push({ kind: 'tool', slug: tool[1] });
        continue;
      }
      if (line.startsWith('## ')) {
        pushHeading(line.slice(3).trim());
        continue;
      }
      if (isCapsHeading(line)) {
        pushHeading(capsHeadingText(line));
        continue;
      }
    }

    blocks.push({ kind: 'paragraph', text: chunk });
  }
  return blocks;
}

/** The post's headings, in order — drives the 'On this page' box. */
export function extractHeadings(body: string): { id: string; text: string }[] {
  return parseArticleBody(body)
    .filter((b): b is Extract<ArticleBlock, { kind: 'heading' }> => b.kind === 'heading')
    .map((b) => ({ id: b.id, text: b.text }));
}

/* ---------------------------- inline links ---------------------------- */

const INLINE_LINK_RE = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/**
 * Render a text run with markdown-style links parsed into real anchors.
 * Internal targets must start with '/' (but not '//'); external targets
 * must be https:. Anything else is left as literal text.
 */
export function renderInline(
  text: string,
  keyPrefix: string,
  unlinkedToolSlugs?: ReadonlySet<string>,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let i = 0;
  INLINE_LINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_LINK_RE.exec(text)) !== null) {
    const [full, label, target] = m;
    const isInternal = target.startsWith('/') && !target.startsWith('//');
    const isExternal = target.startsWith('https://');
    if (!isInternal && !isExternal) continue; // not a safe link — keep as text
    // A link to a tool the owner hid (or marked coming soon) in the
    // console must not stay a live link from an article: keep the
    // author's label as plain text, drop the link itself.
    const toolSlug = target.match(/^\/tools\/([A-Za-z0-9-]+)\/?(?:[?#].*)?$/)?.[1];
    if (toolSlug && unlinkedToolSlugs?.has(toolSlug)) {
      if (m.index > last) nodes.push(text.slice(last, m.index));
      nodes.push(label);
      last = m.index + full.length;
      continue;
    }
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const key = `${keyPrefix}-link-${i++}`;
    const className =
      'font-medium text-emerald-300 underline decoration-emerald-500/40 underline-offset-4 transition-colors hover:text-emerald-200';
    nodes.push(
      isInternal ? (
        <Link key={key} to={target} className={className}>
          {label}
        </Link>
      ) : (
        <a key={key} href={target} target="_blank" rel="noreferrer" className={className}>
          {label}
        </a>
      ),
    );
    last = m.index + full.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/* ----------------------------- embed blocks ---------------------------- */

/**
 * Tap-to-play YouTube embed — the studio's standing video pattern: a
 * thumbnail facade first, the youtube-nocookie iframe only after a tap,
 * so pages never pay for YouTube's scripts until a visitor asks.
 */
export function YouTubeEmbed({
  youtubeId,
  title,
}: {
  youtubeId: string;
  title?: string;
}) {
  const [playing, setPlaying] = useState(false);
  if (!isValidYoutubeId(youtubeId)) return null;
  return (
    <figure>
      <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
        {playing ? (
          <iframe
            className="absolute inset-0 h-full w-full"
            src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0`}
            title={title ?? 'Embedded video'}
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group absolute inset-0 h-full w-full"
            aria-label={title ? `Play video: ${title}` : 'Play video'}
          >
            <img
              src={`https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-slate-950/20 transition-colors group-hover:bg-slate-950/40">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-950/85 text-white ring-1 ring-white/25 transition-transform group-hover:scale-105">
                <Play className="ml-1 h-7 w-7 fill-current" />
              </span>
            </span>
          </button>
        )}
      </div>
      {title && (
        <figcaption className="mt-3 text-sm leading-relaxed text-slate-400">
          {title}
        </figcaption>
      )}
    </figure>
  );
}

function ServiceCtaBlock({ lineId }: { lineId: string }) {
  const lines = usePublicServiceLines();
  const line = lines.find((l) => l.id === lineId);
  if (!line) return null;
  const pricedPkgs = line.packages.filter((p) => packagePriceUsd(p) > 0);
  const fromPkg =
    pricedPkgs.length > 0
      ? pricedPkgs.reduce((a, b) => (packagePriceUsd(a) <= packagePriceUsd(b) ? a : b))
      : line.packages[0];
  return (
    <aside className="glass mt-10 rounded-lg p-6 first:mt-0 sm:p-7">
      <p className="eyebrow">The service behind this note</p>
      <h3 className="h-display mt-2 text-xl sm:text-2xl">{line.name}</h3>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
        {line.tagline}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        {fromPkg && (
          <span className="telemetry text-emerald-400">
            {pricedPkgs.length > 0
              ? `From ${displayPrice(fromPkg)}`
              : displayPrice(fromPkg)}
          </span>
        )}
        <Link
          to={`/services/${line.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200 transition-colors hover:text-white"
        >
          See the service
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </aside>
  );
}

function ToolCardBlock({ slug }: { slug: string }) {
  const { tools } = useAllTools();
  const tool = tools.find((t) => t.slug === slug);
  // Unknown slug → nothing (as before). Hidden in the console → also
  // nothing: a hidden tool is not advertised from an article. Coming
  // soon → the hub's treatment: card shown, no link, labelled.
  if (!tool || tool.status === 'hidden') return null;
  return (
    <aside className="glass mt-10 rounded-lg p-6 first:mt-0 sm:p-7">
      <p className="eyebrow inline-flex items-center gap-2">
        <Wrench className="h-3.5 w-3.5 text-emerald-400" />
        Free tool — no sign-up
        {tool.status === 'soon' && (
          <span className="rounded-full border border-slate-700 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400">
            Coming soon
          </span>
        )}
      </p>
      <h3 className="h-display mt-2 text-xl sm:text-2xl">{tool.name}</h3>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
        {tool.benefit}
      </p>
      {tool.status === 'live' && (
        <Link
          to={`/tools/${tool.slug}`}
          className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200 transition-colors hover:text-white"
        >
          Open the tool
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </aside>
  );
}

/* ------------------------------- renderer ------------------------------ */

export default function ArticleBody({ body }: { body: string }) {
  const blocks = useMemo(() => parseArticleBody(body), [body]);
  const { tools } = useAllTools();
  const unlinkedToolSlugs = useMemo(
    () => new Set(tools.filter((t) => t.status !== 'live').map((t) => t.slug)),
    [tools],
  );
  return (
    <div>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return (
              <h2
                key={i}
                id={block.id}
                className="h-display mt-10 scroll-mt-24 break-words text-xl first:mt-0 sm:text-2xl"
              >
                {block.text}
              </h2>
            );
          case 'list':
            return (
              <ul key={i} className="mt-5 space-y-2.5 first:mt-0">
                {block.items.map((item, j) => (
                  <li
                    key={j}
                    className="flex gap-3 leading-[1.8] text-slate-300"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-[0.72em] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80"
                    />
                    <span className="break-words">{renderInline(item, `li-${i}-${j}`, unlinkedToolSlugs)}</span>
                  </li>
                ))}
              </ul>
            );
          case 'video':
            return (
              <div key={i} className="mt-8 first:mt-0">
                <YouTubeEmbed youtubeId={block.youtubeId} />
              </div>
            );
          case 'cta':
            return <ServiceCtaBlock key={i} lineId={block.lineId} />;
          case 'tool':
            return <ToolCardBlock key={i} slug={block.slug} />;
          case 'paragraph':
          default:
            return (
              <p key={i} className="mt-5 break-words leading-[1.85] text-slate-300 first:mt-0">
                {renderInline(block.text, `p-${i}`, unlinkedToolSlugs)}
              </p>
            );
        }
      })}
    </div>
  );
}
