import { useMemo } from 'react';
// NOTICE is inlined at build time, so the credits always match it.
import notice from '../../../NOTICE?raw';
import { parseNotice } from '../credits.ts';
import { useUi } from '../uiStore.ts';

/** About Plot: creator credit, licence, disclaimer and the credits from NOTICE. Opened from the menu only. */
export function About() {
  const open = useUi((s) => s.aboutOpen);
  const setAbout = useUi((s) => s.setAbout);
  const c = useMemo(() => parseNotice(notice), []);
  if (!open) return null;
  return (
    <div className="help-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setAbout(false); }}>
      <div className="help machine about" role="dialog" aria-label="About Plot" data-testid="about">
        <header><span>About Plot</span><button onClick={() => setAbout(false)} aria-label="Close about">Close</button></header>
        <div className="body">
          <p data-testid="about-creator">{c.creator}. {c.copyright}.</p>
          <p className="small">{c.licence}</p>
          <p className="small" data-testid="about-disclaimer">{c.disclaimer}</p>
          {c.groups.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <ul className="credits small" data-testid="about-credits">
                {g.items.map((i) => <li key={i.name}><strong>{i.name}</strong>, {i.licence}{i.holder ? `, ${i.holder}` : ''}{i.use ? <span className="muted">: {i.use}</span> : null}</li>)}
              </ul>
            </section>
          ))}
          {c.fonts.length > 0 && <><h3>Fonts</h3><ul className="credits small">{c.fonts.map((f) => <li key={f}>{f}</li>)}</ul></>}
          {c.data.length > 0 && <><h3>Data</h3><ul className="credits small">{c.data.map((d) => <li key={d}>{d}</li>)}</ul></>}
        </div>
      </div>
    </div>
  );
}
