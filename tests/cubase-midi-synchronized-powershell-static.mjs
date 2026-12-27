// Static checks only. This does NOT execute PowerShell or validate Windows File.Replace behavior.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const text=readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/run-synchronized-midi-check.ps1',import.meta.url),'utf8');
assert.ok([...text].every(c=>c.codePointAt(0)<128),'Windows PowerShell 5.1 script must remain ASCII');
// Sanity-check delimiters outside simple PowerShell quoted strings/comments. This is not a parser.
const stack=[];let mode='normal';
for(let i=0;i<text.length;i++){
 const c=text[i],n=text[i+1];
 if(mode==='comment'){if(c==='\n')mode='normal';continue;}
 if(mode==='single'){if(c==="'"&&n==="'"){i++;continue;}if(c==="'")mode='normal';continue;}
 if(mode==='double'){if(c==='`'){i++;continue;}if(c==='"')mode='normal';continue;}
 if(c==='#'){mode='comment';continue;}if(c==="'"){mode='single';continue;}if(c==='"'){mode='double';continue;}
 if('({['.includes(c))stack.push(c);else if(')}]'.includes(c)){const expected={')':'(', '}':'{', ']':'['}[c];assert.equal(stack.pop(),expected,`delimiter at ${i}`);}
}
assert.equal(mode==='normal'||mode==='comment',true);assert.equal(stack.length,0);
for(const part of ['if (-not $Authorized)',"[PlatformID]::Win32NT",'Get-FileHash','synchronized-query-once.marker','synchronized-status-result.json','synchronized-result-complete.marker','[IO.FileMode]::CreateNew','[IO.File]::Replace($tmp, $Driver, $backup)','[IO.File]::Replace($tmp, $Driver, $probeBackup)','RESTORE_OK','RESTORE_NOT_CONFIRMED','--authorized-synchronized-one-shot','Read-Host'])assert.ok(text.includes(part),`missing ${part}`);
assert.ok(text.indexOf('if (-not $Authorized)')<text.indexOf('Start-Process'));
assert.ok(text.includes("$readyPattern = '^Local only: http://127\\.0\\.0\\.1:[0-9]+/$'"));
assert.ok(text.includes("'Local only: http://127X0X0X1:12345/' -match $readyPattern"));
assert.ok(text.includes("$restoreCode = 'RESTORE-' + [guid]::NewGuid()"));
assert.ok(text.includes('} while ($answer -ne $restoreCode)'));
assert.ok(text.indexOf('Mock test failed')<text.indexOf('[IO.File]::Replace($tmp, $Driver, $backup)'));
assert.ok(text.indexOf('synchronized-query-once.marker')<text.indexOf('[IO.File]::Replace($tmp, $Driver, $backup)'));
assert.equal((text.match(/Start-Process/g)||[]).length,1);
for(const forbidden of ['--authorized-broker-start-and-diagnostics','Stop-Process','SendKeys','midiOutLongMsg','midiOutShortMsg'])assert.ok(!text.includes(forbidden),forbidden);
console.log('PASS: static PowerShell guard and delimiter checks only; no Windows execution');
