/**
 * The Lab: how a language model is built, from a page of text to a talking machine, in eight
 * stations. Each one is something to do, not something to read, and runs on real computation.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ByteBPE, TinyGPT, Xoshiro128StarStar } from '@na/ml-core';
import {
  GuessRound, JUNK_KINDS, JunkKind, LabModelInfo, MixResult, OneSentenceTrainer, STATIONS, StationId, TOKEN_CHALLENGE,
  attentionAt, junkPages, labGoals, loadLabProgress, makeGuessRound, nearestWords, nextExperiment, nextLogits, saveLabProgress,
  softmax, topTokens, trainOnMix, wordToken, worstExcerpt
} from './labCore.js';

export type LabTab = StationId | 'models';

export interface LabModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Station to show when it opens; the first unfinished one otherwise. */
  initialTab?: LabTab;
  tokenizer: ByteBPE | null;
  /** Text from plays no model in the game was trained on. */
  unseen: Uint16Array | null;
  /** The player's newest model, or the small one the game ships. */
  loadModel: () => Promise<{ model: TinyGPT; name: string; mine: boolean }>;
  worldPages: ReadonlyArray<{ tag: string; text: string }>;
  models: LabModelInfo[];
  onStationDone?: (id: StationId, all: boolean) => void;
  onGo?: (where: 'workbench' | 'oracle' | 'observatory' | 'world') => void;
}

interface Kit {
  bpe: ByteBPE;
  unseen: Uint16Array;
  model: TinyGPT;
  modelName: string;
  mine: boolean;
  goodPages: string[];
  worldPages: LabModalProps['worldPages'];
  finish: () => void;
  onGo?: LabModalProps['onGo'];
}

const percent = (p: number): string => (p >= 0.995 ? '>99%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);
const show = (token: string): string => token.replace(/\n/g, '↵').replace(/ /g, '·');

const Bar: React.FC<{ label: React.ReactNode; value: number; text: string; tone?: string }> = ({ label, value, text, tone }) => (
  <div className="na-lab-bar">
    <span>{label}</span>
    <i><b style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: tone }} /></i>
    <em>{text}</em>
  </div>
);

const Takeaway: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="na-lab-takeaway" role="status">{children}</p>;

// ------------------------------------------------------------------ 1. Pages

const Pages: React.FC<{ kit: Kit }> = ({ kit }) => {
  const deck = useMemo(() => {
    const rng = new Xoshiro128StarStar(Date.now() >>> 0);
    const pick = (tag: string, n: number): Array<{ tag: string; text: string }> => {
      const pages = kit.worldPages.filter((p) => p.tag === tag);
      return Array.from({ length: Math.min(n, pages.length) }, () => pages[Math.floor(rng.nextFloat() * pages.length)]);
    };
    return [...pick('clean', 3), ...pick('ocr_noise', 1), ...pick('boilerplate', 1), ...pick('off_domain', 1)]
      .map((p) => ({ p, order: rng.nextFloat() })).sort((a, b) => a.order - b.order).map(({ p }) => p);
  }, [kit.worldPages]);
  const [calls, setCalls] = useState<boolean[]>([]);
  const right = calls.filter((keep, i) => keep === (deck[i].tag === 'clean')).length;
  const page = deck[calls.length];
  const last = calls.length > 0 ? deck[calls.length - 1] : null;
  const decide = (keep: boolean): void => {
    setCalls([...calls, keep]);
    if (calls.length + 1 === deck.length) kit.finish();
  };
  const why: Record<string, string> = {
    clean: 'a clean page from a play', ocr_noise: 'a damaged scan', boilerplate: 'website leftovers', off_domain: 'from a novel, not a play'
  };
  return (
    <>
      <p>A language model knows only what is in its pages. You want one that writes like a play. Which of these would you feed it?</p>
      {page ? (
        <>
          <blockquote className="na-lab-page">{page.text.slice(0, 420)}</blockquote>
          <div className="na-lab-row">
            <button className="na-button na-button--primary na-button--md" onClick={() => decide(true)}>Keep it</button>
            <button className="na-button na-button--secondary na-button--md" onClick={() => decide(false)}>Throw it away</button>
            <span>Page {calls.length + 1} of {deck.length}</span>
          </div>
        </>
      ) : (
        <Takeaway>
          You judged {right} of {deck.length} correctly. People who build large models spend much of their time on exactly this. The Lens and the Sweep Net do it for whole fields of pages at once.
        </Takeaway>
      )}
      {last && page && <p className="na-lab-note">{calls.at(-1) === (last.tag === 'clean') ? 'Right' : 'Not quite'}: that one was {why[last.tag]}.</p>}
    </>
  );
};

