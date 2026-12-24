// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlanModel, asRect, isValid, overlap, shiftEdge, tidy, sharedFloor, snapMove, snapWall, snapLines, snapValue, hitTest, edge, wallRuns, nearestRun, snapOpening, hitOpening, nearer, hitSpot, insideRoom, onWall, snapCorner, snapSize } from '../dist/floorplan-editor-model.js';
import { normalizeConfig, buildPlan, polygonArea, pointInPolygon, floorArea } from '../dist/floorplan-geometry.js';
import { DEMO_PLAN } from '../dist/floorplan-demo.js';

const copy = v => JSON.parse(JSON.stringify(v));
const demo = () => new PlanModel({ type: 'custom:floorplan-3d-card', height: '520px', ...copy(DEMO_PLAN) });
const two = () => new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }, { id: 'b', rect: [300, 0, 200, 300] }] });
const total = m => m.rooms.reduce((s, r) => s + Math.abs(polygonArea(r.pts)), 0);
const draws = m => buildPlan(normalizeConfig(m.toConfig()));
const wallAt = (m, key, axis, c) => m.room(key).pts.findIndex((p, i) => { const q = m.room(key).pts[(i + 1) % m.room(key).pts.length]; return p[axis] === c && q[axis] === c; });

test('a plan opened and closed without changes is the same plan, key by key', () => {
  const cfg = { type: 'x', theme: 'sun', rooms: [{ name: 'A', rect: [0, 0, 300.5, 300], zzz: { a: [1] }, area: 'k' }, { points: [[300.5, 0], [500, 0], [500, 300], [300.5, 300], [300.5, 0]], id: 7 }],
    unknown: { deep: [1, { b: 2 }] }, openings: [{ from: [300.5, 40], type: 'opening', to: [300.5, 120], note: 'x' }], wall_height: 120 };
  const m = new PlanModel(cfg);
  assert.equal(JSON.stringify(m.toConfig()), JSON.stringify(cfg));
  assert.equal(JSON.stringify(demo().toConfig()), JSON.stringify({ type: 'custom:floorplan-3d-card', height: '520px', ...DEMO_PLAN }));
  assert.equal(m.changed, false);
});

test('undoing everything gives back the same plan', () => {
  const m = demo(), first = JSON.stringify(m.toConfig());
  m.step(() => m.moveWall('living', wallAt(m, 'living', 0, 520), 40));
  m.step(() => m.setProp('kitchen', 'name', 'Cooking'));
  m.step(() => m.remove('office'));
  assert.notEqual(JSON.stringify(m.toConfig()), first);
  while (m.undo());
  assert.equal(JSON.stringify(m.toConfig()), first);
  while (m.redo());
  assert.equal(m.rooms.some(r => r.key === 'office'), false);
});

test('moving a shared wall moves both rooms: no gap, no overlap, same total floor', () => {
  for (const by of [60, -60]) {
    const m = two(), t = total(m);
    assert.ok(m.moveWall('a', 1, by));                                  // wall 1 of a rect is the right one; its normal points left
    assert.deepEqual(m.toConfig().rooms.map(r => r.rect), [[0, 0, 300 - by, 300], [300 - by, 0, 200 + by, 300]]);
    assert.equal(total(m), t);
    assert.deepEqual(m.overlaps(), []);
  }
});

test('not linked: only that room moves', () => {
  const m = two();
  assert.ok(m.moveWall('a', 1, 50, false));
  assert.deepEqual(m.toConfig().rooms.map(r => r.rect), [[0, 0, 250, 300], [300, 0, 200, 300]]);
});

test('a longer neighbour gets a step, and the floor stays the same', () => {
  const cfg = { rooms: [{ id: 'long', rect: [0, 0, 600, 100] }, { id: 'l', rect: [0, 100, 200, 300] }, { id: 'c', rect: [200, 100, 200, 300] }, { id: 'r', rect: [400, 100, 200, 300] }] };
  for (const by of [40, -40]) for (const key of ['l', 'c', 'r']) {
    const m = new PlanModel(copy(cfg)), t = total(m);
    assert.ok(m.moveWall(key, 0, by), `${key} ${by}`);                  // its top wall
    assert.equal(total(m), t);
    assert.deepEqual(m.overlaps(), []);
    assert.equal(tidy(m.room('long').pts, true).length, key === 'c' ? 8 : 6);
    for (const o of ['l', 'c', 'r']) if (o !== key) assert.deepEqual(m.room(o).pts, new PlanModel(copy(cfg)).room(o).pts);
    draws(m);
  }
});

test('moving the wall of the long room moves every room along it', () => {
  const m = new PlanModel({ rooms: [{ id: 'long', rect: [0, 0, 600, 100] }, { id: 'l', rect: [0, 100, 200, 300] }, { id: 'r', rect: [200, 100, 400, 300] }] });
  assert.ok(m.moveWall('long', 2, 30));                                 // bottom wall, normal points up
  assert.deepEqual(m.toConfig().rooms.map(r => r.rect), [[0, 0, 600, 70], [0, 70, 200, 330], [200, 70, 400, 330]]);
});

