// node --test tests/ — the card with a tiny DOM and a stand-in scene (no WebGL in Node).
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from './helpers/dom.mjs';

install();
console.info = () => {};
const { Floorplan3DCard, VERSION } = await import('../dist/floorplan-3d-card.js');
const { insetView } = await import('../dist/floorplan-scene.js');
const { DEMO_PLAN } = await import('../dist/floorplan-demo.js');

const st = (id, state, attributes = {}) => [id, { entity_id: id, state, attributes }];
function fakeHass(extra = {}) {
  return {
    states: Object.fromEntries([
      st('sun.sun', 'below_horizon'),
      st('light.living', 'on', { brightness: 255 }),
      st('sensor.a_oven_temperature', '200', { device_class: 'temperature' }),
      st('sensor.kitchen_temperature', '21.5', { device_class: 'temperature' }),
      st('cover.balcony', 'open', { current_position: 100 }),
      ...(extra.states || []),
    ]),
    entities: {
      'light.living': { entity_id: 'light.living', area_id: 'living_room' },
      'sensor.a_oven_temperature': { entity_id: 'sensor.a_oven_temperature', area_id: 'kitchen' },
      'sensor.kitchen_temperature': { entity_id: 'sensor.kitchen_temperature', area_id: 'kitchen' },
    },
    devices: {},
    areas: { living_room: { area_id: 'living_room', name: 'Living room' },
      kitchen: { area_id: 'kitchen', name: 'Kitchen', temperature_entity_id: extra.kitchenTemp ?? null } },
    themes: { darkMode: true },
  };
}
function fakeScene() {
  const calls = [];
  const rec = name => (...a) => calls.push([name, ...a]);
  return { calls, setTheme: rec('theme'), setRoomName() {}, setRoomGlow: rec('glow'), setRoomSubLabel: rec('sub'),
    setShutter() {}, setOpenAlert() {}, setLightSpot: rec('spot'), setClimate: rec('air'), setActive() {}, setSize() {}, setInset: rec('inset'), focusRoom: rec('focus'),
    resetView() {}, dispose() {}, invalidate() {} };
}
let n = 0;
function mount(Base = Floorplan3DCard, config = {}) {
  const name = `fp-test-${++n}`;
  class C extends Base { _createScene() { return fakeScene(); } }
  customElements.define(name, C);
  const el = document.createElement(name);
  el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), ...config });
  document.body.appendChild(el);
  el.connectedCallback();
  el.$wrap.clientWidth = 1200; el.$wrap.clientHeight = 700; el._resize();   // wide card: side panel
  return el;
}
const lastInset = el => el._scene.calls.filter(c => c[0] === 'inset').pop()[1];

test('extensions get THREE and the scene from the element class', () => {
  assert.equal(Floorplan3DCard.VERSION, VERSION);
  assert.ok(Floorplan3DCard.THREE && Floorplan3DCard.THREE.Mesh);
  assert.equal(typeof Floorplan3DCard.FloorplanScene, 'function');
});

test('a mixin with its own _areaEntities(areaId) does not break the card', () => {
  const Mixin = B => class extends B { _areaEntities(areaId) { return areaId.length ? null : []; } };
  const el = mount(Mixin(Floorplan3DCard));
  assert.doesNotThrow(() => { el.hass = fakeHass(); });
  assert.deepEqual(el.areaEntities(el._model.rooms[0]), ['light.living']);
});

test('theme: sun follows sun.sun', () => {
  const el = mount(Floorplan3DCard, { theme: 'sun' });
  el.hass = fakeHass();
  assert.equal(el.getTheme(), 'dark');
  el.hass = fakeHass({ states: [st('sun.sun', 'above_horizon')] });
  assert.equal(el.getTheme(), 'light');
  assert.deepEqual(el._scene.calls.filter(c => c[0] === 'theme').map(c => c[1]), ['dark', 'light']);
});

test('room label uses the sensor chosen for the area in Home Assistant', () => {
  const el = mount();
  const kitchen = el._model.rooms.find(r => r.id === 'kitchen');
  el.hass = fakeHass();
  assert.equal(el.getRoomState(kitchen).sub, '21.5°');           // no choice: first sensor with a room's value (not the oven)
  el.hass = fakeHass({ kitchenTemp: 'sensor.a_oven_temperature' });
  assert.equal(el.getRoomState(kitchen).sub, '200.0°');          // the one chosen in HA wins
  kitchen.temperature = false;                                    // `temperature: false`
  assert.equal(el.getRoomState(kitchen).sub, null);
});

test('part_of: tapping the balcony floor opens the living room', () => {
  const el = mount();
  el.hass = fakeHass();
  el._onPick({ kind: 'room', id: 'balcony' });
  assert.equal(el._room, 'living');
});

test('ghosted window of a part_of room leads to its parent, not to the empty balcony', () => {
  const el = mount();
  el.hass = fakeHass();
  el.selectRoom('bedroom');
  const op = el._plan.openings.find(o => o.name === 'Balcony window');
  assert.deepEqual(op.rooms, ['balcony', 'living']);
  el._onPick({ kind: 'opening', id: op.id, opening: op });
  assert.equal(el._room, 'living');
});

test('disabled rooms are not opened', () => {
  const plan = JSON.parse(JSON.stringify(DEMO_PLAN));
  plan.rooms.find(r => r.id === 'closet').disabled = true;
  const el = mount(Floorplan3DCard, plan);
  el.hass = fakeHass();
  el._onPick({ kind: 'room', id: 'closet' });
  assert.equal(el._room, null);
});

test('getViewInset and getRoomMeta hooks', () => {
  class Custom extends Floorplan3DCard {
    getViewInset(roomId) { return roomId ? super.getViewInset(roomId) : { right: 300 }; }
    getRoomMeta() { return ''; }
  }
  const el = mount(Custom);
  el.hass = fakeHass();
  assert.deepEqual(lastInset(el), { right: 300 });               // overview: our column on the right
  el.$panel.offsetWidth = 400;
  el.selectRoom('living');
  assert.deepEqual(lastInset(el), { left: 400 });                // room: the default side panel
  assert.equal(el.shadowRoot.getElementById('pMeta').textContent, '');
  el.selectRoom(null);
  assert.deepEqual(lastInset(el), { right: 300 });
});

test('insetView: free area and centring offset on every side', () => {
  assert.deepEqual(insetView(1000, 600, null), { wa: 1000, ha: 600, x: 0, y: 0 });
  assert.deepEqual(insetView(1000, 600, { left: 400 }), { wa: 600, ha: 600, x: -200, y: 0 });
  assert.deepEqual(insetView(1000, 600, { right: 300 }), { wa: 700, ha: 600, x: 150, y: 0 });
  assert.deepEqual(insetView(1000, 600, { bottom: 300 }), { wa: 1000, ha: 300, x: 0, y: 150 });
  assert.deepEqual(insetView(1000, 600, { top: 100, bottom: 300 }), { wa: 1000, ha: 200, x: 0, y: 100 });
});

// ---------------------------------------------------------------- room panel (0.3.0)
function panelHass() {
  const h = fakeHass({ states: [
    st('light.lamp', 'off'),
    st('sensor.living_temperature', '21.4', { device_class: 'temperature', unit_of_measurement: '°C' }),
    st('cover.living', 'open', { current_position: 100 }),
    st('switch.fan', 'off'),
    st('sensor.living_power', '40', { device_class: 'power', unit_of_measurement: 'W' }),
  ] });
  for (const id of ['light.lamp', 'sensor.living_temperature', 'cover.living', 'switch.fan', 'sensor.living_power'])
    h.entities[id] = { entity_id: id, area_id: 'living_room' };
  h.formatEntityState = s => `fmt:${s.state}`;
  h.calls = [];
  h.callService = (domain, service, data) => h.calls.push([domain, service, data]);
  return h;
}
const tick = () => new Promise(r => setTimeout(r, 0));
function withHelpers() {
  const made = [];
  window.loadCardHelpers = async () => ({ createCardElement(cfg) {
    const e = document.createElement('hui-tile-card');
    e.cfg = cfg;
    Object.defineProperty(e, 'hass', { set(h) { e.got = h; } });
    made.push(e);
    return e;
  } });
  return made;
}
const sections = el => el.shadowRoot.getElementById('pList').querySelectorAll('.sec').map(s => s.firstElementChild.textContent);

test('panel: chips for environment sensors, tiles in sections, native tile features', async () => {
  const made = withHelpers();
  const el = mount(Floorplan3DCard, { tiles: 'native' });
  el.hass = panelHass();
  el.selectRoom('living');
  await tick(); await tick();
  const chips = el.shadowRoot.getElementById('pChips').querySelectorAll('.chip');
  assert.equal(chips.length, 1);
  assert.equal(chips[0].textContent, 'fmt:21.4');                  // translated by Home Assistant
  assert.deepEqual(sections(el), ['Lights', 'Covers', 'Other', 'Sensors']);
  const ent = made.map(e => e.cfg.entity);
  assert.ok(!ent.includes('sensor.living_temperature'));           // a chip, not a tile
  assert.deepEqual(made.find(e => e.cfg.entity === 'cover.living').cfg.features, [{ type: 'cover-open-close' }]);
  assert.ok(made.find(e => e.cfg.entity === 'cover.living').parentNode.classList.contains('wide'));
  assert.ok(made.every(e => e.got));                                 // every tile got hass
  delete window.loadCardHelpers;
});

