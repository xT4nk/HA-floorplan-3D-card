// node --test tests/ — supported_features for covers and climate (0.4.5), logic only (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';

const { DeviceTiles } = await import('../dist/floorplan-devices.js');
const Host = DeviceTiles(class { refreshDevices() {} });

const hass = states => ({
  states,
  formatEntityState: s => s.state,
  calls: [],
  callService(domain, service, data) { this.calls.push([domain, service, data]); },
});
const mk = states => { const h = new Host(); h._hass = hass(states); return h; };
// CoverEntityFeature / ClimateEntityFeature bits
const C = { OPEN: 1, CLOSE: 2, SET_POSITION: 4, STOP: 8, SET_TILT: 128 };
const CL = { TARGET_TEMP: 1, TARGET_RANGE: 2, FAN: 8, SWING: 32, TURN_OFF: 128, TURN_ON: 256 };

// ---------------------------------------------------------------- covers
test('cover: no supported_features is treated as the full set (no regression)', () => {
  const feat = mk({})._dtCoverFeat({ attributes: {} });
  assert.ok((feat & C.OPEN) && (feat & C.CLOSE) && (feat & C.SET_POSITION) && (feat & C.STOP));
});

test('cover: the icon follows device_class and open/closed, user icon wins', () => {
  const h = mk({});
  assert.equal(h._dtCoverIcon({ attributes: { device_class: 'garage' } }, false), 'mdi:garage');
  assert.equal(h._dtCoverIcon({ attributes: { device_class: 'garage' } }, true), 'mdi:garage-open');
  assert.equal(h._dtCoverIcon({ attributes: {} }, true), 'mdi:window-shutter-open');
  assert.equal(h._dtCoverIcon({ attributes: { icon: 'mdi:x' } }, true), 'mdi:x');
});

test('cover: tilt step calls set_cover_tilt_position, clamped to 0..100', () => {
  const h = mk({ 'cover.v': { state: 'open', attributes: { current_tilt_position: 95 } } });
  h._dtCoverTiltStep('cover.v', +10);
  assert.deepEqual(h._hass.calls.pop(), ['cover', 'set_cover_tilt_position', { entity_id: 'cover.v', tilt_position: 100 }]);
  h._dtCoverTiltStep('cover.v', -200);
  assert.deepEqual(h._hass.calls.pop(), ['cover', 'set_cover_tilt_position', { entity_id: 'cover.v', tilt_position: 0 }]);
});

// ---------------------------------------------------------------- climate
test('climate: the step defaults to 1 degree', () => {
  const h = mk({ 'climate.x': { state: 'heat', attributes: { temperature: 20, min_temp: 16, max_temp: 30 } } });
  h._dtClimStep('climate.x', +1);
  assert.deepEqual(h._hass.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.x', temperature: 21 }]);
});

test('climate: target_temp_step gives half-degree steps', () => {
  const h = mk({ 'climate.h': { state: 'heat', attributes: { temperature: 21, target_temp_step: 0.5, min_temp: 7, max_temp: 35 } } });
  h._dtClimStep('climate.h', +1);
  assert.deepEqual(h._hass.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.h', temperature: 21.5 }]);
});

test('climate without TURN_ON: the power button uses set_hvac_mode to a real mode', () => {
  const h = mk({ 'climate.noon': { state: 'off', attributes: { hvac_modes: ['off', 'heat'], supported_features: CL.TARGET_TEMP } } });
  h._dtClimPower('climate.noon');
  assert.deepEqual(h._hass.calls.pop(), ['climate', 'set_hvac_mode', { entity_id: 'climate.noon', hvac_mode: 'heat' }]);
});

test('climate with TURN_ON: the power button uses turn_on', () => {
  const h = mk({ 'climate.hason': { state: 'off', attributes: { hvac_modes: ['off', 'heat'], supported_features: CL.TARGET_TEMP | CL.TURN_ON } } });
  h._dtClimPower('climate.hason');
  assert.deepEqual(h._hass.calls.pop(), ['climate', 'turn_on', { entity_id: 'climate.hason' }]);
});

test('climate range: the two targets are set together and kept in order', () => {
  const h = mk({ 'climate.r': { state: 'heat_cool', attributes: { target_temp_low: 20, target_temp_high: 24, min_temp: 7, max_temp: 35 } } });
  h._dtClimRange('climate.r', 25, 24);                 // low above high → swapped
  assert.deepEqual(h._hass.calls.pop(), ['climate', 'set_temperature', { entity_id: 'climate.r', target_temp_low: 24, target_temp_high: 25 }]);
});

test('climate feature default: fan and swing from the modes, turn on/off from >1 hvac mode', () => {
  const h = mk({});
  const feat = h._dtClimFeat({ attributes: { hvac_modes: ['off', 'heat'], fan_modes: ['low'], swing_modes: ['off', 'on'] } });
  assert.ok((feat & CL.TARGET_TEMP) && (feat & CL.FAN) && (feat & CL.SWING) && (feat & CL.TURN_ON));
});
