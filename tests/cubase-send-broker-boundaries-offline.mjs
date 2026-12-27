// Offline audit tripwires for the CURRENT implementation, not safety requirements or a broker execution test.
// Some assertions intentionally describe known limitations and must be replaced when the design is fixed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const base = 'music-assistant/cubase-complete-adapter/source/src';
const read = p => readFileSync(`${base}/${p}`, 'utf8');
const pipe = read('CubaseCompleteMcp.Broker/BrokerPipeService.cs');
const journal = read('CubaseCompleteMcp.Core/ExecutionJournal.cs');
const safety = read('CubaseCompleteMcp.Core/SafetyPolicy.cs');
const pipeline = read('CubaseCompleteMcp.Broker/CubaseController.Pipeline.cs');
const reads = read('CubaseCompleteMcp.Broker/CubaseController.Reads.cs');
const planner = read('CubaseCompleteMcp.Core/OperationPlanner.cs');
const tools = read('CubaseCompleteMcp.Server/CubaseTools.cs');
const slice = (text, from, to) => {
  const start = text.indexOf(from), end = text.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `audit section not found: ${from}`);
  return text.slice(start, end);
};

// A journal's durability and its accessibility across a new connection are separate questions.
assert.match(pipe, /var clientSessionId = Guid\.NewGuid\(\)\.ToString\("N"\)/);
assert.match(pipe, /request = request with \{ ClientSessionId = clientSessionId \}/);
const get = slice(journal, 'public JournalEntry? Get(', '/// <summary>Abandons');
assert.match(get, /ReadEntry\(OwnerHash\(clientSessionId\), operationId\)/);
const begin = slice(journal, 'public JournalBeginResult Begin(', '/// <summary>Flushed');
assert.match(begin, /ReadEntry\(owner, operationId\)/);
assert.match(reads, /_journal\.Get\(session, id\)/);
assert.match(journal, /stream\.Flush\(flushToDisk: true\)/);
assert.match(journal, /State = JournalState\.Unknown/);

// This toy map is only a demonstration of session scoping, not an execution of C# or a durability test.
const entries = new Map();
const key = (session, operation) => `${session}:${operation}`;
entries.set(key('first-connection', 'same-id'), 'unknown');
assert.equal(entries.get(key('first-connection', 'same-id')), 'unknown');
assert.equal(entries.get(key('new-connection', 'same-id')), undefined);

// Approval is checked earlier, but the last dispatch hook currently only removes the ID.
const validate = slice(safety, 'public ConfirmationCheck Validate(', '/// <summary>Atomically consumes');
assert.match(validate, /item\.Proposal\.ExpiresAt < _clock\(\)/);
const consume = slice(safety, 'public bool TryConsume(', '/// <summary>Validate-and-consume');
assert.match(consume, /_items\.TryRemove\(id, out _\)/);
const hook = slice(pipeline, 'OnDispatch = () =>', 'BrokerResponse response;');
assert.match(hook, /_confirmations\.TryConsume\(proposal\.ConfirmationId\)/);
assert.doesNotMatch(hook, /_confirmations\.Validate\(/);
assert.ok(hook.indexOf('_confirmations.TryConsume') < hook.indexOf('_journal.MarkDispatching'));

// Existing generic direct writes are not the proposed Send-specific approval route.
const classify = slice(planner, 'case "direct":', 'case "plugin":');
assert.match(classify, /RiskLevel\.Low/);
const directTool = slice(tools, 'public Task<JsonNode> Direct(', 'public Task<JsonNode>');
assert.doesNotMatch(directTool, /confirmation_id/);
console.log('PASS: static audit and toy session-scope example only; known limitations remain, no live broker or Cubase');
