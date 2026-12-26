/** A duel against someone who is playing right now: the same eight lines, and both scores as they happen. */
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { CloseButton, ModalFrame } from '@na/ui/components/ModalFrame.js';
import { GuessGame, Takeaway } from '@na/ui/lab/GuessGame.js';
import type { GuessKit } from '@na/ui/lab/GuessGame.js';
import { DUEL_ROUNDS, corpusFingerprint, duelFits } from '@na/ui/lab/duelLink.js';
import type { DuelRound } from '@na/ui/lab/duelLink.js';
import type { LiveClient } from './liveClient.js';

export interface LiveDuelProps { live: LiveClient; loadKit: () => Promise<GuessKit>; makeRounds: (kit: GuessKit) => DuelRound[]; onClose: () => void }

export const LiveDuel: React.FC<LiveDuelProps> = ({ live, loadKit, makeRounds, onClose }) => {
  const { match, status } = useSyncExternalStore(live.subscribe, live.getSnapshot);
  const [kit, setKit] = React.useState<GuessKit | null>(null);
  const [problem, setProblem] = React.useState('');
  const dealt = useRef(false);
  useEffect(() => {
    loadKit().then(setKit, () => setProblem('The lines could not be downloaded. Check your connection.'));
    live.seek();
    return () => live.unseek();
  }, [live]);
  const waitsForMe = match.state === 'paired' && match.deals && !match.duel;
  useEffect(() => {
    if (!kit || !waitsForMe || dealt.current) return;
    dealt.current = true;
    live.deal(makeRounds(kit), corpusFingerprint(kit.unseen));
  }, [kit, waitsForMe]);

  const duel = match.state === 'paired' ? match.duel : null;
  const strange = duel && kit && !duelFits({ ...duel, hits: Array(DUEL_ROUNDS).fill(false) }, kit.unseen);
  return (
    <ModalFrame onClose={onClose} panel="live-duel" label="Live duel" className="na-forge">
      <main className="na-lab-body">
        <header><h3>{match.state === 'paired' ? `You against ${match.name}` : 'Live duel'}</h3><CloseButton onClick={onClose} /></header>
        {(problem || strange) && <p role="alert" className="na-duel-warn">{problem || 'Your opponent has a different version of the game.'}</p>}
        {status !== 'on' && <p role="status">Connecting…</p>}
        {match.state === 'waiting' && <p role="status">Waiting for someone else who wants to play. You can leave this open.</p>}
        {match.state === 'paired' && !duel && !match.gone && <p role="status">{match.name} is here. Dealing eight lines…</p>}
        {match.state === 'paired' && match.gone && <p role="status">{match.name} has left. You can finish the lines, or close this and look for someone else.</p>}
        {kit && duel && !strange && (
          <GuessGame
            kit={kit} duel={duel} live onPicked={(ok) => live.answered(ok)}
            ending={(you, them) => (
              <Takeaway>
                {match.state === 'paired' && duel.hits.length < DUEL_ROUNDS && !match.gone ? `You got ${you}. ${match.name} is still at line ${duel.hits.length + 1}.`
                  : you > them ? `You win, ${you} to ${them}.` : you < them ? `${duel.name} wins, ${them} to ${you}.` : `A draw: ${you} each, out of ${DUEL_ROUNDS}.`}
              </Takeaway>
            )}
          />
        )}
      </main>
    </ModalFrame>
  );
};
