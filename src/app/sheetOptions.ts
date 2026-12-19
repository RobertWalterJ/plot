/** Inputs of the formal sheets that the Draft card offers. Plain data, so the store and the builders can share it. */
export interface SheetOptions {
  /** Registered plan: land registry division number, or '' to leave the plan number box blank. */
  lroDivision: string;
  /** Registered plan: print block purposes and areas (see rulesets/OPEN_QUESTIONS.md). */
  purposeLabels: boolean;
  /** Draft plan: the lot and block table. */
  lotTable: boolean;
  /** Site plan: statistics layout. */
  statsPreset: 'default' | 'ottawa' | 'hamilton' | 'brampton';
  /** Site plan: print the Hamilton note pack. Off unless the user picks it. */
  hamiltonNotes: boolean;
}

export const defaultSheetOptions = (): SheetOptions => ({
  lroDivision: '', purposeLabels: true, lotTable: false, statsPreset: 'default', hamiltonNotes: false,
});
