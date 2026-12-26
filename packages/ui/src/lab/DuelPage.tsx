/**
 * A friend's challenge, played straight from the title screen. It needs the tokenizer, the lines
 * and one small model, but not the 3D world, so it starts quickly on any computer.
 */
import React, { useEffect, useState } from 'react';
import { TinyGPT, loadElderPebbleCheckpoint, loadShippedBrowserAssets } from '@na/ml-core';
import { GuessGame, GuessKit, Takeaway } from './GuessGame.js';
import { DUEL_ROUNDS, Duel, duelFits } from './duelLink.js';

const DuelPage: React.FC<{ duel: Duel; onEnterWorld: () => void; onClose: () => void }> = ({ duel, onEnterWorld, onClose }) => {
  const [kit, setKit] = useState<GuessKit | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let current = true;
    Promise.all([loadShippedBrowserAssets(), loadElderPebbleCheckpoint()]).then(([{ tokenizer, valTokens }, { manifest, weights }]) => {
      if (!current) return;
      if (!duelFits(duel, valTokens)) {
        setProblem('This challenge was made with a different version of the game, so its lines are not here any more. Ask for a new link.');
        return;
      }
      const model = new TinyGPT(manifest.config, 1);
      model.params.set(weights);
      setKit({ bpe: tokenizer, unseen: valTokens, model, modelName: 'Pebble' });
    }).catch(() => current && setProblem('The challenge could not be downloaded. Check your connection and open the link again.'));
    return () => { current = false; };
  }, [duel]);

  return (
    <div className="na-duel-page">
      <main className="na-lab-body">
        <header>
          <h1>{duel.name} challenges you</h1>
          <button className="na-button na-button--ghost na-button--sm" onClick={onClose}>Leave</button>
        </header>
        <p>Eight lines from plays, each with one word hidden. Guess it, and see whether you know language better than {duel.name}. Pebble, a small language model, shows what it would have said.</p>
        {problem && <p role="alert">{problem}</p>}
        {!problem && !kit && <p role="status">Fetching the lines…</p>}
        {kit && (
          <GuessGame
            kit={kit} duel={duel}
            ending={(you, them) => (
              <Takeaway>
                {you > them ? `You win, ${you} to ${them}.` : you < them ? `${duel.name} wins, ${them} to ${you}.` : `A draw: ${you} each, out of ${DUEL_ROUNDS}.`}{' '}
                Guessing the next word is all a language model ever does. In NeuroArena you collect the pages and train one yourself.
              </Takeaway>
            )}
          />
        )}
        <footer><button className="na-button na-button--secondary na-button--md" onClick={onEnterWorld}>Enter the world and train your own</button></footer>
      </main>
    </div>
  );
};
export default DuelPage;
