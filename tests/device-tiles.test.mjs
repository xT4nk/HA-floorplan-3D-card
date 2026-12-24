// node --test tests/ — device tiles logic (no DOM): M3 optimistic state, M4 offline labels, M5 touch-action.
import test from 'node:test';
import assert from 'node:assert/strict';

const { DeviceTiles, DEVICE_CSS, DEVICE_TEXT } = await import('../dist/floorplan-devices.js');

// Minimal host that uses the mixin, with the one method the mixin calls back into.
const Host = DeviceTiles(class { refreshDevices() {} });

const hass = states => ({
  states,
  formatEntityState: s => ({ unavailable: 'Unavailable', unknown: 'Unknown' }[s.state] ?? s.state),
  callService: async () => {},
});
const mk = states => { const h = new Host(); h._hass = hass(states); return h; };
const tick = () => new Promise(r => setTimeout(r, 0));

// ---------------------------------------------------------------- M3
test('M3: no optimistic state for an unavailable entity', () => {
  const h = mk({ 'cover.x': { state: 'unavailable', attributes: {} } });
  h._dtOptSet('cover.x', { state: 'opening' }, 45000);
  assert.equal(h._dtOpt && h._dtOpt['cover.x'], undefined);
});

test('M3: optimistic state still applies to an available entity', () => {
  const h = mk({ 'cover.x': { state: 'closed', attributes: {} } });
  h._dtOptSet('cover.x', { state: 'opening' }, 45000);
  assert.equal(h._dtSt('cover.x').state, 'opening');
});

test('M3: a rejected service call clears the optimistic patch', async () => {
  const h = mk({ 'cover.x': { state: 'closed', attributes: {} } });
  h._hass.callService = async () => { throw new Error('refused'); };
  h._dtCmd('cover', 'open_cover', { entity_id: 'cover.x' }, { state: 'opening' }, 45000);
  assert.equal(h._dtSt('cover.x').state, 'opening');   // applied right away
  await tick();
  assert.equal(h._dtSt('cover.x').state, 'closed');    // rolled back after the rejection
});

// ---------------------------------------------------------------- M4
test('M4: _dtOffline gives HA\'s word for unavailable/unknown, null otherwise', () => {
  const h = mk({});
  assert.equal(h._dtOffline({ state: 'unavailable' }), 'Unavailable');
  assert.equal(h._dtOffline({ state: 'unknown' }), 'Unknown');
  assert.equal(h._dtOffline({ state: 'on' }), null);
});

test('M4: an unavailable climate is not labelled "hvac_unavailable"', () => {
  const h = mk({});
  const label = h._dtHvac({ state: 'unavailable', attributes: {} }, 'unavailable').label;
  assert.doesNotMatch(label, /^hvac_/);
  assert.equal(label, 'Unavailable');
});

test('M4: a real climate mode keeps its own label (no regression)', () => {
  const h = mk({});
  assert.doesNotMatch(h._dtHvac({ state: 'cool', attributes: {} }, 'cool').label, /^hvac_/);
});

// ---------------------------------------------------------------- M5
test('M5: horizontal bars use touch-action:pan-y so the panel can scroll', () => {
  assert.match(DEVICE_CSS, /\.ct \.cbar\{[^}]*touch-action:pan-y/);
  assert.match(DEVICE_CSS, /\.ckel\{[^}]*touch-action:pan-y/);
  assert.doesNotMatch(DEVICE_CSS, /\.ct \.cbar\{[^}]*touch-action:none/);
});

// ---------------------------------------------------------------- power of a TV that cannot switch on by itself
const TV = (state, features, remote) => {
  const h = mk({ 'media_player.tv': { state, attributes: { supported_features: features } } }); h.calls = []; h._hass.callService = async (...c) => { h.calls.push(c); };
  if (remote) h.mediaRemote = id => (id === 'media_player.tv' ? remote : null); return h;
};
const OFF = 256, ON = 128, REMOTE = { media_player: 'media_player.tv', remote: 'remote.tv' };
const power = h => h._dtMediaPower('media_player.tv', h._dtSt('media_player.tv'));

