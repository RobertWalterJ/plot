/**
 * Ruleset data model. A ruleset file is the compile target for any zoning
 * source: hand-written JSON today, a zoning-as-code compiler later. Keep it
 * declarative: generators read rules, they never embed standards.
 */

export type Unit = 'm' | 'm2' | 'count' | 'ratio' | 'ha' | 'm3/ha' | 'percent' | 'degrees' | 'none';

/** How a provided value is tested against the required value. */
export type Comparator = 'min' | 'max';

/**
 * transcribed: copied from the source text, not yet checked by a reviewer.
 * verified: checked against the source by a reviewer.
 * under-appeal: the governing provision is under appeal; see the rule's notes.
 * open-question: the reading is uncertain; see OPEN_QUESTIONS.md.
 */
export type RuleStatus = 'transcribed' | 'verified' | 'under-appeal' | 'open-question';

export interface Citation {
  /** e.g. "City of Toronto Zoning By-law 569-2013" */
  document: string;
  /** e.g. "200.5.1(3)(B)" */
  clause: string;
  /** Verbatim text of the provision, so outputs can show "why this dimension". */
  text: string;
  /** Amending by-laws noted against the clause in the consolidation. */
  amendedBy?: string[];
  url?: string;
}

export interface InputDecl {
  name: string;
  type: 'number' | 'string' | 'boolean';
  unit?: Unit;
  enum?: (string | number)[];
  description?: string;
}

export interface RuleCase {
  /** Boolean expression over the rule's inputs. */
  when: string;
  value?: number;
  /** Numeric expression over the rule's inputs. Use instead of value. */
  expr?: string;
  /** Citation for this case, if narrower than the rule's own. */
  citation?: Citation;
  note?: string;
  /** Status of this case, where it differs from the rule's own. */
  status?: RuleStatus;
}

export interface Rounding {
  mode: 'up' | 'down' | 'nearest';
  /** Floor applied after rounding (e.g. "not less than one parking space"). */
  atLeast?: number;
}

export interface Rule {
  id: string;
  title: string;
  description?: string;
  unit: Unit;
  comparator: Comparator;
  inputs?: InputDecl[];
  citation: Citation;
  status: RuleStatus;
  /** Exactly one of value, expr or cases. */
  value?: number;
  expr?: string;
  cases?: RuleCase[];
  rounding?: Rounding;
  notes?: string;
}

/** A user-facing setting, e.g. which version of a contested clause applies. */
export interface RuleOption {
  id: string;
  title: string;
  description?: string;
  choices: { value: string; label: string; citation?: Citation }[];
  default: string;
}

export interface Ruleset {
  id: string;
  name: string;
  jurisdiction: string;
  document: string;
  /** Consolidation or version date of the source text, as shown by the source. */
  sourceVersion: string;
  sourceUrl?: string;
  /** Free text: who reviewed what, and when. */
  review?: string;
  /** True for a user-entered ruleset rather than a transcribed preset. */
  custom?: boolean;
  /** Settings the user can change; rules read them by id. */
  options?: RuleOption[];
  rules: Rule[];
}

/** A value a rule requires for a given context, with its provenance. */
export interface Requirement {
  ruleId: string;
  title: string;
  value: number;
  unit: Unit;
  comparator: Comparator;
  citation: Citation;
  status: RuleStatus;
  /** Index of the matched case, if the rule is conditional. */
  caseIndex?: number;
  /** Name of the override layer that supplied the value (e.g. "project", "zone:B3", "space:P-14"), if any. */
  overriddenBy?: string;
}

/**
 * Every violation carries the fields a relief schedule needs. geometryRef
 * points at the zone, lot or element that fails.
 */
export interface Violation {
  ruleId: string;
  title: string;
  citation: Citation;
  comparator: Comparator;
  unit: Unit;
  required: number;
  provided: number;
  /** provided minus required: negative for a shortfall under a min rule. */
  delta: number;
  geometryRef: string;
  /** The rule is not confirmed (`open-question`): shown with a warning, and never a reason to fail. */
  unconfirmed?: true;
}
