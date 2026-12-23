import { Fragment } from 'react';
import { useUi } from '../uiStore.ts';

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'Command palette: every action and setting'],
  ['?', 'This list'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Shift+Z', 'Redo'],
  ['Esc', 'Deselect, then back out of the tool in use'],
  ['Enter', 'Finish a boundary or a street'],
  ['Double-click', 'Finish a street'],
  ['Alt+click', 'Curve the next street segment'],
  ['Shift', 'Hold for 15 degree steps'],
  ['Delete', 'Remove the selected node or street'],
  ['F', 'Fit the site in view'],
  ['H', 'Clean view: hide the interface'],
  ['I', 'Isolate the selection'],
  ['M', 'Measure: click points; click the first one for an area'],
  ['Right-click', 'What you can do with the thing under the pointer (press and hold on a touch screen)'],
  ['T', 'Terrain view on or off (with a topo imported)'],
  ['Drag a label', 'Change a number; Shift fine, Ctrl round, click to type'],
  ['1 to 6', 'Go to a step'],
];

export function Shortcuts() {
  const open = useUi((s) => s.helpOpen);
  const setHelp = useUi((s) => s.setHelp);
  if (!open) return null;
  return (
    <div className="help-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setHelp(false); }}>
      <div className="help machine" role="dialog" aria-label="Keyboard shortcuts" data-testid="shortcuts">
        <header><span>Shortcuts</span><button onClick={() => setHelp(false)} aria-label="Close shortcuts">Close</button></header>
        <div className="body">
          <dl>{SHORTCUTS.map(([k, v]) => (<Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>))}</dl>
        </div>
      </div>
    </div>
  );
}
