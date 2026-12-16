// 숨은 LMS 창(show:false)은 모두 disableDialogs — LMS 페이지 alert가 사용자 화면에 뜨면 안 된다
// (예: 비교과 강좌의 강의계획서를 읽을 때 "강의 계획서를 열람 할 수 없는 강좌입니다." 창이 계속 뜨던 문제)
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'lms.js'), 'utf8').replace(/\r\n/g, '\n');
const wins = [...src.matchAll(/new BrowserWindow\(\{([\s\S]*?)\}\)/g)].map((m) => m[1]).filter((b) => /show:\s*false/.test(b));
assert.ok(wins.length >= 5, '숨은 창을 찾지 못함: ' + wins.length);
wins.forEach((b, i) => assert.ok(/disableDialogs:\s*true/.test(b), `숨은 창 ${i + 1}에 disableDialogs 없음`));
console.log(`PASS: 숨은 LMS 창 ${wins.length}개 모두 페이지 알림창(alert) 막음`);
