/**
 * A project as a file (SPEC 24.1): the plan with everything decided on it, its scenarios, and the rulesets the person wrote
 * themselves. Browser storage holds only what is open now, on this computer, so the file is how work is kept and passed on.
 */
import { DEFAULTS } from './defaults.ts';
import { problemsOf, RULESET_KINDS, type CustomEntry } from './customRulesets.ts';
import { migrateDoc, type Doc } from './docmodel.ts';
import type { SavedScenario } from './scenarios.ts';

const FORMAT = 'plot-project';
export interface ProjectFile { doc: Doc; scenarios: SavedScenario[]; rulesets: CustomEntry[]; /** What the file held that could not be read. */ notes: string[] }

/** The rulesets of the person's own that a project or its scenarios use. */
const used = (docs: readonly Doc[], customs: readonly CustomEntry[]) => { const text = JSON.stringify(docs.map((d) => [d.zoningId, d.accessId, d.engineeringId, d.zones, d.lotMix])); return customs.filter((c) => text.includes(JSON.stringify(c.id))); };

export function writeProject(doc: Doc, scenarios: readonly SavedScenario[], customs: readonly CustomEntry[], now = new Date()): string {
  return JSON.stringify({ format: FORMAT, v: 1, savedAt: now.toISOString(), doc, scenarios, rulesets: used([doc, ...scenarios.map((s) => s.snapshot)], customs) });
}

/** Reads a project file. Throws with a plain message where it is not one. */
export function readProject(text: string): ProjectFile {
  let raw: { format?: unknown; v?: unknown; doc?: unknown; scenarios?: unknown; rulesets?: unknown } | null;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not a Plot project: it could not be read.'); }
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT || !raw.doc || typeof raw.doc !== 'object') throw new Error('This file is not a Plot project.');
  if (typeof raw.v !== 'number' || raw.v > 1) throw new Error('This project was saved by a newer version of Plot. Reload Plot and try again.');
  const notes: string[] = [], list = (x: unknown) => (Array.isArray(x) ? x : []);
  const doc = migrateDoc(raw.doc as Partial<Doc>);
  const lost = list((raw.doc as Partial<Doc>).planned).length - doc.planned.length;
  if (lost > 0) notes.push(`${lost} ${lost === 1 ? 'block' : 'blocks'} in the file could not be read.`);
  const scenarios = list(raw.scenarios).filter((s): s is SavedScenario => !!s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.savedAt === 'string' && !!s.snapshot && typeof s.snapshot === 'object').map((s) => ({ id: s.id, name: s.name, savedAt: s.savedAt, snapshot: migrateDoc(s.snapshot) }));
  const rulesets = list(raw.rulesets).filter((c): c is CustomEntry => !!c && typeof c.id === 'string' && RULESET_KINDS.includes(c.kind) && !problemsOf(c.ruleset).length).map((c) => ({ id: c.id, kind: c.kind, ruleset: c.ruleset, rev: 1 }));
  if (rulesets.length < list(raw.rulesets).length) notes.push('A ruleset in the file does not load, so its rules are left out.');
  return { doc, scenarios, rulesets, notes };
}

/** A file name from the project title, or the date where it has none. */
export const projectFileName = (title: string, now = new Date()): string => `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || `project-${now.toISOString().slice(0, 10)}`}.plot.json`;
/** The largest file read (bytes): a guard against opening something else by mistake. */
export const MOST_BYTES = DEFAULTS.projectFileMost;
