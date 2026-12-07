const assert = require('node:assert/strict');
const { checkMaterial, detect } = require('../material-check');

const B = (s) => Buffer.from(s);
assert.equal(detect(B('%PDF-1.7')), 'pdf');
assert.equal(detect(Buffer.from([0x50, 0x4b, 0x03, 0x04])), 'zip');
assert.equal(detect(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1])), 'ole');
assert.equal(detect(B('﻿  <!DOCTYPE html><html>')), 'html');
assert.equal(detect(B('<html lang="ko">')), 'html');
assert.equal(detect(B('{ "nbformat": 4 }')), 'json');
assert.equal(detect(Buffer.alloc(0)), 'empty');

assert.equal(checkMaterial('a.pdf', B('%PDF-1.4')).ok, true);
assert.equal(checkMaterial('a.PPTX', Buffer.from([0x50, 0x4b, 0x03, 0x04])).ok, true, '대소문자 무관');
assert.equal(checkMaterial('a.hwp', Buffer.from([0xd0, 0xcf, 0x11, 0xe0])).ok, true);
assert.equal(checkMaterial('a.ipynb', B('{"cells":[]}')).ok, true);
assert.equal(checkMaterial('a.txt', B('plain notes')).ok, true, '모르는 형식은 통과');
assert.deepEqual(checkMaterial('a.pdf', B('{ "nbformat": 4 }')), { ok: false, reason: 'mismatch', kind: 'json', expected: 'pdf' });
assert.equal(checkMaterial('a.pptx', B('%PDF-1.7')).reason, 'mismatch');
assert.equal(checkMaterial('a.pdf', B('<!DOCTYPE html>')).reason, 'html');
assert.equal(checkMaterial('09.html', B('<!DOCTYPE html>')).reason, 'html', 'HTML 페이지는 수업자료로 저장하지 않음');
assert.equal(checkMaterial('a.pdf', Buffer.alloc(0)).reason, 'empty');
console.log('PASS: 수업자료 내용 검사 — PDF·Office·HWP·이미지 형식 확인, HTML 오류 페이지·빈 파일·다른 형식 거부');