test('panel: one switch for all the lights of the room', async () => {
  withHelpers();
  const el = mount();
  const h = panelHass();
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const input = el.shadowRoot.querySelector('.gtog input');
  assert.equal(input.checked, true);                                 // light.living is on
  input.checked = false; input.onchange();
  assert.deepEqual(h.calls.pop(), ['light', 'turn_off', { entity_id: ['light.lamp', 'light.living'] }]);
  const h2 = panelHass();
  h2.states['light.living'].state = 'off';
  el.hass = h2;
  assert.equal(input.checked, false);
  delete window.loadCardHelpers;
});

test('panel: sections option, renderPanelTop and createPanelTile hooks', async () => {
  withHelpers();
  const seen = [];
  class Custom extends Floorplan3DCard {
    renderPanelTop() {
      const top = document.createElement('div');
      top.className = 'top';
      Object.defineProperty(top, 'hass', { set: h => { top.textContent = h.states['light.living'].state; } });
      return [top];
    }
    createPanelTile(id) {
      seen.push(id);
      if (id === 'switch.fan') return false;                         // left out
      if (id !== 'light.lamp') return null;                          // default tile
      const t = document.createElement('div'); t.className = 'mine';
      Object.defineProperty(t, 'hass', { set: h => { t.textContent = h.states[id].state; } });
      return t;
    }
  }
  const el = mount(Custom, { sections: [{ name: 'Luci', domains: ['light'] }, { name: 'Altro', domains: ['switch'] }] });
  el.hass = panelHass();
  el.selectRoom('living');
  await tick(); await tick();
  const list = el.shadowRoot.getElementById('pList');
  assert.deepEqual(sections(el), ['Luci']);                          // 'Altro' is empty once switch.fan is left out
  assert.equal(list.firstElementChild.className.split(' ')[0], 'top');
  assert.equal(list.querySelector('.top').textContent, 'on');
  assert.equal(list.querySelector('.mine').textContent, 'off');
  assert.ok(!seen.includes('cover.living'));                         // not in any section: not shown
  const h = panelHass(); h.states['light.lamp'].state = 'on';
  el.hass = h;
  assert.equal(list.querySelector('.mine').textContent, 'on');       // live
  assert.throws(() => mount(Floorplan3DCard, { sections: [{ name: 'x' }] }), /sections/);
  delete window.loadCardHelpers;
});

test('panel: a late render of a room left meanwhile is dropped', async () => {
  withHelpers();
  const el = mount();
  el.hass = panelHass();
  el.selectRoom('living');
  el.selectRoom('kitchen');                                          // before the helpers resolve
  await tick(); await tick();
  assert.equal(el._room, 'kitchen');
  assert.ok(!sections(el).includes('Lights'));
  assert.ok(!sections(el).includes('Covers'));
  delete window.loadCardHelpers;
});

test('panel: plain rows outside Home Assistant', async () => {
  const el = mount(Floorplan3DCard, { tiles: 'native' });
  el.hass = panelHass();
  el.selectRoom('living');
  await tick(); await tick();
  const rows = el.shadowRoot.getElementById('pList').querySelectorAll('.row');
  assert.ok(rows.length >= 4);
  assert.ok(rows.every(r => r.querySelector('.s').textContent.startsWith('fmt:')));
});

test('panel: getText translates the panel texts', async () => {
  class It extends Floorplan3DCard { getText(k) { return k === 'no_entities' ? 'Nessuna entità.' : super.getText(k); } }
  const el = mount(It);
  el.hass = panelHass();
  el.selectRoom('bathroom');
  await tick();
  assert.equal(el.shadowRoot.querySelector('#pList .empty').textContent, 'Nessuna entità.');
});

// ---------------------------------------------------------------- device tiles (0.4.0)
test('tiles: lights, covers and switches get the card tiles by default, the rest native tile cards', async () => {
  const made = withHelpers();
  const el = mount();
  el.hass = panelHass();
  el.selectRoom('living');
  await tick(); await tick();
  const list = el.shadowRoot.getElementById('pList');
  assert.equal(list.querySelectorAll('.ct.light').length, 2);
  assert.equal(list.querySelectorAll('.ct.cover').length, 1);
  assert.deepEqual(made.map(e => e.cfg.entity).sort(), ['sensor.living_power']);
  assert.equal(list.querySelectorAll('.ct.switch').length, 1);
  const cover = list.querySelector('.ct.cover');
  assert.equal(cover.querySelector('.cstt').textContent, 'fmt:open');            // Home Assistant's word
  assert.ok(cover.parentNode.classList.contains('wide'));
  delete window.loadCardHelpers;
});

test('tiles: light tile shows brightness, icon toggles, light_groups make one tile', async () => {
  const el = mount(Floorplan3DCard, { light_groups: [{ name: 'Both', icon: 'mdi:lamps', entities: ['light.lamp', 'light.living'] }] });
  const h = panelHass();
  h.states['light.living'].attributes = { brightness: 128, supported_color_modes: ['brightness'], friendly_name: 'Living' };
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const tiles = el.shadowRoot.querySelectorAll('#pList .ct.light');
  assert.equal(tiles.length, 1);
  const t = tiles[0];
  assert.equal(t.querySelector('.cnm').textContent, 'Both');
  t.querySelector('.cic').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['light', 'turn_off', { entity_id: ['light.lamp', 'light.living'] }]);
});

test('tiles: cover buttons are optimistic, the patch goes when the real state arrives', async () => {
  const el = mount();
  const h = panelHass();
  h.states['cover.living'].attributes = { current_position: 100, friendly_name: 'Shutter' };
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.cover');
  t.querySelector('[data-a=down]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['cover', 'close_cover', { entity_id: 'cover.living' }]);
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:closing');              // right away
  const h2 = panelHass();
  h2.states['cover.living'] = { entity_id: 'cover.living', state: 'closed', attributes: { current_position: 0 } };
  el.hass = h2;
  assert.equal(el._dtOpt['cover.living'], undefined);
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:closed');
});

test('tiles: getText gives the card its own words', async () => {
  class It extends Floorplan3DCard {
    getText(k) { return { cover_open: 'Aperta', cover_open_pct: 'Aperta · {pct}%' }[k] ?? super.getText(k); }
  }
  const el = mount(It);
  const h = panelHass();
  h.states['cover.living'].attributes = { current_position: 40 };
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  assert.equal(el.shadowRoot.querySelector('#pList .ct.cover .cstt').textContent, 'Aperta · 40%');
});

test('popups: window tap opens the cover popup; closing the room closes it', async () => {
  const el = mount();
  const h = panelHass();
  h.states['cover.balcony'].attributes = { current_position: 100, friendly_name: 'Balcony' };
  el.hass = h;
  const op = el._plan.openings.find(o => o.cover === 'cover.balcony');
  el._onPick({ kind: 'opening', id: op.id, opening: op });
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.ok(pop.classList.contains('show'));
  assert.equal(pop.querySelector('.cph .cn').textContent, 'Balcony');
  pop.querySelector('.cseg [data-a=close]').onclick();
  assert.deepEqual(h.calls.pop(), ['cover', 'close_cover', { entity_id: 'cover.balcony' }]);
  assert.equal(pop.querySelector('.cbig small').textContent, 'fmt:closing');
  el.selectRoom('living');
  assert.ok(!pop.classList.contains('show'));
  const el2 = mount(Floorplan3DCard, { tiles: 'native' });
  el2.hass = panelHass();
  let more = null;
  el2.addEventListener('hass-more-info', e => { more = e.detail.entityId; });
  el2._onPick({ kind: 'opening', id: op.id, opening: op });
  assert.equal(more, 'cover.balcony');                                             // native: more-info
});

test('popups: on/off-only light opens more-info, a dimmable one the popup with warnings', async () => {
  const el = mount();
  const h = panelHass();
  h.states['light.lamp'].attributes = { supported_color_modes: ['onoff'] };
  h.states['light.living'].attributes = { supported_color_modes: ['color_temp'], brightness: 255, min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 };
  h.entities['light.living'].device_id = 'd1';
  h.entities['sensor.bulb_battery'] = { entity_id: 'sensor.bulb_battery', device_id: 'd1' };
  h.states['sensor.bulb_battery'] = { entity_id: 'sensor.bulb_battery', state: '9', attributes: { device_class: 'battery' } };
  el.hass = h;
  let more = null;
  el.addEventListener('hass-more-info', e => { more = e.detail.entityId; });
  el.openDevicePopup('light.lamp');
  assert.equal(more, 'light.lamp');
  el.openDevicePopup('light.living');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.ok(pop.classList.contains('show'));
  assert.equal(pop.querySelector('.cbig .v').textContent, '100%');
  assert.equal(pop.querySelector('.cpwarn').textContent, '⚠️ Battery low (9%)');
  el.disconnectedCallback();
  assert.ok(!pop.classList.contains('show'));
});

test('config: tiles and light_groups are checked', () => {
  assert.throws(() => mount(Floorplan3DCard, { tiles: 'fancy' }), /tiles/);
  assert.throws(() => mount(Floorplan3DCard, { light_groups: [{ name: 'x' }] }), /light_groups/);
});

test('DeviceTiles works in another card, as in docs/EXTENDING.md', () => {
  const { DeviceTiles, DEVICE_CSS } = Floorplan3DCard;
  class MyTiles extends DeviceTiles(HTMLElement) {
    set hass(h) { this._hass = h; this._dtHass(); if (this._tile) this._tile.hass = h; this._dtUpdatePopup(); }
    setConfig(c) {
      if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = `<style>${DEVICE_CSS}</style><div id="fpPop" class="cpop"></div>`;
      this._tile = this.createDeviceTile(c.entity);
      this.shadowRoot.appendChild(this._tile);
    }
  }
  customElements.define('my-tiles-test', MyTiles);
  const el = document.createElement('my-tiles-test');
  const h = panelHass();
  el._hass = h;
  el.setConfig({ entity: 'cover.living' });
  el.hass = h;
  assert.equal(el.shadowRoot.querySelector('.ct.cover .cstt').textContent, 'fmt:open');
  el.shadowRoot.querySelector('.ct.cover').dispatchEvent(new Event('click'));
  assert.ok(el.shadowRoot.getElementById('fpPop').classList.contains('show'));
});

// ---------------------------------------------------------------- climate and switches (0.4.1)
function climateHass() {
  const h = panelHass();
  h.states['climate.ac'] = { entity_id: 'climate.ac', state: 'off', attributes: { friendly_name: 'AC', hvac_modes: ['heat', 'off', 'cool', 'auto'],
    temperature: 24, current_temperature: 26.5, current_humidity: 55, min_temp: 16, max_temp: 30, fan_modes: ['low', 'mid', 'high'],
    fan_mode: 'low', swing_modes: ['off', 'vertical'], swing_mode: 'off' } };
  h.entities['climate.ac'] = { entity_id: 'climate.ac', area_id: 'living_room', device_id: 'ac1' };
  h.states['sensor.ac_filter_hours'] = { entity_id: 'sensor.ac_filter_hours', state: '120', attributes: { unit_of_measurement: 'h' } };
  h.entities['sensor.ac_filter_hours'] = { entity_id: 'sensor.ac_filter_hours', device_id: 'ac1', entity_category: 'diagnostic' };
  return h;
}

test('climate tile: target, current temperature, steps of 1° and power back to the last mode', async () => {
  localStorage.clear && localStorage.clear();
  const el = mount();
  const h = climateHass();
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.climate');
  assert.ok(t.parentNode.classList.contains('wide'));
  assert.equal(t.querySelector('.ctgt').textContent, 'target: 24°');
  assert.equal(t.querySelector('.pv').textContent, '26.5° · 💧 55%');
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:off');
  t.querySelector('[data-a=up]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.ac', temperature: 25 }]);
  t.querySelector('[data-a=up]').dispatchEvent(new Event('click'));                 // optimistic: adds up
  assert.deepEqual(h.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.ac', temperature: 26 }]);
  t.querySelector('[data-a=pw]').dispatchEvent(new Event('click'));                 // never on: first mode
  assert.deepEqual(h.calls.pop(), ['climate', 'turn_on', { entity_id: 'climate.ac' }]);
  const h2 = climateHass(); h2.states['climate.ac'].state = 'cool'; h2.states['climate.ac'].attributes.temperature = 26;
  el.hass = h2;                                                                     // remembers cool
  assert.ok(t.classList.contains('cool'));
  const h3 = climateHass(); h3.states['climate.ac'].attributes.temperature = 26;
  el.hass = h3;
  t.querySelector('[data-a=pw]').dispatchEvent(new Event('click'));
  assert.deepEqual(h3.calls.pop(), ['climate', 'set_hvac_mode', { entity_id: 'climate.ac', hvac_mode: 'cool' }]);
});

