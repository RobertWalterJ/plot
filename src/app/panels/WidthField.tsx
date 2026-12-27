import { useEffect, useMemo, useState } from 'react';
import { polygon } from '../../geometry/index.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { loadCombined } from '../rulesets.ts';
import { landForWidths, rowOverlaps, rowWidth, streetWidth, WIDTH_LIMITS, widthText } from '../streetWidths.ts';
import { useStore } from '../store.ts';

/** Class widths in the road standards in use, or none where they do not load. */
function useClassWidth() {
  const doc = useStore((s) => s.doc), rev = useStore((s) => s.rulesetRev);
  return useMemo(() => {
    try { const rules = loadCombined(defaultPresetIds(doc)); return { of: (c: string) => rowWidth(rules, c), at: (s: Parameters<typeof streetWidth>[1]) => streetWidth(rules, s) ?? 0 }; } catch { return { of: () => null, at: () => 0 }; }
  }, [doc.engineeringId, doc.zoningId, rev]); // eslint-disable-line react-hooks/exhaustive-deps
}

const land = (v: number) => `${Math.abs(Math.round(v)).toLocaleString('en-CA')} m² ${v < 0 ? 'less' : 'more'} right-of-way`;

/** A right-of-way width for one street, with where it comes from and what it does to the land (SPEC 6.14). Blank follows the class. */
export function WidthField({ id }: { id: string }) {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), set = useStore.getState().setStreetWidth, cls = useClassWidth();
  const street = doc.streets.find((x) => x.id === id), own = street?.width, from = street?.widthFrom;
  const [text, setText] = useState(own?.toString() ?? ''), [why, setWhy] = useState(from ?? '');
  useEffect(() => setText(own?.toString() ?? ''), [id, own]);
  useEffect(() => setWhy(from ?? ''), [id, from]);
  if (!street) return null;
  const given = cls.of(street.roadClass), save = () => {
    const v = Number(text);
    if (!text.trim()) { if (own !== undefined) set(id, null); } else if (v >= WIDTH_LIMITS.min && v <= WIDTH_LIMITS.max) { if (v !== own) set(id, v); } else setText(own?.toString() ?? '');
  };
  // Until the streets are drawn at the new width there is nothing to measure.
  const drawn = roads?.roads.find((r) => r.id === id), more = own !== undefined && drawn && Math.abs(drawn.width - own) < 0.005 ? landForWidths(polygon([...doc.boundary]), roads!, doc.streets, cls.of, id) : null;
  const lost = own !== undefined ? rowOverlaps(doc, cls.at, id) : [];
  return (
    <>
      <label className="field"><span>Right-of-way (m)</span>
        <input type="number" min={WIDTH_LIMITS.min} max={WIDTH_LIMITS.max} step={0.5} value={text} placeholder={given === null ? '' : `${given}, from its class`} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} data-testid="card-street-width" />
      </label>
      {own !== undefined && (
        <>
          <input type="text" className="decision-note" maxLength={200} value={why} aria-label="Source or reason for this width" placeholder="Source or reason for this width" onChange={(e) => setWhy(e.target.value)} onBlur={() => { if (why.trim() !== (from ?? '')) set(id, own, why); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} data-testid="card-street-width-from" />
          <p className="muted small" data-testid="card-street-width-note">{widthText(street, given)}{more !== null && Math.abs(more) >= 1 ? ` That takes ${land(more)}.` : ''}{from ? '' : ' No source given yet.'}</p>
          {lost.length > 0 && <p className="note small" data-testid="card-street-width-lost">Needs a decision: it overlaps {lost.map((o) => `${o.block} by ${Math.round(o.area)} m²`).join(' and ')}. That block is fixed, so nothing has been moved.</p>}
        </>
      )}
    </>
  );
}

/** What all the widths set for single streets add up to. */
export function SetWidths() {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), cls = useClassWidth(), set = doc.streets.filter((s) => s.width !== undefined);
  const more = useMemo(() => (roads && set.length ? landForWidths(polygon([...doc.boundary]), roads, doc.streets, cls.of) : 0), [roads, doc.streets, doc.boundary, cls]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!set.length) return null;
  return <p className="muted small" data-testid="set-widths">{set.length === 1 ? '1 street has its own right-of-way width' : `${set.length} streets have their own right-of-way widths`}{Math.abs(more) >= 1 ? `: ${land(more)} than the road standards would take` : ''}.</p>;
}
