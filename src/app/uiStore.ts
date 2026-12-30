/**
 * Interface state that is not part of the project: the current step, which
 * "More" sections are open, the palette, the theme. Only the theme and view
 * options are kept, under a plot: key.
 */
import type { TurnState } from './turnRun.ts';
import type { Pt } from '../geometry/index.ts';
import type { MeasureState } from './measure.ts';
import { create } from 'zustand';
import { applyTheme, resetColours, type ThemePref } from './theme.ts';
import { defaultSheetOptions, type SheetOptions } from './sheetOptions.ts';
import type { ViewId } from './views.ts';

export type Step = 1 | 2 | 3 | 4 | 5 | 6;
export const STEPS: { n: Step; label: string; title: string }[] = [
  { n: 1, label: 'SITE', title: 'Site' },
  { n: 2, label: 'RULES', title: 'Rules' },
  { n: 3, label: 'LAYOUT', title: 'Layout' },
  { n: 4, label: 'CHECK', title: 'Check' },
  { n: 5, label: 'ANALYSE', title: 'Analyse' },
  { n: 6, label: 'EXPORT', title: 'Export' },
];
export const LAST_STEP: Step = 6;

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

/** What the plan draws on request. Each is off until asked for; selection, hover, or a problem can still bring it up. */
export interface PlanShow { showNumbers: boolean; showEnvelopes: boolean; showCentrelines: boolean; showEdgeDims: boolean; showBlockLabels: boolean; /** Buildings, parking and landscape on the lots and blocks of the mock-up: on until switched off, and drawn only once close enough to read. */ showHouses: boolean }
interface Saved extends PlanShow { theme: ThemePref; kHintSeen: boolean; basemap: BasemapSettings }

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadUi(storage: Store | undefined = globalThis.localStorage): Saved {
  const d: Saved = { theme: 'system', showNumbers: false, showEnvelopes: false, showCentrelines: false, showEdgeDims: false, showBlockLabels: false, showHouses: true, kHintSeen: false, basemap: defaultBasemap() };
  try {
    const raw = storage?.getItem(UI_KEY);
    if (!raw) return d;
    const r = JSON.parse(raw) as Partial<Saved> & { v?: number };
    // Before v2 these two were on by default and always saved, so only a v2 value is a real choice.
    const fresh = r.v === 2;
    return {
      theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
      showNumbers: fresh && r.showNumbers === true,
      showEnvelopes: fresh && r.showEnvelopes === true,
      showCentrelines: fresh && r.showCentrelines === true,
      showEdgeDims: fresh && r.showEdgeDims === true,
      showBlockLabels: fresh && r.showBlockLabels === true,
      showHouses: r.showHouses !== false,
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

const pick = (s: Saved): Saved => ({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, showCentrelines: s.showCentrelines, showEdgeDims: s.showEdgeDims, showBlockLabels: s.showBlockLabels, showHouses: s.showHouses, kHintSeen: s.kHintSeen, basemap: s.basemap });

export function persistUi(s: Saved, storage: Store | undefined = globalThis.localStorage): void {
  try { storage?.setItem(UI_KEY, JSON.stringify({ v: 2, ...s })); } catch { /* best effort */ }
}

/** What the Why card is explaining: a statistic, or one violation. */
export type WhyTarget =
  | { kind: 'stat'; id: import('./why.ts').StatId }
  | { kind: 'violation'; violation: import('../rules/index.ts').Violation }
  /** A card built by a panel that knows the numbers (grading, yield). */
  | { kind: 'card'; why: import('./why.ts').Why };

/** The Terrain view: what shows over the plan. Off until asked for, and not saved. */
export interface TerrainView { on: boolean; shade: 'hillshade' | 'slope' | 'off'; contours: boolean; flow: boolean; ponds: boolean }
export const defaultTerrainView = (): TerrainView => ({ on: false, shade: 'hillshade', contours: false, flow: false, ponds: false });

/**
 * The Grading view: which symbols show, and what shades the ground under them.
 * `ffe`, `types` and `spots` mean "on every lot"; the selected lot always shows its own values.
 */
export interface GradingShow { spots: boolean; ffe: boolean; types: boolean; swales: boolean; ground: 'none' | 'cutfill' | 'catchments' }
export const defaultGradingShow = (): GradingShow => ({ spots: false, ffe: false, types: false, swales: true, ground: 'none' });

/** Some More ids stand for a group of nested sections: opening one opens its parents. */
export const MORE_GROUPS: Record<string, string[]> = {
  layout: ['layout-mix', 'layout-blocks', 'layout-advanced'],
  quickzoning: ['rules', 'quickzoning'],
  'sheet-setup': ['sheet-setup'],
};

export interface Reveal {
  step?: Step;
  /** Open this More section (a key of `more`). */
  more?: string;
  /** Open the legend chip (it holds the plan toggles). */
  legend?: boolean;
  /** The Check card tab to show. */
  tab?: 'check' | 'yield';
  /** Which of the Yield views to show with the yield tab. */
  yieldTab?: 'layout' | 'quick' | 'scenarios';
  /** Focus the control with this data-testid once it is on screen. */
  focus?: string;
}

interface Ui extends Saved {
  step: Step;
  more: Record<string, boolean>;
  paletteOpen: boolean;
  helpOpen: boolean;
  /** About Plot: credits from NOTICE (SPEC 17). */
  aboutOpen: boolean;
  projectsOpen: boolean;
  detailsOpen: boolean;
  cardOpen: boolean;
  /** Hide all interface, keep keys and the palette. */
  clean: boolean;
  /** Dim everything but the selection. */
  isolate: boolean;
  view: ViewId;
  /** Inputs of the formal Draft sheets (not saved). */
  sheetOptions: SheetOptions;
  /** The measurement in hand, or null when not measuring (not saved). */
  measure: MeasureState | null;
  /** The open plan menu: where on the screen, and the point on the plan. */
  context: { x: number; y: number; at: Pt } | null;
  /** Counts requests to fit whatever the canvas shows. */
  fitTick: number;
  setMeasure: (m: MeasureState | null) => void;
  setContext: (c: { x: number; y: number; at: Pt } | null) => void;
  fitPlan: () => void;
  legendOpen: boolean;
  toast: string;
  /** Show the imported survey layers under the plan. */
  showReference: boolean;
  /** The buildings and streets read round the site. */
  showSurroundings: boolean;
  /** Draw the natural hazards, their setbacks, and the permit and study areas. */
  showHazards: boolean;
  setShowHazards: (on: boolean) => void;
  /** Draw every survey constraint on the plan. Off until a survey is reviewed; the person turns it off when done (SPEC 21.7). */
  surveyShow: boolean;
  /** One constraint to emphasise on the plan (hovered or picked in a list), drawn even when the overlay is off. */
  surveyFocus: string | null;
  /** Ids to mark with the selection outline (the places of a ledger row). */
  highlight: string[];
  /** Places being compared, outlined on the plan with their names. */
  /** Another layout being looked at, drawn over the plan (localRedesign.ts); null when none is. */
  redesign: { label: string; ring: { x: number; y: number }[]; hole?: true; /** Street land, drawn under the rest. */ street?: true; /** A lot, by the place of its home in the mix. */ home?: number }[] | null;
  places: { label: string; ring: { x: number; y: number }[] }[];
  why: WhyTarget | null;
  /** The walk to the neighbourhood centres, drawn on the plan. */
  showWalkArea: boolean;
  /** Draw the green route joining the parks, pond and centre. */
  showGreenRoute: boolean;
  terrainView: TerrainView;
  /** Suggested places for low impact development shown on the plan. */
  lidPlaces: boolean;
  setLidPlaces: (on: boolean) => void;
  /** The turning check of one block: what it was asked, how far it is, its result, and the drive drawn on the plan. */
  turn: TurnState | null; setTurn: (v: TurnState | null) => void;
  /** The floor drawn in one apartment block: 'ground', 'roof', or the first of some storeys. The lowest floor of homes otherwise. */
  floorShown: { id: string; level: string } | null; setFloorShown: (v: { id: string; level: string } | null) => void;
  gradingShow: GradingShow;
  /** The Yield card, opened from the results strip or the Check step. */
  yieldOpen: boolean;
  yieldTab: 'layout' | 'quick' | 'scenarios';
  /** The two tabs of the Check card. */
  checkTab: 'check' | 'yield';
  /** The small menu in the tool row (Fit, theme, shortcuts). */
  menuOpen: boolean;
  /** Phone width: the bottom sheet is open (true) or a collapsed handle (false). */
  sheetOpen: boolean;
  setCheckTab: (t: 'check' | 'yield') => void;
  setMenu: (open: boolean) => void;
  setSheetOpen: (open: boolean) => void;
  setStep: (s: Step) => void;
  setMore: (key: string, open: boolean) => void;
  setPalette: (open: boolean) => void;
  setHelp: (open: boolean) => void;
  setAbout: (open: boolean) => void;
  setProjects: (open: boolean) => void;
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
  setShow: (patch: Partial<PlanShow>) => void;
  setBasemap: (patch: Partial<BasemapSettings>) => void;
  setShowSurroundings: (on: boolean) => void;
  setShowReference: (on: boolean) => void;
  setSurveyShow: (on: boolean) => void;
  setSurveyFocus: (id: string | null) => void;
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
  aboutOpen: false,
  projectsOpen: false,
  detailsOpen: false,
  cardOpen: true,
  clean: false,
  isolate: false,
  view: 'mockup',
  sheetOptions: defaultSheetOptions(),
  measure: null,
  context: null,
  fitTick: 0,
  setMeasure: (measure) => set({ measure, context: null }),
  setContext: (context) => set({ context }),
  fitPlan: () => set((s) => ({ fitTick: s.fitTick + 1 })),
  legendOpen: false,
  toast: '',
  highlight: [],
  redesign: null,
  places: [],
  why: null,
  showWalkArea: false,
  showGreenRoute: true,
  terrainView: defaultTerrainView(),
  lidPlaces: false,
  turn: null,
  setTurn: (turn) => set({ turn }),
  floorShown: null,
  setFloorShown: (floorShown) => set({ floorShown }),
  setLidPlaces: (lidPlaces) => set({ lidPlaces }),
  gradingShow: defaultGradingShow(),
  yieldOpen: false,
  yieldTab: 'layout',
  checkTab: 'check',
  menuOpen: false,
  sheetOpen: false,
  showReference: true,
  showSurroundings: true,
  showHazards: true,
  surveyShow: false,
  surveyFocus: null,
  setStep: (step) => set({ step, cardOpen: true, sheetOpen: true, menuOpen: false, checkTab: 'check' }),
  setCardOpen: (cardOpen) => set({ cardOpen, sheetOpen: cardOpen }),
  setCheckTab: (checkTab) => set({ checkTab }),
  setMenu: (menuOpen) => set({ menuOpen }),
  setSheetOpen: (sheetOpen) => set({ sheetOpen, cardOpen: true }),
  setClean: (clean) => set({ clean }),
  setIsolate: (isolate) => set({ isolate }),
  setMore: (key, open) => set((s) => ({ more: { ...s.more, [key]: open } })),
  setPalette: (paletteOpen) => set({ paletteOpen, helpOpen: false }),
  setHelp: (helpOpen) => set({ helpOpen, paletteOpen: false }),
  setProjects: (projectsOpen) => set({ projectsOpen, paletteOpen: false, helpOpen: false, aboutOpen: false }),
  setAbout: (aboutOpen) => set({ aboutOpen, paletteOpen: false, helpOpen: false }),
  setDetails: (detailsOpen) => set({ detailsOpen }),
  setView: (view) => set({ view }),
  setSheetOptions: (patch) => set((s) => ({ sheetOptions: { ...s.sheetOptions, ...patch } })),
  setLegend: (legendOpen) => set({ legendOpen }),
  setHighlight: (highlight) => set({ highlight }),
  setWhy: (why) => set({ why }),
  setTerrainView: (p) => set((s) => ({ terrainView: { ...s.terrainView, ...p } })),
  setGradingShow: (p) => set((s) => ({ gradingShow: { ...s.gradingShow, ...p } })),
  // The Yield card is a tab of the Check card now: opening it goes there.
  setYieldOpen: (yieldOpen, tab) => set((s) => ({ yieldOpen, yieldTab: tab ?? s.yieldTab, checkTab: yieldOpen ? 'yield' : 'check', ...(yieldOpen ? { why: null, step: 4 as Step, cardOpen: true, sheetOpen: true } : {}) })),
  setYieldTab: (yieldTab) => set({ yieldTab }),
  markKHintSeen: () => {
    const s = get();
    persistUi(pick({ ...s, kHintSeen: true }));
    set({ kHintSeen: true });
  },
  setTheme: (theme) => {
    applyTheme(theme);
    resetColours();
    const s = get();
    persistUi(pick({ ...s, theme }));
    set({ theme });
  },
  setBasemap: (patch) => {
    const s = get();
    const basemap = { ...s.basemap, ...patch };
    persistUi(pick({ ...s, basemap }));
    set({ basemap });
  },
  setShowReference: (showReference) => set({ showReference }),
  setShowSurroundings: (showSurroundings) => set({ showSurroundings }),
  setShowHazards: (showHazards) => set({ showHazards }),
  setSurveyShow: (surveyShow) => set({ surveyShow, ...(surveyShow ? {} : { surveyFocus: null }) }),
  setSurveyFocus: (surveyFocus) => set({ surveyFocus }),
  setShow: (patch) => {
    const s = { ...get(), ...patch };
    persistUi(pick(s));
    set(patch);
  },
  showToast: (toast) => {
    clearTimeout(toastTimer);
    set({ toast });
    toastTimer = setTimeout(() => set({ toast: '' }), 2600);
  },
  reveal: (r) => {
    set((s) => ({ cardOpen: true, sheetOpen: true, step: r.step ?? s.step, more: r.more ? { ...s.more, ...Object.fromEntries((MORE_GROUPS[r.more] ?? [r.more]).map((k) => [k, true])) } : s.more, legendOpen: r.legend ? true : s.legendOpen, yieldTab: r.yieldTab ?? s.yieldTab, checkTab: r.tab ?? ((r.step ?? s.step) === 4 ? s.checkTab : 'check'), paletteOpen: false, helpOpen: false }));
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
