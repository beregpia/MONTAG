import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluateVisionFreshness } from '../music-assistant/cubase-complete-adapter/diagnostics/vision-freshness-prototype.mjs';

// This is a static, synthetic demonstration, not a .NET, Cubase or Windows test.
const source = readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Broker/CubaseController.Pipeline.cs', import.meta.url), 'utf8');
const method = source.slice(source.indexOf('    private string ProjectEpoch()'), source.indexOf('    private static TargetIdentity ChannelIdentity'));
for (const text of ['process.ProcessId', 'process.StartTime:O', 'NormalizeProjectTitle(process.WindowTitle)', 'SHA256.HashData', '[..24]', '.Replace("*", string.Empty', '.Trim()'])
  assert.ok(method.includes(text), `source changed: ${text}`);
// ASCII inputs only: this illustrates the identity formula, not exact .NET formatting or Unicode whitespace.
const epoch = ({ pid, start, title }) => createHash('sha256').update(`${pid}|${start}|${title.replaceAll('*', '').trim()}`).digest('hex').slice(0, 24);
const process = { pid: 42, start: '2026-01-01T00:00:00.0000000+00:00' };
const projectA = { ...process, title: 'Cubase Project - Mix', actualProject: 'A' };
const projectB = { ...process, title: 'Cubase Project - Mix', actualProject: 'B' };
assert.notEqual(projectA.actualProject, projectB.actualProject);
assert.equal(epoch(projectA), epoch(projectB), 'same observed title cannot distinguish different hypothetical projects');
assert.equal(epoch(projectA), epoch({ ...projectA, title: 'Cubase Project - Mix*' }), 'asterisk normalization loses this distinction');
const observation = { processId: 42, processStart: process.start, projectEpoch: epoch(projectA),
  windowHandle: 'dialog', foregroundHandle: 'dialog', focusHandle: 'edit', focusClass: 'Edit',
  windowRect: '0,0,910,833', focusRect: '497,530,839,564', dpi: 192, atMs: 1000 };
const sha256 = 'a'.repeat(64);
const result = evaluateVisionFreshness({ before: observation, capture: { atMs: 1100, sha256 },
  afterCapture: { ...observation, atMs: 1200 }, response: { captureSha256: sha256, atMs: 1300, trackType: 'midi' },
  beforeDecision: { ...observation, projectEpoch: epoch(projectB), atMs: 1400 } });
assert.equal(result.candidate, true, 'the synthetic comparison cannot see the hidden project change');
assert.equal(result.verified, false);
assert.equal(result.authorized, false);
console.log('PASS: hypothetical collision only; source checks, not .NET, Windows or Cubase execution.');
