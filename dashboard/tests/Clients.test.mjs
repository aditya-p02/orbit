import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
function load(path, imports) {
  const exports = {};
  const output = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(output, { exports, require: name => imports[name] || require(name) });
  return exports;
}
const text = load('../src/lib/clientGroupingText.ts', {});
function render(data) {
  let state = 0;
  const hooks = { ...React, useEffect: () => {}, useState: () => [[data, '', false][state++], () => {}] };
  const Clients = load('../src/components/Clients.tsx', { react: hooks, '../lib/clientGroupingText': text, '../lib/api': {} }).default;
  return renderToStaticMarkup(React.createElement(Clients));
}
const base = { observed_addresses: 1, estimated_devices: { lower: 1, upper: 1 }, identities: [], groups: [], classes: [],
  unresolved: [{ id: 'one', label: 'unresolved', addresses: ['021122334455'], evidence: [], edges: [],
    observations: [{ address: '021122334455', channels: [1], requested_ssids: [''], rssi: { A: { median: -50, count: 1 } } }],
    reasons: ['changing_pattern'] }] };

test('unmatched clients have plain explanations and start collapsed', () => {
  const html = render(base);
  assert.match(html, /No safe matches yet/);
  assert.match(html, /radio settings changed/);
  assert.match(html, /02:11:22:33:44:55/);
  assert.match(html, /without naming a particular network/);
  assert.doesNotMatch(html, /<details[^>]*open/);
  assert.doesNotMatch(html, /Fingerprint classes|wildcard\/unavailable|1 observed addresses/);
});
test('grouped, empty and loading states explain what they show', () => {
  assert.match(render({ ...base, groups: [{ ...base.unresolved[0], label: 'possible' }], unresolved: [] }), /Possible same device/);
  assert.match(render({ ...base, observed_addresses: 0, unresolved: [] }), /No client search messages yet/);
  assert.match(render(null), /Listening for Wi-Fi search messages/);
});
