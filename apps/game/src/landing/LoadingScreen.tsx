/** Shown while the engine, terrain and tokenizer load. */
import React from 'react';
import './landing.css';

export interface LoadingScreenProps {
  progress: number; // 0 to 100
  stepLabel: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, stepLabel }) => (
  <div className="na-loading">
    <h1>NeuroArena</h1>
    <div className="bar" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
    </div>
    <p>{stepLabel}</p>
  </div>
);
