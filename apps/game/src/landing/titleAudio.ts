import { getInterfaceSettings, subscribeInterfaceSettings } from '../interface/settings.js';

/** An original sustained three-voice pad for the title screen. Web Audio starts on the first gesture. */
export function titleAudio(): () => void {
  let context: AudioContext | undefined;
  let group: GainNode | undefined;
  const voices: OscillatorNode[] = [];
  const volume = () => {
    const preferences = getInterfaceSettings();
    return preferences.uiMuted ? 0 : .028 * preferences.uiVolume / 100;
  };
  const sync = () => {
    if (context && group) group.gain.setTargetAtTime(volume(), context.currentTime, .18);
  };
  const start = () => {
    if (context || !window.AudioContext) return;
    try {
      context = new AudioContext();
      group = context.createGain();
      group.gain.value = 0;
      group.connect(context.destination);
      for (const frequency of [130.81, 196, 293.66]) {
        const oscillator = context.createOscillator();
        oscillator.frequency.value = frequency;
        oscillator.connect(group);
        oscillator.start();
        voices.push(oscillator);
      }
      group.gain.linearRampToValueAtTime(volume(), context.currentTime + 1.1);
      void context.resume().catch(() => {});
    } catch { /* The title stays usable without audio. */ }
  };
  window.addEventListener('pointerdown', start, { once: true });
  window.addEventListener('keydown', start, { once: true });
  const unsubscribe = subscribeInterfaceSettings(sync);
  return () => {
    unsubscribe();
    window.removeEventListener('pointerdown', start);
    window.removeEventListener('keydown', start);
    if (!context || !group) return;
    const end = context.currentTime + .22;
    group.gain.cancelScheduledValues(context.currentTime);
    group.gain.setTargetAtTime(0, context.currentTime, .04);
    voices.forEach(voice => voice.stop(end));
    const audio = context;
    window.setTimeout(() => { void audio.close().catch(() => {}); }, 250);
  };
}