// ------------------------------------------------------------------ 2. Junk

const Junk: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [kind, setKind] = useState<JunkKind>('ocr_noise');
  const [share, setShare] = useState(0.5);
  const [results, setResults] = useState<Array<MixResult & { kind: JunkKind }>>([]);
  const clean = results.find((r) => r.junkShare === 0);
  const sample = useMemo(() => worstExcerpt(junkPages(kit.worldPages, kind)), [kit.worldPages, kind]);
  const run = (): void => {
    const measure = (amount: number): MixResult & { kind: JunkKind } => ({ ...trainOnMix(kit.bpe, kit.goodPages, junkPages(kit.worldPages, kind), amount, kit.unseen), kind });
    // Always measure the clean mix first: a score means nothing without one to compare it with.
    const next = [clean ?? measure(0), ...results.filter((r) => r.junkShare > 0 && !(r.junkShare === share && r.kind === kind)), ...(share > 0 ? [measure(share)] : [])];
    setResults(next);
    if (next.length >= 3 && next.some((r) => r.junkShare >= 0.5)) kit.finish();
  };
  const sorted = [...results].sort((a, b) => a.loss - b.loss);
  const worst = sorted.at(-1);
  const chance = Math.log(kit.bpe.vocabSize);
  return (
    <>
      <p>
        Swap some of the world's good pages for junk, train a quick model on the mix, and see how surprised it is by plays it has never read.
        The amount of text stays the same. Lower surprise is better.
      </p>
      <div className="na-lab-row">{JUNK_KINDS.map((k) => <button key={k.id} className="na-chip" aria-pressed={kind === k.id} title={k.looks} onClick={() => setKind(k.id)}>{k.label}</button>)}</div>
      <blockquote className="na-lab-page na-lab-page--small">{sample}…</blockquote>
      <div className="na-lab-row">
        <label>Junk in the mix <input type="range" min={0} max={0.75} step={0.25} value={share} onChange={(e) => setShare(Number(e.target.value))} /> <b>{Math.round(share * 100)}%</b></label>
        <button className="na-button na-button--primary na-button--md" onClick={run}>Train and test</button>
      </div>
      {sorted.map((r) => (
        <Bar
          key={`${r.kind}${r.junkShare}`} label={r.junkShare === 0 ? 'No junk' : `${Math.round(r.junkShare * 100)}% ${JUNK_KINDS.find((k) => k.id === r.kind)!.label.toLowerCase()}`}
          value={r === clean ? 0 : (r.loss - clean!.loss) / 0.5} text={r.loss.toFixed(2)} tone={r.junkShare === 0 ? 'var(--na-success)' : 'var(--na-danger)'}
        />
      ))}
      {results.length > 0 && <p className="na-lab-note">The number is the loss on unseen plays; the bar is how much worse that is than clean pages. Pure guessing scores {chance.toFixed(2)}. This quick model counts word pairs and triples, so it trains in a blink. Each score is the average of four tries.</p>}
      {clean && worst && worst !== clean && (
        <Takeaway>With junk in the mix the loss rose from {clean.loss.toFixed(2)} to {worst.loss.toFixed(2)}, although the model read just as much text. That is why you clean your Vault before you train.</Takeaway>
      )}
    </>
  );
};

// ------------------------------------------------------------------ 3. Tokens

