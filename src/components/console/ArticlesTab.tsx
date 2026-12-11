import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Heading2,
  Link2,
  List,
  Loader2,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  Wrench,
  Youtube,
} from 'lucide-react';
import { cx } from '../../lib/format';
import {
  countWords,
  deleteArticle,
  extractYoutubeId,
  isValidYoutubeId,
  loadAllArticles,
  readingTimeMinutes,
  saveArticle,
  type Article,
} from '../../lib/articles';
import { ARTICLE_CATEGORIES, MAX_PROOF_IMAGES, proofImageDimensions } from '../../data/articles';
import { SERVICE_LINES } from '../../data/services';
import { useLiveTools } from '../../lib/tools';
import { imageFileToDataUrl } from '../../lib/files';
import {
  analysePost,
  hasInternalLink,
  inboundLinkCounts,
  isStale,
  type SeoAnalysis,
} from '../../lib/seoAnalysis';
import { complete, hasAnyProvider, loadAiConfig } from '../../lib/aiRouter';
import {
  clearGoogleToken,
  fetchGscQueries,
  getGoogleToken,
  GoogleDataError,
  type GscQueryRow,
} from '../../lib/googleData';
import { strikingDistance } from '../../lib/opportunities';
import {
  composeEvidence,
  isKitEmpty,
  isPlausibleTitle,
  matchQueriesToTopic,
  parseSeoKit,
  pickSiblings,
  type SeoKit,
} from '../../lib/seoKit';
import {
  buildDraftPrompt,
  buildPolishPrompt,
  cleanDraftOutput,
  validateDraftBody,
  validatePolishResult,
} from '../../lib/articleDraft';
import ArticleBody, { YouTubeEmbed } from '../ArticleBody';
import BlogAnalytics from './BlogAnalytics';
import CommentsQueue from './CommentsQueue';
import { subscribeQueue } from '../../lib/comments';
import {
  PLAN_HANDOFF_EVENT,
  PLAN_HANDOFF_KEY,
  type PlanHandoff,
} from '../../lib/contentPlan';

/* ------------------------------------------------------------------ */
/* Article types come from the studio-wide model in src/lib/articles.ts */
/* (single source of truth shared with /notes and the detail pages).    */
/* ------------------------------------------------------------------ */

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface SeoFlag {
  key: string;
  label: string;
}

/** At-a-glance SEO gaps for the posts list (amber dots). */
function seoFlags(a: Article): SeoFlag[] {
  const flags: SeoFlag[] = [];
  if (!a.metaDescription?.trim()) flags.push({ key: 'meta', label: 'No meta description' });
  if (!a.coverDataUrl) flags.push({ key: 'cover', label: 'No cover image' });
  if (!hasInternalLink(a.body)) flags.push({ key: 'links', label: 'No internal links in the body' });
  return flags;
}

/* --------------------------- UI primitives ------------------------ */

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="label-dark">{label}</span>
      {children}
    </label>
  );
}

function RailPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
      <span className="telemetry text-cyan-400">{title}</span>
      <div className="mt-3 space-y-4">{children}</div>
    </div>
  );
}

function blankArticle(order: number): Article {
  return {
    id: '',
    title: '',
    excerpt: '',
    body: '',
    tags: [],
    published: false,
    publishedAt: todayIso(),
    order,
  };
}

