/** "Guess the next word", alone or against a friend, and the box that turns a finished game into a link. */
import React, { useEffect, useRef, useState } from 'react';
import { ByteBPE, TinyGPT, Xoshiro128StarStar } from '@na/ml-core';
import { GuessRound, makeGuessRound, openDuelRound } from './labCore.js';
import { DUEL_ROUNDS, Duel, cleanName, corpusFingerprint, duelUrl, isLocalAddress, savePlayerName, savedPlayerName, scoreOf } from './duelLink.js';

export const percent = (p: number): string => (p >= 0.995 ? '>99%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);

export const Takeaway: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="na-lab-takeaway" role="status">{children}</p>;

export interface GuessKit {
  bpe: ByteBPE;
  unseen: Uint16Array;
  model: TinyGPT;
  modelName: string;
}

/** Name, link and copy button. Everything the friend needs is in the link itself. */
export const ShareDuel: React.FC<{ rounds: GuessRound[]; hits: boolean[]; unseen: Uint16Array; reply?: string }> = ({ rounds, hits, unseen, reply }) => {
  const [name, setName] = useState(savedPlayerName);
  const [copied, setCopied] = useState<'no' | 'yes' | 'by hand'>('no');
  const field = useRef<HTMLInputElement>(null);
  const url = duelUrl({
    name, hits, corpus: corpusFingerprint(unseen), rounds: rounds.map((r) => ({ at: r.at, options: r.options.map((o) => o.id) }))
  }, window.location.href);
  const copy = async (): Promise<void> => {
    savePlayerName(name);
    try {
      await navigator.clipboard.writeText(`I guessed ${scoreOf(hits)} of ${DUEL_ROUNDS} next words in NeuroArena. Can you beat me? ${url}`);
      setCopied('yes');
    } catch {
      field.current?.select();
      setCopied('by hand');
    }
  };
  return (
    <section className="na-duel-share">
      <h4>{reply ? `Send your score back to ${reply}` : 'Challenge a friend with these eight lines'}</h4>
      <div className="na-lab-row">
        <label>Your name <input className="na-lab-input" value={name} maxLength={40} placeholder="A friend" onChange={(e) => { setName(e.target.value); setCopied('no'); }} onBlur={() => setName(cleanName(name))} /></label>
        <button className="na-button na-button--primary na-button--md" onClick={() => void copy()}>{copied === 'yes' ? 'Copied' : 'Copy challenge'}</button>
      </div>
      <input ref={field} className="na-lab-input na-duel-link" data-testid="duel-link" readOnly value={url} aria-label="Challenge link" onFocus={(e) => e.target.select()} />
      <p className="na-lab-note" role="status">
        {copied === 'yes' ? 'Copied. Paste it into a message to your friend. ' : ''}
        {copied === 'by hand' ? 'The browser did not allow copying. The link is selected: press Ctrl+C. ' : ''}
        The link holds the lines, the name you typed and your score. Nothing is uploaded.
      </p>
      {isLocalAddress(window.location.host) && <p className="na-lab-note na-duel-warn">This link works only on this computer, because the game is running locally. Put the game online before you send it to anyone.</p>}
    </section>
  );
};

export interface GuessGameProps {
  kit: GuessKit;
  /** Play a friend's eight lines instead of new ones. */
  duel?: Duel;
  onFinished?: () => void;
  /** The rival plays at the same time: `duel.hits` holds only what they answered so far. */
  live?: boolean;
  onPicked?: (right: boolean) => void;
  /** Shown once all eight rounds are played, before the share box. */
  ending?: (you: number, opponent: number) => React.ReactNode;
}

export const GuessGame: React.FC<GuessGameProps> = ({ kit, duel, live, onPicked, onFinished, ending }) => {
  const rng = useRef(new Xoshiro128StarStar(Date.now() >>> 0));
  const deal = (index: number): GuessRound | null =>
    duel ? openDuelRound(kit.model, kit.bpe, kit.unseen, duel.rounds[index]) : makeGuessRound(kit.model, kit.bpe, kit.unseen, rng.current);
  const [rounds, setRounds] = useState<GuessRound[]>(() => [deal(0)].filter((r): r is GuessRound => r !== null));
  const [picks, setPicks] = useState<number[]>([]);
  const firstOption = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone after "Next line", so hand keyboard players the new choices.
  const dealt = useRef(rounds[0]);
  useEffect(() => {
    if (rounds.at(-1) !== dealt.current) firstOption.current?.focus();
    dealt.current = rounds.at(-1)!;
  }, [rounds]);
  const round = rounds.at(-1);
  if (!round) return <p>No line could be prepared. Close the Lab and try again.</p>;

  const answered = picks.length === rounds.length;
  const over = picks.length === DUEL_ROUNDS;
  const picked = answered ? picks[picks.length - 1] : null;
  const hits = picks.map((p, i) => p === rounds[i].answer);
  const rival = duel ? duel.name : kit.modelName;
  const rivalHits = duel && live ? duel.hits : picks.map((_, i) => (duel ? duel.hits[i] : rounds[i].modelPick === rounds[i].answer));
  const best = Math.max(...round.options.map((o) => o.p), 1e-9);

  const pick = (id: number): void => {
    if (answered) return;
    setPicks([...picks, id]);
    onPicked?.(id === round.answer);
    if (picks.length + 1 === DUEL_ROUNDS) onFinished?.();
  };
  const next = (): void => {
    const r = deal(over ? 0 : rounds.length);
    if (!r) return;
    setRounds(over ? [r] : [...rounds, r]);
    if (over) setPicks([]);
  };
  const marks = (who: boolean[]): React.ReactNode => (
    <i className="na-duel-marks" aria-hidden="true">{Array.from({ length: DUEL_ROUNDS }, (_, i) => <b key={i} data-hit={who[i]} />)}</i>
  );

  return (
    <>
      <div className="na-lab-score">
        <span>You <b>{scoreOf(hits)}</b>{marks(hits)}</span>
        <span>{rival} <b>{scoreOf(rivalHits)}</b>{marks(rivalHits)}</span>
        <span>Round {rounds.length} of {DUEL_ROUNDS}</span>
      </div>
      <blockquote className="na-lab-page">{round.context} <mark>{picked === null ? '?' : kit.bpe.decode([round.answer]).trim()}</mark></blockquote>
      <div className="na-lab-options" data-testid="lab-guess-options">
        {round.options.map((o, i) => (
          <button
            key={o.id} ref={i === 0 ? firstOption : undefined} className="na-lab-option" aria-disabled={answered} onClick={() => pick(o.id)}
            data-state={picked === null ? undefined : o.id === round.answer ? 'right' : o.id === picked ? 'wrong' : undefined}
          >
            {picked !== null && o.id === round.answer ? <span aria-hidden="true">✓ </span> : picked !== null && o.id === picked ? <span aria-hidden="true">✖ </span> : null}{o.text}
            {picked !== null && <><i style={{ width: `${(o.p / best) * 100}%` }} /><small>{duel ? kit.modelName : 'model'}: {percent(o.p)}{o.id === round.modelPick ? ', its pick' : ''}</small></>}
          </button>
        ))}
      </div>
      {duel && !live && answered && !over && <p className="na-lab-note">{rival} got this one {rivalHits.at(-1) ? 'right' : 'wrong'}.</p>}
      {answered && !(over && duel) && <button className="na-button na-button--primary na-button--md" onClick={next}>{over ? 'Play again' : 'Next line'}</button>}
      {over && ending?.(scoreOf(hits), scoreOf(rivalHits))}
      {over && !live && <ShareDuel rounds={rounds} hits={hits} unseen={kit.unseen} reply={duel?.name} />}
    </>
  );
};