test('climate popup: modes in a fixed order, fan steps, swing, filter hours', () => {
  const el = mount();
  const h = climateHass();
  el.hass = h;
  el.openDevicePopup('climate.ac');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.deepEqual(pop.querySelectorAll('.cseg button').map(b => b.dataset.m), ['off', 'auto', 'cool', 'heat']);
  assert.ok(pop.querySelector('.cseg [data-m=off]').classList.contains('act'));
  assert.equal(pop.querySelector('.cdial .now').textContent, 'now 26.5° · 💧 55%');
  assert.equal(pop.querySelector('.fanctl .fv b').textContent, 'low');
  assert.equal(pop.querySelector('[data-a=fdn]').disabled, true);
  pop.querySelector('[data-a=fup]').onclick();
  assert.deepEqual(h.calls.pop(), ['climate', 'set_fan_mode', { entity_id: 'climate.ac', fan_mode: 'mid' }]);
  pop.querySelector('[data-a=swing]').onclick();
  assert.deepEqual(h.calls.pop(), ['climate', 'set_swing_mode', { entity_id: 'climate.ac', swing_mode: 'vertical' }]);
  assert.equal(pop.querySelector('.cfil .r b').textContent, '120 h');
  assert.equal(pop.querySelector('.cfil .r b').style.color, '#ffce5a');                // below 150 h: warn
  pop.querySelector('.cseg [data-m=heat]').onclick();
  assert.deepEqual(h.calls.pop(), ['climate', 'set_hvac_mode', { entity_id: 'climate.ac', hvac_mode: 'heat' }]);
  assert.ok(pop.querySelector('.cseg [data-m=heat]').classList.contains('act'));       // optimistic
});

test('switch: toggle on the tile, popup with the big button', async () => {
  const el = mount();
  const h = panelHass();
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.switch');
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:off');
  t.querySelector('.ctog').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['switch', 'turn_on', { entity_id: 'switch.fan' }]);
  el.openDevicePopup('switch.fan');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.cbig small').textContent, 'Tap to turn on');
  pop.querySelector('.bigtog').onclick();
  assert.deepEqual(h.calls.pop(), ['switch', 'turn_on', { entity_id: 'switch.fan' }]);
});

// ---------------------------------------------------------------- media players (0.4.2)
const MPF = { PAUSE: 1, VOLUME_SET: 4, VOLUME_MUTE: 8, PREVIOUS: 16, NEXT: 32, TURN_ON: 128, TURN_OFF: 256,
  VOLUME_STEP: 1024, SELECT_SOURCE: 2048, STOP: 4096, PLAY: 16384 };
const ALL_MP = Object.values(MPF).reduce((a, b) => a | b, 0);
function mediaHass(tv = {}) {
  const h = panelHass();
  const add = (id, state, attributes) => {
    h.states[id] = { entity_id: id, state, attributes };
    h.entities[id] = { entity_id: id, area_id: 'living_room' };
  };
  add('media_player.tv', tv.state || 'playing', { friendly_name: 'TV', device_class: 'tv', supported_features: ALL_MP,
    media_title: 'Film', media_artist: 'Someone', source: 'HDMI 1', source_list: ['HDMI 1', 'Netflix'],
    volume_level: 0.3, is_volume_muted: false, entity_picture: '/api/media_player_proxy/media_player.tv?token=x',
    ...tv.attributes });
  add('media_player.speaker', 'idle', { friendly_name: 'Speaker', device_class: 'speaker',
    supported_features: MPF.PLAY | MPF.PAUSE | MPF.VOLUME_SET });
  return h;
}

