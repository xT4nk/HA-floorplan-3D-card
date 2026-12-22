// node --test tests/ — the weather sky and the weather facts on screen (0.4.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { install } from './helpers/dom.mjs';

install();
console.info = () => {};
const { Floorplan3DCard } = await import('../dist/floorplan-3d-card.js');
const { skyPhase, isNightAt, weatherIcon, CONDITIONS, ALIASES, noise } = await import('../dist/floorplan-sky.js');
const { DEMO_PLAN } = await import('../dist/floorplan-demo.js');

const H = 3600e3, NOW = Date.now();
const st = (id, state, attributes = {}) => [id, { entity_id: id, state, attributes }];
function fakeHass(weather = 'sunny', extra = []) {
  const subs = [];
  return {
    subs,
    states: Object.fromEntries([
      st('sun.sun', 'above_horizon', { elevation: 35, rising: false,
        next_setting: new Date(NOW + 4 * H).toISOString(), next_rising: new Date(NOW + 16 * H).toISOString() }),
      st('weather.home', weather, { temperature: 16.4 }),
      st('sensor.inside_t', '21.46'), st('sensor.inside_h', '52.3'),
      ...extra,
    ]),
    entities: {}, devices: {}, areas: {}, themes: { darkMode: true }, locale: { language: 'en' },
    connection: { subscribeMessage(cb, msg) { subs.push({ cb, msg, un: false }); const s = subs.at(-1);
      return Promise.resolve(() => { s.un = true; return Promise.resolve(); }); } },
  };
}
const fakeScene = () => ({ setTheme() {}, setRoomName() {}, setRoomGlow() {}, setRoomSubLabel() {}, setShutter() {},
  setOpenAlert() {}, setActive() {}, setSize() {}, setInset() {}, focusRoom() {}, resetView() {}, dispose() {}, invalidate() {} });
let n = 0;
function mount(config = {}, hass = fakeHass()) {
  const name = `fp-wx-${++n}`;
  class C extends Floorplan3DCard { _createScene(c, opts) { this._opts = opts; return fakeScene(); } }
  customElements.define(name, C);
  const el = document.createElement(name);
  el.setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), weather: 'weather.home', ...config });
  document.body.appendChild(el);
  el.connectedCallback();
  el.hass = hass;
  return el;
}
const hourly = (hours, cond = 'cloudy') => Array.from({ length: hours }, (_, i) =>
  ({ datetime: new Date(NOW + (i + 1) * H).toISOString(), condition: cond, temperature: 15 - i * 0.5 }));
const wx = el => el.shadowRoot.getElementById('wx');

test('weather options are checked', () => {
  const C = customElements.get('floorplan-3d-card');
  const bad = cfg => assert.throws(() => new C().setConfig({ ...JSON.parse(JSON.stringify(DEMO_PLAN)), ...cfg }));
  bad({ weather: 'sensor.temp' });
  bad({ sky: 'yes' });
  bad({ indoor: { temperature: 3 } });
  bad({ indoor: { pressure: 'sensor.p' } });
});

test('no weather option: no sky, no facts, the 3D keeps its background', () => {
  const el = mount({ weather: undefined });
  assert.equal(el._sky, undefined);
  assert.equal(el._opts.transparent, false);
  assert.equal(wx(el).innerHTML, '');
  assert.equal(el.$wrap.classList.contains('has-sky'), false);
});

test('the sky follows sun and weather; sky: off keeps only the facts', () => {
  const el = mount();
  assert.equal(el._opts.transparent, true);
  assert.ok(el.$wrap.classList.contains('has-sky'));
  assert.deepEqual([el._sky.state.phase, el._sky.state.side, el._sky.state.condition, el._sky.state.animated],
    ['day', 'afternoon', 'sunny', true]);
  const still = mount({ sky: 'static' });
  assert.equal(still._sky.state.animated, false);
  const off = mount({ sky: 'off' });
  assert.equal(off._sky, undefined);
  assert.equal(off._opts.transparent, false);
  assert.match(wx(off).innerHTML, /16°/);
});

test('temperature, high/low, inside and the next 24 hours', () => {
  const hass = fakeHass();
  const el = mount({ indoor: { temperature: 'sensor.inside_t', humidity: 'sensor.inside_h' } }, hass);
  assert.equal(hass.subs.length, 2);
  assert.deepEqual(hass.subs.map(s => s.msg.forecast_type), ['hourly', 'daily']);
  let html = wx(el).innerHTML;
  assert.match(html, /<div class="t">16°<\/div>/);
  assert.match(html, /21\.5° · 52%/);
  assert.doesNotMatch(html, /sunny|Sunny/);                 // no condition name: the sky says it
  hass.subs[0].cb({ forecast: hourly(30, 'partlycloudy') });
  html = wx(el).innerHTML;
  assert.equal((html.match(/<ha-icon/g) || []).length, 25);  // now + 24 hours
  assert.match(html, />Now<ha-icon icon="mdi:weather-sunny"/);
  assert.match(html, /↑15° ↓4°/);                            // without a daily forecast: the next 24 hours (15 … 3.5)
  hass.subs[1].cb({ forecast: [{ datetime: new Date(NOW).toISOString(), temperature: 19, templow: 8 }] });
  assert.match(wx(el).innerHTML, /↑19° ↓8°/);
  assert.match(wx(el).innerHTML, /mdi:weather-night-partly-cloudy/);   // hours after sunset
  assert.match(wx(el).innerHTML, /<ha-icon icon="mdi:weather-partly-cloudy"/);    // and before
});

