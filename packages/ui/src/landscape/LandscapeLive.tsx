import React, { useEffect, useMemo, useRef } from 'react';
import { LandscapeView } from './LandscapeView.js';
import { LandscapeScene, surfaceOf } from './scene.js';
import { MESH, extent, resample } from './field.js';
import { contourStep } from './colour.js';
import { LossPoint, fillValley, lossRange, stepToU, valleyV } from './valley.js';
import type { LandscapeScan } from './scanCore.js';

export interface LandscapeLiveProps {
  /** Measured losses in rising steps. The array may grow in place. */
  points: ReadonlyArray<LossPoint>;
  maxSteps: number;
  done: boolean;
  /** The measured surroundings of the finished model, from `scanLandscape`. */
  scan?: Pick<LandscapeScan, 'size' | 'losses' | 'span'>;
  className?: string;
}

/** More trail pieces than this would only pile their glow on top of each other. */
const TRAIL = 160;

const orbLoss = (scene: LandscapeScene): string => (scene.orb.shown ? scene.orb.loss.toFixed(2) : '');

/** Rolls the orb along the run's real losses. Holds everything that changes between frames, outside React. */
class Ride {
  private shown = { step: 0, loss: 0 };
  private started = false;
  private range = { lo: 0, hi: 1 };
  private seen = '';

  move(scene: LandscapeScene, points: ReadonlyArray<LossPoint>, maxSteps: number, dt: number): void {
    const last = points[points.length - 1];
    if (!last) { scene.reveal = 0; return; }
    const { shown, range } = this;
    const stamp = `${points.length} ${last.step} ${last.loss} ${maxSteps}`, fresh = stamp !== this.seen;
    // A new run starts over at step zero.
    if (last.step < shown.step - 1e-6 && fresh) this.started = false;
    const want = lossRange(points);
    if (!this.started) { this.started = true; Object.assign(shown, { step: last.step, loss: last.loss }); Object.assign(range, want); }
    const ease = scene.calm ? 1 : 1 - Math.exp(-dt * 9), slow = scene.calm ? 1 : 1 - Math.exp(-dt * 3);
    const gap = Math.abs(last.step - shown.step) / maxSteps + Math.abs(last.loss - shown.loss) + Math.abs(want.lo - range.lo) + Math.abs(want.hi - range.hi);
    if (!fresh && gap < 1e-4) return;
    this.seen = stamp;
    shown.step += (last.step - shown.step) * (gap < 1e-3 ? 1 : ease);
    shown.loss += (last.loss - shown.loss) * (gap < 1e-3 ? 1 : ease);
    range.lo += (want.lo - range.lo) * (gap < 1e-3 ? 1 : slow);
    range.hi += (want.hi - range.hi) * (gap < 1e-3 ? 1 : slow);

    const { surface, trail, second } = scene, u = stepToU(shown.step, maxSteps);
    Object.assign(surface, range, { step: contourStep(range.hi - range.lo) });
    fillValley(surface.values, points, maxSteps, shown, range.hi - range.lo);
    scene.surfaceChanged();
    scene.reveal = u + 0.02;
    trail.clear();
    second.clear();
    const every = Math.max(1, Math.ceil(points.length / TRAIL));
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.step > shown.step) break;
      const at = stepToU(p.step, maxSteps);
      if (i % every === 0) trail.add(at, p.loss, valleyV(at));
      if (p.valLoss !== undefined) second.add(at, p.valLoss, valleyV(at), 0.9);
    }
    trail.add(u, shown.loss, valleyV(u));
    trail.fade(0.3);
    scene.place(u, valleyV(u), shown.loss);
  }
}

export const LandscapeLive: React.FC<LandscapeLiveProps> = ({ points, maxSteps, done, scan, className }) => {
  const scene = useMemo(() => new LandscapeScene(), []);
  const ride = useMemo(() => new Ride(), []);
  const measured = useMemo(() => {
    if (!scan) return null;
    const { lo, hi } = extent(scan.losses);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    const spread = Math.max(1e-3, hi - lo);
    return surfaceOf(resample({ size: scan.size, values: scan.losses }, MESH), lo - spread * 0.06, hi, contourStep(spread, 22));
  }, [scan]);
  /** Once the measured surface is there the orb sits on the model itself, in the middle, until the player drops it elsewhere. */
  const settling = useRef(0);

  useEffect(() => {
    scene.marble = null;
    if (!measured) return;
    scene.trail.clear();
    scene.second.clear();
    scene.reveal = 2;
    scene.setSurface(measured, 1.6);
    settling.current = scene.calm ? 0.001 : 1.7;
  }, [scene, measured]);

  const last = points[points.length - 1];
  let unseen: number | undefined;
  for (let i = points.length - 1; i >= 0 && unseen === undefined; i--) unseen = points[i].valLoss;

  return (
    <LandscapeView
      className={className} scene={scene} orbText={orbLoss}
      label={measured ? 'Measured loss around your model' : 'Your model rolling down its loss'}
      description={last ? `Step ${last.step} of ${maxSteps}, loss ${last.loss.toFixed(2)}.` : 'Training has not started yet.'}
      onPick={measured ? undefined : () => { /* the orb belongs to the run */ }}
      onFrame={(s, dt) => {
        if (!measured) { ride.move(s, points, maxSteps, dt); return; }
        if (settling.current <= 0) return;
        const k = s.calm ? 1 : 1 - Math.exp(-dt * 5);
        settling.current -= dt;
        if (s.marble) settling.current = 0;
        else s.place(s.orb.u + (0.5 - s.orb.u) * k, s.orb.v + (0.5 - s.orb.v) * k);
        if (!s.marble && settling.current <= 0) s.place(0.5, 0.5);
      }}
    >
      <div className="na-landscape-stats">
        {scan && measured ? (
          <>
            <span data-tone="token">Your model <b>{scan.losses[(scan.losses.length - 1) / 2].toFixed(2)}</b></span>
            <span data-tone="weight">At the edges, weights nudged by <b>{Math.round(scan.span * 100)}%</b></span>
          </>
        ) : (
          <>
            <span>Step <b>{last ? last.step.toLocaleString('en-US') : 0}</b></span>
            <span data-tone="token">Loss <b>{last ? last.loss.toFixed(2) : '–'}</b></span>
            {unseen !== undefined && <span data-tone="weight">Unseen text <b>{unseen.toFixed(2)}</b></span>}
            {done && <span data-tone="low">Finished</span>}
          </>
        )}
      </div>
      <p className="na-landscape-honest">
        {measured
          ? 'Measured: your model\'s loss when its weights are nudged in two random directions. Click to drop a marble.'
          : 'The orb\'s height is your real loss. The hills around it are a drawing.'}
      </p>
    </LandscapeView>
  );
};
