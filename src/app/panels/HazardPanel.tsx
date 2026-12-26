import { useMemo, useRef, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import type { GisSource } from '../../io/gisImport.ts';
import { HAZARD_KINDS, HAZARD_LABELS, hazardSetback, PERMIT_SOURCE, studyDistance, takesLand, type HazardFeature, type HazardKind } from '../../principles/naturalHazards.ts';
import { newId } from '../../core/zones.ts';
import { HAZARD_PAINT, LINES } from '../drawHazards.ts';
import { hazardChecks, hazardsAround, hazardsFromFile, hazardsOf, hazardTown, siteLeft } from '../hazards.ts';
import { BLOCK_LABELS } from '../brief.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`, LEVEL = { fine: 'Fine', warn: 'Warning', stop: 'Stop', ask: 'To confirm' } as const;
const id = () => newId('h');

/** Flood plains, banks, slopes, wetlands and habitat: the land each keeps clear, where the distance comes from, and what is still to confirm. */
export function HazardPanel() {
  const doc = useStore((s) => s.doc), terrain = useStore((s) => s.terrain.result), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), stale = useStore((s) => !!s.sub.fabricStale), drawing = useStore((s) => s.blockDraft?.hazard);
  const show = useUi((s) => s.showHazards), st = useStore.getState, file = useRef<HTMLInputElement>(null);
  const [draw, setDraw] = useState<HazardKind>('bank'), [note, setNote] = useState(''), [ask, setAsk] = useState<{ src: GisSource; layers: string[]; said: Record<string, HazardKind | null> } | null>(null);
  const deps = [doc.boundary, doc.hazards, doc.zoningId, doc.principles.planting];
  const plan = useMemo(() => hazardsOf(doc), deps), town = useMemo(() => hazardTown(doc), deps), study = useMemo(() => studyDistance(town), [town]);
  const checks = useMemo(() => (plan ? hazardChecks(plan, doc.hazards, fabric && roads && !stale && doc.mode === 'subdivision' ? {
    lots: fabric.lots, row: roads.row, blocks: doc.planned.map((b) => ({ label: BLOCK_LABELS[b.use], polygon: { outer: b.ring, holes: [] }, use: b.use })),
  } : null, study, PERMIT_SOURCE) : []), [plan, fabric, roads, stale, study, doc.planned]);
  const kinds = HAZARD_KINDS.flatMap((k) => { const f = doc.hazards.features.filter((x) => x.kind === k); return f.length ? [{ k, f }] : []; });
  const around = doc.surroundings ? hazardsAround(doc.surroundings, doc.boundary, id) : [], loaded = doc.hazards.features.some((f) => f.source.startsWith('Map of the surroundings'));
  const take = (src: GisSource, said: Record<string, HazardKind | null>) => {
    const r = hazardsFromFile(src, doc.georef, doc.boundary, id, said);
    if (r.problem) { setNote(r.problem); return; }
    if (r.unknown.length) { setAsk({ src, layers: r.unknown, said }); return; }
    setAsk(null); setNote(r.features.length ? '' : `Nothing in ${src.fileName} is on or near the site. That can mean none is mapped, not that there is none.`);
    st().addHazards('Load natural features', r.features);
  };
  const load = async (f: File) => { try { const { readGisFile } = await import('../../io/gisImport.ts'); take(await readGisFile(f.name, new Uint8Array(await f.arrayBuffer())), {}); } catch (e) { setNote(e instanceof Error ? e.message : 'Plot cannot read that file.'); } };
  const facts = plan ? siteLeft(plan) : null, lines = doc.hazards.features.some((f) => f.line);
  return (
    <section className="panel" aria-label="Natural hazards and heritage" data-testid="hazard-panel">
      <h2>Natural hazards and heritage</h2>
      {!kinds.length && <p className="muted small">Flood plains, valley banks, steep slopes, wetlands, woodland and habitat. Load the conservation authority{'\u2019'}s map layers or draw each area. Streets and lots stay off them and their setbacks.</p>}
      {facts && <dl className="facts" data-testid="hazard-facts"><dt>Keep clear</dt><dd>{ha(facts.keep)}</dd><dt>Left to plan</dt><dd>{ha(facts.left)}{facts.pieces > 1 ? `, in ${facts.pieces} pieces` : ''}</dd></dl>}
      {kinds.map(({ k, f }) => <KindRow key={k} kind={k} features={f} />)}
      <div className="row">
        <button onClick={() => file.current?.click()} data-testid="hazard-import">Load a map layer</button>
        <input ref={file} type="file" accept=".zip,.geojson,.json,.gpkg,.dxf" hidden data-testid="hazard-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
        {around.length > 0 && !loaded && <button onClick={() => st().addHazards('Use mapped streams and wetlands', around)} data-testid="hazard-around">Use mapped streams, wetlands and woods</button>}
        {lines && terrain && <button onClick={() => st().readHazardBanks()} title="Steep ground beside the streams and ditches, as a first reading of the top of bank" data-testid="hazard-banks">Read the banks from the ground</button>}
      </div>
      <div className="row">
        <select aria-label="Kind of area to draw" value={draw} onChange={(e) => setDraw(e.target.value as HazardKind)} data-testid="hazard-kind">{HAZARD_KINDS.map((k) => <option key={k} value={k}>{HAZARD_LABELS[k]}</option>)}</select>
        <button aria-pressed={!!drawing} onClick={() => st().startHazard(draw)} data-testid="hazard-draw">{drawing ? 'Click each corner...' : 'Draw'}</button>
      </div>
      {ask?.layers.map((l) => (
        <label key={l} className="field"><span>What does the layer {l} show?</span>
          <select value="" onChange={(e) => take(ask.src, { ...ask.said, [l]: e.target.value === 'none' ? null : (e.target.value as HazardKind) })} data-testid="hazard-ask"><option value="">Choose...</option>{HAZARD_KINDS.map((k) => <option key={k} value={k}>{HAZARD_LABELS[k]}</option>)}<option value="none">Leave it out</option></select></label>
      ))}
      {note && <p className="note error" data-testid="hazard-note">{note}</p>}
      {checks.length > 0 && <ul className="review" data-testid="hazard-checks">{checks.map((c) => <li key={c.id} data-level={c.level} data-ok={c.level === 'stop' ? '0' : undefined}><strong>{LEVEL[c.level]}:</strong> {c.text}{c.source && <> <span className="muted small">{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</span></>}</li>)}</ul>}
      {kinds.length > 0 && <>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => useUi.getState().setShowHazards(e.target.checked)} data-testid="hazard-show" /> Show on the plan</label>
        {show && <ul className="list swatches"><li><span className="swatch" style={{ background: LINES.keep }} /><span>Edge of the land to keep clear</span></li>{!!plan?.permit.length && <li><span className="swatch" style={{ background: LINES.permit }} /><span>Conservation authority permit needed</span></li>}{!!plan?.study.length && <li><span className="swatch" style={{ background: LINES.study }} /><span>Study may be needed, {study!.value} m</span></li>}</ul>}
        <p className="muted small">A planning check. Mapped limits can be out of date or approximate: a survey and studies on site set the real ones.</p>
      </>}
    </section>
  );
}

