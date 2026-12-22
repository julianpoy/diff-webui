import { useEffect, useState } from 'react';
import { z } from 'zod';
import { persistentStore, useStore } from './store.ts';

const settingsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).catch('system'),
  wrap: z.boolean().catch(true),
  fontSize: z.number().int().min(10).max(18).catch(12),
  lineNumbers: z.enum(['auto', 'both', 'single']).catch('auto'),
  autoRefresh: z.boolean().catch(false),
  fileList: z.enum(['tree', 'flat']).catch('tree'),
  layout: z.enum(['unified', 'split']).catch('unified'),
  clearAfterCopy: z.boolean().catch(false),
  showOnlyNew: z.boolean().catch(false),
});

export type Settings = z.infer<typeof settingsSchema>;

export const settingsStore = persistentStore(
  'diff-webui:settings',
  settingsSchema,
  settingsSchema.parse({}),
);

export function useSettings(): Settings {
  return useStore(settingsStore);
}

export function updateSettings(patch: Partial<Settings>) {
  settingsStore.update((previous) => ({ ...previous, ...patch }));
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const listener = () => setMatches(media.matches);
    listener();
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [query]);
  return matches;
}

export function useResolvedTheme(): 'light' | 'dark' {
  const { theme } = useSettings();
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  if (theme === 'system') return prefersDark ? 'dark' : 'light';
  return theme;
}

export function useIsWide(): boolean {
  return useMediaQuery('(min-width: 1100px)');
}

export function useShowBothNumbers(): boolean {
  const { lineNumbers } = useSettings();
  const roomy = useMediaQuery('(min-width: 640px)');
  if (lineNumbers === 'auto') return roomy;
  return lineNumbers === 'both';
}

export function useSplitView(): boolean {
  const { layout } = useSettings();
  const wide = useMediaQuery('(min-width: 1000px)');
  return layout === 'split' && wide;
}
