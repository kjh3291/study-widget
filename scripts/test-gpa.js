// 학점 계산기(gpa.js): 4.5 만점 평점, P/NP·F 처리, 전공 평점, 학기 순서, 강의계획서 학점 읽기, LMS 과목 채우기, 뱃지
const assert = require('node:assert/strict');
const G = require('../gpa');

// 성적 글자 정리
assert.equal(G.normGrade('a'), 'A0'); assert.equal(G.normGrade('B+'), 'B+'); assert.equal(G.normGrade('co'), 'C0');
assert.equal(G.normGrade('p'), 'P'); assert.equal(G.normGrade('E'), ''); assert.equal(G.normGrade(''), '');

// 평점: (4.5*3 + 3.5*3 + 0*2) / 8 = 3.0, F는 취득 학점에서 빠짐, P는 평점에서 빠지고 취득에 들어감, 성적 없는 과목은 대기
const s = G.summarize([
  { credits: 3, grade: 'A+' }, { credits: 3, grade: 'B+' }, { credits: 2, grade: 'F' },
  { credits: 1, grade: 'P' }, { credits: 1, grade: 'NP' }, { credits: 3, grade: '' },
]);
assert.equal(s.gpa, 3.0); assert.equal(s.gpaCredits, 8); assert.equal(s.earned, 7); assert.equal(s.attempted, 10); assert.equal(s.pending, 3);
// 소수 셋째 자리 버림: (4.5*3 + 4.0*3 + 3.5*1)/7 = 4.1428… → 4.14
assert.equal(G.summarize([{ credits: 3, grade: 'A+' }, { credits: 3, grade: 'A0' }, { credits: 1, grade: 'B+' }]).gpa, 4.14);
assert.equal(G.summarize([{ credits: 3, grade: '' }]).gpa, null, '성적이 하나도 없으면 평점 없음');

// 학기 순서·전체/전공 평점
const rep = G.report({ terms: {
  '2026-2': [{ name: '데이터 구조', credits: 3, grade: 'A0', major: true }],
  '2026-1': [{ name: '교양', credits: 2, grade: 'C0' }],
  '2025-W': [{ name: '계절', credits: 3, grade: 'B0', major: true }],
} });
assert.deepEqual(rep.byTerm.map((t) => t.term), ['2025-W', '2026-1', '2026-2']);
assert.equal(rep.byTerm[0].label, '2025년 겨울학기');
assert.equal(rep.total.gpa, Math.floor(((3 * 4 + 2 * 2 + 3 * 3) / 8) * 100) / 100);
assert.equal(rep.major.gpa, 3.5);

// 지금 학기(한국 시간)
assert.equal(G.currentTerm(Date.UTC(2026, 11, 7)), '2026-2');
assert.equal(G.currentTerm(Date.UTC(2027, 0, 20)), '2026-2', '1월은 지난 2학기');
assert.equal(G.currentTerm(Date.UTC(2027, 2, 2)), '2027-1');

// 강의계획서 뷰어 글(글자마다 줄바꿈)에서 학점·이수구분
const viewer = '교과목명데이터 구조이수구분전공필수학점/시수3-3-0강의시간/강의실'.split('').join('\n');
assert.deepEqual(G.parseSyllabusInfo(viewer), { credits: 3, category: '전공필수', major: true });
assert.deepEqual(G.parseSyllabusInfo('이수구분\n교양선택\n학점/시수\n2-2-0'), { credits: 2, category: '교양선택', major: false });
assert.deepEqual(G.parseSyllabusInfo(''), { credits: 0, category: '', major: false }, '못 읽으면 0');
assert.equal(G.parseCredits('이 과목은 3학점입니다'), 3);

