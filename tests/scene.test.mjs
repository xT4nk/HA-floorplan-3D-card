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
  const S = { setActive() {}, _free: P._free, _disposables: [], _ghosts: new Map(),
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

test('overview framing: the home fills the free area (95% of its tighter side), checked with the real camera', async () => {
  const { THREE } = await import('../dist/floorplan-scene.js');
  const cases = [[1400, 827, { right: 376 }, 1500, 700, false], [800, 500, null, 820, 760, false],
    [600, 900, { bottom: 300 }, 400, 1200, false], [1200, 700, null, 1500, 500, true]];
  for (const [W, H, inset, bw, bh, rotate] of cases) {
    const self = { model: { bbox: { w: bw, h: bh }, options: { floor_height: 10, wall_height: 130 } }, _w: W, _h: H,
      _inset: inset, _home: { theta: -0.62, phi: 0.92, ty: 30 }, opts: { autoRotate: rotate },
      camera: new THREE.PerspectiveCamera(46, W / H, 10, 20000) };
    const r = P._homeRadius.call(self), cam = self.camera;
    const fw = (W - ((inset && inset.left) || 0) - ((inset && inset.right) || 0)) / W;
    const fh = (H - ((inset && inset.top) || 0) - ((inset && inset.bottom) || 0)) / H;
    let worst = 0;
    for (const th of rotate ? [0, 0.7, 1.9, 3.3, -0.62] : [-0.62]) {
      cam.position.set(r * Math.sin(0.92) * Math.sin(th), 30 + r * Math.cos(0.92), r * Math.sin(0.92) * Math.cos(th));
      cam.lookAt(0, 30, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      let use = 0;
      for (const x of [-bw / 2, bw / 2]) for (const z of [-bh / 2, bh / 2]) for (const y of [0, 210]) {
        const v = new THREE.Vector3(x, y, z).project(cam);
        use = Math.max(use, Math.abs(v.x) / fw, Math.abs(v.y) / fh);
      }
      assert.ok(use <= (rotate ? 0.953 : 0.9501), `${W}x${H} θ=${th}: ${use}`);     // never outside the free area
      worst = Math.max(worst, use);
    }
    assert.ok(worst > 0.9, `${W}x${H}: only ${worst} of the free area used`);   // and not framed loosely
  }
});

test('wheel zoom follows the distance scrolled, not the number of events', () => {
  const canvas = { _ls: {}, addEventListener(t, f) { this._ls[t] = f; }, removeEventListener() {} };
  const S = Object.assign(Object.create(P), { canvas, _radius: 1000, opts: {}, _updateCamera() {}, invalidate() { this.n = (this.n || 0) + 1; },
    renderer: { shadowMap: {} } });
  S._bindPointer();
  clearTimeout(S._idleTimer);
  const wheel = (deltaY, deltaMode = 0) => canvas._ls.wheel({ deltaY, deltaMode, preventDefault() {} });
  for (let i = 0; i < 30; i++) wheel(2);                    // trackpad: 60 px in 30 small events
  assert.ok(S._radius > 1080 && S._radius < 1110, `trackpad: ${S._radius}`);
  S._radius = 1000; wheel(100);                             // one mouse notch
  assert.ok(S._radius > 1080 && S._radius < 1110, `notch: ${S._radius}`);
  S._radius = 1000; wheel(3, 1);                            // Firefox: three lines
  assert.ok(S._radius > 1080 && S._radius < 1110, `lines: ${S._radius}`);
  clearTimeout(S._idleTimer);
  // the context comes back after a standby: draw the plan again
  S.n = 0; canvas._ls.webglcontextrestored();
  assert.equal(S.n, 1);
  assert.equal(S.renderer.shadowMap.needsUpdate, true);
});
