import { useMemo } from 'react';
// NOTICE is inlined at build time, so the credits always match it.
import notice from '../../../NOTICE?raw';
import { parseNotice } from '../credits.ts';
import { BUILD_INFO, SOURCE_URL } from '../buildInfo.ts';
import { rulesetEditions } from '../aboutInfo.ts';
import wordmark from '../plot-wordmark-theme.svg?raw';
import { useUi } from '../uiStore.ts';

/** About Plot: what it does, the disclaimer, versions, data handling, licence and the credits from NOTICE. Opened from the menu only. */
export function About() {
  const open = useUi((s) => s.aboutOpen);
  const setAbout = useUi((s) => s.setAbout);
  const c = useMemo(() => parseNotice(notice), []);
  const editions = useMemo(() => (open ? rulesetEditions() : []), [open]);
  if (!open) return null;
  return (
    <div className="help-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setAbout(false); }}>
      <div className="help machine about" role="dialog" aria-label="About Plot" data-testid="about">
        <header><span>About Plot</span><button onClick={() => setAbout(false)} aria-label="Close about">Close</button></header>
        <div className="body">
          <div className="about-logo" role="img" aria-label="Plot" dangerouslySetInnerHTML={{ __html: wordmark }} />
          <h3>What Plot does</h3>
          <p className="small">Plot prepares preliminary site, subdivision and parking analysis from the inputs you provide: a site, a by-law ruleset, design choices, and any survey or topographic file you load. It lays out test fits and checks them against the rules as transcribed, with a citation for every value.</p>
          <p className="small about-disclaimer" data-testid="about-disclaimer"><strong>Conceptual only.</strong> {c.disclaimer}</p>

          <h3>Version</h3>
          <ul className="credits small" data-testid="about-version">
            <li><strong>Plot</strong> {BUILD_INFO.version}, built {BUILD_INFO.buildDate}, commit {BUILD_INFO.commit}</li>
          </ul>
          <details className="small">
            <summary>Ruleset editions</summary>
            <ul className="credits small" data-testid="about-rulesets">
              {editions.map((p) => p.files.map((f) => (
                <li key={`${p.id}/${f.name}`}><strong>{f.name}</strong>{p.custom ? ' (custom)' : ''}: {f.edition}. {f.verified} of {f.total} values checked against the source.</li>
              )))}
            </ul>
          </details>

          <h3>Your data</h3>
          <p className="small">Projects are kept in this browser and in the files you export. Plot has no server and no account, and does not upload your project. When you switch the map on, tiles for the area in view are requested from the tile provider you chose.</p>

          <h3>Source and licence</h3>
          <p className="small" data-testid="about-creator">{c.creator}. {c.copyright}.</p>
          <p className="small">{c.licence} Source code, issues and the full licence: <a href={SOURCE_URL} target="_blank" rel="noreferrer">{SOURCE_URL.replace('https://', '')}</a>.</p>

          {c.groups.map((g) => (
            <section key={g.title}>
              <h3>Credits: {g.title.toLowerCase()}</h3>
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
