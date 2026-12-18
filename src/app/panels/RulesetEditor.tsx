import { useMemo, useState } from 'react';
import template from '../../../rulesets/template/template.json';
import { loadRuleset, resolve, RulesetError, rulesetFromTable, rulesetToTable, type Citation, type Rule, type Ruleset, type Value } from '../../rules/index.ts';
import { addCustom, addImported, discardDraft, editCustom, mergeRulesets, problemsOf, removeCustom, type CustomEntry, type RulesetKind } from '../customRulesets.ts';
import { downloadText, rulesetFileName, slug } from '../download.ts';
import {
  UNITS, STATUSES, addCase, addInput, addRule, enumText, modeOf, moveCase, parseEnum, patchCase, patchCitation, patchInput, patchRule,
  removeCase, removeInput, removeRuleAt, setMode,
} from '../ruleEdit.ts';
import { PRESETS, findPreset, presetJson } from '../rulesets.ts';
import { useStore } from '../store.ts';

const KINDS: RulesetKind[] = ['zoning', 'accessibility', 'engineering'];
const takenIds = () => PRESETS.flatMap((p) => [p.id, ...(p.aliases ?? [])]);

/** A preset's files as one ruleset (rules and options in file order). */
const presetRuleset = (id: string): Ruleset => mergeRulesets(presetJson(id) as Ruleset[]);

function CitationFields({ value, onChange, idPrefix }: { value: Citation; onChange: (c: Citation) => void; idPrefix: string }) {
  return (
    <div className="citation">
      <label className="field"><span>Document</span><input value={value.document} onChange={(e) => onChange(patchCitation(value, { document: e.target.value }))} data-testid={`${idPrefix}-document`} /></label>
      <label className="field"><span>Clause</span><input value={value.clause} onChange={(e) => onChange(patchCitation(value, { clause: e.target.value }))} data-testid={`${idPrefix}-clause`} /></label>
      <label className="field"><span>Verbatim text</span><textarea rows={3} value={value.text} onChange={(e) => onChange(patchCitation(value, { text: e.target.value }))} data-testid={`${idPrefix}-text`} /></label>
      <label className="field"><span>URL</span><input value={value.url ?? ''} onChange={(e) => onChange(patchCitation(value, { url: e.target.value }))} /></label>
    </div>
  );
}

