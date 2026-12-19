/**
 * Interface state that is not part of the project: the current step, which
 * "More" sections are open, the palette, the theme. Only the theme and view
 * options are kept, under a plot: key.
 */
import { create } from 'zustand';
import { applyTheme, resetColours, type ThemePref } from './theme.ts';
import { defaultSheetOptions, type SheetOptions } from './sheetOptions.ts';
import type { ViewId } from './views.ts';

export type Step = 1 | 2 | 3 | 4 | 5;
export const STEPS: { n: Step; label: string; title: string }[] = [
  { n: 1, label: 'SITE', title: 'Site' },
  { n: 2, label: 'RULES', title: 'Rules' },
  { n: 3, label: 'LAYOUT', title: 'Layout' },
  { n: 4, label: 'CHECK', title: 'Check' },
  { n: 5, label: 'DRAFT', title: 'Draft' },
];

export const UI_KEY = 'plot:ui';

export interface BasemapSettings {
  /** Tiles are requested only while this is on (it starts off every session). */
  on: boolean;
  provider: 'osm' | 'custom';
  opacity: number;
  customUrl: string;
  customAttribution: string;
}
export const defaultBasemap = (): BasemapSettings => ({ on: false, provider: 'osm', opacity: 0.7, customUrl: '', customAttribution: '' });

interface Saved { theme: ThemePref; showNumbers: boolean; showEnvelopes: boolean; kHintSeen: boolean; basemap: BasemapSettings }

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadUi(storage: Store | undefined = globalThis.localStorage): Saved {
  const d: Saved = { theme: 'system', showNumbers: true, showEnvelopes: true, kHintSeen: false, basemap: defaultBasemap() };
  try {
    const raw = storage?.getItem(UI_KEY);
    if (!raw) return d;
    const r = JSON.parse(raw) as Partial<Saved>;
    return {
      theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
      showNumbers: r.showNumbers !== false,
      showEnvelopes: r.showEnvelopes !== false,
      kHintSeen: r.kHintSeen === true,
      basemap: {
        on: false,
        provider: r.basemap?.provider === 'custom' ? 'custom' : 'osm',
        opacity: typeof r.basemap?.opacity === 'number' && r.basemap.opacity >= 0.1 && r.basemap.opacity <= 1 ? r.basemap.opacity : 0.7,
        customUrl: typeof r.basemap?.customUrl === 'string' ? r.basemap.customUrl : '',
        customAttribution: typeof r.basemap?.customAttribution === 'string' ? r.basemap.customAttribution : '',
      },
    };
  } catch {
    return d;
  }
}

export function persistUi(s: Saved, storage: Store | undefined = globalThis.localStorage): void {
  try { storage?.setItem(UI_KEY, JSON.stringify({ v: 1, ...s })); } catch { /* best effort */ }
}

/** What the Why card is explaining: a statistic, or one violation. */
export type WhyTarget =
  | { kind: 'stat'; id: import('./why.ts').StatId }
  | { kind: 'violation'; violation: import('../rules/index.ts').Violation }
  /** A card built by a panel that knows the numbers (grading, yield). */
  | { kind: 'card'; why: import('./why.ts').Why };

/** The Terrain view: what shows over the plan. Off until asked for, and not saved. */
export interface TerrainView { on: boolean; shade: 'hillshade' | 'slope' | 'off'; contours: boolean; flow: boolean; ponds: boolean }
export const defaultTerrainView = (): TerrainView => ({ on: false, shade: 'hillshade', contours: true, flow: true, ponds: true });

/** The Grading view: which symbols show, and what shades the ground under them. */
export interface GradingShow { spots: boolean; ffe: boolean; types: boolean; swales: boolean; ground: 'none' | 'cutfill' | 'catchments' }
export const defaultGradingShow = (): GradingShow => ({ spots: false, ffe: true, types: true, swales: true, ground: 'none' });

export interface Reveal {
  step?: Step;
  /** Open this More section (a key of `more`). */
  more?: string;
  /** Focus the control with this data-testid once it is on screen. */
  focus?: string;
}

