// 과목별 공지 → 할 일: 기본 전부, 처음 보는 과목은 기준선만, 이후 새·안 읽은 공지를 오늘 할 일로, 같은 공지는 한 번만,
// '공지 보기'는 공지를 읽음 처리하고 열지만 할 일은 체크해야 사라짐, 두 기기에서 만들어도 같은 id
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '../renderer.js'), 'utf8');
const code = src.slice(src.indexOf('// ---------- 과목별 공지 → 할 일'), src.indexOf('function allNotices('));

function device() {
  const opened = [], saved = [];
  const ctx = {
    state: { todos: [], readIds: [], noticeTodo: { off: {}, known: {}, seen: [] }, lms: { courseNotices: [] } },
    cleanCourse: (s) => s, todayStr: () => '2026-12-07', persist: (o) => saved.push(Object.keys(o)[0]), saveTodos: () => saved.push('todos'),
    renderLms() {}, updateLmsBadge() {}, currentTab: 'today',
    window: { api: { lmsOpen: (u) => opened.push(u) } }, Date, Math, Set, String,
  };
  ctx.isRead = (id) => ctx.state.readIds.includes(id);
  ctx.markRead = (id) => { if (!ctx.state.readIds.includes(id)) ctx.state.readIds.push(id); };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  return { ctx, opened };
}
const notice = (id, course, title) => ({ id, courseName: course, title, url: 'https://lms/notice/' + id });

const A = device();
A.ctx.state.lms.courseNotices = [notice('n1', '자료구조', '기존 공지'), notice('m1', '선형대수', '기존')];
assert.equal(A.ctx.syncNoticeTodos(), 0, '처음 보는 과목의 지금 있는 공지는 넣지 않음(기준선)');
A.ctx.state.lms.courseNotices.push(notice('n2', '자료구조', '중간고사 범위'), notice('n3', '자료구조', '휴강'), notice('m2', '선형대수', '과제 안내'));
A.ctx.state.readIds.push('n3');   // 이미 읽은 공지
A.ctx.setNoticeTodo('선형대수', false);   // 받기 싫은 과목
assert.equal(A.ctx.syncNoticeTodos(), 1, '기본 켜짐 과목의 새·안 읽은 공지만, 끈 과목 제외');
const t = A.ctx.state.todos[0];
assert.equal(t.text, '[공지] 중간고사 범위'); assert.equal(t.subject, '자료구조'); assert.equal(t.due, '2026-12-07'); assert.equal(t.noticeUrl, 'https://lms/notice/n2');
assert.equal(A.ctx.syncNoticeTodos(), 0, '같은 공지는 한 번만');
// 끈 과목을 다시 켜도 꺼 둔 동안의 공지는 몰려 들어오지 않음, 이후 새 공지만
A.ctx.setNoticeTodo('선형대수', true);
assert.equal(A.ctx.syncNoticeTodos(), 0);
A.ctx.state.lms.courseNotices.push(notice('m3', '선형대수', '시험 공지'));
assert.equal(A.ctx.syncNoticeTodos(), 1);
// 새 학기 과목(처음 보는 과목)은 기준선만
A.ctx.state.lms.courseNotices.push(notice('k1', '운영체제', '첫 공지'), notice('k2', '운영체제', '둘째'));
assert.equal(A.ctx.syncNoticeTodos(), 0);
// 공지 보기 → 읽음 + 열기, 할 일은 그대로(체크해야 사라짐)
A.ctx.openNoticeTodo(t.id);
assert.deepEqual(A.opened, ['https://lms/notice/n2']); assert.ok(A.ctx.state.readIds.includes('n2')); assert.equal(t.done, false);
// 할 일을 지워도 다시 만들지 않음
A.ctx.state.todos = [];
assert.equal(A.ctx.syncNoticeTodos(), 0);
// 다른 기기에서 같은 공지로 만들면 id가 같다(동기화에서 하나로)
const B = device();
B.ctx.state.lms.courseNotices = [notice('n1', '자료구조', '기존 공지')];
B.ctx.syncNoticeTodos();
B.ctx.state.lms.courseNotices.push(notice('n2', '자료구조', '중간고사 범위'));
B.ctx.syncNoticeTodos();
assert.equal(B.ctx.state.todos[0].id, t.id);
console.log('PASS: 공지 → 할 일 — 기본 전부(받기 싫은 과목만 끔), 처음 보는 과목은 기준선만, 새·안 읽은 공지 한 번씩, 다시 켜도 몰려오지 않음, 공지 보기는 읽음 처리만(체크해야 사라짐), 두 기기 같은 id');