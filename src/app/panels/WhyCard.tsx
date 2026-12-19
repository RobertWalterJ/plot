import { Fragment, useMemo } from 'react';
import { defaultPresetIds } from '../docmodel.ts';
import { jumpTo } from '../jump.ts';
import { loadCombined } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { safeRules, whyStat, whyViolation, type Why } from '../why.ts';

/** "Why this number": the result, the formula with real inputs, the rule excerpt and citation, and the ruleset version. */
export function WhyCard() {
  const target = useUi((s) => s.why);
  const setWhy = useUi((s) => s.setWhy);
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const rev = useStore((s) => s.rulesetRev);

  const why: Why | null = useMemo(() => {
    if (!target) return null;
    if (target.kind === 'card') return target.why;
    if (target.kind === 'stat') return whyStat(target.id, doc.mode === 'subdivision' ? fabric : undefined, doc.mode === 'parking' ? layout : null);
    const rules = safeRules(() => loadCombined(defaultPresetIds(doc)));
    const lot = fabric?.lots.find((l) => l.id === target.violation.geometryRef);
    return whyViolation(target.violation, rules, lot ? `Lot ${lot.number}` : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, doc, fabric, layout, rev]);

  if (!target || !why) return null;
  return (
    <aside className="why machine" role="dialog" aria-label="Why this number" data-testid="why-card">
      <header><span>Why / {why.title}</span><button onClick={() => setWhy(null)} aria-label="Close" data-testid="why-close">Esc</button></header>
      <div className="body">
        <p data-testid="why-result">{why.result}</p>
        {why.numbers && <dl className="facts">{why.numbers.map((r) => (<Fragment key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></Fragment>))}</dl>}
        <div className="formula" data-testid="why-formula">{why.formula.map((f, i) => <div key={i}>{f}</div>)}</div>
        {why.excerpt && <blockquote>{why.excerpt}</blockquote>}
        {why.citation && <p className="small" data-testid="why-citation">{why.citation}</p>}
        {why.ruleset && <p className="muted small" data-testid="why-ruleset">Ruleset: {why.ruleset}{why.status && why.status !== 'verified' ? ` (${why.status})` : ''}</p>}
        <p className="muted small">A preliminary check against the rules as transcribed, not a determination.</p>
        {why.refs && why.refs.length > 0 && <div className="row"><button onClick={() => jumpTo(why.refs!)} data-testid="why-show">Show on the plan</button></div>}
      </div>
    </aside>
  );
}
