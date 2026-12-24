// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — the visual editor.
 *
 * Two parts: <floorplan-3d-card-editor>, what Home Assistant shows in the "Edit card" dialog, and PlanDrawer, the
 * full-screen page it opens to draw the rooms, with the 3D view beside. Everything about the plan itself (shared walls,
 * snapping, undo, the YAML) is in floorplan-editor-model.js; here there is only the screen and the pointer.
 *
 * The page is a modal <dialog>: Home Assistant's own dialog is one too, and nothing else can be drawn over it.
 */
import { normalizeConfig, buildPlan, climateAir, labelPoint, pointInPolygon, bbox, DEFAULTS } from './floorplan-geometry.js?v=0.6.0';
import { FloorplanScene } from './floorplan-scene.js?v=0.6.0';
import { DEMO_PLAN } from './floorplan-demo.js?v=0.6.0';
import { PANEL_SKIP, DEFAULT_SECTIONS, entityArea, friendly, areaIds, sortIds, domainOf } from './floorplan-entities.js?v=0.6.0';
import { PlanModel, FLOOR_NAMES, asRect, tidy, edge, hitTest, snapLines, snapMove, snapWall, snapCorner, snapSize, snapValue,
  hitOpening, nearer, openingCentre, runPoint, runT, snapOpening,
  hitSpot, insideRoom, onWall } from './floorplan-editor-model.js?v=0.6.0';
import { readPicture, placePicture, scalePicture, turnPicture, pictureCorners, keepPicture, lastPicture, hasPicture, forgetPicture } from './floorplan-editor-picture.js?v=0.6.0';

const FLOOR_LOOK = { wood: ['#b08d63', 'Wood'], wood2: ['#a5825a', 'Dark wood'], tile: ['#9fb1b5', 'Tiles'], carpet: ['#8f8798', 'Carpet'],
  concrete: ['#8e8a82', 'Concrete'], stone: ['#a8a196', 'Stone'], dark: ['#5d564d', 'Dark'] };
const GRIDS = [1, 5, 10, 25, 50];
const LABEL = { door: 'Door', window: 'Window', opening: 'Open passage' };
const SENSORS = ['window', 'door', 'opening', 'garage_door'];
const DEVICES = ['light', 'cover', 'climate', 'switch', 'media_player', 'vacuum', 'fan', 'lock', 'camera', 'humidifier', 'water_heater'];   // worth a note when they are in no room
const SPOT_PX = { mouse: 14, touch: 24 };                    // reach of a lamp or climate unit on the plan
const LONG_LIST = 8;                                         // a section with more devices starts folded
const WALL_PX = 70;              // how far (on screen) a wall may be to take a door dropped beside it
const NEW_ROOM = 300;            // cm: side of the room added with a tap, inside
const SNAP_PX = 9;               // how close (on screen) a wall must be to meet another one
const REACH = { mouse: [11, 8], touch: [24, 17] };          // px around corners and walls that count as "on" them
const SLOP = { mouse: 3, touch: 8 };                        // px of movement before a press becomes a drag

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cm = v => String(Math.round(v * 10) / 10);
const m2 = area => `${(area / 10000).toFixed(1)} m²`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const icon = (name, label = '') => `<ha-icon icon="mdi:${name}"${label ? '' : ' aria-hidden="true"'}></ha-icon>`;

// ════════════════════════════════════════════════════════════════ the full-screen page
const CSS = `
  .fpe{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;overflow:hidden;
    background:#0d1218;color:#eceff3;font:400 14px/1.4 Roboto,-apple-system,"Segoe UI",sans-serif;--ac:#ffb35c;--ln:rgba(255,255,255,.12);--dim:#a9b3bf;
    --pn:#151c25;-webkit-user-select:none;user-select:none}
  .fpe[open]{display:grid;grid-template:auto minmax(200px,38%) minmax(0,1fr) / minmax(0,1fr) 340px;
    grid-template-areas:"head head" "draw view" "draw insp";
    padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);box-sizing:border-box}
  .fpe::backdrop{background:#0d1218}
  .fpe *{box-sizing:border-box}
  .fpe button,.fpe input,.fpe select{font:inherit;color:inherit}
  .fpe button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 14px;border:1px solid var(--ln);border-radius:10px;
    background:rgba(255,255,255,.05);cursor:pointer;touch-action:manipulation;white-space:nowrap}
  .fpe button:hover{background:rgba(255,255,255,.1)} .fpe button:disabled{opacity:.35;cursor:default}
  .fpe button.ic{width:40px;padding:0} .fpe button.pri{background:var(--ac);border-color:var(--ac);color:#241503;font-weight:600}
  .fpe button.pri:hover{background:#ffc27d} .fpe button.on{background:rgba(255,179,92,.2);border-color:var(--ac);color:#ffd9ac}
  .fpe button.bad{color:#ffb4a8} .fpe button.arm{background:#b3402f;border-color:#b3402f;color:#fff}
  .fpe :focus-visible{outline:2px solid var(--ac);outline-offset:2px}
  .fpe ha-icon{--mdc-icon-size:20px;display:inline-flex}
  .fpe header{grid-area:head;display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--ln);background:var(--pn)}
  .fpe header b{font-size:16px;font-weight:600;margin-right:8px;white-space:nowrap} .fpe .sp{flex:1}
  .fpe .seg{display:none;border:1px solid var(--ln);border-radius:10px;overflow:hidden} .fpe .seg button{border:0;border-radius:0;min-height:38px}
  .fpe .draw{grid-area:draw;position:relative;overflow:hidden;min-width:0;min-height:0}
  .fpe .pic{position:absolute;left:0;top:0;max-width:none;transform-origin:0 0;pointer-events:none;will-change:transform}
  .fpe svg{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
  .fpe svg:focus-visible{outline:1px solid rgba(255,179,92,.45);outline-offset:-2px}
  .fpe svg text{pointer-events:none;font-family:inherit}
  .fpe .tools{position:absolute;left:12px;bottom:12px;display:flex;gap:8px;flex-wrap:wrap} .fpe .tools button{background:#1b2430} .fpe .tools button.pri{background:var(--ac)}
  .fpe .tools button.on{background:#4a3820}
  .fpe.nar .tools{gap:6px} .fpe.nar .tools button:not(.ic){padding:0 10px;gap:4px} .fpe.nar .zm{display:none}
  .fpe .hint{position:absolute;left:12px;right:12px;top:10px;text-align:center;pointer-events:none}
  .fpe .hint span{display:inline-block;padding:6px 12px;border-radius:9px;background:rgba(21,28,37,.9);color:#d5dbe3;font-size:13px}
  .fpe .hint.warn span{background:#5a2a20;color:#ffd9d1}
  .fpe .view{grid-area:view;position:relative;border-left:1px solid var(--ln);border-bottom:1px solid var(--ln);background:#0c1016;overflow:hidden;min-height:0}
  .fpe .view canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;outline:none}
  .fpe .view p{position:absolute;left:10px;right:10px;bottom:8px;margin:0;font-size:12px;color:#ffd9d1;text-align:center}
  .fpe .insp{grid-area:insp;overflow-y:auto;overscroll-behavior:contain;padding:14px 16px 20px;border-left:1px solid var(--ln);background:var(--pn);-webkit-user-select:text;user-select:text}
  .fpe .insp h3{margin:0 0 10px;font-size:15px;font-weight:600;display:flex;align-items:center;gap:8px} .fpe .insp h3 span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
  .fpe .insp h3 small{font-weight:400;color:var(--dim)} .fpe .insp p{margin:8px 0;color:var(--dim);font-size:13px}
  .fpe .f{display:block;margin:0 0 12px} .fpe .f>span{display:block;margin-bottom:4px;color:var(--dim);font-size:12.5px}
  .fpe input:not([type=checkbox]),.fpe select{width:100%;height:42px;padding:0 11px;border:1px solid var(--ln);border-radius:9px;background:#0d1218;font-size:16px}
  .fpe select option{background:#151c25}
  .fpe input[type=range]{padding:0;border:0;background:none;accent-color:var(--ac);height:36px;touch-action:pan-y}
  .fpe .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
  .fpe .sw{display:flex;flex-wrap:wrap;gap:8px} .fpe .sw button{width:38px;min-height:38px;padding:0;border:2px solid transparent;border-radius:9px;background:var(--c)}
  .fpe .sw button[aria-checked=true]{border-color:#fff;box-shadow:0 0 0 2px var(--ac)}
  .fpe .f .go{display:flex;gap:8px;margin:0;font-size:inherit} .fpe .f .go button{min-height:42px} .fpe .bt button{padding:0 11px}
  .fpe .bt{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
  .fpe .ck{display:flex;align-items:center;gap:10px;min-height:40px;cursor:pointer} .fpe .ck input{width:20px;height:20px;accent-color:var(--ac);margin:0;flex:none}
  .fpe ul{list-style:none;margin:0 0 6px;padding:0} .fpe li button{width:100%;justify-content:flex-start;margin-bottom:6px;min-height:42px}
  .fpe li i{width:12px;height:12px;border-radius:4px;flex:none} .fpe li span{flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis} .fpe li small{color:var(--dim)}
  .fpe .no{padding:9px 12px;border-radius:9px;background:#3a2420;color:#ffd9d1;font-size:13px;margin:0 0 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center} .fpe .no span{flex:1;min-width:150px}
  .fpe .no button{min-height:34px}
  .fpe .dv{display:flex;align-items:center;gap:4px;min-height:44px;border-top:1px solid rgba(255,255,255,.06)} .fpe .dv>span{flex:1;min-width:0;overflow-wrap:anywhere} .fpe .dv small{display:block;color:var(--dim);font-size:12px} .fpe .dv small.st{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fpe .dh{display:flex;align-items:center;gap:4px;margin-top:12px;min-height:40px} .fpe .dh h4{flex:1;margin:0} .fpe .dh button{width:40px;padding:0;min-height:40px;margin:0;border:0;background:none;justify-content:center;color:var(--dim)} .fpe .dh button:hover{background:rgba(255,255,255,.1)} .fpe .more{width:100%;justify-content:center;margin:2px 0 0}
  .fpe .dv.off>span{opacity:.45} .fpe .dv button{width:40px;padding:0;min-height:40px;margin:0;border:0;background:none;justify-content:center} .fpe .dv button.on{color:var(--ac)} .fpe .dv button:hover{background:rgba(255,255,255,.1)}
  .fpe h4{margin:14px 0 2px;font-size:12.5px;font-weight:600;color:var(--dim)} .fpe .wide{width:100%;justify-content:space-between;margin:0 0 12px} .fpe .wide small{color:var(--dim)}
  .fpe.nar[open]{grid-template:auto minmax(0,1fr) auto / minmax(0,1fr);grid-template-areas:"head" "draw" "insp"}
  .fpe.nar .seg{display:flex} .fpe.nar header{padding:7px 8px;gap:6px} .fpe.nar header b{display:none} .fpe.nar header button{padding:0 11px}
  .fpe.nar .view{grid-area:draw;border:0;visibility:hidden} .fpe.nar.v3 .view{visibility:visible;z-index:1}
  .fpe.nar .insp{border-left:0;border-top:1px solid var(--ln);max-height:38vh;padding:12px 14px 14px}
`;

export class PlanDrawer {
  /**
   * @param {ShadowRoot|HTMLElement} root  where the dialog is put
   * @param {object} config  the card's configuration
   * @param {object} opts    { hass, empty: start with no rooms, onDone(config), onClose() }
   */
  constructor(root, config, opts = {}) {
    this.opts = opts; this.hass = opts.hass || null;
    this.model = new PlanModel(config);
    this.sel = null;              // { kind: 'room' | 'wall' | 'corner', key, i } or { kind: 'opening', o }
                                  // or { kind: 'devices', key }, { kind: 'dev', key, list, entity }, { kind: 'orphans' }, { kind: 'pic' }
    this.tool = 'select'; this.linked = true; this.free = false; this.grid = 5;
    this.view = null;             // { x, y, k }: plan point at the top left corner, px per cm
    this._long = new Set();                                        // sections of devices unfolded by hand
    this.model.areaName = id => { const a = id && this.hass && this.hass.areas && this.hass.areas[id]; return a ? a.name : null; };   // the name the card shows
    this.pic = null; this.rule = null;                             // the picture to trace, and the line drawn on it to set its scale
    this.guides = []; this.ptr = new Map();
    this._mount(root);
    if (opts.empty) this.model.step(() => this.model.clear());
    this.refresh(true);
  }

  $(q) { return this.dlg.querySelector(q); }

