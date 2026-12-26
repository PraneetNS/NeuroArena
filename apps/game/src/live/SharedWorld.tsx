/** Walking the world together: off until the player wants it, because others then see where they are. */
import React, { useSyncExternalStore } from 'react';
import type { LiveClient } from './liveClient.js';

export const SharedWorld: React.FC<{ live: LiveClient; onDuel: () => void }> = ({ live, onDuel }) => {
  const { status, name, others } = useSyncExternalStore(live.subscribe, live.getSnapshot);
  const on = status !== 'off';
  return (
    <section className="na-forge-anvil" aria-label="Shared world">
      <div>
        <h4>Shared world</h4>
        <span role="status">
          {status === 'off' && 'See other players walk by, and play against them. They see your name and where you are.'}
          {status === 'connecting' && 'Connecting…'}
          {status === 'on' && `You are here as ${name}, with ${others === 0 ? 'nobody else yet' : others === 1 ? 'one other player' : `${others} other players`}.`}
        </span>
      </div>
      <div className="na-lab-row">
        {status === 'on' && <button className="na-button na-button--primary na-button--md" onClick={onDuel}>Find an opponent</button>}
        <button className="na-button na-button--secondary na-button--md" aria-pressed={on} onClick={() => (on ? live.turnOff() : live.turnOn())}>{on ? 'Leave' : 'Join'}</button>
      </div>
    </section>
  );
};
