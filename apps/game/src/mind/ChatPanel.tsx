/** Talking to a companion. The first visit explains the download; nothing is fetched before the player agrees. */
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CloseButton, ModalFrame } from '@na/ui/components/ModalFrame.js';
import { Segments } from '@na/ui/components/Segments.js';
import type { Habits } from '@na/game-core';
import type { Mind, Persona, Turn } from './mind.js';

export interface ChatPanelProps {
  mind: Mind;
  persona: Persona;
  portrait?: React.ReactNode;
  /** One sentence about where the player stands. */
  situation: () => string;
  habits: () => Habits;
  onClose: () => void;
}
type Shown = Turn & { used?: string[]; fact?: string };

const STARTERS = ['What should I do next?', 'Why is my loss going up?', 'What are faulty crystals?', 'What do you remember about me?'];
/** Kept while the game runs, one conversation per companion. */
const conversations = new Map<string, Shown[]>();

const Habit: React.FC<{ score: Habits['score'] }> = ({ score }) => score.tried < 10
  ? <p className="na-lab-note">Bit is still learning how you play. After some more changes of activity it will start to make suggestions.</p>
  : <p>Bit guesses what you do next right <b>{Math.round((score.right / score.tried) * 100)}%</b> of the time, out of {score.tried} guesses. Always naming your favourite activity would get {Math.round((score.naive / score.tried) * 100)}%. {score.right > score.naive ? 'It has learned your habits.' : 'It keeps quiet until it does better than that.'}</p>;

export const ChatPanel: React.FC<ChatPanelProps> = ({ mind, persona, portrait, situation, habits, onClose }) => {
  const view = useSyncExternalStore(mind.subscribe, mind.getSnapshot);
  const [tab, setTab] = useState<'talk' | 'memory'>('talk');
  const [turns, setTurns] = useState<Shown[]>(() => conversations.get(persona.id) ?? [{ from: 'companion', text: persona.opening }]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; mind.stop(); }; }, [mind]);
  useEffect(() => { if (mind.wanted) void mind.enable(); }, [mind]);
  useEffect(() => { conversations.set(persona.id, turns); end.current?.scrollIntoView({ block: 'nearest' }); }, [persona.id, turns]);

  const say = async (question: string): Promise<void> => {
    if (busy || view.status !== 'ready' || question.trim() === '') return;
    const before = turns.slice(1);
    setDraft('');
    setProblem('');
    setBusy(true);
    setTurns([...turns, { from: 'player', text: question.trim() }, { from: 'companion', text: '' }]);
    const answer = (last: Shown): void => { if (alive.current) setTurns((t) => [...t.slice(0, -1), last]); };
    try {
      const { text, fact, used } = await mind.talk(persona, situation(), before, question.trim(), (t) => answer({ from: 'companion', text: t }));
      answer({ from: 'companion', text: text || 'I have no words for that.', fact, used });
    } catch (err) {
      if (alive.current) {
        setTurns((t) => t.slice(0, -1));
        setProblem(err instanceof Error ? err.message : String(err));
      }
    }
    if (alive.current) setBusy(false);
  };

  const { model } = view;
  return (
    <ModalFrame onClose={onClose} panel="chat" label={`Talk to ${persona.name}`} className="na-forge">
      <main className="na-lab-body">
        <header><h3>{persona.name}</h3><CloseButton onClick={onClose} /></header>
        {persona.id === 'bit' && <Segments label="What to show" value={tab} options={[['talk', 'Talk'], ['memory', 'What Bit knows about you']]} onPick={setTab} />}

        {tab === 'memory' && (
          <>
            <Habit score={habits().score} />
            <div className="na-lab-row"><h4>Memories ({view.memories.length})</h4>{view.memories.length > 0 && <button className="na-chip" onClick={() => void mind.forgetAll()}>Forget everything</button>}</div>
            {view.memories.length === 0 && <p className="na-lab-note">Nothing yet. Train a model or visit a mine, and Bit will remember it.</p>}
            <ul className="na-chat-memories">
              {[...view.memories].reverse().slice(0, 60).map((m) => <li key={m.id}><span>{m.text}</span><small>{new Date(m.at).toLocaleDateString()}</small><button className="na-chip" aria-label={`Forget: ${m.text}`} onClick={() => void mind.forget([m.id])}>Forget</button></li>)}
            </ul>
          </>
        )}

        {tab === 'talk' && view.status !== 'ready' && (
          <section className="na-chat-gate">
            {portrait}
            <div>
              <h4>Give the companions a voice</h4>
              <p>They speak with a small language model that runs on your computer. Your conversations and what they remember stay in this browser.</p>
              {model && <p className="na-lab-note">{model.name} runs on your {model.device === 'webgpu' ? 'graphics card' : 'processor'}. The files come from {new URL(String((import.meta as { env?: Record<string, unknown> }).env?.VITE_MODEL_HOST || 'https://huggingface.co')).host}, once: about {model.megabytes + 23} MB. It is a very small model, so it makes mistakes.</p>}
              {view.status === 'loading'
                ? <div className="na-chat-progress" role="progressbar" aria-label="Getting the model" aria-valuenow={Math.round(view.progress * 100)}><i style={{ transform: `scaleX(${view.progress})` }} /><span>{view.progress > 0.98 ? 'Waking up…' : `${Math.round(view.progress * 100)}%`}</span></div>
                : <button className="na-button na-button--primary na-button--md" disabled={!model} onClick={() => void mind.enable()}>{mind.wanted ? 'Wake them up' : `Download ${model ? `${model.megabytes + 23} MB` : ''}`}</button>}
              {view.problem && <p role="alert" className="na-duel-warn">{view.problem}</p>}
            </div>
          </section>
        )}

        {tab === 'talk' && view.status === 'ready' && (
          <>
            <div className="na-chat-turns" role="log" aria-label="Conversation">
              {turns.map((t, i) => (
                <div key={i} className="na-chat-turn" data-from={t.from}>
                  {t.fact && <p className="na-chat-fact"><b>From the guide</b> {t.fact}</p>}
                  <p>{t.text || '…'}</p>
                  {t.used && t.used.length > 0 && <details><summary>What it was told</summary><ul>{t.used.map((u) => <li key={u}>{u}</li>)}</ul></details>}
                </div>
              ))}
              <div ref={end} />
            </div>
            {problem && <p role="alert" className="na-duel-warn">{problem}</p>}
            {turns.length < 3 && <div className="na-lab-row">{STARTERS.map((q) => <button key={q} className="na-chip" disabled={busy} onClick={() => void say(q)}>{q}</button>)}</div>}
            <form className="na-online-row" onSubmit={(e) => { e.preventDefault(); void say(draft); }}>
              <input className="na-lab-input" aria-label={`Say something to ${persona.name}`} placeholder="Ask something" value={draft} maxLength={240} autoComplete="off" onChange={(e) => setDraft(e.target.value)} />
              {busy
                ? <button type="button" className="na-button na-button--secondary na-button--md" onClick={() => mind.stop()}>Stop</button>
                : <button className="na-button na-button--primary na-button--md" disabled={draft.trim() === ''}>Say it</button>}
            </form>
          </>
        )}
      </main>
    </ModalFrame>
  );
};
