/**
 * Interface state that is not part of the project: the current step, which
 * "More" sections are open, the palette, the theme. Only the theme and view
 * options are kept, under a plot: key.
 */
import { create } from 'zustand';
import { applyTheme, resetColours, type ThemePref } from './theme.ts';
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

interface Saved { theme: ThemePref; showNumbers: boolean; showEnvelopes: boolean; kHintSeen: boolean }

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadUi(storage: Store | undefined = globalThis.localStorage): Saved {
  const d: Saved = { theme: 'system', showNumbers: true, showEnvelopes: true, kHintSeen: false };
  try {
    const raw = storage?.getItem(UI_KEY);
    if (!raw) return d;
    const r = JSON.parse(raw) as Partial<Saved>;
    return {
      theme: r.theme === 'light' || r.theme === 'dark' ? r.theme : 'system',
      showNumbers: r.showNumbers !== false,
      showEnvelopes: r.showEnvelopes !== false,
      kHintSeen: r.kHintSeen === true,
    };
  } catch {
    return d;
  }
}

export function persistUi(s: Saved, storage: Store | undefined = globalThis.localStorage): void {
  try { storage?.setItem(UI_KEY, JSON.stringify({ v: 1, ...s })); } catch { /* best effort */ }
}

/** What the Why card is explaining: a statistic, or one violation. */
export type WhyTarget = { kind: 'stat'; id: import('./why.ts').StatId } | { kind: 'violation'; violation: import('../rules/index.ts').Violation };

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
  view: ViewId;
  legendOpen: boolean;
  toast: string;
  /** Ids to mark with the selection outline (the places of a ledger row). */
  highlight: string[];
  why: WhyTarget | null;
  setStep: (s: Step) => void;
  setMore: (key: string, open: boolean) => void;
  setPalette: (open: boolean) => void;
  setHelp: (open: boolean) => void;
  setDetails: (open: boolean) => void;
  setCardOpen: (open: boolean) => void;
  setView: (v: ViewId) => void;
  setLegend: (open: boolean) => void;
  setHighlight: (ids: string[]) => void;
  setWhy: (w: WhyTarget | null) => void;
  markKHintSeen: () => void;
  setTheme: (t: ThemePref) => void;
  setShow: (patch: Partial<Pick<Saved, 'showNumbers' | 'showEnvelopes'>>) => void;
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
  view: 'mockup',
  legendOpen: true,
  toast: '',
  highlight: [],
  why: null,
  setStep: (step) => set({ step, cardOpen: true }),
  setCardOpen: (cardOpen) => set({ cardOpen }),
  setMore: (key, open) => set((s) => ({ more: { ...s.more, [key]: open } })),
  setPalette: (paletteOpen) => set({ paletteOpen, helpOpen: false }),
  setHelp: (helpOpen) => set({ helpOpen, paletteOpen: false }),
  setDetails: (detailsOpen) => set({ detailsOpen }),
  setView: (view) => set({ view }),
  setLegend: (legendOpen) => set({ legendOpen }),
  setHighlight: (highlight) => set({ highlight }),
  setWhy: (why) => set({ why }),
  markKHintSeen: () => {
    const s = get();
    persistUi({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: true });
    set({ kHintSeen: true });
  },
  setTheme: (theme) => {
    applyTheme(theme);
    resetColours();
    const s = get();
    persistUi({ theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: s.kHintSeen });
    set({ theme });
  },
  setShow: (patch) => {
    const s = { ...get(), ...patch };
    persistUi({ theme: s.theme, showNumbers: s.showNumbers, showEnvelopes: s.showEnvelopes, kHintSeen: s.kHintSeen });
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
