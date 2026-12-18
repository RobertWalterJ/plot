/** Save text as a file download in the browser. */
export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file-name-safe form of a ruleset id, e.g. "custom/my-town" to "custom-my-town". */
export const slug = (id: string): string => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'ruleset';

export const rulesetFileName = (id: string, ext: 'json' | 'csv') => `plot-ruleset-${slug(id)}.${ext}`;
