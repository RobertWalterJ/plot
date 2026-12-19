/**
 * The yield module's own rulesets, loaded once. They are plain data under
 * rulesets/; nothing here is a planning standard.
 */
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import planningActParkland from '../../rulesets/ontario-planning-act/parkland.json' with { type: 'json' };
import torontoParklandData from '../../rulesets/toronto-parkland/chapter-415-article-iii.json' with { type: 'json' };
import torontoPpu from '../../rulesets/ppu/toronto-dc-background-study.json' with { type: 'json' };
import densityTargets from '../../rulesets/ontario-growth-planning/density-targets.json' with { type: 'json' };

const cache = new Map<string, LoadedRuleset>();
const once = (id: string, data: unknown) => {
  let r = cache.get(id);
  if (!r) { r = loadRuleset(data); cache.set(id, r); }
  return r;
};

export const planningActParklandRules = () => once('pa', planningActParkland);
export const torontoParklandRules = () => once('tp', torontoParklandData);
export const torontoPpuRules = () => once('ppu', torontoPpu);
export const densityTargetRules = () => once('dt', densityTargets);

import type { ParklandPolicy } from './parkland.ts';

/** Planning Act s.42 (site plan, rezoning, building permit). */
export const planningActS42 = (): ParklandPolicy => ({
  id: 'planning-act-s42', label: 'Planning Act s.42', rules: planningActParklandRules(), netOfRoadConveyance: false,
  ids: {
    basePercent: 'parkland.s42.base.percent', use: { residential: 'residential', nonResidential: 'commercial-industrial' },
    altLandNetUnitsPerHectare: 'parkland.s42.alt.land.netUnitsPerHectare', altCashNetUnitsPerHectare: 'parkland.s42.alt.cash.netUnitsPerHectare',
    altCapPercent: 'parkland.s42.alt.cap.percent', affordablePercent: 'parkland.s42.affordable.percent',
    exemptions: { nonProfitHousing: 'parkland.s42.exemption.nonProfitHousing', additionalResidentialUnits: 'parkland.s42.exemption.additionalResidentialUnits' },
    netUnitsExistingDeducted: 'parkland.s42.netUnits.existingDeducted', netUnitsAffordableExcluded: 'parkland.s42.netUnits.affordableExcluded',
  },
});

/** Planning Act s.51.1 (plan of subdivision). */
export const planningActSubdivision = (): ParklandPolicy => ({
  id: 'planning-act-s51-1', label: 'Planning Act s.51.1', rules: planningActParklandRules(), netOfRoadConveyance: false,
  ids: {
    basePercent: 'parkland.subdivision.base.percent', use: { residential: 'residential', nonResidential: 'commercial-industrial' },
    altLandNetUnitsPerHectare: 'parkland.subdivision.alt.land.netUnitsPerHectare', altCashNetUnitsPerHectare: 'parkland.subdivision.alt.cash.netUnitsPerHectare',
    altCapPercent: 'parkland.subdivision.alt.cap.percent', affordablePercent: 'parkland.subdivision.affordable.percent',
    exemptions: { nonProfitHousing: 'parkland.subdivision.exemption.nonProfitHousing' },
    netUnitsExistingDeducted: 'parkland.subdivision.netUnits.existingDeducted', netUnitsAffordableExcluded: 'parkland.subdivision.netUnits.affordableExcluded',
  },
});

/** Toronto Municipal Code Chapter 415, Article III. */
export const torontoParkland = (): ParklandPolicy => ({
  id: 'toronto-415-iii', label: 'Toronto Municipal Code 415, Article III', rules: torontoParklandRules(), netOfRoadConveyance: true,
  ids: {
    basePercent: 'parkland.toronto.base.percent', use: { residential: 'residential', nonResidential: 'non-residential' },
    altLandHectares: 'parkland.toronto.alt.hectares', altLandPerUnits: 'parkland.toronto.alt.perUnits',
    altCapPercent: 'parkland.toronto.alt.cap.percent', cashCapPercent: 'parkland.toronto.cash.cap.percent',
    exemptions: {
      nonProfitHousing: 'parkland.toronto.exemption.nonProfitHousing', industrialUses: 'parkland.toronto.exemption.industrialUses',
      longTermCare: 'parkland.toronto.exemption.longTermCare', additionalResidentialUnits: 'parkland.toronto.exemption.additionalResidentialUnits',
    },
  },
});
