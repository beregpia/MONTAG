import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildMarkerMidi } from '../js/midi.js';
import '../music-assistant/midi-analyzer/analyzer.js';

const { analyze, report, MAX_FILE } = globalThis.MontagMidiAnalyzer;
const num32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function makeFile(tracks, format = 1, division = 480) {
  return Uint8Array.from([77,84,104,100, 0,0,0,6, 0,format, tracks.length >> 8, tracks.length & 255, division >> 8, division & 255,
    ...tracks.flatMap(t => [77,84,114,107, ...num32(t.length), ...t])]);
}
const end = [0, 0xff, 0x2f, 0];
const conductor = [0,0xff,0x03,4,84,101,115,116, 0,0xff,0x51,3,7,161,32, 0,0xff,0x58,4,4,2,24,8, ...end];
const music = [0,0x90,60,100, 0x83,0x60,60,0, 0,0x99,36,80, 0x81,0x70,0x89,36,0, ...end];
const sample = makeFile([conductor, music]);

test('разбирает формат 1: темп, размер, running status, velocity=0 и ударные', () => {
  const r = analyze(sample);
  assert.equal(r.format, 1); assert.equal(r.ppq, 480); assert.equal(r.tracks[0].name, 'Test');
  assert.equal(r.tempos[0].us, 500000); assert.equal(r.meters[0].numerator, 4);
  assert.deepEqual(r.tracks[1].notes.map(n => [n.tick, n.duration, n.pitch, n.channel, n.velocity]), [[0,480,60,1,100],[480,240,36,10,80]]);
  assert.match(report(r), /60 C · к1 · 100/);
  assert.match(report(r), /36 C · к10 · 80/);
  assert.match(report(r), /0: 120/);
});

test('в комплекте есть небольшой безопасный пример для проверки окна', () => {
  const r = analyze(readFileSync(new URL('../music-assistant/midi-analyzer/primer.mid', import.meta.url)));
  assert.deepEqual(r.tracks[1].notes.map(n => n.pitch), [60, 64, 67]);
});

test('обрабатывает перекрытия, незавершённые ноты, sysex и изменения темпа', () => {
  const t = [0,0x90,60,70, 0,60,90, 0x78,0x80,60,0, 0x78,60,0, 0,0x90,62,99,
    0,0xf0,2,1,2, 0,0xff,0x51,3,0x0f,0x42,0x40, ...end];
  const r = analyze(makeFile([t], 0));
  assert.deepEqual(r.tracks[0].notes.map(x => x.duration), [120,240,null]);
  assert.equal(r.tracks[0].unmatchedOn, 1);
  assert.equal(r.tempos[0].us, 1000000);
  assert.match(report(r), /нот без завершения: 1/);
  assert.match(report(r), /0: 120 \(значение MIDI по умолчанию/);
});

test('поддерживает файлы маркеров MONTAG и честно обрабатывает пустые MIDI дорожки', () => {
  const data = analyze(buildMarkerMidi([{time: 1, name: 'A'}]));
  assert.equal(data.format, 0); assert.equal(data.tracks[0].notes.length, 0);
  assert.match(report(data), /Нот: 0/);
});

test('отклоняет неполные и неподдерживаемые файлы без зависания', () => {
  for (let i = 0; i < sample.length - 1; i++) assert.throws(() => analyze(sample.subarray(0, i)));
  assert.throws(() => analyze(makeFile([end], 2)), /формат 2/);
  assert.throws(() => analyze(makeFile([end], 0, 0xe728)), /SMPTE/);
  assert.throws(() => analyze(makeFile([[0x81,0x81,0x81,0x81,0,...end]], 0)), /переменной длины/);
  assert.throws(() => analyze(makeFile([[0,60,100,...end]], 0)), /без статуса/);
  assert.throws(() => analyze(new Uint8Array(MAX_FILE + 1)), /16 МБ/);
});

test('сообщает о лимите вывода, не теряя статистику нот', () => {
  const notes = [];
  for (let i = 0; i < 301; i++) notes.push(0,0x90,60,64, 1,0x80,60,0);
  const r = analyze(makeFile([[...notes, ...end]], 0));
  assert.equal(r.tracks[0].notes.length, 301);
  assert.match(report(r), /Показано 300 из 301/);
  assert.match(report(r), /C: 301/);
});

test('интерфейс локально открывает выбранные данные, показывает и очищает отчёт', async () => {
  const dir = new URL('../music-assistant/midi-analyzer/', import.meta.url);
  const html = readFileSync(new URL('MIDI-АНАЛИЗ.html', dir), 'utf8');
  const script = readFileSync(new URL('app.js', dir), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'file:///test/MIDI-АНАЛИЗ.html' });
  dom.window.MontagMidiAnalyzer = globalThis.MontagMidiAnalyzer;
  dom.window.eval(script);
  const input = dom.window.document.getElementById('midi-file');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'test.mid', size: sample.length, arrayBuffer: async () => sample.buffer }] });
  input.dispatchEvent(new dom.window.Event('change'));
  await new Promise(resolve => setImmediate(resolve));
  assert.match(dom.window.document.getElementById('status').textContent, /Готово/);
  assert.match(dom.window.document.getElementById('report').value, /60 C · к1/);
  dom.window.document.getElementById('clear').click();
  assert.equal(dom.window.document.getElementById('report').value, '');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(script, /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/);
  dom.window.close();
});
