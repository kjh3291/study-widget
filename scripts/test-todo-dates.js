// 할 일 날짜 규칙 점검(todo-dates.js) + LMS 날짜의 연도(lms.js parseKDate)
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); const T = require('../todo-dates');
const next = (t, today) => T.nextRepeat({ repeat: 'weekly', ...t }, today);
assert.equal(next({ due: '2026-10-09' }, '2026-10-09'), '2026-10-16');                              // 제때
assert.equal(next({ due: '2026-10-09' }, '2026-10-07'), '2026-10-16');                              // 미리
assert.equal(next({ due: '2026-10-12', origDue: '2026-10-09' }, '2026-10-12'), '2026-10-16');       // 월요일로 이월돼도 금요일 유지
assert.equal(next({ due: '2026-10-13', repeatDue: '2026-10-09' }, '2026-10-13'), '2026-10-16');     // 직접 미뤄도 금요일 유지
assert.equal(next({ due: '2027-03-03', origDue: '2026-12-18' }, '2027-03-03'), '2027-03-05');       // 방학 내내 밀려도 다음 금요일 하나만
assert.equal(next({ due: '2026-10-16', origDue: '2026-10-09' }, '2026-10-16'), '2026-10-23');
assert.equal(T.nextRepeat({ repeat: 'daily', due: '2026-12-31', origDue: '2026-12-20' }, '2026-12-31'), '2027-01-01');
// 마감 알림: 당일, 다음 날만
const it = { due: '2026-10-28' }; assert.deepEqual(['2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2027-01-15'].map((d) => T.remind(it, d)), [null, 'today', 'late', null, null]);
assert.equal(T.remind({ due: '2026-10-30', origDue: '2026-10-28' }, '2026-10-30'), null); assert.equal(T.remind({ due: '2026-10-29', origDue: '2026-10-28' }, '2026-10-29'), 'late'); assert.equal(T.remind({}, '2026-10-28'), null);
// 공지 할 일은 7일 뒤 정리, 손댄 것·일반 할 일은 그대로
const day = (ms) => new Date(ms).toISOString().slice(0, 10), n = { noticeId: 'x', createdAt: Date.parse('2026-10-01T03:00:00Z') };
assert.equal(T.staleNotice(n, '2026-10-07', day), false); assert.equal(T.staleNotice(n, '2026-10-08', day), true);
for (const p of [{ noticeId: undefined }, { done: true }, { skipped: true }, { autoSkipped: true }, { starred: true }, { deferCount: 1 }, { subs: [{ text: 'a' }] }]) assert.equal(T.staleNotice({ ...n, ...p }, '2026-12-01', day), false, JSON.stringify(p));
// LMS 날짜에 연도가 없으면 오늘과 가장 가까운 해
const src = fs.readFileSync(path.join(__dirname, '../lms.js'), 'utf8').replace(/\r\n/g, '\n'), a = src.indexOf('function parseKDate('), fn = src.slice(a, src.indexOf('\n}', a) + 2);
const parse = (now, s) => { const at = Date.parse(now); class D extends Date { constructor(...x) { x.length ? super(...x) : super(at); } static now() { return at; } } return vm.runInNewContext(`${fn};parseKDate(${JSON.stringify(s)})`, { Date: D }); };
assert.equal(parse('2026-12-28T01:00:00Z', '1월 5일까지'), '2027-01-05'); assert.equal(parse('2027-01-03T01:00:00Z', '12월 30일'), '2026-12-30');
assert.equal(parse('2026-10-01T01:00:00Z', '10월 28일 23:59'), '2026-10-28'); assert.equal(parse('2026-12-28T01:00:00Z', '2026-01-05'), '2026-01-05'); assert.equal(parse('2026-12-28T01:00:00Z', ''), null);
console.log('PASS: 할 일 날짜 — 반복 요일 유지, 마감 알림 당일·다음 날만, 오래된 공지 할 일 정리, 연도 없는 LMS 날짜');
