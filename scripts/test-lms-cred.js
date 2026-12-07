// LMS 자동 로그인 저장소(lms-cred.js): 암호화해서만 저장, 암호화 불가면 저장 안 함, 깨지면 null, 지우기
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createCredStore, captureScript, credFromConsole } = require('../lms-cred');

// 가짜 safeStorage: 바이트를 뒤집고 표시를 붙인다(실제 DPAPI 대신)
const fakeSafe = (ok = true) => ({
  isEncryptionAvailable: () => ok,
  encryptString: (s) => Buffer.concat([Buffer.from('ENC:'), Buffer.from(s, 'utf8').reverse()]),
  decryptString: (b) => { if (!b.subarray(0, 4).equals(Buffer.from('ENC:'))) throw new Error('bad'); return Buffer.from(b.subarray(4)).reverse().toString('utf8'); },
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studeck-cred-'));
try {
  const file = path.join(tmp, 'lms-cred.json');
  const store = createCredStore({ file, safeStorage: fakeSafe() });
  assert.equal(store.load(), null, '처음엔 없음');
  assert.equal(store.save('2024123456', 'p@ss 한글!'), true);
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('p@ss'), '파일에 비밀번호 평문이 없음');
  assert.deepEqual(store.load(), { id: '2024123456', pw: 'p@ss 한글!' });
  assert.equal(store.has(), true);

  assert.equal(store.save('abc', 'x'), false, '학번 모양이 아니면 저장 안 함');
  assert.equal(store.save('2024123456', ''), false, '빈 비밀번호 저장 안 함');

  // 다른 기기로 복사돼 풀 수 없으면 null
  const j = JSON.parse(raw); j.pw = Buffer.from('garbage').toString('base64'); fs.writeFileSync(file, JSON.stringify(j));
  assert.equal(store.load(), null);

  store.clear();
  assert.equal(fs.existsSync(file), false); assert.equal(store.has(), false);

  // 암호화를 쓸 수 없는 환경 → 평문으로라도 저장하지 않음
  const noEnc = createCredStore({ file, safeStorage: fakeSafe(false) });
  assert.equal(noEnc.save('2024123456', 'pw'), false);
  assert.equal(fs.existsSync(file), false);

  // 로그인 창 콘솔: 창마다 다른 표시(mark)가 맞을 때만 값으로 인정
  const mark = '__M_abc__';
  assert.deepEqual(credFromConsole(mark, mark + JSON.stringify({ id: '2024123456', pw: 'pw1' })), { id: '2024123456', pw: 'pw1' });
  assert.equal(credFromConsole(mark, '__M_zzz__' + JSON.stringify({ id: '2024123456', pw: 'pw1' })), null, '다른 표시는 무시');
  assert.equal(credFromConsole(mark, mark + '{broken'), null);
  assert.equal(credFromConsole(mark, mark + JSON.stringify({ id: 'admin', pw: 'pw1' })), null, '학번 아님');
  const sc = captureScript(mark, 'https://lms.chungbuk.ac.kr');
  assert.ok(sc.includes('location.origin !== origin'), 'LMS 주소에서만 읽음');
  new Function(sc);   // 문법 확인
  console.log('PASS: LMS 자동 로그인 저장 — 암호화 저장만, 암호화 불가·깨진 값은 저장/사용 안 함, 지우기, 창별 표시 확인');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