test('every wall of the demo can be moved both ways and the card still draws it', () => {
  let moved = 0;
  for (const r of demo().rooms) for (let i = 0; i < r.pts.length; i++) for (const by of [15, -15, 35, -35]) {
    const m = demo(), t = total(m), walls = m.rooms.filter(q => q.raw.walls !== false).length;
    if (!m.moveWall(r.key, i, by)) continue;
    moved++;
    assert.deepEqual(m.loose(), [], `${r.key} wall ${i} by ${by}: openings follow`);
    assert.deepEqual(m.overlaps(), [], `${r.key} wall ${i} by ${by}: overlap`);
    draws(m);
    assert.ok(walls && t > 0);
  }
  assert.ok(moved > 100, `${moved} moves`);
});

test('openings follow the wall they are on, and only those', () => {
  const m = demo(), before = m.toConfig().openings;
  assert.ok(m.moveWall('living', wallAt(m, 'living', 0, 520), -40));    // living ↔ kitchen and hall: 520 → 560
  const after = m.toConfig().openings, dx = i => (after[i].from ? after[i].from[0] - before[i].from[0] : after[i].at[0] - before[i].at[0]);
  assert.deepEqual([dx(0), dx(1)], [40, 40]);                           // open kitchen, living ↔ hall
  assert.deepEqual(after.slice(2), before.slice(2));
  assert.deepEqual(m.loose(), []);
});

test('a wall moved alone leaves the shared door on the other wall; a balcony holds no windows', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }, { id: 'b', rect: [300, 0, 200, 300] }, { id: 't', rect: [-100, 0, 100, 300], walls: false }],
    openings: [{ at: [300, 150] }, { type: 'window', at: [0, 150] }] });
  assert.ok(m.moveWall('a', 1, 40, false));
  assert.deepEqual(m.toConfig().openings[0].at, [300, 150]);
  assert.ok(m.moveWall('t', 1, 20, false));                             // the terrace alone: the window stays on a's wall
  assert.deepEqual(m.toConfig().openings[1].at, [0, 150]);
  assert.ok(m.moveWall('a', 3, -20));                                   // left wall of a (normal points right): the window follows
  assert.deepEqual(m.toConfig().openings[1].at, [-20, 150]);
  assert.deepEqual(m.loose(), []);
});

test('a room never folds on itself or disappears', () => {
  const m = two(), s = JSON.stringify(m.toConfig());
  assert.equal(m.moveWall('a', 1, 299), false);
  assert.equal(m.moveWall('a', 1, 400), false);
  assert.equal(m.moveWall('a', 1, -400), false);                        // would swallow b
  assert.equal(JSON.stringify(m.toConfig()), s);
});

test('a drag is one step, and a refused frame keeps the last good one', () => {
  const m = two(); m.begin();
  for (const by of [-10, -50, -80]) assert.ok(m.drag(() => m.moveWall('a', 1, by)));
  assert.equal(m.drag(() => m.moveWall('a', 1, -500)), false);
  assert.ok(m.end());
  assert.deepEqual(m.toConfig().rooms[0].rect, [0, 0, 380, 300]);
  assert.ok(m.undo()); assert.equal(m.canUndo, false);
  assert.deepEqual(m.toConfig().rooms[0].rect, [0, 0, 300, 300]);
});

test('dragging a corner of a rectangle keeps it a rectangle, with its neighbours', () => {
  const m = two();
  assert.ok(m.moveCorner('a', 2, 50, 40));                              // bottom right
  assert.deepEqual(m.room('a').pts, [[0, 0], [350, 0], [350, 340], [0, 340]]);
  assert.deepEqual(m.toConfig().rooms[1].rect, [350, 0, 150, 300]);
  assert.deepEqual(m.overlaps(), []);
});

test('a free corner makes a slanted wall; the neighbour with that corner and the window follow', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }, { id: 'b', rect: [300, 0, 200, 300] }], openings: [{ type: 'window', at: [400, 0], width: 80 }] });
  assert.ok(m.moveCorner('b', 1, 0, -100, { free: true }));             // top right of b goes up
  assert.deepEqual(m.toConfig().rooms[1].points[1], [500, -100]);
  assert.deepEqual(m.loose(), []);
  assert.ok(m.moveCorner('a', 1, -20, 30, { free: true }));
  assert.deepEqual(m.room('b').pts[0], [280, 30]);
  assert.deepEqual(m.loose(), []);
  draws(m);
});

test('splitting a wall and moving one half makes an L-shaped room', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 400, 300] }] });
  assert.equal(m.splitWall('a', 0), 1);
  assert.deepEqual(m.toConfig().rooms[0].rect, [0, 0, 400, 300]);       // a split alone does not change the shape
  assert.ok(m.moveWall('a', 1, 100));                                   // the right half goes down
  assert.deepEqual(m.toConfig().rooms[0].points, [[0, 0], [200, 0], [200, 100], [400, 100], [400, 300], [0, 300]]);
  draws(m);
  const k = m.room('a').pts.findIndex(p => p[0] === 200 && p[1] === 0);
  assert.ok(m.removeCorner('a', k));
});

