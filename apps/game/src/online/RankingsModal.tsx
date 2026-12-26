/** The online rankings: how well models read text they never saw, and two high scores. */
import React, { useEffect, useState } from 'react';
import type { PlayerModelInfo } from '@na/ml-core';
import { CloseButton, ModalFrame } from '@na/ui/components/ModalFrame.js';
import { Segments } from '@na/ui/components/Segments.js';
import type { ExamBits } from '../ghosts.js';
import { AccountPanel, reasonOf, useAccount } from './AccountPanel.js';
import { ModelBoard, ModelRow, ScoreGame, ScoreRow, WeightClass, modelRankings, postModel, postScore, scoreRankings } from './onlineClient.js';

export interface RankingsModalProps {
  onClose: () => void;
  /** Models this player trained, newest first. */
  models: PlayerModelInfo[];
  /** Bits per character on the three unseen texts, measured in a worker. */
  measure: (id: string) => Promise<ExamBits>;
  scores: Record<ScoreGame, number>;
  onLoaded: () => void;
  /** Switches for the shared world. */
  shared?: React.ReactNode;
}

const BOARDS: ReadonlyArray<[ModelBoard, string]> = [['overall', 'All three'], ['plays', 'Plays'], ['python', 'Python'], ['wiki', 'Encyclopedia']];
const CLASSES: ReadonlyArray<[WeightClass, string]> = [['spark', 'Up to 100k weights'], ['scout', 'Up to 500k'], ['open', 'Any size']];
const GAMES: ReadonlyArray<[ScoreGame, string, string]> = [['purified', 'Crystals purified', 'crystals put right at the Refinery'], ['ghosts', 'Ghosts banished', 'ghosts banished']];

type Table = { kind: 'models'; rows: ModelRow[] } | { kind: 'scores'; rows: ScoreRow[] };

export const RankingsModal: React.FC<RankingsModalProps> = ({ onClose, models, measure, scores, onLoaded, shared }) => {
  const account = useAccount();
  const [what, setWhat] = useState<'models' | ScoreGame>('models');
  const [board, setBoard] = useState<ModelBoard>('overall');
  const [weight, setWeight] = useState<WeightClass>('open');
  const [table, setTable] = useState<Table | null>(null);
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState(models[0]?.id ?? '');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [posted, setPosted] = useState(0);
  const model = models.find((m) => m.id === picked) ?? models[0];

  useEffect(() => {
    let stale = false;
    setTable(null);
    setProblem('');
    const rows: Promise<Table> = what === 'models'
      ? modelRankings(board, weight).then((r) => ({ kind: 'models', rows: r }))
      : scoreRankings(what).then((r) => ({ kind: 'scores', rows: r }));
    rows.then((t) => { if (!stale) setTable(t); }, (err) => { if (!stale) setProblem(reasonOf(err)); });
    return () => { stale = true; };
  }, [what, board, weight, posted, account?.name]);

  const post = async (): Promise<void> => {
    setBusy(true);
    try {
      if (what === 'models') {
        setStatus(`Reading three texts ${model.name} has never seen…`);
        const bits = await measure(model.id);
        await postModel(model, bits);
        setStatus(`${model.name} needs ${bits.forest.toFixed(2)} bits per letter for plays, ${bits.swamp.toFixed(2)} for Python and ${bits.ruins.toFixed(2)} for encyclopedia entries.`);
      } else setStatus(`Your best so far: ${await postScore(what, scores[what])}.`);
      setPosted((n) => n + 1);
    } catch (err) {
      setStatus(reasonOf(err));
    }
    setBusy(false);
  };

  const game = GAMES.find(([id]) => id === what);
  const ready = what === 'models' ? Boolean(model) : scores[what] > 0;
  return (
    <ModalFrame onClose={onClose} panel="rankings" label="Rankings">
      <main className="na-lab-body">
        <header>
          <h3>Rankings</h3>
          <CloseButton onClick={onClose} />
        </header>
        <Segments label="What to rank" value={what} onPick={(id) => { setWhat(id); setStatus(''); }} options={[['models', 'Models'], ...GAMES.map(([id, label]) => [id, label] as const)]} />
        {what === 'models' && (
          <>
            <p className="na-lab-note">Every model reads the same three texts, which no page in the world contains. The score is how many bits it needs to guess each letter: lower is better, whatever its tokenizer. Each player's best model counts.</p>
            <div className="na-lab-row" role="group" aria-label="Text">{BOARDS.map(([id, label]) => <button key={id} className="na-chip" aria-pressed={board === id} onClick={() => setBoard(id)}>{label}</button>)}</div>
            <div className="na-lab-row" role="group" aria-label="Weight class">{CLASSES.map(([id, label]) => <button key={id} className="na-chip" aria-pressed={weight === id} onClick={() => setWeight(id)}>{label}</button>)}</div>
          </>
        )}

        {problem && <p role="alert" className="na-duel-warn">{problem}</p>}
        {!problem && !table && <p className="na-lab-note">Fetching the rankings…</p>}
        {table?.rows.length === 0 && <p className="na-lab-note">Nobody is here yet. You could be the first.</p>}
        {table && table.rows.length > 0 && (
          <table className="na-forge-table" data-testid="rankings">
            <thead><tr><th>#</th><th>Player</th>{table.kind === 'models' ? <><th>Model</th><th>Weights</th><th>Trained on</th><th>Bits per letter</th></> : <th>{game?.[1]}</th>}</tr></thead>
            <tbody>
              {table.kind === 'models'
                ? table.rows.map((r, i) => <tr key={i} data-mine={r.player === account?.name}><td>{i + 1}</td><td>{r.player}</td><td>{r.model}</td><td>{r.params.toLocaleString('en-US')}</td><td>{r.trainTokens.toLocaleString('en-US')} tokens</td><td><b>{r.bits.toFixed(3)}</b></td></tr>)
                : table.rows.map((r, i) => <tr key={i} data-mine={r.player === account?.name}><td>{i + 1}</td><td>{r.player}</td><td>{r.score.toLocaleString('en-US')}</td></tr>)}
            </tbody>
          </table>
        )}

        {account && (
          <section className="na-forge-anvil" aria-label="Enter the rankings">
            <div>
              <h4>Enter as {account.name}</h4>
              {what === 'models'
                ? model
                  ? <label className="na-lab-row">Model <select className="na-lab-input" value={model.id} onChange={(e) => setPicked(e.target.value)}>{models.map((m) => <option key={m.id} value={m.id}>{m.name} ({Math.round(m.params / 1000)}k)</option>)}</select></label>
                  : <span>Train a model at the Workbench first.</span>
                : <span>You have {scores[what]} {game?.[2]}.</span>}
            </div>
            <button className="na-button na-button--primary na-button--md" disabled={busy || !ready} onClick={() => void post()}>{busy ? 'Working…' : what === 'models' ? 'Measure and enter' : 'Enter my score'}</button>
          </section>
        )}
        {status && <span role="status">{status}</span>}

        {shared}

        <h4>Your account</h4>
        <AccountPanel onLoaded={onLoaded} />
      </main>
    </ModalFrame>
  );
};
