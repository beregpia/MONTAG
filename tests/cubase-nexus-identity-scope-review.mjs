import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Static source review plus hypothetical cases only: no broker, Cubase, Nexus, MIDI, or mutations.
const root = '../music-assistant/cubase-complete-adapter/source/src/';
const generator = readFileSync(new URL(root + 'CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
const reads = readFileSync(new URL(root + 'CubaseCompleteMcp.Broker/CubaseController.Reads.cs', import.meta.url), 'utf8');
const plugins = readFileSync(new URL(root + 'CubaseCompleteMcp.Broker/CubaseController.Plugins.cs', import.meta.url), 'utf8');
const adapters = readFileSync(new URL(root + 'CubaseCompleteMcp.Broker/HostAdapters.cs', import.meta.url), 'utf8');
const midi = readFileSync(new URL(root + 'CubaseCompleteMcp.Core/MidiComposition.cs', import.meta.url), 'utf8');
const section = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); assert.ok(i >= 0 && j > i); return s.slice(i, j); };

// A raw unique_name and title are host strings; neither is verified Nexus identity.
const directObject = section(generator, 'function directObject(', 'function directSnapshot(');
assert.ok(directObject.includes('unique_name: root.getObjectUniqueName'));
assert.ok(directObject.includes('title: root.getObjectTitle'));
const loaded = section(generator, 'function loadedPlugin(', 'function pluginSlotState(');
assert.ok(loaded.includes('getChildObjectID(runtime.mapping, slotId, 0)'));
assert.ok(loaded.includes('getObjectUniqueName'));
assert.ok(loaded.includes('plugin_uid: match ? match[1].toUpperCase() : null'));

// The inspect_slot route performs read-only tree queries, but in this version does not itself
// verify object_id belongs to the target subtree. Compare with the write route that does.
const get = section(generator, 'function pluginGet(args)', 'function pluginSet(args)');
const inspect = section(get, "if (args.action === 'inspect_slot')", '    return directSnapshot(args);');
assert.ok(inspect.includes('located = pluginRoot(args)'));
assert.ok(inspect.includes('pluginSlotState(located.root, Number(args.object_id))'));
assert.ok(!inspect.includes('objectInTree('));
const set = section(generator, 'function pluginSet(args)', 'function capabilities()');
assert.ok(set.includes('objectInTree(located.root, objectId, 1024, located.scope)'));
const broker = section(reads, '    private async Task<BrokerResponse> PluginReadAsync', '    private async Task<BrokerResponse> DirectReadAsync');
assert.ok(broker.includes('read["object_id"] = args["object_id"]?.DeepClone()'));
assert.ok(broker.includes('DriverReadAsync(request, "plugin.get", read'));
assert.ok(plugins.includes('if (!DriverListsPlugins) return await _plugins.ObserveSlotPluginUidAsync'));
assert.ok(adapters.includes('class UnavailablePluginCatalogProvider'));
assert.ok(adapters.includes('Task.FromResult<string?>(null)'));

// MIDI composition list/get is a session-document feature; that is not a Cubase track-events read.
assert.ok(midi.includes('class MidiCompositionService'));
assert.ok(midi.includes('"list" or "list_documents" => List(clientSessionId)'));
assert.ok(reads.includes('"Composition documents are session-scoped'));

// Hypothetical indistinguishable visible metadata, not an actual Cubase project or a claim
// about what Cubase permits selecting/duplicating. A name and Synth label do not reveal events,
// plugin UID, or selection outside the observed bank.
const observed = { bank: [{ raw_unique_name: 'Synth', title: 'Nexus', selected_flag: 1 }] };
const a = { observed, hidden: { differentPlugin: false, additionalSelection: false, containsEvents: false } };
const b = { observed: structuredClone(observed), hidden: { differentPlugin: true, additionalSelection: true, containsEvents: true } };
assert.deepEqual(a.observed, b.observed);
assert.notDeepEqual(a.hidden, b.hidden);
const diagnosticAuthorization = () => false;
assert.equal(diagnosticAuthorization(a.observed), false);
assert.equal(diagnosticAuthorization(b.observed), false);
console.log('PASS: static review and hypothetical examples only; no .NET, Cubase, broker, Nexus, or MIDI execution.');
