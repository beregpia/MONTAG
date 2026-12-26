/* Local Standard MIDI File reader; never opens MIDI devices or uses the network. */
(function (root) {
  'use strict';
  const MAX_FILE = 16 * 1024 * 1024, MAX_EVENTS = 500000, MAX_TRACKS = 1024;
  function analyze(buffer) {
    const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (b.length > MAX_FILE) throw Error('Файл больше 16 МБ.');
    let pos = 0, events = 0, ticksMax = 0;
    function ensure(n, end) { if (!Number.isSafeInteger(n) || n < 0 || pos + n > end) throw Error('Файл обрезан или содержит неверную длину события.'); }
    function byte(end) { ensure(1, end); return b[pos++]; }
    function u16(end) { return byte(end) * 256 + byte(end); }
    function u32(end) { return byte(end) * 16777216 + byte(end) * 65536 + byte(end) * 256 + byte(end); }
    function id(end) { return String.fromCharCode(byte(end), byte(end), byte(end), byte(end)); }
    function vlq(end) {
      let n = 0;
      for (let i = 0; i < 4; i++) { const v = byte(end); n = n * 128 + (v & 127); if (!(v & 128)) return n; }
      throw Error('Некорректное число переменной длины MIDI.');
    }
    if (id(b.length) !== 'MThd') throw Error('Это не стандартный MIDI-файл: нет заголовка MThd.');
    const headerLen = u32(b.length);
    if (headerLen < 6) throw Error('Некорректный заголовок MIDI.');
    ensure(headerLen, b.length);
    const headerEnd = pos + headerLen, format = u16(headerEnd), count = u16(headerEnd), division = u16(headerEnd);
    pos = headerEnd;
    if (format !== 0 && format !== 1) throw Error('Поддерживаются только MIDI форматов 0 и 1 (формат 2 не поддерживается).');
    if (!count || count > MAX_TRACKS || (format === 0 && count !== 1)) throw Error('Некорректное количество MIDI-дорожек.');
    if (!division || (division & 0x8000)) throw Error('Файлы с временной базой SMPTE пока не поддерживаются; нужен MIDI с PPQ.');
    const tracks = [], tempos = [], meters = [], warnings = [];
    for (let ti = 0; ti < count; ti++) {
      if (id(b.length) !== 'MTrk') throw Error('Не найден блок MIDI-дорожки ' + (ti + 1) + '.');
      const len = u32(b.length); ensure(len, b.length); const end = pos + len;
      let tick = 0, running = 0, ended = false;
      const track = { index: ti + 1, name: '', notes: [], channels: new Set(), unmatchedOff: 0, unmatchedOn: 0, endTick: 0 };
      const active = new Map();
      function dataByte() { const d = byte(end); if (d & 128) throw Error('Некорректные данные MIDI-события в дорожке ' + (ti + 1) + '.'); return d; }
      while (pos < end) {
        if (++events > MAX_EVENTS) throw Error('Слишком много событий MIDI (ограничение 500 000).');
        tick += vlq(end);
        if (!Number.isSafeInteger(tick)) throw Error('Слишком большая позиция MIDI.');
        let status = byte(end), first = null;
        if (status < 128) { if (!running) throw Error('MIDI-событие без статуса в дорожке ' + (ti + 1) + '.'); first = status; status = running; }
        if (status >= 0x80 && status <= 0xef) {
          running = status;
          const type = status & 0xf0, channel = (status & 15) + 1;
          const d1 = first === null ? dataByte() : first;
          const d2 = (type === 0xc0 || type === 0xd0) ? null : dataByte();
          if (type === 0x90 && d2 > 0) {
            track.channels.add(channel);
            const note = { tick, pitch: d1, velocity: d2, channel, duration: null };
            track.notes.push(note);
            const key = channel * 128 + d1;
            if (!active.has(key)) active.set(key, { notes: [], head: 0 });
            active.get(key).notes.push(note);
          } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
            const queue = active.get(channel * 128 + d1);
            if (!queue || queue.head >= queue.notes.length) track.unmatchedOff++;
            else { const note = queue.notes[queue.head++]; note.duration = tick - note.tick; }
          }
        } else if (status === 0xff) {
          running = 0;
          const type = byte(end), size = vlq(end); ensure(size, end); const start = pos;
          if (type === 0x03 && !track.name) {
            track.name = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(start, start + Math.min(size, 256))).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
          }
          if (type === 0x51 && size === 3) {
            const us = b[start] * 65536 + b[start + 1] * 256 + b[start + 2];
            if (!us) warnings.push('Дорожка ' + (ti + 1) + ': пропущен неверный темп 0.');
            else tempos.push({ tick, us, track: ti + 1 });
          }
          if (type === 0x58 && size >= 2) meters.push({ tick, numerator: b[start], exponent: b[start + 1], track: ti + 1 });
          pos += size;
          if (type === 0x2f) { if (size !== 0) warnings.push('Дорожка ' + (ti + 1) + ': нестандартный маркер конца.'); ended = true; break; }
        } else if (status === 0xf0 || status === 0xf7) {
          running = 0; const size = vlq(end); ensure(size, end); pos += size;
        } else throw Error('Неподдерживаемое системное событие MIDI в дорожке ' + (ti + 1) + '.');
      }
      for (const queue of active.values()) track.unmatchedOn += queue.notes.length - queue.head;
      if (!ended) warnings.push('Дорожка ' + (ti + 1) + ': нет маркера конца дорожки.');
      if (pos < end) warnings.push('Дорожка ' + (ti + 1) + ': данные после маркера конца пропущены.');
      pos = end; track.endTick = tick; ticksMax = Math.max(ticksMax, tick); tracks.push(track);
    }
    if (pos < b.length) warnings.push('После последней дорожки остались дополнительные данные.');
    tempos.sort((a, c) => a.tick - c.tick || a.track - c.track);
    meters.sort((a, c) => a.tick - c.tick || a.track - c.track);
    return { format, ppq: division, tracks, tempos, meters, ticksMax, warnings };
  }
  const round = n => Number(n.toFixed(3)).toString();
  const classes = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  function report(data) {
    const lines = [], put = s => lines.push(s), maxNotes = 2000;
    put('ЛОКАЛЬНЫЙ АНАЛИЗ MIDI');
    put('Формат: ' + data.format + ' · дорожек: ' + data.tracks.length + ' · PPQ: ' + data.ppq);
    put('Длина по последнему событию: ' + round(data.ticksMax / data.ppq) + ' четвертных долей (от нуля).');
    put('Размер доли здесь — четвертная нота; это не номер такта Cubase.');
    if (data.tempos.length) {
      put('Темп (BPM; позиция в четвертных долях от начала):');
      if (data.tempos[0].tick > 0) put('  0: 120 (значение MIDI по умолчанию до первого события темпа)');
      for (const t of data.tempos.slice(0, 100)) put('  ' + round(t.tick / data.ppq) + ': ' + round(60000000 / t.us) + ' (дорожка ' + t.track + ')');
      if (data.tempos.length > 100) put('  Показаны первые 100 из ' + data.tempos.length + ' событий темпа.');
    } else put('Темп в файле не указан; стандартное значение MIDI: 120 BPM.');
    if (data.meters.length) {
      put('Размер (позиция в четвертных долях от начала):');
      for (const m of data.meters.slice(0, 100)) put('  ' + round(m.tick / data.ppq) + ': ' + m.numerator + '/' + (m.exponent <= 8 ? Math.pow(2, m.exponent) : '2^' + m.exponent));
      if (data.meters.length > 100) put('  Показаны первые 100 из ' + data.meters.length + ' событий размера.');
    } else put('Музыкальный размер в файле не указан.');
    let shown = 0;
    for (const tr of data.tracks) {
      put(''); put('ДОРОЖКА ' + tr.index + (tr.name ? ': ' + tr.name : ' (без названия)'));
      put('Нот: ' + tr.notes.length + ' · каналы: ' + (Array.from(tr.channels).sort((a,b) => a-b).join(', ') || 'нет'));
      if (!tr.notes.length) {
        if (tr.unmatchedOff) put('Внимание: завершений без начала: ' + tr.unmatchedOff + '.');
        continue;
      }
      let min = 127, max = 0, vel = 0; const histogram = Array(12).fill(0);
      for (const n of tr.notes) { min = Math.min(min, n.pitch); max = Math.max(max, n.pitch); vel += n.velocity; if (n.channel !== 10) histogram[n.pitch % 12]++; }
      put('Диапазон MIDI: ' + min + '–' + max + ' · средняя velocity: ' + round(vel / tr.notes.length));
      put('Классы нот (все октавы, без канала 10): ' + (histogram.map((n,i) => n ? classes[i] + ': ' + n : '').filter(Boolean).join(', ') || 'нет'));
      if (tr.channels.has(10)) put('Канал 10 обычно используется для ударных: MIDI-номер может означать барабан, а не высоту звука.');
      if (tr.unmatchedOn || tr.unmatchedOff) put('Внимание: нот без завершения: ' + tr.unmatchedOn + ', завершений без начала: ' + tr.unmatchedOff + '.');
      put('Ноты: позиция от начала, длительность в четвертных долях, MIDI-номер, класс, канал, velocity:');
      const limit = Math.min(tr.notes.length, 300, maxNotes - shown);
      for (let i = 0; i < limit; i++) {
        const n = tr.notes[i];
        put('  ' + round(n.tick / data.ppq) + ' · ' + (n.duration === null ? '?' : round(n.duration / data.ppq)) + ' · ' + n.pitch + ' ' + classes[n.pitch % 12] + ' · к' + n.channel + ' · ' + n.velocity);
      }
      shown += limit;
      if (limit < tr.notes.length) put('  Показано ' + limit + ' из ' + tr.notes.length + ' нот этой дорожки (общий лимит отчёта: 2000).');
    }
    put('');
    put('Длительности — от Note On до Note Off; педаль sustain и звучание инструмента не учитываются. Перекрывающиеся одинаковые ноты сопоставляются по порядку начала.');
    put('Это только MIDI-файл: аудио, плагины, микшер и содержимое проекта Cubase не читаются.');
    if (data.warnings.length) { put(''); put('ПРЕДУПРЕЖДЕНИЯ:'); for (const w of data.warnings.slice(0, 100)) put('• ' + w); if (data.warnings.length > 100) put('Показаны первые 100 предупреждений.'); }
    return lines.join('\n');
  }
  root.MontagMidiAnalyzer = Object.freeze({ analyze, report, MAX_FILE });
})(globalThis);