test('typed lengths: the wall becomes that long and the next one moves', () => {
  const m = two();
  assert.ok(m.setWallLength('a', 0, 345.5));
  assert.deepEqual(m.toConfig().rooms.map(r => r.rect), [[0, 0, 345.5, 300], [345.5, 0, 154.5, 300]]);
  for (let i = 0; i < 4; i++) { const n = two(); assert.ok(n.setWallLength('a', i, 250)); assert.ok(Math.abs(edge(n.room('a').pts, i).L - 250) < 0.11, `wall ${i}`); }
  assert.equal(m.setWallLength('a', 0, 345.5), false);
  assert.equal(m.setWallLength('a', 0, -5), false);
});

test('new rooms: readable ids, no clash, nothing extra in the YAML', () => {
  const m = new PlanModel({ type: 'x' });
  assert.equal(m.problem(), 'Draw at least one room');
  const a = m.addRoom(0, 0, 300, 300), b = m.addRoom(300, 0, 200, 300);
  m.setProp(a, 'name', 'Caffè & Sala'); m.setProp(b, 'name', 'Caffè & Sala'); m.setProp(b, 'area', 'kitchen');
  assert.deepEqual(m.toConfig(), { type: 'x', rooms: [{ id: 'caffe_sala', name: 'Caffè & Sala', floor: 'wood', rect: [0, 0, 300, 300] },
    { id: 'caffe_sala_2', name: 'Caffè & Sala', floor: 'wood', area: 'kitchen', rect: [300, 0, 200, 300] }] });
  assert.equal(m.addRoom(0, 0, 10, 10), null);
  assert.equal(m.problem(), null);
});

test('deleting a room takes its own openings and every reference to it', () => {
  const m = demo();
  const gone = m.remove('living');
  assert.equal(gone, 3);                                                // balcony door, two windows (its other doors are on other rooms too)
  assert.equal(m.toConfig().rooms.find(r => r.id === 'balcony').part_of, undefined);
  assert.deepEqual(m.loose(), []);
  draws(m);
});

test('rooms named by others keep their id when the order or the area changes', () => {
  const m = new PlanModel({ rooms: [{ id: 'z', rect: [900, 0, 100, 100] }, { rect: [0, 0, 300, 300] }, { area: 'terrace', rect: [300, 0, 100, 300], part_of: 'room_2', walls: false }] });
  m.remove('z');
  const c = m.toConfig();
  assert.deepEqual([c.rooms[0].id, c.rooms[1].part_of], ['room_2', 'room_2']);
  normalizeConfig(c);
});

test('moving a room carries its lamps, climate and own openings; shared doors stay', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }, { id: 'b', rect: [300, 0, 200, 300], label: [400, 100], lights: ['light.x', { entity: 'light.y', at: [350, 50] }], climate: { entity: 'climate.z', at: [490, 20] } }],
    openings: [{ at: [300, 150] }, { type: 'window', from: [500, 50], to: [500, 150] }] });
  assert.ok(m.moveRoom('b', 100, 20));
  const c = m.toConfig(), b = c.rooms[1];
  assert.deepEqual([b.rect, b.label, b.lights, b.climate.at], [[400, 20, 200, 300], [500, 120], ['light.x', { entity: 'light.y', at: [450, 70] }], [590, 40]]);
  assert.deepEqual(c.openings, [{ at: [300, 150] }, { type: 'window', from: [600, 70], to: [600, 170] }]);
});

test('openings on no wall are found and can be dropped', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }], openings: [{ at: [150, 0] }, { at: [150, 150] }] });
  assert.deepEqual(m.loose(), [1]);
  assert.match(m.problem(), /not on any room edge/);
  assert.equal(m.dropLoose(), 1);
  assert.equal(m.problem(), null);
});

test('copy of a room: beside it, without its area and devices', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', name: 'A', area: 'k', rect: [0, 0, 300, 200], floor: 'tile', lights: ['light.x'] }] });
  m.duplicate('a');
  assert.deepEqual(m.toConfig().rooms[1], { id: 'a_2', name: 'A 2', rect: [300, 0, 300, 200], floor: 'tile' });
});

test('overlap: touching is fine, sharing floor is not', () => {
  const R = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  assert.equal(overlap(R(0, 0, 300, 300), R(300, 0, 200, 300)), false);
  assert.equal(overlap(R(0, 0, 300, 300), R(280, 0, 200, 300)), true);
  assert.equal(overlap(R(0, 0, 300, 300), R(100, 100, 50, 50)), true);
  assert.equal(overlap(R(0, 0, 300, 100), R(100, -100, 50, 300)), true);
  assert.equal(sharedFloor(R(0, 0, 300, 300), R(280, 10, 200, 100)), 2000);
  assert.ok(Math.abs(sharedFloor([[0, 0], [200, 0], [0, 200]], R(0, 0, 100, 200)) - 15000) < 1);
  assert.equal(overlap([[0, 0], [400, 0], [400, 100], [100, 100], [100, 400], [0, 400]], R(100, 100, 300, 300)), false);
});

