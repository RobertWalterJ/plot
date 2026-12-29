import { useEffect, useMemo } from 'react';
import { effectiveChoice, treatmentOf } from '../../survey/state.ts';
import { CONSTRAINT_TYPES, EVIDENCE_TEXT, TREATMENT_LABEL, TYPE_LABEL, evidenceOf, hasType, treatmentsFor, type ConstraintType, type Treatment } from '../../survey/treatments.ts';
import { pointsOfGeometry } from '../../survey/geom.ts';
import { CONSTRAINT_STATUSES, KIND_LABEL, STATUS_LABEL, type ConstraintStatus, type SurveyConstraint } from '../../survey/types.ts';
import { streetNames } from '../../principles/planNames.ts';
import { runSurveyCheck } from '../surveyCheck.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const OPEN_REASON = {
  'needs-documentation': 'Needs documentation',
  'no-geometry': 'Respected, but no line on the survey to check',
  'pdf-trace-or-confirm': 'Trace on the plan or confirm',
  consent: 'Needs the easement holder\u2019s consent',
  release: 'To be released: record the release instrument',
  'through-way': 'Kept as a paved through-way: confirm with the holder',
} as const;

const confidenceText = { high: 'high confidence', medium: 'medium confidence', low: 'low confidence' } as const;

/** Frame a constraint on the plan and emphasise it there, even when the overlay is off. */
export function showConstraint(c: SurveyConstraint): void {
  useUi.getState().setSurveyFocus(c.id);
  if (c.geometry) useStore.getState().frameTo(pointsOfGeometry(c.geometry));
}

/**
 * Step 1, after a survey is imported: how many constraints were found, each
 * with its source, confidence and status, and the global switch. Moving on
 * from Step 1 puts the plan overlay away again; it is for reviewing.
 */