test('media tile: what is playing, only the buttons the player has, optimistic power and mute', async () => {
  const el = mount();
  const h = mediaHass();
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const tiles = el.shadowRoot.querySelectorAll('#pList .ct.media');
  assert.equal(tiles.length, 2);
  const [tv, sp] = tiles[0].querySelector('.cnm').textContent === 'TV' ? tiles : [tiles[1], tiles[0]];
  assert.ok(tv.parentNode.classList.contains('wide'));
  assert.equal(tv.querySelector('.cstt').textContent, 'Film · Someone');
  assert.equal(tv.querySelector('.cic ha-icon').getAttribute('icon'), 'mdi:television');
  assert.equal(tv.querySelector('[data-a=play] ha-icon').getAttribute('icon'), 'mdi:pause');
  assert.equal(sp.querySelector('.cstt').textContent, 'fmt:idle');
  assert.equal(sp.querySelector('[data-a=power]').hidden, true);                 // no turn_on / turn_off
  assert.equal(sp.querySelector('[data-a=mute]').hidden, true);
  assert.equal(sp.querySelector('[data-a=play]').hidden, false);
  tv.querySelector('[data-a=mute]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['media_player', 'volume_mute', { entity_id: 'media_player.tv', is_volume_muted: true }]);
  assert.ok(tv.querySelector('[data-a=mute]').classList.contains('act'));        // optimistic
  tv.querySelector('[data-a=play]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['media_player', 'media_play_pause', { entity_id: 'media_player.tv' }]);
  assert.equal(tv.querySelector('[data-a=play] ha-icon').getAttribute('icon'), 'mdi:play');
  tv.querySelector('[data-a=power]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['media_player', 'turn_off', { entity_id: 'media_player.tv' }]);
  assert.equal(tv.querySelector('.cstt').textContent, 'fmt:off');
  assert.equal(tv.querySelector('[data-a=play]').disabled, true);
});

test('media popup: now playing, controls by supported_features, volume, sources as text, off = big power', () => {
  const el = mount();
  const h = mediaHass({ attributes: { source_list: ['HDMI 1', '<img src=x onerror=alert(1)>'] } });
  h.hassUrl = p => 'http://ha.test' + p;
  el.hass = h;
  el.openDevicePopup('media_player.tv');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.mtabs'), null);                               // no media_remotes: no tabs
  assert.equal(pop.querySelector('.mnow .mt').textContent, 'Film');
  assert.equal(pop.querySelector('.mnow .ms').textContent, 'Someone · HDMI 1');
  assert.equal(pop.querySelector('.mart img').src, 'http://ha.test/api/media_player_proxy/media_player.tv?token=x');
  assert.equal(pop.querySelector('.mpow').hidden, true);
  assert.equal(pop.querySelector('.vbar span').textContent, '30%');
  pop.querySelector('.mmedia [data-a=next]').onclick();
  assert.deepEqual(h.calls.pop(), ['media_player', 'media_next_track', { entity_id: 'media_player.tv' }]);
  pop.querySelector('.mmedia [data-a=vup]').onclick();
  assert.deepEqual(h.calls.pop(), ['media_player', 'volume_up', { entity_id: 'media_player.tv' }]);
  el._dtMediaVolume('media_player.tv', 0.555);
  assert.deepEqual(h.calls.pop(), ['media_player', 'volume_set', { entity_id: 'media_player.tv', volume_level: 0.56 }]);
  assert.equal(pop.querySelector('.vbar span').textContent, '56%');              // optimistic
  const srcs = pop.querySelectorAll('.msrc button');
  assert.deepEqual(srcs.map(b => b.textContent), ['HDMI 1', '<img src=x onerror=alert(1)>']);
  assert.equal(pop.querySelectorAll('.msrc img').length, 0);                    // names are text, not HTML
  assert.ok(srcs[0].classList.contains('act'));
  srcs[1].onclick();
  assert.deepEqual(h.calls.pop(), ['media_player', 'select_source', { entity_id: 'media_player.tv', source: '<img src=x onerror=alert(1)>' }]);
  assert.ok(pop.querySelectorAll('.msrc button')[1].classList.contains('act'));
  // turned off: only the big power button, the title is the state
  const h2 = mediaHass({ state: 'off' });
  el.hass = h2;
  assert.equal(pop.querySelector('.mpow').hidden, false);
  assert.equal(pop.querySelector('.mtr').hidden, true);
  assert.equal(pop.querySelector('.mvol').hidden, true);
  assert.equal(pop.querySelector('.msrc').hidden, true);
  assert.equal(pop.querySelector('.mnow .mt').textContent, 'fmt:off');
  assert.equal(pop.querySelector('.mart img').hidden, true);
  pop.querySelector('.mpow').onclick();
  assert.deepEqual(h2.calls.pop(), ['media_player', 'turn_on', { entity_id: 'media_player.tv' }]);
  // a player with few features: no transport row, only the volume bar
  el.openDevicePopup('media_player.speaker');
  assert.equal(pop.querySelector('.mmedia [data-a=play]').hidden, false);
  assert.equal(pop.querySelector('.mmedia [data-a=next]').hidden, true);
  assert.equal(pop.querySelector('.vbar').hidden, false);
  assert.equal(pop.querySelector('.mmedia [data-a=vup]').hidden, false);                // volume_up works with volume_set
  assert.equal(pop.querySelector('.mmedia [data-a=mute]').hidden, true);
  assert.equal(pop.querySelector('.ca [data-a=power]').hidden, true);
});

test('media popup: Remote tab with the TV Remote Card only when installed and configured', () => {
  const cfg = { media_remotes: [{ media_player: 'media_player.tv', remote: 'remote.tv', name: 'Living TV' }] };
  let el = mount(Floorplan3DCard, cfg);
  el.hass = mediaHass();
  el.openDevicePopup('media_player.tv');
  let pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.mtabs'), null);                               // card not installed
  class FakeRemote extends HTMLElement {
    setConfig(c) { if (!c.remote) throw new Error('remote'); this.cfg = c; }
    set hass(h) { this.got = h; }
  }
  customElements.define('glass-tv-remote-card', FakeRemote);
  el.openDevicePopup('media_player.tv');
  const rc = pop.querySelector('glass-tv-remote-card');
  assert.deepEqual(rc.cfg, { media_player: 'media_player.tv', embedded: true, remote: 'remote.tv', name: 'Living TV' });
  assert.deepEqual(pop.querySelectorAll('.mtabs button').map(b => b.textContent), ['Remote', 'Media']);
  assert.equal(pop.querySelector('.mremote').hidden, false);                     // the remote first
  assert.equal(pop.querySelector('.mmedia').hidden, true);
  const h2 = mediaHass();
  el.hass = h2;
  assert.equal(rc.got, h2);                                                      // every hass update
  pop.querySelectorAll('.mtabs button')[1].onclick();
  assert.equal(pop.querySelector('.mmedia').hidden, false);
  el.openDevicePopup('media_player.tv');                                         // the tab is remembered
  assert.equal(pop.querySelector('.mremote').hidden, true);
  el.openDevicePopup('media_player.speaker');                                    // not in media_remotes
  assert.equal(pop.querySelector('.mtabs'), null);
  // a config the remote card refuses: no tab, no crash
  el = mount(Floorplan3DCard, { media_remotes: [{ media_player: 'media_player.tv' }] });
  el.hass = mediaHass();
  const warn = console.warn; console.warn = () => {};
  el.openDevicePopup('media_player.tv');
  console.warn = warn;
  pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.mtabs'), null);
  assert.equal(pop.querySelector('.mnow .mt').textContent, 'Film');
});

test('config: media_remotes is checked', () => {
  const el = document.createElement('floorplan-3d-card');
  const base = JSON.parse(JSON.stringify(DEMO_PLAN));
  assert.throws(() => el.setConfig({ ...base, media_remotes: { remote: 'remote.tv' } }), /media_remotes/);
  assert.throws(() => el.setConfig({ ...base, media_remotes: [{ remote: 'remote.tv' }] }), /media_remotes/);
  assert.throws(() => el.setConfig({ ...base, media_remotes: [{ media_player: 'remote.tv' }] }), /media_remotes/);
});

test('climate dial: dragging shows the value, the service goes when it settles and on release', () => {
  const el = mount();
  const h = climateHass();
  el.hass = h;
  el.openDevicePopup('climate.ac');
  const dial = el.shadowRoot.querySelector('#fpPop .cdial');
  dial.clientWidth = dial.clientHeight = 222;
  const at = (type, x, y) => dial.dispatchEvent(new Event(type, { clientX: x, clientY: y, pointerId: 1 }));
  at('pointerdown', 111, 111);                                     // the middle: not a setting
  at('pointerdown', 111, 215);                                     // the gap at the bottom: not a setting
  at('pointerup', 111, 215);
  assert.equal(h.calls.length, 0);
  at('pointerdown', 111, 6);                                       // top of the ring: the middle of 16–30
  assert.equal(dial.querySelector('.c b').textContent, '23°');     // shown at once
  for (let x = 120; x < 200; x += 4) at('pointermove', x, 20);     // a quick drag: many moves
  assert.equal(h.calls.length, 0);                                 // nothing sent while it moves fast
  at('pointerup', 196, 20);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][1], 'set_temperature');
  assert.ok(h.calls[0][2].temperature > 23);
  at('pointerdown', 111, 6); at('pointerup', 111, 6);              // a tap on the ring sets that value
  assert.deepEqual(h.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.ac', temperature: 23 }]);
});

test('area entities whose state arrives later (Home Assistant restarting) still show up', () => {
  const el = mount();
  const h = fakeHass();
  h.entities['light.late'] = { entity_id: 'light.late', area_id: 'living_room' };
  el.hass = h;
  const room = el._model.rooms.find(r => r.id === 'living');
  assert.ok(!el.areaEntities(room).includes('light.late'));
  el.hass = { ...h, states: { ...h.states, 'light.late': { entity_id: 'light.late', state: 'on', attributes: {} } } };
  assert.ok(el.areaEntities(room).includes('light.late'));                       // same registry, new state
});

test('climate: unknown is not remembered as the mode to turn back on in', () => {
  localStorage.removeItem('floorplan-3d-card:climate:climate.ac');               // left by the tests above
  const el = mount();
  const h = climateHass(); h.states['climate.ac'].state = 'unknown';
  el.hass = h;
  el.selectRoom('living');
  el.openDevicePopup('climate.ac');
  const h2 = climateHass();                                         // off again
  el.hass = h2;
  el._dtClimPower('climate.ac');
  assert.deepEqual(h2.calls.pop(), ['climate', 'turn_on', { entity_id: 'climate.ac' }]);
  localStorage.setItem('floorplan-3d-card:climate:climate.ac', 'unknown');   // stored by 0.4.1 before the fix
  el._dtModes = {}; el._dtOptClear('climate.ac');                               // fresh page, still off
  el._dtClimPower('climate.ac');
  assert.deepEqual(h2.calls.pop(), ['climate', 'turn_on', { entity_id: 'climate.ac' }]);
});

test('a drag taken away by the system: no command, no listeners left, the bar back to the real state', async () => {
  const el = mount();
  const h = panelHass();
  h.states['light.living'].attributes.supported_color_modes = ['brightness'];
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const tile = el.shadowRoot.querySelectorAll('#pList .ct.light').find(t => t.querySelector('.cnm').textContent === 'light.living');
  const bar = tile.querySelector('.cbar');
  bar.clientWidth = 200; bar.clientHeight = 28;
  const before = window.__windowListeners();
  bar.dispatchEvent(new Event('pointerdown', { clientX: 150, clientY: 10 }));
  assert.equal(bar.querySelector('span').textContent, '75%');
  window.__fire('pointercancel', {});
  assert.equal(window.__windowListeners(), before);
  assert.equal(bar._drag, false);
  assert.equal(bar.querySelector('span').textContent, '100%');                   // light.living: 255
  window.__fire('pointermove', { clientX: 20, clientY: 10, preventDefault() {} });
  assert.equal(h.calls.length, 0);
});

test('DEVICE_CSS: every rule is closed (no stray declarations that swallow the next rule)', async () => {
  const { DEVICE_CSS } = await import('../dist/floorplan-devices.js');
  const css = DEVICE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const line of css.split('\n')) {
    const t = line.trim();
    if (depth === 0 && t && !t.startsWith('@') && !t.includes('{'))
      assert.fail(`declaration outside any rule: "${t}"`);
    for (const ch of t) depth += ch === '{' ? 1 : ch === '}' ? -1 : 0;
    assert.ok(depth >= 0, `too many "}" at: ${t}`);
  }
  assert.equal(depth, 0);
});

test('shutter dragged in the popup: one command, on release', () => {
  const el = mount();
  const h = panelHass();
  el.hass = h;
  el.openDevicePopup('cover.living');
  const shut = el.shadowRoot.querySelector('#fpPop .cshut');
  shut.clientWidth = 118; shut.clientHeight = 250;
  shut.dispatchEvent(new Event('pointerdown', { clientX: 50, clientY: 200 }));
  const real = Date.now; let t = real();
  Date.now = () => (t += 400);                                                    // slow moves: before, one command each
  try { for (let y = 190; y > 100; y -= 10) window.__fire('pointermove', { clientX: 50, clientY: y, preventDefault() {} }); }
  finally { Date.now = real; }
  assert.equal(h.calls.length, 0);
  window.__fire('pointerup', { clientX: 50, clientY: 125 });
  assert.deepEqual(h.calls, [['cover', 'set_cover_position', { entity_id: 'cover.living', position: 50 }]]);
});

test('light group: brightness and colour from the first light that is on', async () => {
  const el = mount(Floorplan3DCard, { light_groups: [{ name: 'Lamps', entities: ['light.lamp', 'light.living'] }] });
  const h = panelHass();
  h.states['light.lamp'].attributes.supported_color_modes = ['brightness'];      // the first one is off
  h.states['light.living'].attributes = { brightness: 128, supported_color_modes: ['brightness'] };
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.light');
  assert.equal(t.querySelector('.cnm').textContent, 'Lamps');
  assert.equal(t.querySelector('.cbar span').textContent, '50%');
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:on · 50%');
});

test('a new config closes the open device popup', () => {
  const el = mount();
  el.hass = panelHass();
  el.openDevicePopup('cover.living');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.ok(pop.classList.contains('show'));
  el.setConfig(JSON.parse(JSON.stringify(DEMO_PLAN)));
  assert.ok(!pop.classList.contains('show'));
  assert.equal(el._dtPopup, null);
});

test('climate swing: "horizontal" is not taken for "on"', () => {
  const el = mount();
  const h = climateHass();
  h.states['climate.ac'].attributes.swing_modes = ['off', 'horizontal', 'vertical', 'both'];
  el.hass = h;
  el.openDevicePopup('climate.ac');
  el.shadowRoot.querySelector('#fpPop [data-a=swing]').onclick();
  assert.deepEqual(h.calls.pop(), ['climate', 'set_swing_mode', { entity_id: 'climate.ac', swing_mode: 'both' }]);
});

// ---------------------------------------------------------------- vacuums (0.4.3)
const VFE = { PAUSE: 4, STOP: 8, RETURN_HOME: 16, FAN_SPEED: 32, BATTERY: 64, LOCATE: 512, STATE: 4096, START: 8192 };
function vacHass(state = 'docked', attrs = {}) {
  const h = panelHass();
  const add = (id, s, a, ent = {}) => { h.states[id] = { entity_id: id, state: s, attributes: a };
    h.entities[id] = { entity_id: id, ...ent }; };
  add('vacuum.robot', state, { friendly_name: 'Robot', supported_features: VFE.START | VFE.STOP | VFE.RETURN_HOME | VFE.STATE,
    ...attrs }, { area_id: 'living_room', device_id: 'vac1' });
  add('sensor.robot_battery', '87', { device_class: 'battery', unit_of_measurement: '%' }, { device_id: 'vac1' });
  add('vacuum.other', 'cleaning', { friendly_name: 'Other', battery_level: 40, fan_speed: 'max', fan_speed_list: ['quiet', 'max'],
    supported_features: VFE.START | VFE.PAUSE | VFE.STOP | VFE.RETURN_HOME | VFE.FAN_SPEED | VFE.LOCATE | VFE.STATE });
  return h;
}

test('vacuum tile: state with the battery of its device, start, stop while it cleans, pause when it can', async () => {
  const el = mount();
  let h = vacHass();
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.vacuum');
  assert.ok(t.parentNode.classList.contains('wide'));
  assert.equal(t.querySelector('.cstt').textContent, 'fmt:docked · 87%');               // battery: a sensor of the device
  assert.equal(t.querySelector('[data-a=home]').disabled, true);
  t.querySelector('[data-a=main]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['vacuum', 'start', { entity_id: 'vacuum.robot' }]);
  assert.equal(t.querySelector('[data-a=main] ha-icon').getAttribute('icon'), 'mdi:stop'); // optimistic: cleaning, no pause
  t.querySelector('[data-a=main]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['vacuum', 'stop', { entity_id: 'vacuum.robot' }]);
  const o = el.createDeviceTile('vacuum.other'); o.hass = h;
  assert.equal(o.querySelector('.cstt').textContent, 'fmt:cleaning · 40%');             // battery: the attribute
  o.querySelector('[data-a=main]').dispatchEvent(new Event('click'));
  assert.deepEqual(h.calls.pop(), ['vacuum', 'pause', { entity_id: 'vacuum.other' }]);
});

test('vacuum popup: generic controls, suction from fan_speed_list, locate only when supported', () => {
  const el = mount();
  const h = vacHass();
  el.hass = h;
  el.openDevicePopup('vacuum.other');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.cbig .v').textContent, 'fmt:cleaning');
  assert.equal(pop.querySelector('.vbat span').textContent, '40%');
  assert.deepEqual(pop.querySelectorAll('.vfan button').map(b => b.textContent), ['quiet', 'max']);
  assert.ok(pop.querySelectorAll('.vfan button')[1].classList.contains('act'));
  pop.querySelectorAll('.vfan button')[0].onclick();
  assert.deepEqual(h.calls.pop(), ['vacuum', 'set_fan_speed', { entity_id: 'vacuum.other', fan_speed: 'quiet' }]);
  assert.ok(pop.querySelectorAll('.vfan button')[0].classList.contains('act'));         // optimistic
  pop.querySelector('[data-a=locate]').onclick();
  assert.deepEqual(h.calls.pop(), ['vacuum', 'locate', { entity_id: 'vacuum.other' }]);
  el.openDevicePopup('vacuum.robot');
  assert.equal(pop.querySelector('[data-a=locate]').hidden, true);
  assert.equal(pop.querySelector('.vfan').hidden, true);
  assert.equal(pop.querySelector('[data-a=main] b').textContent, 'Start');
});

test('vacuum popup: the X20+ Vacuum Card when installed and configured', () => {
  const el = mount(Floorplan3DCard, { vacuum_cards: [{ vacuum: 'vacuum.robot', house_area: 63 }] });
  el.hass = vacHass();
  el.openDevicePopup('vacuum.robot');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('x20-vacuum-card'), null);                             // not installed: generic
  assert.ok(pop.querySelector('.cbtns'));
  class FakeX20 extends HTMLElement { setConfig(c) { this.cfg = c; } set hass(h) { this.got = h; } }
  customElements.define('x20-vacuum-card', FakeX20);
  el.openDevicePopup('vacuum.robot');
  const vc = pop.querySelector('x20-vacuum-card');
  assert.deepEqual(vc.cfg, { header: false, embedded: true, house_area: 63, entity: 'vacuum.robot' });
  assert.ok(pop.querySelector('.cpc').classList.contains('wide'));
  const h2 = vacHass();
  el.hass = h2;
  assert.equal(vc.got, h2);
  el.openDevicePopup('vacuum.other');                                                   // not in vacuum_cards
  assert.equal(pop.querySelector('x20-vacuum-card'), null);
});

test('config: vacuum_cards is checked', () => {
  const el = document.createElement('floorplan-3d-card');
  const base = JSON.parse(JSON.stringify(DEMO_PLAN));
  assert.throws(() => el.setConfig({ ...base, vacuum_cards: [{ entity: 'vacuum.x' }] }), /vacuum_cards/);
  assert.throws(() => el.setConfig({ ...base, vacuum_cards: { vacuum: 'vacuum.x' } }), /vacuum_cards/);
});

// ---------------------------------------------------------------- supported_features: covers and climate (0.4.5)
test('cover tile: a simple open/close motor shows no stop or position button, device_class icon', async () => {
  const el = mount();
  const h = panelHass();
  h.states['cover.living'].attributes = { supported_features: 1 | 2, friendly_name: 'Gate', device_class: 'gate' };
  el.hass = h;
  el.selectRoom('living');
  await tick(); await tick();
  const t = el.shadowRoot.querySelector('#pList .ct.cover');
  assert.ok(t.querySelector('[data-a=up]') && t.querySelector('[data-a=down]'));
  assert.equal(t.querySelector('[data-a=stop]'), null);
  assert.equal(t.querySelector('[data-a=half]'), null);
  assert.equal(t.querySelector('.cic ha-icon').getAttribute('icon'), 'mdi:gate-open');   // state open
});

test('cover popup: a garage door has no shutter visual and no position controls', () => {
  const el = mount();
  const h = panelHass();
  h.states['cover.living'].attributes = { supported_features: 1 | 2, friendly_name: 'Garage', device_class: 'garage' };
  el.hass = h;
  el.openDevicePopup('cover.living');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.cshut'), null);
  assert.equal(pop.querySelector('[data-a=half]'), null);
  assert.ok(pop.querySelector('[data-a=up]') && pop.querySelector('[data-a=down]'));
});

test('cover popup: a venetian blind gets a tilt stepper', () => {
  const el = mount();
  const h = panelHass();
  h.states['cover.living'].attributes = { supported_features: 1 | 2 | 4 | 8 | 128, current_position: 60, current_tilt_position: 40, friendly_name: 'Blind', device_class: 'blind' };
  el.hass = h;
  el.openDevicePopup('cover.living');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.ok(pop.querySelector('.cshut'));                                 // still has position
  assert.ok(pop.querySelector('.ctilt'));
  assert.equal(pop.querySelector('.ctilt b').textContent, '40%');
  pop.querySelector('[data-a=tup]').onclick();
  assert.deepEqual(h.calls.pop(), ['cover', 'set_cover_tilt_position', { entity_id: 'cover.living', tilt_position: 50 }]);
});

test('climate popup: a range thermostat shows heat/cool steppers instead of the dial', () => {
  const el = mount();
  const h = climateHass();
  h.states['climate.ac'].state = 'heat_cool';
  h.states['climate.ac'].attributes = { friendly_name: 'Heat pump', hvac_modes: ['off', 'heat_cool'],
    supported_features: 2 | 128 | 256, target_temp_low: 19, target_temp_high: 23, min_temp: 7, max_temp: 35 };
  el.hass = h;
  el.openDevicePopup('climate.ac');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.cdial'), null);
  assert.ok(pop.querySelector('.crange'));
  assert.equal(pop.querySelector('.rgrow[data-k=lo] b').textContent, '19°');
  assert.equal(pop.querySelector('.rgrow[data-k=hi] b').textContent, '23°');
  pop.querySelector('[data-a=hiup]').onclick();
  assert.deepEqual(h.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.ac', target_temp_low: 19, target_temp_high: 24 }]);
});

test('climate popup: no temperature controls when the device has no settable target', () => {
  const el = mount();
  const h = climateHass();
  h.states['climate.ac'].state = 'fan_only';
  h.states['climate.ac'].attributes = { friendly_name: 'Fan', hvac_modes: ['off', 'fan_only'], supported_features: 8 };
  el.hass = h;
  el.openDevicePopup('climate.ac');
  const pop = el.shadowRoot.getElementById('fpPop');
  assert.equal(pop.querySelector('.cdial'), null);
  assert.equal(pop.querySelector('.crange'), null);
  assert.ok(pop.querySelector('.cro'));
});

// ---------------------------------------------------------------- 0.5.0 foundation: config + active devices
test('config: power, todo and active are validated', () => {
  const el = mount();
  assert.throws(() => el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), power: { max: 3000 } }), /"power"/);        // no entity
  assert.throws(() => el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), power: { entity: 'sensor.p', warn: 2 } }), /"power"/); // warn out of 0..1
  assert.throws(() => el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), todo: { entity: 'sensor.x' } }), /"todo"/);  // not a todo.
  assert.throws(() => el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), active: 'x' }), /"active"/);
  // valid ones do not throw
  el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), power: { entity: 'sensor.p', max: 3000, warn: 0.8, devices: ['sensor.w'], switch: 'input_boolean.ls' },
    todo: { entity: 'todo.shopping' }, active: false });
});

