// 새 학기 도우미 점검(semester.js)
const assert = require('node:assert/strict');
const S = require('../semester');
assert.equal(S.termOf('2026-11-03'), '2026-2'); assert.equal(S.termOf('2027-02-20'), '2026-2'); assert.equal(S.termOf('2027-03-02'), '2027-1'); assert.equal(S.termOf('2027-08-31'), '2027-1');
assert.equal(S.termLabel('2027-1'), '2027년 1학기'); assert.equal(S.termStart('2027-2'), '2027-09-01'); assert.equal(S.nextTerm('2026-2'), '2027-1'); assert.equal(S.nextTerm('2027-1'), '2027-2');
const tt = [{ name: '자료구조', times: [] }, { name: '컴퓨터네트워크', times: [] }];
const att = { semesterStart: '2026-09-01', overrides: { 자료구조: { 3: '결석', 4: '지각' } } };
// 처음 쓰는 사람: 안내 없이 학기 기록만
assert.deepEqual(S.check({ timetableFull: tt }, '2026-11-03'), { prompt: false, setTerm: '2026-2' });
// 처음 업데이트한 사람도 개강일이 지난 학기 것이면 그 학기로 기록 → 다음 확인 때 새 학기 안내
assert.deepEqual(S.check({ timetableFull: tt, attendance: att }, '2027-03-02'), { prompt: false, setTerm: '2026-2' });
// 학기 중엔 안내 없음, 종강(개강 + 16주) 뒤 방학에는 '끝났어요' 안내 — 개강일을 안 넣었어도
for (const a of [undefined, att]) {
  const v = { currentTerm: '2026-2', timetableFull: tt, attendance: a };
  assert.equal(S.check(v, '2026-12-21').prompt, false); assert.equal(S.inSession(v, '2026-12-21'), true);
  assert.deepEqual(S.check(v, '2026-12-24'), { prompt: true, kind: 'end', from: '2026-2', to: '2027-1', fromLabel: '2026년 2학기', toLabel: '2027년 1학기' });
  assert.equal(S.inSession(v, '2026-12-24'), false); assert.equal(S.inSession(v, '2027-02-27'), false);
  // 방학에 보관하면 다음 학기로 넘어가고, 방학·3월에 다시 묻지 않음. 방학에 새 시간표를 미리 넣어도 그대로
  const e = S.start(v, '2026-12-24', 9); assert.equal(e.currentTerm, '2027-1'); assert.ok(e.semesterArchive['2026-2']); assert.deepEqual(e.timetableFull, []);
  const early = { ...v, ...e, timetableFull: tt };
  for (const d of ['2026-12-25', '2027-02-20', '2027-03-02', '2027-06-01']) assert.equal(S.check(early, d).prompt, false);
  assert.equal(S.inSession(early, '2027-02-20'), false); assert.equal(S.inSession(early, '2027-03-02'), true);
  assert.equal(S.check(early, '2027-07-01').kind, 'end');
}
// 개강한 주 월요일이 앞 달(8/31)이어도 그 학기로, 지난 학기 개강일이 남아 있으면 무시
assert.equal(S.period({ currentTerm: '2026-2', attendance: { semesterStart: '2026-08-31' } }, '2026-10-01').start, '2026-08-31');
assert.equal(S.period({ currentTerm: '2027-1', attendance: att }, '2027-04-01').start, '2027-03-02');
// 새 학기에 시간표와 개강일을 직접 바꿔 넣은 사람에겐 묻지 않음
assert.deepEqual(S.check({ currentTerm: '2026-2', timetableFull: tt, attendance: { semesterStart: '2027-03-02' } }, '2027-03-03'), { prompt: false, setTerm: '2027-1' });
// 3월이 되면 안내
const s = { currentTerm: '2026-2', timetableFull: tt, attendance: att, semesterArchive: {} };
assert.deepEqual(S.check(s, '2027-03-02'), { prompt: true, kind: 'new', from: '2026-2', to: '2027-1', fromLabel: '2026년 2학기', toLabel: '2027년 1학기' });
// '나중에'를 누르면 그날까지 안내 안 함
assert.equal(S.check({ ...s, semesterSnooze: '2027-03-05' }, '2027-03-04').prompt, false);
assert.equal(S.check({ ...s, semesterSnooze: '2027-03-05' }, '2027-03-06').prompt, true);
// 이미 비어 있으면(새 시간표를 직접 넣기 전 상태 등) 학기 기록만
assert.deepEqual(S.check({ currentTerm: '2026-2', timetableFull: [], attendance: { semesterStart: '', overrides: {} } }, '2027-03-02'), { prompt: false, setTerm: '2027-1' });
// 새 학기 준비: 보관함으로 옮기고 비우기
const p = S.start(s, '2027-03-02', 123);
assert.equal(p.currentTerm, '2027-1'); assert.deepEqual(p.timetableFull, []); assert.deepEqual(p.attendance, { semesterStart: '', overrides: {} });
assert.deepEqual(p.semesterArchive['2026-2'], { term: '2026-2', label: '2026년 2학기', archivedAt: 123, timetableFull: tt, attendance: att });
// 요약
assert.deepEqual(S.summary({ semesterArchive: p.semesterArchive }).map((x) => [x.label, x.subjects.join(','), x.absent, x.late]), [['2026년 2학기', '자료구조,컴퓨터네트워크', 1, 1]]);
// 실행 취소
const u = S.undo({ ...s, ...p }, '2026-2');
assert.equal(u.currentTerm, '2026-2'); assert.deepEqual(u.timetableFull, tt); assert.deepEqual(u.attendance, att); assert.deepEqual(u.semesterArchive, {});
assert.equal(S.undo({ semesterArchive: {} }, 'x'), null);
console.log('PASS: 새 학기 도우미 — 학기 계산(3~8월 1학기·9~2월 2학기), 종강 뒤 방학·3월·9월에 안내, 나중에, 방학엔 수업 알림 끔, 지난 학기 시간표·출석 보관·되돌리기');
