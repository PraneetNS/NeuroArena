/** Two models continue the same lines. The player votes without knowing which wrote what. */
import React, { useRef, useState } from 'react';
import { Takeaway } from './GuessGame.js';

export interface BattleModel {
  id: string;
  name: string;
  /** Loss on unseen plays; missing for the game's own model. */
  loss?: number;
  /** Losses can only be compared between models with the same tokenizer. */
  tokenizerId?: string;
  imported?: boolean;
}

export interface BattleProps {
  models: BattleModel[];
  /** Continues a prompt with one model. */
  onSpeak: (modelId: string, prompt: string, seed: number) => Promise<string>;
  /** Loads a friend's model file and returns its id. Rejects with a readable message. */
  onLoadFriend: (file: File) => Promise<string>;
  onSaveModel: (modelId: string) => void;
}

const LINES = ['My lord, I', 'O, the night', 'The king is', 'I love thee', 'Good morrow, sir', 'What says the', 'If it be so,', 'Come, let us', 'Alas, my heart', 'Speak, friend, and'];
const ROUNDS = 5;

interface BattleRound {
  prompt: string;
  /** Model ids in the order shown: left, right. */
  order: [string, string];
  texts: [string, string];
  vote?: 0 | 1 | 'neither';
}

const shuffled = <T,>(items: readonly T[]): T[] => items.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

