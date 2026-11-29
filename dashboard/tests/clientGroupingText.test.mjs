import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = readFileSync(new URL('../src/lib/clientGroupingText.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });

test('formats addresses without inventing a device name', () => {
  assert.equal(exports.addressLabel('c27ad63f15c3'), 'C2:7A:D6:3F:15:C3');
  assert.equal(exports.addressLabel('unknown'), 'unknown');
});
test('plain-language explanations preserve uncertainty', () => {
  assert.match(exports.reasonText('changing_pattern'), /settings changed/);
  assert.match(exports.reasonText('ambiguous_match'), /equally well/);
  assert.match(exports.reasonText('not_enough_support'), /enough extra support/);
  assert.match(exports.reasonText(), /No other address/);
  assert.match(exports.groupTitle('possible'), /Possible/);
  assert.match(exports.groupTitle('probable'), /Likely/);
});
test('evidence badges explain clues without exposing scores or probabilities', () => {
  assert.equal(exports.evidenceText('Complete fine fingerprint matches'), 'Detailed radio settings match');
  assert.equal(exports.evidenceText('Node A RSSI medians consistent (+1)'), 'Node A heard similar signal strength');
  assert.equal(exports.evidenceText('hardware capture timestamp unavailable'), '');
});
