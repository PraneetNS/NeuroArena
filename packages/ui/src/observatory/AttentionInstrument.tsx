import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { ModelInspectionResult, tokenColor } from '@na/ml-core';
import { visible } from '../beams/AttentionBeams.js';
import { BeamLink, arcBetween, averageRows, beamOpacity, beamWidth, headHue, pulseSeconds, strongestLinks } from '../beams/beamCore.js';
import { useCalm } from '../motion/index.js';

export interface AttentionInstrumentProps {
  inspection: ModelInspectionResult;
  selectedLayer: number;
  selectedHead: number;
  onSelectLayerHead: (layer: number, head: number) => void;
}

/** Arcs drawn at once; more would be a hairball. Every word gets its share, or the first words, which have few to look at, would take them all. */
const MAX_ARCS = 90;
const PULSES = 14;

export const AttentionInstrument: React.FC<AttentionInstrumentProps> = ({
  inspection,
  selectedLayer,
  selectedHead,
  onSelectLayerHead
}) => {
  const [selectedTokenIdx, setSelectedTokenIdx] = useState<number | null>(null);
  const [directionFilter, setDirectionFilter] = useState<'all' | 'incoming' | 'outgoing'>('all');
  const [minWeightThreshold, setMinWeightThreshold] = useState<number>(0.02);
  const [hoveredBeam, setHoveredBeam] = useState<(BeamLink & { x: number; y: number }) | null>(null);
  const [averaged, setAveraged] = useState(false);
  const calm = useCalm();

  const tokenRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const { T, attention, nLayers, nHeads } = inspection;
  const currentLayerData = attention[selectedLayer] || attention[0];
  const currentHeadData = currentLayerData?.heads[selectedHead] || currentLayerData?.heads[0];

  const probs = useMemo(
    () => (averaged && currentLayerData ? averageRows([currentLayerData.heads.map((h) => h.probs)], { layer: 0, head: null }) : currentHeadData?.probs),
    [averaged, currentLayerData, currentHeadData]
  );
  const headMetrics = currentHeadData?.metrics;

  const avgEntropy = useMemo(() => {
    if (!probs) return 0;
    let totalH = 0;
    for (let t = 0; t < T; t++) {
      let rowH = 0;
      for (let s = 0; s <= t; s++) {
        const p = probs[t * T + s];
        if (p > 1e-6) rowH -= p * Math.log2(p);
      }
      totalH += rowH;
    }
    return totalH / Math.max(1, T);
  }, [probs, T]);

  const perTokenEntropies = useMemo(() => {
    if (!probs) return [];
    const entropies: number[] = [];
    for (let t = 0; t < T; t++) {
      let rowH = 0;
      for (let s = 0; s <= t; s++) {
        const p = probs[t * T + s];
        if (p > 1e-6) rowH -= p * Math.log2(p);
      }
      entropies.push(rowH);
    }
    return entropies;
  }, [probs, T]);

  const arcsRef = useRef<SVGSVGElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const { arcs, total } = useMemo(() => {
    const list: BeamLink[] = [];
    let total = 0;
    if (probs) {
      for (let to = 0; to < T; to++) {
        const row = strongestLinks(probs.slice(to * T, to * T + to + 1), to, 0, minWeightThreshold, T);
        const wanted = row.filter(({ from }) => {
          const into = to === selectedTokenIdx, outOf = from === selectedTokenIdx;
          return selectedTokenIdx === null || (directionFilter === 'incoming' ? into : directionFilter === 'outgoing' ? outOf : into || outOf);
        });
        total += wanted.length;
        list.push(...(selectedTokenIdx === null ? wanted.slice(0, Math.max(1, Math.floor(MAX_ARCS / T))) : wanted));
      }
    }
    return { arcs: list.sort((a, b) => b.weight - a.weight).slice(0, 2 * MAX_ARCS), total };
  }, [probs, T, minWeightThreshold, selectedTokenIdx, directionFilter]);

  // The arcs stand on the lower edge of the drawing, above the words wherever the strip is scrolled to.
  const relay = useRef(() => {});
  relay.current = () => {
    const svg = arcsRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const at = tokenRefs.current.slice(0, T).map((el) => {
      const r = el?.getBoundingClientRect();
      return { x: r ? r.left + r.width / 2 - box.left : 0, top: box.height - 3, bottom: box.height - 3 };
    });
    svg.querySelectorAll('g').forEach((g, i) => {
      const arc = arcs[i];
      if (!arc || !at[arc.to]) return;
      const { d } = arcBetween(at[arc.from], at[arc.to], Math.max(20, box.height - 16), 0.55);
      for (const path of g.children) path.setAttribute('d', d);
    });
  };
  useLayoutEffect(() => { relay.current(); });
  useEffect(() => {
    const strip = stripRef.current!;
    const redraw = (): void => relay.current();
    strip.addEventListener('scroll', redraw, { passive: true });
    const observer = new ResizeObserver(redraw);
    observer.observe(arcsRef.current!);
    observer.observe(strip);
    return () => { strip.removeEventListener('scroll', redraw); observer.disconnect(); };
  }, []);

  // The last stage of the logit lens is the model's real output: what it expects after this word.
  const next = selectedTokenIdx === null ? null : inspection.logitLens[inspection.logitLens.length - 1]?.positions[selectedTokenIdx]?.top5;
  const hue = headHue(averaged ? null : selectedHead, nHeads);
  const most = Math.log2(Math.max(2, T));

  return (
    <div className="na-obs-attention">
      <section className="na-obs-card na-obs-arcs">
        <header>
          <div className="na-beams-pickers">
            <div className="na-beams-pick" role="group" aria-label="Layer">
              <span>Layer</span>
              {Array.from({ length: nLayers }, (_, l) => <button key={l} type="button" aria-pressed={selectedLayer === l} onClick={() => onSelectLayerHead(l, selectedHead)}>L{l}</button>)}
            </div>
            <div className="na-beams-pick" role="group" aria-label="Head">
              <span>Head</span>
              <button type="button" aria-pressed={averaged} onClick={() => setAveraged(true)}>Average</button>
              {Array.from({ length: nHeads }, (_, h) => (
                <button
                  key={h} type="button" aria-pressed={!averaged && selectedHead === h} style={{ '--beam': `hsl(${headHue(h, nHeads)} 90% 74%)` } as React.CSSProperties}
                  onClick={() => { setAveraged(false); onSelectLayerHead(selectedLayer, h); }}
                >H{h}</button>
              ))}
            </div>
            <label className="na-obs-cutoff" title={`Hide beams under ${(minWeightThreshold * 100).toFixed(0)}% of the attention`}>
              Cutoff
              <input type="range" min="0.01" max="0.25" step="0.01" value={minWeightThreshold} onChange={(e) => setMinWeightThreshold(parseFloat(e.target.value) || 0.01)} />
              <output>{(minWeightThreshold * 100).toFixed(0)}%</output>
            </label>
          </div>
          <div className="na-obs-facts">
            <span title="Beams above the cutoff">{total > arcs.length ? `strongest ${arcs.length} of ${total}` : arcs.length} beams</span>
            <span title={`Average over the words. Low means focused on few words, ${most.toFixed(2)} would be even over all ${T}.`}>
              spread {avgEntropy.toFixed(2)} bits
              {perTokenEntropies.length > 1 && (
                <svg width="48" height="14" aria-hidden="true">
                  <polyline
                    points={perTokenEntropies.map((h, i) => `${((i / (perTokenEntropies.length - 1)) * 48).toFixed(1)},${(13 - (h / Math.max(0.1, ...perTokenEntropies)) * 11).toFixed(1)}`).join(' ')}
                    fill="none" stroke="var(--na-weight)" strokeWidth="1.5" strokeLinejoin="round"
                  />
                </svg>
              )}
            </span>
            {!averaged && headMetrics?.label && <span data-hot>{headMetrics.label}</span>}
          </div>
        </header>

        <div className="na-obs-canvas" style={{ '--beam': `hsl(${hue} 90% 74%)` } as React.CSSProperties}>
          <svg ref={arcsRef} data-testid="attention-arcs" className="na-beams-svg" data-lit={hoveredBeam !== null}>
            {arcs.map((arc, i) => (
              <g key={`${selectedLayer}-${averaged ? 'a' : selectedHead}-${arc.to}-${arc.from}`} className="na-beam" data-lit={hoveredBeam?.from === arc.from && hoveredBeam.to === arc.to} data-into={arc.to === selectedTokenIdx}>
                <path className="na-beam-core" pathLength={1} style={{ strokeWidth: beamWidth(arc.weight) * 0.8, strokeOpacity: beamOpacity(arc.weight) * (selectedTokenIdx === null ? 0.7 : 1) }} />
                <path
                  className="na-beam-hit"
                  onMouseMove={(e) => {
                    const box = arcsRef.current!.getBoundingClientRect();
                    setHoveredBeam({ ...arc, x: Math.min(box.width - 120, Math.max(120, e.clientX - box.left)), y: Math.max(34, e.clientY - box.top) });
                  }}
                  onMouseLeave={() => setHoveredBeam(null)}
                  onClick={() => setSelectedTokenIdx(arc.to)}
                />
                {!calm && i < PULSES && <path className="na-beam-pulse" pathLength={1} style={{ strokeWidth: beamWidth(arc.weight) * 0.8 + 1.2, strokeOpacity: 0.85, animationDuration: `${pulseSeconds(arc.weight)}s` }} />}
              </g>
            ))}
          </svg>
          {hoveredBeam && (
            <div className="na-beams-tip" style={{ transform: `translate(${hoveredBeam.x}px, ${hoveredBeam.y - 8}px) translate(-50%, -100%)` }}>
              <b>{visible(inspection.tokenStrings[hoveredBeam.to])}</b> looks at <b>{visible(inspection.tokenStrings[hoveredBeam.from])}</b> {(hoveredBeam.weight * 100).toFixed(1)}%
            </div>
          )}
        </div>

        <div
          ref={stripRef}
          className="na-obs-strip"
          tabIndex={0}
          role="region"
          aria-label="Attention token strip. Use Left and Right arrow keys to navigate tokens."
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              setSelectedTokenIdx((prev) => (prev === null ? 0 : Math.min(T - 1, prev + 1)));
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setSelectedTokenIdx((prev) => (prev === null ? 0 : Math.max(0, prev - 1)));
            } else if (e.key === 'Escape') {
              setSelectedTokenIdx(null);
            }
          }}
        >
          {inspection.tokens.map((id, idx) => {
            const isSelected = selectedTokenIdx === idx;
            const received = selectedTokenIdx !== null && probs && idx <= selectedTokenIdx ? probs[selectedTokenIdx * T + idx] : 0;
            return (
              <button
                key={idx}
                ref={(el) => { tokenRefs.current[idx] = el; }}
                className="na-beam-chip"
                data-role={isSelected ? 'to' : received >= minWeightThreshold ? 'from' : ''}
                aria-pressed={isSelected}
                aria-label={`Token ${idx}: ${inspection.tokenStrings[idx]}${selectedTokenIdx !== null ? ` (weight: ${(received * 100).toFixed(1)}%)` : ''}`}
                style={{ '--hue': tokenColor(id), '--tint': tokenColor(id, 60, 0.13), '--w': received } as React.CSSProperties}
                onClick={() => setSelectedTokenIdx(isSelected ? null : idx)}
              >
                {visible(inspection.tokenStrings[idx])}
                <small>{received >= 0.005 ? `${(received * 100).toFixed(0)}%` : idx}</small>
              </button>
            );
          })}
        </div>

        <footer>
          {selectedTokenIdx === null ? <p>Click a word to follow only its beams.</p> : (
            <>
              <div className="na-beams-pick" role="group" aria-label="Which beams">
                {([['all', 'Both ways'], ['incoming', 'What it looked at'], ['outgoing', 'What looked at it']] as const).map(([dir, label]) => (
                  <button key={dir} type="button" aria-pressed={directionFilter === dir} onClick={() => setDirectionFilter(dir)}>{label}</button>
                ))}
              </div>
              {next && <p className="na-obs-next">After “{visible(inspection.tokenStrings[selectedTokenIdx].trim())}” it expects {next.map((c) => <span key={c.tokenId}>{visible(c.tokenStr)} <small>{(c.prob * 100).toFixed(0)}%</small></span>)}</p>}
              <button type="button" className="na-button na-button--ghost na-button--sm" onClick={() => setSelectedTokenIdx(null)}>Show all</button>
            </>
          )}
        </footer>
      </section>

      <aside className="na-obs-card na-obs-heads">
        <h3>{nLayers * nHeads} attention heads</h3>
        <div>
          {attention.flatMap((layerData) => layerData.heads.map(({ layer, head, metrics }) => (
            <button
              key={`${layer}-${head}`} type="button" aria-pressed={!averaged && selectedLayer === layer && selectedHead === head}
              style={{ '--beam': `hsl(${headHue(head, nHeads)} 90% 74%)` } as React.CSSProperties}
              onClick={() => { setAveraged(false); onSelectLayerHead(layer, head); }}
            >
              <b>Layer {layer} · Head {head}</b>
              {metrics.label && <em>{metrics.label}</em>}
              {([['Word before', metrics.prevTokenScore], ['First word', metrics.firstTokenScore], ['Close by', metrics.localWindowScore]] as const).map(([name, v]) => (
                <span key={name}>{name}<i><i style={{ transform: `scaleX(${Math.min(1, v)})` }} /></i><small>{(v * 100).toFixed(0)}%</small></span>
              ))}
              <span title="Bits. Low means it looks at few words at a time.">Spread<i><i style={{ transform: `scaleX(${Math.min(1, metrics.entropy / Math.LN2 / most)})` }} /></i><small>{(metrics.entropy / Math.LN2).toFixed(1)}b</small></span>
            </button>
          )))}
        </div>
      </aside>
    </div>
  );
};