test('helpers: rectangles, validity, sliding along slanted walls', () => {
  assert.deepEqual(asRect([[10, 0], [10, 50], [0, 50], [0, 0]]), [0, 0, 10, 50]);
  assert.equal(asRect([[0, 0], [10, 10], [10, 0], [0, 10]]), null);
  assert.equal(isValid([[0, 0], [300, 300], [300, 0], [0, 300]]), false);
  assert.deepEqual(shiftEdge([[0, 0], [300, 0], [200, 200], [0, 200]], 2, [0, 100]), [[0, 0], [300, 0], [150, 300], [0, 300]]);
});

test('snapping: the lines of other rooms win over the grid', () => {
  assert.deepEqual(snapValue(303, [300], 8, 10), { v: 300, hit: 300 });
  assert.deepEqual(snapValue(317, [300], 8, 10), { v: 320, hit: null });
  const m = two(), L = snapLines(m.rooms, 'b');
  assert.deepEqual(L, { xs: [0, 300], ys: [0, 300] });
  assert.deepEqual(snapMove(m.room('b').pts, 5, -4, L, 8, 10), { dx: 0, dy: 0, gx: 300, gy: 0 });
  assert.deepEqual(snapMove(m.room('b').pts, 57, 33, L, 8, 10), { dx: 60, dy: 30, gx: null, gy: null });
  assert.equal(snapWall(m.room('b').pts, 1, -43, { xs: [540], ys: [] }, 8, 10).by, -40);   // right wall, normal points left: 500 → 540
});

test('what a tap means: corner, wall, room, nothing', () => {
  const m = two(), t = (x, y, sel) => { const h = hitTest(m.rooms, x, y, sel, 12, 8); return h && `${h.kind}:${h.key}:${h.i ?? ''}`; };
  assert.equal(t(298, 2, 'a'), 'corner:a:1');
  assert.equal(t(150, 5, 'a'), 'wall:a:0');
  assert.equal(t(150, 5, null), 'room:a:');
  assert.equal(t(400, 150, 'a'), 'room:b:');
  assert.equal(t(900, 0, 'a'), null);
});

test('hundreds of random edits never break the plan', () => {
  let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let done = 0, refused = 0;
  for (let run = 0; run < 12; run++) {
    const m = demo(), first = JSON.stringify(m.toConfig());
    for (let k = 0; k < 60; k++) {
      const r = m.rooms[rnd(m.rooms.length)], i = rnd(r.pts.length), by = (rnd(17) - 8) * 10;
      const ok = m.step(() => [() => m.moveWall(r.key, i, by), () => m.moveCorner(r.key, i, by, (rnd(17) - 8) * 10),
        () => m.setWallLength(r.key, i, 80 + rnd(500)), () => m.splitWall(r.key, i) >= 0][rnd(4)]());
      ok ? done++ : refused++;
      for (const q of m.rooms) assert.ok(isValid(q.pts), `run ${run} step ${k}: ${q.key} ${JSON.stringify(q.pts)}`);
      assert.deepEqual(m.overlaps(), [], `run ${run} step ${k}: linked walls never overlap`);
    }
    m.dropLoose();
    assert.equal(m.problem(), null, `run ${run}`);
    const again = new PlanModel(m.toConfig());
    assert.equal(JSON.stringify(again.toConfig()), JSON.stringify(m.toConfig()));
    while (m.undo());
    assert.equal(JSON.stringify(m.toConfig()), first);
  }
  assert.ok(done > 200, `${done} done, ${refused} refused`);
});

// ---------------------------------------------------------------- doors and windows
const room = (id, ...rect) => ({ id, rect });

test('wall runs join the walls of different rooms and know the corners; a balcony has none', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 300, 300), room('b', 300, 0, 200, 300), room('c', 0, 300, 500, 100), { ...room('t', -100, 0, 100, 300), walls: false }, room('far', 700, 0, 100, 300)] });
  const top = wallRuns(m.rooms).filter(u => u.d[0] === 1 && Math.abs(u.c) < 1e-9);
  assert.deepEqual(top.map(u => [u.t0, u.t1, u.corners, u.rooms]), [[0, 500, [0, 300, 500], ['a', 'b']], [700, 800, [700, 800], ['far']]]);
  assert.equal(nearestRun(wallRuns(m.rooms), 150, 40, 30), null);
  assert.equal(nearestRun(wallRuns(m.rooms), 150, 20, 30).t, 150);
});

test('a new door goes on the nearest wall, inside its corners, in the shortest YAML', () => {
  const m = two();
  assert.equal(m.addOpening('door', 290, 150), 0);
  assert.equal(m.addOpening('window', 3, 10), 1);                        // near the corner: pushed inside
  assert.equal(m.addOpening('window', 150, 150, 40), -1);               // the middle of the room: no wall
  assert.deepEqual(m.toConfig().openings, [{ type: 'door', at: [300, 150] }, { type: 'window', at: [66, 0] }].map((o, i) => (i ? m.toConfig().openings[1] : o)));
  const f = m.openingInfo(1); assert.deepEqual([f.width, Math.min(f.left, f.right)], [120, 0]);
  assert.equal(m.problem(), null);
});

