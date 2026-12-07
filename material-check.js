// LMS에서 받은 파일이 정말 그 파일인지 저장 전에 확인한다.
// - LMS 오류·로그인 페이지(HTML)를 수업자료로 저장하지 않는다
// - 확장자와 실제 형식(파일 앞 몇 바이트)이 다르면 저장하지 않는다(다른 항목의 파일이 섞여 들어오는 것 방지)
// 형식을 모르는 확장자는 HTML만 아니면 통과. 화면과 상관없는 순수 함수라 node 테스트에서 그대로 쓴다.
const path = require('node:path');
const fs = require('node:fs');

// 확장자 → 기대하는 형식
const EXPECT = {
  '.pdf': 'pdf',
  '.pptx': 'zip', '.docx': 'zip', '.xlsx': 'zip', '.zip': 'zip', '.hwpx': 'zip', '.jar': 'zip', '.apk': 'zip', '.ipynb': 'json',
  '.hwp': 'ole', '.doc': 'ole', '.ppt': 'ole', '.xls': 'ole',
  '.png': 'png', '.jpg': 'jpg', '.jpeg': 'jpg', '.gif': 'gif',
};

function detect(body) {
  if (!body || !body.length) return 'empty';
  const b = body, ascii = b.subarray(0, 16).toString('latin1');
  if (ascii.startsWith('%PDF')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07)) return 'zip';
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'ole';
  if (b[0] === 0x89 && ascii.slice(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (ascii.startsWith('GIF8')) return 'gif';
  const head = b.subarray(0, 1024).toString('utf8').replace(/^﻿/, '').trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || /^<(head|body|script|meta)\b/.test(head)) return 'html';
  if (head.startsWith('{') || head.startsWith('[')) return 'json';
  return 'other';
}

// → { ok: true, kind } | { ok: false, reason: 'empty'|'html'|'mismatch', kind, expected }
function checkMaterial(filename, body) {
  const kind = detect(body);
  if (kind === 'empty') return { ok: false, reason: 'empty', kind };
  if (kind === 'html') return { ok: false, reason: 'html', kind };
  const expected = EXPECT[path.extname(String(filename || '')).toLowerCase()];
  if (expected && expected !== kind) return { ok: false, reason: 'mismatch', kind, expected };
  return { ok: true, kind };
}

// 임시 파일에 다 쓴 뒤 이름을 바꿔 저장(도중에 끊겨도 반쯤 쓴 파일이 남지 않게)
function writeAtomic(dest, body) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.studeck-part';
  fs.writeFileSync(tmp, body);
  try { fs.renameSync(tmp, dest); } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) {} throw e; }
}

module.exports = { checkMaterial, detect, writeAtomic, EXPECT };
