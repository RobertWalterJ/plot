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
import { BlockPlanOptions, DraftPlanOptions, RegisteredPlanOptions, SitePlanOptions } from './panels/SheetOptionsPanels.tsx';

export type ViewId = 'mockup' | 'block-plan' | 'draft-plan' | 'registered-plan' | 'site-plan' | 'grading';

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
  { id: 'block-plan', label: 'Block plan', description: 'Every block numbered with its use, area and homes, and the phases it is built in.', modes: ['subdivision'], ready: true, formal: true, replaces: true, Options: BlockPlanOptions },
  { id: 'draft-plan', label: 'Draft plan', description: 'The plan of subdivision as drafted, in black and white.', modes: ['subdivision'], ready: true, formal: true, replaces: true, Options: DraftPlanOptions },
  { id: 'registered-plan', label: 'Registered plan', description: 'Lots and blocks with their bearings and distances. Illustrative only, not a survey.', modes: ['subdivision'], ready: true, formal: true, replaces: true, Options: RegisteredPlanOptions },
  { id: 'site-plan', label: 'Site plan', description: 'One site or one block with its buildings, driveways, walkways, dimensions and statistics.', modes: ['parking', 'subdivision'], ready: true, formal: true, replaces: true, Options: SitePlanOptions },
  { id: 'grading', label: 'Grading', description: 'Preliminary grading over the plan: drainage types, first-floor levels, swales, spot elevations and cut and fill.', modes: ['subdivision'], ready: true, requiresGround: true, draw: drawGradingView, Options: GradingOptions },
];

export const viewById = (id: string): ViewDef => VIEWS.find((v) => v.id === id) ?? VIEWS[0]!;

/** Views offered in a mode. */
export const viewsFor = (mode: EditorMode, hasGround = false): ViewDef[] => VIEWS.filter((v) => v.modes.includes(mode) && (!v.requiresGround || hasGround));
