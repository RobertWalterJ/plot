/**
 * What a project file or an import held that this version of Plot does not use (SPEC 24.3). It is kept word for word
 * and saved again, so a version that does know it, or another program, still finds it. Nothing is guessed from it.
 */
type Fields = Record<string, unknown>;
/** fields: parts of a thing that is on the plan. `used` is what Plot went by instead, where it had to choose. item: a whole thing that could not be read. */
export interface Unread { list: string; id: string; fields?: Fields; used?: Fields; item?: unknown }

const LISTS = ['streets', 'planned', 'brief', 'openSpace', 'accessPoints', 'phases', 'points'] as const;
/** Choices Plot replaces with its own where it does not know the one given. */
const CHOICES: Record<string, readonly string[]> = { planned: ['use'], brief: ['use'] };
const RULES = ['zoningId', 'accessId', 'engineeringId'] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const rows = (x: unknown): Fields[] => (Array.isArray(x) ? x.filter((v): v is Fields => !!v && typeof v === 'object') : []);
const clean = (raw: unknown): Unread[] => rows(raw).flatMap((u): Unread[] => (typeof u.list === 'string' && typeof u.id === 'string' ? [u as unknown as Unread] : []));

/** Put back what an earlier reading set aside, so this version can try it again. A choice the person has made since stands. */
export function withUnread(raw: Fields): Fields {
  const out = { ...raw };
  for (const u of clean(raw.unread)) {
    if (u.list === 'project') { for (const [k, v] of Object.entries(u.fields ?? {})) if (same(out[k], u.used?.[k])) out[k] = v; continue; }
    if (!(LISTS as readonly string[]).includes(u.list)) continue;
    const list = Array.isArray(out[u.list]) ? (out[u.list] as Fields[]) : [];
    out[u.list] = u.item !== undefined ? [...list, u.item] : list.map((x) => (x && x.id === u.id ? { ...x, ...Object.fromEntries(Object.entries(u.fields ?? {}).filter(([k]) => same(x[k], u.used?.[k]))) } : x));
  }
  return out;
}

/** What `raw` holds that the cleaned project does not. */
export function unreadOf(raw: Fields, doc: Fields): Unread[] {
  const out: Unread[] = [];
  const rules = RULES.filter((k) => typeof raw[k] === 'string' && raw[k] && raw[k] !== doc[k]);
  if (rules.length) out.push({ list: 'project', id: 'rules', fields: Object.fromEntries(rules.map((k) => [k, raw[k]])), used: Object.fromEntries(rules.map((k) => [k, doc[k]])) });
  for (const list of LISTS) {
    const now = new Map(rows(doc[list]).map((x) => [x.id, x]));
    (Array.isArray(raw[list]) ? raw[list] : []).forEach((x: unknown, i: number) => {
      const o = x && typeof x === 'object' ? (x as Fields) : null, had = o && now.get(o.id);
      if (!o || !had) { if (x !== null && x !== undefined) out.push({ list, id: String(o?.id ?? i), item: x }); return; }
      const missing = Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== false && (!(k in had) || (CHOICES[list]?.includes(k) && !same(o[k], had[k]))));
      if (missing.length) { const used = Object.fromEntries(missing.filter((k) => k in had).map((k) => [k, had[k]])); out.push({ list, id: String(o.id), fields: Object.fromEntries(missing.map((k) => [k, o[k]])), ...(Object.keys(used).length ? { used } : {}) }); }
    });
  }
  return out;
}

const THING: Record<string, string> = { streets: 'street', planned: 'block', brief: 'line in the block list', openSpace: 'open space', accessPoints: 'access point', phases: 'phase', points: 'marked point' };
const RULE: Record<string, string> = { zoningId: 'zoning', accessId: 'accessibility', engineeringId: 'street' };
/** The ones worth the person's attention, in a line each: what could not be read, and what Plot chose instead. Spare fields are only counted. */
export function unreadLines(list: readonly Unread[]): { key: string; text: string; id?: string; list: string }[] {
  return list.flatMap((u, i) => {
    const key = `${u.list}:${u.id}:${i}`;
    if (u.list === 'project') return Object.entries(u.fields ?? {}).filter(([k]) => RULE[k]).map(([k, v]) => ({ key: `${key}:${k}`, list: u.list, text: `The plan was drawn under ${RULE[k]} rules this copy of Plot does not have ("${String(v)}"). Plot's usual ones are used until you choose.` }));
    if (u.item !== undefined) return [{ key, list: u.list, text: `A ${THING[u.list] ?? 'part'} in the file could not be read. It is kept in the project and is not on the plan.` }];
    return u.list === 'planned' && u.fields && 'use' in u.fields ? [{ key, list: u.list, id: u.id, text: `A block's use, "${String(u.fields.use)}", is not one Plot knows. The land is held and its use is yours to decide.` }] : [];
  });
}
