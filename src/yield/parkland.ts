/**
 * Parkland dedication and cash-in-lieu: Planning Act s.42 (site plan, rezoning,
 * building permit) or s.51.1 (plan of subdivision), optionally with a
 * municipal by-law on top (Toronto Chapter 415 is provided). The Act sets
 * ceilings; the municipal by-law sets the requirement; the lesser governs.
 *
 * Rates and ceilings are read from rulesets. This file holds only the
 * structure of the statute: net units, the affordable ratio A/B, the greater-of
 * rule, mixed-use allocation by floor space (as Toronto 415-22C does).
 * Pure function. Areas in m2; hectares only inside this file for unit rates.
 */
import { resolve, resolveIfApplicable, type LoadedRuleset, type Requirement, type Scope } from '../rules/index.ts';
import { SQM_PER_HA, sourceOfRequirement, toHa, type Metric, type Source } from './types.ts';

/** Which rule ids a policy uses. Absent entries mean the policy has no such rate. */
export interface ParklandPolicy {
  id: string;
  label: string;
  rules: LoadedRuleset;
  ids: {
    basePercent: string;
    /** Values of the rule's `use` input. */
    use: { residential: string; nonResidential: string };
    /** m2 of land per net unit is 10000 / netUnitsPerHectare. */
    altLandNetUnitsPerHectare?: string;
    /** Or a rate written as hectares per block of units. */
    altLandHectares?: string;
    altLandPerUnits?: string;
    altCashNetUnitsPerHectare?: string;
    altCapPercent?: string;
    cashCapPercent?: string;
    affordablePercent?: string;
    /** key -> rule id; each rule's value is the ceiling (0) for an exempt development. */
    exemptions?: Readonly<Record<string, string>>;
    netUnitsExistingDeducted?: string;
    netUnitsAffordableExcluded?: string;
  };
  /** Toronto measures the cap and the base against the site net of road conveyances. */
  netOfRoadConveyance: boolean;
}

export type ParklandPath = 'site-plan' | 'subdivision';
export type ParklandBasis = 'greater-of' | 'base-only' | 'alternative-only';

export interface ParklandInput {
  path: ParklandPath;
  /** Land proposed for development, or included in the plan, m2. */
  siteAreaM2: number;
  /** Public road conveyances inside the site, m2 (deducted where the policy says so). */
  roadConveyanceM2?: number;
  residentialUnits: number;
  existingUnits?: number;
  /** Affordable, attainable and s.4.3(2) DCA units, in the proposed count. */
  affordableUnits?: number;
  residentialGfaM2?: number;
  nonResidentialGfaM2?: number;
  /** Exemption keys, e.g. "nonProfitHousing". Looked up in the municipal policy, then the Act. */
  exemptions?: readonly string[];
  /** The by-law and official plan provide for the alternative rate here (Toronto: a parkland acquisition priority area). */
  alternativeRateApplies?: boolean;
  /** Transit-oriented community land (Toronto 415-23D, E). */
  tocLand?: boolean;
  basis?: ParklandBasis;
  /** Land value per hectare, for a cash-in-lieu estimate. User input. */
  landValuePerHa?: number;
  /** Statutory policy for the path; defaults to the provided Planning Act rulesets. */
  statute: ParklandPolicy;
  municipal?: ParklandPolicy;
}

export type ParklandGoverning = 'exempt' | 'base' | 'alternative' | 'alternative-capped';

export interface ParklandResult {
  path: ParklandPath;
  exempt: boolean;
  governing: ParklandGoverning;
  netUnits: number;
  /** Land to convey, m2. */
  landM2: number;
  /** Land whose value is payable in lieu, m2 (the cash path). */
  cashEquivalentM2: number;
  cashValue: number | null;
  baseLandM2: number;
  altLandM2: number | null;
  altCashEquivalentM2: number | null;
  capM2: number | null;
  /** The requirement that sets the governing amount, for violations and citations. */
  governingRequirement: Requirement | null;
  requirements: Requirement[];
  metrics: Metric[];
  notes: string[];
}

