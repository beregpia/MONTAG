// Experimental, NOT installed. Never run automatically. The type extension is not Windows-tested.
// Doctor may start broker; broker may update journals or start loopMIDI and may retry host reads.
// Two extra shallow snapshots read host-reported unique_name but never authorize project changes.
import { validateKnownWindowsRelease, invokeDoctor, runCombined } from './inspect-mixer-selection-combined.mjs';
import { connectExistingBroker, inspectWithReader } from './inspect-mixer-selection-readonly.mjs';

try {
  const result = await runCombined({
    validate: validateKnownWindowsRelease,
    doctor: invokeDoctor,
    connect: connectExistingBroker,
    inspect: reader => inspectWithReader(reader, { includeTypes: true })
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: 'stopped', reason: typeof error.code === 'string' ? error.code : 'UNEXPECTED_ERROR',
    verified: false, authorized: false }));
  process.exitCode = 1;
}
