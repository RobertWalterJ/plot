/** Save text or bytes as a file download in the browser. */
export function downloadBytes(filename: string, data: string | Uint8Array, mime = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadText = (filename: string, text: string, mime = 'text/plain'): void => downloadBytes(filename, text, mime);

/** A file-name-safe form of a ruleset id, e.g. "custom/my-town" to "custom-my-town". */
export const slug = (id: string): string => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'ruleset';

export const rulesetFileName = (id: string, ext: 'json' | 'csv') => `plot-ruleset-${slug(id)}.${ext}`;
