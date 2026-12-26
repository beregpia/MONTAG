import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const folder = new URL('../music-assistant/cubase-complete-adapter/diagnostics/', import.meta.url);
const wrapper = readFileSync(new URL('try-combined-midi-marker.ps1', folder), 'utf8');
const components = [
  ['try-focus-midi-count.ps1', 'try-focus-count-1e4ea44.ps1', 'One left click was sent. Focus geometry matched the observed count field and its text was exactly 1.'],
  ['try-focus-midi-name.ps1', 'try-focus-name-8fdf88d.ps1', 'One left click was sent. Focus geometry matched the observed Name field and its text was empty.'],
  ['try-type-midi-marker.ps1', 'try-type-marker-914f15d.ps1', 'Fixed marker sent once and read back exactly from the focused Name-like field.'],
];
let previous = -1;
for (const [source, installed, evidence] of components) {
  const content = readFileSync(new URL(source, folder));
  const hash = createHash('sha256').update(content).digest('hex');
  assert.ok(wrapper.includes(hash), `missing actual sha for ${source}`);
  const pos = wrapper.indexOf(installed);
  assert.ok(pos > previous, `missing/out-of-order probe ${installed}`);
  previous = pos;
  assert.ok(wrapper.includes(evidence));
  assert.ok(content.toString('utf8').includes(evidence), `evidence does not match ${source}`);
}
for (const term of [
  'foreach ($stage in $stages) { Assert-ProbeHash $stage }', 'Assert-ProbeHash $stage',
  'Get-FileHash -LiteralPath $stage.Path -Algorithm SHA256', '$childExitCode -ne 0',
  '$matches.Count -ne 1', '$failures.Count -ne 0', 'subsequent stages were not started',
  'A previous input may have been applied. Do not retry automatically.',
]) assert.ok(wrapper.includes(term), `missing guard: ${term}`);
assert.equal((wrapper.match(/& \$childPowerShell -NoProfile -ExecutionPolicy Bypass -File \$stage.Path/g) || []).length, 1);
for (const forbidden of ['SetCursorPos', 'SendInput', 'SendKeys', 'PostMessage', 'Remove-Item', 'Copy-Item', 'WriteAllText']) {
  assert.ok(!wrapper.includes(forbidden), `unexpected direct operation: ${forbidden}`);
}
console.log('PASS: static composition checks only; the wrapped scripts send input and have not been tested as a sequence on Windows.');
