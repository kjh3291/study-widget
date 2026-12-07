// LMS 자동 로그인용 학번·비밀번호 저장(이 기기에만).
//  - 비밀번호는 Electron safeStorage(Windows DPAPI · macOS 키체인)로 암호화해 userData/lms-cred.json에 둔다.
//    같은 기기·같은 사용자 계정에서만 풀 수 있고, 서버·동기화(sync-fields)·GitHub에는 절대 보내지 않는다.
//  - 암호화를 쓸 수 없는 환경이면 저장하지 않는다(평문 저장 금지).
//  - 자동 로그인이 실패하면(비밀번호 변경 등) 호출측이 clear()로 바로 지운다 → 틀린 비밀번호로 반복 시도하지 않음.
const fs = require('node:fs'), path = require('node:path');

const isStudentId = (v) => typeof v === 'string' && /^\d{6,12}$/.test(v.trim());

function createCredStore({ file, safeStorage }) {
  const available = () => { try { return !!(safeStorage && safeStorage.isEncryptionAvailable()); } catch (e) { return false; } };
  function write(obj) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, file);
  }
  function save(id, pw) {
    if (!isStudentId(id) || typeof pw !== 'string' || !pw || pw.length > 200) return false;
    if (!available()) return false;
    write({ v: 1, id: id.trim(), pw: safeStorage.encryptString(pw).toString('base64'), savedAt: Date.now() });
    return true;
  }
  // { id, pw } 또는 null(없음·깨짐·다른 기기에서 복사돼 풀 수 없음)
  function load() {
    try {
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!v || v.v !== 1 || !isStudentId(v.id) || !v.pw || !available()) return null;
      const pw = safeStorage.decryptString(Buffer.from(v.pw, 'base64'));
      return pw ? { id: v.id, pw } : null;
    } catch (e) { return null; }
  }
  function has() { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return !!(v && v.pw && isStudentId(v.id)); } catch (e) { return false; } }
  function clear() { try { fs.rmSync(file, { force: true }); } catch (e) {} try { fs.rmSync(file + '.tmp', { force: true }); } catch (e) {} }
  return { available, save, load, has, clear };
}

// 로그인 창에 넣는 스크립트: LMS 로그인 폼에서 제출할 때 학번·비밀번호를 콘솔 표시(mark)로 앱에 알린다.
// mark는 창마다 새로 만드는 임의 문자열이라 페이지의 다른 스크립트가 흉내 낼 수 없다.
// LMS 주소(origin)의 로그인 폼에서만 동작한다(학교 다른 사이트·외부 페이지에서는 읽지 않음).
function captureScript(mark, origin) {
  return `(function (mark, origin) {
  if (location.origin !== origin || window.__studeckPwHook) return false;
  var u = document.querySelector('#input-username, input[name="username"]');
  var p = document.querySelector('#input-password, input[name="password"]');
  if (!u || !p || p.type !== 'password') return false;
  window.__studeckPwHook = true;
  var send = function () { if (u.value && p.value) console.log(mark + JSON.stringify({ id: String(u.value), pw: String(p.value) })); };
  if (u.form) u.form.addEventListener('submit', send, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); }, true);
  document.addEventListener('click', function (e) { var t = e.target && e.target.closest && e.target.closest('button,input[type=submit]'); if (t) send(); }, true);
  return true;
})(${JSON.stringify(mark)}, ${JSON.stringify(origin)});`;
}
function credFromConsole(mark, message) {
  const s = String(message || '');
  if (!mark || !s.startsWith(mark)) return null;
  try { const v = JSON.parse(s.slice(mark.length)); return isStudentId(v.id) && typeof v.pw === 'string' && v.pw ? { id: v.id.trim(), pw: v.pw } : null; } catch (e) { return null; }
}

module.exports = { createCredStore, captureScript, credFromConsole, isStudentId };
