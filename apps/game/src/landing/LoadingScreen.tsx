/** Shown while the engine, terrain and tokenizer load. */
import React, { useEffect, useState } from 'react';
import { Button } from '@na/ui/components/Button.js';
import './landing.css';

export interface LoadingScreenProps {
  progress: number; // 0 to 100
  stepLabel: string;
  error?: boolean;
}

const TIPS = [
  'Glowing pages are your training data. Hold E near one to collect it.',
  'The Sweep Net can collect several clean pages at once.',
  'Validation uses unseen pages to show how well your model generalises.',
  'Open the Hub to find every instrument in the world.'
] as const;

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, stepLabel, error }) => {
  const [tip, setTip] = useState(0);
  useEffect(() => {
    if (error) return;
    const timer = window.setInterval(() => setTip(value => (value + 1) % TIPS.length), 3900);
    return () => window.clearInterval(timer);
  }, [error]);
  return <div className="na-loading" data-complete={progress >= 100}>
    <h1>Neuro<span>Arena</span></h1>
    {error ? <div className="na-load-error" role="alert">
      <p>{stepLabel}</p>
      <Button variant="primary" onClick={() => location.reload()}>Reload the game</Button>
    </div> : <>
      <div className="bar" role="progressbar" aria-label="Loading" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ transform: `scaleX(${Math.min(100, Math.max(0, progress)) / 100})` }} />
      </div>
      <p className="na-load-stage"><span>{stepLabel}</span><b>{Math.round(progress)}%</b></p>
      <aside className="na-load-tip" key={tip}>{TIPS[tip]}</aside>
    </>}
  </div>;
};
