import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { buildCalendarFile, createCalendarStore } from './calendar-file.mjs';
import { createLocalServer } from './server.mjs';

const sourceId = 'a'.repeat(64);
const createdAt = '2026-12-01T00:00:00Z';
const meeting = { title: '报送材料', start: '2026-12-04T00:15:00+08:00', location: '会议室', category: '行政' };

test('ICS exports absolute instants, escapes untrusted UTF-8 and marks only administrative events yellow', () => {
  const text = '事务'.repeat(34) + ',;\\\r\nEND:VEVENT';
  const { content } = buildCalendarFile({ sourceId, createdAt, events: [meeting,
    { title: text, start: '2026-12-04T08:00:00+08:00', end: '2026-12-04T09:00:00+08:00' }] });
  assert.ok(content.endsWith('END:VCALENDAR\r\n'));
  assert.ok(content.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  assert.equal(content.match(/^END:VEVENT\r$/gm).length, 2);
  assert.equal(content.match(/^COLOR:yellow\r$/gm).length, 1);
  assert.match(content, /DTSTART:20261203T161500Z\r\n/);
  assert.match(content, /DTEND:20261204T010000Z\r\n/);
  assert.ok(content.replace(/\r\n /g, '').includes('\\,\\;\\\\\\nEND:VEVENT'));
});

test('date-only, impossible times and backwards intervals cannot become timed events', () => {
  for (const changed of [{ start: '2026-12-04' }, {start:'2026-02-30T10:00:00Z'}, {end:'2026-12-01T03:00:00Z'}]) {
    assert.throws(() => buildCalendarFile({sourceId, events:[{...meeting,...changed}]}), TypeError);
  }
});

test('repeated exports reuse the file and UID; personal stores remain separate after restart', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'qq-calendar-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const options = {dataDir:path.join(dir,'owner')};
  const owner = createCalendarStore(options);
  const file = owner.save({sourceId, createdAt, events:[meeting,meeting]});
  assert.equal(file.content.match(/BEGIN:VEVENT/g).length, 1);
  const restarted = createCalendarStore(options);
  assert.deepEqual(restarted.save({sourceId,createdAt:'2026-12-01T04:00:00Z',events:[meeting]}),file);
  assert.deepEqual(restarted.list(),[{id:file.id,filename:file.filename}]);
  assert.equal(createCalendarStore({dataDir:path.join(dir,'member')}).read(file.id),null);
  assert.equal(restarted.read('../calendars'), null);
});

test('calendar download requires the existing local token and only serves an owner file', async t => {
  const calendar = buildCalendarFile({sourceId,createdAt,events:[meeting]});
  const server = createLocalServer({port:18080, application:{
    downloadCalendar: id => id === calendar.id ? calendar : null,
  }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = {Host:'127.0.0.1:18080'};
  const { request } = await import('node:http');
  const get = (route,extra={}) => new Promise((resolve,reject) => {
    request(base + route,{headers:{...headers,...extra}},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString(),headers:res.headers}));
    }).on('error',reject).end();
  });
  const token = (await get('/')).body.match(/const token='([a-f0-9]{64})'/)[1];
  const url = '/api/calendars/' + calendar.id;
  assert.equal((await get(url)).status,403);
  assert.equal((await get('/api/calendars/'+'0'.repeat(64),{'x-local-token':token})).status,404);
  const response = await get(url,{'x-local-token':token});
  assert.equal(response.status,200);assert.equal(response.body,calendar.content);
  assert.match(response.headers['content-type'],/text\/calendar/);
  assert.match(response.headers['content-disposition'],/attachment;/);
});