const Tokens: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [text, setText] = useState('Shall I compare thee to a summer\'s day?');
  const ids = useMemo(() => Array.from(kit.bpe.encode(text)), [kit.bpe, text]);
  const won = text.trim().length >= TOKEN_CHALLENGE.letters && ids.length <= TOKEN_CHALLENGE.tokens;
  useEffect(() => { if (won) kit.finish(); }, [won]);
  return (
    <>
      <p>A network reads numbers. The tokenizer cuts text into {kit.bpe.vocabSize.toLocaleString('en-US')} known pieces and hands over their numbers. Type anything.</p>
      <input className="na-lab-input" value={text} maxLength={120} aria-label="Text to cut into tokens" onChange={(e) => setText(e.target.value)} />
      <div className="na-lab-tokens">{ids.map((id, i) => <span key={i} data-hue={i % 4}>{show(kit.bpe.decode([id]))}<small>{id}</small></span>)}</div>
      <p><b>Challenge:</b> write at least {TOKEN_CHALLENGE.letters} characters using {TOKEN_CHALLENGE.tokens} tokens or fewer. You have {text.trim().length} characters in {ids.length} tokens.</p>
      {won
        ? <Takeaway>Common words get a token of their own, rare ones break into crumbs. That is why a model finds everyday phrases easy and unusual names hard.</Takeaway>
        : <p className="na-lab-note">Hint: a word that appears all over Shakespeare is usually one piece. <button className="na-lumen-link" onClick={() => setText(TOKEN_CHALLENGE.example)}>Show me one</button></p>}
    </>
  );
};

// ------------------------------------------------------------------ 4. Guess

const ROUNDS = 8;
const Guess: React.FC<{ kit: Kit }> = ({ kit }) => {
  const rng = useRef(new Xoshiro128StarStar(Date.now() >>> 0));
  const deal = (): GuessRound | null => makeGuessRound(kit.model, kit.bpe, kit.unseen, rng.current);
  const [round, setRound] = useState<GuessRound | null>(deal);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState({ played: 0, you: 0, model: 0 });
  if (!round) return <p>No line could be prepared. Close the Lab and try again.</p>;
  const over = score.played >= ROUNDS;
  const pick = (id: number): void => {
    if (picked !== null) return;
    setPicked(id);
    const next = { played: score.played + 1, you: score.you + Number(id === round.answer), model: score.model + Number(round.modelPick === round.answer) };
    setScore(next);
    if (next.played === ROUNDS) kit.finish();
  };
  const next = (): void => {
    if (over) setScore({ played: 0, you: 0, model: 0 });
    setPicked(null);
    setRound(deal());
  };
  const best = Math.max(...round.options.map((o) => o.p), 1e-9);
  return (
    <>
      <p>This is the whole job of a language model: guess what comes next. Play against {kit.mine ? kit.modelName : 'the game\'s small model'}. Neither of you has read this play.</p>
      <div className="na-lab-score"><span>You <b>{score.you}</b></span><span>{kit.modelName} <b>{score.model}</b></span><span>Round {Math.min(ROUNDS, score.played + Number(picked === null))} of {ROUNDS}</span></div>
      <blockquote className="na-lab-page">{round.context} <mark>{picked === null ? '?' : kit.bpe.decode([round.answer]).trim()}</mark></blockquote>
      <div className="na-lab-options" data-testid="lab-guess-options">
        {round.options.map((o) => (
          <button
            key={o.id} className="na-lab-option" disabled={picked !== null} onClick={() => pick(o.id)}
            data-state={picked === null ? undefined : o.id === round.answer ? 'right' : o.id === picked ? 'wrong' : undefined}
          >
            {o.text}
            {picked !== null && <><i style={{ width: `${(o.p / best) * 100}%` }} /><small>model: {percent(o.p)}{o.id === round.modelPick ? ', its pick' : ''}</small></>}
          </button>
        ))}
      </div>
      {picked !== null && <button className="na-button na-button--primary na-button--md" onClick={next}>{over ? 'Play again' : 'Next line'}</button>}
      {over && (
        <Takeaway>
          You {score.you}, {kit.modelName} {score.model}. {score.you > score.model ? 'You know what words mean; it only knows which ones tend to follow.' : 'It has no idea what the line means, and it still kept up by knowing which words tend to follow.'} During training, every wrong guess adjusts its weights a little.
        </Takeaway>
      )}
    </>
  );
};

