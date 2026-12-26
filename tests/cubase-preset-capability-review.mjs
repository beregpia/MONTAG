// Offline static/synthetic study only. Never queries the user's catalog, .NET, MIDI or Cubase.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const base = 'music-assistant/cubase-complete-adapter/source/src/';
const read = file => readFileSync(base + file, 'utf8');
const tools = read('CubaseCompleteMcp.Server/CubaseTools.cs');
const reads = read('CubaseCompleteMcp.Broker/CubaseController.Reads.cs');
const policy = read('CubaseCompleteMcp.Core/SafetyPolicy.cs');
const planner = read('CubaseCompleteMcp.Core/OperationPlanner.cs');
const catalog = read('CubaseCompleteMcp.Core/KeyCommandCatalog.cs');
const ui = read('CubaseCompleteMcp.Broker/CubaseUiAutomation.Workflows.cs');
const reference = readFileSync('music-assistant/cubase-complete-adapter/source/catalog/reference-key-commands.xml', 'utf8');
assert.match(tools, /Name = "cubase_capability_search", ReadOnly = true/);
assert.match(tools, /SendAsync\("capabilities\.search"/);
assert.match(policy, /"status", "diagnostics", "capabilities\.search"/);
assert.match(planner, /\["capabilities\.search"\] = \("search", \["search"\], \[\]\)/);
assert.match(reads, /case "capabilities\.search":\s*return Capabilities\(request, args\);/);
const start = reads.indexOf('    private BrokerResponse Capabilities(');
const end = reads.indexOf('    private BrokerResponse ', start + 1);
assert.ok(start >= 0 && end > start);
const method = reads.slice(start, end);
assert.match(method, /_commands\?\.Search\(query, category, limit\)/);
assert.match(method, /BrokerResponse\.Success\(request\.Id, data, "catalog"/);
for (const forbidden of ['SendAsync(', 'DriverReadAsync(', 'DispatchCommand', '_ui.', 'ExecuteAsync('])
  assert.ok(!method.includes(forbidden), `catalog method unexpectedly invokes ${forbidden}`);
assert.match(catalog, /command\.Name\.Contains\(query, StringComparison\.OrdinalIgnoreCase\)/);
assert.match(catalog, /command\.Category\.Contains\(query, StringComparison\.OrdinalIgnoreCase\)/);
assert.match(catalog, /return result\.Take\(limit\)\.ToArray\(\)/);
assert.match(ui, /DialogKinds\.AddTrack => new\(\["Add Track", "트랙 추가"\]/);
assert.ok(!ui.includes('Выбор пресета трека'), 'no known owned-dialog signature for the observed preset chooser');
assert.ok(!/track preset/i.test(reference), 'the minimal reference catalog does not list a matching command');
// A bounded search can hide a late candidate. Finding a name cannot prove that executing it opens a safe dialog.
const imaginary = Array.from({ length: 11 }, (_, i) => ({ category: 'Presets', name: i === 10 ? 'Potential chooser' : `Other ${i}` }));
const matches = imaginary.filter(x => x.category.toLowerCase().includes('preset') || x.name.toLowerCase().includes('preset'));
assert.equal(matches.slice(0, 10).length, 10); assert.ok(!matches.slice(0, 10).some(x => x.name === 'Potential chooser'));
assert.equal(matches.length, 11);
// The reported candidate ID matches the source's algorithm for exactly this category/name. This does
// not establish what the command does or that the driver binding actually opens the desired dialog.
assert.ok(catalog.includes(String.raw`category + "\0" + name`));
const candidate = 'cmd-' + createHash('sha256').update('AddTrack\0From Track Presets', 'utf8').digest('hex').slice(0, 20);
assert.equal(candidate, 'cmd-57653eb8e5b237714eea');
assert.notEqual(candidate, 'cmd-2a48084bc128f858fafd'); // Preset / Track Preset: Open Browser is different.
console.log('PASS: static and synthetic only; no real catalog, .NET, Windows, driver, broker, Cubase or actions.');
