/**
 * Scrubbable numbers: drag a field's label to change its number, Shift for
 * fine steps, Ctrl to snap to round values, click to type. Works on any
 * `label.field` with a number input, so every card gets it without changes.
 */

export interface ScrubOptions {
  /** The input's own step, or null for "any". */
  step: number | null;
  min?: number;
  max?: number;
  fine?: boolean;
  snap?: boolean;
}

/** Size of one pixel of drag for a value: the input's step, else about one percent of the value (at least 0.1). */
export function pixelStep(value: number, step: number | null): number {
  if (step && step > 0) return step;
  return Math.max(0.1, Math.abs(value) * 0.01);
}

/** The value after dragging `dx` pixels. Snapping rounds to a tenth of a power of ten of the step size. */
export function scrubValue(start: number, dx: number, o: ScrubOptions): number {
  // Whole-number fields move a whole step at a time, so fine control does not apply to them.
  const unit = pixelStep(start, o.step) * (o.fine && !(o.step && Number.isInteger(o.step)) ? 0.1 : 1);
  let v = start + dx * unit;
  if (o.snap) {
    const q = 10 ** Math.floor(Math.log10(Math.max(unit * 10, 1e-9)));
    v = Math.round(v / q) * q;
  }
  if (o.min !== undefined && Number.isFinite(o.min)) v = Math.max(o.min, v);
  if (o.max !== undefined && Number.isFinite(o.max)) v = Math.min(o.max, v);
  // Clean binary noise, and keep whole numbers whole when the step is whole.
  const decimals = o.step && Number.isInteger(o.step) ? 0 : 4;
  return Number(v.toFixed(decimals));
}

/** Set an input's value so React's onChange sees it. */
function setNative(input: HTMLInputElement, value: number) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Listen on the document for drags that start on a numeric field's label. Returns a function that stops listening. */
export function installScrub(root: Document = document): () => void {
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const label = (e.target as HTMLElement | null)?.closest?.('label.field > span') as HTMLElement | null;
    const input = label?.parentElement?.querySelector<HTMLInputElement>('input[type="number"]');
    if (!label || !input || input.disabled || input.readOnly) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = Number(input.value === '' ? input.placeholder || 0 : input.value) || 0;
    const step = input.step && input.step !== 'any' ? Number(input.step) : null;
    const min = input.min !== '' ? Number(input.min) : undefined, max = input.max !== '' ? Number(input.max) : undefined;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      document.body.style.cursor = 'ew-resize';
      setNative(input, scrubValue(start, dx, { step, min, max, fine: ev.shiftKey, snap: ev.ctrlKey || ev.metaKey }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      // A click, not a drag: go to the field with its number selected, ready to type.
      if (!moved) { input.focus(); input.select(); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  root.addEventListener('pointerdown', down);
  return () => root.removeEventListener('pointerdown', down);
}
