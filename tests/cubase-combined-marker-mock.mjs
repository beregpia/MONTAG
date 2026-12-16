import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Executable model of the fail-closed evidence rule, not execution of the PowerShell wrapper.
const wrapper = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/try-combined-midi-marker.ps1', import.meta.url), 'utf8');
assert.ok(wrapper.includes('$childExitCode -ne 0 -or $matches.Count -ne 1 -or $failures.Count -ne 0'));
assert.ok(wrapper.includes('foreach ($stage in $stages) { Assert-ProbeHash $stage }'));
const evidence = [...wrapper.matchAll(/Evidence = '([^']+)'/g)].map(m => m[1]);
assert.equal(evidence.length, 3);
const failures = /Experiment stopped:|effect is unknown|No click was attempted|No typing was attempted/;
function mock(stages, hashesOK = [true, true, true]) {
  const attempted = [];
  if (hashesOK.some(ok => !ok)) return { attempted, success: false };
  for (let i = 0; i < evidence.length; i++) {
    attempted.push(i);
    const { exitCode, lines } = stages[i];
    if (exitCode !== 0 || lines.filter(line => line === evidence[i]).length !== 1 || lines.some(line => failures.test(line))) {
      return { attempted, success: false };
    }
  }
  return { attempted, success: true };
}
const success = evidence.map(text => ({ exitCode: 0, lines: [text] }));
assert.deepEqual(mock(success), { attempted: [0, 1, 2], success: true });
for (let i = 0; i < 3; i++) {
  const bad = structuredClone(success);
  bad[i].lines = ['Experiment stopped: synthetic error'];
  assert.deepEqual(mock(bad), { attempted: Array.from({ length: i + 1 }, (_, j) => j), success: false });
}
const duplicate = structuredClone(success); duplicate[0].lines.push(evidence[0]);
assert.deepEqual(mock(duplicate), { attempted: [0], success: false });
const partial = structuredClone(success); partial[1].lines.push('A click was attempted; its effect is unknown.');
assert.deepEqual(mock(partial), { attempted: [0, 1], success: false });
const exit = structuredClone(success); exit[1].exitCode = 1;
assert.deepEqual(mock(exit), { attempted: [0, 1], success: false });
assert.deepEqual(mock(success, [true, false, true]), { attempted: [], success: false });
console.log('PASS: mock of evidence-gating logic; PowerShell itself was not executed.');
