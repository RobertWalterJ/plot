import { create } from 'zustand';
import type { Pt, Ring } from '../geometry/index.ts';
import type { ParkingResult } from '../generators/parking/types.ts';
import { DEFAULTS, type ParamsForm } from './defaults.ts';
import { insertNode, removeNode, setEdge } from './edges.ts';
import { currentPresetId, defaultPresetId } from './rulesets.ts';

/** The saved, undoable part of a project. */
export interface Doc {
  boundary: Ring;
  /** Other polygons from an import, kept for listing and swapping in. */
  others: { label: string; ring: Ring }[];
  zoningId: string;
  accessId: string;
  settings: Record<string, string>;
  params: ParamsForm;
}

/** A command stores the fields it changes before and after; undo restores `before`. */
interface Command {
  label: string;
  key: string;
  at: number;
  before: Partial<Doc>;
  after: Partial<Doc>;
}

export interface Selection { node?: number; edge?: number }
export interface View { ox: number; oy: number; scale: number }

export const freshDoc = (): Doc => ({
  boundary: [],
  others: [],
  zoningId: defaultPresetId('zoning'),
  accessId: defaultPresetId('accessibility'),
  settings: {},
  params: structuredClone(DEFAULTS.params),
});

export function loadSaved(): Doc {
  try {
    const raw = localStorage.getItem(DEFAULTS.storageKey);
    if (!raw) return freshDoc();
    const d = JSON.parse(raw) as { doc?: Partial<Doc> };
    const base = freshDoc();
    const doc = { ...base, ...d.doc, params: { ...base.params, ...(d.doc?.params ?? {}) } };
    // Preset ids can be renamed; older saves keep working through aliases.
    return { ...doc, zoningId: currentPresetId(doc.zoningId), accessId: currentPresetId(doc.accessId) };
  } catch {
    return freshDoc();
  }
}

export const saveDoc = (doc: Doc) => {
  try {
    localStorage.setItem(DEFAULTS.storageKey, JSON.stringify({ v: 1, doc }));
  } catch {
    /* storage full or blocked: autosave is best effort */
  }
};

export interface GenState {
  status: 'idle' | 'running' | 'done' | 'error';
  result?: ParkingResult;
  wallMs?: number;
  error?: string;
}

interface Store {
  doc: Doc;
  undoStack: Command[];
  redoStack: Command[];
  /** Points placed so far while drawing, or null when not drawing. */
  drawing: Pt[] | null;
  /** Live boundary while a node is being dragged (not yet in history). */
  live: Ring | null;
  selection: Selection;
  view: View;
  viewport: { w: number; h: number };
  gridOn: boolean;
  colourByCompliance: boolean;
  optionIndex: number;
  gen: GenState;
  message: string;

  run: (label: string, patch: Partial<Doc>, key?: string) => void;
  undo: () => void;
  redo: () => void;
  startDrawing: () => void;
  addDrawingPoint: (p: Pt) => void;
  closeDrawing: () => void;
  cancelDrawing: () => void;
  setLive: (r: Ring | null) => void;
  commitBoundary: (label: string, ring: Ring) => void;
  setEdgeValues: (i: number, length: number, bearing: number) => void;
  insertAt: (edge: number, p: Pt) => void;
  deleteSelectedNode: () => void;
  select: (s: Selection) => void;
  setView: (v: View) => void;
  setViewport: (w: number, h: number) => void;
  fit: () => void;
  setGridOn: (b: boolean) => void;
  setColourByCompliance: (b: boolean) => void;
  setOptionIndex: (i: number) => void;
  setGen: (g: GenState) => void;
  setMessage: (m: string) => void;
  loadBoundary: (ring: Ring, others?: { label: string; ring: Ring }[]) => void;
  reset: () => void;
}

const COALESCE_MS = 800;

function applyPatch(doc: Doc, patch: Partial<Doc>): Doc {
  return { ...doc, ...patch };
}

function pick(doc: Doc, keys: (keyof Doc)[]): Partial<Doc> {
  const out: Partial<Doc> = {};
  for (const k of keys) (out as Record<string, unknown>)[k] = doc[k];
  return out;
}

export function boundsFit(ring: Ring, w: number, h: number): View {
  if (ring.length === 0 || w <= 0 || h <= 0) return { ox: w / 2, oy: h / 2, scale: DEFAULTS.startScale };
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 60;
  const sc = Math.max(DEFAULTS.minScale, Math.min(DEFAULTS.maxScale, Math.min((w - 2 * pad) / Math.max(maxX - minX, 1), (h - 2 * pad) / Math.max(maxY - minY, 1))));
  return { scale: sc, ox: w / 2 - ((minX + maxX) / 2) * sc, oy: h / 2 + ((minY + maxY) / 2) * sc };
}

