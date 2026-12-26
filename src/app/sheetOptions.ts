/** Inputs of the formal sheets that the Draft card offers. Plain data, so the store and the builders can share it. */
export interface SheetOptions {
  /** The whole sheet: frame, title block, tables and certificates. Off, a formal view is the drawing alone. */
  fullSheet: boolean;
  /** Registered plan: land registry division number, or '' to leave the plan number box blank. */
  lroDivision: string;
  /** Registered plan: print block purposes and areas, for a reviewer's copy. A registered plan itself has numbers only (see rulesets/OPEN_QUESTIONS.md). */
  purposeLabels: boolean;
  /** Draft plan: the lot and block table. */
  lotTable: boolean;
  /** Block plan: colour by land use where phases are drawn (without phases it always is). */
  colourByUse: boolean;
  /** Site plan of a subdivision: the block it shows (id), or '' for the first one laid out. */
  siteBlock: string;
  /** Site plan: statistics layout. */
  statsPreset: 'default' | 'ottawa' | 'hamilton' | 'brampton';
  /** Site plan: print the Hamilton note pack. Off unless the user picks it. */
  hamiltonNotes: boolean;
}

export const defaultSheetOptions = (): SheetOptions => ({
  fullSheet: false, lroDivision: '', colourByUse: false, siteBlock: '', purposeLabels: false, lotTable: false, statsPreset: 'default', hamiltonNotes: false,
});
