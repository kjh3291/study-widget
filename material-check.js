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

// 같은 컨테이너(ZIP·OLE) 안에서 문서 종류까지 확인: ZIP 항목 이름은 압축되지 않고 그대로 들어 있어서 찾을 수 있다.
// (pptx 자리에 xlsx가, hwp 자리에 doc이 들어오는 것도 거른다)
const INNER = {
  '.pptx': ['ppt/'], '.docx': ['word/'], '.xlsx': ['xl/'],
  '.hwpx': ['application/hwp+zip', 'Contents/'],
  '.hwp': ['HWP Document File'],   // HWP 5 FileHeader 스트림의 서명
};
// LMS 로그인·오류·강좌 화면(파일 대신 돌아온 페이지)인지
function looksLikeLmsPage(body) {
  const t = body.subarray(0, 200000).toString('utf8').toLowerCase();
  return /type=["']?password|login\/index\.php|name=["']?logintoken|coursemos|moodle|class=["'][^"']*errorbox/.test(t);
}
const has = (body, s) => body.indexOf(Buffer.from(s, 'latin1')) !== -1;

// → { ok: true, kind } | { ok: false, reason: 'empty'|'html'|'mismatch', kind, expected }
function checkMaterial(filename, body) {
  const kind = detect(body);
  if (kind === 'empty') return { ok: false, reason: 'empty', kind };
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (kind === 'html') {
    // 교수님이 올린 .html 자료(시각화 데모 등)는 받는다. 다른 확장자 자리의 HTML이나 로그인·오류 페이지는 거부
    if ((ext === '.html' || ext === '.htm') && !looksLikeLmsPage(body)) return { ok: true, kind };
    return { ok: false, reason: 'html', kind };
  }
  const expected = EXPECT[ext];
  if (expected && expected !== kind) return { ok: false, reason: 'mismatch', kind, expected };
  if (expected === 'json') { try { JSON.parse(body.toString('utf8')); } catch (e) { return { ok: false, reason: 'mismatch', kind, expected }; } }
  const inner = INNER[ext];
  if (inner && !inner.some((s) => has(body, s))) return { ok: false, reason: 'mismatch', kind, expected: ext.slice(1) };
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
