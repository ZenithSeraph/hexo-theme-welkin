// Deterministic tests for the motion shared by the camera, glass and controls.
import assert from 'node:assert/strict';
import { advanceTravel, liftAt, turnAt, createMarkerHover, updateMarker, printStart, shelfPrintWeight } from '../source/assets/welkin/archive-motion.mjs';

const marker = () => ({ value: 0, velocity: 0 });
const travel = () => ({ value: 0, velocity: 0 });
function tick(state, opening, seconds) {
  let dt = seconds * .72;
  while (dt > 1e-6) {
    const step = Math.min(dt, 1 / 120);
    advanceTravel(state, opening, step, false);
    dt -= step;
  }
}

// Hold a pointer over several cells without running the animation loop.
// A cancelled dwell neither renders nor lights the next cell it crosses.
{
  let wakeups = 0, now = 0, scheduled = null;
  const clock = {
    setTimeout(run, delay) {
      assert.equal(scheduled, null);
      scheduled = { run, due: now + delay };
      return scheduled;
    },
    clearTimeout(timer) { assert.equal(timer, scheduled); scheduled = null; },
  };
  function advance(ms) {
    now += ms;
    if (scheduled && scheduled.due <= now) {
      const call = scheduled;
      scheduled = null;
      call.run();
    }
  }
  const hover = createMarkerHover(() => { wakeups++; }, clock);
  for (let row = 0; row < 15; row++) {
    hover.follow('0:' + row);
    advance(55);
  }
  hover.follow('');
  advance(500);
  assert.equal(hover.key, '');
  assert.equal(wakeups, 0);
  hover.follow('1:2');
  advance(120);
  hover.follow('1:2'); // micro-movement within a single file
  advance(24);
  assert.equal(wakeups, 0);
  advance(1);
  assert.equal(hover.key, '1:2');
  assert.equal(wakeups, 1);
  hover.follow('1:2');
  assert.equal(scheduled, null);
  hover.follow('1:3');
  assert.equal(hover.key, '');
  assert.equal(wakeups, 2);
  hover.follow('');
  advance(500);
  assert.equal(wakeups, 2);
}

const sample = [];
// An off-centre selection reuses the same texture slot. Both sides of the
// swap must be invisible, even when the reader changes direction there.
assert.equal(shelfPrintWeight(0), 1);
assert.equal(shelfPrintWeight(printStart), 0);
assert.equal(shelfPrintWeight(1), 0);
assert(shelfPrintWeight(printStart - .0001) < .00001);
for (const fps of [30, 60, 90, 120, 160]) {
  // A marker eases in on a dwell, and eases out on release.
  const tab = marker();
  const dt = 1 / fps;
  for (let i = 0; i < fps; i++) updateMarker(tab, true, false, dt, false);
  assert(Math.abs(tab.value - .76) < .001);
  for (let i = 0; i < fps; i++) {
    const from = tab.value;
    updateMarker(tab, false, false, dt, false);
    assert(tab.value <= from && tab.value >= 0);
    assert(from - tab.value < dt * 3.5);
  }
  assert.equal(tab.value, 0);

  // Retarget a partly raised clip without a one-frame jump, then release it.
  for (let i = 0; i < 4; i++) updateMarker(tab, true, false, dt, false);
  const velocity = tab.velocity;
  updateMarker(tab, false, true, .001, false);
  assert(velocity > 0 && tab.velocity >= .95 * velocity);
  for (let i = 0; i < fps; i++) {
    updateMarker(tab, false, false, dt, false);
    assert(tab.value >= 0 && tab.value <= 1);
  }
  assert.equal(tab.value, 0);

  const at = travel();
  for (let i = 0; i < 2 * fps; i++) {
    const prev = at.value;
    tick(at, true, dt);
    assert(at.value >= prev && at.value <= 1);
    assert(liftAt(at.value) >= turnAt(at.value));
    assert(turnAt(at.value) >= turnAt(prev));
    assert(shelfPrintWeight(turnAt(at.value)) <= shelfPrintWeight(turnAt(prev)));
    if (i + 1 === fps / 2) sample.push(at.value);
  }
  assert.equal(at.value, 1);
  for (let i = 0; i < 2 * fps; i++) {
    const prev = at.value;
    tick(at, false, dt);
    assert(at.value <= prev && at.value >= 0);
    assert(shelfPrintWeight(turnAt(at.value)) >= shelfPrintWeight(turnAt(prev)));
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
updateMarker(tab, true, true, .01, true);
assert.equal(tab.value, 1);
updateMarker(tab, false, false, .01, true);
assert.equal(tab.value, 0);
console.log('PASS archive motion: fast pass, dwell, release, interruption and reduced motion at 30–160 Hz.');