// ------------------------------------------------------------------ 5. Learn

const RATES: Array<[number, string]> = [[0.001, 'Tiny'], [0.01, 'Good'], [0.05, 'Bold'], [1, 'Reckless']];
const Learn: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [sentence, setSentence] = useState('To be, or not to be');
  const [rate, setRate] = useState(0.01);
  const [, redraw] = useState(0);
  const trainer = useMemo(() => {
    const ids = Array.from(kit.bpe.encode(sentence)).slice(0, 14);
    return ids.length >= 3 ? new OneSentenceTrainer(ids, kit.bpe.vocabSize) : null;
  }, [kit.bpe, sentence]);
  const teach = (steps: number): void => {
    if (!trainer) return;
    for (let i = 0; i < steps; i++) trainer.step(rate);
    if (trainer.history.at(-1)! < 0.5) kit.finish();
    redraw((n) => n + 1);
  };
  const history = trainer?.history ?? [];
  const loss = history.at(-1) ?? 0;
  const top = Math.max(7.5, ...history.filter(Number.isFinite));
  const line = history.map((l, i) => `${(i / Math.max(1, history.length - 1)) * 300},${70 - (Math.min(top, l) / top) * 66}`).join(' ');
  return (
    <>
      <p>Here is a brand-new network with {trainer?.model.params.length.toLocaleString('en-US')} random weights. Each step it guesses every next token, measures how wrong it was, and nudges each weight to be a little less wrong. Teach it this line until the loss is below 0.5.</p>
      <input className="na-lab-input" value={sentence} maxLength={60} aria-label="Sentence to teach" onChange={(e) => setSentence(e.target.value)} />
      <div className="na-lab-row">
        <span>Step size</span>
        {RATES.map(([r, label]) => <button key={r} className="na-chip" aria-pressed={rate === r} onClick={() => setRate(r)}>{label}</button>)}
      </div>
      <div className="na-lab-row">
        <button className="na-button na-button--primary na-button--md" disabled={!trainer} onClick={() => teach(1)}>Learn one step</button>
        <button className="na-button na-button--secondary na-button--md" disabled={!trainer} onClick={() => teach(10)}>Learn ten steps</button>
        <span>Step {history.length - 1}, loss <b>{loss.toFixed(2)}</b></span>
      </div>
      {trainer ? (
        <>
          <svg className="na-lab-curve" viewBox="0 0 300 74" preserveAspectRatio="none" role="img" aria-label={`Loss went from ${history[0].toFixed(2)} to ${loss.toFixed(2)}`}><polyline points={line} /></svg>
          <div className="na-lab-tokens">
            {trainer.confidence().map((p, i) => (
              <span key={i} style={{ background: `color-mix(in srgb, var(--na-success) ${Math.round(p * 70)}%, var(--na-raised))` }}>{show(kit.bpe.decode([trainer.ids[i + 1]]))}<small>{percent(p)}</small></span>
            ))}
          </div>
          <p className="na-lab-note">Greener means it is surer of the right next token.</p>
        </>
      ) : <p className="na-lab-note">Write a slightly longer line.</p>}
      {rate === 1 && history.length > 5 && loss > 2 && <Takeaway>Steps this large jump over the answer every time. If a run at the Workbench blows up, lower the learning rate.</Takeaway>}
      {loss < 0.5 && history.length > 1 && <Takeaway>It knows the line by heart. It also knows nothing else: that is memorising. Thousands of different pages force a network to learn language instead.</Takeaway>}
    </>
  );
};

// ------------------------------------------------------------------ 6. Vectors

