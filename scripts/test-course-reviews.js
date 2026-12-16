// 동아리 강의평(course-reviews.js): 과목 이름 비교 규칙(서버와 같음), 평균을 말로, 쓸 수 있는 과목 목록, 입력 확인, 요청 주소
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const R = require('../course-reviews');

// 서버 courseKey와 같은 결과인지(서버 파일에서 함수만 꺼내 비교)
const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'reviews.js'), 'utf8');
const fn = src.replace(/\r\n/g, "\n").match(/export function courseKey[\s\S]*?\n}\n/)[0].replace('export ', '');
const serverKey = new Function(fn + '; return courseKey;')();
const names = ['자료 구조(01)', '자료구조', '자료구조 [02분반]', '데이터 구조 01분반', 'Data Structure', '선형대수학 (1)', '창의적 공학설계', ''];
for (const n of names) assert.equal(R.courseKey(n), serverKey(n), '서버와 같은 규칙: ' + n);
assert.equal(R.courseKey('자료 구조(01)'), R.courseKey('자료구조 [02분반]'), '띄어쓰기·분반 무시');

assert.equal(R.labelOf('difficulty', 1.4), '쉬움'); assert.equal(R.labelOf('workload', 2), '보통'); assert.equal(R.labelOf('grading', 2.7), '깐깐함'); assert.equal(R.labelOf('grading', null), '');
assert.equal(R.stars(3.6), '★★★★☆');

// 쓸 수 있는 과목: 학점 계산기 과목 + 지금 시간표(교수 이름), 이미 쓴 과목은 뒤로
const grades = { terms: { '2026-1': [{ name: '선형대수학' }], '2026-2': [{ name: '데이터 구조' }, { name: '운영체제' }] } };
const tt = [{ name: '데이터 구조(01)', professor: '김교수' }, { name: '글쓰기', professor: '이교수' }];
const t = R.reviewTargets(grades, tt, [{ course: '운영체제' }], '2026-2');
assert.deepEqual(t.map((x) => [x.course, x.professor, x.term, x.reviewed]), [
  ['데이터 구조', '김교수', '2026-2', false], ['글쓰기', '이교수', '2026-2', false], ['선형대수학', '', '2026-1', false], ['운영체제', '', '2026-2', true],
]);

// 입력 확인
const ok = { course: '데이터 구조', professor: '김교수', term: '2026-2', rating: 4, difficulty: 2, workload: 3, grading: 1, body: '과제가 많지만 배울 게 많아요.' };
assert.equal(R.validate(ok), '');
assert.equal(R.validate({ ...ok, rating: 0 }), '별점을 골라 주세요.');
assert.equal(R.validate({ ...ok, workload: 4 }), '과제량을 골라 주세요.');
assert.equal(R.validate({ ...ok, term: '2026' }), '들은 학기를 골라 주세요.');
assert.match(R.validate({ ...ok, body: '짧음' }), /10자 이상/);

// 요청 주소: main이 허용하는 글자만(괄호도 %로)
const qs = R.query({ name: '자료구조(01)', professor: '' });
assert.match('/reviews/course?' + qs, /^\/reviews\/course\?[\w=&%.-]*$/);
assert.equal(decodeURIComponent(qs.split('=')[1]), '자료구조(01)');
console.log('PASS: 강의평 — 과목 이름 비교(서버와 같은 규칙), 평균을 말로, 쓸 수 있는 과목(이미 쓴 과목 뒤로), 입력 확인, 요청 주소');
