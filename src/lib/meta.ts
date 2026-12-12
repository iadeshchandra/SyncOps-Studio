import { useEffect } from 'react';

/**
 * Per-page SEO meta management for the SPA.
 *
 * `setPageMeta` updates the document title plus the description / Open
 * Graph / Twitter Card tags, creating any tag that is missing from
 * index.html. `usePageMeta` is the React hook wrapper used by pages.
 */

function upsertMeta(
  selector: string,
  attributes: Record<string, string>,
  content: string
): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    for (const [key, value] of Object.entries(attributes)) {
      el.setAttribute(key, value);
    }
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function setPageMeta(title: string, description: string): void {
  // A console-saved SEO entry with blank fields must never erase the
  // served title/description (the homepage PSI failure): blanks mean
  // "not set", so the existing/code-default values stay in place.
  if (!title.trim() || !description.trim()) return;
  document.title = title;
  // Canonical + og:url follow the actual route, so shares of /work, /notes
  // or /compare no longer canonicalise to the homepage (D-6).
  const url = window.location.origin + window.location.pathname;
  upsertMeta('meta[property="og:url"]', { property: 'og:url' }, url);
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', url);
  upsertMeta('meta[name="description"]', { name: 'description' }, description);
  upsertMeta('meta[property="og:title"]', { property: 'og:title' }, title);
  upsertMeta(
    'meta[property="og:description"]',
    { property: 'og:description' },
    description
  );
  upsertMeta('meta[property="og:type"]', { property: 'og:type' }, 'website');
  upsertMeta(
    'meta[name="twitter:card"]',
    { name: 'twitter:card' },
    'summary_large_image'
  );
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, title);
  upsertMeta(
    'meta[name="twitter:description"]',
    { name: 'twitter:description' },
    description
  );
}

/* ---------------- Article / page-level SEO helpers ----------------- */

/** Point the canonical link at an explicit URL (not the current route). */
export function setCanonical(url: string): void {
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    document.head.appendChild(canonical);
  }
  canonical.setAttribute('href', url);
}

/** Override the og:type set by setPageMeta (e.g. 'article' for notes). */
export function setOgType(type: string): void {
  upsertMeta('meta[property="og:type"]', { property: 'og:type' }, type);
}

/**
 * Set (or, with null, remove) the social share image — og:image and
 * twitter:image together. Callers are responsible for only passing
 * reasonably sized images.
 */
export function setMetaImage(url: string | null): void {
  const selectors: [string, Record<string, string>][] = [
    ['meta[property="og:image"]', { property: 'og:image' }],
    ['meta[name="twitter:image"]', { name: 'twitter:image' }],
  ];
  for (const [selector, attrs] of selectors) {
    if (url) {
      upsertMeta(selector, attrs, url);
    } else {
      document.head.querySelector(selector)?.remove();
    }
  }
}

/**
 * Inject (or replace) a JSON-LD script by id. The payload is written
 * via textContent only — never innerHTML. Returns a cleanup that
 * removes the script.
 */
export function injectJsonLd(id: string, data: unknown): () => void {
  let el = document.head.querySelector<HTMLScriptElement>(`script#${CSS.escape(id)}`);
  if (!el) {
    el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = id;
    document.head.appendChild(el);
  }
  el.textContent = JSON.stringify(data);
  return () => {
    el.remove();
  };
}

/**
 * Injects a JSON-LD structured-data block (by id) for the lifetime of
 * the component — used for FAQPage schema so search engines can show
 * the questions directly in results. Removed on unmount.
 */
export function useJsonLd(id: string, data: unknown): void {
  useEffect(() => {
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.id = id;
    el.textContent = JSON.stringify(data);
    document.head.appendChild(el);
    return () => {
      el.remove();
    };
  }, [id, data]);
}

import { useSiteConfig } from './siteConfig';
import { PAGE_SEO, type SeoKey } from '../data/content';

/** Site-wide default share image (also baked into index.html). */
export const DEFAULT_OG_IMAGE = 'https://syncopsstudio.web.app/og-image.png';

/**
 * Page meta from the console-managed SEO settings, with code
 * defaults. Blank saved title/description/ogImage mean "not set"
 * and never erase the defaults (the 2026-12-11 homepage lesson,
 * extended to the share image 2026-12-12).
 */
export function useConfigPageMeta(key: SeoKey): void {
  const { config } = useSiteConfig();
  const seo = config.seo?.[key];
  usePageMeta(
    seo?.title?.trim() ? seo.title : PAGE_SEO[key].title,
    seo?.description?.trim() ? seo.description : PAGE_SEO[key].description,
  );
  const ogImage = seo?.ogImage?.trim() ? seo.ogImage.trim() : DEFAULT_OG_IMAGE;
  useEffect(() => {
    setMetaImage(ogImage);
  }, [ogImage]);
}

export function usePageMeta(title: string, description: string): void {
  useEffect(() => {
    setPageMeta(title, description);
  }, [title, description]);
}
