// Static regression checks only: these do not compile C# or execute Cubase, Windows input, or a mock host.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';

const base = resolve('music-assistant/cubase-complete-adapter');
const source = join(base, 'source');
const read = path => readFileSync(path, 'utf8');
const historic = JSON.parse(read(join(base, 'source-hashes.json')));
const safety = JSON.parse(read(join(base, 'source-hashes-safety.json')));
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = join(dir, entry.name);
  if (entry.isDirectory() && ['bin', 'obj'].includes(entry.name)) return [];
  return entry.isDirectory() ? files(path) : [relative(source, path).replaceAll('\\', '/')];
});
assert.deepEqual(Object.keys(safety).sort(), files(source).sort(), 'safety manifest must describe all source files');
assert.deepEqual(Object.keys(safety).sort(), Object.keys(historic).sort());
for (const [path, expected] of Object.entries(safety)) {
  assert.equal(createHash('sha256').update(readFileSync(join(source, path))).digest('hex'), expected, path);
}
assert.deepEqual(Object.keys(safety).filter(path => safety[path] !== historic[path]).sort(), [
  'src/CubaseCompleteMcp.Broker/CubaseController.Batch.cs',
  'src/CubaseCompleteMcp.Broker/CubaseController.Execution.cs',
  'src/CubaseCompleteMcp.Broker/CubaseController.Pipeline.cs',
  'src/CubaseCompleteMcp.Broker/CubaseController.Reads.cs',
  'src/CubaseCompleteMcp.Broker/CubaseController.Workflows.cs',
  'src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs',
  'src/CubaseCompleteMcp.Core/SafetyPolicy.cs',
  'tests/CubaseCompleteMcp.Tests/DriverContract/driver-contract.mjs',
  'tests/CubaseCompleteMcp.Tests/Fakes/ControllerHarness.cs',
  'tests/CubaseCompleteMcp.Tests/Fakes/FakeHost.cs',
  'tests/CubaseCompleteMcp.Tests/G02TargetSafetyTests.cs',
  'tests/CubaseCompleteMcp.Tests/G04WorkflowTests.cs',
  'tests/CubaseCompleteMcp.Tests/SafetyAndPipeTests.cs',
]);

const workflows = read(join(source, 'src/CubaseCompleteMcp.Broker/CubaseController.Workflows.cs'));
const create = workflows.slice(workflows.indexOf('    private Task<BrokerResponse> TrackCreateAsync('), workflows.indexOf('    private async Task<BrokerResponse> TrackRenameAsync('));
assert.ok(create.startsWith('    private Task<BrokerResponse> TrackCreateAsync('));
assert.match(create, /ResultStatus\.Unsupported, ExecutionState\.NotStarted/);
assert.match(create, /"TRACK_CREATE_DISABLED"/);
for (const forbidden of ['BeforeDispatch', 'DispatchCommand', '_driver', '_ui', 'RenameSelectedAsync', '_targets', 'ObserveAsync']) {
  assert.ok(!create.includes(forbidden), `disabled method must not contain ${forbidden}`);
}
const execution = read(join(source, 'src/CubaseCompleteMcp.Broker/CubaseController.Execution.cs'));
assert.match(execution, /case "create":\s*return await TrackCreateAsync\(context, cancellationToken\)/);
console.log('PASS: source and manifest static checks only; no .NET, mock host, Windows or Cubase was executed.');