interface Ui extends Saved {
  step: Step;
  more: Record<string, boolean>;
  paletteOpen: boolean;
  helpOpen: boolean;
  detailsOpen: boolean;
  cardOpen: boolean;
  /** Hide all interface, keep keys and the palette. */
  clean: boolean;
  /** Dim everything but the selection. */
  isolate: boolean;
  view: ViewId;
  /** Inputs of the formal Draft sheets (not saved). */
  sheetOptions: SheetOptions;
  legendOpen: boolean;
  toast: string;
  /** Show the imported survey layers under the plan. */
  showReference: boolean;
  /** Ids to mark with the selection outline (the places of a ledger row). */
  highlight: string[];
  why: WhyTarget | null;
  terrainView: TerrainView;
  gradingShow: GradingShow;
  /** The Yield card, opened from the results strip or the Check step. */
  yieldOpen: boolean;
  yieldTab: 'layout' | 'quick' | 'scenarios';
  setStep: (s: Step) => void;
  setMore: (key: string, open: boolean) => void;
  setPalette: (open: boolean) => void;
  setHelp: (open: boolean) => void;
  setDetails: (open: boolean) => void;
  setCardOpen: (open: boolean) => void;
  setClean: (on: boolean) => void;
  setIsolate: (on: boolean) => void;
  setView: (v: ViewId) => void;
  setSheetOptions: (patch: Partial<SheetOptions>) => void;
  setLegend: (open: boolean) => void;
  setHighlight: (ids: string[]) => void;
  setWhy: (w: WhyTarget | null) => void;
  setTerrainView: (p: Partial<TerrainView>) => void;
  setGradingShow: (p: Partial<GradingShow>) => void;
  setYieldOpen: (open: boolean, tab?: 'layout' | 'quick' | 'scenarios') => void;
  setYieldTab: (tab: 'layout' | 'quick' | 'scenarios') => void;
  markKHintSeen: () => void;
  setTheme: (t: ThemePref) => void;
  setShow: (patch: Partial<Pick<Saved, 'showNumbers' | 'showEnvelopes'>>) => void;
  setBasemap: (patch: Partial<BasemapSettings>) => void;
  setShowReference: (on: boolean) => void;
  showToast: (m: string) => void;
  /** Go to a step, open a More section and focus a control. */
  reveal: (r: Reveal) => void;
}

const saved = loadUi();
applyTheme(saved.theme);

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useUi = create<Ui>((set, get) => ({
  ...saved,
  step: 1,
  more: {},
  paletteOpen: false,
  helpOpen: false,
  detailsOpen: false,
  cardOpen: true,
  clean: false,
  isolate: false,
  view: 'mockup',
  sheetOptions: defaultSheetOptions(),
  legendOpen: true,
  toast: '',
  highlight: [],
  why: null,
  terrainView: defaultTerrainView(),
  gradingShow: defaultGradingShow(),
  yieldOpen: false,
  yieldTab: 'layout',
  showReference: true,
  setStep: (step) => set({ step, cardOpen: true }),
  setCardOpen: (cardOpen) => set({ cardOpen }),
  setClean: (clean) => set({ clean }),
  setIsolate: (isolate) => set({ isolate }),
  setMore: (key, open) => set((s) => ({ more: { ...s.more, [key]: open } })),
  setPalette: (paletteOpen) => set({ paletteOpen, helpOpen: false }),
  setHelp: (helpOpen) => set({ helpOpen, paletteOpen: false }),
  setDetails: (detailsOpen) => set({ detailsOpen }),
  setView: (view) => set({ view }),
  setSheetOptions: (patch) => set((s) => ({ sheetOptions: { ...s.sheetOptions, ...patch } })),
  setLegend: (legendOpen) => set({ legendOpen }),
  setHighlight: (highlight) => set({ highlight }),
  setWhy: (why) => set({ why }),
  setTerrainView: (p) => set((s) => ({ terrainView: { ...s.terrainView, ...p } })),
  setGradingShow: (p) => set((s) => ({ gradingShow: { ...s.gradingShow, ...p } })),
  setYieldOpen: (yieldOpen, tab) => set((s) => ({ yieldOpen, yieldTab: tab ?? s.yieldTab, ...(yieldOpen ? { why: null } : {}) })),
  setYieldTab: (yieldTab) => set({ yieldTab }),
  markKHintSeen: () => {
    const s = get();
    persistUi({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: true, basemap: s.basemap });
    set({ kHintSeen: true });
  },
  setTheme: (theme) => {
    applyTheme(theme);
    resetColours();
    const s = get();
    persistUi({ theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: s.kHintSeen, basemap: s.basemap });
    set({ theme });
  },
  setBasemap: (patch) => {
    const s = get();
    const basemap = { ...s.basemap, ...patch };
    persistUi({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: s.kHintSeen, basemap });
    set({ basemap });
  },
  setShowReference: (showReference) => set({ showReference }),
  setShow: (patch) => {
    const s = { ...get(), ...patch };
    persistUi({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: s.kHintSeen, basemap: s.basemap });
    set(patch);
  },
  showToast: (toast) => {
    clearTimeout(toastTimer);
    set({ toast });
    toastTimer = setTimeout(() => set({ toast: '' }), 2600);
  },
  reveal: (r) => {
    set((s) => ({ cardOpen: true, step: r.step ?? s.step, more: r.more ? { ...s.more, [r.more]: true } : s.more, paletteOpen: false, helpOpen: false }));
    if (r.focus) {
      const id = r.focus;
      // Wait for the card to render the control, then focus it.
      let tries = 0;
      const tick = () => {
        const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (el) { el.scrollIntoView({ block: 'nearest' }); el.focus(); return; }
        if (++tries < 20) setTimeout(tick, 30);
      };
      setTimeout(tick, 30);
    }
  },
}));
