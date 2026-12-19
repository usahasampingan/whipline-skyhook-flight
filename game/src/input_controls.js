// WHIPLINE controls: keyboard + mouse flight. Arrows/WASD pitch and bank,
// Shift/Ctrl or the wheel work the throttle, Space or click latches and
// releases the skyhook, mouse position steers gently toward the cursor.
export function createInputControls(canvas, callbacks) {
  const keys = new Set();
  const mouse = { x: 0.5, y: 0.5, down: false, active: false };
  let latchQueued = false;

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (k === ' ' && !keys.has(' ')) latchQueued = true;
    keys.add(k);
    callbacks.onKey && callbacks.onKey(k);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) / rect.width;
    mouse.y = (e.clientY - rect.top) / rect.height;
    mouse.active = true;
    callbacks.onPointer && callbacks.onPointer(mouse.x, mouse.y, false);
  });
  canvas.addEventListener('pointerdown', (e) => {
    mouse.down = true;
    const rect = canvas.getBoundingClientRect();
    callbacks.onPointer && callbacks.onPointer(
      (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, true);
    latchQueued = true;
  });
  window.addEventListener('pointerup', () => { mouse.down = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    callbacks.onWheel && callbacks.onWheel(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  // Sampled once per physics step by the main loop.
  return {
    sample(state) {
      const input = { pitch: 0, roll: 0, throttleDelta: 0, latch: false, release: false };
      if (keys.has('w') || keys.has('arrowup')) input.pitch += 1;
      if (keys.has('s') || keys.has('arrowdown')) input.pitch -= 1;
      if (keys.has('a') || keys.has('arrowleft')) input.roll -= 1;
      if (keys.has('d') || keys.has('arrowright')) input.roll += 1;
      if (keys.has('shift')) input.throttleDelta += 1;
      if (keys.has('control')) input.throttleDelta -= 1;
      if (mouse.active && input.pitch === 0 && input.roll === 0) {
        input.roll = Math.max(-1, Math.min(1, (mouse.x - 0.5) * 2.4));
        input.pitch = Math.max(-1, Math.min(1, (0.5 - mouse.y) * 2.0));
      }
      if (latchQueued) {
        latchQueued = false;
        if (state.latched) input.release = true; else input.latch = true;
      }
      return input;
    },
    queueLatchToggle() { latchQueued = true; },
  };
}
