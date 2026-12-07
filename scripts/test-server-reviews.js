// 실험실 서버 강의평 점검: 쓰기·고치기(한 사람 한 과목·교수 하나), 익명 표시, 과목 이름 비교(띄어쓰기·분반), 교수별 요약, 검색, 지우기 권한, 입력 검사
const LAB = require('./lab-target');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { serverCall } = require('../server-sync');

const URL = LAB.URL, CONSENT = '2026-10-v1';
const pw = crypto.randomBytes(12).toString('base64url');
const PASS = m => console.log('PASS: ' + m);
const tag = '시험과목' + crypto.randomInt(1e5, 1e6);   // 다른 테스트·실데이터와 겹치지 않는 과목 이름

async function member(name) {
  const u = '99' + String(crypto.randomInt(0, 1e8)).padStart(8, '0');
  await serverCall(URL, 'POST', '/auth/signup', { username: u, password: pw, displayName: name, consent: CONSENT });
  const l = await serverCall(URL, 'POST', '/auth/login', { username: u, password: pw });
  const token = l.json.token, h = { authorization: 'Bearer ' + token };
  const get = p => fetch(URL + p, { headers: h }).then(async r => ({ status: r.status, json: await r.json().catch(() => null) }));
  const send = (m, p, b) => serverCall(URL, m, p, b, token);
  return { id: l.json.user.id, username: u, name, get, send };
}
const form = (o) => ({ course: tag + ' 구조(01)', professor: '김 교수', term: '2026-2', rating: 4, difficulty: 2, workload: 3, grading: 1, body: '과제가 많지만 배울 게 많아요.', ...o });
const enc = s => encodeURIComponent(s).replace(/[()]/g, c => '%' + c.charCodeAt(0).toString(16));

(async () => {
  const A = await member('강의평에이'), B = await member('강의평비');
  try {
    let r = await A.send('PUT', '/reviews', form());
    assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.created, true);
    const idA = r.json.review.id;
    r = await A.send('PUT', '/reviews', form({ rating: 5, body: '다시 생각해 보니 정말 좋은 수업이었어요.' }));
    assert.equal(r.json.created, false); assert.equal(r.json.review.id, idA, '같은 과목·교수는 고치기');
    PASS('쓰기·고치기(한 사람 한 과목·교수 하나)');

    // 띄어쓰기·분반이 달라도 같은 과목, 교수 이름 띄어쓰기·"교수님"도 같은 교수
    await B.send('PUT', '/reviews', form({ course: tag + '구조 [02분반]', professor: '김교수님', rating: 2, difficulty: 3, workload: 3, grading: 3 }));
    await B.send('PUT', '/reviews', form({ course: tag + '구조', professor: '박교수', rating: 3, difficulty: 1, workload: 1, grading: 2 }));
    r = await B.get('/reviews/course?name=' + enc(tag + '구조'));
    assert.equal(r.status, 200); assert.equal(r.json.summary.count, 3);
    assert.deepEqual(r.json.professors.map(p => [p.professor.replace(/\s/g, ''), p.count]).sort(), [['김교수', 2], ['박교수', 1]].sort());
    r = await B.get('/reviews/course?name=' + enc(tag + ' 구조') + '&professor=' + enc('김 교수'));
    assert.equal(r.json.summary.count, 2); assert.equal(r.json.summary.rating, 3.5); assert.equal(r.json.summary.difficulty, 2.5);
    PASS('과목 이름 비교(띄어쓰기·분반 무시), 교수별 요약');

    // 익명: 작성자 정보가 없고, 내 글만 mine
    const json = JSON.stringify(r.json);
    for (const s of [A.username, B.username, A.name, B.name]) assert.ok(!json.includes(s), '작성자 노출 안 됨');
    assert.ok(r.json.reviews.every(x => !('user' in x) && !('userId' in x)));
    assert.deepEqual(r.json.reviews.map(x => x.mine).sort(), [false, true]);
    PASS('익명 표시(학번·이름 없음, 내 글만 mine)');

    r = await A.get('/reviews/courses?q=' + enc(tag));
    assert.equal(r.json.courses.length, 1); assert.equal(r.json.courses[0].count, 3);
    assert.equal((await A.get('/me/reviews')).json.reviews.length, 1);
    PASS('과목 검색·내 강의평');

    // 입력 검사
    assert.equal((await A.send('PUT', '/reviews', form({ rating: 6 }))).json.error, 'bad_score');
    assert.equal((await A.send('PUT', '/reviews', form({ body: '짧음' }))).json.error, 'too_short');
    assert.equal((await A.send('PUT', '/reviews', form({ term: '2026' }))).json.error, 'bad_term');
    assert.equal((await A.send('PUT', '/reviews', form({ course: '  ' }))).json.error, 'bad_course');
    assert.equal((await fetch(URL + '/reviews/courses')).status, 401, '로그인 없이 못 봄');
    PASS('입력 검사·로그인 필요');

    // 지우기: 남의 글은 못 지움, 내 글은 지움
    assert.equal((await B.send('DELETE', '/reviews/' + idA, {})).status, 403);
    assert.equal((await A.send('DELETE', '/reviews/' + idA, {})).status, 200);
    assert.equal((await A.get('/reviews/course?name=' + enc(tag + '구조'))).json.summary.count, 2);
    PASS('지우기 권한(내 글만, 운영진은 정리 가능)');
  } finally {
    // 시험 계정 정리(강의평은 CASCADE로 함께 지워짐)
    LAB.sql(`DELETE FROM users WHERE username IN ('${A.username}', '${B.username}')`);
  }
  console.log('PASS: 강의평 서버 점검 완료');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