test('openings never overlap: a second one goes beside, and where there is little wall it is narrower', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 212, 300)], openings: [] });
  assert.equal(m.addOpening('window', 106, 0), 0);                       // 212 − 12 = 200 free, 120 taken in the middle: 40 + 40 left
  assert.equal(m.addOpening('door', 100, 0), 1);
  const [w, d] = [m.openingInfo(0), m.openingInfo(1)];
  assert.ok(d.b <= w.a + 0.2 || d.a >= w.b - 0.2); assert.ok(d.width >= 40 && d.width < 80); assert.equal(m.toConfig().openings[1].width, d.width);
  assert.equal(m.addOpening('door', d.a < w.a ? 200 : 10, 0), 2);
  assert.equal(m.addOpening('door', 100, 0), -1);                        // full
  assert.equal(m.problem(), null);
});

test('sliding: along the wall, stopped by the corner and by the others, onto another wall', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 500, 300)], openings: [{ type: 'door', at: [100, 0] }, { type: 'window', from: [400, 0], to: [300, 0] }] });
  assert.ok(m.slideOpening(0, 150, 8)); assert.deepEqual(m.toConfig().openings[0], { type: 'door', at: [150, 0] });
  assert.ok(m.slideOpening(0, 290, 0)); assert.equal(m.openingInfo(0).b, 300);
  assert.ok(m.slideOpening(0, -900, 0, 2000)); assert.equal(m.openingInfo(0).left, 0);
  assert.ok(m.slideOpening(1, 200, 0)); assert.deepEqual(m.toConfig().openings[1], { type: 'window', from: [250, 0], to: [150, 0] });   // written backwards, stays backwards
  assert.ok(m.slideOpening(1, 500, 120)); assert.deepEqual(m.toConfig().openings[1].from[0], 500);
  assert.equal(m.problem(), null);
});

test('width and distance from the corner, dragged or typed', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 500, 300)], openings: [{ at: [250, 0] }] });
  assert.ok(m.setOpeningWidth(0, 90)); assert.deepEqual(m.toConfig().openings[0], { at: [250, 0], width: 90 });
  assert.ok(m.setOpeningGap(0, 0, 60)); assert.deepEqual([m.openingInfo(0).left, m.openingInfo(0).right, m.openingInfo(0).a], [60, 338, 66]);
  assert.ok(m.setOpeningGap(0, 1, 25.5)); assert.equal(m.openingInfo(0).right, 25.5);
  assert.ok(m.stretchOpening(0, 0, 300)); assert.deepEqual([m.openingInfo(0).a, m.openingInfo(0).right], [300, 25.5]);
  assert.ok(m.stretchOpening(0, 1, 100)); assert.equal(m.openingInfo(0).width, 30);
  assert.ok(m.stretchOpening(0, 1, 9999)); assert.equal(m.openingInfo(0).right, 0);
  for (const bad of [0, -5, 10, 600, NaN]) assert.equal(m.setOpeningWidth(0, bad), false);
  assert.equal(m.setOpeningGap(0, 0, 499), false);
});

test('a passage over two rooms, and what joins what', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 300, 400), room('b', 300, 0, 200, 200), room('c', 300, 200, 200, 200)], openings: [{ type: 'opening', from: [300, 100], to: [300, 300] }, { type: 'window', at: [150, 0] }] });
  assert.deepEqual([m.openingInfo(0).width, m.openingInfo(0).left], [200, 94]);
  assert.ok(m.slideOpening(0, 300, 210)); assert.deepEqual(m.toConfig().openings[0], { type: 'opening', from: [300, 110], to: [300, 310] });
  assert.deepEqual(m.openingInfo(1).rooms, ['a']);
  assert.equal(new PlanModel(copy({ rooms: DEMO_PLAN.rooms, openings: DEMO_PLAN.openings })).openingInfo(1).rooms.sort().join(), 'hall,living');
});

test('a window that becomes a door keeps its width and loses shutter and sensor', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 500, 300)], openings: [{ type: 'window', at: [250, 0], cover: 'cover.x', contact: 'binary_sensor.y', sill: 0, name: 'N', note: 1 }] });
  assert.ok(m.setOpening(0, 'type', 'door'));
  assert.deepEqual(m.toConfig().openings[0], { type: 'door', at: [250, 0], name: 'N', note: 1, width: 120 });
  assert.equal(m.setOpening(0, 'type', 'gate'), false);
  assert.ok(m.setOpening(0, 'name', '')); assert.equal('name' in m.toConfig().openings[0], false);
});

test('snapping an opening: middle of its wall first, then a round distance from the corner', () => {
  const [u] = wallRuns(new PlanModel({ rooms: [room('a', 0, 0, 500, 300)] }).rooms).filter(q => q.d[0] === 1 && q.c === 0);
  assert.equal(snapOpening(u, 246, 80, 8, 5), 250);
  assert.equal(snapOpening(u, 118, 80, 8, 5) - 40 - 6, 70);              // 72 from the corner → 70
  assert.equal(snapOpening(u, 118, 80, 0, 0), 118);
});

