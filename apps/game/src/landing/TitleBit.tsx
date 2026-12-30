import { useState } from 'react';
import { LiveMascot } from '@na/ui/mascot/Mascot.js';
import { createMascot } from '@na/ui/mascot/mascotStore.js';

/** Bit waits on the title screen. Loaded after the page, so it never delays the first picture. */
export default function TitleBit() {
  const [store] = useState(() => createMascot());
  return <LiveMascot store={store} size={132} bubble="left" />;
}
