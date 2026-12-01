// Plan from the source as read by this user. The model's owner and timestamps
// are hints; neither on its own proves that a particular row and time apply.
const LOCAL_OFFSET = 8 * 3600_000;
const DAY = 24 * 3600_000;
const normalize = s => String(s ?? '').normalize('NFKC').trim();
const dateSource = String.raw`(?<!\d)(?<!\d:)(?:(\d{4})\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:\s*[日号])?(?![\d:])|今天|今日|明天|明日|后天|後天|昨天|昨日|(?:本周|这周|下周|星期|周)[一二三四五六日天]`;
const clockSource = String.raw`(?<![\d:])(?:(凌晨|早上|上午|中午|下午|傍晚|晚上)\s*)?(\d{1,2})\s*(?::\s*(\d{2})(?::(\d{2}))?|[点點时時](?:(\d{1,2})\s*分?|半)?)(?!\d)`;
const taskWords = /会|會|提交|交表|报到|報到|报送|填报|填写|上课|授课|答辩|值班|值守|监考|参加|参会|出席|检查|交付|完成|办理|评审|培训|报销|材料|登记|签到|演示|面试|汇报|讲座|负责|报名/i;
const cancelled = /已取消|取消(?:了|本次|会议|活动|安排)|不必参加|无需(?:参加|提交)|不用(?:参加|提交)|暂不(?:举行|提交)|推迟至待定|时间待定|改期另行/;

function sourceDay(match, original, received) {
  const [, year, month, day] = match;
  if (month) {
    const anchor = new Date(Date.parse(original || received) + LOCAL_OFFSET);
    const y = year ? Number(year) : anchor.getUTCFullYear();
    const t = Date.UTC(y, Number(month) - 1, Number(day));
    const d = new Date(t);
    return d.getUTCFullYear() === y && d.getUTCMonth() === Number(month) - 1 && d.getUTCDate() === Number(day) ? t : null;
  }
  if (!original || !Number.isFinite(Date.parse(original))) return null;
  const localDay = Math.floor((Date.parse(original) + LOCAL_OFFSET) / DAY) * DAY;
  const weekdays = '一二三四五六日';
  const weekday = weekdays.indexOf(match[0].at(-1).replace('天','日'));
  if (/周|星期/.test(match[0])) {
    const current = (new Date(localDay).getUTCDay() + 6) % 7;
    return localDay + (weekday - current + (match[0].startsWith('下周') ? 7 : 0)) * DAY;
  }
  const offset = /^明/.test(match[0]) ? 1 : /^[后後]/.test(match[0]) ? 2 : /^昨/.test(match[0]) ? -1 : 0;
  return localDay + offset * DAY;
}