// LMS 강좌로 이번 학기 채우기: 학점 못 읽은 강좌는 빼고, 입력한 성적·직접 고친 학점은 그대로
let r = G.syncTermCourses({ terms: {} }, '2026-2', ['데이터 구조', '폭력예방교육'], { '데이터 구조': { credits: 3, major: true } });
assert.equal(r.changed, true);
assert.deepEqual(r.grades.terms['2026-2'].map((c) => [c.name, c.credits, c.major]), [['데이터 구조', 3, true]]);
const g1 = r.grades; g1.terms['2026-2'][0].grade = 'A+';
r = G.syncTermCourses(g1, '2026-2', ['데이터 구조'], { '데이터 구조': { credits: 3, major: true } });
assert.equal(r.changed, false, '같으면 바꾸지 않음');
g1.terms['2026-2'][0].credits = 4; g1.terms['2026-2'][0].creditsFrom = 'manual';
r = G.syncTermCourses(g1, '2026-2', ['데이터 구조'], { '데이터 구조': { credits: 3, major: true } });
assert.equal(r.changed, false, '직접 고친 학점은 덮어쓰지 않음');
assert.equal(g1.terms['2026-2'][0].grade, 'A+');
const idA = G.syncTermCourses({ terms: {} }, '2026-2', ['선형대수학'], { 선형대수학: { credits: 3 } }).grades.terms['2026-2'][0].id;
const idB = G.syncTermCourses({ terms: {} }, '2026-2', ['선형대수학'], { 선형대수학: { credits: 3 } }).grades.terms['2026-2'][0].id;
assert.equal(idA, idB, '두 기기에서 같은 id');

// 뱃지
assert.equal(G.badgeFor('A+'), 'A+'); assert.equal(G.badgeFor('a'), 'A0'); assert.equal(G.badgeFor('B+'), 'B+'); assert.equal(G.badgeFor('P'), 'P'); assert.equal(G.badgeFor('NP'), 'NP'); assert.equal(G.badgeFor(''), '');
assert.equal(G.badgeFor(4.3), 'A+'); assert.equal(G.badgeFor(3.8), 'A0'); assert.equal(G.badgeFor(3.74), 'B+'); assert.equal(G.badgeFor(2.5), 'C+'); assert.equal(G.badgeFor(0.5), 'D0'); assert.equal(G.badgeFor(0.49), 'F'); assert.equal(G.badgeFor(3.66), 'B+'); assert.equal(G.badgeFor(3.75), 'A0'); assert.equal(G.badgeFor(0), 'F'); assert.equal(G.badgeFor(NaN), '');
assert.equal(G.badgeSrc('A+'), 'assets/badges/A%2B.png'); assert.equal(G.badgeSrc(''), '');
// 뱃지 그림 11종이 모두 있는지
for (const g of G.GRADES) assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, '..', 'assets', 'badges', g + '.png')), g + ' 뱃지 그림');
// 개강 직후·8월: LMS가 아직 지난 학기 강좌를 보여 줘도 새 학기에 넣지 않는다. 새 강좌가 뜨면 그때 넣고, 재수강 한 과목은 허용
{
  const inf = Object.fromEntries(['가', '나', '다', '라', '마'].map((n) => [n, { credits: 3 }]));
  const g1 = G.syncTermCourses({ terms: {} }, '2026-2', ['가', '나', '다'], inf).grades;
  assert.equal(G.syncTermCourses(g1, '2027-1', ['가', '나', '다'], inf).changed, false);
  assert.deepEqual(G.syncTermCourses(g1, '2027-1', ['가', '라', '마'], inf).grades.terms['2027-1'].map((c) => c.name), ['가', '라', '마']);
  assert.equal(G.currentTerm(Date.parse('2027-08-20T00:00:00Z')), '2027-1'); assert.equal(G.currentTerm(Date.parse('2027-09-01T00:00:00Z')), '2027-2');
}
console.log('PASS: 학점 계산기 — 4.5 만점(셋째 자리 버림), P/NP·F·성적 없음, 전체·전공·학기별, 강의계획서 학점/이수구분 읽기, LMS 과목 채우기(직접 고친 값 유지), 뱃지');
