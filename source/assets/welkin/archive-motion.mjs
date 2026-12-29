// One reversible travel coordinate drives the lift, the lens and the page.
// All rates are per second and independent of the display refresh rate.
export function spring(state, target, rate, dt, instant = false) {
  if (instant) { state.value = target; state.velocity = 0; return false; }
  const offset = state.value - target;
  const exponential = Math.exp(-rate * dt);
  const step = (state.velocity + rate * offset) * dt;
  state.value = target + (offset + step) * exponential;
  state.velocity = (state.velocity - rate * step) * exponential;
  if (Math.abs(state.value - target) < .00035 && Math.abs(state.velocity) < .004) {
    state.value = target;
    state.velocity = 0;
    return false;
  }
  return true;
}

export function advanceTravel(state, opening, step, reduced) {
  const end = opening ? 1 : 0;
  // Limit the displacement seen by the spring. It accelerates into a steady
  // glide, then brakes before the endpoint. A reversal carries its velocity.
  const target = reduced ? end : state.value + Math.max(-.245, Math.min(.245, end - state.value));
  return spring(state, target, 12, step, reduced);
}

export const liftAt = t => t * (2 - t);
export const turnAt = t => t * t * (1.85 - .85 * t);

// A passing pointer should not wake the renderer. Wait on one cancellable
// timer, even on high-refresh displays, then animate only the local marker.
export function createMarkerHover(wake, clock = globalThis) {
  let pending = '';
  let shown = '';
  let timer = null;
  return {
    get key() { return shown; },
    follow(key) {
      if (key === pending) return;
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
      pending = key;
      if (shown) {
        shown = '';
        wake();
      }
      if (!key) return;
      timer = clock.setTimeout(() => {
        timer = null;
        shown = key;
        wake();
      }, 145);
    },
  };
}

export function updateMarker(marker, hovered, active, dt, reduced) {
  const target = active ? 1 : hovered ? .76 : 0;
  return spring(marker, target, target ? 16 : 12, dt, reduced);
}