function readClock(m) {
  let hour = Number(m[2]);
  const minute = Number(m[3] ?? m[5] ?? (m[0].endsWith('半') ? 30 : 0));
  const second = Number(m[4] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  if (/下午|傍晚|晚上/.test(m[1] ?? '') && hour < 12) hour += 12;
  if (m[1] === '中午' && hour < 8) hour += 12;
  if (m[1] === '凌晨' && hour === 12) hour = 0;
  return (hour * 3600 + minute * 60 + second) * 1000;
}

function sourceTimes(scope, context) {
  const numerals='零一二三四五六七八九';
  scope=scope.replace(/[零〇一二两三四五六七八九十]+(?=[年月日号点时分])/g,raw=>{
    const digits=raw.replaceAll('〇','零').replaceAll('两','二');
    if (!digits.includes('十')) return [...digits].map(c=>numerals.indexOf(c)).join('');
    const [tens,ones]=digits.split('十');
    return String((tens?numerals.indexOf(tens):1)*10+(ones?numerals.indexOf(ones):0));
  });
  const dates = [...scope.matchAll(new RegExp(dateSource, 'g'))];
  let day, dateIndex = 0, selectedDate = -1, zoneEnd = -1;
  const slots = [];
  for (const clock of scope.matchAll(new RegExp(clockSource,'g'))) {
    if (clock.index < zoneEnd) continue;
    while (dates[dateIndex] && dates[dateIndex].index < clock.index) {
      const d = dates[dateIndex++];
      // Thursday in "2026年12月3日（周四）" is a label on the absolute date.
      if (!d[2] && /周|星期/.test(d[0]) && day != null && /^[\s(]*$/.test(scope.slice(selectedDate, d.index))) continue;
      day = sourceDay(d, context.originalTimestamp, context.receivedAt);
      selectedDate = d.index + d[0].length;
    }
    const ms = readClock(clock);
    if (day == null || ms == null) continue;
    let millis = day + ms - LOCAL_OFFSET;
    const tail = scope.slice(clock.index + clock[0].length);
    const zone = tail.match(/^(Z|[+-]\d{2}:?\d{2})(?!\d)/i);
    if (zone && /T$/.test(scope.slice(0,clock.index))) {
      if (zone[1].toUpperCase() !== 'Z' && (Number(zone[1].slice(1,3))>23 || Number(zone[1].slice(-2))>59)) continue;
      const offset = zone[1].toUpperCase() === 'Z' ? 0 : (Number(zone[1].slice(1,3))*60 + Number(zone[1].slice(-2))) * (zone[1][0] === '-' ? -1 : 1) * 60000;
      millis = day + ms - offset;
      zoneEnd = clock.index + clock[0].length + zone[0].length;
    }
    const previous = slots.at(-1);
    const isRange = previous && /^\s*[-—–~～至到]\s*$/.test(scope.slice(previous.after, clock.index));
    if(isRange && previous.pm && !clock[1] && Number(clock[2])<12 && millis<=previous.start) millis+=12*3600_000;
    if (isRange && millis > previous.start && !previous.end) previous.end = millis;
    else slots.push({start:millis, end:null, after:clock.index+clock[0].length,pm:/下午|晚上|傍晚/.test(clock[1]??'')});
  }
  return slots;
}

// A substring of a longer name, a signature or a forwarded sender label is
// insufficient. Keep normalized whitespace within a name for OCR table cells.
function named(scope, name) {
  if (!name) return false;
  const escaped = [...normalize(name)].map(c => c.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s*');
  for (const match of scope.matchAll(new RegExp(escaped,'gu'))) {
    const before = scope.slice(0,match.index).trimEnd();
    const after = scope.slice(match.index+match[0].length).trimStart();
    if (/(?:转发人|发送人|发件人|联系人|抄送|落款|签名|发自|转自|来自|通知人|编制人|记录人)\s*[:：]?\s*$/u.test(before)) continue;
    if (/^(?:表示|转发|通知大家|代发|无需|不用|不参加|除外)/.test(after)) continue;
    if (/^[\p{L}]/u.test(after) && !/^(?:老师|教师|教授|同志|先生|女士|同学|于|请|须|需|负责|参加|将|要|应|在|提交|出席|等|和|及|与|明[天日]|今[天日]|本周|下周|下午|上午|晚上|前往|完成|准备|值班|开会|参会|办理|填报|报送|整理|收集|排课|审核|验收)/.test(after)) continue;
    if (/[\p{L}]$/u.test(before) && !/(?:请|由|安排|通知|要求|邀请|委托|指定|提醒|联络|和|及|与|人|老师)$/.test(before)) continue;
    if (/^:/.test(after) && !before.endsWith('@') && !before) continue;
    return true;
  }
  return false;
}

function rows(text) {
  // Keep time and place delimiters within the same assignment. Separate a
  // comma that introduces a distinct subject ("另请…", "乙某负责…").
  return normalize(text).split(/[;；。!?！？\r\n]+|,(?=(?:另请|另由|另行安排|同时请|另外|[\p{Script=Han}]{2,4}(?:负责|值班|参加|于\d|在\d|\s*\d{1,2}[月:])))/u).map(x=>x.trim()).filter(Boolean);
}
function relatedScope(textRows, evidence) {
  if (!evidence) return '';
  const hits = textRows.filter(line=>line.includes(evidence));
  if (hits.length === 1) return hits[0];
  return evidence;
}
function event(title, slot, location, scope) {
  const labelledLocation=scope.match(/(?:^|\s)(?:会议地点|地点)\s*:\s*([^;。|]{1,120})$/)?.[1].trim();
  const calendarEvent={title,start:new Date(slot.start).toISOString(),end:slot.end ? new Date(slot.end).toISOString() : null,location:location || labelledLocation || null};
  if (/行政|院务|党政|教务|校务/.test(title+' '+scope)) calendarEvent.category='行政';
  return calendarEvent;
}

function isTableRow(row) {
  return /[|\t]/.test(row);
}

function listedInSingleTable(rows, name) {
  if (!name) return false;
  const cells=line=>line.split(/[|\t]/).map(x=>x.trim());
  const header=rows.map((row,i)=>({i,column:cells(row).findIndex(x=>/^(?:姓名|教师姓名|教师名称|参会人|参与人|参加人员)$/.test(x))})).filter(x=>x.column>=0 && isTableRow(rows[x.i]));
  if(header.length!==1)return false;
  const {i,column}=header[0];
  for(let n=i+1;n<rows.length && isTableRow(rows[n]);n++){
    if(cells(rows[n])[column]?.replace(/\s/g,'')===normalize(name).replace(/\s/g,''))return true;
  }
  return false;
}

/** Pure selection; caller schedules reminders and stores/delivers calendar files. */
export function planPersonalTiming({result, text, name, receivedAt, originalTimestamp, now=Date.now(), imageUncertain=false, documentUncertain=false}) {
  const reminderActions=[], autoEvents=[], manualEvents=[], pastActions=[];
  const source=normalize(text), allRows=rows(source), context={receivedAt,originalTimestamp};
  const indices=new Map();
  for(const [index,row] of allRows.entries()) indices.set(row,indices.has(row)?-1:index);
  const nowMs=typeof now === 'number' ? now : +new Date(now);
  const processedRows=new Set();
  const personalRows=allRows.filter(row=>named(row,name));
  const listed=listedInSingleTable(allRows,name);
  // A date on its own line or in an explicitly labelled date field may be
  // the shared header for several clock-only records. Another person's row
  // or a timestamp in unrelated prose must never become a shared date.
  const dateHeaderRe=new RegExp('^(?:(?:会议日期|活动日期|值班日期|排班日期|日期|时间)\\s*[:：]\\s*)?('+dateSource+')$');
  const headers=allRows.filter(row=>dateHeaderRe.test(row));
  const field=/^(?:会议时间|活动时间|开始时间|时间|地点|日期|会议地点)\s*:/;
  function blockOf(row,index=indices.get(row)??-1) {
    if(index<0 || isTableRow(row)) return row;
    let first=index, last=index;
    while(first>0 && index-first<4 && field.test(allRows[first]) && !/^【|[|\t]/.test(allRows[first-1])) first--;
    while(last+1<allRows.length && last-first<5 && field.test(allRows[last+1])) last++;
    return allRows.slice(first,last+1).join(' ');
  }
  const scheduleTimes=scope=>{
    const slots=sourceTimes(scope,context);
    if(slots.length||headers.length!==1||new RegExp(dateSource).test(scope))return slots;
    const index=indices.get(scope)??-1;
    const headerIndex=indices.get(headers[0]);
    if(index<=headerIndex||allRows.slice(headerIndex+1,index).some(row=>/^【(?:图片|附件)/.test(row)))return [];
    return sourceTimes(headers[0]+' '+scope,context);
  };
  const explicitOwners = a=>normalize(a.owner);
  for (const a of result?.actions ?? []) {
    const quote=normalize(a.evidence);
    const candidateRows=quote && source.includes(quote) ? rows(quote) : [];
    let scope=relatedScope(allRows,candidateRows.length===1?candidateRows[0]:'');
    if (!quote && allRows.length===1 && result.actions.length===1) scope=allRows[0];
    if (!scope && candidateRows.length>1) {
      // Accept a multi-line record with labeled fields, or a single personal
      // dated row. Never merge neighboring teachers' rows in a roster.
      const personal=candidateRows.filter(row=>named(row,name)&&scheduleTimes(row).length);
      if(personal.length===1)scope=personal[0];
      else if(candidateRows.length<=5 && candidateRows.every((row,i)=>i===0||/^(?:时间|日期|地点|参会人|参与人|负责人|姓名|人员|事项|主题)\s*[:：]/.test(row)))scope=candidateRows.join(' ');
    }
    const originalScope=scope;
    scope=blockOf(scope);
    const quotedPersonal = named(scope,name);
    const owner=explicitOwners(a);
    const explicitlyOther=owner && owner!==normalize(name) && !/^(?:本人|全体.*|全员|所有.*|大家|各.*|.*和.*|.*、.*)$/.test(owner);
    const groupTarget=/全体|所有|全员|名单中|名单内|名单上|入选|被抽检|以上人员|上述人员|附件名单/.test(scope);
    const roster=result.personalCheck;
    const matched=roster?.status==='matched' && source.includes(normalize(roster.evidence)) && named(normalize(roster.evidence),name);
    const explicitListDuty=/(?:附件|附表|所附|以下|下列|上述)?名单(?:中|内|上|所列|人员|教师)|附件(?:中的|所列|内的|名单中?的?)?(?:教师|人员)|下列人员|以下人员/.test(scope);
    const tableAssignment=(matched&&groupTarget)||(listed&&explicitListDuty&&!imageUncertain&&!documentUncertain && (!roster || ['matched','not_applicable'].includes(roster.status)));
    const exclusion=/不在(?:上述|附件|该|这份)?名单|未(?:被)?列入|名单(?:之)?外|名单.{0,8}除外|未入选|未被抽检/.test(scope);
    const applicableRoster=tableAssignment && !exclusion && (!owner||owner===normalize(name)||/名单|抽检|入选|人员|教师/.test(owner));
    const allowPersonal=(!explicitlyOther&&quotedPersonal)||applicableRoster;
    const slots=scheduleTimes(scope);
    const requested=[a.calendarStart,a.deadline].map(Date.parse).filter(Number.isFinite);
    const matching=slots.filter(s=>requested.includes(s.start));
    const selected=matching.length?matching:slots.length===1?slots:[];
    const unsafe=cancelled.test(scope) || cancelled.test(normalize(a.title));
    if(unsafe){processedRows.add(scope);continue;}
    if (scope){processedRows.add(scope);processedRows.add(originalScope);}
    const base={...a,deadline:null,calendarStart:null,calendarEnd:null};
    const partial=(imageUncertain||documentUncertain)&&/无法辨认|无法识别|模糊|\[\?\]|�/.test(scope);
    let handledTime=false;
    for (const slot of selected) {
      const suffix=selected.length>1 && Date.parse(a.deadline)===slot.start?'（截止）':'';
      const item=event(a.title+suffix,slot,a.location,scope);
      if (slot.start<=nowMs) {
        pastActions.push({...base,calendarStart:item.start,calendarEnd:item.end});
        handledTime=true;
        continue;
      }
      if(partial)continue;
      manualEvents.push(item);
      if(allowPersonal){
        autoEvents.push(item);
        reminderActions.push({...base,title:item.title,calendarStart:item.start,calendarEnd:item.end});
        handledTime=true;
      }
    }
    if(handledTime)continue;
    if(explicitlyOther && personalRows.length)continue;
    // An explicit past day remains expired even if its notice has no time of day.
    const dates=[...scope.matchAll(new RegExp(dateSource,'g'))];
    const uniqueDay=dates.length===1?sourceDay(dates[0],originalTimestamp,receivedAt):null;
    if(uniqueDay!=null && uniqueDay+DAY-LOCAL_OFFSET<=nowMs){
      pastActions.push({...base,deadline:new Date(uniqueDay).toISOString().slice(0,10)});
      continue;
    }
    reminderActions.push(base);
  }
  // Cover a simple actionable named row even when the model omitted its
  // action or all structured fields. Ambiguous multi-time prose needs a model
  // attribution; a single row with one time or range can stand on its own.
  for(const [rowIndex,row] of allRows.entries()) {
    const scope=blockOf(row,rowIndex);
    if(processedRows.has(scope)||processedRows.has(row)||cancelled.test(scope))continue;
    processedRows.add(scope);
    const hasName=named(scope,name);
    if(!taskWords.test(scope)&&!(hasName&&isTableRow(scope)))continue;
    const slots=scheduleTimes(scope);
    if(slots.length!==1||/无法辨认|无法识别|\[\?\]|�/.test(scope))continue;
    const item=event(scope.slice(0,180),slots[0],null,scope);
    const derived={title:item.title,owner:hasName?name:null,deadline:null,calendarStart:item.start,calendarEnd:item.end,location:null,evidence:scope,needsConfirmation:false};
    if(slots[0].start<=nowMs){if(hasName)pastActions.push(derived);continue;}
    manualEvents.push(item);
    if(hasName){
      autoEvents.push(item);
      reminderActions.push(derived);
    }
  }
  const distinct=items=>[...new Map(items.map(item=>[JSON.stringify([item.start,item.title,item.location]),item])).values()];
  return {reminderActions,autoEvents:distinct(autoEvents),manualEvents:distinct(manualEvents),pastActions};
}
