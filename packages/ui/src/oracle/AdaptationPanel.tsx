/**
 * "Domain Adaptation": what happened when the shipped Elder was fine-tuned on Jane Austen.
 * Everything shown here was measured. Nothing is interpolated between the recorded runs.
 */
import React, { useState } from 'react';
import { CANONICAL_AUSTEN_6CELLS, CANONICAL_AUSTEN_COMPARISONS } from './austenData.js';
import { AUSTEN_HEATMAP } from './austenHeatmap.generated.js';

const BASE_AUSTEN = 3.6607;
const BASE_SHAKESPEARE = 3.1177;
const FORGETTING_LIMIT = 0.1;
const STEPS = [100, 300, 1000] as const;

const card: React.CSSProperties = {
  backgroundColor: 'var(--na-surface)', border: '1px solid var(--na-line)', borderRadius: 'var(--na-radius-md)',
  padding: 'var(--na-space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-3)'
};
const heading: React.CSSProperties = { margin: 0, fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' };
const note: React.CSSProperties = { margin: 0, fontSize: 'var(--na-text-xs)', color: 'var(--na-text-secondary)', lineHeight: 1.5 };

const Choice: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, onClick, children }) => (
  <button
    aria-pressed={active}
    onClick={onClick}
    style={{
      padding: '4px 10px', fontSize: 'var(--na-text-xs)', cursor: 'pointer', borderRadius: 'var(--na-radius-sm)',
      border: `1px solid ${active ? 'var(--na-accent)' : 'var(--na-line)'}`,
      backgroundColor: active ? 'var(--na-accent)' : 'var(--na-raised)', color: active ? 'var(--na-ink)' : 'var(--na-text)', fontWeight: active ? 600 : 400
    }}
  >
    {children}
  </button>
);

/** Two measured quantities at 0, 100, 300 and 1000 steps, evenly spaced because the steps are not. */
const MeasuredChart: React.FC<{ replay: number; steps: number }> = ({ replay, steps }) => {
  const cells = STEPS.map((s) => CANONICAL_AUSTEN_6CELLS.find((c) => c.steps === s && c.replayPct === replay)!);
  const series = [
    { name: 'Austen, held out', color: 'var(--na-accent-cool)', values: [BASE_AUSTEN, ...cells.map((c) => c.austenHeldTok)] },
    { name: 'Shakespeare, held out', color: 'var(--na-accent)', values: [BASE_SHAKESPEARE, ...cells.map((c) => c.shakeGenValTok)] }
  ];
  const x = (i: number) => 52 + i * 120;
  const y = (v: number) => 14 + ((4.1 - v) / (4.1 - 2.5)) * 150;
  return (
    <svg viewBox="0 0 560 196" role="img" aria-label={`Loss after fine-tuning with ${replay}% Shakespeare replay`} style={{ width: '100%', display: 'block' }}>
      {[2.5, 3, 3.5, 4].map((v) => (
        <g key={v}>
          <line x1={52} x2={412} y1={y(v)} y2={y(v)} stroke="var(--na-line)" />
          <text x={44} y={y(v) + 3} textAnchor="end" fontSize="10" fill="var(--na-muted)">{v.toFixed(1)}</text>
        </g>
      ))}
      {[0, ...STEPS].map((s, i) => (
        <text key={s} x={x(i)} y={186} textAnchor="middle" fontSize="10" fill={s === steps ? 'var(--na-text)' : 'var(--na-muted)'} fontWeight={s === steps ? 700 : 400}>
          {s === 0 ? 'before' : `${s} steps`}
        </text>
      ))}
      <line x1={x(STEPS.indexOf(steps as 100) + 1)} x2={x(STEPS.indexOf(steps as 100) + 1)} y1={14} y2={170} stroke="var(--na-line-strong)" strokeDasharray="4 3" />
      {series.map((line) => (
        <g key={line.name}>
          <polyline points={line.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={line.color} strokeWidth="2" />
          {line.values.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r="4" fill={line.color}><title>{`${line.name}: ${v.toFixed(3)} nats per token`}</title></circle>
          ))}
          <text x={422} y={y(line.values[3]) + 4} fontSize="11" fill="var(--na-text)">{line.name} {line.values[3].toFixed(2)}</text>
        </g>
      ))}
    </svg>
  );
};

