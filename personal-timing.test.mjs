import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPersonalTiming } from './personal-timing.mjs';

const receivedAt='2026-12-01T09:00:00+08:00';
const who='林小禾';
const expected='2026-12-03T06:00:00.000Z';
function action(evidence, values={}) {
  return {title:'教务会议',owner:null,deadline:null,calendarStart:null,calendarEnd:null,location:null,evidence,needsConfirmation:false,...values};
}
function plan(text,actions,options={}) {
  return planPersonalTiming({text,result:{actions},name:who,now:Date.parse(receivedAt),receivedAt,...options});
}
test('individual named dates, Chinese numerals, ranges and exact ISO instants are scheduled from the original',()=>{
  for(const date of ['2026年12月3日14:00','十二月三日下午两点','2026-12-03T14:00:00+08:00','2026-12-03T06:00:00Z','12月3日（周四）14：00']){
    const s='请林小禾于'+date+'参加教务会议';
    const r=plan(s,[action(s)]);
    assert.equal(r.autoEvents.length,1,date);
    assert.equal(r.autoEvents[0].start,expected,date);
    assert.equal(r.reminderActions[0].calendarStart,expected,date);
  }
  const row='林小禾 | 12月3日14:00—16:00 | A205';
  const r=plan(row,[]);
  assert.equal(r.autoEvents[0].start,expected);
  assert.equal(r.autoEvents[0].end,'2026-12-03T08:00:00.000Z');
});
test('ordinary forwarded future notice retains 3h fallback and supports explicit calendar export',()=>{
  const s='请周小舟于12月3日14:00参加教务会议';
  const r=plan(s,[action(s,{owner:'周小舟'})]);
  assert.equal(r.autoEvents.length,0);
  assert.equal(r.reminderActions.length,1);
  assert.equal(r.reminderActions[0].calendarStart,null);
  assert.equal(r.manualEvents[0].start,expected);
});
test('a matching name in another record, sender, contact or longer name does not authorize this time',()=>{
  for(const person of ['林小禾青','转发人：林小禾','联系人：林小禾','林小禾：请周小舟']){
    const s=person+'，12月3日14:00开会';
    assert.equal(plan(s,[action(s)]).autoEvents.length,0,person);
  }
  const mine='请林小禾整理通知',other='请周小舟于12月3日14:00开会';
  const r=plan(mine+'。'+other,[action(mine,{owner:who}),action(other,{owner:'周小舟'})]);
  assert.equal(r.autoEvents.length,0);
  assert.equal(r.reminderActions.length,1);
  assert.equal(r.reminderActions[0].calendarStart,null);
});
test('past, cancelled, unanchored relative dates, hallucinated model time, and date alone',()=>{
  const expired='请林小禾于2026年11月29日14:00报到';
  const past=plan(expired,[action(expired)]);
  assert.deepEqual(past.reminderActions,[]);
  assert.equal(past.pastActions.length,1);
  assert.deepEqual(past.autoEvents,[]);
  const cancelled='林小禾 12月3日14:00 会议已取消';
  assert.deepEqual(plan(cancelled,[action(cancelled)]).reminderActions,[]);
  for(const s of ['林小禾明天14:00开会','林小禾12月3日准备材料','林小禾参加会议']){
    const r=plan(s,[action(s,{calendarStart:'2026-12-03T14:00:00+08:00'})]);
    assert.deepEqual(r.autoEvents,[]);
    assert.equal(r.reminderActions[0].calendarStart,null);
  }
  const s='林小禾明天14:00开会';
  assert.equal(plan(s,[action(s)],{originalTimestamp:'2026-12-02T10:00:00+08:00'}).autoEvents[0].start,expected);
});
test('uses full original OCR/document rows with a shared date header, without mixing pages or people',()=>{
  const mine='林 小 禾 | 14:00 | 主会场';
  const other='周小舟 | 15:00 | 分会场';
  const s=['【附件：安排】','日期：2026年12月3日','姓名 | 时间 | 地点',mine,other].join('\n');
  const r=plan(s,[action(mine,{owner:who}),action(other,{owner:'周小舟'})]);
  assert.equal(r.reminderActions.length,1);
  assert.equal(r.autoEvents[0].start,expected);
  assert.equal(r.manualEvents.length,2);
  const cross='日期：2026年12月3日\n【图片 2 识别文字】\n'+mine;
  assert.deepEqual(plan(cross,[action(mine)]).autoEvents,[]);
});

test('labeled time and place can follow a personal invitation; admin classification uses that invitation',()=>{
  const first='请林小禾参加行政会议';
  const s=first+'。\n时间：2099年12月16日14:30\n地点：305室\n周小舟于2099年12月16日16:00参加培训';
  const r=plan(s,[action(first,{title:'会议',owner:who}),action('周小舟于2099年12月16日16:00参加培训',{owner:'周小舟'})]);
  assert.equal(r.autoEvents.length,1);
  assert.equal(r.autoEvents[0].start,'2099-12-16T06:30:00.000Z');
  assert.equal(r.autoEvents[0].location,'305室');
  assert.equal(r.autoEvents[0].category,'行政');
  assert.equal(r.reminderActions.length,1);
  assert.equal(r.manualEvents.length,2);
});
test('common time for a specifically referenced image roster, even without model personalCheck',()=>{
  const common='请附件名单内的教师于12月3日14:00参加行政会议';
  const s=common+'。\n【图片 1 识别文字】\n课程 | 教师姓名\n课程甲 | 林小禾\n课程乙 | 周小舟';
  const r=plan(s,[action(common,{owner:'名单内教师',title:'参会'})]);
  assert.equal(r.autoEvents[0].start,expected);
  assert.equal(r.autoEvents[0].category,'行政');
  assert.equal(plan(s.replace('附件名单内的教师','周小舟'),[action(s.split('。')[0].replace('附件名单内的教师','周小舟'),{owner:'周小舟'})]).autoEvents.length,0);
  assert.equal(plan(s,[action(common)],{name:'林小'}).autoEvents.length,0);
});
test('invalid calendar dates and impossible clock readings cannot become exact times',()=>{
  for(const evidence of ['林小禾于2026年2月30日14:00参加会议','林小禾于12月3日25:00参加会议']){
    assert.equal(plan(evidence,[action(evidence)]).autoEvents.length,0);
  }
});
test('separate grounded meeting and deadline are retained; afternoon range inherits clock period',()=>{
  const both='请林小禾12月3日14:00参会，12月4日16:30前提交纪要';
  const planBoth=plan(both,[action(both,{owner:who,calendarStart:'2026-12-03T14:00:00+08:00',deadline:'2026-12-04T16:30:00+08:00'})]);
  assert.equal(planBoth.autoEvents.length,2);
  assert.equal(planBoth.reminderActions.length,2);
  const range='请林小禾于12月3日下午2点至4点参会';
  assert.equal(plan(range,[action(range)]).autoEvents[0].end,'2026-12-03T08:00:00.000Z');
});
