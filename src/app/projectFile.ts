/**
 * A project as a file (SPEC 24.1): the plan with everything decided on it, its finished streets, lots and grading, its scenarios with theirs, and the rulesets the person wrote
 * themselves. Browser storage holds only what is open now, on this computer, so the file is how work is kept and passed on.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { outlineProblem, placeProblem } from '../geometry/outline.ts';
import { DEFAULTS } from './defaults.ts';
import { problemsOf, RULESET_KINDS, type CustomEntry } from './customRulesets.ts';
import { migrateDoc, type Doc } from './docmodel.ts';
import { cleanPlanKeys, ENGINE, markOf, type Finished, type PlanKeys, type ResultKind } from './finished.ts';
import { readLists, writeLists, type ListEntry, type NumberList } from './levels.ts';
import { pack, unpack } from './pack.ts';
import { mergeExportSettings, type ExportSettings } from './exportPlan.ts';
import { cleanGoals, type Goals, type SavedScenario } from './scenarios.ts';

const FORMAT = 'plot-project';
/** 1: the plan's inputs, scenarios and rulesets. 2: the finished results too, with the version of Plot that made them. 3: their levels written small. */
const VERSION = 3;
const KINDS: readonly ResultKind[] = ['roads', 'fabric', 'grading', 'pieces'];
/** Whether a result has the parts every view of it needs. */
const whole = (kind: ResultKind, v: unknown): boolean => {
  if (kind === 'pieces') return Array.isArray(v) && v.every((b) => typeof b?.key === 'string' && Array.isArray(b.entry?.built));
  const r = v as { blocks?: unknown; roads?: unknown; metrics?: unknown; lots?: unknown; remnants?: unknown; result?: unknown } | null;
  return !!r && typeof r === 'object' && (kind === 'roads' ? Array.isArray(r.blocks) && Array.isArray(r.roads) && !!r.metrics : kind === 'fabric' ? Array.isArray(r.lots) && Array.isArray(r.remnants) && !!r.metrics : !!r.result);
};
export interface ProjectFile { goals: Goals; /** Title block and sheet settings, in files that hold them. */ sheets: ExportSettings | null; doc: Doc; scenarios: SavedScenario[]; rulesets: CustomEntry[]; /** The finished results in the file, and which of them the open plan was saved with. */ results: Finished[]; plan: PlanKeys | null; /** What the file held that could not be read. */ notes: string[] }

/** The rulesets of the person's own that a project or its scenarios use. */
const used = (docs: readonly Doc[], customs: readonly CustomEntry[]) => { const text = JSON.stringify(docs.map((d) => [d.zoningId, d.accessId, d.engineeringId, d.zones, d.lotMix])); return customs.filter((c) => text.includes(JSON.stringify(c.id))); };

export function writeProject(doc: Doc, scenarios: readonly SavedScenario[], customs: readonly CustomEntry[], now = new Date(), plan: PlanKeys | null = null, results: readonly Finished[] = [], goals: Goals = {}, sheets?: ExportSettings): string {
  return JSON.stringify({ format: FORMAT, v: VERSION, savedAt: now.toISOString(), by: ENGINE, doc, mark: markOf(JSON.stringify(doc)), plan, ...(results.length ? { ...finishedText(results) } : {}), scenarios, scenariosMark: markOf(JSON.stringify(scenarios)), goals, ...(sheets ? { sheets } : {}), rulesets: used([doc, ...scenarios.map((s) => s.snapshot)], customs) });
}

/** The finished results are long lists of coordinates and levels, so they are stored compressed. Everything the person decided stays readable. */
function finishedText(results: readonly Finished[]): { finished: string; levels?: { table: ListEntry[]; bytes: string } } {
  const lists: NumberList[] = [], finished = squeeze(strToU8(JSON.stringify(results.map((r) => ({ ...r, value: pack(r.value, lists) }))))), l = writeLists(lists);
  return { finished, ...(lists.length ? { levels: { table: l.table, bytes: squeeze(l.bytes) } } : {}) };
}
const squeeze = (bytes: Uint8Array): string => { const b = gzipSync(bytes, { level: 6, mtime: 0 }), out: string[] = []; for (let i = 0; i < b.length; i += 0x8000) out.push(String.fromCharCode(...b.subarray(i, i + 0x8000))); return btoa(out.join('')); };

function carried(s: SavedScenario): Partial<SavedScenario> {
  const plan = cleanPlanKeys(s.plan), figures = s.measures && typeof s.measures === 'object' ? Object.fromEntries(Object.entries(s.measures).filter(([, v]) => Number.isFinite(v))) : null;
  return { ...(figures ? { measures: figures } : {}), ...(plan ? { plan } : {}), ...(typeof s.by === 'string' ? { by: s.by } : {}), ...(typeof s.aim === 'string' ? { aim: s.aim } : {}), ...(Array.isArray(s.changes) ? { changes: s.changes.filter((c) => typeof c === 'string') } : {}) };
}
/** What the person wrote, and the sheet settings: read whether or not the figures still belong to the version. */
function written(s: SavedScenario): Partial<SavedScenario> {
  return { ...(typeof s.note === 'string' ? { note: s.note } : {}), ...(typeof s.from === 'string' ? { from: s.from } : {}), ...(s.exports && typeof s.exports === 'object' ? { exports: mergeExportSettings(s.exports) } : {}) };
}

