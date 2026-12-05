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
