import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
function load(path, imports = {}, globals = {}) {
  const exports = {};
  const output = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(output, { exports, require: name => imports[name] || require(name), ...globals });
  return exports;
}
const groupingText = load('../src/lib/clientGroupingText.ts');

test('protected requests notify the app on 401 and retain error handling', async () => {
  const events = [];
  let status = 401;
  const { api } = load('../src/lib/api.ts', {}, {
    Event,
    window: { dispatchEvent: event => events.push(event.type) },
    fetch: async (_url, options) => {
      assert.equal(options.credentials, 'include');
      return { status, ok: status === 200, json: async () => status === 200 ? [] : { detail: 'Access denied' } };
    },
  });
  await assert.rejects(api.getDevices(), /Access denied/);
  assert.deepEqual(events, ['orbit:unauthorized']);
  status = 500;
  await assert.rejects(api.getAlerts(), /Access denied/);
  assert.equal(events.length, 1);
  status = 200;
  assert.deepEqual(await api.getDevices(), []);
});

test('node charts render finite coordinates with zero, one or multiple samples', () => {
  for (const data of [[], [0], [29], [29, 30]]) {
    let state = 0;
    const node = { id: 'A', name: 'Node A', status: 'LIVE', framesReceived: 1,
      framesPerSec: 29, queueDepth: 0, lastFrameMs: 0, sparkline: data, queueHistory: data };
    const hooks = { ...React, useEffect: () => {}, useState: () => [state++ === 0 ? [node] : null, () => {}] };
    const Nodes = load('../src/components/Nodes.tsx', { react: hooks, '../lib/api': {} }).default;
    const html = renderToStaticMarkup(React.createElement(Nodes));
    assert.doesNotMatch(html, /NaN|Infinity/);
    if (data.length === 1) assert.match(html, /points="200,40"/);
  }
});

function renderProximity({ calibrated = false, measured = false, paired = false } = {}) {
  const now = Date.now() / 1000;
  const estimate = { bssid: 'C27AD63F15C3', x: 0.4, y: 0.5, rssi_a: -60, rssi_b: -65, confidence: 0.9, method: 'knn' };
  const reading = { bssid: estimate.bssid, rssi_a: paired ? -45 : -60, rssi_b: paired ? -45 : -65, channel_a: paired ? 6 : null, channel_b: paired ? 6 : null, age_a_s: 1, age_b_s: 1, position_status: 'estimated' };
  const devices = [
    { id: estimate.bssid, type: 'AP', bssid: 'C2:7A:D6:3F:15:C3', ssid: 'ORBIT_SECURE', state: 'FLAGGED', score: 85, channel: 6, lastSeen: now,
      reading, estimate: calibrated ? estimate : undefined },
    { id: '001122334455', type: 'AP', bssid: '00:11:22:33:44:55', ssid: 'Other AP', state: 'WATCHING', score: 25, channel: 1, lastSeen: now },
  ];
  const values = [devices,
    [{ id: 'A', status: 'LIVE' }, { id: 'B', status: 'OFFLINE' }], null, false, null,
    measured ? '4' : '2', measured ? '2' : ''];
  let index = 0;
  const hooks = { ...React, useEffect: () => {}, useMemo: fn => fn(), useState: () => [values[index++], () => {}] };
  const Proximity = load('../src/components/Proximity.tsx', { react: hooks, '../lib/api': {} }).default;
  return renderToStaticMarkup(React.createElement(Proximity, { selectedDevice: null, onSelectDevice: () => {} }));
}

