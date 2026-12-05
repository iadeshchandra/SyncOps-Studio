import { TOOLS, type ToolMeta, type ToolVisibility, type ToolVisibilityMap } from '../data/tools';

/**
 * Tool visibility — the pure merge between the code defaults in
 * data/tools.ts and the owner-saved override map in
 * `platformConfig/public` (`toolVisibility`, see src/lib/siteConfig.ts).
 *
 * This module is deliberately dependency-free (types only): the golden
 * battery compiles it standalone, and the React hooks live in
 * src/lib/tools.ts.
 *
 * Rules:
 *   - A saved entry wins for its slug; an absent slug keeps its code
 *     default; an unknown slug in the map is ignored (a renamed tool's
 *     stale entry can never surface a phantom tool).
 *   - Only 'live' | 'soon' | 'hidden' are valid saved values — anything
 *     else (a typo, a stale value, a non-string) falls back to the code
 *     default, never to a broken state.
 */

export type { ToolVisibility, ToolVisibilityMap };

/** A code tool with its effective (merged) status. */
export type PublicTool = Omit<ToolMeta, 'status'> & { status: ToolVisibility };

export function isToolVisibility(value: unknown): value is ToolVisibility {
  return value === 'live' || value === 'soon' || value === 'hidden';
}

/** The effective status of one tool: saved override wins, else the code default. */
export function effectiveToolStatus(
  tool: Pick<ToolMeta, 'slug' | 'status'>,
  saved?: ToolVisibilityMap | null,
): ToolVisibility {
  const override = saved?.[tool.slug];
  return isToolVisibility(override) ? override : tool.status;
}

/** The code list with each tool's effective status applied. Unknown slugs in the map never appear. */
export function applyToolVisibility(
  tools: ToolMeta[],
  saved?: ToolVisibilityMap | null,
): PublicTool[] {
  return tools.map((tool) => ({ ...tool, status: effectiveToolStatus(tool, saved) }));
}

/** Public list: everything except hidden (live + coming soon). Used by the hub. */
export function publicTools(tools: ToolMeta[], saved?: ToolVisibilityMap | null): PublicTool[] {
  return applyToolVisibility(tools, saved).filter((t) => t.status !== 'hidden');
}

/** Live only. Used by the menus and anywhere a link must work. */
export function liveTools(tools: ToolMeta[], saved?: ToolVisibilityMap | null): PublicTool[] {
  return applyToolVisibility(tools, saved).filter((t) => t.status === 'live');
}

/**
 * Sanitise a map before saving: drops unknown slugs and invalid values,
 * so the stored map only ever holds real tools with real statuses. An
 * entry equal to the tool's code default is dropped too — the map stays
 * sparse, and an empty map means "code defaults" everywhere.
 */
export function cleanToolVisibilityMap(
  value: ToolVisibilityMap | null | undefined,
  tools: ToolMeta[] = TOOLS,
): ToolVisibilityMap {
  if (!value) return {};
  const bySlug = new Map(tools.map((t) => [t.slug, t.status]));
  const clean: ToolVisibilityMap = {};
  for (const [slug, status] of Object.entries(value)) {
    const codeStatus = bySlug.get(slug);
    if (codeStatus === undefined) continue;
    if (!isToolVisibility(status)) continue;
    if (status === codeStatus) continue;
    clean[slug] = status;
  }
  return clean;
}
