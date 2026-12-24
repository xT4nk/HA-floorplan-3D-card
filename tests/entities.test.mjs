// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { areaIds, sortIds, glowLights, entityArea } from '../dist/floorplan-entities.js';

const hass = { devices: { d1: { area_id: 'kitchen' }, d2: { area_id: null } }, states: { 'light.b': { attributes: { friendly_name: 'Beta' } }, 'light.a': { attributes: { friendly_name: 'Alfa' } } },
  entities: { 'sensor.t': { device_id: 'd1' }, 'light.b': { area_id: 'kitchen' }, 'light.a': { device_id: 'd1' }, 'light.moved': { device_id: 'd1', area_id: 'hall' }, 'light.h': { device_id: 'd1', hidden: true },
    'switch.cfg': { device_id: 'd1', entity_category: 'config' }, 'light.none': { device_id: 'd2' } } };

test('entities of an area: their own area wins over the device, no hidden ones, no settings', () => {
  assert.deepEqual(sortIds(hass, areaIds(hass, 'kitchen')), ['light.a', 'light.b', 'sensor.t']);
  assert.deepEqual(areaIds(hass, 'kitchen', new Set(['light.a'])).includes('light.a'), false);
  assert.deepEqual([areaIds(hass, null), areaIds(null, 'kitchen'), entityArea(hass.entities['light.none'], hass.devices)], [[], [], null]);
});

test('glow: `area` in the list keeps the lights of the area, those with a place are left out', () => {
  const area = ['light.a', 'light.b', 'sensor.t'], placed = new Set(['light.a']);
  assert.deepEqual(glowLights(null, new Set(), area), ['light.a', 'light.b']);
  assert.deepEqual(glowLights(['area', 'light.a'], placed, area), ['light.b']);
  assert.deepEqual(glowLights(['light.a', 'light.c'], placed, area), ['light.c']);              // a list without `area` is only that list
  assert.deepEqual(glowLights(['light.c', 'area'], new Set(), area), ['light.c', 'light.a', 'light.b']);
});
