import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type GuideTab = 'accounts' | 'income' | 'transfers' | 'projection';
const seenKey = 'wealthflow.setup-guide.v1.seen';
const steps: { tab: GuideTab; title: string; text: string }[] = [
  { tab: 'accounts', title: 'Start with your accounts', text: 'Add the checking account that receives your pay, then a savings destination. Enter balances yourself; no bank connection is needed.' },
  { tab: 'income', title: 'Add your take-home pay', text: 'Once your checking account is saved, add your usual paycheck amount and paydays. You can adjust one forecast paycheck later; this does not add a ledger entry.' },
  { tab: 'transfers', title: 'Plan a savings transfer', text: 'With both accounts saved, choose how much to move from checking to savings and how often. Investment purchases are optional and can come later.' },
  { tab: 'projection', title: 'See where your plan leads', text: 'After setup, review destination balances and your contribution rate here. The default forecast uses contributions only, not assumed market growth.' },
];

export function SetupGuide({ firstRun, selectTab, active = true }: {
  firstRun: boolean; selectTab: (tab: GuideTab) => void; active?: boolean;
}) {
  const [initial] = useState(() => {
    if (!firstRun) return { open: false, error: '' };
    try { return { open: localStorage.getItem(seenKey) !== 'true', error: '' }; }
    catch { return { open: true, error: 'Cannot read the guide preference. The guide may appear again when you reopen the app.' }; }
  });
  const [open, setOpen] = useState(initial.open);
  const [step, setStep] = useState(0);
  const [error, setError] = useState(initial.error);
  const [position, setPosition] = useState({ top: 12, left: 12, arrow: 24, above: false });
  const dialog = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = steps[step];

  useEffect(() => {
    if (!open) return;
    try { localStorage.setItem(seenKey, 'true'); }
    catch { setError('Cannot save the guide preference. The guide may appear again when you reopen the app. Your plan is unchanged.'); }
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !active) return;
    const anchor = document.getElementById(`tab-${current.tab}`);
    if (!anchor || !dialog.current) return;
    anchor.setAttribute('data-guided', 'true');
    function positionDialog() {
      if (!anchor || !dialog.current) return;
      const target = anchor.getBoundingClientRect();
      const box = dialog.current.getBoundingClientRect();
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const offsetTop = viewport?.offsetTop ?? 0;
      const offsetLeft = viewport?.offsetLeft ?? 0;
      const left = Math.max(offsetLeft + 12, Math.min(target.left, offsetLeft + width - box.width - 12));
      const above = target.bottom + box.height + 24 > offsetTop + height;
      const top = Math.max(offsetTop + 12, Math.min(
        above ? target.top - box.height - 12 : target.bottom + 12,
        offsetTop + height - box.height - 12,
      ));
      setPosition({ top, left, above, arrow: Math.max(20, Math.min(target.left + target.width / 2 - left, box.width - 20)) });
    }
    positionDialog();
    heading.current?.focus({ preventScroll: true });
    window.addEventListener('resize', positionDialog);
    window.addEventListener('scroll', positionDialog, true);
    window.visualViewport?.addEventListener('resize', positionDialog);
    window.visualViewport?.addEventListener('scroll', positionDialog);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(positionDialog);
    observer?.observe(dialog.current);
    return () => {
      anchor.removeAttribute('data-guided');
      observer?.disconnect();
      window.removeEventListener('resize', positionDialog);
      window.removeEventListener('scroll', positionDialog, true);
      window.visualViewport?.removeEventListener('resize', positionDialog);
      window.visualViewport?.removeEventListener('scroll', positionDialog);
    };
  }, [open, current.tab, active]);

  useEffect(() => {
    if (!open || !active) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [open, active]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function goToStep(index: number) {
    setStep(index);
    selectTab(steps[index].tab);
  }

  return <>
    <button type="button" className="text-button" ref={trigger} aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open ? 'setup-guide' : undefined}
      onClick={() => { goToStep(0); setOpen(true); }}>Setup guide</button>
    {open && active && createPortal(<div id="setup-guide" ref={dialog} className={`setup-guide${position.above ? ' is-above' : ''}`}
      role="dialog" aria-modal="false" aria-labelledby="guide-title" aria-describedby="guide-description"
      style={{ top: position.top, left: position.left }}>
      <span className="guide-arrow" aria-hidden="true" style={{ left: position.arrow }} />
      <div className="guide-heading"><span>Quick guide · {step + 1} of {steps.length}</span>
        <button type="button" className="text-button" onClick={close}>Skip guide</button></div>
      <h2 id="guide-title" ref={heading} tabIndex={-1}>{current.title}</h2>
      <p id="guide-description">{current.text}</p>
      <p className="field-help">Use the real controls whenever you're ready. This guide does not enter or save anything.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {step > 0 && <button type="button" className="secondary" onClick={() => goToStep(step - 1)}>Back</button>}
        {step < steps.length - 1
          ? <button type="button" onClick={() => goToStep(step + 1)}>Next tip</button>
          : <button type="button" onClick={close}>Finish guide</button>}
      </div>
    </div>, document.body)}
  </>;
}
