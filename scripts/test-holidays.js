// 공휴일 계산 점검(holidays.js)
const assert = require('node:assert/strict'); const H = require('../holidays');
const subs = (y) => { const out = []; for (let d = Date.UTC(y, 0, 1); d < Date.UTC(y + 1, 0, 1); d += 864e5) { const s = new Date(d).toISOString().slice(0, 10); if (H.name(s) === '대체공휴일') out.push(s.slice(5)); } return out; };
assert.deepEqual(subs(2025), ['03-03', '05-06', '10-08']);
assert.deepEqual(subs(2026), ['03-02', '05-25', '08-17', '10-05']);
assert.deepEqual(subs(2027), ['02-09', '05-03', '07-19', '08-16', '10-04', '10-11', '12-27']);   // 월력요항: 대체공휴일 7일
assert.deepEqual(subs(2028), ['10-05']); assert.deepEqual(subs(2029), ['05-07', '05-21', '09-24']); assert.deepEqual(subs(2030), ['02-05', '05-06']);
assert.equal(H.name('2026-09-25'), '추석'); assert.equal(H.name('2028-01-26'), '설날'); assert.equal(H.name('2028-10-03'), '개천절·추석');
assert.equal(H.name('2025-05-01'), null); assert.equal(H.name('2026-05-01'), '노동절'); assert.equal(H.name('2026-07-17'), '제헌절'); assert.equal(H.name('2026-10-12'), null); assert.equal(H.name(''), null);
// 음력 날짜 표가 달력 계산(dangi)과 같은지
const f = new Intl.DateTimeFormat('en-u-ca-dangi', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
if (f.resolvedOptions().calendar === 'dangi') for (let d = Date.UTC(2025, 0, 1); d < Date.UTC(2031, 0, 1); d += 864e5) {
  const want = { '1/1': '설날', '4/8': '부처님오신날', '8/15': '추석' }[f.format(d)]; if (want) assert.ok((H.name(new Date(d).toISOString().slice(0, 10)) || '').includes(want), new Date(d).toISOString());
}
console.log('PASS: 공휴일 — 설날·추석·부처님오신날(2025~2030), 대체공휴일 규칙, 노동절·제헌절(2026년부터)');