export function SurveyReviewPanel() {
  const survey = useStore((s) => s.doc.survey);
  const show = useUi((s) => s.surveyShow);
  const focus = useUi((s) => s.surveyFocus);
  const st = useStore.getState;
  useEffect(() => () => useUi.getState().setSurveyShow(false), []);
  if (!survey) return null;

  if (survey.source === 'pdf') return <PdfChecklist />;
  const n = survey.constraints.length;
  const off = survey.ignoreAll;
  return (
    <section className="panel survey-review" aria-label="Survey review" data-testid="survey-review">
      <h2 data-testid="survey-review-title">Survey review: {n} {n === 1 ? 'constraint' : 'constraints'} found</h2>
      <p className="muted small">From {survey.fileName}. Respect each one, mark it as needing documentation, or ignore it. Set the type and how the layout treats it. The Check step and the generators read these.</p>
      <label className="check"><input type="checkbox" checked={survey.ignoreAll} onChange={(e) => st().setSurveyIgnoreAll(e.target.checked)} data-testid="survey-ignore-all" /> Ignore all survey and title constraints</label>
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => useUi.getState().setSurveyShow(e.target.checked)} data-testid="survey-show" /> Show constraints on the plan</label>
      <ul className="list survey-list" data-testid="survey-list" style={off ? { opacity: 0.55 } : undefined}>
        {survey.constraints.map((c) => {
          const choice = effectiveChoice(survey, c);
          return (
            <li key={c.id} className={focus === c.id ? 'sel' : ''} data-testid="constraint-row" data-id={c.id} data-kind={c.kind} data-confidence={c.confidence} data-status={choice.status}
              onMouseEnter={() => useUi.getState().setSurveyFocus(c.id)} onMouseLeave={() => useUi.getState().setSurveyFocus(null)}>
              <span style={{ minWidth: 0, flex: 1 }}>
                <strong>{c.label}</strong>
                <span className="muted small" style={{ display: 'block' }}>
                  {KIND_LABEL[c.kind]}{c.source.layer ? `, layer ${c.source.layer}` : ', no geometry found'}, {confidenceText[c.confidence]}
                </span>
                {c.source.text && <span className="muted small" style={{ display: 'block' }}>Label: {c.source.text}</span>}
                {c.encroachment && <span className="muted small" style={{ display: 'block' }}>{c.encroachment.subject.toLowerCase()} {c.encroachment.distance ?? '?'} m {c.encroachment.direction.toLowerCase()}</span>}
                <span className="muted small" style={{ display: 'block' }} data-testid="constraint-evidence">Evidence: {EVIDENCE_TEXT[evidenceOf(c)]}</span>
                {!off && choice.status !== 'ignore' && <TreatmentControls c={c} />}
                {!off && choice.status === 'ignore' && (
                  <input type="text" placeholder="Reason (optional)" defaultValue={survey.choices[c.id]?.reason ?? ''} aria-label={`Reason for ignoring ${c.label}`} data-testid="constraint-reason"
                    onBlur={(e) => { if ((survey.choices[c.id]?.reason ?? '') !== e.target.value.trim()) st().setConstraintStatus(c.id, 'ignore', e.target.value); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                )}
              </span>
              <span className="acts">
                <label className="muted small" htmlFor={`cs-status-${c.id}`}>Status</label>
                <select id={`cs-status-${c.id}`} value={choice.status} disabled={off} aria-label={`Status of ${c.label}`} data-testid="constraint-status" onChange={(e) => st().setConstraintStatus(c.id, e.target.value as ConstraintStatus, survey.choices[c.id]?.reason)}>
                  {CONSTRAINT_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
                <button onClick={() => showConstraint(c)} disabled={!c.geometry} data-testid="constraint-show">Show</button>
              </span>
            </li>
          );
        })}
      </ul>
      {survey.constraints.length === 0 && <p className="muted small">Nothing in this survey reads as a constraint.</p>}
      <p className="links"><button className="link" onClick={() => st().setSurvey(null)} data-testid="survey-remove">Remove this review</button></p>
    </section>
  );
}

/**
 * Type and treatment for one constraint (SPEC 21.12): kept apart from its check status and its evidence.
 * Shown only where there is a choice to make; a type is Plot's suggestion until the person confirms it.
 */
function TreatmentControls({ c }: { c: SurveyConstraint }) {
  const survey = useStore((s) => s.doc.survey)!;
  const st = useStore.getState;
  const t = treatmentOf(survey, c);
  const options = treatmentsFor(c.kind);
  if (!hasType(c.kind) && options.length < 2) return null;
  return (
    <span className="treatment tgrid">
      {hasType(c.kind) && (
        <><label className="muted small" htmlFor={`cs-type-${c.id}`}>Type</label>
        <select id={`cs-type-${c.id}`} value={t.typeConfirmed ? t.type ?? '' : ''} aria-label={`Type of ${c.label}`} data-testid="constraint-type" onChange={(e) => st().setConstraintType(c.id, e.target.value as ConstraintType)}>
          {!t.typeConfirmed && <option value="">{t.type ? `${TYPE_LABEL[t.type]} (suggested)` : 'Set the type'}</option>}
          {CONSTRAINT_TYPES.map((x) => <option key={x} value={x}>{TYPE_LABEL[x]}</option>)}
        </select></>
      )}
      {options.length > 1 && (
        <><label className="muted small" htmlFor={`cs-treat-${c.id}`}>Treatment</label>
        <select id={`cs-treat-${c.id}`} value={t.treatment ?? ''} aria-label={`Treatment of ${c.label}`} data-testid="constraint-treatment" onChange={(e) => st().setConstraintTreatment(c.id, e.target.value as Treatment)}>
          {options.map((x) => <option key={x} value={x}>{TREATMENT_LABEL[x]}</option>)}
        </select></>
      )}
      {t.treatment === 'release' && (
        <input type="text" placeholder="Release instrument" defaultValue={t.released ?? ''} aria-label={`Release instrument for ${c.label}`} data-testid="constraint-release"
          onBlur={(e) => { if ((t.released ?? '') !== e.target.value.trim()) st().setConstraintReleased(c.id, e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      )}
    </span>
  );
}

/** A PDF has text and no usable geometry: a checklist to trace or confirm. */
function PdfChecklist() {
  const survey = useStore((s) => s.doc.survey)!;
  const st = useStore.getState;
  const open = survey.checklist.filter((i) => i.state === 'open').length;
  return (
    <section className="panel survey-review" aria-label="Survey review" data-testid="survey-review">
      <h2 data-testid="survey-review-title">Survey review: {survey.checklist.length} {survey.checklist.length === 1 ? 'item' : 'items'} to trace or confirm</h2>
      <p className="muted small" data-testid="survey-pdf-note">
        {survey.note ?? `Read from the text of ${survey.fileName}. A PDF carries no geometry Plot can use, so trace each item on the plan with the drawing tools, or confirm it. ${open} still open.`}
      </p>
      <ul className="list survey-list" data-testid="survey-checklist">
        {survey.checklist.map((i) => (
          <li key={i.id} data-testid="checklist-row" data-kind={i.kind} data-state={i.state}>
            <span style={{ minWidth: 0, flex: 1 }}>
              <strong>{i.label}</strong>
              <span className="muted small" style={{ display: 'block' }}>{i.text}</span>
              <span className="muted small" style={{ display: 'block' }}>Page {i.page}, {i.where}{i.instrument ? `, instrument ${i.instrument}` : ''}{i.part ? `, part ${i.part}` : ''}{i.plan ? `, plan ${i.plan}` : ''}</span>
            </span>
            <span className="acts">
              <button aria-pressed={i.state === 'confirmed'} onClick={() => st().setChecklistItem(i.id, i.state === 'confirmed' ? 'open' : 'confirmed')} data-testid="checklist-confirm">{i.state === 'confirmed' ? 'Confirmed' : 'Confirm'}</button>
              <button aria-pressed={i.state === 'dismissed'} onClick={() => st().setChecklistItem(i.id, i.state === 'dismissed' ? 'open' : 'dismissed')} data-testid="checklist-dismiss">{i.state === 'dismissed' ? 'Dismissed' : 'Dismiss'}</button>
            </span>
          </li>
        ))}
      </ul>
      <p className="links"><button className="link" onClick={() => st().setSurvey(null)} data-testid="survey-remove">Remove this review</button></p>
    </section>
  );
}

/** Step 4: overlaps with respected constraints, the open items and what was ignored. */
export function SurveyCheckPanel() {
  const survey = useStore((s) => s.doc.survey);
  const roads = useStore((s) => s.sub.roads);
  const fabric = useStore((s) => s.sub.fabric), streets = useStore((s) => s.doc.streets);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const sub = useStore((s) => s.doc.mode === 'subdivision');
  const check = useMemo(() => runSurveyCheck(survey, roads, sub ? fabric : undefined, sub ? null : layout, streetNames(streets)), [survey, roads, fabric, layout, sub, streets]);
  if (!survey || (survey.constraints.length === 0 && survey.checklist.length === 0)) return null;
  const byConstraint = new Map<string, { title: string; clause: string; document: string; count: number; unit: string; worst: number; refs: string[] }>();
  for (const v of check.violations) {
    const g = byConstraint.get(v.constraintId);
    if (!g) byConstraint.set(v.constraintId, { title: v.title, clause: v.citation.clause, document: v.citation.document, count: 1, unit: v.unit, worst: v.provided, refs: [v.geometryRef] });
    else { g.count++; g.refs.push(v.geometryRef); g.worst = Math.max(g.worst, v.provided); }
  }
  const constraintOf = (id: string) => survey.constraints.find((c) => c.id === id);
  const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
  const verdict = check.ignoreAll
    ? `ALL ${survey.constraints.length} IGNORED`
    : `${byConstraint.size} OVERLAPPED \u00B7 ${check.openItems.length} OPEN \u00B7 ${check.ignored.length} IGNORED`;
  return (
    <section className="panel" aria-label="Survey and title constraints" data-testid="survey-check">
      <h2>Survey and title constraints</h2>
      <p className="verdict" data-testid="survey-verdict">{verdict}</p>
      {check.ignoreAll && <p className="muted small" data-testid="survey-ignored-all">Every survey and title constraint is set to be ignored. Turn that off on Step 1 to check the layout against them.</p>}
      {!check.ignoreAll && sub && !fabric && <p className="muted small">The overlaps appear once the layout is made.</p>}
      <ul className="list ledger" data-testid="survey-violations">
        {[...byConstraint.entries()].map(([id, g]) => {
          const c = constraintOf(id);
          return (
            <li key={id} data-testid="survey-violation" data-constraint={id}>
              <span>{g.title}</span>
              <span className="acts">{c && <button onClick={() => showConstraint(c)} data-testid="survey-violation-show">Show</button>}</span>
              <span className="sub muted small">{g.count} {g.count === 1 ? 'place' : 'places'}, {g.document}, {g.clause}, worst {fmt(g.worst)} {g.unit === 'm2' ? 'm\u00b2' : 'm'}</span>
            </li>
          );
        })}
      </ul>
      {check.openItems.length > 0 && (
        <>
          <h3>Open items</h3>
          <ul className="list" data-testid="survey-open">
            {check.openItems.map((o) => {
              const c = constraintOf(o.id);
              return (
                <li key={o.id} data-testid="survey-open-item">
                  <span>{o.label}<span className="muted small" style={{ display: 'block' }}>{OPEN_REASON[o.reason]}{o.detail ? `: ${o.detail}` : ''}</span></span>
                  {c?.geometry && <button onClick={() => showConstraint(c)}>Show</button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {!check.ignoreAll && check.ignored.length > 0 && (
        <p className="muted small" data-testid="survey-ignored">Ignored: {check.ignored.map((i) => `${i.label}${i.reason ? ` (${i.reason})` : ''}`).join('; ')}. Exported sheets list these.</p>
      )}
      {!check.ignoreAll && check.burdened.length > 0 && (
        <p className="muted small" data-testid="survey-burdened">Lots over an easement: {check.burdened.length}. The lot stays whole; its building envelope keeps off the easement.</p>
      )}
      {check.toRelease.length > 0 && <p className="muted small" data-testid="survey-to-release">To be released: {check.toRelease.map((i) => `${i.label}${i.reason ? ` (${i.reason})` : ''}`).join('; ')}. Exported sheets list these.</p>}
      <p className="muted small">The generators keep lots off conveyed land and buildings off easements and rights-of-way you respect.</p>
    </section>
  );
}
