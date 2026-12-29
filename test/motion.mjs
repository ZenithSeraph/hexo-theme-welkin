// Deterministic tests for the motion shared by the camera, glass and controls.
import assert from 'node:assert/strict';
import { advanceTravel, liftAt, turnAt, updateMarker } from '../source/assets/welkin/archive-motion.mjs';

const marker = () => ({ value: 0, velocity: 0, since: null });
const travel = () => ({ value: 0, velocity: 0 });
function tick(state, opening, seconds) {
  let dt = seconds * .72;
  while (dt > 1e-6) {
    const step = Math.min(dt, 1 / 120);
    advanceTravel(state, opening, step, false);
    dt -= step;
  }
}

const sample = [];
for (const fps of [30, 60, 90, 120, 160]) {
  // Markers have no visible tail on a sweep and ease away after a real stop.
  const tab = marker();
  const dt = 1 / fps;
  for (let i = 0; i < Math.ceil(.12 * fps); i++) {
    updateMarker(tab, true, false, i * 1000 / fps, dt, false);
    assert.equal(tab.value, 0);
  }
  updateMarker(tab, false, false, 135, dt, false);
  assert.equal(tab.since, null);
  for (let i = 0; i < fps; i++) updateMarker(tab, true, false, 200 + i * 1000 / fps, dt, false);
  assert(Math.abs(tab.value - .76) < .001);
  for (let i = 0; i < fps; i++) {
    const from = tab.value;
    updateMarker(tab, false, false, 1200 + i * 1000 / fps, dt, false);
    assert(tab.value <= from && tab.value >= 0);
    assert(from - tab.value < dt * 3.5);
  }
  assert.equal(tab.value, 0);

  const at = travel();
  for (let i = 0; i < 2 * fps; i++) {
    const prev = at.value;
    tick(at, true, dt);
    assert(at.value >= prev && at.value <= 1);
    assert(liftAt(at.value) >= turnAt(at.value));
    if (i + 1 === fps / 2) sample.push(at.value);
  }
  assert.equal(at.value, 1);
  for (let i = 0; i < 2 * fps; i++) {
    const prev = at.value;
    tick(at, false, dt);
    assert(at.value <= prev && at.value >= 0);
  }
  assert.equal(at.value, 0);
}
assert(Math.max(...sample) - Math.min(...sample) < .012);

const interrupted = travel();
tick(interrupted, true, .49);
const speed = interrupted.velocity;
tick(interrupted, false, .001);
assert(speed > 0 && interrupted.velocity > .96 * speed);
tick(interrupted, false, .18);
assert(interrupted.velocity < 0);
tick(interrupted, true, .001);
assert(interrupted.velocity < 0);
tick(interrupted, true, 2);
assert.equal(interrupted.value, 1);
advanceTravel(interrupted, false, .001, true);
assert.deepEqual(interrupted, travel());
advanceTravel(interrupted, true, .001, true);
assert.equal(interrupted.value, 1);
const tab = marker();
updateMarker(tab, true, true, 0, .01, true);
assert.equal(tab.value, 1);
updateMarker(tab, false, false, 1, .01, true);
assert.equal(tab.value, 0);
console.log('PASS archive motion: fast pass, dwell, release, interruption and reduced motion at 30–160 Hz.');
