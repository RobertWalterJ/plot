/**
 * Views of the project on the canvas. A view supplies a renderer over the
 * canvas and its own options card. Only the mock-up exists today. Later
 * views (draft plan, registered plan, site plan) register here: give them an
 * id, a label, the modes they apply to, set `ready` and provide `draw`
 * and/or `Options`. Nothing else in the app needs to change.
 */
import type { ComponentType } from 'react';
import type { Drawing } from '../drafting/drawing.ts';
import type { EditorMode } from './docmodel.ts';
import type { ExportSettings, ExportSource } from './exportPlan.ts';
import { MockupOptions } from './panels/MockupOptions.tsx';

export type ViewId = 'mockup' | 'draft-plan' | 'registered-plan' | 'site-plan';

export interface ViewDrawContext {
  g: CanvasRenderingContext2D;
  /** Pixels per metre and the world to screen offset (see View in store.ts). */
  view: { ox: number; oy: number; scale: number };
  width: number;
  height: number;
}

export interface ViewDef {
  id: ViewId;
  label: string;
  description: string;
  /** Modes the view applies to. */
  modes: readonly EditorMode[];
  /** False for views that are announced but not built yet. */
  ready: boolean;
  /** Draws over the mock-up (or instead of it, if `replaces` is set). */
  draw?: (ctx: ViewDrawContext) => void;
  /**
   * A drafted sheet for the current result: the Drawing model from src/drafting
   * (draftPlanSheet, registeredPlanSheet, sitePlanSheet). The canvas renders it
   * in ink over the surface, with the same pan and zoom.
   */
  sheet?: (src: ExportSource, settings: ExportSettings) => Drawing;
  /** Draw only this view, not the mock-up underneath (the formal views). */
  replaces?: boolean;
  /** The view's own options, shown on the Draft card. */
  Options?: ComponentType;
}

export const VIEWS: ViewDef[] = [
  { id: 'mockup', label: 'Mock-up', description: 'Coloured blocks, lots and streets as they are laid out now.', modes: ['parking', 'subdivision'], ready: true, Options: MockupOptions },
  { id: 'draft-plan', label: 'Draft plan', description: 'The drafted plan of subdivision on the sheet. Coming later.', modes: ['subdivision'], ready: false },
  { id: 'registered-plan', label: 'Registered plan', description: 'The plan as it would be registered. Coming later.', modes: ['subdivision'], ready: false },
  { id: 'site-plan', label: 'Site plan', description: 'The site plan with dimensions on the sheet. Coming later.', modes: ['parking'], ready: false },
];

export const viewById = (id: string): ViewDef => VIEWS.find((v) => v.id === id) ?? VIEWS[0]!;

/** Views offered in a mode. */
export const viewsFor = (mode: EditorMode): ViewDef[] => VIEWS.filter((v) => v.modes.includes(mode));