function sortList(list: Article[]): Article[] {
  return [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

type StatusFilter = 'all' | 'published' | 'draft';
type ToolbarMenu = 'link' | 'cta' | 'tool' | null;

export default function ArticlesTab() {
  // Only live tools are offered for new links/cards (and to the AI
  // drafter): a tool hidden or marked coming soon in the Tools tab
  // must not gain fresh article links. Existing links in saved
  // articles are untouched here — ArticleBody de-links them at render.
  const { tools: liveTools } = useLiveTools();
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Article | null>(null);
  const [tagsText, setTagsText] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [listQuery, setListQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  /** Posts | Analytics | Comments view switch. Switching never discards
   *  the draft — the editor's state lives here, only the rendered branch
   *  changes. */
  const [view, setView] = useState<'posts' | 'analytics' | 'comments'>('posts');
  /** Pending-comment count for the Comments switch badge — the queue
   *  subscription is owner-only (rules), and this tab only ever renders
   *  inside the console. A failed subscription simply leaves the badge
   *  off; the queue view itself reports the failure. */
  const [pendingComments, setPendingComments] = useState(0);
  useEffect(
    () =>
      subscribeQueue(
        (list) => setPendingComments(list.filter((c) => c.status === 'pending').length),
        () => setPendingComments(0),
      ),
    [],
  );
  const [openMenu, setOpenMenu] = useState<ToolbarMenu>(null);
  const [videoInput, setVideoInput] = useState('');
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  /* AI assist (Part 6): the Studio Assistant's AI availability, loaded once.
   * undefined = still checking, null = no key configured. */
  /* Tri-state AI availability through the router (lib/aiRouter):
   * undefined = still checking, null = no provider key configured,
   * true = at least one provider is ready. */
  const [aiKey, setAiKey] = useState<boolean | null | undefined>(undefined);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiError, setAiError] = useState('');
  /* The raw Gemini answer behind a garbled AI result — kept so the
   * panel can show what actually came back instead of a silent blank. */
  const [aiRaw, setAiRaw] = useState('');
  const [aiTitles, setAiTitles] = useState<string[]>([]);
  const [aiMeta, setAiMeta] = useState('');
  const [aiKeys, setAiKeys] = useState<{ focus: string; related: string[] } | null>(null);
  const [aiExcerpt, setAiExcerpt] = useState('');
  /* AI from real search evidence: the plain-language stops (no Google
   * token, no data for this post) and the parsed suggestions. Unlike
   * the generic drafts above, these are keyed to one post's fetched
   * Search Console rows, so they are cleared when the editor switches
   * posts — stale evidence under a new post would mislead. */
  const [evidenceNote, setEvidenceNote] = useState('');
  const [evidence, setEvidence] = useState<{
    queryCount: number;
    titles: string[];
    meta: string;
    links: { id: string; title: string; anchor: string }[];
    /** Router provenance of the answering provider. */
    by: string;
  } | null>(null);
  /* SEO starter kit (topic-first): the owner types one topic and the
   * kit is drafted from the topic + this draft + the shelf + any real
   * Search Console queries that match the topic. Like the evidence
   * state it is keyed to one draft, so it clears on a post switch; a
   * parse failure keeps Gemini's raw answer for the collapsible —
   * never a silent blank. */
  const [kitTopic, setKitTopic] = useState('');
  const [kit, setKit] = useState<{
    data: SeoKit;
    notes: string[];
    line: string;
    note: string | null;
  } | null>(null);
  const [kitError, setKitError] = useState('');
  const [kitRaw, setKitRaw] = useState('');
  /* AI full-article drafting (the brand formula: AI drafts, a polish
   * pass shapes the rhythm, the owner edits and publishes). Like the
   * kit state it belongs to one draft and clears on a post switch.
   * pendingBodyAction arms the in-app two-step replace confirm — the
   * generation only runs after the owner confirms, and a result never
   * replaces the body silently. aiBodyBanner keeps the "never publish
   * unedited" warning over the body field until the post is switched. */
  const [expNotes, setExpNotes] = useState('');
  const [pendingBodyAction, setPendingBodyAction] = useState<
    'draft' | 'polish' | null
  >(null);
  const [draftAiError, setDraftAiError] = useState('');
  const [aiBodyBanner, setAiBodyBanner] = useState(false);
  /** Provenance of the last body AI pass ("Groq (Gemini failed)"). */
  const [bodyAiBy, setBodyAiBy] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadAiConfig()
      .then((cfg) => {
        if (!cancelled) setAiKey(hasAnyProvider(cfg) ? true : null);
      })
      .catch(() => {
        if (!cancelled) setAiKey(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadAllArticles()
      .then((list) => {
        if (!cancelled) setArticles(list);
      })
      .catch(() => {
        if (!cancelled) setNotice({ ok: false, text: 'Failed to load articles.' });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [discardArmed, setDiscardArmed] = useState(false);
  const patch = (p: Partial<Article>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setDirty(true);
    setDiscardArmed(false);
  };

  // Two-step unsaved-changes guard: window.confirm is auto-dismissed in
  // some browsers, which silently trapped the editor on one record. The
  // first attempt to leave shows a notice and arms the discard; repeating
  // the same action discards and proceeds.
  const guardUnsaved = (): boolean => {
    if (!dirty) return true;
    if (discardArmed) {
      setDiscardArmed(false);
      return true;
    }
    setDiscardArmed(true);
    setNotice({
      ok: false,
      text: 'Unsaved changes — Save first, or repeat the action to discard them.',
    });
    return false;
  };

  const openIntoEditor = (a: Article, isNew: boolean) => {
    setSelectedId(isNew ? null : a.id);
    setDraft({ ...a });
    setTagsText(a.tags.join(', '));
    setIdTouched(!isNew);
    setVideoInput(a.videoYoutubeId ?? '');
    setDirty(false);
    setNotice(null);
    setOpenMenu(null);
    setEvidence(null);
    setEvidenceNote('');
    setKit(null);
    setKitTopic('');
    setKitError('');
    setKitRaw('');
    setExpNotes('');
    setPendingBodyAction(null);
    setDraftAiError('');
    setAiBodyBanner(false);
    setBodyAiBy('');
  };

  const select = (id: string) => {
    if (!guardUnsaved()) return;
    const a = articles.find((x) => x.id === id);
    if (!a) return;
    openIntoEditor(a, false);
  };

  const startNew = () => {
    if (!guardUnsaved()) return;
    openIntoEditor(blankArticle(articles.length), true);
  };

  /* ------------- Content-plan handoff (Analytics → editor) -------------
   * The Content plan panel (Analytics view) writes a sessionStorage
   * handoff and fires an event; this tab consumes it — on mount, and
   * on the event — switches to Posts and opens the editor: a blank
   * draft prefilled with the plan item's category and target keyword,
   * the kit topic set to the planned topic, or the existing post
   * itself for a refresh item. The handoff is cleared the moment it
   * is read, so a reload never replays a stale one. */
  const [planHandoff, setPlanHandoff] = useState<PlanHandoff | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const raw = sessionStorage.getItem(PLAN_HANDOFF_KEY);
        if (!raw) return;
        sessionStorage.removeItem(PLAN_HANDOFF_KEY);
        const parsed = JSON.parse(raw) as PlanHandoff;
        if (parsed && typeof parsed.topic === 'string' && parsed.topic) {
          setPlanHandoff(parsed);
          setView('posts');
        }
      } catch {
        /* malformed handoff — ignore it */
      }
    };
    read();
    window.addEventListener(PLAN_HANDOFF_EVENT, read);
    return () => window.removeEventListener(PLAN_HANDOFF_EVENT, read);
  }, []);

  useEffect(() => {
    if (!planHandoff || view !== 'posts' || loading) return;
    // Unsaved changes: the guard shows its notice and the handoff
    // stays queued — saving (or discarding) re-runs this effect.
    if (!guardUnsaved()) return;
    const h = planHandoff;
    setPlanHandoff(null);
    if (h.refreshSlug) {
      const target = articles.find((a) => a.id === h.refreshSlug);
      if (target) {
        openIntoEditor(target, false);
        setKitTopic(h.topic);
        setNotice({
          ok: true,
          text: `Content plan: refreshing “${target.title}”.`,
        });
        return;
      }
    }
    openIntoEditor(
      {
        ...blankArticle(articles.length),
        category: h.category || undefined,
        focusKeyword: h.targetKeyword || undefined,
      },
      true,
    );
    setKitTopic(h.topic);
    setNotice({ ok: true, text: `Content plan: draft started — ${h.topic}` });
  }, [planHandoff, view, loading, dirty, articles]);

  const handleTitleChange = (title: string) => {
    setDraft((d) => {
      if (!d) return d;
      const next: Article = { ...d, title };
      // Auto-generate the slug from the title until the owner edits it by hand.
      if (!idTouched) next.id = slugify(title);
      return next;
    });
    setDirty(true);
  };

  const save = async () => {
    if (!draft) return;
    const clean: Article = {
      ...draft,
      id: slugify(draft.id),
      tags: draft.tags.map((t) => t.trim()).filter(Boolean),
      publishedAt: draft.publishedAt.trim() || todayIso(),
      seoTitle: draft.seoTitle?.trim() || undefined,
      metaDescription: draft.metaDescription?.trim() || undefined,
      focusKeyword: draft.focusKeyword?.trim() || undefined,
      category: draft.category || undefined,
      videoYoutubeId: isValidYoutubeId(draft.videoYoutubeId)
        ? draft.videoYoutubeId
        : undefined,
      videoTitle: draft.videoTitle?.trim() || undefined,
      relatedKeyphrases: draft.relatedKeyphrases?.trim() || undefined,
      cornerstone: draft.cornerstone === true ? true : undefined,
    };
    // Slug history: renaming an existing post records the old slug on
    // the doc, so the SEO panel can list the hosting redirect it needs.
    if (selectedId && clean.id && clean.id !== selectedId) {
      const prev = new Set([...(draft.previousSlugs ?? []), selectedId]);
      prev.delete(clean.id);
      clean.previousSlugs = [...prev];
    }
    if (!clean.id) {
      setNotice({ ok: false, text: 'Article ID / slug is required.' });
      return;
    }
    if (!clean.title.trim()) {
      setNotice({ ok: false, text: 'Article title is required.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await saveArticle(clean);
      // saveArticle stamps updatedAt on the stored copy; mirror it here.
      const saved: Article = { ...clean, updatedAt: todayIso() };
      setArticles((prev) =>
        sortList([...prev.filter((a) => a.id !== saved.id), saved]),
      );
      setSelectedId(saved.id);
      setDraft(saved);
      setTagsText(saved.tags.join(', '));
      setIdTouched(true);
      setVideoInput(saved.videoYoutubeId ?? '');
      setDirty(false);
      setNotice({ ok: true, text: 'Saved — live on next load.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async () => {
    if (!selectedId || !guardUnsaved()) return;
    const src = articles.find((a) => a.id === selectedId);
    if (!src) return;
    let newId = `${src.id}-copy`;
    let n = 2;
    while (articles.some((a) => a.id === newId)) {
      newId = `${src.id}-copy-${n}`;
      n += 1;
    }
    const copy: Article = {
      ...src,
      id: newId,
      title: `${src.title} (copy)`,
      published: false,
      order: articles.length,
    };
    try {
      await saveArticle(copy);
      const saved: Article = { ...copy, updatedAt: todayIso() };
      setArticles((prev) => sortList([...prev, saved]));
      openIntoEditor(saved, false);
      setNotice({ ok: true, text: `Duplicated as the draft “${newId}”.` });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Duplicate failed.' });
    }
  };

  // In-app two-step delete (window.confirm is auto-dismissed in some
  // browsers, which silently vetoed the delete there).
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  // Same two-step pattern for removing one proof image from the gallery:
  // the first click arms that row's Remove, the second click removes.
  const [armedProofIdx, setArmedProofIdx] = useState<number | null>(null);
  const remove = async () => {
    if (!draft) return;
    setDeleting(true);
    try {
      await deleteArticle(draft.id);
      setArticles((prev) => prev.filter((a) => a.id !== draft.id));
      setSelectedId(null);
      setDraft(null);
      setTagsText('');
      setVideoInput('');
      setDirty(false);
      setNotice({ ok: true, text: 'Article deleted.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Delete failed.' });
    } finally {
      setDeleting(false);
      setArmedDeleteId(null);
    }
  };

  /* ------------------------- body toolbar ------------------------- */

  const insertText = (text: string, selectInside?: [number, number]) => {
    if (!draft) return;
    const ta = bodyRef.current;
    const body = draft.body;
    if (!ta) {
      patch({ body: body + text });
      return;
    }
    const start = ta.selectionStart ?? body.length;
    const end = ta.selectionEnd ?? body.length;
    patch({ body: body.slice(0, start) + text + body.slice(end) });
    requestAnimationFrame(() => {
      ta.focus();
      if (selectInside) {
        ta.setSelectionRange(start + selectInside[0], start + selectInside[1]);
      } else {
        const pos = start + text.length;
        ta.setSelectionRange(pos, pos);
      }
    });
  };

  /** Insert a standalone block line, blank-line separated from neighbours. */
  const insertBlockLine = (line: string, selectInside?: [number, number]) => {
    if (!draft) return;
    const ta = bodyRef.current;
    const atStart = !ta || (ta.selectionStart ?? 0) === 0;
    const prefix = draft.body.trim() && !atStart ? '\n\n' : '';
    const offset = prefix.length;
    insertText(
      `${prefix}${line}\n`,
      selectInside
        ? [selectInside[0] + offset, selectInside[1] + offset]
        : undefined,
    );
  };

  const insertLink = (label: string, path: string) => {
    if (!draft) return;
    const ta = bodyRef.current;
    const selected =
      ta && ta.selectionStart !== null && ta.selectionEnd !== null && ta.selectionEnd > ta.selectionStart
        ? draft.body.slice(ta.selectionStart, ta.selectionEnd)
        : '';
    insertText(`[${selected || label}](${path})`);
    setOpenMenu(null);
  };

  /* --------------------------- derived ---------------------------- */

  const filteredArticles = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (statusFilter === 'published' && !a.published) return false;
      if (statusFilter === 'draft' && a.published) return false;
      if (!q) return true;
      return [a.title, a.id, ...a.tags].join(' ').toLowerCase().includes(q);
    });
  }, [articles, listQuery, statusFilter]);

  const slugTaken =
    !!draft &&
    !!slugify(draft.id) &&
    articles.some((a) => a.id === slugify(draft.id) && a.id !== selectedId);
  const slugChanged =
    !!draft && !!selectedId && slugify(draft.id) !== '' && slugify(draft.id) !== selectedId;

  /* The deterministic SEO + readability suite (Part 5) — the single
   * source of truth for the SEO panel and the posts-list health marks.
   * The draft is analysed as part of the full list so inbound links and
   * suggestions see the post exactly as it will be saved. */
  const analysis: SeoAnalysis | null = useMemo(() => {
    if (!draft) return null;
    const all = articles.some((a) => a.id === draft.id)
      ? articles.map((a) => (a.id === draft.id ? draft : a))
      : [...articles, draft];
    return analysePost(draft, all);
  }, [draft, articles]);

  const rowAnalysis = useMemo(
    () => new Map(articles.map((a) => [a.id, analysePost(a, articles)])),
    [articles],
  );
  const rowInbound = useMemo(() => inboundLinkCounts(articles), [articles]);

  /* ------------------------- AI assist ------------------------- */

  const runAi = async (action: string, fn: () => Promise<void>) => {
    if (!aiKey || aiBusy) return;
    setAiBusy(action);
    setAiError('');
    setAiRaw('');
    try {
      await fn();
    } catch (e) {
      setAiError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setAiBusy(null);
    }
  };

  const cleanAiLines = (text: string): string[] =>
    text
      .split('\n')
      .map((l) => l.replace(/^[\s\-*\d.)]+/, '').replace(/^["“]|["”]$/g, '').trim())
      .filter((l) => l.length > 3);

  const aiSuggestTitles = () =>
    runAi('titles', async () => {
      if (!draft) return;
      const out = (
        await complete(
          'quick',
          `Post title: ${draft.title || '(untitled)'}\nFocus keyphrase: ${draft.focusKeyword || '(none set)'}\nPost opening:\n${draft.body.slice(0, 900)}\n\nWrite exactly 3 SEO title options for this blog post — one per line, no numbering, no quotes, each roughly 50–60 characters, plain English.`,
        )
      ).text;
      /* Garble guard (shared with the kit parser): a corrupted answer
       * — alternating character-hyphen pairs, as applied live on
       * 2026-12-02 — must never reach the apply buttons. When every
       * candidate is filtered out, say so plainly and keep the raw
       * answer visible under the error. */
      const good = cleanAiLines(out).filter(isPlausibleTitle);
      if (good.length === 0) {
        setAiTitles([]);
        if (out.trim()) {
          setAiError(
            "The assistant's answer came back garbled — nothing was applied. Try again.",
          );
          setAiRaw(out);
        }
        return;
      }
      setAiTitles(good.slice(0, 3));
    });

  const aiDraftMeta = () =>
    runAi('meta', async () => {
      if (!draft) return;
      const out = (
        await complete(
          'quick',
          `Write one meta description for a blog post titled “${draft.title}”. At most 160 characters, plain text, a single line, no quotes. Base it only on this text:\n${draft.body.slice(0, 1200)}`,
        )
      ).text;
      setAiMeta(cleanAiLines(out)[0] ?? '');
    });

  const aiSuggestKeyphrases = () =>
    runAi('keyphrases', async () => {
      if (!draft) return;
      const out = (
        await complete(
          'quick',
          `Suggest search keyphrases for a blog post titled “${draft.title}”. Base them only on this text:\n${draft.body.slice(0, 1200)}\n\nReply in exactly this format, nothing else:\nFOCUS: <one keyphrase a buyer would type>\nRELATED: <up to 3 supporting keyphrases, comma-separated>`,
        )
      ).text;
      let focus = '';
      let related: string[] = [];
      for (const line of out.split('\n')) {
        const f = line.match(/^\s*FOCUS:\s*(.+)$/i);
        const r = line.match(/^\s*RELATED:\s*(.+)$/i);
        if (f) focus = f[1].trim();
        if (r) related = r[1].split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3);
      }
      if (focus) setAiKeys({ focus, related });
      else setAiError('The assistant answered in an unexpected shape — try again.');
    });

  const aiSuggestExcerpt = () =>
    runAi('excerpt', async () => {
      if (!draft) return;
      const out = (
        await complete(
          'quick',
          `Write a 1–2 sentence excerpt (at most 200 characters) summarising this blog post for its listing card. Plain text, no quotes. Base it only on this text:\n${draft.body.slice(0, 1200)}`,
        )
      ).text;
      setAiExcerpt(cleanAiLines(out)[0] ?? '');
    });

  /* ------------- AI from real search evidence (this post) -------------
   * The one AI action that starts from fetched facts, not the text:
   * it reads this post's own Search Console query rows and only calls
   * the AI when rows exist. No token or no rows is a plain stop, never
   * a quiet fall-back to guessing — an evidence-free "suggestion"
   * wearing evidence's clothes is exactly what this layer exists to
   * prevent. */
  const aiSuggestFromEvidence = async () => {
    if (!draft || !aiKey || aiBusy) return;
    setAiBusy('evidence');
    setAiError('');
    setEvidenceNote('');
    setEvidence(null);
    try {
      const token = getGoogleToken();
      if (!token) {
        setEvidenceNote('Connect Google in Field Notes → Analytics first');
        return;
      }
      let rows: GscQueryRow[];
      try {
        rows = await fetchGscQueries(token);
      } catch (e) {
        if (e instanceof GoogleDataError && e.status === 401) {
          clearGoogleToken();
          setEvidenceNote(
            'Your Google session expired — reconnect in Field Notes → Analytics.',
          );
          return;
        }
        throw e;
      }
      const page = `/notes/${draft.id.trim()}`;
      const mine = rows.filter((r) => r.page === page);
      if (mine.length === 0) {
        setEvidenceNote(
          'Google has no search data for this post yet — suggestions would be guesses',
        );
        return;
      }
      const byImpressions = (a: GscQueryRow, b: GscQueryRow) =>
        b.impressions - a.impressions ||
        b.clicks - a.clicks ||
        a.query.localeCompare(b.query);
      const top = [...mine].sort(byImpressions).slice(0, 10);
      const striking = (
        strikingDistance(rows).find((g) => g.page === page)?.queries ?? []
      ).slice(0, 6);
      /* Weak-click queries for THIS post, at query level: real
       * impressions (≥ 20, the weakCtr noise floor) with a rate under
       * 2% — the searches the meta rewrite should speak to. */
      const weak = mine
        .filter((r) => r.impressions >= 20 && r.ctr < 0.02)
        .sort(byImpressions)
        .slice(0, 6);
      const siblings = articles.filter(
        (a) => a.id !== draft.id && !!draft.category && a.category === draft.category,
      );
      const fmtQ = (r: GscQueryRow) =>
        `- "${r.query}" — position ${r.position.toFixed(1)}, ${r.impressions} impressions, ${r.clicks} clicks`;
      const prompt = [
        'Improve one blog post using REAL Search Console evidence. Every query below is a real search that showed this post in Google results in the last 28 days — do not invent queries, numbers or topics.',
        '',
        'POST',
        `Title: ${draft.title || '(untitled)'}`,
        `SEO title: ${draft.seoTitle?.trim() || '(none set)'}`,
        `Meta description: ${draft.metaDescription?.trim() || '(none set)'}`,
        `Focus keyphrase: ${draft.focusKeyword?.trim() || '(none set)'}`,
        '',
        'TOP REAL QUERIES FOR THIS POST (by impressions)',
        ...top.map(fmtQ),
        '',
        'STRIKING-DISTANCE QUERIES — this post already ranks at positions 8–20 for these; the new titles should be led by them',
        ...(striking.length ? striking.map(fmtQ) : ['(none)']),
        '',
        'QUERIES WITH IMPRESSIONS BUT ALMOST NO CLICKS — the meta description rewrite should speak to what these searchers want',
        ...(weak.length ? weak.map(fmtQ) : ['(none)']),
        '',
        'SIBLING POSTS IN THE SAME CATEGORY — the only posts an internal link may point to; refer to each by its slug',
        ...(siblings.length
          ? siblings.map((s) => `- slug "${s.id}" — "${s.title}"`)
          : ['(none)']),
        '',
        'Reply in exactly this format, nothing else:',
        'TITLES:',
        '<3 SEO title options, one per line, roughly 50–60 characters, the strongest led by a striking-distance query>',
        'META:',
        '<one meta description, at most 160 characters, aimed at the weak-click queries>',
        'LINKS:',
        '<slug> | <anchor text>',
        '(up to 3 LINKS lines, only where the link genuinely serves the reader; omit the LINKS section entirely if no sibling fits)',
      ].join('\n');
      const res = await complete('quick', prompt);
      const out = res.text;
      /* Parse the three sections. Anything that doesn't fit the shape
       * is dropped, never repaired by guessing — and link slugs are
       * validated against the real shelf before they can be offered. */
      const sections: Record<'titles' | 'meta' | 'links', string[]> = {
        titles: [],
        meta: [],
        links: [],
      };
      let current: keyof typeof sections | null = null;
      for (const raw of out.split('\n')) {
        const line = raw.trim();
        const head = line.match(/^(TITLES?|META|LINKS?)\s*:?\s*$/i);
        if (head) {
          const h = head[1].toUpperCase();
          current = h.startsWith('TITLE')
            ? 'titles'
            : h.startsWith('META')
              ? 'meta'
              : 'links';
          continue;
        }
        if (current && line) sections[current].push(line);
      }
      const titles = cleanAiLines(sections.titles.join('\n')).slice(0, 3);
      const meta = cleanAiLines(sections.meta.join('\n'))[0] ?? '';
      const links = sections.links
        .map((l) => {
          const cleaned = l.replace(/^[\s\-*]+/, '');
          const bar = cleaned.indexOf('|');
          if (bar < 0) return null;
          const slug = cleaned.slice(0, bar).trim();
          const anchor = cleaned.slice(bar + 1).trim();
          const sib = articles.find((a) => a.id === slug);
          return sib && anchor
            ? { id: sib.id, title: sib.title, anchor }
            : null;
        })
        .filter((x): x is { id: string; title: string; anchor: string } => x !== null)
        .slice(0, 3);
      if (titles.length === 0 && !meta) {
        setAiError('The assistant answered in an unexpected shape — try again.');
        return;
      }
      setEvidence({ queryCount: mine.length, titles, meta, links, by: res.label });
    } catch (e) {
      setAiError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setAiBusy(null);
    }
  };

  /* --------------- SEO starter kit (topic-first) ---------------
   * The middle layer between the generic checklist and the per-post
   * evidence action: one topic in, a full kit out. The evidence is
   * assembled BEFORE the Gemini call and the card says what fed it —
   * topic, draft text, shelf size, and the count of real Search
   * Console queries that matched the topic. The Google fetch is
   * allSettled-isolated: a failure (or an expired token, cleared here
   * exactly as the evidence action clears it) degrades the evidence
   * line and never blocks the kit. */
  const draftSeoKit = async () => {
    if (!draft || !aiKey || aiBusy) return;
    const topic = kitTopic.trim();
    if (!topic) {
      setKitError('Type the topic first — one plain sentence is enough.');
      return;
    }
    setAiBusy('kit');
    setKitError('');
    setKitRaw('');
    setKit(null);
    try {
      const publishedShelf = articles.filter((a) => a.published);
      const siblings = pickSiblings(articles, {
        excludeId: selectedId,
        category: draft.category,
        topic,
        draftTitle: draft.title,
        draftFocus: draft.focusKeyword,
      });

      let matched: GscQueryRow[] = [];
      let queriesFailed = false;
      let tokenSeen = false;
      const token = getGoogleToken();
      if (token) {
        tokenSeen = true;
        const [res] = await Promise.allSettled([fetchGscQueries(token)]);
        if (res.status === 'fulfilled') {
          matched = matchQueriesToTopic(res.value, topic, 15);
        } else if (
          res.reason instanceof GoogleDataError &&
          res.reason.status === 401
        ) {
          clearGoogleToken();
          tokenSeen = false;
        } else {
          queriesFailed = true;
        }
      }

      const shelfLine = (a: Article) =>
        `- slug "${a.id}" — "${a.title}"${a.focusKeyword ? ` · focus keyphrase: ${a.focusKeyword}` : ''}${a.category ? ` · category: ${a.category}` : ''}`;
      const prompt = [
        'Draft a complete SEO starter kit for ONE blog post for SyncOps Studio, a done-for-you server-side tracking and measurement service studio. Base it on the topic, the draft so far, the shelf and — when listed — the real search queries below. Never invent search volumes, statistics or results.',
        '',
        'TOPIC — what the owner wants this post to rank for:',
        topic,
        '',
        'THE POST SO FAR:',
        `Title: ${draft.title || '(not written yet)'}`,
        'Opening:',
        draft.body.slice(0, 1200) || '(no draft text yet)',
        '',
        'PUBLISHED NOTES ON THE SHELF — internal links may point ONLY to these; refer to each by its slug:',
        ...(publishedShelf.length ? publishedShelf.map(shelfLine) : ['(none published yet)']),
        '',
        'UNPUBLISHED DRAFTS — context only, never link to these:',
        ...(articles.some((a) => !a.published)
          ? articles.filter((a) => !a.published).map(shelfLine)
          : ['(none)']),
        '',
        'CLOSEST SIBLING POSTS — prefer these for the internal links:',
        ...(siblings.length
          ? siblings.map((s) => `- slug "${s.id}" — "${s.title}"`)
          : ['(none identified)']),
        ...(matched.length
          ? [
              '',
              'REAL QUERIES FROM THE STUDIO\u2019S OWN SEARCH CONSOLE (last 28 days) that match this topic — real searches that already surfaced this site; lean the primary keyword and the titles toward them:',
              ...matched.map(
                (r) =>
                  `- "${r.query}" — ${r.impressions} impressions, average position ${r.position.toFixed(1)}`,
              ),
            ]
          : []),
        '',
        'Reply in exactly this format, nothing else:',
        'PRIMARY: <one primary keyword — the single search phrase this post is written for>',
        'RELATED: <4–6 supporting keyphrases, comma-separated>',
        'TITLES:',
        '<exactly 3 SEO title options, one per line, each at most 60 characters>',
        'META: <one meta description, at most 160 characters>',
        'SLUG: <one kebab-case URL slug, at most 60 characters>',
        'EXCERPT: <one listing excerpt, at most 200 characters>',
        'LINKS:',
        '<slug> | <anchor text>',
        '(up to 4 LINKS lines, slugs only from the PUBLISHED list above; omit the LINKS section entirely if no published post genuinely fits)',
      ].join('\n');
      const kitRes = await complete('drafting', prompt, {
        maxOutputTokens: 2048,
      });
      const out = kitRes.text;
      const parsed = parseSeoKit(
        out,
        new Set(publishedShelf.map((a) => a.id)),
      );
      if (!parsed) {
        setKitError(
          'The assistant answered in an unexpected shape — nothing was applied. Its raw answer is below.',
        );
        setKitRaw(out);
        return;
      }
      const ev = composeEvidence({
        shelfCount: publishedShelf.length,
        queryCount: tokenSeen && !queriesFailed ? matched.length : null,
        queriesFailed,
      });
      setKit({
        data: parsed.kit,
        notes: parsed.notes,
        line: `${ev.line} · by ${kitRes.label}`,
        note: ev.note,
      });
    } catch (e) {
      setKitError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setAiBusy(null);
    }
  };

  /** Apply one piece of the kit into the draft's normal fields (so the
   *  live checklist scores it immediately) and remove that piece from
   *  the card; when nothing is left, the card goes away. */
  const updateKit = (fn: (k: SeoKit) => SeoKit) => {
    setKit((prev) => {
      if (!prev) return prev;
      const next = fn(prev.data);
      return isKitEmpty(next) ? null : { ...prev, data: next };
    });
  };

  const kitApplyAll = () => {
    if (!draft || !kit) return;
    const k = kit.data;
    const p: Partial<Article> = {};
    if (k.primaryKeyword) p.focusKeyword = k.primaryKeyword;
    if (k.relatedKeyphrases.length)
      p.relatedKeyphrases = k.relatedKeyphrases.join(', ');
    if (k.seoTitles.length) p.seoTitle = k.seoTitles[0];
    if (k.metaDescription) p.metaDescription = k.metaDescription;
    if (k.slug) {
      setIdTouched(true);
      p.id = k.slug;
    }
    if (k.excerpt) p.excerpt = k.excerpt;
    patch(p);
    updateKit((prev) => ({
      ...prev,
      primaryKeyword: '',
      relatedKeyphrases: [],
      seoTitles: [],
      metaDescription: '',
      slug: '',
      excerpt: '',
    }));
  };

  /* ------------- AI full-article drafting (brand formula) -------------
   * AI drafts → polish pass shapes the rhythm → the owner edits and
   * publishes. The prompt lives in lib/articleDraft (the formula,
   * encoded); these handlers only assemble its inputs from the editor
   * — the kit when one has been drafted, else the draft's own fields
   * and the analysis' sibling shortlist — and gate what comes back:
   * a short draft is rejected, a polish that moved a block or a link
   * target is rejected, and nothing ever replaces a non-empty body
   * without the two-step inline confirm. A successful draft lands
   * UNPUBLISHED under the never-publish-unedited banner. */
  const runWriteDraft = async () => {
    if (!draft || !aiKey || aiBusy) return;
    const topic = kitTopic.trim() || draft.title.trim();
    if (!topic) {
      setDraftAiError(
        'Give the post a topic above (or a title) first — the draft needs a subject.',
      );
      return;
    }
    setAiBusy('write-draft');
    setDraftAiError('');
    try {
      const k = kit?.data;
      const links =
        k && k.internalLinks.length > 0
          ? k.internalLinks.map((l) => ({ slug: l.slug, anchor: l.anchor }))
          : pickSiblings(articles, {
              excludeId: selectedId,
              category: draft.category,
              topic,
              draftTitle: draft.title,
              draftFocus: draft.focusKeyword,
            }).map((a) => ({ slug: a.id, anchor: a.title }));
      const prompt = buildDraftPrompt({
        topic,
        title: draft.title,
        category: draft.category,
        primaryKeyword: k?.primaryKeyword || draft.focusKeyword || undefined,
        relatedKeyphrases:
          k && k.relatedKeyphrases.length > 0
            ? k.relatedKeyphrases
            : (draft.relatedKeyphrases ?? '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
        links,
        serviceLines: SERVICE_LINES.map((l) => ({ id: l.id, name: l.name })),
        tools: liveTools.map((t) => ({ slug: t.slug, name: t.name })),
        experienceNotes: expNotes,
      });
      const res = await complete('drafting', prompt, {
        maxOutputTokens: 4096,
      });
      const cleaned = cleanDraftOutput(res.text);
      const check = validateDraftBody(cleaned);
      if (!check.ok) {
        setDraftAiError(
          `The draft came back too short (${check.words} words) — nothing was inserted. Try again, or narrow the topic.`,
        );
        return;
      }
      patch({ body: cleaned, published: false });
      setAiBodyBanner(true);
      setBodyAiBy(res.label);
      setPendingBodyAction(null);
    } catch (e) {
      setDraftAiError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setAiBusy(null);
    }
  };

  const runPolishPass = async () => {
    if (!draft || !aiKey || aiBusy) return;
    const before = draft.body;
    setAiBusy('polish');
    setDraftAiError('');
    try {
      const res = await complete('drafting', buildPolishPrompt(before), {
        maxOutputTokens: 4096,
      });
      const cleaned = cleanDraftOutput(res.text);
      const check = validatePolishResult(before, cleaned);
      if (!check.ok) {
        setDraftAiError(check.reason);
        return;
      }
      patch({ body: cleaned });
      setAiBodyBanner(true);
      setBodyAiBy(res.label);
      setPendingBodyAction(null);
    } catch (e) {
      setDraftAiError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setAiBusy(null);
    }
  };

  /** Body-replacing actions never fire silently over existing text:
   *  with a non-empty body the first click arms the inline confirm and
   *  the generation runs only from its "Yes, replace it" button. On an
   *  empty body there is nothing to lose, so the draft runs at once. */
  const requestBodyAction = (kind: 'draft' | 'polish') => {
    if (!draft || aiBusy) return;
    setDraftAiError('');
    if (kind === 'polish' && !draft.body.trim()) {
      setDraftAiError('Nothing to polish yet — write or draft the body first.');
      return;
    }
    if (draft.body.trim()) {
      setPendingBodyAction(kind);
      return;
    }
    void runWriteDraft();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading articles…</span>
      </div>
    );
  }

  const menuItemClass =
    'block w-full px-3 py-1.5 text-left text-xs text-slate-300 transition-colors hover:bg-slate-800 hover:text-white';
  const menuGroupClass =
    'px-3 pb-1 pt-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-500';

  const viewSwitch = (
    <div className="flex items-center gap-1.5" role="tablist" aria-label="Field Notes view">
      {(
        [
          ['posts', 'Posts'],
          ['analytics', 'Analytics'],
          [
            'comments',
            <>
              Comments
              {pendingComments > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  {pendingComments}
                </span>
              )}
            </>,
          ],
        ] as ['posts' | 'analytics' | 'comments', ReactNode][]
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={view === value}
          onClick={() => setView(value)}
          className={cx(
            'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
            view === value
              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700/80 text-slate-400 hover:text-slate-200',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (view === 'analytics') {
    return (
      <div className="space-y-6">
        <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-display text-lg">Field Notes — Analytics</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              How the blog is growing, how healthy each post is, and which posts
              bring leads in — all from the studio's own records.
            </p>
          </div>
          {viewSwitch}
        </div>
        <BlogAnalytics />
      </div>
    );
  }

  if (view === 'comments') {
    return (
      <div className="space-y-6">
        <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-display text-lg">Field Notes — Comments</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Reader comments wait here until you approve them — nothing is
              public before that. Screen a pending comment with AI to classify
              it and draft the studio's reply; you still approve, edit and
              post everything yourself.
            </p>
          </div>
          {viewSwitch}
        </div>
        <CommentsQueue />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Field Notes</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            The studio blog — write a note once, publish it to /notes. Body format:
            a blank line starts a new paragraph; a short ALL-CAPS line or a{' '}
            <span className="font-mono text-slate-300">## </span> line becomes a
            heading; <span className="font-mono text-slate-300">- </span> lines make
            a list; links look like{' '}
            <span className="font-mono text-slate-300">[label](/services/capi)</span>;
            and the toolbar inserts{' '}
            <span className="font-mono text-slate-300">[video: …]</span>,{' '}
            <span className="font-mono text-slate-300">[cta: …]</span> and{' '}
            <span className="font-mono text-slate-300">[tool: …]</span> blocks for
            you — no code, ever.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {dirty && <span className="telemetry text-amber-300">● UNSAVED CHANGES</span>}
          {notice && (
            <span
              className={cx(
                'inline-flex items-center gap-1.5 text-sm font-medium',
                notice.ok ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              {notice.ok && <CheckCircle2 className="h-4 w-4" />}
              {notice.text}
            </span>
          )}
          {draft?.id && (
            <a
              href={`/notes/${draft.id}`}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost !px-3 !py-2 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View page
            </a>
          )}
          {draft && selectedId && (
            <button
              type="button"
              className="btn-ghost !px-3 !py-2 text-xs !text-rose-400/90 hover:!text-rose-300"
              onClick={() =>
                armedDeleteId === draft.id ? void remove() : setArmedDeleteId(draft.id)
              }
              disabled={deleting}
            >
              {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {armedDeleteId === draft.id ? 'Confirm delete?' : 'Delete'}
            </button>
          )}
          <button className="btn-primary" onClick={save} disabled={saving || !draft}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save article
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between">{viewSwitch}</div>

      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* Article list */}
        <aside className="glass h-fit rounded-lg p-4">
          <button type="button" className="btn-primary w-full" onClick={startNew}>
            <Plus className="h-4 w-4" /> New article
          </button>
          <label className="relative mt-3 block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="Search posts…"
              className="input-dark !py-2 pl-8 text-sm"
            />
          </label>
          <div className="mt-2.5 flex gap-1.5">
            {(
              [
                ['all', 'All'],
                ['published', 'Published'],
                ['draft', 'Drafts'],
              ] as [StatusFilter, string][]
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={cx(
                  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                  statusFilter === value
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700/80 text-slate-400 hover:text-slate-200',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {filteredArticles.map((a) => {
              const selected = a.id === selectedId;
              const flags = seoFlags(a);
              const rowSeo = rowAnalysis.get(a.id);
              const problemCount = rowSeo?.problems.length ?? 0;
              const orphaned = a.published && (rowInbound.get(a.id) ?? 0) === 0;
              const stale = isStale(a);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => select(a.id)}
                  className={cx(
                    'w-full rounded-md border p-3 text-left transition-colors',
                    selected
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-slate-200">
                      {a.title || a.id}
                    </span>
                    {a.published ? (
                      <Eye className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    )}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span
                      className={cx(
                        'telemetry rounded px-1.5 py-0.5',
                        a.published
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-slate-500/15 text-slate-400',
                      )}
                    >
                      {a.published ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                    <span className="flex items-center gap-2">
                      {a.cornerstone && (
                        <Star
                          className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                          aria-label="Cornerstone post"
                        >
                          <title>Cornerstone post</title>
                        </Star>
                      )}
                      {flags.length > 0 && (
                        <span className="flex items-center gap-1">
                          {flags.map((f) => (
                            <span
                              key={f.key}
                              title={f.label}
                              className="h-2 w-2 rounded-full bg-amber-400/90"
                            />
                          ))}
                        </span>
                      )}
                      <span className="telemetry text-slate-600">#{a.order}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                    {problemCount > 0 ? (
                      <span className="font-medium text-rose-300">
                        ● {problemCount} SEO problem{problemCount > 1 ? 's' : ''}
                      </span>
                    ) : (
                      <span className="text-emerald-300/90">● SEO clear</span>
                    )}
                    {orphaned && (
                      <span
                        className="inline-flex items-center gap-1 text-violet-300"
                        title="Orphaned — no other post links here"
                      >
                        <span className="h-2 w-2 rounded-full border-2 border-violet-300" />
                        Orphaned
                      </span>
                    )}
                    {stale && (
                      <span
                        className="text-amber-300"
                        title="Not updated in 6+ months — worth a refresh pass"
                      >
                        Stale
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {articles.length === 0 && (
              <p className="p-3 text-sm text-slate-400">
                No articles yet. Create the first one — it appears on /notes once
                published.
              </p>
            )}
            {articles.length > 0 && filteredArticles.length === 0 && (
              <p className="p-3 text-sm text-slate-400">
                No posts match this search / filter.
              </p>
            )}
          </div>
          <p className="mt-3 border-t border-slate-800/80 pt-3 text-[11px] leading-relaxed text-slate-500">
            Amber dots flag quick SEO gaps — no meta description, no cover
            image, or no internal links in the body (hover a dot). The line
            under each post is the full analysis: problem count, an{' '}
            <span className="text-violet-300">Orphaned</span> mark when no
            other post links to it, <span className="text-amber-300">Stale</span>{' '}
            when untouched for 6+ months, and a star for cornerstone posts.
          </p>
        </aside>

        {/* Editor */}
        <div className="min-w-0">
          {!draft ? (
            <div className="glass flex flex-col items-center rounded-lg px-6 py-16 text-center">
              <p className="h-display text-base text-slate-300">No article selected</p>
              <p className="mt-2 max-w-sm text-sm text-slate-400">
                Pick an article from the list, or create a new one to start writing
                the next field note.
              </p>
              <button type="button" className="btn-ghost mt-5" onClick={startNew}>
                <Plus className="h-4 w-4" /> New article
              </button>
            </div>
          ) : (
            <section className="glass rounded-lg p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="h-display text-base">Article</h3>
                  <p className="mt-1 text-sm text-slate-400">
                    {countWords(draft.body)} words ·{' '}
                    {readingTimeMinutes(draft.body)} min read
                    {draft.updatedAt && (
                      <> · last saved {draft.updatedAt}</>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  className={cx(
                    'btn-ghost !px-3 !py-2 text-xs',
                    showPreview && '!border-emerald-500/50 !text-emerald-300',
                  )}
                  onClick={() => setShowPreview((v) => !v)}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {showPreview ? 'Hide preview' : 'Live preview'}
                </button>
              </div>

              <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
                {/* -------- main column -------- */}
                <div className="min-w-0 space-y-4">
                  <Field label="Title">
                    <input
                      className="input-dark"
                      placeholder="e.g. Why your ROAS fell — and what actually fixes it"
                      value={draft.title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                    />
                  </Field>
                  <Field label="Excerpt">
                    <textarea
                      rows={2}
                      className="input-dark"
                      placeholder="1–2 sentences shown on the /notes card and under the title."
                      value={draft.excerpt}
                      onChange={(e) => patch({ excerpt: e.target.value })}
                    />
                  </Field>
                  {aiBodyBanner && draft.body.trim() && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs font-medium leading-relaxed text-amber-200">
                      AI draft — read it, add your own experience, then
                      publish. Never publish an AI draft unedited.
                      {bodyAiBy && <> Last AI pass by {bodyAiBy}.</>}
                    </div>
                  )}
                  <div>
                    <span className="label-dark">Body</span>
                    {/* Toolbar */}
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className="btn-ghost !px-2.5 !py-1.5 text-xs"
                        onClick={() => insertText('## ')}
                        title="Insert a section heading"
                      >
                        <Heading2 className="h-3.5 w-3.5" /> Heading
                      </button>
                      <button
                        type="button"
                        className="btn-ghost !px-2.5 !py-1.5 text-xs"
                        onClick={() => insertText('- ')}
                        title="Start a bullet list line"
                      >
                        <List className="h-3.5 w-3.5" /> List
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          className="btn-ghost !px-2.5 !py-1.5 text-xs"
                          onClick={() => setOpenMenu(openMenu === 'link' ? null : 'link')}
                        >
                          <Link2 className="h-3.5 w-3.5" /> Link
                          <ChevronDown className="h-3 w-3" />
                        </button>
                        {openMenu === 'link' && (
                          <div className="absolute left-0 top-full z-20 mt-1 max-h-72 w-72 overflow-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-2xl">
                            <p className={menuGroupClass}>Service pages</p>
                            {SERVICE_LINES.map((l) => (
                              <button
                                key={l.id}
                                type="button"
                                className={menuItemClass}
                                onClick={() => insertLink(l.name, `/services/${l.id}`)}
                              >
                                {l.name}
                                <span className="block font-mono text-[10px] text-slate-500">
                                  /services/{l.id}
                                </span>
                              </button>
                            ))}
                            <p className={menuGroupClass}>Free tools</p>
                            {liveTools.map((t) => (
                              <button
                                key={t.slug}
                                type="button"
                                className={menuItemClass}
                                onClick={() => insertLink(t.name, `/tools/${t.slug}`)}
                              >
                                {t.name}
                                <span className="block font-mono text-[10px] text-slate-500">
                                  /tools/{t.slug}
                                </span>
                              </button>
                            ))}
                            <p className={menuGroupClass}>Other notes</p>
                            {articles
                              .filter((a) => a.id !== draft.id)
                              .map((a) => (
                                <button
                                  key={a.id}
                                  type="button"
                                  className={menuItemClass}
                                  onClick={() => insertLink(a.title || a.id, `/notes/${a.id}`)}
                                >
                                  {a.title || a.id}
                                  <span className="block font-mono text-[10px] text-slate-500">
                                    /notes/{a.id}
                                  </span>
                                </button>
                              ))}
                            {articles.length <= 1 && (
                              <p className="px-3 py-1.5 text-xs text-slate-500">
                                No other notes yet.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-ghost !px-2.5 !py-1.5 text-xs"
                        onClick={() =>
                          insertBlockLine('[video: VIDEO_ID]', [8, 16])
                        }
                        title="Insert a YouTube embed block — replace VIDEO_ID with the video's ID"
                      >
                        <Youtube className="h-3.5 w-3.5" /> Video
                      </button>
                      <div className="relative">
                        <button
                          type="button"
                          className="btn-ghost !px-2.5 !py-1.5 text-xs"
                          onClick={() => setOpenMenu(openMenu === 'cta' ? null : 'cta')}
                        >
                          Service card
                          <ChevronDown className="h-3 w-3" />
                        </button>
                        {openMenu === 'cta' && (
                          <div className="absolute left-0 top-full z-20 mt-1 max-h-72 w-64 overflow-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-2xl">
                            {SERVICE_LINES.map((l) => (
                              <button
                                key={l.id}
                                type="button"
                                className={menuItemClass}
                                onClick={() => {
                                  insertBlockLine(`[cta: ${l.id}]`);
                                  setOpenMenu(null);
                                }}
                              >
                                {l.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="relative">
                        <button
                          type="button"
                          className="btn-ghost !px-2.5 !py-1.5 text-xs"
                          onClick={() => setOpenMenu(openMenu === 'tool' ? null : 'tool')}
                        >
                          <Wrench className="h-3.5 w-3.5" /> Tool card
                          <ChevronDown className="h-3 w-3" />
                        </button>
                        {openMenu === 'tool' && (
                          <div className="absolute left-0 top-full z-20 mt-1 max-h-72 w-64 overflow-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-2xl">
                            {liveTools.map((t) => (
                              <button
                                key={t.slug}
                                type="button"
                                className={menuItemClass}
                                onClick={() => {
                                  insertBlockLine(`[tool: ${t.slug}]`);
                                  setOpenMenu(null);
                                }}
                              >
                                {t.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <textarea
                      ref={bodyRef}
                      rows={18}
                      className="input-dark font-mono text-[13px] leading-relaxed"
                      placeholder={
                        'Opening paragraph…\n\n## A section heading\n\nNext paragraph — link out with [the CAPI service](/services/capi)…\n\n- a bullet\n- another bullet'
                      }
                      value={draft.body}
                      onChange={(e) => patch({ body: e.target.value })}
                    />
                  </div>

                  {/* Case study fields */}
                  <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
                    <span className="telemetry text-cyan-400">CASE STUDY DETAILS</span>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      Fill these when this note is a case study (tag it &lsquo;case
                      study&rsquo;). They appear as labelled sections on the note
                      page, and the result line appears on the Case Studies page.
                    </p>
                    <div className="mt-3 grid gap-3">
                      <Field label="The client (type of business — a name only with permission)">
                        <input
                          className="input-dark"
                          value={draft.client ?? ''}
                          onChange={(e) => patch({ client: e.target.value })}
                        />
                      </Field>
                      <Field label="The problem">
                        <textarea
                          rows={2}
                          className="input-dark"
                          value={draft.problem ?? ''}
                          onChange={(e) => patch({ problem: e.target.value })}
                        />
                      </Field>
                      <Field label="What was done">
                        <textarea
                          rows={2}
                          className="input-dark"
                          value={draft.fix ?? ''}
                          onChange={(e) => patch({ fix: e.target.value })}
                        />
                      </Field>
                      <Field label="The result">
                        <textarea
                          rows={2}
                          className="input-dark"
                          value={draft.result ?? ''}
                          onChange={(e) => patch({ result: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                </div>

                {/* -------- rail -------- */}
                <div className="space-y-4">
                  <RailPanel title="PUBLISH">
                    <Field label="Article ID / slug (used in /notes/:id)">
                      <input
                        className="input-dark font-mono text-sm"
                        placeholder="why-your-roas-fell"
                        value={draft.id}
                        onChange={(e) => {
                          setIdTouched(true);
                          patch({ id: e.target.value });
                        }}
                        onBlur={() => patch({ id: slugify(draft.id) })}
                      />
                    </Field>
                    {slugTaken && (
                      <p className="-mt-2 text-xs leading-relaxed text-amber-300">
                        Another post already uses this slug — saving will
                        overwrite that post. Pick a different slug.
                      </p>
                    )}
                    {slugChanged && !slugTaken && (
                      <p className="-mt-2 text-xs leading-relaxed text-amber-300">
                        You are changing this post's slug: the old link{' '}
                        <span className="font-mono">/notes/{selectedId}</span>{' '}
                        will stop working once you save.
                      </p>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-300">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded accent-emerald-500"
                        checked={draft.published}
                        onChange={(e) => patch({ published: e.target.checked })}
                      />
                      Published (visible on /notes)
                    </label>
                    <label className="inline-flex cursor-pointer items-start gap-2 text-sm text-slate-300">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded accent-amber-400"
                        checked={draft.cornerstone === true}
                        onChange={(e) =>
                          patch({ cornerstone: e.target.checked || undefined })
                        }
                      />
                      <span>
                        Cornerstone
                        <span className="block text-xs text-slate-500">
                          A pillar post others should link to — it ranks first
                          in related notes and link suggestions.
                        </span>
                      </span>
                    </label>
                    <Field label="Publish date">
                      <input
                        type="date"
                        className="input-dark"
                        value={draft.publishedAt}
                        onChange={(e) => patch({ publishedAt: e.target.value })}
                      />
                    </Field>
                    <Field label="Display order (lower first)">
                      <input
                        type="number"
                        min={0}
                        className="input-dark"
                        value={draft.order}
                        onChange={(e) => patch({ order: Number(e.target.value) })}
                      />
                    </Field>
                    <Field label="Category">
                      <select
                        className="input-dark"
                        value={draft.category ?? ''}
                        onChange={(e) =>
                          patch({ category: e.target.value || undefined })
                        }
                      >
                        <option value="">No category</option>
                        {ARTICLE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Tags (comma-separated)">
                      <input
                        className="input-dark font-mono text-sm"
                        placeholder="meta capi, data quality"
                        value={tagsText}
                        onChange={(e) => {
                          setTagsText(e.target.value);
                          patch({
                            tags: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          });
                        }}
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {draft.published && draft.id && (
                        <a
                          href={`/notes/${draft.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-ghost !px-3 !py-2 text-xs"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> View live
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn-ghost !px-3 !py-2 text-xs"
                        onClick={() => void duplicate()}
                        disabled={!selectedId}
                        title={
                          selectedId
                            ? 'Copy this post into a new draft'
                            : 'Save the post first, then duplicate it'
                        }
                      >
                        <Copy className="h-3.5 w-3.5" /> Duplicate post
                      </button>
                    </div>
                  </RailPanel>

                  <RailPanel title="SEO">
                    {/* SEO starter kit — topic-first drafting. One topic
                        in, a full kit out, headed by the evidence that
                        fed it. Applied values land in the normal fields
                        below, so the live checklist scores them at once. */}
                    <div className="rounded-md border border-emerald-500/25 bg-emerald-500/5 p-3">
                      <span className="label-dark">Start from a topic</span>
                      <div className="mt-2 flex gap-1.5">
                        <input
                          className="input-dark min-w-0 flex-1"
                          placeholder="why GA4 conversions don't match Google Ads"
                          value={kitTopic}
                          onChange={(e) => setKitTopic(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void draftSeoKit();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn-ghost shrink-0 !px-2.5 !py-1.5 text-xs"
                          disabled={
                            aiBusy !== null ||
                            aiKey === undefined ||
                            !aiKey ||
                            !kitTopic.trim()
                          }
                          title={
                            aiKey === null
                              ? 'Add an AI provider key in the API Keys tab to enable the SEO starter kit'
                              : undefined
                          }
                          onClick={() => void draftSeoKit()}
                        >
                          {aiBusy === 'kit' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                          )}
                          Draft my SEO kit
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                        Drafted by AI from your topic, this post and your own
                        data — not live search volumes. No tool can promise a
                        ranking; this gives the post its strongest honest
                        start.
                      </p>
                      {aiKey === undefined ? (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Checking for an AI key…
                        </p>
                      ) : aiKey === null ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                          Add an AI provider key in the API Keys tab to switch on AI
                          drafting — the checklist below works fully without
                          it.
                        </p>
                      ) : null}
                      {kitError && (
                        <p className="mt-2 text-xs leading-relaxed text-rose-400">
                          {kitError}
                        </p>
                      )}
                      {kitError && kitRaw && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                            The assistant&rsquo;s raw answer
                          </summary>
                          <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-slate-900 p-2 text-[11px] leading-relaxed text-slate-400">
                            {kitRaw}
                          </pre>
                        </details>
                      )}
                      {kit && (
                        <div className="mt-3 space-y-2.5 border-t border-emerald-500/15 pt-3">
                          <div>
                            <p className="text-[11px] font-medium leading-relaxed text-slate-300">
                              {kit.line}
                            </p>
                            {kit.note && (
                              <p className="mt-0.5 text-[11px] leading-relaxed text-amber-300/90">
                                {kit.note}
                              </p>
                            )}
                            {kit.notes.length > 0 && (
                              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed text-slate-400">
                                {kit.notes.map((n) => (
                                  <li key={n}>{n}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                          {(kit.data.primaryKeyword ||
                            kit.data.relatedKeyphrases.length > 0 ||
                            kit.data.seoTitles.length > 0 ||
                            kit.data.metaDescription ||
                            kit.data.slug ||
                            kit.data.excerpt) && (
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              onClick={kitApplyAll}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              Apply all
                            </button>
                          )}
                          {kit.data.primaryKeyword && (
                            <div className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
                              <div className="min-w-0">
                                <p className="text-[11px] text-slate-500">
                                  Primary keyword
                                </p>
                                <p className="mt-0.5 text-xs font-medium text-slate-200">
                                  {kit.data.primaryKeyword}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn-ghost shrink-0 !px-2 !py-1 text-[11px]"
                                onClick={() => {
                                  patch({ focusKeyword: kit.data.primaryKeyword });
                                  updateKit((k) => ({ ...k, primaryKeyword: '' }));
                                }}
                              >
                                Apply
                              </button>
                            </div>
                          )}
                          {kit.data.relatedKeyphrases.length > 0 && (
                            <div className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
                              <div className="min-w-0">
                                <p className="text-[11px] text-slate-500">
                                  Related keyphrases
                                </p>
                                <p className="mt-0.5 text-xs font-medium leading-relaxed text-slate-200">
                                  {kit.data.relatedKeyphrases.join(', ')}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn-ghost shrink-0 !px-2 !py-1 text-[11px]"
                                onClick={() => {
                                  patch({
                                    relatedKeyphrases:
                                      kit.data.relatedKeyphrases.join(', '),
                                  });
                                  updateKit((k) => ({ ...k, relatedKeyphrases: [] }));
                                }}
                              >
                                Apply
                              </button>
                            </div>
                          )}
                          {kit.data.seoTitles.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] text-slate-500">
                                SEO titles — click to apply:
                              </p>
                              {kit.data.seoTitles.map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  className="block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                  onClick={() => {
                                    patch({ seoTitle: t });
                                    updateKit((k) => ({
                                      ...k,
                                      seoTitles: k.seoTitles.filter((x) => x !== t),
                                    }));
                                  }}
                                >
                                  {t}
                                  <span className="block text-[10px] text-slate-500">
                                    {t.length} characters
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                          {kit.data.metaDescription && (
                            <div>
                              <p className="text-[11px] text-slate-500">
                                Meta description — click to apply:
                              </p>
                              <button
                                type="button"
                                className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                onClick={() => {
                                  patch({ metaDescription: kit.data.metaDescription });
                                  updateKit((k) => ({ ...k, metaDescription: '' }));
                                }}
                              >
                                {kit.data.metaDescription}
                                <span className="block text-[10px] text-slate-500">
                                  {kit.data.metaDescription.length} characters
                                </span>
                              </button>
                            </div>
                          )}
                          {kit.data.slug && (
                            <div className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2">
                              <div className="min-w-0">
                                <p className="text-[11px] text-slate-500">
                                  Slug
                                </p>
                                <p className="mt-0.5 break-all font-mono text-xs text-slate-200">
                                  /notes/{kit.data.slug}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn-ghost shrink-0 !px-2 !py-1 text-[11px]"
                                onClick={() => {
                                  setIdTouched(true);
                                  patch({ id: kit.data.slug });
                                  updateKit((k) => ({ ...k, slug: '' }));
                                }}
                              >
                                Apply
                              </button>
                            </div>
                          )}
                          {kit.data.excerpt && (
                            <div>
                              <p className="text-[11px] text-slate-500">
                                Excerpt — click to apply:
                              </p>
                              <button
                                type="button"
                                className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                onClick={() => {
                                  patch({ excerpt: kit.data.excerpt });
                                  updateKit((k) => ({ ...k, excerpt: '' }));
                                }}
                              >
                                {kit.data.excerpt}
                                <span className="block text-[10px] text-slate-500">
                                  {kit.data.excerpt.length} characters
                                </span>
                              </button>
                            </div>
                          )}
                          {kit.data.internalLinks.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[11px] text-slate-500">
                                Internal links — insert drops the link into
                                the body at the cursor:
                              </p>
                              {kit.data.internalLinks.map((l) => (
                                <div
                                  key={l.slug}
                                  className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-medium text-slate-200">
                                      {articles.find((a) => a.id === l.slug)
                                        ?.title ?? l.slug}
                                    </p>
                                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                                      Anchor: “{l.anchor}”
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    className="btn-ghost shrink-0 !px-2 !py-1 text-[11px]"
                                    onClick={() => {
                                      insertLink(l.anchor, `/notes/${l.slug}`);
                                      updateKit((k) => ({
                                        ...k,
                                        internalLinks: k.internalLinks.filter(
                                          (x) => x.slug !== l.slug,
                                        ),
                                      }));
                                    }}
                                  >
                                    Insert link
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {/* AI article drafting — the brand formula: the AI
                        drafts, a polish pass shapes the rhythm, the
                        owner edits and publishes. A draft fills the body
                        UNPUBLISHED under a banner; replacing an existing
                        body takes the two-step inline confirm below. */}
                    <div className="rounded-md border border-violet-500/25 bg-violet-500/5 p-3">
                      <span className="label-dark">Write the article</span>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                        The full draft — 900–1,300 words from the topic above
                        (or the title), the SEO kit when you have drafted one,
                        and your experience notes. AI drafts; you edit and
                        publish. Nothing here goes out unedited.
                      </p>
                      <div className="mt-2.5">
                        <span className="label-dark">
                          Your experience notes (optional)
                        </span>
                        <textarea
                          rows={3}
                          className="input-dark mt-1"
                          placeholder="2–3 real bullets only you know — a client situation, a real number, a mistake you keep seeing. Woven in as field experience; without them the draft leaves [add your example] markers instead of inventing stories."
                          value={expNotes}
                          onChange={(e) => setExpNotes(e.target.value)}
                        />
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="btn-ghost !px-2.5 !py-1.5 text-xs"
                          disabled={
                            aiBusy !== null || aiKey === undefined || !aiKey
                          }
                          title={
                            aiKey === null
                              ? 'Add an AI provider key in the API Keys tab to enable article drafting'
                              : undefined
                          }
                          onClick={() => requestBodyAction('draft')}
                        >
                          {aiBusy === 'write-draft' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <PenLine className="h-3.5 w-3.5 text-violet-300" />
                          )}
                          Write the full draft
                        </button>
                        <button
                          type="button"
                          className="btn-ghost !px-2.5 !py-1.5 text-xs"
                          disabled={
                            aiBusy !== null || aiKey === undefined || !aiKey
                          }
                          title={
                            aiKey === null
                              ? 'Add an AI provider key in the API Keys tab to enable the polish pass'
                              : 'Human-rhythm pass over the current body — facts, blocks and links stay exactly as they are'
                          }
                          onClick={() => requestBodyAction('polish')}
                        >
                          {aiBusy === 'polish' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="h-3.5 w-3.5 text-violet-300" />
                          )}
                          Polish pass
                        </button>
                      </div>
                      {aiKey === undefined ? (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Checking for an AI key…
                        </p>
                      ) : aiKey === null ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                          Add an AI provider key in the API Keys tab to switch on AI
                          drafting — the checklist below works fully without
                          it.
                        </p>
                      ) : null}
                      {pendingBodyAction && (
                        <div className="mt-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5">
                          <p className="text-xs leading-relaxed text-amber-200">
                            {pendingBodyAction === 'draft'
                              ? 'Replace the current body with the AI draft?'
                              : 'Replace the current body with the polished version?'}
                          </p>
                          <div className="mt-2 flex gap-1.5">
                            <button
                              type="button"
                              className="btn-ghost !border-amber-500/40 !px-2.5 !py-1.5 text-xs !text-amber-200"
                              disabled={aiBusy !== null}
                              onClick={() =>
                                void (
                                  pendingBodyAction === 'draft'
                                    ? runWriteDraft()
                                    : runPolishPass()
                                )
                              }
                            >
                              {(aiBusy === 'write-draft' ||
                                aiBusy === 'polish') && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Yes, replace it
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => setPendingBodyAction(null)}
                            >
                              Keep mine
                            </button>
                          </div>
                        </div>
                      )}
                      {draftAiError && (
                        <p className="mt-2 text-xs leading-relaxed text-rose-400">
                          {draftAiError}
                        </p>
                      )}
                    </div>
                    <Field label="SEO title">
                      <input
                        className="input-dark"
                        placeholder="Defaults to the post title"
                        value={draft.seoTitle ?? ''}
                        onChange={(e) => patch({ seoTitle: e.target.value })}
                      />
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {(draft.seoTitle ?? '').length} characters · aim for
                        ~50–60
                      </span>
                    </Field>
                    <Field label="Meta description">
                      <textarea
                        rows={3}
                        className="input-dark"
                        placeholder="Defaults to the excerpt"
                        value={draft.metaDescription ?? ''}
                        onChange={(e) => patch({ metaDescription: e.target.value })}
                      />
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {(draft.metaDescription ?? '').length} characters · aim
                        for ~150–160
                      </span>
                    </Field>
                    <div>
                      <span className="label-dark">How it looks on Google</span>
                      <div className="rounded-md bg-white p-3.5">
                        <p className="truncate text-xs text-slate-500">
                          syncopsstudio.web.app › notes › {draft.id || 'your-slug'}
                        </p>
                        <p className="mt-0.5 truncate text-[17px] leading-snug text-[#1a0dab]">
                          {draft.seoTitle?.trim() ||
                            draft.title ||
                            'Your post title'}
                        </p>
                        <p className="mt-0.5 text-[13px] leading-relaxed text-slate-600">
                          {(
                            draft.metaDescription?.trim() ||
                            draft.excerpt ||
                            'Your meta description — or the excerpt — appears here.'
                          ).slice(0, 170)}
                        </p>
                      </div>
                    </div>
                    <div>
                      <span className="label-dark">How it looks on Facebook</span>
                      <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
                        {draft.coverDataUrl ? (
                          <img
                            src={draft.coverDataUrl}
                            alt=""
                            className="aspect-[1.91/1] w-full object-cover"
                          />
                        ) : (
                          <div className="flex aspect-[1.91/1] w-full items-center justify-center bg-slate-200 px-4 text-center text-xs text-slate-500">
                            No cover image — social shares show no picture
                          </div>
                        )}
                        <div className="p-3">
                          <p className="text-[11px] uppercase tracking-wide text-slate-500">
                            syncopsstudio.web.app
                          </p>
                          <p className="mt-0.5 truncate text-[15px] font-semibold text-slate-900">
                            {draft.seoTitle?.trim() || draft.title || 'Your post title'}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-slate-600">
                            {draft.metaDescription?.trim() ||
                              draft.excerpt ||
                              'Your meta description — or the excerpt — appears here.'}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div>
                      <span className="label-dark">How it looks on X</span>
                      <div className="flex overflow-hidden rounded-md border border-slate-200 bg-white">
                        {draft.coverDataUrl ? (
                          <img
                            src={draft.coverDataUrl}
                            alt=""
                            className="aspect-square w-24 shrink-0 object-cover"
                          />
                        ) : (
                          <div className="flex aspect-square w-24 shrink-0 items-center justify-center bg-slate-200 px-2 text-center text-[10px] text-slate-500">
                            No cover
                          </div>
                        )}
                        <div className="min-w-0 p-3">
                          <p className="truncate text-[14px] font-semibold text-slate-900">
                            {draft.seoTitle?.trim() || draft.title || 'Your post title'}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-slate-600">
                            {draft.metaDescription?.trim() ||
                              draft.excerpt ||
                              'Your meta description — or the excerpt — appears here.'}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            syncopsstudio.web.app
                          </p>
                        </div>
                      </div>
                    </div>
                    <Field label="Focus keyphrase">
                      <input
                        className="input-dark"
                        placeholder="e.g. meta capi setup"
                        value={draft.focusKeyword ?? ''}
                        onChange={(e) => patch({ focusKeyword: e.target.value })}
                      />
                    </Field>
                    <Field label="Related keyphrases (up to 3, comma-separated)">
                      <input
                        className="input-dark"
                        placeholder="e.g. server-side tracking, events manager"
                        value={draft.relatedKeyphrases ?? ''}
                        onChange={(e) => patch({ relatedKeyphrases: e.target.value })}
                      />
                    </Field>

                    {/* Deterministic analysis (Part 5) */}
                    {analysis && (
                      <div className="border-t border-slate-800/80 pt-3">
                        <span className="label-dark">SEO & readability analysis</span>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          Guidance, not a score — plain-English checks computed
                          from the post itself. Write for the reader first.
                        </p>
                        {(
                          [
                            ['Problems', analysis.problems, 'text-rose-300', 'bg-rose-400'],
                            ['Improvements', analysis.improvements, 'text-amber-300', 'bg-amber-400'],
                            ['Good results', analysis.good, 'text-emerald-300', 'bg-emerald-400'],
                          ] as const
                        ).map(([groupLabel, items, textClass, dotClass]) =>
                          items.length > 0 ? (
                            <div key={groupLabel} className="mt-3">
                              <p className={cx('text-xs font-semibold', textClass)}>
                                {groupLabel} · {items.length}
                              </p>
                              <ul className="mt-1.5 space-y-2">
                                {items.map((f) => (
                                  <li
                                    key={f.label}
                                    className="flex items-start gap-2 text-xs leading-relaxed text-slate-300"
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', dotClass)}
                                    />
                                    <span>
                                      {f.label}
                                      {f.detail && (
                                        <span className="block text-slate-500">
                                          {f.detail}
                                        </span>
                                      )}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null,
                        )}
                        <p className="mt-3 text-[11px] text-slate-500">
                          {analysis.wordCount} words
                          {analysis.flesch !== null &&
                            ` · Flesch reading ease ${analysis.flesch}`}
                          {' '}· Linked from: {analysis.inboundLinks} post
                          {analysis.inboundLinks === 1 ? '' : 's'}
                        </p>
                      </div>
                    )}

                    {/* Internal linking suggestions */}
                    {analysis && analysis.suggestions.length > 0 && (
                      <div className="border-t border-slate-800/80 pt-3">
                        <span className="label-dark">Link to these posts</span>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          Suggested from shared tags, category and your
                          keyphrase — cornerstones first. Insert drops the link
                          into the body at the cursor.
                        </p>
                        <div className="mt-2 space-y-2">
                          {analysis.suggestions.map((s) => (
                            <div
                              key={s.id}
                              className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-slate-200">
                                  {s.cornerstone && (
                                    <Star className="mr-1 inline h-3 w-3 fill-amber-400 text-amber-400" />
                                  )}
                                  {s.title}
                                </p>
                                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                                  {s.reason}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="btn-ghost !px-2 !py-1 text-[11px]"
                                onClick={() => insertLink(s.title, `/notes/${s.id}`)}
                              >
                                Insert link
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* AI assist (Part 6) */}
                    <div className="border-t border-slate-800/80 pt-3">
                      <span className="label-dark inline-flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                        AI assist — Studio Assistant
                      </span>
                      {aiKey === undefined ? (
                        <p className="mt-1.5 text-xs text-slate-500">
                          Checking for an AI key…
                        </p>
                      ) : aiKey === null ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                          Add an AI provider key in the API Keys tab to switch on AI
                          drafting — the SEO suite above works fully without it.
                        </p>
                      ) : (
                        <div className="mt-2">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => void aiSuggestTitles()}
                            >
                              {aiBusy === 'titles' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Suggest SEO titles
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => void aiDraftMeta()}
                            >
                              {aiBusy === 'meta' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Draft meta description
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => void aiSuggestKeyphrases()}
                            >
                              {aiBusy === 'keyphrases' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Suggest keyphrases
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => void aiSuggestExcerpt()}
                            >
                              {aiBusy === 'excerpt' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Suggest excerpt
                            </button>
                            <button
                              type="button"
                              className="btn-ghost !px-2.5 !py-1.5 text-xs"
                              disabled={aiBusy !== null}
                              onClick={() => void aiSuggestFromEvidence()}
                            >
                              {aiBusy === 'evidence' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              Suggest from real search data
                            </button>
                          </div>
                          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                            AI drafts — check before use. Nothing is applied or
                            saved until you click a suggestion.
                          </p>
                          {aiError && (
                            <p className="mt-2 text-xs leading-relaxed text-rose-400">
                              {aiError}
                            </p>
                          )}
                          {aiError && aiRaw && (
                            <details className="mt-2">
                              <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                                The assistant&rsquo;s raw answer
                              </summary>
                              <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-slate-900 p-2 text-[11px] leading-relaxed text-slate-400">
                                {aiRaw}
                              </pre>
                            </details>
                          )}
                          {evidenceNote && (
                            <p className="mt-2 text-xs leading-relaxed text-slate-400">
                              {evidenceNote}
                            </p>
                          )}
                          {evidence && (
                            <div className="mt-2 space-y-2">
                              <p className="text-[11px] font-medium text-slate-400">
                                Based on {evidence.queryCount} real quer
                                {evidence.queryCount === 1 ? 'y' : 'ies'} from Search
                                Console, last 28 days · by {evidence.by} — click
                                to apply:
                              </p>
                              {evidence.titles.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[11px] text-slate-500">
                                    SEO titles, led by your striking-distance
                                    queries:
                                  </p>
                                  {evidence.titles.map((t) => (
                                    <button
                                      key={t}
                                      type="button"
                                      className="block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                      onClick={() => {
                                        patch({ seoTitle: t });
                                        setEvidence((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                titles: prev.titles.filter(
                                                  (x) => x !== t,
                                                ),
                                              }
                                            : prev,
                                        );
                                      }}
                                    >
                                      {t}
                                      <span className="block text-[10px] text-slate-500">
                                        {t.length} characters
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                              {evidence.meta && (
                                <div>
                                  <p className="text-[11px] text-slate-500">
                                    Meta description, aimed at the weak-click
                                    queries:
                                  </p>
                                  <button
                                    type="button"
                                    className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                    onClick={() => {
                                      patch({ metaDescription: evidence.meta });
                                      setEvidence((prev) =>
                                        prev ? { ...prev, meta: '' } : prev,
                                      );
                                    }}
                                  >
                                    {evidence.meta}
                                    <span className="block text-[10px] text-slate-500">
                                      {evidence.meta.length} characters
                                    </span>
                                  </button>
                                </div>
                              )}
                              {evidence.links.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[11px] text-slate-500">
                                    Internal links — insert drops the link into
                                    the body at the cursor:
                                  </p>
                                  {evidence.links.map((l) => (
                                    <div
                                      key={l.id}
                                      className="flex items-start justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2"
                                    >
                                      <div className="min-w-0">
                                        <p className="truncate text-xs font-medium text-slate-200">
                                          {l.title}
                                        </p>
                                        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                                          Anchor: “{l.anchor}”
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        className="btn-ghost !px-2 !py-1 text-[11px]"
                                        onClick={() => {
                                          insertLink(l.anchor, `/notes/${l.id}`);
                                          setEvidence((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  links: prev.links.filter(
                                                    (x) => x.id !== l.id,
                                                  ),
                                                }
                                              : prev,
                                          );
                                        }}
                                      >
                                        Insert link
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          {aiTitles.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              <p className="text-[11px] font-medium text-slate-400">
                                SEO title suggestions — click to apply:
                              </p>
                              {aiTitles.map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  className="block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                  onClick={() => {
                                    patch({ seoTitle: t });
                                    setAiTitles((prev) => prev.filter((x) => x !== t));
                                  }}
                                >
                                  {t}
                                  <span className="block text-[10px] text-slate-500">
                                    {t.length} characters
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                          {aiMeta && (
                            <div className="mt-2">
                              <p className="text-[11px] font-medium text-slate-400">
                                Meta description draft — click to apply:
                              </p>
                              <button
                                type="button"
                                className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                onClick={() => {
                                  patch({ metaDescription: aiMeta });
                                  setAiMeta('');
                                }}
                              >
                                {aiMeta}
                                <span className="block text-[10px] text-slate-500">
                                  {aiMeta.length} characters
                                </span>
                              </button>
                            </div>
                          )}
                          {aiKeys && (
                            <div className="mt-2">
                              <p className="text-[11px] font-medium text-slate-400">
                                Keyphrase suggestions — click to apply:
                              </p>
                              <button
                                type="button"
                                className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                onClick={() => {
                                  patch({
                                    focusKeyword: aiKeys.focus,
                                    relatedKeyphrases: aiKeys.related.join(', '),
                                  });
                                  setAiKeys(null);
                                }}
                              >
                                Focus: {aiKeys.focus}
                                {aiKeys.related.length > 0 && (
                                  <span className="block text-[11px] text-slate-400">
                                    Related: {aiKeys.related.join(', ')}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                          {aiExcerpt && (
                            <div className="mt-2">
                              <p className="text-[11px] font-medium text-slate-400">
                                Excerpt draft — click to apply:
                              </p>
                              <button
                                type="button"
                                className="mt-1 block w-full rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-left text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
                                onClick={() => {
                                  patch({ excerpt: aiExcerpt });
                                  setAiExcerpt('');
                                }}
                              >
                                {aiExcerpt}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Slug history & hosting redirects */}
                    <div className="border-t border-slate-800/80 pt-3">
                      <span className="label-dark">Slug history & redirects</span>
                      {articles.filter((a) => a.previousSlugs?.length).length === 0 ? (
                        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                          No post has been renamed yet. When a slug changes on
                          save, the old slug is recorded here with the redirect
                          it needs.
                        </p>
                      ) : (
                        articles
                          .filter((a) => a.previousSlugs?.length)
                          .map((a) => (
                            <div key={a.id} className="mt-2 space-y-2">
                              {(a.previousSlugs ?? []).map((old) => (
                                <div key={old}>
                                  <p className="text-xs text-slate-300">
                                    /notes/{old} → /notes/{a.id}
                                  </p>
                                  <code className="mt-1 block overflow-x-auto whitespace-nowrap rounded bg-slate-900 px-2 py-1.5 font-mono text-[11px] text-emerald-300">
                                    {`{ "source": "/notes/${old}", "destination": "/notes/${a.id}", "type": 301 }`}
                                  </code>
                                </div>
                              ))}
                            </div>
                          ))
                      )}
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                        Add each line to the “redirects” array in firebase.json —
                        hosting redirects are applied on the next code push, not
                        instantly from this console.
                      </p>
                    </div>
                  </RailPanel>

                  <RailPanel title="VIDEO">
                    <Field label="YouTube link or video ID">
                      <input
                        className="input-dark font-mono text-sm"
                        placeholder="Paste a full link — the ID is pulled out"
                        value={videoInput}
                        onChange={(e) => {
                          setVideoInput(e.target.value);
                          const id = extractYoutubeId(e.target.value);
                          if (id) patch({ videoYoutubeId: id });
                          else if (!e.target.value.trim())
                            patch({ videoYoutubeId: undefined });
                        }}
                      />
                    </Field>
                    {videoInput.trim() && !isValidYoutubeId(draft.videoYoutubeId) && (
                      <p className="-mt-2 text-xs text-amber-300">
                        No valid video ID found in that yet — paste a full
                        YouTube link or the 11-character ID.
                      </p>
                    )}
                    {isValidYoutubeId(draft.videoYoutubeId) && (
                      <div>
                        <img
                          src={`https://i.ytimg.com/vi/${draft.videoYoutubeId}/hqdefault.jpg`}
                          alt="Video thumbnail preview"
                          className="aspect-video w-full rounded-md border border-slate-800 object-cover"
                        />
                        <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                          Video ID: {draft.videoYoutubeId} · shows above the
                          post body, tap-to-play
                        </p>
                      </div>
                    )}
                    <Field label="Video title / caption">
                      <input
                        className="input-dark"
                        placeholder="e.g. Watch: the repair, walked through"
                        value={draft.videoTitle ?? ''}
                        onChange={(e) => patch({ videoTitle: e.target.value })}
                      />
                    </Field>
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      This is where a Creative Learning Pro video (or any
                      YouTube video) gets attached to the post it belongs with.
                    </p>
                  </RailPanel>

                  <RailPanel title="COVER IMAGE">
                    {draft.coverDataUrl ? (
                      <div>
                        <img
                          src={draft.coverDataUrl}
                          alt="Cover preview"
                          className="aspect-[16/9] w-full rounded-md object-cover"
                        />
                        <button
                          type="button"
                          className="mt-3 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                          onClick={() => patch({ coverDataUrl: undefined })}
                        >
                          Remove cover image
                        </button>
                      </div>
                    ) : (
                      <input
                        type="file"
                        accept="image/*"
                        className="input-dark"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          try {
                            const url = await imageFileToDataUrl(f);
                            if (url.length > 900_000) {
                              setNotice({
                                ok: false,
                                text: 'That image is too large even after compression — please use a smaller image.',
                              });
                              return;
                            }
                            patch({ coverDataUrl: url });
                          } catch {
                            setNotice({ ok: false, text: 'Could not read that image file.' });
                          }
                        }}
                      />
                    )}
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Shown at the top of the note and on its card — and it
                      doubles as the social-share image when the post is
                      linked. Compressed automatically, no hosting cost.
                    </p>
                  </RailPanel>

                  <RailPanel title="PROOF IMAGES">
                    {(draft.proofImages ?? []).map((p, i) => (
                      <div key={i}>
                        <img
                          src={p.src}
                          alt={p.caption || `Proof image ${i + 1}`}
                          className="aspect-[16/9] w-full rounded-md object-cover"
                        />
                        <input
                          className="input-dark mt-2"
                          placeholder="Caption — what this screenshot proves"
                          value={p.caption}
                          onChange={(e) => {
                            const next = [...(draft.proofImages ?? [])];
                            next[i] = { ...next[i], caption: e.target.value };
                            patch({ proofImages: next });
                          }}
                        />
                        <button
                          type="button"
                          className="mt-2 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                          onClick={() => {
                            if (armedProofIdx !== i) {
                              setArmedProofIdx(i);
                              return;
                            }
                            const next = (draft.proofImages ?? []).filter(
                              (_, j) => j !== i,
                            );
                            patch({
                              proofImages: next.length ? next : undefined,
                            });
                            setArmedProofIdx(null);
                          }}
                        >
                          {armedProofIdx === i
                            ? 'Click again to remove this proof image'
                            : 'Remove proof image'}
                        </button>
                      </div>
                    ))}
                    {(draft.proofImages ?? []).length < MAX_PROOF_IMAGES ? (
                      <input
                        type="file"
                        accept="image/*"
                        className="input-dark"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          try {
                            const url = await imageFileToDataUrl(f);
                            if (url.length > 900_000) {
                              setNotice({
                                ok: false,
                                text: 'That image is too large even after compression — please use a smaller image.',
                              });
                              return;
                            }
                            patch({
                              proofImages: [
                                ...(draft.proofImages ?? []),
                                { src: url, caption: '', ...(proofImageDimensions(url) ?? {}) },
                              ],
                            });
                          } catch {
                            setNotice({ ok: false, text: 'Could not read that image file.' });
                          }
                        }}
                      />
                    ) : (
                      <p className="text-xs text-slate-400">
                        Gallery full — {MAX_PROOF_IMAGES} proof images is the
                        maximum per note.
                      </p>
                    )}
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Screenshots from the live job, shown under the note in a
                      “Verified in the platform” gallery (up to{' '}
                      {MAX_PROOF_IMAGES}). One caption each — platform, event,
                      result. Client details must be blurred or covered
                      before upload unless they are already public.
                    </p>
                  </RailPanel>
                </div>
              </div>

              {/* Live preview */}
              {showPreview && (
                <div className="mt-6 rounded-lg border border-slate-800 bg-slate-950 p-5 sm:p-7">
                  <p className="telemetry text-slate-500">
                    LIVE PREVIEW — AS VISITORS SEE IT
                  </p>
                  <h3 className="h-display mt-4 text-2xl leading-tight sm:text-3xl">
                    {draft.title || 'Untitled post'}
                  </h3>
                  {draft.excerpt && (
                    <p className="mt-3 max-w-2xl leading-relaxed text-slate-400">
                      {draft.excerpt}
                    </p>
                  )}
                  {isValidYoutubeId(draft.videoYoutubeId) && (
                    <div className="mt-6">
                      <YouTubeEmbed
                        youtubeId={draft.videoYoutubeId}
                        title={draft.videoTitle}
                      />
                    </div>
                  )}
                  <div className="mt-8">
                    <ArticleBody body={draft.body} />
                  </div>
                </div>
              )}

              <div className="mt-5 flex items-center gap-2 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
                <Trash2 className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                Honest copy only — no invented client stats or results. Real
                mechanics, real numbers, or leave it out.
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