test('active devices: climate on, vacuum cleaning, media playing; cover idle and off climate excluded', () => {
  const el = mount();
  const h = fakeHass({ states: [
    st('climate.liv', 'heat', { friendly_name: 'Heater', temperature: 21 }),
    st('climate.off', 'off', { friendly_name: 'AC' }),
    st('vacuum.rob', 'cleaning', { friendly_name: 'Robot' }),
    st('media_player.tv', 'playing', { friendly_name: 'TV', media_title: 'Film' }),
    st('cover.win', 'open', { current_position: 100, friendly_name: 'Shutter' }),
    st('switch.boiler', 'on', { friendly_name: 'Boiler' }),
  ] });
  for (const id of ['climate.liv', 'climate.off', 'vacuum.rob', 'media_player.tv', 'cover.win', 'switch.boiler'])
    h.entities[id] = { entity_id: id, area_id: 'living_room' };
  el.hass = h;
  const ids = el._activeDevices().map(d => d.id).sort();
  assert.deepEqual(ids, ['climate.liv', 'media_player.tv', 'vacuum.rob']);
  assert.equal(el._activeDevices().find(d => d.id === 'climate.liv').label, 'Heater · 21°');
  assert.equal(el._activeDevices().find(d => d.id === 'media_player.tv').label, 'Film');
});