const WORDS = ['my', 'king', 'death', 'night', 'father', 'good', 'love', 'shall', 'she', 'lord'];
const Vectors: React.FC<{ kit: Kit }> = ({ kit }) => {
  const words = useMemo(() => WORDS.map((w) => ({ w, id: wordToken(kit.bpe, w) })).filter((x): x is { w: string; id: number } => x.id !== null), [kit.bpe]);
  const untrained = useMemo(() => new TinyGPT(kit.model.config, 99), [kit.model]);
  const [word, setWord] = useState(words[0]);
  const [seen, setSeen] = useState<string[]>([]);
  if (!word) return <p>This model's tokenizer has no whole words to compare.</p>;
  const choose = (x: { w: string; id: number }): void => {
    setWord(x);
    const next = [...new Set([...seen, x.w])];
    setSeen(next);
    if (next.length === 3) kit.finish();
  };
  const column = (title: string, model: TinyGPT, tone: string): React.ReactNode => (
    <section>
      <h4>{title}</h4>
      {nearestWords(model, kit.bpe, word.id).map((n) => <Bar key={n.id} label={n.text} value={n.similarity} text={n.similarity.toFixed(2)} tone={tone} />)}
    </section>
  );
  return (
    <>
      <p>Inside the network each token is a list of {kit.model.config.dModel} numbers. Nobody tells it what words mean, but words used in the same way end up with similar numbers. Pick three words and look at their neighbours.</p>
      <div className="na-lab-row">{words.map((x) => <button key={x.w} className="na-chip" aria-pressed={x.w === word.w} onClick={() => choose(x)}>{x.w}</button>)}</div>
      <div className="na-lab-columns">{column('Before training', untrained, 'var(--na-faint)')}{column(`In ${kit.modelName}`, kit.model, 'var(--na-accent-cool)')}</div>
      {seen.length >= 3 && <Takeaway>Before training the neighbours are chance. Afterwards they share a role in the sentence. All of that came from guessing next words.</Takeaway>}
    </>
  );
};

// ------------------------------------------------------------------ 7. Attention

const LINES = ['My lord, the king is come to see the queen, and he', 'I love thee not, therefore pursue me not', 'If music be the food of love, play on'];
const Attention: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [line, setLine] = useState(LINES[0]);
  const ids = useMemo(() => Array.from(kit.bpe.encode(line)).slice(0, Math.min(24, kit.model.config.contextLen)), [kit, line]);
  const [at, setAt] = useState<number | null>(null);
  const [tried, setTried] = useState(0);
  const position = Math.min(at ?? ids.length - 1, ids.length - 1);
  const weights = useMemo(() => attentionAt(kit.model, ids, position), [kit.model, ids, position]);
  const peak = Math.max(...weights);
  const strongest = weights.indexOf(peak);
  const look = (i: number): void => {
    setAt(i);
    setTried(tried + 1);
    if (tried + 1 === 3) kit.finish();
  };
  return (
    <>
      <p>To guess the next word, each position looks back and decides which earlier tokens matter. Click a token to see where {kit.modelName} looks from there. Brighter means more attention.</p>
      <div className="na-lab-row">{LINES.map((l, i) => <button key={l} className="na-chip" aria-pressed={l === line} onClick={() => { setLine(l); setAt(null); }}>Line {i + 1}</button>)}</div>
      <div className="na-lab-tokens na-lab-tokens--big">
        {ids.map((id, i) => (
          <button
            key={i} aria-pressed={i === position} onClick={() => look(i)}
            style={{ background: i <= position ? `color-mix(in srgb, var(--na-accent) ${Math.round((weights[i] / peak) * 75)}%, var(--na-raised))` : undefined, opacity: i > position ? 0.4 : 1 }}
          >
            {show(kit.bpe.decode([id]))}{i <= position && <small>{percent(weights[i])}</small>}
          </button>
        ))}
      </div>
      <p className="na-lab-note">From “{kit.bpe.decode([ids[position]]).trim()}” it looks most at “{kit.bpe.decode([ids[strongest]]).trim()}”. Faded tokens come later, so it is not allowed to see them.</p>
      {tried >= 3 && (
        <Takeaway>
          Counting only sees the last word or two. Attention can reach across the whole line, and that is what made today's large models possible.{' '}
          {kit.onGo && <button className="na-lumen-link" onClick={() => kit.onGo!('observatory')}>See every head in the Observatory</button>}
        </Takeaway>
      )}
    </>
  );
};

// ------------------------------------------------------------------ 8. Speak

