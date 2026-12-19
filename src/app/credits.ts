/**
 * Credits for the About panel, read from NOTICE (SPEC 17, "Credit and attribution").
 * NOTICE is inlined at build time, so the About panel always matches it. Pure: the parser takes text.
 */

export interface CreditItem { name: string; licence: string; holder: string; use: string }
export interface Credits {
  creator: string;
  copyright: string;
  licence: string;
  /** "A planning aid" text from NOTICE: outputs are drafts, not legal surveys. */
  disclaimer: string;
  groups: { title: string; items: CreditItem[] }[];
  fonts: string[];
  data: string[];
}

/** Split one "- name, licence, holder: use" line. Fields the line does not have stay empty. */
export function parseCreditLine(line: string): CreditItem {
  const body = line.replace(/^-\s*/, '').trim();
  const colon = body.indexOf(': ');
  const head = colon >= 0 ? body.slice(0, colon) : body;
  const use = colon >= 0 ? body.slice(colon + 2).trim() : '';
  const parts = head.split(/,\s*/);
  const name = parts[0] ?? '';
  const licence = parts[1] ?? '';
  const holder = parts.slice(2).join(', ');
  return { name, licence, holder, use: use.replace(/\.$/, '') };
}

/** Read NOTICE into the About panel's credits. */
export function parseNotice(text: string): Credits {
  const lines = text.split(/\r?\n/);
  const find = (re: RegExp) => lines.find((l) => re.test(l))?.trim() ?? '';
  const creatorLine = find(/^Created and designed by/);
  const out: Credits = {
    creator: creatorLine.replace(/\s*\(https?:[^)]*\)\.?$/, '').replace(/\.$/, ''),
    copyright: find(/^Copyright/),
    licence: find(/^This product is licensed/).replace(/\s*\(see LICENSE\)\.?$/, '.'),
    disclaimer: find(/^Outputs of this software/),
    groups: [],
    fonts: [],
    data: [],
  };
  let group: { title: string; items: CreditItem[] } | null = null;
  let section = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^=+$/.test(lines[i + 1] ?? '')) { section = l.trim(); group = null; continue; }
    if (/^=+$/.test(l)) continue;
    if (!l.startsWith('- ') && l.trim() && !l.startsWith(' ')) {
      const title = l.trim();
      if (section === 'Third-party software' && /^(Runtime dependencies|Bundled through \S+)$/.test(title)) { group = { title, items: [] }; out.groups.push(group); }
      else if (section === 'Third-party software' && title === 'Fonts') group = { title: 'Fonts', items: [] };
      else group = null;
      continue;
    }
    if (!l.startsWith('- ')) continue;
    if (section === 'Data and services') out.data.push(l.slice(2).trim());
    else if (group?.title === 'Fonts') out.fonts.push(l.slice(2).trim());
    else if (group) group.items.push(parseCreditLine(l));
  }
  return out;
}
