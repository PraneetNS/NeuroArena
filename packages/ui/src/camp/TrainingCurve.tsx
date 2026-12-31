import type { TrainingStepStats } from '../workbench/types.js';
import { EmptyState, SemanticMark } from '../design/feedback.js';

const WIDTH = 320;
const HEIGHT = 108;
const EDGE = 8;
const MAX_POINTS = 96;

export function TrainingCurve({ history, maximum, bestStep, bestLoss }: {
  history: readonly TrainingStepStats[];
  maximum: number;
  bestStep?: number;
  bestLoss?: number;
}) {
  const stride = Math.max(1, Math.ceil(history.length / MAX_POINTS));
  const points = history.filter((point, index) =>
    point.trainLoss > 0 && Number.isFinite(point.trainLoss) && (index % stride === 0 || index === history.length - 1)
  );
  if (points.length < 2) return <EmptyState title="Waiting for loss measurements" detail="The chart starts once the trainer reports its first steps." />;
  const validation = points.filter(p => p.valLoss > 0 && Number.isFinite(p.valLoss));
  const all = [...points.map(p => p.trainLoss), ...validation.map(p => p.valLoss)];
  const low = Math.min(...all, bestLoss ?? Infinity);
  const high = Math.max(...all, low + .05);
  const x = (step: number) => EDGE + (WIDTH - EDGE * 2) * Math.min(1, step / Math.max(1, maximum));
  const y = (loss: number) => HEIGHT - EDGE - (HEIGHT - EDGE * 2) * (loss - low) / (high - low);
  const at = (step: number, loss: number) => `${x(step).toFixed(1)},${y(loss).toFixed(1)}`;
  const trainLine = points.map(point => at(point.step, point.trainLoss)).join(' ');
  const valLine = validation.map(point => at(point.step, point.valLoss)).join(' ');
  let average = points[0].trainLoss;
  const meanLine = points.map(point => {
    average += (point.trainLoss - average) / 5;
    return at(point.step, average);
  }).join(' ');
  const lead = points.at(-1)!;
  return <figure className="na-training-curve">
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Training loss, moving average and validation loss over steps">
      <path className="na-curve-grid" d="M8 32h304M8 56h304M8 80h304M8 100h304" />
      <polyline className="na-curve-train" points={trainLine} />
      <polyline className="na-curve-average" points={meanLine} />
      <polyline className="na-curve-validation" points={valLine} />
      <circle className="na-curve-lead" cx={x(lead.step)} cy={y(lead.trainLoss)} r="3" />
      {bestStep !== undefined && bestStep > 0 && bestLoss !== undefined && Number.isFinite(bestLoss) &&
        <circle key={bestStep} className="na-curve-best" cx={x(bestStep)} cy={y(bestLoss)} r="4" />}
    </svg>
    <figcaption>
      <span className="na-curve-train"><b>━</b> Train</span>
      <span className="na-curve-average"><b>┄</b> Average</span>
      <span className="na-curve-validation"><b>┅</b> Validation</span>
      {!!bestStep && <span><SemanticMark tone="checkpoint" /> Best checkpoint</span>}
    </figcaption>
  </figure>;
}
