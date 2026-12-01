import { planPersonalTiming } from './personal-timing.mjs';

export const calendarHelp = '通知点名本人且有明确日期和时刻时，按该时刻提醒并生成日历文件。其他待办默认收到后 3 小时提醒。手动生成：先转发通知，等整理完成，再单独发 /日历。可发 /日历 行政 指定黄色，或 /日历 YYYY-MM-DD HH:mm 指定未来的日期和时间。';

export function parseCalendarCommand(message) {
  if (message.messageType || message.attachments?.length || message.isQuote) return null;
  const text = String(message.text ?? '').trim();
  if (!/^\/(?:日历|calendar)(?:$|[ \t])/.test(text) || /[\r\n]/.test(text)) return null;
  const match = /^\/(?:日历|calendar)(?:\s+(行政))?(?:\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}))?$/.exec(text);
  if (!match) return { error: '请单独发送 /日历，或使用 /日历 行政 YYYY-MM-DD HH:mm。' };
  const [,category,date,clock] = match;
  if (!date) return { category };
  const start = date + 'T' + clock + ':00+08:00';
  const local = new Date(Date.parse(start) + 8 * 3600000);
  if (!Number.isFinite(+local) || local.toISOString().slice(0,16) !== date + 'T' + clock) {
    return { error: '日期或时间无效，请使用 YYYY-MM-DD HH:mm（24 小时制）。' };
  }
  if (Date.parse(start) <= Date.now()) return { error: '指定时间已过，请填写未来的日期和时间。' };
  return { category, start };
}

export function timingFromJob(job, name) {
  const docs = (job.documents ?? []).filter(d => d.text?.trim()).map(d => '【附件：' + d.name + '】\n' + d.text);
  const images = job.recognition?.images ?? [];
  const text = [job.message.text, ...docs, ...images.filter(i => i.text?.trim()).map(i => '【图片 ' + (i.sourceIndex ?? i.index) + ' 识别文字】\n' + i.text)].filter(Boolean).join('\n\n');
  return planPersonalTiming({ result:job.result, text:text.slice(0,54000), name, receivedAt:job.receivedAt,
    imageUncertain:images.some(i => i.legibility !== 'clear' || i.uncertainties?.length) || !!job.unreadAttachments,
    documentUncertain:!!job.unreadDocuments || text.length > 54000 || (job.documents ?? []).some(d => d.truncated || d.warnings?.length) });
}

export function manualSelection(job, command, name) {
  if (!job) return { error:'请先把通知正文、图片或文件发来，收到整理结果后再单独发 /日历。' };
  if (job.state !== 'complete') return { error:job.state === 'failed' ? '上一条通知分析失败，请先补发可读正文，再生成日历。' : '上一条通知还在分析，请等整理完成后再发 /日历。' };
  const events = (job.timing ?? timingFromJob(job,name)).manualEvents.filter(e => Date.parse(e.start) > Date.now());
  if (command.start) {
    // Explicit time selects the notice as a whole, never silently retime one of several events.
    const single = events.length === 1 ? events[0] : null;
    const title = single?.title || job.result?.summary || job.result?.actions?.[0]?.title;
    if (!title) return { error:'上一条通知没有可用的事件标题，请先发一条含事项名称的通知。' };
    return { events:[{ title, start:command.start, location:single?.location,
      category:command.category ?? single?.category ?? classifyCalendar(title) }] };
  }
  if (!events.length) return { error:'上一条通知没有可确定的未来时刻。请单独发送 /日历 YYYY-MM-DD HH:mm，指定这条通知的日程时间。' };
  return { events:events.map(e => ({ ...e, category:command.category ?? e.category ?? classifyCalendar(e.title) })) };
}

export function classifyCalendar(title) {
  if (/行政|院务|校务|党政联席|公务报销/.test(title ?? '')) return '行政';
  return undefined;
}
