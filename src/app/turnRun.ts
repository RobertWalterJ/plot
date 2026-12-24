import { useMemo } from 'react';
import type { BlockTurning, BlockTurningQuery } from '../principles/blockTurning.ts';
import { createRunner } from './runner.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';

export interface TurnState {
  block: string;
  /** What was asked: a result for anything else is out of date. */
  key: string;
  status: 'running' | 'done' | 'error';
  result?: BlockTurning; error?: string;
  /** The drive drawn, and whether it is the one between piles of snow. */
  shown: string | null; winter?: boolean;
  /** The project as it was when the check was asked for. */
  doc: unknown;
}

const runner = createRunner();
const RANK = { stop: 0, warn: 1, ask: 2, fine: 3 };

/** Run the check in its own worker, so the plan stays free to use. The result most in need of a look is drawn first. */
export function runTurning(block: string, key: string, query: BlockTurningQuery, townId: string | null) {
  const set = useUi.getState().setTurn, doc = useStore.getState().doc, mine = () => useUi.getState().turn?.key === key;
  set({ block, key, doc, status: 'running', shown: null });
  runner.run('turning', { query, townId }, (r) => {
    if (!mine()) return;
    const first = [...r.result.report.results].filter((x) => x.path.length || x.spot).sort((a, b) => RANK[a.level] - RANK[b.level])[0];
    set({ block, key, doc, status: 'done', result: r.result, shown: first?.id ?? null });
  }, (error) => { if (mine()) set({ block, key, doc, status: 'error', error, shown: null }); });
}

/** What the plan draws of the check: only for the block that is selected. */
export function useTurnShown() {
  const turn = useUi((s) => s.turn), selected = useStore((s) => s.selection.remnant);
  return useMemo(() => {
    const r = selected !== undefined && turn?.status === 'done' ? turn.result : null;
    if (!r) return null;
    const list = (turn!.winter && r.inWinter ? r.inWinter : r.report).results, result = list.find((x) => x.id === turn!.shown) ?? null;
    return { result, snow: turn!.winter ? r.winter?.taken ?? [] : [] };
  }, [turn, selected]);
}