test('TV power: its own services first, then the key of its remote, else no button', () => {
  assert.equal(power(TV('off', ON | OFF)), 'turn_on'); assert.equal(power(TV('off', ON | OFF, REMOTE)), 'turn_on'); assert.equal(power(TV('on', OFF, REMOTE)), 'turn_off');
  assert.equal(power(TV('off', OFF)), null);                                       // it used to call media_player.toggle, which such a TV refuses
  assert.equal(power(TV('off', OFF, REMOTE)), 'wake'); assert.equal(power(TV('standby', OFF, REMOTE)), 'wake'); assert.equal(power(TV('on', 0, REMOTE)), 'key');
  for (const s of ['unavailable', 'unknown']) assert.equal(power(TV(s, OFF, REMOTE)), null);      // it may be on: the key is a toggle
  assert.equal(power(TV('unavailable', OFF, { ...REMOTE, wake_states: ['unavailable'] })), 'wake');
  assert.equal(power(TV('off', OFF, { ...REMOTE, keys: { power: null } })), null); assert.equal(power(TV('off', OFF, { media_player: 'media_player.tv' })), null);
  assert.equal(power(TV('off', ON | OFF, { ...REMOTE, power_on: { key: 'power' } })), 'wake');    // asked for explicitly
});

test('TV power: the key is sent once, a second tap while the TV wakes does not switch it off again', () => {
  const h = TV('off', OFF, REMOTE); h._dtMediaAction('media_player.tv', 'power');
  assert.deepEqual(h.calls, [['remote', 'send_command', { entity_id: 'remote.tv', command: 'KEY_POWER' }]]); assert.equal(h._dtSt('media_player.tv').state, 'on');
  h._dtMediaAction('media_player.tv', 'power'); assert.equal(h.calls.length, 1);
  h._hass.states['media_player.tv'].state = 'on'; h._dtMediaAction('media_player.tv', 'power'); assert.deepEqual(h.calls[1], ['media_player', 'turn_off', { entity_id: 'media_player.tv' }]);
});

test('TV power: keys, send and power_on of the TV Remote Card are followed; a refused command is forgotten', async () => {
  let h = TV('off', OFF, { ...REMOTE, keys: { power: 'POWER' }, send: { service: 'webostv.button', field: 'button', target: 'media_player.lg', data: { x: 1 } } });
  h._dtMediaAction('media_player.tv', 'power'); assert.deepEqual(h.calls, [['webostv', 'button', { entity_id: 'media_player.lg', x: 1, button: 'POWER' }]]);
  h = TV('off', OFF, { ...REMOTE, power_on: { service: 'script.wake', data: { room: 'a' } } });
  h._dtMediaAction('media_player.tv', 'power'); assert.deepEqual(h.calls, [['script', 'wake', { entity_id: 'media_player.tv', room: 'a' }]]);
  h = TV('off', OFF, REMOTE); let n = 0; h._hass.callService = async () => { n++; throw new Error('refused'); };
  h._dtMediaAction('media_player.tv', 'power'); await tick(); assert.equal(h._dtSt('media_player.tv').state, 'off'); h._dtMediaAction('media_player.tv', 'power'); assert.equal(n, 2);
  await tick();
});

// ---------------------------------------------------------------- effects of a light
test('effects: only lights that have them, "no effect" first, names from Home Assistant', () => {
  const st = (features, list) => ({ state: 'on', attributes: { supported_features: features, effect_list: list } });
  const h = mk({ 'light.a': st(4, ['candle', 'off', 'slow_fade']), 'light.b': st(4, ['candle', 'rain']), 'light.c': st(0, ['ghost']), 'light.d': st(4, ['off']), 'light.e': st(4, null) });
  assert.deepEqual(h._dtEffects(['light.a']), ['off', 'candle', 'slow_fade']); assert.deepEqual(h._dtEffects(['light.a', 'light.b', 'light.c']), ['off', 'candle', 'slow_fade', 'rain']);
  for (const i of ['light.c', 'light.d', 'light.e', 'light.none']) assert.deepEqual(h._dtEffects([i]), []);
  const s = h._hass.states['light.a']; assert.deepEqual(['off', 'candle', 'slow_fade'].map(e => h._dtEffectName(s, e)), ['No effect', 'Candle', 'Slow fade']);
  h._hass.formatEntityAttributeValue = (_, a, v) => (v === 'candle' ? 'Candela' : v); assert.deepEqual(['candle', 'slow_fade'].map(e => h._dtEffectName(s, e)), ['Candela', 'Slow fade']);
});
