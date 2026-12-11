import { TOOLS } from '../data/tools';
import { useSiteConfig } from './siteConfig';
import { applyToolVisibility, liveTools, publicTools } from './toolVisibility';
import type { PublicTool } from './toolVisibility';

/**
 * Reactive tool lists — the console-saved `toolVisibility` map (from
 * `platformConfig/public`, via useSiteConfig) merged over the code
 * defaults in data/tools.ts. Mirrors usePublicExtensions() in
 * src/lib/extensions.ts: same Firestore → localStorage mirror → code
 * defaults resolution, same return shape.
 *
 * First paint renders the code defaults; the saved map lands a moment
 * later when the config store boots — the same config-wins behaviour
 * as the service lines, so a hidden tool can flash briefly on a cold
 * load before the saved map arrives.
 */

export type { PublicTool };

/** Public list: live + coming soon, hidden filtered out. Used by the hub. */
export function usePublicTools(): {
  tools: PublicTool[];
  loading: boolean;
  refresh: () => Promise<unknown>;
} {
  const { config, loading, refresh } = useSiteConfig();
  return {
    tools: publicTools(TOOLS, config.toolVisibility),
    loading,
    refresh,
  };
}

/** Full list, hidden included, with effective statuses. Used by the console tab and the route gate. */
export function useAllTools(): {
  tools: PublicTool[];
  loading: boolean;
  refresh: () => Promise<unknown>;
} {
  const { config, loading, refresh } = useSiteConfig();
  return {
    tools: applyToolVisibility(TOOLS, config.toolVisibility),
    loading,
    refresh,
  };
}

/** Live only. Used where a link must work (menus, article pickers). */
export function useLiveTools(): {
  tools: PublicTool[];
  loading: boolean;
  refresh: () => Promise<unknown>;
} {
  const { config, loading, refresh } = useSiteConfig();
  return {
    tools: liveTools(TOOLS, config.toolVisibility),
    loading,
    refresh,
  };
}