test('active devices: an entity without its own area counts in its device\'s area', () => {
  const el = mount();
  const h = fakeHass({ states: [st('vacuum.rob', 'cleaning', { friendly_name: 'Robot' }),
    st('media_player.far', 'playing', { friendly_name: 'Far' })] });
  h.devices = { d1: { id: 'd1', area_id: 'living_room' }, d2: { id: 'd2', area_id: 'garage' } };
  h.entities['vacuum.rob'] = { entity_id: 'vacuum.rob', area_id: null, device_id: 'd1' };
  h.entities['media_player.far'] = { entity_id: 'media_player.far', device_id: 'd2' };
  el.hass = h;
  assert.deepEqual(el._activeDevices().map(d => d.id), ['vacuum.rob']);
});

test('active devices: the `active` option adds entities; active:false turns them off', () => {
  const el = mount(Floorplan3DCard, { active: ['switch.boiler'] });
  const h = fakeHass({ states: [st('switch.boiler', 'on', { friendly_name: 'Boiler' })] });
  h.entities['switch.boiler'] = { entity_id: 'switch.boiler', area_id: null };   // not in an area, but listed
  el.hass = h;
  assert.deepEqual(el._activeDevices().map(d => d.id), ['switch.boiler']);
  el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), active: false });
  el.hass = h;
  assert.deepEqual(el._activeDevices(), []);
});

// ---------------------------------------------------------------- 0.5.0 overview widgets (DOM)
function ovHass(states, ws = () => ({})) {
  const h = fakeHass({ states });
  h.calls = []; h.ws = [];
  h.callService = (domain, service, data) => h.calls.push([domain, service, data]);
  h.connection = { sendMessagePromise: async m => { h.ws.push(m); return ws(m); } };
  return h;
}
const sr = el => el.shadowRoot;

test('overview: no power, todo or active device → the column is hidden', () => {
  const el = mount();
  el.hass = ovHass([]);
  assert.equal(sr(el).getElementById('fp-ovcol').style.display, 'none');
  assert.equal(sr(el).getElementById('fp-pwr').innerHTML, '');
  assert.equal(el.getViewInset(null), null);
});