function KindRow({ kind, features }: { kind: HazardKind; features: HazardFeature[] }) {
  const doc = useStore((s) => s.doc), st = useStore.getState, own = doc.hazards.distances, d = hazardSetback(kind, hazardTown(doc), own), area = features.reduce((s, f) => s + (f.ring ? polygonArea({ outer: f.ring, holes: [] }) : 0), 0);
  const ids = features.map((f) => f.id), off = features.every((f) => f.off), sources = [...new Set(features.map((f) => f.source).filter(Boolean))];
  return (
    <div className="hazard" data-testid={`hazard-${kind}`}>
      <div className="row">
        <label className="check"><input type="checkbox" checked={!off} onChange={(e) => st().updateHazards(ids, { off: !e.target.checked })} /> <span className="swatch" style={{ background: HAZARD_PAINT[kind] }} /> {HAZARD_LABELS[kind]}{area ? <span className="muted small"> {ha(area)} mapped</span> : null}</label>
        <button className="link" onClick={() => st().updateHazards(ids, null)} aria-label={`Remove ${HAZARD_LABELS[kind].toLowerCase()}`}>Remove</button>
      </div>
      {takesLand(kind) && kind !== 'floodplain' && <label className="field"><span>Setback (m){d.from === 'person' ? ', set by you' : d.from === 'none' ? ', not found' : ''}</span>
        <input type="number" min={0} max={500} value={own[kind] ?? d.value ?? ''} placeholder="Not found" onChange={(e) => st().setHazardDistance(kind, e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} data-testid={`hazard-distance-${kind}`} /></label>}
      {d.from === 'draft' && <p className="note" data-testid={`hazard-draft-${kind}`}>{d.pending} m in a draft by-law that is not confirmed, so it is not applied. <button className="link" onClick={() => st().setHazardDistance(kind, d.pending!)}>Use {d.pending} m</button></p>}
      <p className="muted small">{sources.join('; ')}{d.text ? <>. Setback: {d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.text}</a> : d.text}</> : null}</p>
    </div>
  );
}
