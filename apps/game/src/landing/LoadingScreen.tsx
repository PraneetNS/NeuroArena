/** Shown while the engine, terrain and tokenizer load. */
import React from 'react';
import './landing.css';

export interface LoadingScreenProps {
  progress: number; // 0 to 100
  stepLabel: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, stepLabel }) => (
  <div className="na-loading">
    <h1>Neuro<span>Arena</span></h1>
    <div className="bar" role="progressbar" aria-label="Loading" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ transform: `scaleX(${Math.min(100, Math.max(0, progress)) / 100})` }} />
    </div>
    <p><span>{stepLabel}</span><b>{Math.round(progress)}%</b></p>
  </div>
);