const Speak: React.FC<{ kit: Kit }> = ({ kit }) => {
  const start = 'My lord, I';
  const rng = useRef(new Xoshiro128StarStar(Date.now() >>> 0));
  const [ids, setIds] = useState(() => Array.from(kit.bpe.encode(start)));
  const [temperature, setTemperature] = useState(0.8);
  const [used, setUsed] = useState<string[]>([]);
  const probs = useMemo(() => softmax(nextLogits(kit.model, ids), temperature), [kit.model, ids, temperature]);
  const best = topTokens(probs, 7);
  const say = (count: number): void => {
    let now = ids;
    for (let i = 0; i < count; i++) {
      const p = softmax(nextLogits(kit.model, now), temperature);
      let r = rng.current.nextFloat();
      let id = 0;
      while (id < p.length - 1 && (r -= p[id]) > 0) id++;
      now = [...now, id];
    }
    setIds(now);
    const next = [...used, temperature <= 0.4 ? 'cold' : temperature >= 1.2 ? 'hot' : 'mild'];
    setUsed(next);
    if (next.includes('cold') && next.includes('hot')) kit.finish();
  };
  return (
    <>
      <p>The network never writes a sentence. It gives every token a chance, one is drawn, and it starts again. Temperature decides how adventurous the draw is. Try writing with a cold model, then a hot one.</p>
      <blockquote className="na-lab-page">{kit.bpe.decode(ids)}<mark>&nbsp;</mark></blockquote>
      <div className="na-lab-row">
        <label>Temperature <input type="range" min={0.2} max={1.8} step={0.1} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} /> <b>{temperature.toFixed(1)}</b></label>
        <button className="na-button na-button--primary na-button--md" onClick={() => say(1)}>Draw one token</button>
        <button className="na-button na-button--secondary na-button--md" onClick={() => say(12)}>Draw twelve</button>
        <button className="na-lumen-link" onClick={() => setIds(Array.from(kit.bpe.encode(start)))}>Start over</button>
      </div>
      {best.map((t) => <Bar key={t.id} label={show(kit.bpe.decode([t.id]))} value={t.p / best[0].p} text={percent(t.p)} />)}
      {used.includes('cold') && used.includes('hot') && (
        <Takeaway>
          Cold is safe and repeats itself. Hot is surprising and falls apart. The Oracle uses the same dial.{' '}
          {kit.onGo && <button className="na-lumen-link" onClick={() => kit.onGo!('oracle')}>Talk to a model at the Oracle</button>}
        </Takeaway>
      )}
    </>
  );
};

// ------------------------------------------------------------------ Your models

const Models: React.FC<{ models: LabModelInfo[]; done: StationId[]; onGo?: LabModalProps['onGo'] }> = ({ models, done, onGo }) => {
  const byAge = [...models].sort((a, b) => a.trainedAt - b.trainedAt);
  const chance = Math.log(1024);
  const goals = labGoals(models, done);
  return (
    <>
      <p>{nextExperiment(models)}</p>
      {byAge.map((m) => (
        <Bar
          key={m.id} label={<>{m.name}<small>{m.pages} pages, {Math.round(m.trainTokens / 1000)}k tokens</small></>} value={(chance - m.bestValLoss) / (chance - 3.5)}
          text={m.bestValLoss.toFixed(2)} tone={m.bigramLoss !== undefined && m.bestValLoss < m.bigramLoss ? 'var(--na-success)' : 'var(--na-accent)'}
        />
      ))}
      {byAge.length > 0 && <p className="na-lab-note">Longer bars are better models. The number is the loss on unseen plays, where lower is better. Green beats counting.</p>}
      <h4>Goals</h4>
      <ul className="na-lab-goals">{goals.map((g) => <li key={g.title} data-done={g.done}><b>{g.title}</b><span>{g.teaches}</span></li>)}</ul>
      {onGo && <button className="na-button na-button--primary na-button--md" onClick={() => onGo('workbench')}>Train at the Workbench</button>}
    </>
  );
};

// ------------------------------------------------------------------ Shell

