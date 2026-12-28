import { targetFor, type Target } from './ledger.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';

/** Frame and mark the geometry behind some references (lots, apartment blocks, stalls, blocks), and select the first. */
export function jumpTo(refs: readonly string[]): number {
  const s = useStore.getState();
  const layout = s.gen.result?.options[s.optionIndex];
  const blocks = s.doc.zones.children.map((c) => ({ id: c.id, geometry: c.geometry }));
  const targets: Target[] = refs.map((r) => targetFor(r, s.sub.fabric, layout, blocks, s.doc.streets)).filter((t): t is Target => !!t);
  if (!targets.length) return 0;
  const first = targets[0]!;
  s.frameTo(targets.flatMap((t) => t.points));
  useUi.getState().setHighlight(targets.filter((t) => t.kind === 'lot').map((t) => (t as { id: string }).id));
  useUi.getState().setCardOpen(false);
  if (first.kind === 'lot') s.select({ lot: first.id, zone: s.sub.fabric?.lots.find((l) => l.id === first.id)?.blockId });
  else if (first.kind === 'massing') s.select({ massing: first.index, zone: first.blockId });
  else if (first.kind === 'stall') s.select({ stall: first.id });
  else if (first.kind === 'street') s.select({ street: first.id });
  else s.select({ zone: first.id });
  return targets.length;
}
