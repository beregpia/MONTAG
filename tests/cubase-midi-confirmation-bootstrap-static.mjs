// Static checks only. The Windows bootstrap is not executed here.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const base=new URL('../music-assistant/cubase-complete-adapter/diagnostics/',import.meta.url);
const script=readFileSync(new URL('start-confirmation-one-shot.ps1',base),'utf8');
for(const file of ['run-synchronized-midi-check.ps1','test-synchronized-wrapper-synthetic.ps1']) {
  const hash=createHash('sha256').update(readFileSync(new URL(file,base))).digest('hex');
  assert.ok(script.includes(hash),`${file} hash`);
}
for(const phrase of ["if (-not $Authorized)",'ParseFile','synchronized-confirmation-one-shot.once','[IO.FileMode]::CreateNew','montag-confirmation-stage-','Copy-Item -LiteralPath $oldProbe',"$LASTEXITCODE -ne 0",'ONE_SHOT_RESERVED','Do not retry'])assert.ok(script.includes(phrase),phrase);
const synthetic=script.indexOf('& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $test');
const reserve=script.indexOf('[IO.FileMode]::CreateNew');
const live=script.indexOf('& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner');
assert.ok(synthetic>0&&reserve>synthetic&&live>reserve);
assert.equal((script.match(/-File \$runner/g)||[]).length,1);
assert.doesNotMatch(script,/Remove-Item|Start-Process|midiOutLongMsg|midiOutShortMsg|SendKeys/);
console.log('PASS: one-shot bootstrap static ordering and pinned hashes; PowerShell not executed');