test('what a tap on a wall means: the opening, or an end of the selected one', () => {
  const m = new PlanModel({ rooms: [room('a', 0, 0, 500, 300)], openings: [{ at: [250, 0] }] });
  const h = (...q) => { const r = hitOpening(m, ...q); if (r) delete r.d; return r; };
  assert.deepEqual(h(240, 5, null, 12, 8), { kind: 'opening', o: 0 });
  assert.deepEqual(h(211, 3, null, 12, 8), { kind: 'opening', o: 0 });
  assert.deepEqual(h(211, 3, 0, 12, 8), { kind: 'end', o: 0, end: 0 });
  assert.deepEqual([h(250, 3, 0, 70, 50).kind, h(180, 3, 0, 70, 50).end, h(285, 3, 0, 70, 50).end], ['opening', 0, 1]);   // a finger, on a small door
  const c = { kind: 'corner', d: 20 }, o = { kind: 'opening', d: 0 };
  assert.deepEqual([nearer(c, o, 24), nearer({ ...c, d: 5 }, o, 24).kind, nearer(c, null, 24), nearer(null, o, 24)], [o, 'corner', c, o]);
  const w = { kind: 'wall', d: 0, m: 5 };
  assert.deepEqual([nearer(w, o, 11), nearer({ ...w, m: 60 }, o, 11), nearer({ kind: 'room' }, o, 11)], [w, o, o]);
  assert.equal(hitOpening(m, 100, 0, 0, 12, 8), null);
});

test('every opening of the demo can be slid and stays on a wall, without touching the others', () => {
  for (let i = 0; i < DEMO_PLAN.openings.length; i++) for (const [dx, dy] of [[37, 0], [-90, 0], [0, 55], [0, -140], [260, 180]]) {
    const m = demo(), c = m.openings[i].raw.at || m.openings[i].raw.from;
    m.slideOpening(i, c[0] + dx, c[1] + dy, 80);
    assert.deepEqual(m.loose(), [], `${i} ${dx} ${dy}`);
    const s = m.openings.map((_, k) => m.openingInfo(k)), me = s[i];
    s.forEach((o, k) => { if (k !== i && o.run.c === me.run.c && o.run.d[0] === me.run.d[0]) assert.ok(o.b <= me.a + 0.2 || o.a >= me.b - 0.2, `${i} over ${k}`); });
    draws(m);
  }
});

// ---------------------------------------------------------------- devices
test('the first placed lamp keeps the other lights of the area; taking it away leaves no trace', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', area: 'k', rect: [0, 0, 500, 300] }] }), first = JSON.stringify(m.toConfig()), area = ['light.x', 'light.y', 'climate.z'];
  assert.ok(m.place('a', 'lights', 'light.x', [100, 100]));
  assert.deepEqual(m.toConfig().rooms[0].lights, ['area', { entity: 'light.x', at: [100, 100] }]);
  assert.ok(m.place('a', 'lights', 'light.y', [200, 100])); assert.ok(m.moveSpot('a', 'lights', 'light.x', [50.04, 60]));
  assert.deepEqual(m.toConfig().rooms[0].lights, ['area', { entity: 'light.x', at: [50, 60] }, { entity: 'light.y', at: [200, 100] }]);
  m.unplace('a', 'lights', 'light.y', area); m.unplace('a', 'lights', 'light.x', area);
  assert.equal(JSON.stringify(m.toConfig()), first);
  assert.equal(m.unplace('a', 'lights', 'light.x', area), false);
});

test('a list written by hand stays that list', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300], lights: ['light.c', { entity: 'light.x', at: [10, 10], radius: 90, zz: 1 }, 'light.y'] }] });
  assert.ok(m.place('a', 'lights', 'light.y', [200, 100]));
  assert.ok(m.place('a', 'lights', 'light.x', [20, 20]));
  assert.deepEqual(m.toConfig().rooms[0].lights, ['light.c', { entity: 'light.x', radius: 90, zz: 1, at: [20, 20] }, { entity: 'light.y', at: [200, 100] }]);
  assert.ok(m.unplace('a', 'lights', 'light.y', ['light.y'])); assert.equal(m.toConfig().rooms[0].lights[2], 'light.y');
});

