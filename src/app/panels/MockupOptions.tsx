import { useUi } from '../uiStore.ts';

/** Options of the mock-up view. */
export function MockupOptions() {
  const showNumbers = useUi((s) => s.showNumbers);
  const showEnvelopes = useUi((s) => s.showEnvelopes);
  const setShow = useUi((s) => s.setShow);
  return (
    <div>
      <label className="check"><input type="checkbox" checked={showNumbers} onChange={(e) => setShow({ showNumbers: e.target.checked })} data-testid="opt-numbers" /> Lot numbers</label>
      <label className="check"><input type="checkbox" checked={showEnvelopes} onChange={(e) => setShow({ showEnvelopes: e.target.checked })} data-testid="opt-envelopes" /> Building envelopes</label>
    </div>
  );
}
