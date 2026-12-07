// 공강 매칭(freetime.js): 공강 구간, 겹치는 공강, 여러 명 공통 공강, 회원 매칭 순서, 지금 공강(한국 시간)
const assert = require('node:assert/strict');
const F = require('../freetime');

const t = (h, m = 0) => (h * 60 + m) / 5;   // 시간표 단위(5분)
const course = (name, ...times) => ({ name, times: times.map(([day, s, e]) => ({ day, start: s, end: e })) });

// 나: 월 10~12, 월 11~13(겹침 → 10~13으로 합침), 수 14~16
const me = [course('A', [0, t(10), t(12)]), course('B', [0, t(11), t(13)]), course('C', [2, t(14), t(16)])];
const free = F.freeBlocks(me);
assert.deepEqual(free.filter((b) => b.day === 0).map(F.label), ['월 09:00–10:00', '월 13:00–18:00']);
assert.deepEqual(free.filter((b) => b.day === 1).map(F.label), ['화 09:00–18:00'], '수업 없는 요일은 하루 전체');
assert.deepEqual(free.filter((b) => b.day === 2).map(F.label), ['수 09:00–14:00', '수 16:00–18:00']);
// 30분 미만 틈은 공강 아님
assert.deepEqual(F.freeBlocks([course('X', [0, t(9), t(12)], [0, t(12, 20), t(18)])], { days: [0] }), []);

// 친구: 월 9~14, 수 9~15
const friend = [course('D', [0, t(9), t(14)], [2, t(9), t(15)])];
const both = F.intersect(F.freeBlocks(me), F.freeBlocks(friend));
assert.deepEqual(both.filter((b) => b.day === 0 || b.day === 2).map(F.label), ['월 14:00–18:00', '수 16:00–18:00']);

// 세 명 공통
const third = [course('E', [0, t(15), t(17)])];
assert.deepEqual(F.commonFree([me, friend, third], { days: [0] }).map(F.label), ['월 14:00–15:00', '월 17:00–18:00']);

// 매칭: 겹치는 시간이 긴 순, 시간표 비공개(null)·빈 시간표는 제외
const r = F.matchMembers(me, [
  { id: 1, name: '바쁨', timetable: [course('F', [0, t(9), t(18)], [1, t(9), t(18)], [2, t(9), t(18)], [3, t(9), t(18)], [4, t(9), t(17)])] },
  { id: 2, name: '친구', timetable: friend },
  { id: 3, name: '비공개', timetable: null },
  { id: 4, name: '빈 시간표', timetable: [] },
]);
assert.equal(r.ok, true);
assert.deepEqual(r.matches.map((m) => m.name), ['친구', '바쁨']);
assert.deepEqual(r.matches[1].blocks.map(F.label), ['금 17:00–18:00']);
assert.equal(F.matchMembers([], [{ id: 2, name: '친구', timetable: friend }]).reason, 'no-my-timetable');

// 지금 공강(한국 시간): 2026-12-07은 월요일
const kst = (h, m = 0) => Date.UTC(2026, 11, 7, h - 9, m);
assert.deepEqual(F.freeNow(me, kst(9, 30)), { free: true, until: 10 * 60 });
assert.equal(F.freeNow(me, kst(11)).reason, 'in-class');
assert.deepEqual(F.freeNow(me, kst(13, 5)), { free: true, until: 18 * 60 });
assert.equal(F.freeNow(me, kst(20)).reason, 'off-hours');
assert.equal(F.freeNow(me, Date.UTC(2026, 11, 12, 3)).reason, 'off-hours', '토요일');
const now = F.freeNowMembers([{ id: 2, name: '친구', timetable: friend }, { id: 5, name: '나', timetable: me }], kst(9, 30));
assert.deepEqual(now.map((m) => [m.name, m.until]), [['나', 600]], '친구는 수업 중');
console.log('PASS: 공강 매칭 — 공강 구간(겹친 수업 합치기·30분 미만 제외), 두 사람·여러 명 공통 공강, 겹치는 시간 긴 순(비공개·빈 시간표 제외), 지금 공강(한국 시간)');

// 수업 시작 알림: 10분 안에 시작하는 수업만, 이미 시작했거나 너무 먼 수업은 제외, 방학(개강 16주 밖)은 안 알림
{
  const tt = [{ name: '데이터 구조', times: [{ day: 0, start: t(10), end: t(12), place: 'E8-1-316' }, { day: 2, start: t(10), end: t(12), place: 'E8-1-316' }] }];
  const kst2 = (h, m = 0) => Date.UTC(2026, 11, 7, h - 9, m);   // 월요일
  const up = F.upcomingClasses(tt, kst2(9, 52));
  assert.deepEqual(up.map((c) => [c.name, c.place, c.inMin]), [['데이터 구조', 'E8-1-316', 8]]);
  assert.equal(up[0].key, F.upcomingClasses(tt, kst2(9, 55))[0].key, '같은 수업은 같은 key(한 번만 알림)');
  assert.deepEqual(F.upcomingClasses(tt, kst2(9, 40)), [], '20분 전은 아직');
  assert.deepEqual(F.upcomingClasses(tt, kst2(10, 0)), [], '시작한 수업은 제외');
  assert.equal(F.upcomingClasses(tt, kst2(9, 52), 10, '2026-09-01').length, 1, '학기 중');
  assert.deepEqual(F.upcomingClasses(tt, kst2(9, 52), 10, '2026-03-02'), [], '개강 16주 지나면(방학) 안 알림');
  console.log('PASS: 수업 시작 알림 — 10분 안에 시작하는 수업만, 같은 수업 한 번만, 방학에는 안 알림');
}
