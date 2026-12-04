/* Shared practice feedback. Adapted from utils/sounds.ts; no playback on load. */
(() => {
  'use strict';
  const key = 'geta5:learning-sounds';
  let enabled = true, context = null, generation = 0;
  const voices = new Set();
  const cues = Object.freeze({
    correct: [[523.25, .32, .09], [659.25, .32, .09]],
    incorrect: [[247, .25, .08]],
    check: [[660, .09, .045]],
    flip: [[510, .10, .035], [680, .10, .025]],
    next: [[780, .065, .035]]
  });
  try { enabled = localStorage.getItem(key) !== 'off'; } catch { /* In-memory fallback. */ }

  function updateControls() {
    document.querySelectorAll('[data-g5-sound-toggle]').forEach(button => {
      button.setAttribute('aria-pressed', String(enabled));
      button.title = `Turn sound effects ${enabled ? 'off' : 'on'}`;
      const slash = button.querySelector('[data-g5-sound-muted]');
      if (slash) slash.toggleAttribute('hidden', enabled);
    });
  }
  function stop() {
    generation += 1;
    for (const voice of [...voices]) {
      try { voice.oscillator.stop(); } catch { /* Already ended. */ }
      voice.release();
    }
  }
  function suspend() {
    stop();
    if (context?.state === 'running') void context.suspend().catch(() => {});
  }
  function setEnabled(value) {
    enabled = !!value;
    if (!enabled) suspend();
    try { localStorage.setItem(key, enabled ? 'on' : 'off'); } catch { /* Still usable locally. */ }
    updateControls();
    return enabled;
  }
  async function play(kind) {
    if (!enabled || document.hidden || !Object.hasOwn(cues, kind)) return false;
    stop();
    const request = generation;
    try {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      if (!AudioEngine) return false;
      if (!context || context.state === 'closed') context = new AudioEngine();
      if (context.state === 'suspended') await context.resume();
      if (!enabled || document.hidden || request !== generation || context.state !== 'running') return false;
      const start = context.currentTime;
      for (const [frequency, duration, peak] of cues[kind]) {
        const oscillator = context.createOscillator(), gain = context.createGain();
        const voice = {oscillator, release() {
          if (!voices.delete(voice)) return;
          oscillator.disconnect(); gain.disconnect();
        }};
        voices.add(voice);
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(.0001, start);
        gain.gain.linearRampToValueAtTime(peak, start + .01);
        gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
        oscillator.connect(gain); gain.connect(context.destination);
        oscillator.onended = voice.release;
        oscillator.start(start); oscillator.stop(start + duration);
      }
      return true;
    } catch { stop(); return false; }
  }
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-g5-sound-toggle]');
    if (!button || button.disabled) return;
    if (setEnabled(!enabled)) void play('check');
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('storage', event => {
    if (event.key !== key) return;
    enabled = event.newValue !== 'off';
    if (!enabled) suspend();
    updateControls();
  });
  updateControls();
  window.GetA5LearningSounds = Object.freeze({play, setEnabled, isEnabled: () => enabled});
})();