test('map anchors nodes at opposite corners and never invents radio coverage', () => {
  const html = renderProximity();
  assert.match(html, /Node A · LIVE/);
  assert.match(html, /Node B · OFFLINE/);
  assert.match(html, /2 m estimated node gap/);
  assert.match(html, /Coverage radius: no surveyed value recorded/);
  assert.doesNotMatch(html, /3 m assumed|220" fill=|position-heat/);
  assert.match(html, /#FCFAF7/);
});

test('map shows only live named APs with real addresses and risk points', () => {
  const html = renderProximity();
  assert.match(html, /ORBIT_SECURE/);
  assert.match(html, /C2:7A:D6:3F:15:C3/);
  assert.match(html, /85 risk points/);
  assert.match(html, /Other AP/);
  assert.match(html, /25 risk points/);
  assert.doesNotMatch(html, /\/100|estimated distance|NaN|Infinity/);
});

test('paired positions show dotted node lines without range rings', () => {
  const html = renderProximity({ paired: true });
  const svg = html.match(/<svg viewBox="0 0 600 560"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(svg);
  assert.match(svg, /two possible estimated positions/);
  assert.equal((svg.match(/stroke-dasharray="3 5"/g) || []).length, 4);
  assert.doesNotMatch(svg, /estimated range from Node/);
});

test('unlocated devices remain selectable while waiting for a position', () => {
  const html = renderProximity();
  assert.match(html, /Waiting for a two-node position/);
  assert.match(html, /These devices are detected/);
});

test('calibrated points and distances require measured layout', () => {
  const unmeasured = renderProximity({ calibrated: true });
  assert.match(unmeasured, /ORBIT_SECURE/);
  assert.match(unmeasured, /Distance: no measured two-node position available/);
  const measured = renderProximity({ calibrated: true, measured: true });
  assert.match(measured, /4 m estimated node gap/);
  assert.match(measured, /Last estimated distance .* A ~/);
});

test('named AP filter excludes clients, hidden SSIDs, malformed MACs and unreadable names', () => {
  const { visibleDevices } = load('../src/components/Proximity.tsx', { '../lib/api': {} });
  const ap = (id, ssid, type = 'AP') => ({ id, ssid, type });
  const result = visibleDevices([
    ap('001122334455', 'Network'), ap('001122334456', 'Network'),
    ap('001122334457', ''), ap('001122334458', 'Bad\uFFFD'),
    ap('001122334459', 'Phone', 'CLIENT'), ap('INVALID', 'Bad MAC'),
  ]);
  assert.deepEqual(Array.from(result, item => item.id), ['001122334455', '001122334456']);
});

test('position pin holds ten seconds, then refreshes, and expires 60 seconds after the last valid reading', () => {
  const { updatePinnedPosition } = load('../src/components/Proximity.tsx', { '../lib/api': {} });
  const pins = new Map();
  const first = { x: 0.2, y: 0.3 };
  const next = { x: 0.8, y: 0.6 };
  assert.equal(updatePinnedPosition(pins, 'AP', first, 1000).estimate.x, 0.2);
  assert.equal(updatePinnedPosition(pins, 'AP', next, 9000).estimate.x, 0.2);
  assert.equal(updatePinnedPosition(pins, 'AP', next, 11000).estimate.x, 0.8);
  assert.equal(updatePinnedPosition(pins, 'AP', undefined, 30000).estimate.x, 0.8);
  assert.equal(updatePinnedPosition(pins, 'AP', undefined, 51001).estimate.x, 0.8);
  assert.equal(updatePinnedPosition(pins, 'AP', undefined, 71001), undefined);
});

test('only named access point alerts appear in the alert feed', () => {
  const { visibleAlerts } = load('../src/lib/alertVisibility.ts');
  const ap = { device_type: 'AP', ssid: 'virus2.4', bssid: '12:34:56:78:9A:BC' };
  const rows = visibleAlerts([ap,
    { device_type: 'Client', ssid: 'Client Station', bssid: '02:00:00:00:00:01' },
    { device_type: 'Client', ssid: 'virus2.4', bssid: '02:00:00:00:00:02' },
    { device_type: 'AP', ssid: '', bssid: '02:00:00:00:00:03' },
  ]);
  assert.deepEqual(Array.from(rows, item => item.bssid), [ap.bssid]);
});

test('RSSI estimates reject missing, invalid and stale readings', () => {
  const { signalDistance } = load('../src/components/Proximity.tsx', { '../lib/api': {} });
  assert.equal(signalDistance(-45, 1), '~1.0 m');
  assert.equal(signalDistance(-75, 1), '~10.0 m');
  for (const value of [null, undefined, NaN, 0, -128]) assert.equal(signalDistance(value, 1), 'Not available');
  assert.equal(signalDistance(-45, 16), 'Not available');
  assert.equal(signalDistance(-45, null), 'Not available');
  const html = renderProximity();
  assert.match(html, /ORBIT_SECURE/);
  assert.match(html, /Other AP/);
  assert.match(html, /Dotted lines connect nodes/);
});


test('paired signal geometry returns mirrored candidates only for valid same-channel readings', () => {
  const { dualSignalPosition } = load('../src/components/Proximity.tsx', { '../lib/api': {} });
  const reading = { rssi_a: -45, rssi_b: -45, channel_a: 6, channel_b: 6, age_a_s: 1, age_b_s: 1 };
  const point = dualSignalPosition(reading, 2);
  assert.equal(point.x, 1);
  assert.equal(point.y, 0);
  assert.equal(dualSignalPosition({ ...reading, channel_b: 11 }, 2), null);
  assert.equal(dualSignalPosition({ ...reading, age_a_s: 10 }, 2), null);
  assert.equal(dualSignalPosition({ ...reading, rssi_b: null }, 2), null);
});
