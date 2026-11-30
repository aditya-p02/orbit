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

function renderProximity({ calibrated = true, x = 0.5, y = 1, state = 'UNKNOWN', outside = false, mapMode = 'position', survey = false } = {}) {
  const estimate = { bssid: 'C27AD63F15C3', x, y, rssi_a: -60, rssi_b: -65, confidence: 0.9, method: 'knn' };
  const devices = [
    { id: 'C27AD63F15C3', bssid: 'C2:7A:D6:3F:15:C3', label: 'ORBIT_SECURE', ssid: 'ORBIT_SECURE', type: 'AP', state,
      score: 0, rssi: -60, channel: 6, vendor: 'Unknown', lastSeen: 1,
      estimate: calibrated && !outside ? estimate : undefined,
      reading: outside ? { bssid: 'C27AD63F15C3', rssi_a: -24, rssi_b: -65, age_a_s: 1.2, age_b_s: 0.1, position_status: 'outside_calibration' } : undefined },
    { id: '001122334455', bssid: '00:11:22:33:44:55', label: 'Other AP', ssid: 'Other AP', type: 'AP', state: 'SUSPICIOUS',
      score: 40, rssi: -70, channel: 1, vendor: 'Unknown', lastSeen: 1 },
  ];
  if (survey) {
    devices[0].reading = { rssi_a: -24, rssi_b: -65 };
    devices[1].reading = { rssi_a: -126, rssi_b: null };
    devices.push({ id: 'BBBBBBBBBBBB', bssid: 'BB:BB:BB:BB:BB:BB', label: 'B-only AP', ssid: 'B-only AP', type: 'AP',
      state: 'UNKNOWN', score: 0, rssi: -95, channel: 6, lastSeen: 1, reading: { rssi_a: null, rssi_b: -95 } });
    devices.push({ id: 'CCCCCCCCCCCC', bssid: 'CC:CC:CC:CC:CC:CC', label: 'No RSSI AP', ssid: 'No RSSI AP', type: 'AP',
      state: 'UNKNOWN', score: 0, rssi: NaN, channel: 1, lastSeen: 1 });
  }
  const values = [devices, { calibrated, grid_points: calibrated ? 3 : 0, estimates: calibrated ? [estimate] : [] },
    [{ id: 'A', status: 'LIVE', fps: 20 }, { id: 'B', status: 'OFFLINE', fps: 0 }], 'ALL', null, false, null, mapMode];
  let index = 0;
  const hooks = { ...React, useEffect: () => {}, useMemo: fn => fn(), useState: () => [values[index++], () => {}] };
  const Proximity = load('../src/components/Proximity.tsx', { react: hooks, '../lib/api': {}, '../lib/clientGroupingText': groupingText }).default;
  return renderToStaticMarkup(React.createElement(Proximity, { selectedDevice: null, onSelectDevice: () => {} }));
}

test('map shows measured sensors, estimated distances and all unpositioned devices', () => {
  const html = renderProximity();
  assert.match(html, /Node A: Live/);
  assert.match(html, /Node B: Offline/);
  assert.match(html, /2\.0 m measured between sensors/);
  assert.match(html, /1\.0 m reference depth/);
  assert.match(html, /~1\.4 m/);
  assert.match(html, /position-heat-C27AD63F15C3/);
  assert.match(html, /Select ORBIT_SECURE, Observed/);
  assert.match(html, /Shown devices &amp; groups \(2\)/);
  assert.match(html, /Other AP/);
  assert.match(html, /No calibrated position available/);
  assert.doesNotMatch(html, /Select Other AP|90% confidence|NaN|Infinity/);
});

test('map uses the measured 2:1 scale and existing threat status', () => {
  const html = renderProximity({ x: 0, y: 0.5, state: 'FLAGGED' });
  assert.match(html, /~0\.5 m/);
  assert.match(html, /~2\.1 m/);
  assert.match(html, /Select ORBIT_SECURE, Flagged/);
  assert.match(html, /stop-color="#EF4444"/);
});

test('uncalibrated observations do not acquire distances or position glows', () => {
  const html = renderProximity({ calibrated: false });
  assert.match(html, /ORBIT_SECURE/);
  assert.match(html, /Other AP/);
  assert.doesNotMatch(html, /~\d|position-heat-|2\.0 m measured/);
});

test('out-of-range positions show live per-node signals and ages without old distances', () => {
  const html = renderProximity({ outside: true });
  assert.match(html, /Outside sampled signal range/);
  assert.match(html, /-24 dBm/);
  assert.match(html, /-65 dBm/);
  assert.match(html, /1\.2 s/);
  assert.match(html, /0\.1 s/);
  assert.doesNotMatch(html, /~\d|position-heat-|Select ORBIT_SECURE/);
});

test('all-device signal view includes weak and one-node observations without calibration', () => {
  const html = renderProximity({ calibrated: false, mapMode: 'signal', survey: true });
  assert.match(html, /Named devices &amp; grouped clients/);
  assert.match(html, /Signal ORBIT_SECURE, Both nodes/);
  assert.match(html, /Signal Other AP, Node A only, Suspicious/);
  assert.match(html, /Signal B-only AP, Node B only/);
  assert.match(html, /Signal No RSSI AP, No signal level reported/);
  assert.match(html, /Shown devices &amp; groups \(4\)/);
  assert.match(html, /-126/);
  assert.doesNotMatch(html, /NaN|Infinity|position-heat-|~\d/);
});

test('visible devices keep real SSIDs and one row per suggested group, excluding other clients', () => {
  const { visibleDevices } = load('../src/components/Proximity.tsx', { '../lib/api': {}, '../lib/clientGroupingText': groupingText });
  const ap = (id, ssid) => ({ id, type: 'AP', ssid, label: ssid, lastSeen: 1, score: 0, state: 'UNKNOWN' });
  const client = (id, lastSeen, score, rssi) => ({ id, type: 'CLIENT', ssid: 'Client Station', label: 'Client', lastSeen, score,
    state: score === 80 ? 'FLAGGED' : 'UNKNOWN', reading: { rssi_a: rssi } });
  const old = client('021122334455', 1, 80, -80);
  const latest = client('0266778899AA', 2, 0, -40);
  const rows = visibleDevices([ap('AP1', 'Network'), ap('AP2', 'Network'), ap('HIDDEN', ''), ap('BAD', '\uFFFD'),
    old, latest, client('UNLINKED', 3, 0, -30)], [
    { id: 'group', label: 'probable', addresses: ['02:11:22:33:44:55', '02:66:77:88:99:aa'] },
    { id: 'unresolved', label: 'unresolved', addresses: ['UNLINKED', 'OTHER'] },
  ]);
  assert.deepEqual(Array.from(rows, row => row.id), ['AP1', 'AP2', '0266778899AA']);
  assert.match(rows[2].label, /Likely one device/);
  assert.equal(rows[2].addresses.length, 2);
  assert.equal(rows[2].reading.rssi_a, -40);
  assert.equal(rows[2].state, 'FLAGGED');
  assert.equal(old.label, 'Client');
});