function TryIt({ ruleset, rule }: { ruleset: Ruleset | null; rule: Rule }) {
  const [vals, setVals] = useState<Record<string, string | boolean>>({});
  const result = useMemo(() => {
    if (!ruleset) return { error: 'Fix the problems above first.' };
    try {
      const loaded = loadRuleset(ruleset);
      const ctx: Record<string, Value> = {};
      for (const i of rule.inputs ?? []) {
        const v = vals[i.name];
        ctx[i.name] = i.type === 'boolean' ? v === true : i.type === 'number' ? Number(v === undefined || v === '' ? 0 : v) : String(v ?? i.enum?.[0] ?? '');
      }
      return { req: resolve(loaded, rule.id, ctx) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [ruleset, rule, vals]);
  const r = 'req' in result ? result.req : undefined;
  return (
    <div className="tryit" data-testid="tryit">
      <h4>Try it</h4>
      <div className="grid2">
        {(rule.inputs ?? []).map((i) => (
          <label className="field" key={i.name}>
            <span>{i.name}</span>
            {i.type === 'boolean'
              ? <input type="checkbox" checked={vals[i.name] === true} onChange={(e) => setVals({ ...vals, [i.name]: e.target.checked })} />
              : i.enum && i.type === 'string'
                ? <select value={String(vals[i.name] ?? i.enum[0])} onChange={(e) => setVals({ ...vals, [i.name]: e.target.value })}>{i.enum.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}</select>
                : <input type={i.type === 'number' ? 'number' : 'text'} step="any" value={String(vals[i.name] ?? '')} onChange={(e) => setVals({ ...vals, [i.name]: e.target.value })} data-testid={`try-${i.name}`} />}
          </label>
        ))}
      </div>
      {r && (
        <div data-testid="try-result">
          <p><strong>{r.title}: {r.comparator === 'min' ? 'at least' : 'at most'} <span data-testid="try-value">{r.value}</span> {r.unit}</strong>{r.caseIndex !== undefined ? ` (case ${r.caseIndex + 1})` : ''}</p>
          <p className="small">{r.citation.document}, {r.citation.clause}</p>
          <p className="muted small">{r.citation.text}</p>
          {r.status !== 'verified' && <p className="muted small">Status: {r.status}</p>}
        </div>
      )}
      {'error' in result && <p className="note error" data-testid="try-error">{result.error}</p>}
    </div>
  );
}

function RuleForm({ rule, onChange, doc }: { rule: Rule; onChange: (fn: (r: Rule) => Rule) => void; doc: Ruleset }) {
  const mode = modeOf(rule);
  return (
    <div className="rule-form">
      <div className="grid2">
        <label className="field"><span>Rule id</span><input value={rule.id} onChange={(e) => onChange((r) => ({ ...r, id: e.target.value }))} data-testid="rule-id" /></label>
        <label className="field"><span>Title</span><input value={rule.title} onChange={(e) => onChange((r) => ({ ...r, title: e.target.value }))} data-testid="rule-title" /></label>
        <label className="field"><span>Unit</span>
          <select value={rule.unit} onChange={(e) => onChange((r) => ({ ...r, unit: e.target.value as Rule['unit'] }))}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
        <label className="field"><span>Comparator</span>
          <select value={rule.comparator} onChange={(e) => onChange((r) => ({ ...r, comparator: e.target.value as Rule['comparator'] }))}><option value="min">min (at least)</option><option value="max">max (at most)</option></select></label>
        <label className="field"><span>Status</span>
          <select value={rule.status} onChange={(e) => onChange((r) => ({ ...r, status: e.target.value as Rule['status'] }))} data-testid="rule-status">{STATUSES.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
      </div>
      <label className="field"><span>Description</span><input value={rule.description ?? ''} onChange={(e) => onChange((r) => { const n: Rule = { ...r, description: e.target.value }; if (!e.target.value) delete n.description; return n; })} /></label>

      <h4>Inputs</h4>
      {(rule.inputs ?? []).map((d, i) => (
        <div className="input-row" key={i}>
          <input aria-label="Input name" value={d.name} onChange={(e) => onChange((r) => patchInput(r, i, { name: e.target.value }))} data-testid={`input-name-${i}`} />
          <select aria-label="Input type" value={d.type} onChange={(e) => onChange((r) => patchInput(r, i, { type: e.target.value as typeof d.type }))}><option>number</option><option>string</option><option>boolean</option></select>
          <select aria-label="Input unit" value={d.unit ?? ''} onChange={(e) => onChange((r) => patchInput(r, i, { unit: (e.target.value || undefined) as typeof d.unit }))}><option value="">no unit</option>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select>
          <input aria-label="Allowed values" placeholder="allowed values, e.g. RD, RS" value={enumText(d)} onChange={(e) => onChange((r) => patchInput(r, i, { enum: parseEnum(e.target.value, d.type) }))} />
          <button onClick={() => onChange((r) => removeInput(r, i))} aria-label="Remove input">Remove</button>
        </div>
      ))}
      <div className="row"><button onClick={() => onChange(addInput)} data-testid="add-input">Add input</button></div>

      <h4>Value</h4>
      <div className="row" role="radiogroup" aria-label="How the value is given">
        {(['value', 'expr', 'cases'] as const).map((m) => (
          <label className="check" key={m}><input type="radio" name="mode" checked={mode === m} onChange={() => onChange((r) => setMode(r, m))} data-testid={`mode-${m}`} /> {m === 'value' ? 'Plain value' : m === 'expr' ? 'Expression' : 'Cases'}</label>
        ))}
      </div>
      {mode === 'value' && <label className="field"><span>Value ({rule.unit})</span><input type="number" step="any" value={rule.value ?? 0} onChange={(e) => onChange((r) => ({ ...r, value: Number(e.target.value) }))} data-testid="rule-value" /></label>}
      {mode === 'expr' && <label className="field"><span>Expression</span><input value={rule.expr ?? ''} onChange={(e) => onChange((r) => ({ ...r, expr: e.target.value }))} data-testid="rule-expr" /></label>}
      {mode === 'cases' && (
        <div data-testid="cases">
          <p className="muted small">The first case whose condition holds is used, so order matters.</p>
          {(rule.cases ?? []).map((c, i) => (
            <fieldset key={i} data-testid="case">
              <legend>Case {i + 1}</legend>
              <label className="field"><span>When</span><input value={c.when} onChange={(e) => onChange((r) => patchCase(r, i, { when: e.target.value }))} data-testid={`case-when-${i}`} /></label>
              <div className="row">
                <select aria-label="Case value kind" value={c.expr !== undefined ? 'expr' : 'value'} onChange={(e) => onChange((r) => patchCase(r, i, { kind: e.target.value as 'value' | 'expr' }))}><option value="value">Value</option><option value="expr">Expression</option></select>
                {c.expr !== undefined
                  ? <input aria-label="Case expression" value={c.expr} onChange={(e) => onChange((r) => patchCase(r, i, { expr: e.target.value }))} data-testid={`case-expr-${i}`} />
                  : <input aria-label="Case value" type="number" step="any" value={c.value ?? 0} onChange={(e) => onChange((r) => patchCase(r, i, { value: Number(e.target.value) }))} data-testid={`case-value-${i}`} />}
              </div>
              <label className="check"><input type="checkbox" checked={!!c.citation} onChange={(e) => onChange((r) => patchCase(r, i, { ownCitation: e.target.checked }))} /> This case has its own citation</label>
              {c.citation && <CitationFields value={c.citation} idPrefix={`case-cite-${i}`} onChange={(cit) => onChange((r) => patchCase(r, i, { citation: cit }))} />}
              <div className="row">
                <button onClick={() => onChange((r) => moveCase(r, i, -1))} disabled={i === 0} aria-label="Move case up">Up</button>
                <button onClick={() => onChange((r) => moveCase(r, i, 1))} disabled={i === (rule.cases?.length ?? 0) - 1} aria-label="Move case down">Down</button>
                <button onClick={() => onChange((r) => removeCase(r, i))} aria-label="Remove case">Remove</button>
              </div>
            </fieldset>
          ))}
          <div className="row"><button onClick={() => onChange(addCase)} data-testid="add-case">Add case</button></div>
        </div>
      )}

      <h4>Citation</h4>
      <CitationFields value={rule.citation} idPrefix="rule-cite" onChange={(cit) => onChange((r) => ({ ...r, citation: cit }))} />
      <label className="field"><span>Notes</span><textarea rows={2} value={rule.notes ?? ''} onChange={(e) => onChange((r) => { const n: Rule = { ...r, notes: e.target.value }; if (!e.target.value) delete n.notes; return n; })} /></label>
      <p className="muted small">Document defaults to {doc.document}.</p>
    </div>
  );
}

interface NewForm { source: string; kind: RulesetKind; id: string; name: string; jurisdiction: string; document: string; sourceVersion: string; sourceUrl: string; file: File | null }
const blankForm = (): NewForm => ({ source: 'blank', kind: 'zoning', id: 'custom/my-municipality', name: 'My municipality', jurisdiction: '', document: '', sourceVersion: '', sourceUrl: '', file: null });

export function RulesetEditor() {
  const open = useStore((s) => s.rulesetEditorOpen);
  const customs = useStore((s) => s.customs);
  const doc = useStore((s) => s.doc);
  const setCustoms = useStore((s) => s.setCustoms);
  const close = useStore((s) => s.setRulesetEditor);
  const [selected, setSelected] = useState<string | null>(null);
  const [ruleIdx, setRuleIdx] = useState(0);
  const [form, setForm] = useState<NewForm | null>(null);
  const [report, setReport] = useState<{ ok: boolean; title: string; lines: string[] } | null>(null);
  const [importKind, setImportKind] = useState<RulesetKind>('zoning');

  const entry = customs.find((c) => c.id === selected);
  const preset = !entry && selected ? findPreset(selected) : undefined;
  const shown: Ruleset | null = useMemo(() => {
    if (entry) return entry.draft ?? entry.ruleset;
    if (preset) { try { return presetRuleset(preset.id); } catch { return null; } }
    return null;
  }, [entry, preset]);
  const problems = entry?.draft ? problemsOf(entry.draft) : [];
  const idx = shown ? Math.min(ruleIdx, Math.max(0, shown.rules.length - 1)) : 0;
  const rule = shown?.rules[idx];
  const inUse = (id: string) => [doc.zoningId, doc.accessId, doc.engineeringId].includes(id);

  if (!open) return null;

  const apply = (fn: (r: Ruleset) => Ruleset) => { if (entry) setCustoms(editCustom(customs, entry.id, fn).list); };
  const startForm = (source = 'blank') => {
    const f = blankForm();
    f.source = source;
    if (source.startsWith('preset:')) {
      const p = findPreset(source.slice(7))!;
      f.kind = p.kind; f.name = `${p.label} (my copy)`; f.id = `custom/${slug(p.id)}`; f.document = '';
    }
    setForm(f);
    setReport(null);
  };
  const changeSource = (source: string) => {
    if (!form) return;
    const base = blankForm();
    if (source.startsWith('preset:')) {
      const p = findPreset(source.slice(7))!;
      setForm({ ...form, source, kind: p.kind, name: `${p.label} (my copy)`, id: `custom/${slug(p.id)}` });
    } else setForm({ ...form, source, name: form.name || base.name });
  };

  const create = async () => {
    if (!form) return;
    const meta = { id: form.id, name: form.name, jurisdiction: form.jurisdiction || form.name, document: form.document || form.name, sourceVersion: form.sourceVersion || undefined, sourceUrl: form.sourceUrl };
    let result: { list: CustomEntry[]; entry?: CustomEntry; problems: string[] };
    let warnings: string[] = [];
    if (form.source === 'csv') {
      if (!form.file) { setReport({ ok: false, title: 'Choose a CSV file first.', lines: [] }); return; }
      const t = rulesetFromTable(await form.file.text(), meta);
      warnings = t.problems;
      if (form.sourceUrl.trim()) t.ruleset.sourceUrl = form.sourceUrl.trim();
      result = addImported(customs, takenIds(), t.ruleset, form.kind);
      if (!result.entry) { setReport({ ok: false, title: 'Not imported: the table does not make a valid ruleset.', lines: [...warnings, ...result.problems] }); return; }
    } else {
      const from = form.source === 'blank' ? (template as unknown as Ruleset) : presetRuleset(form.source.slice(7));
      result = addCustom(customs, takenIds(), meta, form.kind, from);
      if (!result.entry) { setReport({ ok: false, title: 'Could not create the ruleset.', lines: result.problems }); return; }
    }
    setCustoms(result.list);
    setSelected(result.entry!.id);
    setRuleIdx(0);
    setForm(null);
    setReport({ ok: true, title: `Created '${result.entry!.id}' with ${result.entry!.ruleset.rules.length} rules.${warnings.length ? ` ${warnings.length} row problem(s):` : ''}`, lines: warnings });
  };

  const importJson = async (f: File) => {
    try {
      const rs = JSON.parse(await f.text()) as Ruleset;
      const r = addImported(customs, takenIds(), rs, importKind);
      if (!r.entry) { setReport({ ok: false, title: `Not imported: ${f.name} is not a valid ruleset.`, lines: r.problems }); return; }
      setCustoms(r.list);
      setSelected(r.entry.id);
      setReport({ ok: true, title: `Imported '${r.entry.id}' with ${r.entry.ruleset.rules.length} rules.`, lines: [] });
    } catch (e) {
      setReport({ ok: false, title: `Not imported: ${f.name} could not be read.`, lines: [e instanceof RulesetError ? e.message : e instanceof Error ? e.message : String(e)] });
    }
  };

  const exportAs = (ext: 'json' | 'csv') => {
    if (!selected) return;
    const rs = entry ? entry.ruleset : shown;
    if (!rs) return;
    downloadText(rulesetFileName(selected, ext), ext === 'json' ? JSON.stringify(rs, null, 2) + '\n' : rulesetToTable(rs), ext === 'json' ? 'application/json' : 'text/csv');
  };

  const remove = () => {
    if (!entry) return;
    if (inUse(entry.id)) { setReport({ ok: false, title: `'${entry.id}' is in use by this project. Choose another ruleset in the By-law panel first.`, lines: [] }); return; }
    setCustoms(removeCustom(customs, entry.id));
    setSelected(null);
  };

  const field = (label: string, key: keyof NewForm, testid: string, disabled = false) => (
    <label className="field"><span>{label}</span><input value={String(form![key] ?? '')} disabled={disabled} data-testid={testid} onChange={(e) => setForm({ ...form!, [key]: e.target.value })} /></label>
  );

  return (
    <div className="editor-overlay" role="dialog" aria-label="Ruleset editor" data-testid="ruleset-editor">
      <header className="editor-head">
        <h2>Rulesets</h2>
        <button onClick={() => close(false)} data-testid="ruleset-close">Close</button>
      </header>
      <div className="editor-body">
        <aside className="editor-col">
          <div className="row">
            <button onClick={() => startForm('blank')} data-testid="new-municipality">New municipality</button>
          </div>
          <div className="row">
            <label className="btn">Import JSON<input type="file" accept=".json" hidden data-testid="ruleset-import-json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importJson(f); e.target.value = ''; }} /></label>
            <select value={importKind} onChange={(e) => setImportKind(e.target.value as RulesetKind)} aria-label="Kind of imported ruleset">{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
            <button onClick={() => { startForm('csv'); }} data-testid="import-csv">Import CSV</button>
          </div>
          <h3>Custom</h3>
          {customs.length === 0 && <p className="muted small">None yet. Start one with New municipality.</p>}
          <ul className="list" data-testid="custom-list">
            {customs.map((c) => (
              <li key={c.id} className={selected === c.id ? 'sel' : ''}>
                <button className="link" onClick={() => { setSelected(c.id); setRuleIdx(0); setReport(null); }} data-testid="custom-item">{c.ruleset.name}</button>
                <span className="muted small">{c.kind}{c.draft ? ', draft' : ''}</span>
              </li>
            ))}
          </ul>
          <h3>Presets</h3>
          <ul className="list">
            {PRESETS.map((p) => (
              <li key={p.id} className={selected === p.id ? 'sel' : ''}>
                <button className="link" onClick={() => { setSelected(p.id); setRuleIdx(0); setReport(null); }} data-testid="preset-item">{p.label}</button>
                <span className="muted small">{p.kind}</span>
              </li>
            ))}
          </ul>
        </aside>

        <section className="editor-main">
          {report && (
            <div className={`note ${report.ok ? '' : 'error'}`} data-testid="import-result">
              <strong>{report.title}</strong>
              {report.lines.length > 0 && <ul className="list" data-testid="import-problems">{report.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            </div>
          )}
          {form && (
            <fieldset className="newform" data-testid="new-form">
              <legend>New municipality</legend>
              <label className="field"><span>Start from</span>
                <select value={form.source} onChange={(e) => changeSource(e.target.value)} data-testid="new-source">
                  <option value="blank">Blank template</option>
                  {PRESETS.map((p) => <option key={p.id} value={`preset:${p.id}`}>Copy of {p.label}</option>)}
                  <option value="csv">CSV table</option>
                </select></label>
              {form.source === 'csv' && <label className="field"><span>CSV file</span><input type="file" accept=".csv,text/csv" data-testid="new-csv-file" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] ?? null })} /></label>}
              <label className="field"><span>Kind</span>
                <select value={form.kind} disabled={form.source.startsWith('preset:')} onChange={(e) => setForm({ ...form, kind: e.target.value as RulesetKind })}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
              {field('Id (letters, digits, slashes)', 'id', 'new-id')}
              {field('Name', 'name', 'new-name')}
              {field('Jurisdiction', 'jurisdiction', 'new-jurisdiction')}
              {field('By-law or document title', 'document', 'new-document')}
              {field('Source version (date shown on the source)', 'sourceVersion', 'new-version')}
              {field('Source URL', 'sourceUrl', 'new-url')}
              <div className="row">
                <button onClick={() => void create()} data-testid="ruleset-create">Create</button>
                <button onClick={() => setForm(null)}>Cancel</button>
              </div>
            </fieldset>
          )}

          {!selected && !form && <p className="muted">Choose a ruleset to see its rules. Presets are read only: copy one to change its values.</p>}

          {shown && selected && (
            <>
              <div className="row between">
                <h3 data-testid="ruleset-title">{shown.name}</h3>
                <div className="row">
                  {preset && <button onClick={() => startForm(`preset:${preset.id}`)} data-testid="copy-preset">Copy to custom ruleset</button>}
                  <button onClick={() => exportAs('json')} data-testid="export-json">Export JSON</button>
                  <button onClick={() => exportAs('csv')} data-testid="export-csv">Export CSV</button>
                  {entry && <button onClick={remove} data-testid="ruleset-delete">Delete</button>}
                </div>
              </div>

              {entry && (
                <div className={`note ${problems.length ? 'error' : ''}`} data-testid="validation">
                  {problems.length === 0
                    ? <span data-testid="valid-badge">Valid and in use.</span>
                    : (
                      <>
                        <strong>This draft has problems, so it is not active. The last valid version is still in use.</strong>
                        <ul className="list" data-testid="ruleset-problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
                        <button onClick={() => setCustoms(discardDraft(customs, entry.id))}>Discard draft</button>
                      </>
                    )}
                </div>
              )}

              <fieldset disabled={!entry} className="plain">
                <div className="grid2">
                  <label className="field"><span>Id</span><input value={shown.id} readOnly /></label>
                  <label className="field"><span>Name</span><input value={shown.name} onChange={(e) => apply((r) => ({ ...r, name: e.target.value }))} data-testid="meta-name" /></label>
                  <label className="field"><span>Jurisdiction</span><input value={shown.jurisdiction} onChange={(e) => apply((r) => ({ ...r, jurisdiction: e.target.value }))} /></label>
                  <label className="field"><span>Document</span><input value={shown.document} onChange={(e) => apply((r) => ({ ...r, document: e.target.value }))} /></label>
                  <label className="field"><span>Source version</span><input value={shown.sourceVersion} onChange={(e) => apply((r) => ({ ...r, sourceVersion: e.target.value }))} /></label>
                  <label className="field"><span>Source URL</span><input value={shown.sourceUrl ?? ''} onChange={(e) => apply((r) => { const n: Ruleset = { ...r, sourceUrl: e.target.value }; if (!e.target.value) delete n.sourceUrl; return n; })} /></label>
                </div>
              </fieldset>

              <div className="rules-split">
                <div className="rules-list">
                  <div className="row between"><h4>Rules ({shown.rules.length})</h4>{entry && <button onClick={() => { apply(addRule); setRuleIdx(shown.rules.length); }} data-testid="add-rule">Add rule</button>}</div>
                  <ul className="list" data-testid="rule-list">
                    {shown.rules.map((r, i) => (
                      <li key={i} className={i === idx ? 'sel' : ''}>
                        <button className="link" onClick={() => setRuleIdx(i)} data-testid="rule-item" data-rule={r.id}>{r.id}</button>
                        <span className={`badge ${r.status}`} data-testid="rule-badge">{r.status}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rule-detail">
                  {rule ? (
                    <>
                      <div className="row between"><h4>{rule.title}</h4>{entry && <button onClick={() => apply((r) => removeRuleAt(r, idx))}>Delete rule</button>}</div>
                      <fieldset disabled={!entry} className="plain">
                        <RuleForm rule={rule} doc={shown} onChange={(fn) => apply((r) => patchRule(r, idx, fn))} />
                      </fieldset>
                      <TryIt ruleset={entry?.draft ? null : (entry ? entry.ruleset : shown)} rule={rule} />
                    </>
                  ) : <p className="muted">No rules.</p>}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