  _mount(root) {
    const d = this.dlg = document.createElement('dialog');
    d.className = 'fpe'; d.setAttribute('aria-label', 'Draw the plan');
    d.innerHTML = `<style>${CSS}</style>
      <header><b>Draw the plan</b>
        <button class="ic" data-a="undo" aria-label="Undo" title="Undo">${icon('undo')}</button><button class="ic" data-a="redo" aria-label="Redo" title="Redo">${icon('redo')}</button>
        <div class="seg" role="group" aria-label="View"><button data-a="v2">Plan</button><button data-a="v3">3D</button></div>
        <span class="sp"></span><button data-a="cancel">Cancel</button><button class="pri" data-a="done">Done</button></header>
      <section class="draw"><img class="pic" alt="" hidden><input type="file" accept="image/*" hidden aria-label="Picture of the plan"><svg tabindex="0" role="application" aria-label="Plan seen from above"></svg><div class="hint" role="status"></div>
        <div class="tools"><button class="pri" data-a="add">${icon('plus')}Room</button><button data-a="door">${icon('door')}Door</button><button data-a="window">${icon('window-closed-variant')}Window</button>
          <button class="ic" data-a="fit" aria-label="Show the whole plan" title="Show the whole plan">${icon('fit-to-screen-outline')}</button>
          <button class="ic zm" data-a="out" aria-label="Zoom out" title="Zoom out">${icon('minus')}</button><button class="ic zm" data-a="in" aria-label="Zoom in" title="Zoom in">${icon('magnify-plus-outline')}</button></div></section>
      <section class="view" aria-label="3D view"><canvas></canvas><p hidden></p></section>
      <aside class="insp"></aside>`;
    root.appendChild(d);
    this.svg = this.$('.draw>svg'); this.insp = this.$('.insp');       // not the first one of the page: an icon may be an SVG too
    d.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-a]'); if (!b || b.disabled) return;
      if (b.dataset.a === 'add' && !e.detail) this.addBeside(); else if (LABEL[b.dataset.a] && !e.detail) this.addHere(b.dataset.a); else this.act(b.dataset.a, b); });      // pressed with the keyboard: nothing to draw with
    d.addEventListener('cancel', e => { e.preventDefault(); this.escape(); });          // Escape and Android's back
    // the browser may close a dialog by itself on a second Escape or "back", without asking: the drawing must survive
    d.addEventListener('close', () => { if (this._closed) return; if (!this.model.changed) { this.close(); return; }
      d.showModal(); this.svg.focus({ preventScroll: true }); this.arm(this.$('[data-a=cancel]'), 'Discard changes?'); });
    d.addEventListener('keydown', e => this.key(e));
    for (const t of ['keyup', 'keypress']) d.addEventListener(t, e => e.stopPropagation());   // Home Assistant's shortcuts stay out
    this.insp.addEventListener('change', e => this.input(e));
    this.insp.addEventListener('input', e => { if (e.target.dataset.f === 'po' && this.pic) { this.pic.o = +e.target.value / 100; this.drawPicture(); } });
    const file = this.$('input[type=file]'); file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) this.openPicture(f); });
    this.insp.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
    const s = this.svg;
    s.addEventListener('pointerdown', e => this.down(e)); s.addEventListener('pointermove', e => this.move(e));
    s.addEventListener('pointerup', e => this.up(e)); s.addEventListener('pointercancel', e => this.up(e, true));
    s.addEventListener('pointerleave', () => { if (this.put && !this.g) { this.put = null; this.draw(); } });
    s.addEventListener('wheel', e => { e.preventDefault(); const p = this.at(e);
      if (e.shiftKey) { this.view.x += (e.deltaX || e.deltaY) / this.view.k; this.draw(); }
      else this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), p.px, p.py); }, { passive: false });
    d.showModal();
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(d); this._ro.observe(this.svg); this._ro.observe(this.$('canvas'));
    this.resize();
    s.focus({ preventScroll: true });
  }

  close() {
    if (this._closed) return;
    this._closed = true; this._ro.disconnect(); clearTimeout(this._t3); clearTimeout(this._tMsg); clearTimeout(this._tArm);
    if (this.scene) { this.scene.dispose(); this.scene = null; }
    if (this.dlg.open) this.dlg.close();
    this.dlg.remove();
    if (this.opts.onClose) this.opts.onClose();
  }

  resize() {
    if (!this.dlg.isConnected) return;
    this.dlg.classList.toggle('nar', this.dlg.clientWidth < 800);
    const w = this.svg.clientWidth, h = this.svg.clientHeight, first = !this.view;
    if (w && h && (w !== this.w || h !== this.h)) {
      if (!first && this.w) { this.view.x += (this.w - w) / 2 / this.view.k; this.view.y += (this.h - h) / 2 / this.view.k; }   // the middle stays the middle
      this.w = w; this.h = h;
      if (first || !this._touched) this.fit(); else this.draw();
    }
    const c = this.$('canvas'); if (this.scene && c.clientWidth) this.scene.setSize(c.clientWidth, c.clientHeight);
  }

  // ---------------------------------------------------------------- view
  fit() {
    const pts = [...this.model.rooms.flatMap(r => r.pts), ...(this.pic && this.pic.on ? pictureCorners(this.pic) : [])], b = pts.length ? bbox(pts) : { x1: -100, y1: -100, w: 1000, h: 800, cx: 400, cy: 300 }, pad = 56;
    const k = Math.max(0.05, Math.min(3, (this.w - pad * 2) / Math.max(b.w, 200), (this.h - pad * 2 - 40) / Math.max(b.h, 200)));
    this.view = { k, x: b.cx - this.w / 2 / k, y: b.cy - (this.h - 20) / 2 / k };
    this._touched = false; this.draw();
  }
  zoom(f, px = this.w / 2, py = this.h / 2) {
    const v = this.view, k = Math.max(0.04, Math.min(8, v.k * f));
    v.x += px / v.k - px / k; v.y += py / v.k - py / k; v.k = k;
    this._touched = true; this.draw();
  }
  at(e) {
    const b = this.svg.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    return { px, py, x: this.view.x + px / this.view.k, y: this.view.y + py / this.view.k };
  }

  // ---------------------------------------------------------------- pointer
  down(e) {
    if (e.button > 0) return;
    this._msg = null;                                                   // a message is about the last action, not about this one
    this.svg.focus({ preventScroll: true });
    try { this.svg.setPointerCapture(e.pointerId); } catch (x) { /* a pointer already gone */ }
    const p = this.at(e), kind = e.pointerType === 'mouse' ? 'mouse' : 'touch';
    this.ptr.set(e.pointerId, p);
    if (this.ptr.size === 2) {                                          // two fingers: move and zoom, whatever the first was doing
      this.stop(); const [a, b] = [...this.ptr.values()];
      this.g = { type: 'pinch', d: Math.hypot(a.px - b.px, a.py - b.py), mx: (a.px + b.px) / 2, my: (a.py + b.py) / 2 }; return;
    }
    if (this.ptr.size > 2) return;
    const [rc, rw] = REACH[kind].map(v => v / this.view.k);
    let hit = null, tapped = null, type = { add: 'new', select: 'pan', ruler: 'rule', picmove: 'pic' }[this.tool] || 'place';
    if (this.tool === 'select') {
      const sel = this.sel, at = sel && sel.kind === 'opening' ? sel.o : null, rh = hitTest(this.model.rooms, p.x, p.y, this.wallKey, rc, rw), oh = hitOpening(this.model, p.x, p.y, at, rc, rw);
      hit = nearer(rh, oh, rc);
      // with a finger a door is dragged only when it is selected: before that a press on it is for the wall, a tap selects it
      if (hit && hit === oh && kind === 'touch' && oh.o !== at) { tapped = oh; hit = rh && rh.kind === 'wall' ? rh : null; }
      const dh = hitSpot(this.model, p.x, p.y, sel && sel.kind === 'dev' ? sel : null, SPOT_PX[kind] / this.view.k);
      if (dh && !(hit && ['corner', 'end'].includes(hit.kind) && hit.d <= dh.d)) {
        const mine = sel && sel.kind === 'dev' && sel.key === dh.key && sel.entity === dh.entity;
        if (kind === 'touch' && !mine) { tapped = dh; hit = rh && rh.kind === 'wall' ? rh : null; } else { hit = dh; tapped = null; }
      }
      if (hit) type = hit.kind;
      if (type === 'room' && this.onDevices) type = 'pan';               // while placing devices the rooms stay where they are
      // the same for the rooms: the first touch on another one may be the start of a pan
      if (type === 'room' && kind === 'touch' && !(sel && sel.key === hit.key)) type = 'pan';
    }
    this.g = { type, kind, hit, tapped, p, vx: this.view.x, vy: this.view.y, moved: false };
    if (type === 'place') { this.put = this.preview(p); this.draw(); }
    if (type === 'pic') this.g.at = [this.pic.x, this.pic.y];
    if (type === 'rule') { this.g.was = this.rule; const i = (this.rule || []).findIndex(c => Math.hypot(c[0] - p.x, c[1] - p.y) <= rc); this.g.fix = i < 0 ? null : this.rule[1 - i]; }   // an end already there is taken again
  }

  move(e) {
    if (!this.ptr.has(e.pointerId)) { if (e.pointerType === 'mouse' && !this.g) this.cursor(this.at(e)); return; }
    const p = this.at(e), g = this.g; this.ptr.set(e.pointerId, p);
    if (!g) return;
    if (g.type === 'pinch') {
      if (this.ptr.size < 2) return;
      const [a, b] = [...this.ptr.values()], d = Math.hypot(a.px - b.px, a.py - b.py), mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2;
      this.view.x -= (mx - g.mx) / this.view.k; this.view.y -= (my - g.my) / this.view.k;
      if (g.d > 10 && d > 10) this.zoom(d / g.d, mx, my); else this.draw();
      Object.assign(g, { d, mx, my }); return;
    }
    if (!g.moved) {
      if (Math.hypot(p.px - g.p.px, p.py - g.p.py) < SLOP[g.kind]) return;
      g.moved = true;
      if (g.type === 'opening' || g.type === 'end') { this.sel = { kind: 'opening', o: g.hit.o }; g.c = openingCentre(this.model.openings[g.hit.o].raw); g.span = this.model.span(g.hit.o); }
      else if (g.type === 'dev') { this.sel = { kind: 'dev', key: g.hit.key, list: g.hit.list, entity: g.hit.entity }; const x = this.model.spot(g.hit.key, g.hit.list, g.hit.entity); g.c = g.hit.end ? x[g.hit.end] : openingCentre(x); }
      else if (g.hit) { if (g.type !== 'pan') this.sel = { ...g.hit }; g.lines = snapLines(this.model.rooms, g.hit.key); g.pts = this.model.room(g.hit.key).pts; g.L = this.model.inside(this.model.room(g.hit.key)).L; }
      else g.lines = snapLines(this.model.rooms);
      if (['room', 'wall', 'corner', 'opening', 'end', 'dev'].includes(g.type)) this.model.begin();
    }
    this.drag(g, p, e.altKey);
  }

  /** One frame of a drag. With Alt nothing snaps. */
  drag(g, p, exact) {
    const M = this.model, tol = exact ? 0 : SNAP_PX / this.view.k, step = exact ? 0 : this.grid, dx = p.x - g.p.x, dy = p.y - g.p.y;
    this.guides = [];
    const guide = (x, y) => { if (x !== null && x !== undefined) this.guides.push(['x', x]); if (y !== null && y !== undefined) this.guides.push(['y', y]); };
    if (g.type === 'pan') { this.view.x = g.vx - (p.px - g.p.px) / this.view.k; this.view.y = g.vy - (p.py - g.p.py) / this.view.k; this._touched = true; }
    else if (g.type === 'room') { const s = snapMove(g.pts, dx, dy, g.lines, tol, step); guide(s.gx, s.gy); M.drag(() => M.moveRoom(g.hit.key, s.dx, s.dy)); }
    else if (g.type === 'wall') {
      const n = edge(g.pts, g.hit.i).n, s = snapWall(g.pts, g.hit.i, dx * n[0] + dy * n[1], g.lines, tol, step, g.L); guide(s.gx, s.gy);
      M.drag(() => M.moveWall(g.hit.key, g.hit.i, s.by, this.linked)); g.last = [n[0] * s.by, n[1] * s.by];
    } else if (g.type === 'corner') {
      const s = snapCorner(g.pts, g.hit.i, dx, dy, g.lines, tol, step, g.L); guide(s.gx, s.gy);
      M.drag(() => M.moveCorner(g.hit.key, g.hit.i, s.dx, s.dy, { linked: this.linked, free: this.free })); g.last = [s.dx, s.dy];
    } else if (g.type === 'place') this.put = this.preview(p, exact);
    else if (g.type === 'rule') this.rule = [g.fix || [g.p.x, g.p.y], [p.x, p.y]];
    else if (g.type === 'pic') Object.assign(this.pic, { x: g.at[0] + dx, y: g.at[1] + dy });
    else if (g.type === 'dev') M.drag(() => this.moveDev(g.hit, [g.c[0] + dx, g.c[1] + dy], step));
    else if (g.type === 'opening') M.drag(() => M.slideOpening(g.hit.o, g.c[0] + dx, g.c[1] + dy, WALL_PX / this.view.k, exact ? null : this.snapO(tol, step)));
    else if (g.type === 'end' && g.span) {
      const { run, a, b } = g.span, fix = g.hit.end ? a : b, t = runT(run, [p.x, p.y]); M.drag(() => M.stretchOpening(g.hit.o, g.hit.end, step ? fix + Math.round((t - fix) / step) * step : t));
    } else if (g.type === 'new') {
      const a = this.snapPoint(g.p, g.lines, tol, step), T = M.half * 2, bx = snapSize(p.x, a.x, g.lines.xs, tol, step, T), by = snapSize(p.y, a.y, g.lines.ys, tol, step, T); guide(bx.hit, by.hit);
      this.ghost = [Math.min(a.x, bx.v), Math.min(a.y, by.v), Math.abs(a.x - bx.v), Math.abs(a.y - by.v)];
    }
    this.draw(); if (!['pan', 'new', 'place', 'rule', 'pic'].includes(g.type)) { this.syncInspector(); this.show3d(220); }
  }
  /** Corners and walls are caught only when the room itself is selected. */
  get wallKey() { const s = this.sel; return s && ['room', 'wall', 'corner'].includes(s.kind) ? s.key : null; }
  get onDevices() { return !!this.sel && ['devices', 'dev'].includes(this.sel.kind); }
  /** A lamp stays in its room. A climate unit may hang in another one (over the door of the hall): then its air starts from there. */
  moveDev(d, p, step) {
    const M = this.model, own = M.room(d.key), q = step ? p.map(v => Math.round(v / step) * step) : p;
    if (d.list === 'lights') return M.moveSpot(d.key, d.list, d.entity, insideRoom(own.pts, q, M.half), d.end);
    const at = M.rooms.find(r => r.key === d.key && pointInPolygon(p, r.pts)) || M.rooms.find(r => pointInPolygon(p, r.pts)) || own;
    M.moveSpot(d.key, d.list, d.entity, onWall(at.pts, q, SNAP_PX * 1.6 / this.view.k, M.half));
    if (at !== own && !((M.spot(d.key, d.list, d.entity).spread || []).map(String).includes(at.key))) M.setSpread(d.key, d.entity, at.key, true);
    return true;
  }
  snapO(tol, step) { return (run, t, w) => snapOpening(run, t, w, tol, step, this.model.half); }
  /** Where a door or window dropped at p would go: { a, b } in plan points, or null. The plan is not changed. */
  preview(p, exact = false) {
    const M = this.model, was = M.state; M.state = JSON.parse(JSON.stringify(was));
    const i = M.addOpening(this.tool, p.x, p.y, WALL_PX / this.view.k, exact ? null : this.snapO(SNAP_PX / this.view.k, this.grid)), s = i < 0 ? null : M.span(i); M.state = was;
    return s && { a: runPoint(s.run, s.a), b: runPoint(s.run, s.b) };
  }
  place(p, exact) {
    const M = this.model, type = this.tool; let i = -1; this.put = null;
    M.step(() => { i = M.addOpening(type, p.x, p.y, WALL_PX / this.view.k, exact ? null : this.snapO(SNAP_PX / this.view.k, this.grid)); return i >= 0; });
    if (i < 0) { this.say(M.rooms.length ? `No wall here, or no space left on it: tap a wall to put the ${type}` : 'Draw a room first'); this.refresh(true); return; }
    this.sel = { kind: 'opening', o: i }; this.setTool('select'); this.refresh(true);
  }
  /** From the wall's panel, or with the keyboard: on the selected wall, else on the first one of the room that has space. */
  addHere(type) {
    const M = this.model, s = this.sel, rooms = s && s.key ? [M.room(s.key)] : M.rooms; let i = -1;
    M.step(() => {
      for (const r of rooms) for (let k = 0; k < r.pts.length && i < 0; k++) {
        if (s && s.kind === 'wall' && k !== s.i) continue;
        const w = edge(r.pts, k), n = M.openings.length, j = M.addOpening(type, (w.p[0] + w.q[0]) / 2, (w.p[1] + w.q[1]) / 2, 2); if (j < 0) continue;
        const f = M.openingInfo(j), t = [runT(f.run, w.p), runT(f.run, w.q)].sort((a, b) => a - b);
        if (f.a >= t[0] - 1 && f.b <= t[1] + 1) i = j; else M.openings.length = n;                  // it had to go beside, on another room's piece
      }
      return i >= 0;
    });
    if (i < 0) this.say(`No space left for a ${type} here`); else this.sel = { kind: 'opening', o: i };
    this.refresh(true); this.svg.focus({ preventScroll: true });
  }
  snapPoint(p, lines, tol, step) { const x = snapValue(p.x, lines.xs, tol, step), y = snapValue(p.y, lines.ys, tol, step); return { x: x.v, y: y.v, gx: x.hit, gy: y.hit }; }

  up(e, cancelled) {
    const g = this.g, had = this.ptr.delete(e.pointerId);
    if (!had || !g) return;
    if (g.type === 'pinch') { if (!this.ptr.size) this.g = null; return; }
    this.g = null; this.guides = [];
    if (g.type === 'rule' || g.type === 'pic') { if (cancelled) this.unpicture(g); else if (g.moved && g.type === 'pic') keepPicture(this.pic); this.refresh(true);
      const e = g.type === 'rule' && this.rule && g.moved && g.kind === 'mouse' && this.insp.querySelector('[data-f=rl]'); if (e) e.focus(); return; }
    if (cancelled) { this.model.cancel(); this.ghost = this.put = null; this.refresh(true); return; }
    if (g.type === 'place') { this.place(this.at(e), e.altKey); return; }
    if (!g.moved) { this.tap(g); return; }
    if (g.type === 'new') {
      const r = this.ghost; this.ghost = null;
      let key = null; if (r) this.model.step(() => { key = this.model.addRoom(...r); return key !== null; });
      if (key) { this.sel = { kind: 'room', key }; this.setTool('select'); this.reveal(key); } else this.say('Too small: a room is at least 50 × 50 cm');
    } else if (g.type !== 'pan') {
      this.model.end();
      if (g.last && (g.type === 'wall' || g.type === 'corner')) this.reselect(g);
    }
    this.refresh(true);
  }
  /** After a drag the numbering of the walls may be another: finds the same wall or corner again. */
  reselect(g) {
    const r = this.model.room(g.hit.key), mid = (pts, i) => { const w = edge(pts, i); return [(w.p[0] + w.q[0]) / 2, (w.p[1] + w.q[1]) / 2]; };
    if (!r) { this.sel = null; return; }
    const at = g.type === 'wall' ? mid(g.pts, g.hit.i) : g.pts[g.hit.i], want = [at[0] + g.last[0], at[1] + g.last[1]];
    let best = -1, d = Infinity;
    r.pts.forEach((p, i) => { const c = g.type === 'wall' ? mid(r.pts, i) : p, q = Math.hypot(c[0] - want[0], c[1] - want[1]); if (q < d) { d = q; best = i; } });
    this.sel = { kind: g.type, key: r.key, i: best };
  }
  /** The line or the picture as they were before the gesture. */
  unpicture(g) { if (g.type === 'rule') this.rule = g.was; else if (g.type === 'pic') [this.pic.x, this.pic.y] = g.at; }
  stop() { if (this.g) this.unpicture(this.g); this.model.cancel(); this.g = null; this.ghost = this.put = null; this.guides = []; this.draw(); }

  tap(g) {
    if (g.type === 'new') {
      const s = this.snapPoint(g.p, snapLines(this.model.rooms), SNAP_PX / this.view.k, this.grid); let key = null;
      this.model.step(() => { key = this.model.addRoom(s.x, s.y, NEW_ROOM + this.model.half * 2, NEW_ROOM + this.model.half * 2); return key !== null; });
      this.sel = key ? { kind: 'room', key } : null; this.setTool('select'); if (key) this.reveal(key);
    } else { const h = g.tapped || g.hit; this.sel = !h ? null : h.o !== undefined ? { kind: 'opening', o: h.o } : h.kind === 'dev' ? { kind: 'dev', key: h.key, list: h.list, entity: h.entity }
      : h.kind === 'room' && this.onDevices ? { kind: 'devices', key: h.key } : { ...h }; }
    this.refresh(true);
  }
  cursor(p) {
    const sel = this.sel, [rc, rw] = REACH.mouse.map(v => v / this.view.k);
    if (LABEL[this.tool]) { this.put = this.preview(p); this.draw(); }
    const rh = this.tool !== 'select' ? null : hitTest(this.model.rooms, p.x, p.y, this.wallKey, rc, rw), dh = this.tool === 'select' && hitSpot(this.model, p.x, p.y, null, SPOT_PX.mouse / this.view.k), on = this.tool !== 'select' ? null : hitOpening(this.model, p.x, p.y, sel && sel.kind === 'opening' ? sel.o : null, rc, rw), h = nearer(rh, on, rc), oh = h === on ? on : null;
    let c = this.tool === 'add' || this.tool === 'ruler' ? 'crosshair' : this.tool === 'picmove' ? 'move' : this.tool !== 'select' ? (this.put ? 'copy' : 'not-allowed') : !h ? 'grab' : h.kind === 'room' ? 'move' : 'nwse-resize';
    if (oh) { const d = this.model.span(oh.o).run.d; c = oh.kind === 'opening' ? 'pointer' : Math.abs(d[0]) > 0.9 ? 'ew-resize' : Math.abs(d[1]) > 0.9 ? 'ns-resize' : 'move'; }
    if (h && h.kind === 'wall') { const n = edge(this.model.room(h.key).pts, h.i).n; c = Math.abs(n[0]) > 0.9 ? 'ew-resize' : Math.abs(n[1]) > 0.9 ? 'ns-resize' : 'move'; }
    if (dh && !(h && ['corner', 'end'].includes(h.kind) && h.d <= dh.d)) c = 'pointer'; else if (h && h.kind === 'room' && this.onDevices) c = 'default';
    if (this.svg.style.cursor !== c) this.svg.style.cursor = c;
  }

  // ---------------------------------------------------------------- buttons and keys
  setTool(t) { this.tool = t; this.put = null; if (t !== 'ruler') this.rule = null; this.svg.style.cursor = t === 'add' || t === 'ruler' ? 'crosshair' : t === 'picmove' ? 'move' : ''; }
  act(a, b) {
    const M = this.model, s = this.sel, key = s && s.key; this._msg = null;
    if (a === 'undo' || a === 'redo') {
      const n = M.openings.length; M[a]();
      if (s && s.kind === 'opening') { if (M.openings.length !== n) this.sel = null; } else if (key && !M.room(key)) this.sel = null; else if (s && ['wall', 'corner'].includes(s.kind)) this.sel = { kind: 'room', key };
    }
    else if (a === 'add') { this.setTool(this.tool === 'add' ? 'select' : 'add'); if (this.tool === 'add') { this.sel = null; this.dlg.classList.remove('v3'); } }
    else if (LABEL[a]) { this.setTool(this.tool === a ? 'select' : a); if (this.tool === a) { this.sel = null; this.dlg.classList.remove('v3'); } }
    else if (a === 'doorhere') return this.addHere('door');
    else if (a === 'windowhere') return this.addHere('window');
    else if (a === 'fit') return this.fit();
    else if (a === 'in' || a === 'out') return this.zoom(a === 'in' ? 1.35 : 1 / 1.35);
    else if (a === 'v2' || a === 'v3') { this.dlg.classList.toggle('v3', a === 'v3'); this.show3d(0); }
    else if (a === 'cancel') { if (!M.changed || b.classList.contains('arm')) return this.close(); return this.arm(b, 'Discard changes?'); }
    else if (a === 'done') return this.done();
    else if (a === 'pick') { this.sel = { kind: 'room', key: b.dataset.key }; this.reveal(b.dataset.key); }
    else if (a === 'none') this.sel = null;
    else if (a === 'room') this.sel = { kind: 'room', key };
    else if (a === 'devices') this.sel = { kind: 'devices', key };
    else if (a === 'orphans') this.sel = { kind: 'orphans' };
    else if (a === 'pic') this.sel = { kind: 'pic' };
    else if (a === 'picfile') { this.$('input[type=file]').click(); return; }
    else if (a === 'piclast') { this.pic = lastPicture(); if (this.pic) { this.showPicture(); this.fit(); } else { forgetPicture(); this.say('The last picture is no longer there'); } }
    else if (a === 'ruler' || a === 'picmove') { this.pic.on = true; this.dlg.classList.remove('v3'); this.setTool(this.tool === a ? 'select' : a); }
    else if (a === 'rlset') return this.setScale(parseFloat(this.$('[data-f=rl]').value.replace(',', '.')));
    else if (a === 'picturn') { this.pic = turnPicture(this.pic); this.rule = null; keepPicture(this.pic); this.fit(); }
    else if (a === 'pichide') { this.pic.on = !this.pic.on; this.setTool('select'); }
    else if (a === 'picdel') { this.pic = null; forgetPicture(); this.setTool('select'); this.showPicture(); }
    else if (a === 'place') { const { e, l } = b.dataset; if (!M.spot(key, l, e)) M.step(() => M.place(key, l, e, this.freeSpot(M.room(key), l), this.roomIds(M.room(key)).filter(id => id.startsWith('climate.')))); this.sel = { kind: 'dev', key, list: l, entity: e }; this.dlg.classList.remove('v3'); this.reveal(key); }
    else if (a === 'unplace') { M.step(() => M.unplace(key, s.list, s.entity, this.roomIds(M.room(key)))); this.sel = { kind: 'devices', key }; }
    else if (a === 'hide') M.step(() => M.hide(key, b.dataset.e, !M.isHidden(key, b.dataset.e)));
    else if (a === 'hideall') { const d = this.sections[+b.dataset.v].domains, l = this.roomIds(M.room(key)).filter(id => d.includes(domainOf(id))), on = l.some(id => !M.isHidden(key, id)); M.step(() => { for (const id of l) if (M.isHidden(key, id) !== on) M.hide(key, id, on); }); }
    else if (a === 'more') { const k = `${key} ${b.dataset.v}`; if (!this._long.delete(k)) this._long.add(k); this._sig = null; }
    else if (a === 'copy') { let k = null; M.step(() => { k = M.duplicate(key); return !!k; }); if (k) { this.sel = { kind: 'room', key: k }; this.reveal(k); } }
    else if (a === 'del') this.remove();
    else if (a === 'split') { let i = -1; M.step(() => { i = M.splitWall(key, s.i); return i >= 0; }); if (i >= 0) { this.sel = { kind: 'wall', key, i }; this.say('Drag this half: the room gets a step'); } else this.say('This wall is too short to split'); }
    else if (a === 'uncorner') { if (M.step(() => M.removeCorner(key, s.i))) this.sel = { kind: 'room', key }; else this.say('This corner is needed: without it the room would fold on itself'); }
    else if (a === 'floor') M.step(() => M.setProp(key, 'floor', b.dataset.v));
    else if (a === 'loose') { M.step(() => M.dropLoose() > 0); }
    else if (a === 'clear') { if (!b.classList.contains('arm')) return this.arm(b, 'Delete every room?'); M.step(() => M.clear()); this.sel = null; }
    this.refresh(true);
  }
  /** A new room to the right of the plan, for those who draw with the keyboard: then the arrows move it. */
  addBeside() {
    const pts = this.model.rooms.flatMap(r => r.pts), b = pts.length ? bbox(pts) : { x2: 0, y1: 0 }; let key = null;
    this.model.step(() => { key = this.model.addRoom(b.x2, b.y1, NEW_ROOM + this.model.half * 2, NEW_ROOM + this.model.half * 2); return key !== null; });
    if (!key) return;
    this.sel = { kind: 'room', key }; this.setTool('select'); this.refresh(true); this.reveal(key); this.draw(); this.svg.focus({ preventScroll: true });
  }
  /** Asks again on the button itself: a second tap within 4 seconds does it. */
  arm(b, text) {
    if (b.classList.contains('arm')) return;
    const was = b.innerHTML; b.classList.add('arm'); b.textContent = text; clearTimeout(this._tArm);
    this._tArm = setTimeout(() => { b.classList.remove('arm'); b.innerHTML = was; }, 4000);
  }
  remove() {
    const s = this.sel; if (!s) return;
    if (s.kind === 'corner') return this.act('uncorner');
    if (s.kind === 'dev') return this.act('unplace');
    if (['devices', 'orphans', 'pic'].includes(s.kind)) return;
    if (s.kind === 'opening') { const t = LABEL[this.model.openings[s.o].raw.type || 'door']; this.model.step(() => this.model.removeOpening(s.o)); this.sel = null; this.say(`${t} deleted. Undo brings it back`); return; }
    const name = this.model.name(this.model.room(s.key)); let n = 0;
    this.model.step(() => { n = this.model.remove(s.key); });
    this.sel = null; this.say(`${name} deleted${n ? ` with ${plural(n, 'door or window', 'doors and windows')}` : ''}. Undo brings it back`);
  }
  escape() {
    if (this.g) this.stop();
    else if (this.tool !== 'select') { this.setTool('select'); this.refresh(true); }
    else if (this.sel) { const { kind, key } = this.sel; this.sel = kind === 'dev' ? { kind: 'devices', key } : kind === 'devices' ? { kind: 'room', key } : null; this.refresh(true); }
    else this.act('cancel', this.$('[data-a=cancel]'));
  }
  key(e) {
    e.stopPropagation();
    const typing = e.target.matches && e.target.matches('input,select'), k = e.key.toLowerCase();
    if (e.key === 'Escape') { e.preventDefault(); if (typing) e.target.blur(); else this.escape(); return; }
    if (typing) return;
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); this.act(k === 'y' || e.shiftKey ? 'redo' : 'undo'); return; }
    const s = this.sel, M = this.model; if (!s) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(); this.refresh(true); return; }
    const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!a || e.target !== this.svg) return;
    e.preventDefault(); const d = e.shiftKey ? 1 : this.grid, dx = a[0] * d, dy = a[1] * d;
    if (s.kind === 'pic') { if (this.pic && this.pic.on) { this.pic.x += dx; this.pic.y += dy; keepPicture(this.pic); this.draw(); } return; }
    if (s.kind === 'opening') {
      const f = M.span(s.o), by = f ? f.run.d[0] * dx + f.run.d[1] * dy : 0;
      if (by) M.step(() => M.slideOpening(s.o, ...runPoint(f.run, (f.a + f.b) / 2 + by), 3)); this.refresh(true); return;
    }
    if (s.kind === 'dev') { const x = M.spot(s.key, s.list, s.entity), c = openingCentre(x); M.step(() => this.moveDev(s, [c[0] + dx, c[1] + dy], 0)); this.refresh(true); return; }
    if (!['room', 'wall', 'corner'].includes(s.kind)) return;
    const g = { type: s.kind, hit: s, pts: M.room(s.key).pts, last: [dx, dy] };
    if (s.kind === 'room') M.step(() => M.moveRoom(s.key, dx, dy));
    else if (s.kind === 'corner') { if (M.step(() => M.moveCorner(s.key, s.i, dx, dy, { linked: this.linked, free: this.free }))) this.reselect(g); }
    else { const n = edge(g.pts, s.i).n, by = dx * n[0] + dy * n[1]; if (by && M.step(() => M.moveWall(s.key, s.i, by, this.linked))) this.reselect(g); }
    this.refresh(true);
  }
  input(e) {
    const f = e.target.dataset.f, M = this.model, s = this.sel, v = e.target.value; if (!f) return;
    this._msg = null;
    const num = parseFloat(String(v).replace(',', '.')); let ok = true, was = -1;
    if (s && s.kind === 'pic') {
      if (f === 'po') keepPicture(this.pic);
      else if (f === 'rl' && v.trim() !== '') this.setScale(num);
      return;
    }
    if (s && s.kind === 'dev') {
      const on = e.target.checked, len = v.trim() === '' ? null : num;
      if (f === 'strip') M.step(() => M.setStrip(s.key, s.entity, on));
      else if (f === 'spread') M.step(() => M.setSpread(s.key, s.entity, e.target.dataset.k, on));
      else if (len === null || (len >= 0 && (f === 'height' || len > 0))) M.step(() => M.setSpot(s.key, s.list, s.entity, f, len)); else this.say('A measure in centimetres is needed here');
      this.refresh(true); return;
    }
    if (s && s.kind === 'opening') {
      const o = s.o;
      if (f === 'ow') ok = M.step(() => M.setOpeningWidth(o, num)) || Math.abs(num - M.openingInfo(o).width) < 0.05;
      else if (f === 'ol' || f === 'or') ok = M.step(() => M.setOpeningGap(o, f === 'ol' ? 0 : 1, num)) || Math.abs(num - M.openingInfo(o)[f === 'ol' ? 'left' : 'right']) < 0.05;
      else if (f === 'floor0') M.step(() => M.setOpening(o, 'sill', e.target.checked ? 0 : null));
      else M.step(() => M.setOpening(o, f, v.trim()));
      if (!ok) this.say(num >= 0 ? 'It does not fit there: there is not enough free wall' : 'A measure in centimetres is needed here');
      this.refresh(true); return;
    }
    if (f === 'linked') this.linked = e.target.checked;
    else if (f === 'free') this.free = e.target.checked;
    else if (f === 'grid') this.grid = +v;
    else if (f === 'name') M.step(() => M.setProp(s.key, 'name', v.trim()));
    else if (f === 'terrace') M.step(() => { M.setProp(s.key, 'walls', e.target.checked ? false : null); M.setProp(s.key, 'railing', e.target.checked ? true : null); });
    else if (f === 'area') {
      const r = M.room(s.key), a = this.areas().find(x => x.id === v), auto = r.fresh && /^Room( \d+)?$/.test(r.raw.name || '');
      M.step(() => { M.setProp(s.key, 'area', v); if (a && auto) M.setProp(s.key, 'name', a.name); });
    } else if (f === 'w' || f === 'h') {
      // the right wall and the bottom wall move: the top left corner stays
      const r = M.room(s.key), i = r.pts.findIndex((p, k) => { const d = edge(r.pts, k).d; return f === 'w' ? d[0] > 0.99 : d[1] > 0.99; });
      was = M.inside(r).L[i]; ok = M.step(() => M.setInsideLength(s.key, i, num, this.linked));
    } else if (f === 'len') {
      const r = M.room(s.key), w = edge(r.pts, s.i), g = { type: 'wall', hit: s, pts: r.pts }; was = M.inside(r).L[s.i]; g.last = [w.d[0] * (num - was) / 2, w.d[1] * (num - was) / 2];
      ok = M.step(() => M.setInsideLength(s.key, s.i, num, this.linked)); if (ok) this.reselect(g);
    }
    if (ok && s && 'whlen'.includes(f)) this.reveal(s.key);
    if (!ok && Number.isFinite(num) && Math.abs(num - was) > 0.05) this.say('This length does not fit: a room next to it would have no space left');
    this.refresh(true);
  }
  // ---------------------------------------------------------------- the picture to trace
  async openPicture(file) {
    this.say('Reading the picture…'); let p;
    try { p = await readPicture(file); } catch (e) { if (!this._closed) this.say('This file is not a picture. For a PDF, take a screenshot of the page', true); return; }
    if (this._closed) return;
    const pts = this.model.rooms.flatMap(r => r.pts);
    this.pic = { ...placePicture(p.w, p.h, pts.length ? bbox(pts) : null), src: p.src }; keepPicture(this.pic, true);
    this._msg = null; this.sel = { kind: 'pic' }; this.dlg.classList.remove('v3'); this.showPicture(); this.setTool('ruler'); this.fit(); this.refresh(true);
  }
  setScale(len) {
    const n = this.rule && scalePicture(this.pic, ...this.rule, len);
    if (!n || len < 30) { this.say(len > 0 ? 'In centimetres, please: 4.2 metres are 420' : 'A length in centimetres is needed here'); this.refresh(true); return; }
    this.pic = n; keepPicture(n); const rooms = this.model.rooms.length;
    // an empty plan: straight to the first room; else the picture has to go under the rooms
    this.setTool(rooms ? 'picmove' : 'add'); if (!rooms) this.sel = null;
    this.fit(); this.refresh(true); this.say(rooms ? 'The scale is right. Now drag the picture under the rooms' : 'The scale is right. Drag along the middle of the walls to draw the first room');
    this.svg.focus({ preventScroll: true });
  }
  showPicture() { const e = this.$('.pic'); if (this.pic) e.src = this.pic.src; else e.removeAttribute('src'); this.drawPicture(); }
  /** Not in the SVG, which is written again at every frame: the picture is only moved. */
  drawPicture() {
    const e = this.$('.pic'), p = this.pic, v = this.view; e.hidden = !(p && p.on); if (e.hidden || !v) return;
    e.style.opacity = p.o; e.style.width = `${p.w}px`; e.style.transform = `translate(${((p.x - v.x) * v.k).toFixed(2)}px,${((p.y - v.y) * v.k).toFixed(2)}px) rotate(${p.a}rad) scale(${p.s * v.k})`;
  }
  panelPicture() {
    const p = this.pic, head = `<h3><button class="ic" data-a="none" aria-label="All rooms" title="All rooms">${icon('arrow-left')}</button><span>Picture to trace</span></h3>`;
    const keep = '<p>It stays in this browser: it is not sent anywhere and it does not go in the card.</p>';
    if (!p) return `${head}<p>A photo or a scan of your plan, taken straight from above. For a PDF, take a screenshot of the page.</p>
      <div class="bt"><button class="pri" data-a="picfile">${icon('image-plus-outline')}Choose a picture</button>${hasPicture() ? `<button data-a="piclast">${icon('history')}The last one</button>` : ''}</div>${keep}`;
    const on = t => (this.tool === t ? 'class="on" aria-pressed="true"' : 'aria-pressed="false"');
    return `${head}${this.tool === 'ruler' ? (this.rule ? `<label class="f"><span>How long is this line? (cm)</span><span class="go"><input type="text" inputmode="decimal" enterkeyhint="done" data-f="rl" placeholder="for example 420"><button class="pri" data-a="rlset">Set</button></span></label><p>You can still drag its two ends. If it is nearly straight, the picture is straightened too.</p>`
      : '<p>Draw a line along a wall you know the length of: the longer, the better. With two fingers you move and zoom.</p>') : ''}
      <div class="bt"><button data-a="ruler" ${on('ruler')}>${icon('ruler')}${p.scaled ? 'Scale' : 'Set the scale'}</button><button data-a="picmove" ${on('picmove')}>${icon('cursor-move')}Move</button><button data-a="picturn">${icon('rotate-right')}Turn</button></div>
      <label class="f" style="margin-top:14px"><span>Picture strength</span><input type="range" min="10" max="100" data-f="po" value="${Math.round(p.o * 100)}"></label>
      <div class="bt"><button data-a="pichide">${icon(p.on ? 'eye-off-outline' : 'eye-outline')}${p.on ? 'Hide' : 'Show'}</button><button data-a="picfile">${icon('image-plus-outline')}Another</button><button class="bad" data-a="picdel">${icon('delete-outline')}Remove</button></div>${keep}`;
  }
  done() {
    const p = this.model.problem();
    if (p) { this.say(this.model.loose().length ? 'Some doors or windows are on no wall: remove them or put the wall back' : p, true); this.sel = null; this.refresh(true); return; }
    const c = this.model.toConfig(), changed = this.model.changed; this.close();
    if (changed && this.opts.onDone) this.opts.onDone(c);
  }
  say(text, warn = false) { this._msg = { text, warn }; clearTimeout(this._tMsg); this._tMsg = setTimeout(() => { this._msg = null; if (this.dlg.isConnected) this.hint(); }, 5000); this.hint(); }
  hint() {
    const h = this.$('.hint'), m = this._msg, s = this.sel; h.classList.toggle('warn', !!(m && m.warn));
    const t = m ? m.text : this.tool === 'ruler' ? (this.rule ? 'Now type its length' : 'Draw a line along a wall you know the length of') : this.tool === 'picmove' ? 'Drag the picture under the rooms' : LABEL[this.tool] ? `Tap a wall to put the ${this.tool}` : s && s.kind === 'opening' ? 'Drag it along the wall, or its ends to change the width' : s && s.kind === 'dev' ? 'Drag it where it is in the room' : this.onDevices ? 'Give lamps and climate units their place' : this.tool === 'add' ? 'Drag to draw a room, or tap to drop one of 3 × 3 m'
      : !this.model.rooms.length ? 'Press “Room”, then drag on the grid to draw the first one'
      : !s || !s.key ? 'Tap a room, a door or a window to change it' : s.kind === 'wall' ? 'Drag the wall, or type its length' : s.kind === 'corner' ? 'Drag the corner' : 'Drag the room, its walls or its corners';
    if (h.dataset.t !== t) { h.dataset.t = t; h.innerHTML = `<span>${esc(t)}</span>`; }
  }

  // ---------------------------------------------------------------- drawing
  refresh(all) {
    const M = this.model;
    if (this.sel && this.sel.kind === 'opening') { if (!M.openings[this.sel.o]) this.sel = null; }
    else if (this.sel && ['orphans', 'pic'].includes(this.sel.kind)) { /* no room */ }
    else if (this.onDevices) { const { kind, key, list, entity } = this.sel; if (!M.room(key)) this.sel = null; else if (kind === 'dev' && !M.spots().some(q => q.key === key && q.list === list && q.entity === entity)) this.sel = { kind: 'devices', key }; }
    else if (this.sel) { const r = M.room(this.sel.key); if (!r) this.sel = null; else if (this.sel.kind !== 'room' && !(this.sel.i < r.pts.length)) this.sel = { kind: 'room', key: r.key }; }
    if (['ruler', 'picmove'].includes(this.tool) && !(this.pic && this.sel && this.sel.kind === 'pic')) this.setTool('select');
    if (all) { this._loose = M.loose(); this._over = M.overlaps(); }
    this.$('[data-a=undo]').disabled = !M.canUndo; this.$('[data-a=redo]').disabled = !M.canRedo; this.$('[data-a=done]').disabled = !M.rooms.length;
    for (const t of ['add', 'door', 'window']) this.$(`.tools [data-a=${t}]`).classList.toggle('on', this.tool === t);
    this.$('[data-a=add]').classList.toggle('pri', this.tool === 'select'); for (const t of ['door', 'window']) this.$(`.tools [data-a=${t}]`).disabled = !M.rooms.length;
    const v3 = this.dlg.classList.contains('v3'); this.$('[data-a=v2]').classList.toggle('on', !v3); this.$('[data-a=v3]').classList.toggle('on', v3);
    // a button that has just been disabled keeps the focus but gets no more keys: back to the plan
    const f = this.dlg.getRootNode().activeElement; if (f && f.disabled) this.svg.focus({ preventScroll: true });
    this.draw(); this.inspector(); this.hint(); this.show3d(60);
  }
  /** Brings a room into view when a part of it is outside: moves the plan, or shows it whole when that is not enough. */
  reveal(key) {
    const r = this.model.room(key), v = this.view; if (!r || !v) return;
    const b = bbox(r.pts), m = 44 / v.k, W = this.w / v.k, H = this.h / v.k;
    if (b.w + m * 2 > W || b.h + m * 2 > H) { if (b.x1 < v.x || b.y1 < v.y || b.x2 > v.x + W || b.y2 > v.y + H) this.fit(); return; }
    const x = Math.min(b.x1 - m, Math.max(v.x, b.x2 + m - W)), y = Math.min(b.y1 - m, Math.max(v.y, b.y2 + m - H));
    if (Math.abs(x - v.x) > 0.5 || Math.abs(y - v.y) > 0.5) { v.x = x; v.y = y; this._touched = true; }
  }

  draw() {
    const v = this.view; if (!v || !this.w) return;
    const X = x => ((x - v.x) * v.k).toFixed(1), Y = y => ((y - v.y) * v.k).toFixed(1), P = p => `${X(p[0])},${Y(p[1])}`, S = this.sel, T = +(this.model.base.wall_thickness) || DEFAULTS.wall_thickness;
    const pic = !!(this.pic && this.pic.on); this.drawPicture();                       // the rooms let the picture show through
    let o = this.gridLines(X, Y);
    const rooms = [...this.model.rooms].sort((a, b) => (S && a.key === S.key ? 1 : 0) - (S && b.key === S.key ? 1 : 0)), bad = new Set((this._over || []).flat());
    for (const r of rooms) o += `<polygon points="${r.pts.map(P).join(' ')}" fill="${this.floor(r)}" fill-opacity="${(S && S.key === r.key ? 0.62 : 0.4) * (pic ? 0.45 : 1)}"/>`;
    const tw = Math.max(2, T * v.k).toFixed(1);
    for (const r of rooms) o += `<polygon points="${r.pts.map(P).join(' ')}" fill="none" stroke="${bad.has(r.key) ? '#ff8d7a' : '#dcd7cd'}" stroke-width="${r.raw.walls === false ? 1.5 : tw}" stroke-linejoin="miter"${pic ? ' stroke-opacity=".8"' : ''}${r.raw.walls === false ? ' stroke-dasharray="6 5"' : ''}/>`;
    o += this.drawOpenings(X, Y, T * v.k);
    for (const r of rooms) {
      const c = labelPoint(r.pts), b = bbox(r.pts), name = this.model.name(r), wpx = b.w * v.k, hpx = b.h * v.k; if (wpx < 34 || hpx < 22) continue;
      const fs = Math.max(10.5, Math.min(15, wpx / Math.max(6, name.length * 0.62))), txt = name.length * fs * 0.56 > wpx * 0.98 ? `${name.slice(0, Math.max(3, Math.floor(wpx / (fs * 0.6)) - 1))}…` : name;
      o += `<g text-anchor="middle" fill="#fff" paint-order="stroke" stroke="#0d1218" stroke-width="3" stroke-opacity=".55"><text x="${X(c[0])}" y="${Y(c[1])}" font-size="${fs.toFixed(1)}" font-weight="600">${esc(txt)}</text>${
        hpx > 48 && wpx > 52 ? `<text x="${X(c[0])}" y="${(+Y(c[1]) + 16).toFixed(1)}" font-size="11.5">${m2(this.model.inside(r).area)}</text>` : ''}</g>`;
    }
    o += this.drawSpots(X, Y);
    for (const [axis, c] of this.guides) o += axis === 'x' ? `<line x1="${X(c)}" x2="${X(c)}" y1="0" y2="${this.h}" class="gd"/>` : `<line y1="${Y(c)}" y2="${Y(c)}" x1="0" x2="${this.w}" class="gd"/>`;
    const r = S && this.model.room(S.key);
    if (r && this.onDevices) o += `<polygon points="${r.pts.map(P).join(' ')}" fill="none" stroke="#ffb35c" stroke-width="2" stroke-opacity=".7"/>`; else if (r) o += this.drawSelection(r, X, Y, P); else if (S && S.kind === 'opening') o += this.drawOpening(S.o, P, T);
    if (this.put) o += `<line x1="${X(this.put.a[0])}" y1="${Y(this.put.a[1])}" x2="${X(this.put.b[0])}" y2="${Y(this.put.b[1])}" stroke="#ffb35c" stroke-width="${Math.max(6, T * v.k + 3).toFixed(1)}" stroke-opacity=".85"/>`;
    if (this.ghost) {
      const [x, y, w, h] = this.ghost;
      o += `<rect x="${X(x)}" y="${Y(y)}" width="${(w * v.k).toFixed(1)}" height="${(h * v.k).toFixed(1)}" fill="#ffb35c" fill-opacity=".22" stroke="#ffb35c" stroke-width="2"/>${this.tag(+X(x + w / 2), +Y(y) - 15, cm(Math.max(0, w - T)))}${this.tag(+X(x) - 24, +Y(y + h / 2), cm(Math.max(0, h - T)))}`;
    }
    if (this.rule) {
      const [a, b] = this.rule.map(c => [X(c[0]), Y(c[1])]);
      o += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#0d1218" stroke-width="6" stroke-opacity=".5"/><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#ff7a3c" stroke-width="2.5"/>`;
      for (const c of [a, b]) o += `<circle cx="${c[0]}" cy="${c[1]}" r="11" fill="#ff7a3c" fill-opacity=".18" stroke="#ff7a3c" stroke-width="2.5"/><circle cx="${c[0]}" cy="${c[1]}" r="1.8" fill="#ff7a3c"/>`;   // the ring leaves the corner in sight
    }
    this.svg.innerHTML = `<style>.gd{stroke:#6fd0ff;stroke-width:1.2;stroke-dasharray:5 4}</style>${o}`;
  }
  floor(r) { const f = r.raw.floor; if (FLOOR_LOOK[f]) return FLOOR_LOOK[f][0]; return typeof f === 'string' && /^#?[0-9a-f]{6}$/i.test(f) ? `#${f.replace('#', '')}` : FLOOR_LOOK.wood[0]; }
  gridLines(X, Y) {
    const v = this.view, step = v.k * 100 > 18 ? 100 : v.k * 500 > 18 ? 500 : 1000, fine = v.k * 10 > 9 ? 10 : v.k * 50 > 14 && step === 100 ? 50 : 0; let o = '';
    const lines = (s, col) => { let d = '';
      for (let x = Math.ceil(v.x / s) * s; x < v.x + this.w / v.k; x += s) d += `M${X(x)} 0V${this.h}`;
      for (let y = Math.ceil(v.y / s) * s; y < v.y + this.h / v.k; y += s) d += `M0 ${Y(y)}H${this.w}`;
      return `<path d="${d}" stroke="${col}" stroke-width="1" fill="none"/>`; };
    if (fine) o += lines(fine, 'rgba(255,255,255,.035)');
    return `${o}${lines(step, 'rgba(255,255,255,.085)')}`;
  }
  drawOpenings(X, Y, T) {
    const loose = new Set(this._loose || []), ok = this.model.openings.filter((_, i) => !loose.has(i)).map(q => { const { id, ...raw } = q.raw; return raw; }); let list = [], o = '';
    const cfg = { ...this.model.toConfig(), openings: ok };
    try { list = buildPlan(normalizeConfig(cfg)).openings; } catch (e) { /* half-way through a drag: the next frame draws them */ }
    for (const w of list) {
      const c = `x1="${X(w.a[0])}" y1="${Y(w.a[1])}" x2="${X(w.b[0])}" y2="${Y(w.b[1])}"`;
      o += `<line ${c} stroke="#0d1218" stroke-width="${(Math.max(2, T) + 1).toFixed(1)}"/>`;
      if (w.type === 'window') o += `<line ${c} stroke="#7cc4f0" stroke-width="${Math.max(2, T * 0.45).toFixed(1)}"/>`;
      else if (w.type === 'door') o += `<line ${c} stroke="#c79a62" stroke-width="${Math.max(1.5, T * 0.28).toFixed(1)}"/>`;
    }
    this.model.openings.forEach((q, i) => { if (!loose.has(i)) return; const c = q.raw.at || q.raw.from; o += `<circle cx="${X(c[0])}" cy="${Y(c[1])}" r="8" fill="#ff6d57"/><text x="${X(c[0])}" y="${+Y(c[1]) + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">!</text>`; });
    return o;
  }
  /** Lamps, LED strips and climate units; the selected one with the reach of its light and its name. */
  drawSpots(X, Y) {
    const S = this.sel, k = this.view.k; let o = '', top = '';
    for (const s of this.model.spots()) {
      const on = S && S.kind === 'dev' && S.key === s.key && S.list === s.list && S.entity === s.entity, c = openingCentre(s), x = +X(c[0]), y = +Y(c[1]), q = on ? 1.25 : 1, line = on ? '#fff' : '#0d1218'; let m = '';
      if (on && s.list === 'lights') {
        const r = (this.model.spot(s.key, s.list, s.entity).radius || (s.at ? 220 : 130)) * k;          // the light stops at the walls
        m += `<clipPath id="fpe-in"><polygon points="${this.model.room(s.key).pts.map(p => `${X(p[0])},${Y(p[1])}`).join(' ')}"/></clipPath><g clip-path="url(#fpe-in)">`;
        m += s.at ? `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="#ffd28a" fill-opacity=".13" stroke="#ffd28a" stroke-opacity=".5" stroke-dasharray="4 4"/>`
          : `<line x1="${X(s.from[0])}" y1="${Y(s.from[1])}" x2="${X(s.to[0])}" y2="${Y(s.to[1])}" stroke="#ffd28a" stroke-opacity=".15" stroke-width="${(r * 2).toFixed(1)}" stroke-linecap="round"/>`;
        m += '</g>';
      }
      if (s.from) {
        m += `<line x1="${X(s.from[0])}" y1="${Y(s.from[1])}" x2="${X(s.to[0])}" y2="${Y(s.to[1])}" stroke="${line}" stroke-width="9" stroke-linecap="round"/><line x1="${X(s.from[0])}" y1="${Y(s.from[1])}" x2="${X(s.to[0])}" y2="${Y(s.to[1])}" stroke="#ffd28a" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 8"/>`;
        if (on) for (const p of [s.from, s.to]) m += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="7.5" fill="#0d1218" stroke="#ffb35c" stroke-width="2.5"/>`;
      } else if (s.list === 'lights') m += `<circle cx="${x}" cy="${y}" r="${10 * q}" fill="#ffd28a" stroke="${line}" stroke-width="2"/><path transform="translate(${x} ${y}) scale(${q})" d="M-2.5 4.5h5M-1.5 6.6h3M-2.4 2.8C-2.4 1.4-4 .6-4-1.4a4 4 0 0 1 8 0C4 .6 2.4 1.4 2.4 2.8Z" fill="none" stroke="#3a2608" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
      else m += `<g transform="translate(${x} ${y}) scale(${q})"><rect x="-13" y="-9" width="26" height="18" rx="4.5" fill="#8ad0ff" stroke="${line}" stroke-width="2"/><path d="M-9-3.5H9M-7 .5c-1 1.6 1 2.8 0 4.6M0 .5c-1 1.6 1 2.8 0 4.6M7 .5c-1 1.6 1 2.8 0 4.6" fill="none" stroke="#0c2f47" stroke-width="1.4" stroke-linecap="round"/></g>`;
      if (on) top += m + this.tag(x, y - 26, esc(this.nameOf(s.entity)), true); else o += m;
    }
    return o + top;
  }
  /** The selected door or window: its two ends to drag, its width and the wall left on each side. */
  drawOpening(i, P, T) {
    const f = this.model.openingInfo(i); if (!f) return '';
    const { run, a, b } = f, px = t => P(runPoint(run, t)).split(',').map(Number), A = px(a), B = px(b), w = Math.max(6, T * this.view.k + 3), h = this.model.half;
    let o = `<line x1="${A[0]}" y1="${A[1]}" x2="${B[0]}" y2="${B[1]}" stroke="#ffb35c" stroke-width="${w.toFixed(1)}"/>`;
    const gap = (u, v, val) => { if ((v - u) * this.view.k < 16 || !val) return; const p = px(u), q = px(v); o += `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="#6fd0ff" stroke-width="2" stroke-dasharray="4 3"/>`;
      if ((v - u) * this.view.k > 34) o += this.tag((p[0] + q[0]) / 2 + run.n[0] * 22, (p[1] + q[1]) / 2 + run.n[1] * 19, cm(val)); };
    gap(f.before + h, a, f.left); gap(b, f.after - h, f.right);
    for (const p of [A, B]) o += `<circle cx="${p[0]}" cy="${p[1]}" r="7.5" fill="#0d1218" stroke="#ffb35c" stroke-width="2.5"/>`;
    return o + this.tag((A[0] + B[0]) / 2 - run.n[0] * 25, (A[1] + B[1]) / 2 - run.n[1] * 21, cm(f.width), true);
  }
  drawSelection(r, X, Y, P) {
    const S = this.sel, k = this.view.k; let o = `<polygon points="${r.pts.map(P).join(' ')}" fill="none" stroke="#ffb35c" stroke-width="2.5"/>`, tags = '', top = ''; const inner = this.model.inside(r).L;
    r.pts.forEach((p, i) => {
      const w = edge(r.pts, i), L = w.L * k, mx = (w.p[0] + w.q[0]) / 2, my = (w.p[1] + w.q[1]) / 2, on = S.kind === 'wall' && S.i === i;
      if (on) o += `<line x1="${X(w.p[0])}" y1="${Y(w.p[1])}" x2="${X(w.q[0])}" y2="${Y(w.q[1])}" stroke="#ffb35c" stroke-width="7" stroke-linecap="round"/>`;
      if (L > 44) { const h = Math.min(15, L / 5); o += `<line x1="${+X(mx) - w.d[0] * h}" y1="${+Y(my) - w.d[1] * h}" x2="${+X(mx) + w.d[0] * h}" y2="${+Y(my) + w.d[1] * h}" stroke="${on ? '#fff' : '#ffb35c'}" stroke-width="7" stroke-linecap="round"/>`; }
      if (L > 30) { const out = pointInPolygon([mx + w.n[0] * 2, my + w.n[1] * 2], r.pts) ? -1 : 1; const t = this.tag(+X(mx) + w.n[0] * out * 25, +Y(my) + w.n[1] * out * 18, cm(inner[i]), on); if (on) top = t; else tags += t; }
    });
    r.pts.forEach((p, i) => { const on = S.kind === 'corner' && S.i === i; o += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="${on ? 9 : 7}" fill="${on ? '#ffb35c' : '#0d1218'}" stroke="${on ? '#fff' : '#ffb35c'}" stroke-width="2.5"/>`; });
    return o + tags + top;                                              // the wall in hand has its length over the others
  }
  tag(x, y, text, on) { const w = text.replace(/&[a-z]+;/g, '&').length * 7.4 + 12; return `<g><rect x="${(x - w / 2).toFixed(1)}" y="${(y - 10).toFixed(1)}" width="${w.toFixed(1)}" height="20" rx="6" fill="${on ? '#ffb35c' : '#1b2430'}" stroke="rgba(255,255,255,.18)"/><text x="${x.toFixed(1)}" y="${(y + 4.3).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="600" fill="${on ? '#241503' : '#eceff3'}">${text}</text></g>`; }

  // ---------------------------------------------------------------- side panel
  areas() { return Object.values((this.hass && this.hass.areas) || {}).map(a => ({ id: a.area_id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name)); }
  inspector() {
    const s = this.sel, M = this.model, r = s && M.room(s.key), rect = r && asRect(tidy(r.pts, true));
    const op = s && s.kind === 'opening' ? M.openings[s.o].raw : null;
    const sig = JSON.stringify([s, this.onDevices && [this.model.spot(s.key, s.list, s.entity), r && [r.raw.lights, r.raw.climate, r.raw.exclude_entities, r.raw.entities]], op && [op.type, op.name, op.cover, op.contact, op.sill, (M.openingInfo(s.o) || {}).rooms], r && [r.raw.walls, r.raw.name, r.raw.area, r.raw.floor, !!rect, r.pts.length], !r && M.rooms.map(q => [q.key, q.raw.name, q.raw.floor]), this._loose, this._over, this.linked, this.free, this.grid, s && s.kind === 'pic' ? [!!this.pic, this.pic && [this.pic.on, this.pic.scaled], this.tool, !!this.rule] : !s && !!this.pic]);
    if (sig !== this._sig) {
      this._sig = sig; const y = this.insp.scrollTop, f = this.insp.contains(this.dlg.getRootNode().activeElement) ? this.dlg.getRootNode().activeElement.dataset : null;
      this.insp.innerHTML = this.warnings(r) + (op ? this.panelOpening(s.o, op) : s && s.kind === 'orphans' ? this.panelOrphans() : s && s.kind === 'pic' ? this.panelPicture() : r && s.kind === 'devices' ? this.panelDevices(r) : r && s.kind === 'dev' ? this.panelDev(r, s) : !r ? this.panelHome() : s.kind === 'room' ? this.panelRoom(r, rect) : s.kind === 'wall' ? this.panelWall(r, s.i) : this.panelCorner(r));
      this.insp.scrollTop = s && this._last === `${s.kind}${s.key ?? s.o}` ? y : 0; this._last = s ? `${s.kind}${s.key ?? s.o}` : '';
      // the panel is new: the focus goes to the same control, or to the plan (with no focus the keys would be lost)
      if (f) (this.insp.querySelector(f.f ? `[data-f="${f.f}"]${f.k ? `[data-k="${f.k}"]` : ''}` : `[data-a="${f.a}"]${f.v ? `[data-v="${f.v}"]` : ''}${f.e ? `[data-e="${f.e}"]` : ''}`) || this.svg).focus({ preventScroll: true });
    }
    this.syncInspector();
  }
  syncInspector() {
    const s = this.sel, r = s && this.model.room(s.key), rect = r && asRect(tidy(r.pts, true)), M = this.model, ins = r && M.inside(r), size = rect && bbox(ins.pts);
    const root = this.dlg.getRootNode(), put = (f, v) => { const e = this.insp.querySelector(`[data-f=${f}]`); if (e && e !== root.activeElement && v !== null) e.value = v; };
    if (rect) { put('w', cm(size.w)); put('h', cm(size.h)); }
    if (r && s.kind === 'wall' && s.i < r.pts.length) put('len', cm(ins.L[s.i]));
    if (s && s.kind === 'opening') { const f = this.model.openingInfo(s.o); if (f) { put('ow', cm(f.width)); put('ol', cm(f.left)); put('or', cm(f.right)); } }
    const a = this.insp.querySelector('.m2'); if (a && r) a.textContent = m2(ins.area);
    if (!r) this.insp.querySelectorAll('[data-key] small').forEach(e => { const q = this.model.room(e.parentElement.dataset.key); if (q) e.textContent = m2(M.inside(q).area); });
  }
  warnings(r) {
    const M = this.model, over = (this._over || []).filter(p => !r || p.includes(r.key)), n = (this._loose || []).length, nm = k => esc(M.name(M.room(k)));
    return over.map(([a, b]) => `<div class="no" role="alert"><span>${nm(a)} and ${nm(b)} overlap</span></div>`).join('')
      + (n ? `<div class="no" role="alert"><span>${plural(n, 'door or window is', 'doors or windows are')} on no wall</span><button data-a="loose">Remove</button></div>` : '');
  }
  panelHome() {
    const M = this.model, tot = M.rooms.filter(r => r.raw.walls !== false).reduce((t, r) => t + M.inside(r).area, 0);
    if (!M.rooms.length) return `<h3><span>An empty plan</span></h3><p>Draw one rectangle for each room. Next to another room it snaps to its walls. For an L-shaped room, split a wall and move one half.</p>${this.pictureButton()}${this.gridField()}`;
    return `<h3><span>Rooms</span><small>${m2(tot)} indoors</small></h3><ul>${M.rooms.map(r => `<li><button data-a="pick" data-key="${esc(r.key)}"><i style="background:${this.floor(r)}"></i><span>${esc(M.name(r))}</span><small>${m2(M.inside(r).area)}</small></button></li>`).join('')}</ul>
      ${this.orphans().length ? `<button class="wide" data-a="orphans"><span>Devices in no room</span><small>${this.orphans().reduce((n, g) => n + g.ids.length, 0)}</small></button>` : ''}${this.pictureButton()}${this.linkField()}${this.gridField()}<div class="bt"><button class="bad" data-a="clear">Clear the plan</button></div>`;
  }
  pictureButton() { return `<button class="wide" data-a="pic"><span>Picture to trace</span><small>${this.pic ? (this.pic.on ? 'shown' : 'hidden') : 'a photo of your plan'}</small></button>`; }
  linkField() { return `<label class="ck"><input type="checkbox" data-f="linked" ${this.linked ? 'checked' : ''}><span>Shared walls move both rooms</span></label>`; }
  gridField() { return `<label class="f"><span>Round measures to</span><select data-f="grid">${GRIDS.map(g => `<option value="${g}" ${g === this.grid ? 'selected' : ''}>${g} cm</option>`).join('')}</select></label>`; }
  back(text) { return `<h3><button class="ic" data-a="room" aria-label="Back to the room" title="Back to the room">${icon('arrow-left')}</button><span>${text}</span></h3>`; }
  areaField(r) {
    const areas = this.areas();
    return areas.length ? `<label class="f"><span>Home Assistant area</span><select data-f="area"><option value="">None</option>${areas.map(a => `<option value="${esc(a.id)}" ${a.id === r.raw.area ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}${
        r.raw.area && !areas.some(a => a.id === r.raw.area) ? `<option value="${esc(r.raw.area)}" selected>${esc(r.raw.area)} (not found)</option>` : ''}</select></label>` : '';
  }
  panelRoom(r, rect) {
    const f = r.raw.floor, ins = this.model.inside(r), size = bbox(ins.pts);
    return `<h3><button class="ic" data-a="none" aria-label="All rooms" title="All rooms">${icon('arrow-left')}</button><span>${esc(this.model.name(r))}</span><small class="m2">${m2(ins.area)}</small></h3>
      <label class="f"><span>Name</span><input type="text" data-f="name" value="${esc(r.raw.name ?? '')}" placeholder="${esc(this.model.name(r))}" autocomplete="off"></label>
      ${this.areaField(r)}
      ${this.hass && this.hass.entities ? `<button class="wide" data-a="devices"><span>Devices</span><small>${r.raw.area || r.raw.entities ? this.roomIds(r).filter(id => !this.model.isHidden(r.key, id)).length : 'choose the area first'}</small></button>` : ''}
      ${rect ? `<div class="two"><label class="f"><span>Width (cm)</span><input type="text" inputmode="decimal" data-f="w" value="${cm(size.w)}"></label><label class="f"><span>Depth (cm)</span><input type="text" inputmode="decimal" data-f="h" value="${cm(size.h)}"></label></div>`
        : `<p>${r.pts.length} corners. Tap a wall to type its length.</p>`}
      <p>Measures are inside the room, from wall to wall.</p>
      <div class="f"><span id="fl">Floor</span><div class="sw" role="radiogroup" aria-labelledby="fl">${FLOOR_NAMES.map(n => `<button role="radio" data-a="floor" data-v="${n}" style="--c:${FLOOR_LOOK[n][0]}" aria-checked="${n === f}" aria-label="${FLOOR_LOOK[n][1]}" title="${FLOOR_LOOK[n][1]}"></button>`).join('')}</div></div>
      <label class="ck"><input type="checkbox" data-f="terrace" ${r.raw.walls === false ? 'checked' : ''}><span>Balcony or terrace (no walls)</span></label>
      <div class="bt"><button data-a="copy">${icon('content-copy')}Copy</button><button class="bad" data-a="del">${icon('delete-outline')}Delete</button></div>`;
  }
  // ---------------------------------------------------------------- devices
  nameOf(id) { return this.hass && this.hass.states ? friendly(this.hass, id) : id; }
  /** What the card lists for a room, plus what the room hides: the entities of its area (or its own list). */
  roomIds(r) {
    const H = this.hass; if (!H || !H.entities) return [];
    const own = Array.isArray(r.raw.entities) ? r.raw.entities.map(x => (typeof x === 'string' ? x : x && x.entity)).filter(Boolean) : [];
    return sortIds(H, [...new Set([...own, ...areaIds(H, r.raw.area)])].filter(id => H.states[id] && !PANEL_SKIP.has(domainOf(id))));
  }
  /** Devices that no room shows: [{ name, ids }], those without an area first. */
  orphans() {
    const H = this.hass; if (!H || !H.entities) return [];
    if (this._orph && this._orph.h === H.entities && this._orph.s === this.model.state) return this._orph.v;
    const on = new Set(this.model.rooms.map(r => r.raw.area).filter(Boolean)), listed = new Set(this.model.rooms.flatMap(r => (Array.isArray(r.raw.entities) ? r.raw.entities : []).map(x => (typeof x === 'string' ? x : x && x.entity)))), by = new Map();
    for (const [id, ent] of Object.entries(H.entities)) {
      if (ent.hidden || ent.entity_category || !H.states[id] || !DEVICES.includes(domainOf(id)) || listed.has(id)) continue;
      const a = entityArea(ent, H.devices || {}); if (a && on.has(a)) continue;
      by.set(a || '', [...(by.get(a || '') || []), id]);
    }
    const v = [...by].map(([a, ids]) => ({ area: a, name: a ? (H.areas && H.areas[a] ? H.areas[a].name : a) : '', ids: sortIds(H, ids) })).sort((x, y) => x.name.localeCompare(y.name));
    this._orph = { h: H.entities, s: this.model.state, v }; return v;
  }
  /** Where a device appears when it gets a place: the middle of the room, beside the others; a unit on the nearest wall. */
  freeSpot(r, list) {
    const M = this.model, c = labelPoint(r.pts), taken = M.spots().map(openingCentre);
    if (list === 'climate') return onWall(r.pts, c, 1e4, M.half);
    const low = 44 / this.view.k;                                         // under the name of the room, not over it
    for (let i = 0; i < 24; i++) { const p = insideRoom(r.pts, [c[0] + (i % 5) * 40 * (i % 2 ? 1 : -1), c[1] + low + Math.floor(i / 5) * 40], M.half); if (!taken.some(t => Math.hypot(t[0] - p[0], t[1] - p[1]) < 30)) return p; }
    return c;
  }
  get sections() { const s = this.model.base.sections; return Array.isArray(s) ? s : DEFAULT_SECTIONS; }
  row(r, id) {
    const H = this.hass, st = H.states[id], off = this.model.isHidden(r.key, id), l = domainOf(id) === 'light' ? 'lights' : domainOf(id) === 'climate' ? 'climate' : null, put = l && this.model.spots().some(q => q.key === r.key && q.entity === id), n = esc(friendly(H, id));
    let v = st ? st.state : 'not found'; try { if (st && H.formatEntityState) v = H.formatEntityState(st); } catch (e) { /* the raw state will do */ }
    return `<li class="dv${off ? ' off' : ''}"><span>${n}<small class="st">${esc(v)}</small></span>${l ? `<button data-a="place" data-e="${esc(id)}" data-l="${l}" class="${put ? 'on' : ''}" aria-label="${put ? `${n}: show on the plan` : `${n}: give it a place on the plan`}" title="${put ? 'On the plan' : 'Give it a place on the plan'}">${icon(put ? 'map-marker-check' : 'map-marker-plus-outline')}</button>` : ''}
      <button data-a="hide" data-e="${esc(id)}" aria-pressed="${off}" aria-label="Hide ${n}" title="${off ? 'Hidden: show it' : 'Shown: hide it'}">${icon(off ? 'eye-off-outline' : 'eye-outline')}</button></li>`;
  }
  panelDevices(r) {
    const name = esc(this.model.name(r)), head = `<h3><button class="ic" data-a="room" aria-label="Back to the room" title="Back to the room">${icon('arrow-left')}</button><span>Devices<br><small>${name}</small></span></h3>`;
    if (!r.raw.area && !r.raw.entities) return `${head}<p>A room shows the devices of its Home Assistant area. Choose it, and they appear here by themselves.</p>${this.areaField(r)}`;
    const ids = this.roomIds(r), secs = this.sections, extra = this.model.spots().filter(q => q.key === r.key && !ids.includes(q.entity)).map(q => q.entity);
    const list = secs.map((x, i) => [x.name, ids.filter(id => x.domains.includes(domainOf(id))), i]).filter(([, l]) => l.length).map(([n, l, i]) => {
      const off = l.every(id => this.model.isHidden(r.key, id)), cut = l.length > LONG_LIST && !this._long.has(`${r.key} ${i}`), all = `${off ? 'Show' : 'Hide'} all: ${esc(n)}`;
      return `<div class="dh"><h4>${esc(n)}${l.length > LONG_LIST ? ` · ${l.length}` : ''}</h4>${l.length > 1 ? `<button data-a="hideall" data-v="${i}" aria-label="${all}" title="${all}">${icon(off ? 'eye-off-outline' : 'eye-outline')}</button>` : ''}</div><ul>${l.slice(0, cut ? LONG_LIST - 2 : l.length).map(id => this.row(r, id)).join('')}</ul>${
        l.length > LONG_LIST ? `<button class="more" data-a="more" data-v="${i}" aria-expanded="${!cut}">${cut ? `Show ${l.length - LONG_LIST + 2} more` : 'Show fewer'}</button>` : ''}`;
    }).join('');
    return `${head}${list || '<p>No devices in this area yet.</p>'}${extra.length ? `<h4>On the plan, from another area</h4><ul>${extra.map(id => `<li class="dv"><span>${esc(this.nameOf(id))}<small>${esc(id)}</small></span><button data-a="place" data-e="${esc(id)}" data-l="${id.startsWith('climate.') ? 'climate' : 'lights'}" class="on" aria-label="${esc(this.nameOf(id))}: show on the plan" title="On the plan">${icon('map-marker-check')}</button></li>`).join('')}</ul>` : ''}
      <p>${Array.isArray(r.raw.entities) ? 'This room has its own list: a new device of the area starts hidden.' : 'A device added to this area in Home Assistant appears by itself.'}</p>`;
  }
  panelDev(r, s) {
    const x = this.model.spot(s.key, s.list, s.entity) || {}, lamp = s.list === 'lights', strip = lamp && !x.at, num = (f, label, ph) => `<label class="f"><span>${label}</span><input type="text" inputmode="decimal" data-f="${f}" value="${x[f] === undefined ? '' : cm(x[f])}" placeholder="${ph}"></label>`;
    const head = `<h3><button class="ic" data-a="devices" aria-label="Back to the devices" title="Back to the devices">${icon('arrow-left')}</button><span>${esc(this.nameOf(s.entity))}<br><small>${esc(this.model.name(r))}</small></span></h3>`;
    const off = `<div class="bt"><button data-a="unplace">${icon('map-marker-off-outline')}${lamp ? 'Light the whole room' : 'No fixed place'}</button></div>`;
    if (lamp) return `${head}<label class="ck"><input type="checkbox" data-f="strip" ${strip ? 'checked' : ''}><span>LED strip (drag its two ends)</span></label>
      <div class="two">${num('radius', 'Light around it (cm)', strip ? '130' : '220')}${num('height', 'Height (cm)', 'automatic')}</div><p>The halo starts here and stops at the walls. For a ceiling light it is better to light the whole room.</p>${off}`;
    return `${head}<p>Near a wall it goes on the wall. The coloured air starts from here.</p>${num('reach', 'How far the air goes (cm)', 'automatic')}
      <div class="f"><span>The air also reaches</span>${this.model.rooms.filter(o => o !== r).map(o => `<label class="ck"><input type="checkbox" data-f="spread" data-k="${esc(o.key)}" ${(x.spread || []).map(String).includes(o.key) ? 'checked' : ''}><span>${esc(this.model.name(o))}</span></label>`).join('')}</div>${off}`;
  }
  panelOrphans() {
    const g = this.orphans();
    return `<h3><button class="ic" data-a="none" aria-label="All rooms" title="All rooms">${icon('arrow-left')}</button><span>Devices in no room</span></h3>
      <p>The plan shows a device in the room of its Home Assistant area. To bring one here, give it an area in Home Assistant (Settings → Devices), or give that area to a room.</p>
      ${g.map(x => `<h4>${x.area ? `${esc(x.name)}: no room has this area` : 'Without an area'}</h4><ul>${x.ids.map(id => `<li class="dv"><span>${esc(this.nameOf(id))}<small>${esc(id)}</small></span></li>`).join('')}</ul>`).join('')}`;
  }
  /** The entities a window can follow, those of its rooms first. Null outside Home Assistant (then the id is typed). */
  entityField(kind, label, op, i, rooms) {
    const H = this.hass, value = op[kind] || '', field = x => `<label class="f"><span>${label}</span>${x}</label>`;
    if (!H || !H.states) return field(`<input type="text" data-f="${kind}" value="${esc(value)}" placeholder="${kind === 'cover' ? 'cover.living_room' : 'binary_sensor.living_room_window'}" autocomplete="off" autocapitalize="off">`);
    const reg = id => (H.entities && H.entities[id]) || {}, area = id => reg(id).area_id || ((H.devices && H.devices[reg(id).device_id]) || {}).area_id, name = id => H.states[id].attributes.friendly_name || id;
    const ids = Object.keys(H.states).filter(id => (kind === 'cover' ? id.startsWith('cover.') : id.startsWith('binary_sensor.') && SENSORS.includes(H.states[id].attributes.device_class)) && (!reg(id).hidden || id === value));
    if (!ids.length && !value) return kind === 'cover' ? '' : '<p>Home Assistant has no door or window sensor to choose.</p>';
    const near = new Set(rooms.map(k => this.model.room(k).raw.area).filter(Boolean)), used = new Set(this.model.openings.filter((_, k) => k !== i).map(q => q.raw[kind]).filter(Boolean));
    const opt = id => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(name(id))}${used.has(id) ? ' (already used)' : ''}</option>`, by = (a, b) => name(a).localeCompare(name(b));
    const here = ids.filter(id => near.has(area(id))).sort(by), rest = ids.filter(id => !near.has(area(id))).sort(by);
    return field(`<select data-f="${kind}"><option value="">None</option>${here.length ? `<optgroup label="In this room">${here.map(opt).join('')}</optgroup>` : ''}${rest.length ? (here.length ? `<optgroup label="Elsewhere">${rest.map(opt).join('')}</optgroup>` : rest.map(opt).join('')) : ''}${
      value && !H.states[value] ? `<option value="${esc(value)}" selected>${esc(value)} (not found)</option>` : ''}</select>`);
  }
  panelOpening(i, op) {
    const f = this.model.openingInfo(i), type = op.type || 'door', rooms = f ? f.rooms : [], names = rooms.map(k => esc(this.model.name(this.model.room(k))));
    const up = f && Math.abs(f.run.d[0]) < 0.5, num = (k, label) => `<label class="f"><span>${label}</span><input type="text" inputmode="decimal" data-f="${k}"></label>`;
    return `<h3><button class="ic" data-a="none" aria-label="All rooms" title="All rooms">${icon('arrow-left')}</button><span>${LABEL[type]}${names.length ? `<br><small>${names.join(' ↔ ')}</small>` : ''}</span></h3>
      <label class="f"><span>Type</span><select data-f="type">${Object.keys(LABEL).map(t => `<option value="${t}" ${t === type ? 'selected' : ''}>${LABEL[t]}</option>`).join('')}</select></label>
      ${f ? `${num('ow', 'Width (cm)')}<div class="two">${num('ol', up ? 'From the top corner' : 'From the left corner')}${num('or', up ? 'From the bottom corner' : 'From the right corner')}</div><p>The distances are the ones you measure inside the room.</p>` : ''}
      ${type === 'window' ? `<label class="ck"><input type="checkbox" data-f="floor0" ${op.sill === 0 ? 'checked' : ''}><span>Down to the floor (French window)</span></label>
        ${this.entityField('cover', 'Shutter or blind', op, i, rooms)}${this.entityField('contact', 'Open/closed sensor', op, i, rooms)}` : ''}
      <label class="f"><span>Name (optional)</span><input type="text" data-f="name" value="${esc(op.name ?? '')}" autocomplete="off"></label>
      <div class="bt"><button class="bad" data-a="del">${icon('delete-outline')}Delete</button></div>`;
  }
  panelWall(r, i) {
    const w = edge(r.pts, i), near = this.model.rooms.filter(o => o !== r && o.pts.some((p, k) => { const q = o.pts[(k + 1) % o.pts.length], t = c => (c[0] - w.p[0]) * w.d[0] + (c[1] - w.p[1]) * w.d[1], f = c => Math.abs((c[0] - w.p[0]) * w.n[0] + (c[1] - w.p[1]) * w.n[1]);
      return f(p) < 1.5 && f(q) < 1.5 && Math.min(w.L, Math.max(t(p), t(q))) - Math.max(0, Math.min(t(p), t(q))) > 1.5; }));
    return `${this.back(`Wall of ${esc(this.model.name(r))}`)}<label class="f"><span>Length (cm)</span><input type="text" inputmode="decimal" data-f="len" value="${cm(this.model.inside(r).L[i])}"></label><p>Inside the room, from wall to wall.</p>
      ${near.length ? `<p>Shared with ${near.map(o => esc(this.model.name(o))).join(', ')}.</p>${this.linkField()}` : ''}
      ${r.raw.walls === false ? '' : `<div class="bt"><button data-a="doorhere">${icon('door')}Door here</button><button data-a="windowhere">${icon('window-closed-variant')}Window here</button></div>`}
      <p>For an L-shaped room or a niche, split the wall and drag one half.</p><div class="bt"><button data-a="split">${icon('call-split')}Split the wall</button></div>`;
  }
  panelCorner(r) {
    return `${this.back(`Corner of ${esc(this.model.name(r))}`)}<label class="ck"><input type="checkbox" data-f="free" ${this.free ? 'checked' : ''}><span>Slanted walls: move only this corner</span></label>
      <p>Off, the two walls stay straight and the corner stays square.</p><div class="bt"><button class="bad" data-a="uncorner" ${r.pts.length < 4 ? 'disabled' : ''}>${icon('vector-point-minus')}Remove the corner</button></div>`;
  }

  // ---------------------------------------------------------------- 3D view
  /** Redraws the 3D view a little later: a rebuild costs more than a frame of the plan. */
  show3d(wait) {
    if (this._t3 && wait) { this._again = true; return; }
    clearTimeout(this._t3);
    this._t3 = setTimeout(() => { this._t3 = 0; this._draw3d(); if (this._again) { this._again = false; this.show3d(wait); } }, wait);
  }
  _draw3d() {
    if (!this.dlg.isConnected) return;
    const c = this.$('canvas'), p = this.$('.view p'); if (this.dlg.classList.contains('nar') && !this.dlg.classList.contains('v3')) return;
    let text = '';
    if (!this.model.rooms.length) text = 'The rooms you draw appear here';
    else try {
      const cfg = this.model.toConfig(), loose = new Set(this.model.loose()); if (loose.size) cfg.openings = cfg.openings.filter((_, i) => !loose.has(i));
      const key = JSON.stringify([cfg.rooms, cfg.openings]);
      if (key !== this._key3) {
        const model = normalizeConfig(cfg), plan = buildPlan(model); this._key3 = key;
        if (this.scene) this.scene.setPlan(model, plan);
        else this.scene = new FloorplanScene(c, model, plan, { theme: 'light', labels: true, onPick: h => { if (!h) return;
          if (h.kind === 'room') this.sel = { kind: 'room', key: this.keyOf(h.id) };
          else if (h.kind === 'opening') { const o = this.model.openings.findIndex((q, k) => (q.raw.id ?? `${q.raw.type || 'door'}_${k + 1}`) === h.opening.id); if (o < 0) return; this.sel = { kind: 'opening', o }; } else return;
          this.refresh(true); } });
        this.scene.setSize(c.clientWidth, c.clientHeight);
      }
    } catch (e) { text = String(e.message || e).replace(/^floorplan-3d-card: /, ''); }
    if (this.scene && this.model.rooms.length && !text) this._live3d();
    c.style.opacity = this.model.rooms.length ? 1 : 0; p.hidden = !text; p.textContent = text;
  }
  /** Shows the placed lamps lit, and the air of the selected climate unit, so that their place makes sense in 3D. */
  _live3d() {
    const m = this.scene.model, S = this.sel, H = this.hass;
    m.rooms.forEach((room, i) => {
      const key = this.model.rooms[i].key;
      for (const sp of room.spots) { const st = H && H.states && H.states[sp.entity], rgb = st && st.attributes && st.attributes.rgb_color; this.scene.setLightSpot(`l:${room.id}:${sp.entity}`, sp, 0.8, Array.isArray(rgb) ? rgb : null); }
      for (const c of Array.isArray(room.climate) ? room.climate : []) {
        const on = S && S.kind === 'dev' && S.key === key && S.entity === c.entity, st = H && H.states && H.states[c.entity];
        this.scene.setClimate(`a:${room.id}:${c.entity}`, climateAir(m.rooms, room, c), on ? { mode: st && ['heat', 'cool', 'dry'].includes(st.state) ? st.state : 'cool', active: true, label: '' } : null);
      }
    });
  }
  /** The key of the room that the card calls `id`. */
  keyOf(id) { const i = normalizeConfig(this.model.toConfig()).rooms.findIndex(r => r.id === id); return i < 0 ? id : this.model.rooms[i].key; }
}

// ════════════════════════════════════════════════════════════════ inside Home Assistant's "Edit card" dialog
const EDITOR_CSS = `
  :host{display:block;color:var(--primary-text-color,#e1e1e1)}
  .box{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:16px;border:1px solid var(--divider-color,#3a3a3a);border-radius:12px}
  .box div{flex:1;min-width:150px} b{display:block;font-size:16px;font-weight:500} small{color:var(--secondary-text-color,#9b9b9b);font-size:13px}
  button{font:inherit;min-height:42px;padding:0 18px;border:0;border-radius:21px;cursor:pointer;background:var(--primary-color,#03a9f4);color:var(--text-primary-color,#fff);font-weight:500}
  button.sec{background:none;color:var(--primary-color,#03a9f4);padding:0 8px} button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:3px}
  p{margin:14px 2px 0;color:var(--secondary-text-color,#9b9b9b);font-size:13px;line-height:1.45}`;

const plain = c => JSON.stringify([c.rooms, c.openings]);

export class Floorplan3DCardEditor extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }); }
  /** Throwing here makes Home Assistant fall back to its code editor, with the message. */
  setConfig(config) {
    if (config.rooms !== undefined && config.rooms.length) buildPlan(normalizeConfig(config));
    this._config = config; this._render();
  }
  set hass(h) { this._hass = h; if (this._drawer) this._drawer.hass = h; }
  get hass() { return this._hass; }
  disconnectedCallback() { if (this._drawer) this._drawer.close(); }

  open(empty = false) {
    if (this._drawer) return;
    this._drawer = new PlanDrawer(this.shadowRoot, this._config || {}, { hass: this._hass, empty,
      onClose: () => { this._drawer = null; const b = this.shadowRoot.querySelector('button'); if (b) b.focus(); },
      onDone: config => { this._config = config; this._render(); this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true })); } });
  }
  _render() {
    const c = this._config || {}, n = (c.rooms || []).length, o = (c.openings || []).length, demo = plain(c) === plain(DEMO_PLAN);
    let b = this.shadowRoot.querySelector('.root');
    if (!b) { this.shadowRoot.innerHTML = `<style>${EDITOR_CSS}</style><div class="root"></div>`; b = this.shadowRoot.querySelector('.root'); }
    b.innerHTML = `<div class="box"><div><b>${demo ? 'Example home' : 'Your plan'}</b><small>${plural(n, 'room', 'rooms')} · ${plural(o, 'door or window', 'doors and windows')}</small></div>
        ${demo ? '<button data-e="1">Draw your home</button><button class="sec">Change the example</button>' : '<button>Draw the plan</button>'}</div>
      <p>The other options (weather, power, theme…) are in the code editor, below.</p>`;
    b.querySelectorAll('button').forEach(x => { x.onclick = () => this.open(x.dataset.e === '1'); });
  }
}
if (!customElements.get('floorplan-3d-card-editor')) customElements.define('floorplan-3d-card-editor', Floorplan3DCardEditor);
