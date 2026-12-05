// node --test tests/ — parts of the 3D scene that need no WebGL: methods called on a stand-in `this`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from './helpers/dom.mjs';

install();
const { FloorplanScene } = await import('../dist/floorplan-scene.js');
const P = FloorplanScene.prototype;

function fakeScene() {
  const ghosts = new Map();
  const mat = name => ({ name, clone() { return { name: name + ':ghost', dispose() {} }; } });
  return { openings: { w: { glass: { material: null, userData: {} } } }, _ghosts: ghosts,
    glassMat: mat('glass'), glassOpenMat: mat('open'), invalidate() {}, _ghostOf: P._ghostOf };
}

test('open window while another room is in focus: the amber glass comes back with the overview', () => {
  const S = fakeScene(), g = S.openings.w.glass;
  P.setOpenAlert.call(S, 'w', false);
  assert.equal(g.material, S.glassMat);
  g.userData._mat = g.material; g.material = P._ghostOf.call(S, g.material);    // ghosted, as _applyFocus does
  P.setOpenAlert.call(S, 'w', true);
  assert.equal(g.userData._mat, S.glassOpenMat);                                // restored by the overview
  assert.equal(g.material.name, 'open:ghost');                                  // still a ghost meanwhile
});

test('dispose gives the WebGL context back at once', () => {
  const done = [];
  const S = { setActive() {}, _disposables: [], _ghosts: new Map(),
    sun: { shadow: { map: { dispose: () => done.push('shadow') } } },
    renderer: { dispose: () => done.push('renderer'), forceContextLoss: () => done.push('context') } };
  P.dispose.call(S);
  assert.deepEqual(done, ['shadow', 'renderer', 'context']);
});

test('theme change: the ghosted rooms get ghosts in the new colours', () => {
  let color = 'dark', disposed = 0;
  const wall = { clone: () => ({ color, dispose: () => disposed++ }) };
  const S = { _ghosts: new Map(), _ghostOf: P._ghostOf };
  const ghosted = { material: null, userData: { _mat: wall } }, plain = { material: wall, userData: {} };
  S._tagged = [ghosted, plain];
  ghosted.material = P._ghostOf.call(S, wall);
  assert.equal(ghosted.material.color, 'dark');
  color = 'light';                                    // setTheme changed the material
  P._refreshGhosts.call(S);
  assert.equal(ghosted.material.color, 'light');
  assert.equal(ghosted.material.transparent, true);
  assert.equal(plain.material, wall);
  assert.equal(disposed, 1);
});