export const AdaptationPanel: React.FC<{ onOpenCodex?: (entryId?: string) => void }> = ({ onOpenCodex }) => {
  const [replay, setReplay] = useState<0 | 25>(25);
  const [steps, setSteps] = useState<number>(100);
  const [promptIndex, setPromptIndex] = useState(0);
  const [token, setToken] = useState<number | null>(null);

  const cell = CANONICAL_AUSTEN_6CELLS.find((c) => c.steps === steps && c.replayPct === replay)!;
  const pair = CANONICAL_AUSTEN_COMPARISONS[promptIndex];
  const mean = (key: 'base' | 'tuned') => AUSTEN_HEATMAP.reduce((sum, t) => sum + t[key], 0) / AUSTEN_HEATMAP.length;
  const picked = token === null ? null : AUSTEN_HEATMAP[token];

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--na-space-5)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: 'var(--na-space-4)', alignContent: 'start' }}>
      <section style={card}>
        <h3 style={heading}>Teaching the Elder to read Austen</h3>
        <p style={note}>
          The Elder learned only Shakespeare. Six fine-tuning runs on Pride and Prejudice were recorded at learning rate 3e-4. Lower is better on both lines:
          the goal is to gain Austen without forgetting Shakespeare.
        </p>
        <div style={{ display: 'flex', gap: 'var(--na-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={note}>Shakespeare mixed back in</span>
          <Choice active={replay === 0} onClick={() => setReplay(0)}>None</Choice>
          <Choice active={replay === 25} onClick={() => setReplay(25)}>25%</Choice>
          <span style={{ ...note, marginLeft: 'var(--na-space-3)' }}>Training steps</span>
          {STEPS.map((s) => <Choice key={s} active={steps === s} onClick={() => setSteps(s)}>{s}</Choice>)}
        </div>
        <MeasuredChart replay={replay} steps={steps} />
        <p style={{ ...note, color: cell.passes ? 'var(--na-success, #34D399)' : 'var(--na-warning)' }}>
          {cell.passes ? '✓ ' : '✖ '}
          After {steps} steps, Austen improved by {(BASE_AUSTEN - cell.austenHeldTok).toFixed(2)} nats and Shakespeare got worse by {cell.genValDrift.toFixed(2)}
          {cell.genValDrift <= FORGETTING_LIMIT ? ', inside the 0.10 limit.' : ', past the 0.10 limit: the model is forgetting.'}
        </p>
      </section>

      <section style={card}>
        <h3 style={heading}>Which tokens got easier</h3>
        <p style={note}>
          A passage neither model trained on, scored token by token. Average loss fell from {mean('base').toFixed(2)} to {mean('tuned').toFixed(2)} nats.
          Green tokens became easier to predict, amber ones harder.
        </p>
        <div style={{ fontFamily: 'var(--na-font-display)', fontSize: 'var(--na-text-md)', lineHeight: 1.9, whiteSpace: 'pre-wrap' }}>
          {AUSTEN_HEATMAP.map((t, i) => {
            const change = t.tuned - t.base;
            const strength = Math.min(0.75, Math.abs(change) / 5);
            return (
              <span
                key={i}
                onMouseEnter={() => setToken(i)}
                style={{
                  backgroundColor: change < 0 ? `rgba(52, 211, 153, ${strength})` : `rgba(251, 191, 36, ${strength})`,
                  outline: token === i ? '1px solid var(--na-text)' : 'none', borderRadius: 'var(--na-radius-sm)'
                }}
              >
                {t.text}
              </span>
            );
          })}
        </div>
        <p style={{ ...note, fontFamily: 'var(--na-font-mono)' }}>
          {picked ? `“${picked.text.trim() || 'space'}”  ${picked.base.toFixed(2)} → ${picked.tuned.toFixed(2)} nats` : 'Point at a token to see its loss before and after.'}
        </p>
      </section>

      <section style={{ ...card, gridColumn: '1 / -1' }}>
        <h3 style={heading}>Same prompt, before and after</h3>
        <div style={{ display: 'flex', gap: 'var(--na-space-2)', flexWrap: 'wrap' }}>
          {CANONICAL_AUSTEN_COMPARISONS.map((c, i) => <Choice key={i} active={promptIndex === i} onClick={() => setPromptIndex(i)}>{c.sourceChapter}</Choice>)}
        </div>
        <p style={{ ...note, fontStyle: 'italic', whiteSpace: 'pre-wrap' }}>{pair.prompt}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 'var(--na-space-3)' }}>
          {([['Before', pair.baseElder], ['After 100 steps with 25% replay', pair.adaptedElder]] as const).map(([label, text]) => (
            <div key={label} style={{ backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-sm)', padding: 'var(--na-space-3)' }}>
              <div style={{ ...note, color: 'var(--na-muted)', marginBottom: 6 }}>{label}</div>
              <div style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--na-font-display)', fontSize: 'var(--na-text-sm)', lineHeight: 1.6 }}>{text}</div>
            </div>
          ))}
        </div>
        {onOpenCodex && <button className="na-button na-button--secondary na-button--sm" style={{ alignSelf: 'start' }} onClick={() => onOpenCodex('domain_shift')}>Read about domain shift</button>}
      </section>
    </div>
  );
};
