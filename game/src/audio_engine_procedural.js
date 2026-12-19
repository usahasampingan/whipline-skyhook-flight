// WHIPLINE procedural audio: WebAudio engine hum, wind rush, latch clank,
// Mach Surge sweep and wake-stall flutter. No audio files; the context is
// created on the first user gesture, as browsers require.
export function createAudioEngine() {
  let ctx = null, engineOsc = null, engineGain = null, windGain = null, windFilter = null;
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 640;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    // Wind: looping filtered noise.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const white = Math.random() * 2 - 1; last = (last + 0.04 * white) / 1.04; data[i] = last * 3.2; }
    const wind = ctx.createBufferSource();
    wind.buffer = buffer; wind.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 520; windFilter.Q.value = 0.7;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    wind.connect(windFilter).connect(windGain).connect(ctx.destination);
    wind.start();
    return true;
  }
  function blip(freqFrom, freqTo, seconds, type, gainPeak) {
    if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), ctx.currentTime + seconds);
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + seconds);
    osc.connect(gain).connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + seconds + 0.02);
  }
  return {
    unlock() { ensure(); },
    update(speedKt, throttle, gLoad) {
      if (!ctx) return;
      const t = ctx.currentTime;
      engineOsc.frequency.setTargetAtTime(52 + throttle * 88 + speedKt * 0.12, t, 0.08);
      engineGain.gain.setTargetAtTime(0.016 + throttle * 0.05, t, 0.1);
      windFilter.frequency.setTargetAtTime(320 + speedKt * 3.4 + gLoad * 60, t, 0.1);
      windGain.gain.setTargetAtTime(Math.min(0.16, speedKt / 2600), t, 0.12);
    },
    event(name) {
      if (!ctx) return;
      if (name === 'latch') { blip(1180, 720, 0.14, 'square', 0.12); blip(240, 180, 0.2, 'triangle', 0.16); }
      else if (name === 'mach-surge') blip(220, 1560, 0.55, 'sawtooth', 0.14);
      else if (name === 'release') blip(520, 980, 0.28, 'triangle', 0.1);
      else if (name === 'cable-snap') blip(1900, 240, 0.4, 'square', 0.18);
      else if (name === 'wake-stall') blip(420, 150, 0.5, 'sine', 0.16);
      else if (name === 'landed') blip(392, 784, 0.6, 'triangle', 0.14);
      else if (name === 'ground-strike' || name === 'crashed') blip(140, 46, 0.7, 'sawtooth', 0.2);
      else if (name === 'latch-miss') blip(300, 210, 0.16, 'sine', 0.07);
    },
  };
}