/**
 * Why a plan cannot be read at all: a corner or a point of a street with no position, or land no plan can lie on. An outline that crosses
 * itself is not among them: the project opens, says so, and waits to be mended.
 */
function unreadable(doc: Partial<Doc>): string | null {
  const ring = Array.isArray(doc.boundary) ? doc.boundary : [], streets = Array.isArray(doc.streets) ? doc.streets : [];
  return (ring.length ? placeProblem(ring, 'The site outline') : null)?.text ?? streets.flatMap((s, i) => (Array.isArray(s?.points) && s.points.length ? [placeProblem(s.points, `Street ${i + 1}`, 'point')] : [])).find((p) => p)?.text ?? null;
}

/** Reads a project file. Throws with a plain message where it is not one. */
export function readProject(text: string): ProjectFile {
  let raw: { mark?: unknown; plan?: unknown; results?: unknown; finished?: unknown; levels?: unknown; format?: unknown; v?: unknown; doc?: unknown; scenarios?: unknown; scenariosMark?: unknown; goals?: unknown; sheets?: unknown; rulesets?: unknown } | null;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not a Plot project: it could not be read.'); }
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT || !raw.doc || typeof raw.doc !== 'object') throw new Error('This file is not a Plot project.');
  if (typeof raw.v !== 'number' || raw.v > VERSION) throw new Error('This project was saved by a newer version of Plot. Reload Plot and try again.');
  const notes: string[] = [], list = (x: unknown) => (Array.isArray(x) ? x : []), bad = unreadable(raw.doc as Partial<Doc>);
  if (bad) throw new Error(`This project cannot be opened. ${bad} The file is damaged or was changed outside Plot.`);
  const doc = migrateDoc(raw.doc as Partial<Doc>);
  const lost = list((raw.doc as Partial<Doc>).planned).length - doc.planned.length;
  if (lost > 0) notes.push(`${lost} ${lost === 1 ? 'block' : 'blocks'} in the file could not be read.`);
  const crossed = doc.boundary.length ? outlineProblem(doc.boundary) : null;
  if (crossed) notes.push(`${crossed.text} No plan is laid out until then.`);
  let kept: unknown[] = list(raw.results), lists: Uint8Array[] | undefined;
  const widen = (t: string) => gunzipSync(strToU8(atob(t), true)), levels = raw.levels as { table?: ListEntry[]; bytes?: string } | undefined;
  try { if (typeof levels?.bytes === 'string' && Array.isArray(levels.table)) lists = readLists(levels.table, widen(levels.bytes)); if (typeof raw.finished === 'string') kept = list(JSON.parse(strFromU8(widen(raw.finished)))); } catch { /* The plan is laid out again, with a note. */ }
  const results = kept.flatMap((x): Finished[] => {
    const r = x as Partial<Finished> | null;
    if (!r || typeof r.key !== 'string' || typeof r.by !== 'string' || typeof r.at !== 'string' || !KINDS.includes(r.kind as ResultKind)) return [];
    try { const value = unpack(r.value, lists); return whole(r.kind as ResultKind, value) ? [{ key: r.key, kind: r.kind as ResultKind, value, by: r.by, at: r.at }] : []; } catch { return []; }
  });
  // The finished plan is only shown for the project it was saved with.
  const own = raw.mark === markOf(JSON.stringify(raw.doc)), keys = own ? cleanPlanKeys(raw.plan) : null, plan = keys?.fabric && [keys.roads, keys.fabric].every((k) => results.some((r) => r.key === k)) ? keys : null;
  if (!plan && raw.plan) notes.push(own ? 'The finished plan in the file could not be read, so it is laid out again.' : 'The project was changed outside Plot, so it is laid out again.');
  // Figures and finished plans saved with a scenario count only for the scenario as it was saved.
  const same = raw.scenariosMark === markOf(JSON.stringify(raw.scenarios));
  const scenarios = list(raw.scenarios).filter((s): s is SavedScenario => !!s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.savedAt === 'string' && !!s.snapshot && typeof s.snapshot === 'object' && !unreadable(s.snapshot)).map((s) => ({ id: s.id, name: s.name, savedAt: s.savedAt, snapshot: migrateDoc(s.snapshot), ...written(s), ...(same ? carried(s) : {}) }));
  const gone = list(raw.scenarios).length - scenarios.length;
  if (gone > 0) notes.push(`${gone} ${gone === 1 ? 'version' : 'versions'} in the file could not be read.`);
  const rulesets = list(raw.rulesets).filter((c): c is CustomEntry => !!c && typeof c.id === 'string' && RULESET_KINDS.includes(c.kind) && !problemsOf(c.ruleset).length).map((c) => ({ id: c.id, kind: c.kind, ruleset: c.ruleset, rev: 1 }));
  if (rulesets.length < list(raw.rulesets).length) notes.push('A ruleset in the file does not load, so its rules are left out.');
  return { doc, scenarios, rulesets, results, plan, notes, goals: cleanGoals(raw.goals), sheets: raw.sheets && typeof raw.sheets === 'object' ? mergeExportSettings(raw.sheets) : null };
}

/** A file name from the project title, or the date where it has none. */
export const projectFileName = (title: string, now = new Date()): string => `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || `project-${now.toISOString().slice(0, 10)}`}.plot.json`;
/** The largest file read (bytes): a guard against opening something else by mistake. */
export const MOST_BYTES = DEFAULTS.projectFileMost;