test('unavailable weather: plain sun sky, no facts; disconnect unsubscribes', () => {
  const hass = fakeHass('unavailable');
  const el = mount({}, hass);
  assert.equal(wx(el).innerHTML, '');
  assert.equal(el._sky.state.condition, null);
  assert.equal(el._sky.state.C.cloud, null);
  el.disconnectedCallback();
  return new Promise(r => setTimeout(r, 0)).then(() => assert.ok(hass.subs.every(s => s.un)));
});

test('weather_info: false keeps only the sky', () => {
  const hass = fakeHass();
  const el = mount({ weather_info: false }, hass);
  assert.equal(wx(el).innerHTML, '');
  assert.equal(hass.subs.length, 0);
  assert.equal(el._sky.state.condition, 'sunny');
});

test('sky phase from sun.sun, night hours, icons, every condition has a scene', () => {
  const sun = (elevation, rising) => ({ attributes: { elevation, rising } });
  assert.deepEqual(skyPhase(sun(30, true)), { phase: 'day', side: 'morning' });
  assert.equal(skyPhase(sun(5, false)).phase, 'golden');
  assert.equal(skyPhase(sun(-3, false)).phase, 'twilight');
  assert.equal(skyPhase(sun(-20, false)).phase, 'night');
  const s = { attributes: { next_rising: new Date(NOW + 10 * H).toISOString(), next_setting: new Date(NOW + 2 * H).toISOString() } };
  assert.equal(isNightAt(s, NOW + H), false);
  assert.equal(isNightAt(s, NOW + 5 * H), true);
  assert.equal(isNightAt(s, NOW + 12 * H), false);
  assert.equal(weatherIcon('sunny', true), 'mdi:weather-night');
  assert.equal(weatherIcon('partlycloudy', true), 'mdi:weather-night-partly-cloudy');
  for (const c of ['clear-night', 'cloudy', 'exceptional', 'fog', 'hail', 'lightning', 'lightning-rainy', 'partlycloudy',
    'pouring', 'rainy', 'snowy', 'snowy-rainy', 'sunny', 'windy', 'windy-variant'])
    assert.ok(CONDITIONS[c] || CONDITIONS[ALIASES[c]], c);
});

test('forecast refused (entity not loaded yet): subscribes again after a minute, not on every update', async () => {
  const h = fakeHass();
  let calls = 0;
  h.connection = { subscribeMessage() { calls++; return Promise.reject(new Error('not found')); } };
  const el = mount({}, h);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(calls, 2);                                   // hourly and daily, both refused
  el.hass = { ...h, states: { ...h.states } };
  assert.equal(calls, 2);                                   // not again right away
  const real = Date.now;
  Date.now = () => real() + 61e3;
  try { el.hass = { ...h, states: { ...h.states } }; } finally { Date.now = real; }
  assert.equal(calls, 4);
});

test('weather facts: an update that changes nothing they read does no work', () => {
  const h = fakeHass();
  const el = mount({ indoor: { temperature: 'sensor.inside_t' } }, h);
  const box = wx(el);
  const first = box.innerHTML;
  assert.ok(first.includes('16°'));
  let reads = 0;
  const F = el._wxFmt, n0 = F.n0;
  F.n0 = { format: v => { reads++; return n0.format(v); } };
  el.hass = { ...h, states: { ...h.states, 'light.x': { state: 'on', attributes: {} } } };   // another entity
  assert.equal(reads, 0);
  el.hass = { ...h, states: { ...h.states, 'weather.home': { state: 'sunny', attributes: { temperature: 18 } } } };
  assert.ok(reads > 0);
  assert.ok(box.innerHTML.includes('18°'));
});

test('hours follow the 12/24 h choice of the profile, not only the language', () => {
  const hours = time_format => {
    const hass = fakeHass();
    hass.locale = { language: 'en', time_format };
    const el = mount({}, hass);
    hass.subs[0].cb({ forecast: hourly(30, 'cloudy') });
    return wx(el).querySelector('.hrs').textContent;
  };
  assert.match(hours('language'), /(AM|PM)/);
  assert.match(hours('12'), /(AM|PM)/);
  assert.doesNotMatch(hours('24'), /(AM|PM)/);
});

test('cloud noise: within 0..1, always the same, no seam where the strip repeats', () => {
  const W = 256, H = 64, n = noise(W, H, 4, 4, 6, 9);
  assert.ok(n.every(v => v >= 0 && v <= 1));
  assert.deepEqual(n, noise(W, H, 4, 4, 6, 9));
  let seam = 0, inside = 0;
  for (let y = 0; y < H; y++) {
    seam = Math.max(seam, Math.abs(n[y * W] - n[y * W + W - 1]));
    for (let x = 1; x < W; x++) inside = Math.max(inside, Math.abs(n[y * W + x] - n[y * W + x - 1]));
  }
  assert.ok(seam <= inside, `seam ${seam} vs ${inside}`);      // the last column continues into the first
});