const VIEW: Record<StationId, { title: string; Station: React.FC<{ kit: Kit }> }> = {
  pages: { title: 'Choose the pages', Station: Pages },
  junk: { title: 'See what junk does', Station: Junk },
  tokens: { title: 'Cut text into tokens', Station: Tokens },
  guess: { title: 'Guess the next word', Station: Guess },
  learn: { title: 'Learn from mistakes', Station: Learn },
  vectors: { title: 'Turn words into numbers', Station: Vectors },
  attention: { title: 'Look back', Station: Attention },
  speak: { title: 'Say something', Station: Speak }
};

export const LabModal: React.FC<LabModalProps> = (props) => {
  const { isOpen, onClose, initialTab, tokenizer, unseen, loadModel, worldPages, models, onStationDone, onGo } = props;
  const [done, setDone] = useState<StationId[]>(loadLabProgress);
  const [tab, setTab] = useState<LabTab>('pages');
  const [loaded, setLoaded] = useState<Awaited<ReturnType<LabModalProps['loadModel']>> | null>(null);
  const [error, setError] = useState('');
  const newest = models[0]?.id;
  const loadedFor = useRef<string | undefined | null>(null);

  useEffect(() => {
    if (isOpen) setTab(initialTab ?? STATIONS.find((s) => !loadLabProgress().includes(s)) ?? 'models');
  }, [isOpen, initialTab]);
  // A model that finishes training while the Lab is open joins at the next station, not in the middle of a game.
  useEffect(() => {
    if (!isOpen || (loaded && loadedFor.current === newest)) return;
    let current = true;
    setError('');
    loadModel().then((m) => {
      if (!current) return;
      loadedFor.current = newest;
      setLoaded(m);
    }, () => current && setError('The model could not be loaded. Check your connection and open the Lab again.'));
    return () => { current = false; };
  }, [isOpen, tab]);

  if (!isOpen) return null;
  const finish = (id: StationId) => (): void => {
    const saved = loadLabProgress();
    if (saved.includes(id)) return;
    const next = STATIONS.filter((s) => s === id || saved.includes(s));
    saveLabProgress(next);
    setDone(next);
    onStationDone?.(id, next.length === STATIONS.length);
  };
  const ready = tokenizer && unseen && loaded;
  const following: LabTab | null = tab === 'models' ? null : tab === 'speak' ? 'models' : STATIONS[STATIONS.indexOf(tab) + 1];
  const Station = tab === 'models' ? null : VIEW[tab].Station;

  return (
    <div className="na-modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="na-modal na-lab" role="dialog" aria-modal="true" aria-label="The Lab"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      >
        <nav aria-label="Stations">
          <h2>The Lab</h2>
          <p>How a language model is built, one step at a time.</p>
          <ol>
            {STATIONS.map((id) => (
              <li key={id}><button aria-current={tab === id} data-done={done.includes(id)} onClick={() => setTab(id)}>{VIEW[id].title}</button></li>
            ))}
          </ol>
          <button aria-current={tab === 'models'} onClick={() => setTab('models')}>Your models and goals</button>
        </nav>
        <main>
          <header>
            <h3>{tab === 'models' ? 'Your models and goals' : VIEW[tab].title}</h3>
            <button className="na-button na-button--ghost na-button--sm" onClick={onClose}>Close</button>
          </header>
          {Station && error && !ready && <p>{error}</p>}
          {Station && !ready && !error && <p role="status">Setting up the station…</p>}
          {Station && ready && (
            <Station
              key={`${tab}-${loaded.name}`}
              kit={{
                bpe: tokenizer, unseen, model: loaded.model, modelName: loaded.name, mine: loaded.mine, worldPages, onGo,
                goodPages: worldPages.filter((p) => p.tag === 'clean').map((p) => p.text),
                finish: finish(tab as StationId)
              }}
            />
          )}
          {!Station && <Models models={models} done={done} onGo={onGo} />}
          {following && done.includes(tab as StationId) && (
            <footer><button className="na-button na-button--primary na-button--md" onClick={() => setTab(following)}>Next: {following === 'models' ? 'your models and goals' : VIEW[following].title.toLowerCase()}</button></footer>
          )}
        </main>
      </div>
    </div>
  );
};
