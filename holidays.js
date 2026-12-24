// 한국 공휴일(순수 계산, node 테스트: scripts/test-holidays.js). 달력 표시·수업 알림·자동 출석이 함께 쓴다.
// 음력 명절은 표(2030년까지), 대체공휴일은 규칙으로 계산한다. 임시공휴일·선거일은 정해지면 EXTRA에 더한다.
(function (root) {
  // [월-일, 이름, 대체공휴일 적용, 시작 연도]. 신정·현충일은 대체공휴일이 없다. 노동절·제헌절은 2026년부터 공휴일
  const FIXED = [['01-01', '신정', false], ['03-01', '삼일절', true], ['05-01', '노동절', true, 2026], ['05-05', '어린이날', true], ['06-06', '현충일', false],
    ['07-17', '제헌절', true, 2026], ['08-15', '광복절', true], ['10-03', '개천절', true], ['10-09', '한글날', true], ['12-25', '크리스마스', true]];
  // 연도: [설날 당일, 부처님오신날, 추석 당일]
  const LUNAR = { 2025: ['01-29', '05-05', '10-06'], 2026: ['02-17', '05-24', '09-25'], 2027: ['02-07', '05-13', '09-15'],
    2028: ['01-27', '05-02', '10-03'], 2029: ['02-13', '05-20', '09-22'], 2030: ['02-03', '05-09', '09-12'] };
  const EXTRA = { '2025-01-27': '임시공휴일', '2025-06-03': '대통령선거일', '2026-06-03': '지방선거일' };
  const add = (ds, n) => { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = (ds) => new Date(ds + 'T00:00:00Z').getUTCDay();
  const cache = {};
  function year(y) {
    if (cache[y]) return cache[y];
    const map = {}, days = [];   // days: { ds, name, sub: 'any'(토·일·겹침) | 'sun'(일·겹침) | '' }
    for (const [md, name, sub, from] of FIXED) if (!from || y >= from) days.push({ ds: `${y}-${md}`, name, sub: sub ? 'any' : '' });
    const l = LUNAR[y];
    if (l) {
      for (const [md, name] of [[l[0], '설날'], [l[2], '추석']]) for (const n of [-1, 0, 1]) days.push({ ds: add(`${y}-${md}`, n), name, sub: 'sun' });
      days.push({ ds: `${y}-${l[1]}`, name: '부처님오신날', sub: 'any' });
    }
    days.sort((a, b) => (a.ds < b.ds ? -1 : a.ds > b.ds ? 1 : 0));
    const need = [];
    for (const d of days) {
      const w = dow(d.ds), overlap = !!map[d.ds];
      if (overlap) { map[d.ds] += '·' + d.name; need.push(d.ds); continue; }   // 두 공휴일이 겹친 날
      map[d.ds] = d.name;
      if ((d.sub === 'any' && (w === 0 || w === 6)) || (d.sub === 'sun' && w === 0)) need.push(d.ds);
    }
    for (const [ds, name] of Object.entries(EXTRA)) if (ds.startsWith(y + '-') && !map[ds]) map[ds] = name;
    for (const ds of need) { let n = add(ds, 1); while (map[n] || dow(n) === 0) n = add(n, 1); map[n] = '대체공휴일'; }
    return (cache[y] = map);
  }
  const name = (ds) => (/^\d{4}-\d{2}-\d{2}$/.test(ds || '') && year(Number(ds.slice(0, 4)))[ds]) || null;
  const api = { name };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Holidays = api;
})(typeof window !== 'undefined' ? window : globalThis);