export const useStore = create<Store>((set, get) => ({
  doc: loadSaved(),
  undoStack: [],
  redoStack: [],
  drawing: null,
  live: null,
  selection: {},
  view: { ox: 400, oy: 400, scale: DEFAULTS.startScale },
  viewport: { w: 0, h: 0 },
  gridOn: false,
  colourByCompliance: true,
  optionIndex: 0,
  gen: { status: 'idle' },
  message: '',

  run: (label, patch, key = label) => {
    const { doc, undoStack } = get();
    const keys = Object.keys(patch) as (keyof Doc)[];
    const before = pick(doc, keys);
    const now = Date.now();
    const last = undoStack[undoStack.length - 1];
    let stack: Command[];
    if (last && last.key === key && now - last.at < COALESCE_MS) {
      stack = [...undoStack.slice(0, -1), { ...last, at: now, after: { ...last.after, ...patch } }];
    } else {
      stack = [...undoStack, { label, key, at: now, before, after: patch }];
    }
    set({ doc: applyPatch(doc, patch), undoStack: stack, redoStack: [] });
  },

  undo: () => {
    const { undoStack, redoStack, doc } = get();
    const c = undoStack[undoStack.length - 1];
    if (!c) return;
    set({ doc: applyPatch(doc, c.before), undoStack: undoStack.slice(0, -1), redoStack: [...redoStack, c], selection: {}, live: null });
  },

  redo: () => {
    const { undoStack, redoStack, doc } = get();
    const c = redoStack[redoStack.length - 1];
    if (!c) return;
    set({ doc: applyPatch(doc, c.after), redoStack: redoStack.slice(0, -1), undoStack: [...undoStack, { ...c, at: 0 }], selection: {}, live: null });
  },

  startDrawing: () => set({ drawing: [], selection: {}, live: null }),
  addDrawingPoint: (p) => set((s) => ({ drawing: [...(s.drawing ?? []), p] })),
  closeDrawing: () => {
    const { drawing, run, fit } = get();
    if (!drawing || drawing.length < 3) return;
    set({ drawing: null });
    run('Draw boundary', { boundary: drawing }, `draw:${Date.now()}`);
    fit();
  },
  cancelDrawing: () => set({ drawing: null }),

  setLive: (r) => set({ live: r }),
  commitBoundary: (label, ring) => {
    set({ live: null });
    get().run(label, { boundary: ring }, `${label}:${Date.now()}`);
  },
  setEdgeValues: (i, length, bearing) => {
    const { doc } = get();
    if (!(length > 0) || !Number.isFinite(bearing)) return;
    get().run('Edit edge', { boundary: setEdge(doc.boundary, i, length, ((bearing % 360) + 360) % 360) }, `edge:${i}`);
  },
  insertAt: (edge, p) => {
    get().run('Insert node', { boundary: insertNode(get().doc.boundary, edge, p) }, `ins:${Date.now()}`);
    set({ selection: { node: edge + 1 } });
  },
  deleteSelectedNode: () => {
    const { selection, doc } = get();
    if (selection.node === undefined) return;
    if (doc.boundary.length <= 3) {
      set({ message: 'A boundary needs at least three nodes.' });
      return;
    }
    get().run('Delete node', { boundary: removeNode(doc.boundary, selection.node) }, `del:${Date.now()}`);
    set({ selection: {} });
  },

  select: (s) => set({ selection: s }),
  setView: (v) => set({ view: v }),
  setViewport: (w, h) => {
    const prev = get().viewport;
    set({ viewport: { w, h } });
    if (prev.w === 0 && w > 0) get().fit();
  },
  fit: () => {
    const { doc, viewport } = get();
    set({ view: boundsFit(doc.boundary, viewport.w, viewport.h) });
  },
  setGridOn: (b) => set({ gridOn: b }),
  setColourByCompliance: (b) => set({ colourByCompliance: b }),
  setOptionIndex: (i) => set({ optionIndex: i }),
  setGen: (g) => set({ gen: g }),
  setMessage: (m) => set({ message: m }),

  loadBoundary: (ring, others = []) => {
    set({ drawing: null, selection: {}, live: null });
    get().run('Load site', { boundary: ring, others }, `load:${Date.now()}`);
    get().fit();
  },
  reset: () => {
    set({ doc: freshDoc(), undoStack: [], redoStack: [], drawing: null, live: null, selection: {}, gen: { status: 'idle' } });
    get().fit();
  },
}));