export const Battle: React.FC<BattleProps> = ({ models, onSpeak, onLoadFriend, onSaveModel }) => {
  const own = models.filter((m) => !m.imported && m.loss !== undefined);
  const [left, setLeft] = useState(own[0]?.id ?? models[0]?.id ?? '');
  const [right, setRight] = useState(models.find((m) => m.imported)?.id ?? models.find((m) => m.id !== left)?.id ?? '');
  const [rounds, setRounds] = useState<BattleRound[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const lines = useRef<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const find = (id: string): BattleModel | undefined => models.find((m) => m.id === id);
  const [a, b] = [find(left), find(right)];
  const round = rounds.at(-1);
  const over = rounds.length === ROUNDS && round?.vote !== undefined;
  const wins = (id: string): number => rounds.filter((r) => typeof r.vote === 'number' && r.order[r.vote] === id).length;

  const play = async (previous: BattleRound[]): Promise<void> => {
    if (!a || !b || a.id === b.id) return;
    if (previous.length === 0) lines.current = shuffled(LINES);
    const prompt = lines.current[previous.length];
    const order = (Math.random() < 0.5 ? [a.id, b.id] : [b.id, a.id]) as [string, string];
    const seed = Math.floor(Math.random() * 1e9);
    setBusy(true);
    setProblem('');
    try {
      const texts: [string, string] = [await onSpeak(order[0], prompt, seed), await onSpeak(order[1], prompt, seed)];
      setRounds([...previous, { prompt, order, texts }]);
    } catch (err) {
      setProblem(`The models could not speak: ${err instanceof Error ? err.message : String(err)}`);
    }
    setBusy(false);
  };
  const vote = (v: BattleRound['vote']): void => {
    const next = [...rounds.slice(0, -1), { ...round!, vote: v }];
    setRounds(next);
    if (next.length < ROUNDS) void play(next);
  };
  const load = async (picked: File): Promise<void> => {
    setProblem('');
    try {
      const id = await onLoadFriend(picked);
      if (id !== left) setRight(id);
      else setProblem('That is the model already chosen on the left.');
    } catch (err) {
      setProblem(`That model could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const verdict = (): React.ReactNode => {
    if (!a || !b) return null;
    const [wa, wb] = [wins(a.id), wins(b.id)];
    const result = wa === wb ? `A draw, ${wa} each.` : `${wa > wb ? a.name : b.name} wins, ${Math.max(wa, wb)} to ${Math.min(wa, wb)}.`;
    let lesson = ' Five votes are only a taste: play again and the result may change.';
    if (a.loss !== undefined && b.loss !== undefined && a.tokenizerId === b.tokenizerId && a.loss !== b.loss) {
      const lower = a.loss < b.loss ? a : b;
      const winner = wa === wb ? null : wa > wb ? a : b;
      lesson = ` On unseen plays ${lower.name} has the lower loss (${Math.min(a.loss, b.loss).toFixed(2)} against ${Math.max(a.loss, b.loss).toFixed(2)}). ` + (
        winner === null ? 'Your votes could not tell them apart.'
          : winner === lower ? 'Your ear and the number agree.'
            : 'You preferred the other one. Loss measures prediction, not taste, which is why large models are judged by people as well.');
    }
    const close = Math.abs(wa - wb) === 1 ? ' It was close, so a rematch may go the other way.' : '';
    return <Takeaway>{result}{lesson}{close}</Takeaway>;
  };

  const chooser = (label: string, value: string, set: (id: string) => void, other: string): React.ReactNode => (
    <label>{label}{' '}
      <select className="na-lab-input" value={value} onChange={(e) => set(e.target.value)}>
        {value === '' && <option value="">Choose a model</option>}
        {models.map((m) => <option key={m.id} value={m.id} disabled={m.id === other}>{m.name}{m.imported ? ' (friend)' : m.loss !== undefined ? ' (yours)' : ' (from the game)'}</option>)}
      </select>
    </label>
  );

  if (rounds.length === 0) {
    return (
      <>
        <p>Two models continue the same line. You vote for the better one without knowing which is which, five times. Then the names are revealed.</p>
        <div className="na-lab-row">{chooser('Model', left, setLeft, right)}<span>against</span>{chooser('model', right, setRight, left)}</div>
        <div className="na-lab-row">
          <button className="na-button na-button--primary na-button--md" disabled={busy || !a || !b || a.id === b.id} onClick={() => void play([])}>{busy ? 'They are thinking…' : 'Start the battle'}</button>
          <button className="na-button na-button--secondary na-button--md" disabled={busy} onClick={() => file.current?.click()}>Load a friend's model</button>
          {a && a.loss !== undefined && !a.imported && <button className="na-button na-button--secondary na-button--md" onClick={() => onSaveModel(a.id)}>Save {a.name} to send</button>}
          <input ref={file} type="file" accept=".napm" hidden data-testid="friend-model" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
        </div>
        {problem && <p role="alert" className="na-duel-warn">{problem}</p>}
        <p className="na-lab-note">{own.length === 0 ? 'You have no model of your own yet. Train one at the Workbench, or watch two others compete.' : 'Friends trade models as .napm files, by chat or email. A friend\'s model stays marked as theirs and does not count towards your goals.'}</p>
      </>
    );
  }
  return (
    <>
      <div className="na-lab-score"><span>{over ? `${a?.name} ${wins(left)}, ${b?.name} ${wins(right)}` : 'Which one writes better?'}</span><span>Round {Math.min(ROUNDS, rounds.length + Number(busy))} of {ROUNDS}</span></div>
      {!over && round && !busy && (
        <>
          <div className="na-battle">
            {round.texts.map((text, i) => (
              <section key={i}>
                <blockquote className="na-lab-page"><b>{round.prompt}</b>{text}</blockquote>
                <button className="na-button na-button--primary na-button--md" onClick={() => vote(i as 0 | 1)}>{i === 0 ? 'The left one' : 'The right one'}</button>
              </section>
            ))}
          </div>
          <button className="na-lumen-link" onClick={() => vote('neither')}>Neither is better</button>
        </>
      )}
      {busy && <p role="status">They are thinking…</p>}
      {problem && <p role="alert" className="na-duel-warn">{problem} <button className="na-lumen-link" onClick={() => void play(rounds)}>Try again</button></p>}
      {over && (
        <>
          {verdict()}
          {rounds.map((r, i) => (
            <div key={i} className="na-battle na-battle--past">
              {r.texts.map((text, k) => <section key={k} data-won={r.vote === k}><h4>{find(r.order[k])?.name}{r.vote === k ? ', your pick' : ''}</h4><p><b>{r.prompt}</b>{text.length > 110 ? `${text.slice(0, 110)}…` : text}</p></section>)}
            </div>
          ))}
          <button className="na-button na-button--primary na-button--md" onClick={() => setRounds([])}>New battle</button>
        </>
      )}
    </>
  );
};