test('power: value, bar and colours follow max and warn', () => {
  const el = mount(Floorplan3DCard, { power: { entity: 'sensor.home_power', max: 3000, warn: 0.8 } });
  el.hass = ovHass([st('sensor.home_power', '1500', { unit_of_measurement: 'W', friendly_name: 'Home' })]);
  const p = sr(el).getElementById('fp-pwr');
  assert.equal(p.querySelector('.fpo-pwrkw').innerHTML, '1.50');
  assert.match(p.querySelector('.fpo-pwrbar i').attrs.style, /width:50\.0%;background:#7ad19a/);
  assert.equal(sr(el).getElementById('fp-ovcol').style.display, '');
  el.hass = ovHass([st('sensor.home_power', '2.6', { unit_of_measurement: 'kW' })]);   // kW, above warn
  assert.equal(p.querySelector('.fpo-pwrkw').innerHTML, '2.60');
  assert.match(p.querySelector('.fpo-pwrbar i').attrs.style, /background:#ffb35c/);
  el.hass = ovHass([st('sensor.home_power', '2900', { unit_of_measurement: 'W' })]);    // above 90%
  assert.match(p.querySelector('.fpo-pwrbar i').attrs.style, /background:#ff6b6b/);
});

test('power: meter missing → n/a; meter offline → partial sum of the devices', () => {
  const el = mount(Floorplan3DCard, { power: { entity: 'sensor.home_power', devices: ['sensor.oven_w'] } });
  el.hass = ovHass([]);
  assert.ok(sr(el).getElementById('fp-pwr').querySelector('.fpo-pwrtag.na'));
  el.hass = ovHass([st('sensor.home_power', 'unavailable'), st('sensor.oven_w', '800', { unit_of_measurement: 'W' })]);
  const p = sr(el).getElementById('fp-pwr');
  assert.equal(p.querySelector('.fpo-pwrkw').innerHTML, '0.80');
  assert.ok(p.querySelector('.fpo-pwrtag.warn'));     // meter offline
});

test('power: expanding fetches history once, draws the graph, the breakdown and the fail-safe switch', async () => {
  const now = Date.now() / 1000;
  const el = mount(Floorplan3DCard, { power: { entity: 'sensor.home_power', max: 3000, devices: ['sensor.oven_w'], switch: 'input_boolean.ls' } });
  const states = [st('sensor.home_power', '1000', { unit_of_measurement: 'W' }),
    st('sensor.oven_w', '600', { unit_of_measurement: 'W', friendly_name: 'Oven' }), st('input_boolean.ls', 'on')];
  const h = ovHass(states, m => m.type === 'history/history_during_period'
    ? { 'sensor.home_power': [{ s: '500', lu: now - 3000 }, { s: '1200', lu: now - 600 }] } : {});
  el.hass = h;
  const p = sr(el).getElementById('fp-pwr');
  assert.equal(p.querySelector('svg'), null);
  p.querySelector('.fpo-pwrtop').click();
  await tick(); await tick();
  assert.equal(h.ws.filter(m => m.type === 'history/history_during_period').length, 1);
  assert.deepEqual(h.ws[0].entity_ids, ['sensor.home_power']);
  assert.ok(p.querySelector('.fpo-pwr.expanded'));
  assert.ok(p.querySelector('svg path'));
  const legend = p.querySelectorAll('.fpo-pwrlg .fpo-nm').map(n => n.innerHTML);
  assert.deepEqual(legend, ['Oven', 'Rest']);       // 1000 W total, 600 W listed → 400 W rest
  p.querySelector('[data-auto]').click();
  assert.deepEqual(h.calls.pop(), ['input_boolean', 'toggle', { entity_id: 'input_boolean.ls' }]);
  // collapsing and expanding again within a minute does not ask for history again
  p.querySelector('.fpo-pwrtop').click(); p.querySelector('.fpo-pwrtop').click();
  await tick();
  assert.equal(h.ws.filter(m => m.type === 'history/history_during_period').length, 1);
});

test('shopping: count chip, items from the list, add and remove call the todo services', async () => {
  const el = mount(Floorplan3DCard, { todo: { entity: 'todo.fpo-shopping' } });
  let items = [{ uid: 'a1', summary: 'Milk', status: 'needs_action' }, { uid: 'b2', summary: 'Eggs <6>', status: 'needs_action' },
    { uid: 'c3', summary: 'Old', status: 'completed' }];
  const h = ovHass([st('todo.fpo-shopping', '2', { friendly_name: 'Shopping' })], m => m.type === 'todo/item/list' ? { items } : {});
  el.hass = h;
  await tick(); await tick();
  const t = sr(el).getElementById('fp-todo');
  assert.equal(t.querySelector('.fpo-shtag').innerHTML, '2');
  const prev = t.querySelector('.fpo-shprev');
  assert.equal(prev.childNodes.length, 1);                 // escaped: text, not an element
  assert.equal(prev.childNodes[0].data, 'Milk, Eggs <6>'); // and the completed item is left out
  t.querySelector('.fpo-shtop').click();
  await tick(); await tick();
  assert.equal(t.querySelectorAll('.fpo-shitem').length, 2);
  t.querySelector('.fpo-shdel').click();
  assert.deepEqual(h.calls.pop(), ['todo', 'remove_item', { entity_id: 'todo.fpo-shopping', item: 'a1' }]);
  const inp = t.querySelector('.fpo-shadd input');
  inp.value = '  Bread '; t.querySelector('.fpo-shadd button').click();
  assert.deepEqual(h.calls.pop(), ['todo', 'add_item', { entity_id: 'todo.fpo-shopping', item: 'Bread' }]);
  // edited elsewhere: the entity's count changes → the list is fetched again
  const before = h.ws.filter(m => m.type === 'todo/item/list').length;
  items = [{ uid: 'b2', summary: 'Eggs <6>', status: 'needs_action' }];
  h.states['todo.fpo-shopping'] = { entity_id: 'todo.fpo-shopping', state: '1', attributes: { friendly_name: 'Shopping' } };
  el.hass = { ...h };
  await tick(); await tick();
  assert.ok(h.ws.filter(m => m.type === 'todo/item/list').length > before);
  assert.equal(t.querySelectorAll('.fpo-shitem').length, 1);
});

test('active chips: one per device at work; tap opens its popup', () => {
  const el = mount();
  const h = ovHass([st('vacuum.rob', 'cleaning', { friendly_name: 'Robot' }), st('media_player.tv', 'idle', { friendly_name: 'TV' })]);
  h.entities['vacuum.rob'] = { entity_id: 'vacuum.rob', area_id: 'living_room' };
  h.entities['media_player.tv'] = { entity_id: 'media_player.tv', area_id: 'living_room' };
  el.hass = h;
  const chips = sr(el).getElementById('fp-active').querySelectorAll('.fpo-jchip');
  assert.equal(chips.length, 1);
  assert.equal(chips[0].querySelector('.fpo-jnm').innerHTML, 'Robot');
  let opened = null; el.openDevicePopup = id => { opened = id; };
  chips[0].click();
  assert.equal(opened, 'vacuum.rob');
});

test('overview column: hide/show is remembered and frees the right inset', () => {
  const el = mount(Floorplan3DCard, { power: { entity: 'sensor.home_power' } });
  el.hass = ovHass([st('sensor.home_power', '100', { unit_of_measurement: 'W' })]);
  const col = sr(el).getElementById('fp-ovcol');
  col.clientWidth = 292;
  assert.deepEqual(el.getViewInset(null), { right: 316 });
  sr(el).getElementById('fp-ovhide').click();
  assert.ok(col.classList.contains('hidden'));
  assert.equal(localStorage.getItem('fp3d:ov-hidden'), '1');
  assert.equal(el.getViewInset(null), null);
  sr(el).getElementById('fp-ovshow').click();
  assert.equal(localStorage.getItem('fp3d:ov-hidden'), '0');
  assert.deepEqual(el.getViewInset(null), { right: 316 });
});

test('a subclass with its own power widget (same old names) is left alone by the overview', async () => {
  // like a home card built on the engine: its own _renderPower/_pwrGraph/_sampleSum/_fetchPwrHist, its own
  // _pwrExpanded/_pwrTab fields, an element #pwr and classes .pwr/.shop/.jchip in its overlay
  let called = 0;
  const House = B => class extends B {
    _renderPower() { called++; } _pwrGraph() { called++; } _sampleSum() { called++; } async _fetchPwrHist() { called++; }
    onSceneReady() { this.overlay.insertAdjacentHTML('beforeend', '<div id="pwr"><div class="pwr">house</div></div><div class="jchip">x</div>'); }
  };
  const el = mount(House(Floorplan3DCard), { power: { entity: 'sensor.home_power' }, active: false });
  el._pwrExpanded = true; el._pwrTab = '24h';
  const h = ovHass([st('sensor.home_power', '900', { unit_of_measurement: 'W' })]);
  el.hass = h;
  el.onSceneReady();
  el.hass = { ...h };
  assert.equal(called, 0);                                                   // the engine never calls them
  assert.equal(sr(el).getElementById('fp-pwr').querySelector('.fpo-pwrkw').innerHTML, '0.90');
  assert.ok(!sr(el).getElementById('fp-pwr').querySelector('.fpo-pwr.expanded'));   // its _pwrExpanded is not ours
  assert.equal(sr(el).getElementById('pwr').querySelector('.pwr').innerHTML, 'house');
  for (const k of Object.getOwnPropertyNames(Floorplan3DCard.prototype).filter(k => /^_ov/.test(k)))
    assert.equal(typeof el[k], 'function');                                  // the _ov names exist
  // with no power, no todo and active:false the engine's column stays out of the way
  const el2 = mount(House(Floorplan3DCard), { active: false });
  el2.hass = ovHass([st('climate.liv', 'heat', { friendly_name: 'Heater' })]);
  assert.equal(sr(el2).getElementById('fp-ovcol').style.display, 'none');
  assert.equal(el2.getViewInset(null), null);
});

test('getActiveInfo: a listed Home Connect appliance in "run" gets a chip; the hook can rename it', () => {
  const el = mount(Floorplan3DCard, { active: ['sensor.oven_state'] });
  el.hass = ovHass([st('sensor.oven_state', 'run', { friendly_name: 'Oven state' })]);
  assert.deepEqual(el._activeDevices().map(d => d.name), ['Oven state']);
  const Mine = B => class extends B {
    getActiveInfo(id, s, listed) { return id === 'sensor.oven_state' && s.state === 'run' ? { name: 'Oven', sub: '180°C', sev: null } : super.getActiveInfo(id, s, listed); }
  };
  const el2 = mount(Mine(Floorplan3DCard), { active: ['sensor.oven_state'] });
  el2.hass = ovHass([st('sensor.oven_state', 'run')]);
  const chip = sr(el2).getElementById('fp-active').querySelector('.fpo-jchip');
  assert.equal(chip.querySelector('.fpo-jnm').innerHTML, 'Oven');
  assert.equal(chip.querySelector('.fpo-jst').innerHTML, '180°C');
});

test('room temperature: an oven in the area is not taken for the room', () => {
  const el = mount();
  const kitchen = el._model.rooms.find(r => r.id === 'kitchen');
  const h = fakeHass();                                        // kitchen: sensor.a_oven_temperature 200, kitchen 21.5
  el.hass = h;
  assert.equal(el._roomSensor(kitchen, 'temperature', el.areaEntities(kitchen)), 'sensor.kitchen_temperature');
  h.areas.kitchen.temperature_entity_id = 'sensor.a_oven_temperature';   // chosen in HA: the owner knows best
  el.hass = { ...h };
  assert.equal(el._roomSensor(kitchen, 'temperature', el.areaEntities(kitchen)), 'sensor.a_oven_temperature');
});

test('a light with a place makes its own halo, not the glow of the whole room', () => {
  const rooms = JSON.parse(JSON.stringify(DEMO_PLAN.rooms));
  rooms[0].lights = [{ entity: 'light.living', at: [40, 40] }];
  const el = mount(Floorplan3DCard, { rooms });
  el.hass = fakeHass();
  const C = el._scene.calls;
  assert.deepEqual(C.find(c => c[0] === 'glow' && c[1] === 'living').slice(2, 3), [0]);
  const spot = C.filter(c => c[0] === 'spot');
  assert.equal(spot.length, 1);
  assert.equal(spot[0][1], 'l:living:light.living');
  assert.deepEqual(spot[0][2].a, [40, 40]);
  assert.deepEqual(spot[0].slice(3), [1, [255, 179, 92]]);
  el.hass = fakeHass({ states: [st('light.living', 'on', { brightness: 255 })] });   // nothing changed: no new call
  assert.equal(C.filter(c => c[0] === 'spot').length, 1);
  el.hass = fakeHass({ states: [st('light.living', 'off')] });
  assert.deepEqual(C.filter(c => c[0] === 'spot').pop().slice(3), [0, null]);
});

test('climate air: the area\'s units by default, placed ones where they are, not twice', () => {
  const hass = extra => { const h = fakeHass({ states: [st('climate.k', 'cool', { temperature: 24, hvac_action: 'cooling' }),
    st('climate.l', 'heat', { temperature: 21.5, hvac_action: 'idle' }), ...(extra || [])] });
    h.entities['climate.k'] = { entity_id: 'climate.k', area_id: 'kitchen' };
    h.entities['climate.l'] = { entity_id: 'climate.l', area_id: 'living_room' };
    return h; };
  let el = mount();
  el.hass = hass();
  let air = el._scene.calls.filter(c => c[0] === 'air');
  const k = air.find(c => c[1] === 'a:kitchen:climate.k');
  assert.deepEqual(k[2].rooms, ['kitchen']);
  assert.deepEqual(k[2].a, el._model.rooms.find(r => r.id === 'kitchen').labelAt);   // no place: the middle of the room
  assert.deepEqual(k[3], { mode: 'cool', active: true, label: '24°' });
  assert.deepEqual(air.find(c => c[1] === 'a:living:climate.l')[3], { mode: 'heat', active: false, label: '21.5°' });

  const rooms = JSON.parse(JSON.stringify(DEMO_PLAN.rooms));
  rooms[2].climate = [{ entity: 'climate.k', at: [810, 300], spread: ['kitchen'] }];   // the unit is in the hall
  el = mount(Floorplan3DCard, { rooms });
  el.hass = hass();
  air = el._scene.calls.filter(c => c[0] === 'air');
  assert.equal(air.filter(c => c[1].endsWith('climate.k')).length, 1);
  const h = air.find(c => c[1] === 'a:hall:climate.k')[2];
  assert.deepEqual(h.rooms, ['hall', 'kitchen']);
  assert.deepEqual(h.a, [810, 300]);
  assert.ok(h.radius > 300);                                         // reaches far into the kitchen
  el.hass = hass([st('climate.k', 'off')]);
  assert.equal(el._scene.calls.filter(c => c[0] === 'air').pop()[3], null);
});

test('getClimateState: hvac_action first, else the mode; off and unavailable show nothing', () => {
  const el = mount();
  const at = (state, a) => { el.hass = fakeHass({ states: [st('climate.x', state, a)] }); return el.getClimateState('climate.x'); };
  assert.deepEqual(at('cool', { temperature: 24, hvac_action: 'cooling' }), { mode: 'cool', active: true, label: '24°' });
  assert.deepEqual(at('heat_cool', { target_temp_low: 20, target_temp_high: 24, hvac_action: 'heating' }),
    { mode: 'heat', active: true, label: '20°–24°' });
  assert.deepEqual(at('cool', { temperature: 24, hvac_action: 'fan' }), { mode: 'fan', active: true, label: '24°' });
  assert.deepEqual(at('dry', { temperature: 24 }), { mode: 'dry', active: true, label: '24°' });   // no hvac_action
  assert.deepEqual(at('auto', {}), { mode: 'fan', active: false, label: '' });
  assert.equal(at('cool', { hvac_action: 'off' }), null);
  assert.equal(at('off', {}), null);
  assert.equal(at('unavailable', {}), null);
});

test('tap on a device in the plan (lamp, climate badge) opens its popup; more-info with tiles: native', () => {
  const opened = [];
  let el = mount();
  el.hass = fakeHass();
  el.openDevicePopup = id => opened.push(['popup', id]);
  el._onPick({ kind: 'device', id: 'climate.x' });
  el = mount(Floorplan3DCard, { tiles: 'native' });
  el.hass = fakeHass();
  el.openMoreInfo = id => opened.push(['more-info', id]);
  el._onPick({ kind: 'device', id: 'light.lamp' });
  assert.deepEqual(opened, [['popup', 'climate.x'], ['more-info', 'light.lamp']]);
});

test('a detached card frees its scene after 30 s, not before; back in the page it is built again', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const el = mount();
  el.hass = fakeHass();
  const first = el._scene;
  el.remove(); el.disconnectedCallback();
  t.mock.timers.tick(20000);
  assert.equal(el._scene, first);                           // Lovelace moves cards around: still there
  document.body.appendChild(el); el.connectedCallback();
  t.mock.timers.tick(60000);
  assert.equal(el._scene, first);                           // attached again in time: kept
  el.remove(); el.disconnectedCallback();
  t.mock.timers.tick(31000);
  assert.equal(el._scene, null);
  document.body.appendChild(el); el.connectedCallback();
  assert.ok(el._scene && el._scene !== first);
});

test('shopping: the list renews around the field, what is being typed stays', async () => {
  const el = mount(Floorplan3DCard, { todo: { entity: 'todo.fpo-shopping' } });
  let items = [{ uid: 'a1', summary: 'Milk', status: 'needs_action' }];
  const h = ovHass([st('todo.fpo-shopping', '1', { friendly_name: 'Shopping' })], m => m.type === 'todo/item/list' ? { items } : {});
  el.hass = h;
  await tick(); await tick();
  const t = sr(el).getElementById('fp-todo');
  t.querySelector('.fpo-shtop').click();
  await tick(); await tick();
  const inp = t.querySelector('.fpo-shadd input');
  inp.value = 'Choco';
  items = [...items, { uid: 'b2', summary: 'Eggs', status: 'needs_action' }];
  h.states['todo.fpo-shopping'] = { entity_id: 'todo.fpo-shopping', state: '2', attributes: { friendly_name: 'Shopping' } };
  el.hass = { ...h };
  await tick(); await tick();
  assert.equal(t.querySelector('.fpo-shadd input'), inp);   // the same field: focus and phone keyboard too
  assert.equal(inp.value, 'Choco');
  assert.equal(t.querySelectorAll('.fpo-shitem').length, 2);
  assert.equal(t.querySelector('.fpo-shtag').innerHTML, '2');
  assert.equal(t.querySelectorAll('.fpo-shtag').length, 1);
  t.querySelectorAll('.fpo-shdel')[1].click();
  assert.deepEqual(h.calls.pop(), ['todo', 'remove_item', { entity_id: 'todo.fpo-shopping', item: 'b2' }]);
});

test('light popup: effects of a light or a group, sent only to the lights that have them; bars in the real colour', async () => {
  const el = mount(Floorplan3DCard, { light_groups: [{ name: 'Lamps', entities: ['light.lamp', 'light.living'] }] });
  const h = panelHass();
  h.states['light.lamp'].attributes = { supported_color_modes: ['brightness'] };
  h.states['light.living'].attributes = { brightness: 128, rgb_color: [255, 100, 0], supported_color_modes: ['xy'], supported_features: 4, effect_list: ['off', 'candle', '<b>x</b>'], effect: 'candle' };
  el.hass = h; el.selectRoom('living'); await tick(); await tick();
  assert.match(el.shadowRoot.querySelector('#pList .ct.light .cbar i').style.background, /255,100,0/);
  el.openDevicePopup('light.lamp');
  const pop = el.shadowRoot.getElementById('fpPop'), fx = pop.querySelectorAll('.lc-fx button');
  assert.deepEqual(fx.map(b => b.textContent), ['No effect', 'Candle', '<b>x</b>']); assert.equal(pop.querySelectorAll('.lc-fx b').length, 0);
  assert.deepEqual(fx.map(b => b.classList.contains('act')), [false, true, false]); assert.match(pop.querySelector('.lc-bri .fill').style.background, /255,100,0/);
  fx[0].onclick(); assert.deepEqual(h.calls.pop(), ['light', 'turn_on', { entity_id: ['light.living'], effect: 'off' }]);
  assert.equal(pop.querySelector('.lc-fx').style.display, 'none'); pop.querySelector('[data-sel=fx]').onclick(); assert.equal(pop.querySelector('.lc-fx').style.display, '');
});

const { DEVICE_CSS: DEVICE_STYLE } = await import('../dist/floorplan-devices.js');
test('colour wheel: the hue sent is the colour drawn under the finger', () => {
  const css = [...DEVICE_STYLE.matchAll(/\.cwheel\{[^}]*conic-gradient\(from (\d+)deg,([^)]+)\)/g)][0], from = +css[1], stops = css[2].split(',');
  assert.deepEqual(stops, ['red', '#ff0', '#0f0', '#0ff', '#00f', '#f0f', 'red']);             // hue 0, 60, 120… clockwise, from `from` (0 = top)
  const el = mount(), h = panelHass(); h.states['light.living'].attributes = { brightness: 128, supported_color_modes: ['hs'], hs_color: [0, 100], friendly_name: 'Living' };
  el.hass = h; el.openDevicePopup('light.living'); const kn = el.shadowRoot.getElementById('fpPop').querySelector('.kn');
  for (const hue of [0, 90, 240]) {
    h.states['light.living'].attributes.hs_color = [hue, 100]; el.hass = { ...h }; const x = parseFloat(kn.style.left) - 50, y = parseFloat(kn.style.top) - 50;
    const drawn = (Math.atan2(x, -y) * 180 / Math.PI - from + 720) % 360;                        // clockwise from the top, as CSS does
    assert.ok(Math.abs(drawn - hue) < 0.5, `hue ${hue} is drawn at ${drawn}`);
  }
});