export function parklandPoliciesFor(path: ParklandPath, statute: { s42: ParklandPolicy; subdivision: ParklandPolicy }): ParklandPolicy {
  return path === 'subdivision' ? statute.subdivision : statute.s42;
}

export function computeParkland(input: ParklandInput): ParklandResult {
  const { statute, municipal } = input;
  const pol = municipal ?? statute;
  const notes: string[] = [];
  const reqs: Requirement[] = [];
  let baseReq: Requirement | null = null;
  let capReq: Requirement | null = null, altReq: Requirement | null = null;
  const track = (r: Requirement) => { reqs.push(r); return r; };
  const rs = (p: ParklandPolicy, id: string | undefined, ctx: Scope = {}) => (id ? resolveIfApplicable(p.rules, id, ctx) : null);

  const road = pol.netOfRoadConveyance ? input.roadConveyanceM2 ?? 0 : 0;
  const siteBasisM2 = Math.max(0, input.siteAreaM2 - road);
  const statHa = toHa(input.siteAreaM2);
  const polHa = toHa(siteBasisM2);

  // Exemptions end the calculation.
  for (const key of input.exemptions ?? []) {
    const id = pol.ids.exemptions?.[key] ?? statute.ids.exemptions?.[key];
    const owner = pol.ids.exemptions?.[key] ? pol : statute;
    if (!id) { notes.push(`Unknown exemption '${key}' was ignored.`); continue; }
    const r = track(resolve(owner.rules, id, {}));
    notes.push(`Exempt: ${r.title}. The applicant has to show entitlement.`);
    return finish({ exempt: true, governing: 'exempt', netUnits: 0, land: 0, cash: 0, base: 0, alt: null, altCash: null, cap: null, gov: r });
  }

  // Net residential units: proposed less existing, less affordable and attainable.
  const netUnits = Math.max(0, input.residentialUnits - (input.existingUnits ?? 0) - (input.affordableUnits ?? 0));
  for (const id of [statute.ids.netUnitsExistingDeducted, statute.ids.netUnitsAffordableExcluded]) { const r = rs(statute, id); if (r) track(r); }

  // Mixed use is allocated by floor space (Toronto 415-22C); an assumption where the by-law is silent.
  const resG = input.residentialGfaM2 ?? 0, nonG = input.nonResidentialGfaM2 ?? 0;
  const resShare = resG + nonG > 0 ? resG / (resG + nonG) : input.residentialUnits > 0 ? 1 : 0;
  if (resG > 0 && nonG > 0) notes.push('Mixed use: base rates are allocated by floor space (Toronto 415-22C). Other municipalities may differ.');
  if (nonG > 0) notes.push('Non-residential floor space is treated as commercial or industrial (the lower base rate). Institutional and other uses can take the higher rate under the Act.');

  const basePct = (p: ParklandPolicy, residential: boolean) => {
    const r = resolve(p.rules, p.ids.basePercent, { use: residential ? p.ids.use.residential : p.ids.use.nonResidential });
    return r;
  };
  const resBaseM = track(basePct(pol, true)), nonBaseM = track(basePct(pol, false));
  const resBaseS = municipal ? track(basePct(statute, true)) : resBaseM;
  const nonBaseS = municipal ? track(basePct(statute, false)) : nonBaseM;
  let resPct = Math.min(resBaseM.value, resBaseS.value);
  const nonPct = Math.min(nonBaseM.value, nonBaseS.value);
  if (municipal && (resBaseM.value > resBaseS.value || nonBaseM.value > nonBaseS.value)) notes.push('The municipal base rate is above the Act, so the Act ceiling is used.');

  // Affordable units lower the base ceiling by A/B.
  const aff = rs(statute, statute.ids.affordablePercent);
  if (aff && (input.affordableUnits ?? 0) > 0 && input.residentialUnits > 0) {
    track(aff);
    const ratio = Math.max(0, (input.residentialUnits - (input.affordableUnits ?? 0)) / input.residentialUnits);
    resPct = Math.min(resPct, aff.value * ratio);
    notes.push(`Affordable and attainable units cut the base ceiling to ${(ratio * 100).toFixed(1)}% of the residential rate (A/B).`);
  }
  const baseLand = siteBasisM2 * (resShare * resPct + (1 - resShare) * nonPct) / 100;
  baseReq = resShare >= 0.5 ? resBaseM : nonBaseM;

  // Alternative rate (residential only).
  let altLand: number | null = null, altCash: number | null = null, capM2: number | null = null;
  if (input.alternativeRateApplies && resShare > 0 && netUnits > 0) {
    const sLand = rs(statute, statute.ids.altLandNetUnitsPerHectare);
    const sCash = rs(statute, statute.ids.altCashNetUnitsPerHectare);
    if (sLand) track(sLand);
    if (sCash) track(sCash);
    const statLandM2 = sLand ? (netUnits / sLand.value) * SQM_PER_HA : Infinity;
    const statCashM2 = sCash ? (netUnits / sCash.value) * SQM_PER_HA : Infinity;
    let munLandM2 = Infinity;
    if (municipal) {
      const perHa = rs(municipal, municipal.ids.altLandNetUnitsPerHectare);
      const ha = rs(municipal, municipal.ids.altLandHectares), per = rs(municipal, municipal.ids.altLandPerUnits);
      if (perHa) { munLandM2 = (netUnits / perHa.value) * SQM_PER_HA; altReq = track(perHa); }
      else if (ha && per) { munLandM2 = (netUnits / per.value) * ha.value * SQM_PER_HA; track(ha); altReq = track(per); }
    } else altReq = sLand;
    const resAltLand = Math.min(statLandM2, municipal ? munLandM2 : statLandM2);
    const resAltCash = Math.min(resAltLand, statCashM2);
    if (municipal && munLandM2 > statLandM2) notes.push('The municipal alternative rate is richer than the Act allows, so the Act rate is used (s.42(3)).');
    // Ceilings: the Act's by site area, the municipal one by net-of-road site area.
    const sCap = rs(statute, statute.ids.altCapPercent, { siteAreaHa: statHa });
    const mCap = municipal ? rs(municipal, municipal.ids.altCapPercent, { siteAreaHa: polHa, toc: !!input.tocLand }) : null;
    const mCashCap = municipal ? rs(municipal, municipal.ids.cashCapPercent, { siteAreaHa: polHa, toc: !!input.tocLand }) : null;
    if (sCap) track(sCap);
    if (mCap) track(mCap);
    if (mCashCap) track(mCashCap);
    const capLand = Math.min(sCap ? (sCap.value / 100) * input.siteAreaM2 : Infinity, mCap ? (mCap.value / 100) * siteBasisM2 : Infinity);
    const capCash = Math.min(sCap ? (sCap.value / 100) * input.siteAreaM2 : Infinity, mCashCap ? (mCashCap.value / 100) * siteBasisM2 : mCap ? (mCap.value / 100) * siteBasisM2 : Infinity);
    if (mCap && sCap && mCap.value > sCap.value) notes.push(`The municipal ceiling (${mCap.value}%) is above the Act ceiling (${sCap.value}%), so the Act ceiling governs (s.42(3.4)). Check with the municipality.`);
    capM2 = Number.isFinite(capLand) ? capLand : null;
    capReq = (sCap && mCap ? (sCap.value <= mCap.value ? sCap : mCap) : sCap ?? mCap) ?? null;
    const nonResBase = siteBasisM2 * (1 - resShare) * nonPct / 100;
    const rawLand = resAltLand + nonResBase;
    altLand = Math.min(rawLand, capLand);
    altCash = Math.min(resAltCash + nonResBase, capCash);
    if (resShare < 1) notes.push('Mixed use: the alternative rate covers the residential units and the non-residential share keeps its base rate. This is an assumption.');
  } else if (input.alternativeRateApplies) {
    notes.push(netUnits === 0 ? 'No net residential units, so the alternative rate gives nothing.' : 'No residential use, so the alternative rate does not apply.');
  }

  const basis: ParklandBasis = input.basis ?? 'greater-of';
  let land = baseLand, cash = baseLand;
  let governing: ParklandGoverning = 'base';
  let gov: Requirement | null = baseReq;
  if (altLand !== null && altCash !== null && basis !== 'base-only') {
    const takeAlt = basis === 'alternative-only' || altLand > baseLand || altCash > baseLand;
    if (takeAlt) {
      land = basis === 'alternative-only' ? altLand : Math.max(baseLand, altLand);
      cash = basis === 'alternative-only' ? altCash : Math.max(baseLand, altCash);
      const capped = capM2 !== null && land >= capM2 - 1e-6;
      governing = capped ? 'alternative-capped' : 'alternative';
      gov = capped ? capReq : altReq;
    }
  } else if (basis === 'alternative-only') notes.push('The alternative rate is not available here, so the base rate is used.');

  const value = input.landValuePerHa !== undefined ? toHa(cash) * input.landValuePerHa : null;
  notes.push(input.path === 'subdivision'
    ? 'Value of land for a payment in lieu is set as of the day before draft plan approval (s.51.1(4)).'
    : 'Value of land for a payment in lieu is set as of the day before the first building permit (s.42(6.4)).');
  return finish({ exempt: false, governing, netUnits, land, cash, base: baseLand, alt: altLand, altCash, cap: capM2, gov, value });

  function finish(o: { exempt: boolean; governing: ParklandGoverning; netUnits: number; land: number; cash: number; base: number; alt: number | null; altCash: number | null; cap: number | null; gov: Requirement | null; value?: number | null }): ParklandResult {
    const src: Source = o.gov ? sourceOfRequirement(o.gov) : { kind: 'derived', from: ['parkland.baseLandM2'] };
    const m = (key: string, label: string, v: number | null, unit: Metric['unit'], source: Source = src, note?: string): Metric => ({ key, label, value: v, unit, source, note });
    const metrics: Metric[] = [
      m('parkland.netUnits', 'Net residential units for parkland', o.netUnits, 'count', { kind: 'derived', from: ['units.total'], note: 'Proposed less existing less affordable and attainable units.' }),
      m('parkland.baseLandM2', 'Parkland at the base rate', o.base, 'm2', baseReq ? sourceOfRequirement(baseReq) : src),
      m('parkland.altLandM2', 'Parkland at the alternative rate, after ceilings', o.alt, 'm2', altReq ? sourceOfRequirement(altReq) : src),
      m('parkland.altCashEquivalentM2', 'Land equivalent of cash-in-lieu at the alternative rate, after ceilings', o.altCash, 'm2', altReq ? sourceOfRequirement(altReq) : src),
      m('parkland.capM2', 'Ceiling on alternative-rate dedication', o.cap, 'm2', capReq ? sourceOfRequirement(capReq) : src),
      m('parkland.requiredLandM2', 'Parkland to convey', o.land, 'm2'),
      m('parkland.requiredPercentOfSite', 'Parkland to convey, share of the site', input.siteAreaM2 > 0 ? (o.land / input.siteAreaM2) * 100 : null, 'percent'),
      m('parkland.cashEquivalentM2', 'Land equivalent if paid as cash-in-lieu', o.cash, 'm2'),
      m('parkland.cashValue', 'Cash-in-lieu estimate', o.value ?? null, 'currency', o.value == null ? { kind: 'derived', from: ['parkland.cashEquivalentM2'], note: 'Needs a land value per hectare from the user.' } : { kind: 'derived', from: ['parkland.cashEquivalentM2', 'user land value'] }),
    ];
    return {
      path: input.path, exempt: o.exempt, governing: o.governing, netUnits: o.netUnits, landM2: o.land, cashEquivalentM2: o.cash, cashValue: o.value ?? null,
      baseLandM2: o.base, altLandM2: o.alt, altCashEquivalentM2: o.altCash, capM2: o.cap, governingRequirement: o.gov, requirements: reqs, metrics, notes,
    };
  }
}
