import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useArticles } from '../lib/articles';

export interface RelatedNoteLink {
  slug: string;
  /** Short descriptive lead-in — the note's real title renders under it. */
  anchor: string;
}

/**
 * Reciprocal field-note links for service and tool pages (blog SEO
 * research §1.5): the pages that sell the fix link down to the notes
 * that prove the expertise, so no note is reachable only from the
 * index. Resolved against the live published shelf — a slug that is
 * unpublished or renamed simply drops out, never a dead link.
 */
export default function RelatedNotes({
  heading = 'From the field notes',
  links,
}: {
  heading?: string;
  links: RelatedNoteLink[];
}) {
  const { articles } = useArticles();
  const found = links
    .map((l) => ({ ...l, article: articles.find((a) => a.id === l.slug) }))
    .filter((x) => x.article);
  if (found.length === 0) return null;
  return (
    <div className="mt-12 border-t border-slate-800/80 pt-8">
      <p className="eyebrow mb-4">{heading}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {found.map(({ slug, anchor, article }) => (
          <Link
            key={slug}
            to={`/notes/${slug}`}
            className="group rounded-md border border-slate-800 bg-slate-900/40 px-4 py-3 transition-colors hover:border-slate-600"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-slate-200 transition-colors group-hover:text-white">
                {anchor}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-slate-500 transition-colors group-hover:text-emerald-300" />
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-500">
              {article!.title}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
