import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const identifier = /^[a-f0-9]{64}$/;
const maxFileBytes = 128 * 1024;

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    throw new TypeError('缺少带时区的具体日期和时间。');
  }
  const date = new Date(value);
  const day = value.slice(0, 10);
  const calendarDay = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(calendarDay.getTime()) ||
      calendarDay.toISOString().slice(0, 10) !== day || Number(value.slice(11, 13)) > 23) {
    throw new TypeError('日历时间无效。');
  }
  return date.toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
}

function textValue(value) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, ch => '\\' + ch);
}

// RFC 5545 folds at 75 octets, including the space on continuation lines.
function fold(line) {
  let result = '', width = 0;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch);
    if (width + bytes > 75) { result += '\r\n '; width = 1; }
    result += ch;
    width += bytes;
  }
  return result;
}

export function buildCalendarFile({ sourceId, events, createdAt = new Date().toISOString() }) {
  if (!identifier.test(sourceId) || !Array.isArray(events) || !events.length || events.length > 24) {
    throw new TypeError('缺少可生成日历的事项。');
  }
  const stamp = instant(createdAt);
  const lines = ['BEGIN:VCALENDAR', 'PRODID:-//QQ Work Assistant//Calendar//ZH-CN', 'VERSION:2.0', 'CALSCALE:GREGORIAN'];
  const seen = new Set();
  for (const event of events) {
    if (typeof event.title !== 'string' || !event.title.trim() || event.title.length > 2000 ||
        (event.location != null && (typeof event.location !== 'string' || event.location.length > 2000))) {
      throw new TypeError('日历事项标题或地点无效。');
    }
    const start = instant(event.start);
    const end = event.end ? instant(event.end) : null;
    if (end && end <= start) throw new TypeError('日历结束时间须晚于开始时间。');
    const title = event.title.trim();
    const uid = digest(JSON.stringify([sourceId, title, start, end, event.location?.trim() ?? '']));
    if (seen.has(uid)) continue;
    seen.add(uid);
    lines.push('BEGIN:VEVENT', 'UID:' + uid + '@qq-work-assistant.invalid', 'DTSTAMP:' + stamp,
      'DTSTART:' + start, 'SUMMARY:' + textValue(title));
    if (end) lines.push('DTEND:' + end);
    if (event.location) lines.push('LOCATION:' + textValue(event.location));
    if (event.category === '行政') lines.push('CATEGORIES:行政', 'COLOR:yellow');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const content = lines.map(fold).join('\r\n') + '\r\n';
  if (Buffer.byteLength(content) > maxFileBytes) throw new TypeError('日历文件过大。');
  // Exporting the same message again retains both its event UIDs and file identity.
  const id = digest(lines.filter(line => !line.startsWith('DTSTAMP:')).join('\r\n'));
  const label = events.every(event => event.category === '行政') ? '行政' : '日程';
  const day = new Date(Date.parse(events[0].start) + 8 * 3600000).toISOString().slice(0,10);
  return { id, filename: label + '-' + day + '-' + id.slice(0, 8) + '.ics', content };
}

export function createCalendarStore({ dataDir }) {
  const directory = path.join(dataDir, 'calendars');
  const entries = new Map();
  if (fs.existsSync(directory)) {
    for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
      const match = /^(行政|日程)-(\d{4}-\d{2}-\d{2})-([a-f0-9]{64})\.ics$/.exec(item.name);
      if (!item.isFile() || !match) continue;
      const file = path.join(directory, item.name);
      entries.set(match[3], { file, filename: match[1] + '-' + match[2] + '-' + match[3].slice(0, 8) + '.ics', modified: fs.statSync(file).mtimeMs });
    }
  }
  function read(id) {
    const entry = identifier.test(id) && entries.get(id);
    if (!entry) return null;
    const stat = fs.lstatSync(entry.file);
    if (!stat.isFile() || stat.size > maxFileBytes) throw new Error('日历文件无法读取。');
    return { id, filename: entry.filename, content: fs.readFileSync(entry.file, 'utf8') };
  }
  function save(input) {
    const calendar = buildCalendarFile(input);
    if (entries.has(calendar.id)) return read(calendar.id);
    fs.mkdirSync(directory, { mode: 0o700, recursive: true });
    const name = calendar.filename.replace(/[a-f0-9]{8}\.ics$/, calendar.id + '.ics');
    const file = path.join(directory, name);
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, calendar.content, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, file);
    } finally { fs.rmSync(temporary, { force: true }); }
    entries.set(calendar.id, { file, filename: calendar.filename, modified: Date.now() });
    return calendar;
  }
  function list() {
    return [...entries].sort((a, b) => b[1].modified - a[1].modified).slice(0, 30)
      .map(([id, entry]) => ({ id, filename: entry.filename }));
  }
  return { save, list, read };
}
