import { useCallback, useEffect, useState } from 'react';
import { duplicateProject, newProject, openKept, openProjectFile, saveProject } from '../projectActions.ts';
import { listProjects, nameProject, removeProject, type KeptProject } from '../projects.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const facts = (p: Pick<KeptProject, 'lots' | 'homes' | 'area' | 'versions'>) => [p.area ? `${(p.area / 10_000).toFixed(1)} ha` : '', p.lots ? `${n0(p.lots)} lots, ${n0(p.homes)} homes` : '', p.versions ? `${p.versions} ${p.versions === 1 ? 'version' : 'versions'}` : ''].filter(Boolean).join(' \u00b7 ');

/** The projects kept in this browser (SPEC 24.9). */
export function ProjectsDialog() {
  const open = useUi((s) => s.projectsOpen), close = () => useUi.getState().setProjects(false), here = useStore((s) => s.projectId), title = useStore((s) => s.exportSettings.title.project);
  const [list, setList] = useState<KeptProject[] | null>(null), [asked, setAsked] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const read = useCallback(() => void listProjects().then(setList), []);
  useEffect(() => { if (open) { setAsked(null); read(); } }, [open, read]);
  if (!open) return null;
  const go = (run: () => Promise<boolean>) => { setBusy(true); void run().then((ok) => { setBusy(false); if (ok) close(); else read(); }); };
  const rest = (list ?? []).filter((p) => p.id !== here);
  return (
    <div className="help-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="help machine" role="dialog" aria-label="Projects" data-testid="projects">
        <header><span>Projects</span><button onClick={close} aria-label="Close projects">Close</button></header>
        <div className="body">
          <label className="field"><span>Open now</span><input value={title} placeholder="Name this project" onChange={(e) => useStore.getState().setExportSettings({ title: { project: e.target.value } })} data-testid="project-name" /></label>
          <div className="row">
            <button onClick={() => go(newProject)} disabled={busy} data-testid="project-new">New project</button>
            <button onClick={() => { close(); openProjectFile(); }} disabled={busy}>Open a file</button>
            <button onClick={() => void saveProject()} disabled={busy}>Save to a file</button>
          </div>
          <h3>Kept in this browser</h3>
          {list && !rest.length && <p className="small muted" data-testid="projects-none">No other projects yet. When you start or open another, this one is kept here.</p>}
          <ul className="list ledger">
            {rest.map((p) => (
              <li key={p.id} data-testid="project-row">
                <input aria-label="Project name" defaultValue={p.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== p.name) void nameProject(p.id, name).then(read); }} data-testid="project-row-name" />
                <span className="acts">
                  <button onClick={() => go(() => openKept(p.id))} disabled={busy} data-testid="project-row-open">Open</button>
                  <button onClick={() => void duplicateProject(p).then(read)} disabled={busy}>Copy</button>
                  <button onClick={() => { if (asked === p.id) void removeProject(p.id).then(read); else setAsked(p.id); }} disabled={busy} data-testid="project-row-remove">{asked === p.id ? 'Remove for good' : 'Remove'}</button>
                </span>
                <span className="sub muted small">{facts(p)}{facts(p) ? '. ' : ''}Last open {new Date(p.savedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">These are only in this browser. Save a file to keep a backup or to pass a project on.</p>
        </div>
      </div>
    </div>
  );
}
