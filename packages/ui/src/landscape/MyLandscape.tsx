/** The measured landscape around a model the player trained: a few seconds of real work, so it runs on request. */
import React, { useEffect, useRef, useState } from 'react';
import type { PlayerModel } from '@na/ml-core';
import { LandscapeLive } from './LandscapeLive.js';
import { scanLandscape } from './scan.js';
import type { LandscapeScan } from './scan.js';

export interface MyLandscapeProps {
  model: PlayerModel | null;
  /** Text the model never saw, cut by its own tokenizer. */
  unseenTokens: () => Uint16Array;
}

export const MyLandscape: React.FC<MyLandscapeProps> = ({ model, unseenTokens }) => {
  const [scan, setScan] = useState<LandscapeScan | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const running = useRef<AbortController | null>(null);
  useEffect(() => { setScan(null); setProgress(null); setProblem(''); return () => running.current?.abort(); }, [model?.id]);

  if (!model) return <p className="na-lab-note">Train a model and you can come back to see the real valley it ended up in.</p>;
  if (scan) return <LandscapeLive points={[]} maxSteps={model.steps} done scan={scan} />;

  const measure = async (): Promise<void> => {
    const stop = (running.current = new AbortController());
    setProblem('');
    setProgress(0);
    try {
      const found = await scanLandscape(model, unseenTokens(), { signal: stop.signal, onProgress: (share) => { if (!stop.signal.aborted) setProgress(share); } });
      if (!stop.signal.aborted) setScan(found);
    } catch (err) {
      if (!stop.signal.aborted) setProblem(err instanceof Error ? err.message : String(err));
    }
    if (!stop.signal.aborted) setProgress(null);
  };
  return (
    <div className="na-lab-row">
      <button className="na-button na-button--secondary na-button--md" disabled={progress !== null} onClick={() => void measure()}>
        {progress === null ? `Measure the valley of ${model.name}` : `Measuring… ${Math.round(progress * 100)}%`}
      </button>
      <span>Nudges its {model.params.toLocaleString('en-US')} weights hundreds of times and reads unseen text each time. About 10 seconds.</span>
      {problem && <span role="alert" className="na-duel-warn">{problem}</span>}
    </div>
  );
};