test('climate units: the others of the room stay, one written alone stays alone, `false` can be replaced', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300] }, { id: 'b', rect: [500, 0, 200, 300], climate: { entity: 'climate.b', at: [510, 20] } }, { id: 'c', rect: [700, 0, 200, 300], climate: false }] });
  const area = ['climate.1', 'climate.2'], first = JSON.stringify(m.toConfig());
  assert.ok(m.place('a', 'climate', 'climate.1', [6, 100], area)); assert.deepEqual(m.toConfig().rooms[0].climate, ['climate.2', { entity: 'climate.1', at: [6, 100] }]);
  assert.ok(m.setSpread('a', 'climate.1', 'b', true)); assert.ok(m.setSpread('a', 'climate.1', 'c', true)); assert.ok(m.setSpread('a', 'climate.1', 'b', false)); assert.deepEqual(m.toConfig().rooms[0].climate[1].spread, ['c']);
  assert.equal(m.setSpread('a', 'climate.1', 'a', true), false);
  assert.ok(m.unplace('a', 'climate', 'climate.1', area)); assert.equal(JSON.stringify(m.toConfig()), first);
  assert.ok(m.moveSpot('b', 'climate', 'climate.b', [520, 30])); assert.deepEqual(m.toConfig().rooms[1].climate, { entity: 'climate.b', at: [520, 30] });
  assert.ok(m.place('c', 'climate', 'climate.3', [710, 10])); assert.deepEqual(m.toConfig().rooms[2].climate, [{ entity: 'climate.3', at: [710, 10] }]);
  normalizeConfig(m.toConfig());
});

test('a new room named in `spread` gets its readable id there too; a deleted one leaves', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300], climate: [{ entity: 'climate.1', at: [6, 6] }] }] }), k = m.addRoom(500, 0, 200, 300);
  m.setProp(k, 'name', 'Studio'); m.setSpread('a', 'climate.1', k, true);
  assert.deepEqual(m.toConfig().rooms[0].climate[0].spread, ['studio']); normalizeConfig(m.toConfig());
  m.remove(k); assert.equal('spread' in m.toConfig().rooms[0].climate[0], false);
});

test('an LED strip: along the nearest wall, moved whole or by one end, and back to a lamp', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300], lights: [{ entity: 'light.x', at: [20, 150] }] }] });
  assert.ok(m.setStrip('a', 'light.x', true)); assert.deepEqual(m.toConfig().rooms[0].lights[0], { entity: 'light.x', from: [20, 100], to: [20, 200] });
  assert.ok(m.moveSpot('a', 'lights', 'light.x', [30, 100])); assert.ok(m.moveSpot('a', 'lights', 'light.x', [30, 280], 'to'));
  assert.deepEqual(m.spots(), [{ key: 'a', list: 'lights', entity: 'light.x', from: [30, 50], to: [30, 280] }]);
  assert.equal(m.setStrip('a', 'light.x', true), false); assert.ok(m.setStrip('a', 'light.x', false)); assert.deepEqual(m.toConfig().rooms[0].lights[0], { entity: 'light.x', at: [30, 165] });
});

test('hiding: the area list with an exception, or the item of a list written by hand', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300] }, { id: 'b', rect: [500, 0, 200, 300], entities: ['light.x', { entity: 'cover.y', name: 'Y' }] }] }), first = JSON.stringify(m.toConfig());
  assert.ok(m.hide('a', 'sensor.q', true)); assert.ok(m.isHidden('a', 'sensor.q')); assert.deepEqual(m.toConfig().rooms[0].exclude_entities, ['sensor.q']); assert.equal(m.hide('a', 'sensor.q', true), false);
  assert.ok(m.hide('a', 'sensor.q', false)); assert.equal(JSON.stringify(m.toConfig()), first);
  assert.ok(m.hide('b', 'cover.y', true)); assert.deepEqual(m.toConfig().rooms[1].entities, ['light.x']); assert.ok(m.hide('b', 'cover.y', false)); assert.deepEqual(m.toConfig().rooms[1].entities, ['light.x', 'cover.y']);
});

test('places stay inside the room, units go to the wall', () => {
  const L = [[0, 0], [400, 0], [400, 100], [100, 100], [100, 400], [0, 400]];
  for (const p of [[-500, 50], [200, 200], [399, 1], [50, 900], [100, 100], [102, 102], [0, 0]]) { const q = insideRoom(L, p, 6); assert.ok(pointInPolygon(q, L), `${p} → ${q}`); assert.ok(L.every((_, i) => { const e = edge(L, i), t = (q[0] - e.p[0]) * e.d[0] + (q[1] - e.p[1]) * e.d[1]; return t < 0 || t > e.L || Math.abs((q[0] - e.p[0]) * e.n[0] + (q[1] - e.p[1]) * e.n[1]) > 5.8; }), `${p} → ${q}`); }
  assert.deepEqual(insideRoom(L, [50, 50], 6), [50, 50]);
  assert.deepEqual([onWall(L, [200, 25], 30), onWall(L, [50, 200], 20), onWall(L, [-40, 200], 40)], [[200, 6], [50, 200], [6, 200]]);
});

test('what a tap on a device means', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 500, 300], lights: [{ entity: 'light.x', at: [100, 100] }, { entity: 'light.s', from: [200, 200], to: [300, 200] }], climate: ['climate.1'] }] });
  const h = (x, y, sel) => { const q = hitSpot(m, x, y, sel, 15); return q && [q.entity, q.end]; }, S = { key: 'a', list: 'lights', entity: 'light.s' };
  assert.deepEqual([h(105, 100), h(205, 203), h(205, 203, S), h(298, 200, S), h(250, 200, S), h(400, 100)], [['light.x', null], ['light.s', null], ['light.s', 'from'], ['light.s', 'to'], ['light.s', null], null]);
});

