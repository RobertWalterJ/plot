/**
 * Views of the project on the canvas. A view supplies a renderer over the
 * canvas and its own options card. The formal views (draft plan,
 * registered plan, site plan) set `formal`; their sheets are built in
 * sheetViews.ts. Nothing else in the app needs to change.
 */
import type { ComponentType } from 'react';
import type { EditorMode } from './docmodel.ts';
import { MockupOptions } from './panels/MockupOptions.tsx';
import { drawGradingView } from './gradingView.ts';
import { GradingOptions } from './panels/GradingPanels.tsx';
import { DraftPlanOptions, RegisteredPlanOptions, SitePlanOptions } from './panels/SheetOptionsPanels.tsx';

export type ViewId = 'mockup' | 'draft-plan' | 'registered-plan' | 'site-plan' | 'grading';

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
   * A formal view shows a drafted sheet (src/drafting, built in sheetViews.ts)
   * as black ink on a white page, with the same pan and zoom, and exports that
   * sheet instead of the plan.
   */
  formal?: boolean;
  /** Draw only this view, not the mock-up underneath (the formal views). */
  replaces?: boolean;
  /** Offered only when the project has existing ground. */
  requiresGround?: boolean;
  /** The view's own options, shown on the Draft card. */
  Options?: ComponentType;
}

export const VIEWS: ViewDef[] = [
  { id: 'mockup', label: 'Mock-up', description: 'Coloured blocks, lots and streets as they are laid out now.', modes: ['parking', 'subdivision'], ready: true, Options: MockupOptions },
  { id: 'draft-plan', label: 'Draft plan', description: 'The drafted plan of subdivision on its sheet, in black and white.', modes: ['subdivision'], ready: true, formal: true, replaces: true, Options: DraftPlanOptions },
  { id: 'registered-plan', label: 'Registered plan', description: 'The plan laid out as a registered plan would be. Illustrative only.', modes: ['subdivision'], ready: true, formal: true, replaces: true, Options: RegisteredPlanOptions },
  { id: 'site-plan', label: 'Site plan', description: 'The site plan with dimensions and statistics on its sheet.', modes: ['parking'], ready: true, formal: true, replaces: true, Options: SitePlanOptions },
  { id: 'grading', label: 'Grading', description: 'Preliminary grading over the plan: drainage types, first-floor levels, swales, spot elevations and cut and fill.', modes: ['subdivision'], ready: true, requiresGround: true, draw: drawGradingView, Options: GradingOptions },
];

export const viewById = (id: string): ViewDef => VIEWS.find((v) => v.id === id) ?? VIEWS[0]!;

/** Views offered in a mode. */
export const viewsFor = (mode: EditorMode, hasGround = false): ViewDef[] => VIEWS.filter((v) => v.modes.includes(mode) && (!v.requiresGround || hasGround));
