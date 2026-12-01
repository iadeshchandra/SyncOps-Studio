import type { Article } from '../data/articles';

/**
 * Pure date bucketing for the blog analytics view — growth over time,
 * counted from the posts' own publishedAt dates. No clock reads inside
 * (the caller passes `now`), no invented numbers: a bucket counts only
 * posts whose publishedAt actually falls inside it.
 */

export interface MonthBucket {
  /** 'yyyy-mm' */
  key: string;
  /** 'Dec 2026' */
  label: string;
  count: number;
}

export interface WeekBucket {
  /** Monday of the week, 'yyyy-mm-dd' */
  startIso: string;
  /** '8 Dec' */
  label: string;
  count: number;
  /** True for the week containing `now` — still in progress. */
  current: boolean;
}

function isoOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date | null {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Published posts per calendar month for the last `months` months,
 *  oldest first, including the current month. */
export function postsPerMonth(articles: Article[], months = 6, now = new Date()): MonthBucket[] {
  const published = articles.filter((a) => a.published);
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const first = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = isoOf(first).slice(0, 7);
    buckets.push({
      key,
      label: first.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      count: published.filter((a) => (a.publishedAt ?? '').startsWith(key)).length,
    });
  }
  return buckets;
}

function startOfWeekMonday(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0 … Sunday = 6
  x.setDate(x.getDate() - dow);
  return x;
}

/** Published posts per week (weeks start Monday) for the last `weeks`
 *  weeks, oldest first. The final bucket is the current, unfinished
 *  week and is flagged `current` so the UI never judges it as missed. */
export function weeklyCadence(articles: Article[], weeks = 12, now = new Date()): WeekBucket[] {
  const dates = articles
    .filter((a) => a.published)
    .map((a) => parseIsoDate(a.publishedAt ?? ''))
    .filter((d): d is Date => d !== null);
  const thisMonday = startOfWeekMonday(now);
  const buckets: WeekBucket[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(thisMonday);
    start.setDate(start.getDate() - 7 * i);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    buckets.push({
      startIso: isoOf(start),
      label: start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      count: dates.filter((d) => d >= start && d < end).length,
      current: i === 0,
    });
  }
  return buckets;
}

/** Markdown links in a body that point at the site's own content —
 *  /notes/…, /services/… or /tools/… — the outbound internal links a
 *  post gives its readers (and crawlers) to follow. */
export function countOutboundInternalLinks(body: string): number {
  const re = /\[[^\]]+\]\(\/(?:notes|services|tools)(?:\/[^)\s]*)?\)/g;
  return (body ?? '').match(re)?.length ?? 0;
}