test('walls that move: a lamp left outside comes back in, a unit goes with its wall, the others stay', () => {
  const m = new PlanModel({ rooms: [
    { id: 'a', rect: [0, 0, 400, 300], lights: ['area', { entity: 'light.far', at: [380, 150] }, { entity: 'light.near', at: [60, 60] }, { entity: 'light.strip', from: [200, 20], to: [390, 20] }],
      climate: [{ entity: 'climate.wall', at: [394, 200] }, { entity: 'climate.there', at: [500, 6], spread: ['b'] }] },
    { id: 'b', rect: [400, 0, 200, 300] }] });
  const at = (l, e, f = 'at') => m.spot('a', l, e)[f];
  m.begin(); m.drag(() => m.moveWall('a', 1, wallOut(m, 'a', 1) * -100));
  assert.deepEqual([at('lights', 'light.far'), at('lights', 'light.near'), at('lights', 'light.strip', 'from'), at('lights', 'light.strip', 'to')], [[294, 150], [60, 60], [200, 20], [294, 20]]);
  assert.deepEqual(at('climate', 'climate.wall'), [294, 200]);
  m.drag(() => m.moveWall('a', 1, wallOut(m, 'a', 1) * 50)); m.end();                                      // the same gesture goes on: nothing was lost
  assert.deepEqual([at('lights', 'light.far'), at('climate', 'climate.wall'), at('climate', 'climate.there')], [[380, 150], [444, 200], [500, 6]]);
  assert.equal(m.undo(), true); assert.deepEqual(at('climate', 'climate.wall'), [394, 200]);
  m.step(() => m.remove('b')); assert.deepEqual(m.spot('a', 'climate', 'climate.there'), { entity: 'climate.there', at: [394, 6] });
});
function wallOut(m, key, i) { const p = m.room(key).pts, e = edge(p, i), c = [(e.p[0] + e.q[0]) / 2 + e.n[0], (e.p[1] + e.q[1]) / 2 + e.n[1]]; return pointInPolygon(c, p) ? -1 : 1; }

test('a room is measured inside, from wall to wall; without a wall, from the edge', () => {
  const m = new PlanModel({ rooms: [{ id: 'a', rect: [0, 0, 300, 300] }, { id: 'b', rect: [300, 0, 200, 300] }, { id: 't', rect: [-100, 0, 100, 300], walls: false },
    { id: 'l', points: [[0, 300], [500, 300], [500, 500], [200, 500], [200, 700], [0, 700]] }],
  openings: [{ type: 'opening', from: [300, 0], to: [300, 300] }, { type: 'opening', at: [100, 0], width: 100 }] });
  const L = k => m.inside(m.room(k)).L.map(v => Math.round(v * 10) / 10);
  assert.deepEqual(L('a'), [294, 288, 294, 288]);                                     // no wall towards b: the passage is as wide as the room; the small one changes nothing
  assert.deepEqual(L('t'), [94, 300, 94, 300]);                                       // a terrace: only the wall of the house counts
  assert.deepEqual(L('l'), [488, 188, 300, 200, 188, 388]);                           // an inner corner sticks out: that wall is as long as it is drawn
  assert.equal(Math.round(m.inside(m.room('l')).area), 488 * 188 + 188 * 200);
  const model = normalizeConfig(m.toConfig()); for (const r of model.rooms) assert.ok(Math.abs(floorArea(model, r) * 10000 - m.inside(m.room(r.id)).area) < 1e-6, r.id);   // the card says the same number
});

test('typed and rounded measures are the inside ones', () => {
  const m = two(); assert.equal(m.setInsideLength('a', 0, 350), true); assert.equal(m.inside(m.room('a')).L[0], 350); assert.equal(m.room('a').pts[1][0], 362); assert.equal(m.inside(m.room('b')).L[0], 126);
  assert.equal(m.setInsideLength('a', 0, 0), false); assert.equal(m.setInsideLength('nobody', 0, 100), false);
  const r = m.room('a').pts, L = m.inside(m.room('a')).L, none = { xs: [], ys: [] }, out = wallOut(m, 'a', 1);
  assert.equal(snapWall(r, 1, 21.4 * out, none, 9, 5, L).by * out, 20); assert.equal(snapWall(r, 1, 21.4 * out, { xs: [385], ys: [] }, 9, 5, L).by * out, 23);   // 350 → 370, or the line of another room
  assert.deepEqual(snapCorner(r, 2, 12.2, -9, none, 9, 5, L), { dx: 10, dy: -8, gx: null, gy: null });                                             // 350 → 360 · 288 → 280
  assert.deepEqual([snapSize(303, 0, [], 9, 5, 12).v, snapSize(-303, 0, [], 9, 5, 12).v, snapSize(303, 0, [300], 9, 5, 12).v, snapSize(4, 0, [], 9, 5, 12).v], [302, -302, 300, 12]);
});
