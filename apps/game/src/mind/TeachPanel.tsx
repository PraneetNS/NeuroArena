/** Teaching the Elder the player's own pages, with an adapter, live on this computer. */
import React, { useRef, useState } from 'react';
import type { LoraAdapterInfo, LoraProgress } from '@na/ml-core';

export interface TeachPanelProps {
  pages: number;
  adapters: LoraAdapterInfo[];
  /** Runs the lesson and resolves to what was learned. */
  onTeach: (report: (p: LoraProgress) => void, signal: AbortSignal) => Promise<LoraAdapterInfo>;
  onSpeak: (id: string) => void;
  onDelete: (id: string) => void;
}
export const LEAST_PAGES = 8;

const Lines: React.FC<{ seen: LoraProgress[] }> = ({ seen }) => {
  const all = seen.flatMap((p) => [p.held, p.plays]);
  const [lo, hi] = [Math.min(...all) - 0.05, Math.max(...all) + 0.05];
  const path = (of: (p: LoraProgress) => number): string => seen.map((p, i) => `${i ? 'L' : 'M'}${(p.step / p.steps) * 300},${90 - ((of(p) - lo) / (hi - lo)) * 90}`).join('');
  return (
    <svg className="na-teach-chart" viewBox="0 0 300 90" role="img" aria-label={`Loss on your pages ${seen.at(-1)!.held.toFixed(2)}, on plays ${seen.at(-1)!.plays.toFixed(2)}`}>
      <path d={path((p) => p.plays)} data-line="plays" /><path d={path((p) => p.held)} data-line="held" />
    </svg>
  );
};

export const TeachPanel: React.FC<TeachPanelProps> = ({ pages, adapters, onTeach, onSpeak, onDelete }) => {
  const [seen, setSeen] = useState<LoraProgress[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const stop = useRef<AbortController | null>(null);
  const teach = async (): Promise<void> => {
    const run = (stop.current = new AbortController());
    setSeen([]);
    setBusy(true);
    setStatus('Fetching the Elder…');
    try {
      const a = await onTeach((p) => { setSeen((s) => [...s, p]); setStatus(`Step ${p.step} of ${p.steps}`); }, run.signal);
      const gain = a.before - a.after;
      const cost = a.playsAfter - a.playsBefore;
      setStatus(gain < 0.02 ? 'The Elder already read pages like yours well, so there was little to learn.' : `Loss on your pages fell by ${gain.toFixed(2)}. ${cost > 0.02 ? `It paid for that with ${cost.toFixed(2)} on Shakespeare's plays.` : 'It still reads the plays as well as before.'}`);
    } catch (err) {
      setStatus(run.signal.aborted ? 'Stopped. Nothing was kept.' : `The lesson failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
  };
  const last = seen.at(-1);
  return (
    <section className="na-teach" aria-label="Teach the Elder your pages">
      <h4>Teach the Elder your pages</h4>
      <p>The Elder's own weights stay frozen. A small add-on beside them, called a LoRA adapter, learns what your pages have that the plays do not. It has about a twelfth of the numbers and fits into 150 KB.</p>
      <div className="na-lab-row">
        {busy
          ? <button className="na-button na-button--secondary na-button--md" onClick={() => stop.current?.abort()}>Stop</button>
          : <button className="na-button na-button--primary na-button--md" disabled={pages < LEAST_PAGES} onClick={() => void teach()}>Teach it {pages} pages</button>}
        <span role="status">{pages < LEAST_PAGES ? `Keep at least ${LEAST_PAGES} pages in your Vault first. Crystals from the mines teach it the most.` : status}</span>
      </div>
      {last && <><Lines seen={seen} /><p className="na-teach-key"><span data-line="held">Your pages, held back: {last.held.toFixed(2)}</span><span data-line="plays">Unseen plays: {last.plays.toFixed(2)}</span></p></>}
      {adapters.length > 0 && (
        <ul className="na-chat-memories">
          {adapters.map((a) => (
            <li key={a.id}>
              <span><b>{a.name}</b> {a.pages} pages, loss on them {a.before.toFixed(2)} → {a.after.toFixed(2)}</span>
              <button className="na-chip" onClick={() => onSpeak(a.id)}>Talk to it</button>
              <button className="na-chip" aria-label={`Delete ${a.name}`} onClick={() => onDelete(a.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
