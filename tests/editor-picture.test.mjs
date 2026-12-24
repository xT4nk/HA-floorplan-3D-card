// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { placePicture, movePicture, turnPicture, scalePicture, pictureToPlan, pictureCorners, lastPicture, keepPicture, forgetPicture, hasPicture } from '../dist/floorplan-editor-picture.js';

const near = (a, b, t = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < t, `${a} ≠ ${b}`));

test('a new picture: 10 metres on the longer side, or over the plan that is there', () => {
  const p = placePicture(2000, 1000); near([p.x, p.y, p.s], [0, 0, 0.5]); assert.equal(p.scaled, false);
  const q = placePicture(1000, 1000, { w: 800, h: 600, cx: 400, cy: 300 }); near(pictureToPlan(q, 500, 500), [400, 300]); assert.equal(q.s, 0.8);
});

test('the scale: the line becomes that long, its first end stays, a tilted photo is straightened', () => {
  const tilt = 4 * Math.PI / 180, p = movePicture(placePicture(1000, 800), [0, 0], 1, tilt);
  const wall = [[100, 100], [700, 100]], ends = wall.map(c => pictureToPlan(p, ...c)), q = scalePicture(p, ...ends, 420), after = wall.map(c => pictureToPlan(q, ...c));
  near(after[0], ends[0]); near(after[1], [ends[0][0] + 420, ends[0][1]]); near([q.a, q.s], [0, 0.7]); assert.equal(q.scaled, true);
  const up = [[100, 500], [100, 100]].map(c => pictureToPlan(p, ...c)), r = scalePicture(p, ...up, 300); near([r.a, r.s], [0, 0.75]);          // an upright wall, drawn from the bottom
});

test('a slanted wall sets the scale but does not turn the picture; nonsense is refused', () => {
  const p = placePicture(1000, 1000), q = scalePicture(p, [0, 0], [300, 300], 500); near([q.a, Math.hypot(300, 300) * q.s / p.s], [0, 500]);
  for (const bad of [[[0, 0], [0, 0], 100], [[0, 0], [100, 0], 0], [[0, 0], [100, 0], -5], [[0, 0], [100, 0], NaN], [[0, 0], [100, 0], 1e9]]) assert.equal(scalePicture(p, ...bad), null);
});

test('four quarters of a turn bring it back, around its middle', () => {
  let p = placePicture(1000, 600); const c = pictureCorners(p); p = turnPicture(p); near(pictureToPlan(p, 500, 300), [500, 300]); near(pictureCorners(p)[0], [800, -200]);
  for (let i = 0; i < 3; i++) p = turnPicture(p); pictureCorners(p).forEach((q, i) => near(q, c[i]));
});

test('it is remembered in the browser only, and damaged data is ignored', () => {
  assert.equal(lastPicture(), null); assert.equal(hasPicture(), false); keepPicture({ src: 'x' }, true);                 // no localStorage at all: nothing breaks
  const m = new Map(); globalThis.localStorage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); } };
  const p = { ...placePicture(100, 50), src: 'data:image/jpeg;base64,AA', on: false }; keepPicture(p, true);
  assert.deepEqual(lastPicture(), { ...p, on: true }); assert.equal(m.get('floorplan-3d-card-picture-place').includes('data:'), false);
  m.set('floorplan-3d-card-picture-place', '{"w":100}'); assert.equal(lastPicture(), null); m.set('floorplan-3d-card-picture-place', 'no'); assert.equal(lastPicture(), null);
  keepPicture(p, true); m.set('floorplan-3d-card-picture', 'https://example.org/x.png'); assert.equal(lastPicture(), null);      // only what was read here
  forgetPicture(); assert.equal(m.size, 0); delete globalThis.localStorage;
});
