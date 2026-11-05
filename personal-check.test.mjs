import test from 'node:test';
import assert from 'node:assert/strict';
import { finalizeAnalysis } from './analyzer.mjs';
import { formatActionBrief } from './action-brief.mjs';
import { createDeepSeek } from './deepseek.mjs';
const prefs = { ownerProfile: { name: '示例甲' } };
const base = (status, evidence = '') => ({ summary: '名单核对', relevance: 'organizational', actions: [], questions: [], notes: [], personalCheck: { status, evidence } });
const input = text => ({ text, receivedAt: '2026-11-05T09:00:00+08:00' });

test('matching own row is visible even without actions and keeps historical output compatible', () => {
  const r = finalizeAnalysis(base('matched', '示例甲 | 课程A'), input('名单\n示例甲 | 课程A'), prefs);
  assert.match(formatActionBrief(r), /^【名单核对】已在提供的名单中找到你的姓名/);
  const old = base('not_applicable'); delete old.personalCheck;
  assert.equal(formatActionBrief(finalizeAnalysis(old, input('通知'), prefs)), '【要做】暂无明确待办。');
});
test('similar name and another family profile cannot validate a positive match', () => {
  for (const profile of [prefs, { ownerProfile: { name: '示例丙' } }]) {
    const r = finalizeAnalysis(base('matched', '示例乙 | 课程A'), input('示例乙 | 课程A'), profile);
    assert.equal(r.personalCheck.status, 'uncertain');
  }
});
test('negative result is limited to supplied list and preserves general tasks', () => {
  const v = base('not_found'); v.actions = [{title:'全体教师在岗',owner:null,deadline:null,calendarStart:null,calendarEnd:null,location:null,evidence:'全体教师在岗',needsConfirmation:false}];
  const r = finalizeAnalysis(v, input('示例乙\n全体教师在岗'), prefs);
  const brief = formatActionBrief(r);
  assert.match(brief, /未找到你的姓名；不代表未提供的部分/);
  assert.match(brief, /全体教师在岗/);
});
test('missing profile, unread attachments and partial OCR cannot establish absence', () => {
  for (const flag of ['imageUncertain','documentUncertain','hasAttachments']) {
    assert.equal(finalizeAnalysis(base('not_found'), {...input('示例乙'),[flag]:true}, prefs).personalCheck.status, 'uncertain');
  }
  assert.equal(finalizeAnalysis(base('not_found'), input('示例乙'), {}).personalCheck.status, 'uncertain');
});
test('spaced exact name contradicts model claiming absent', () => {
  assert.equal(finalizeAnalysis(base('not_found'),input('示 例 甲 | 课程A'),prefs).personalCheck.status,'uncertain');
});
test('invented evidence fails validation', () => {
  assert.throws(()=>finalizeAnalysis(base('matched','示例甲'),input('示例乙'),prefs),{code:'ANALYSIS_INVALID'});
});
test('provider carries current user profile through final validation', async () => {
  const provider = createDeepSeek({apiKey:'test-only-placeholder-key',fetchImpl:async(_url,options)=>{
    const req=JSON.parse(options.body);assert.equal(JSON.parse(req.messages[1].content).preferences.ownerProfile.name,'示例甲');
    return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(base('matched','示例甲'))}}],usage:{prompt_tokens:10,completion_tokens:10}}));
  }});
  assert.equal((await provider.analyzeMessage(input('名单：示例甲'),{preferences:prefs})).personalCheck.status,'matched');
});
