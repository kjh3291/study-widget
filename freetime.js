// 공강 매칭(계산 + 화면용 값 묶음 — 화면은 GPT 디자인 후 붙인다).
// 시간표 형식(timetableFull · /profiles의 timetable): [{ name, times: [{ day: 0(월)~6(일), start, end }] }], start/end는 5분 단위.
// 서버는 바꾸지 않는다: '시간표 공개'를 켠 회원의 시간표를 /profiles로 받아 앱에서 계산한다.
(function () {
const DAYS = '월화수목금토일';
const DEFAULTS = { days: [0, 1, 2, 3, 4], from: 9 * 60, to: 18 * 60, minLen: 30 };
const opt = (o) => ({ ...DEFAULTS, ...(o || {}) });
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// 요일별 수업 시간(분)을 겹친 것끼리 합쳐 정렬
function busyByDay(timetable) {
  const by = {};
  for (const c of timetable || []) for (const t of (c && c.times) || []) {
    const d = Number(t.day), s = Number(t.start) * 5, e = Number(t.end) * 5;
    if (!Number.isInteger(d) || d < 0 || d > 6 || !(e > s)) continue;
    (by[d] = by[d] || []).push([s, e]);
  }
  for (const d of Object.keys(by)) {
    const arr = by[d].sort((a, b) => a[0] - b[0]), out = [];
    for (const iv of arr) { const last = out[out.length - 1]; if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]); else out.push([...iv]); }
    by[d] = out;
  }
  return by;
}
const hasClasses = (timetable) => Object.keys(busyByDay(timetable)).length > 0;

// 공강: 정한 시간대(기본 평일 9~18시) 안에서 수업이 없는 30분 이상 구간. 수업이 없는 요일은 하루 전체가 공강.
function freeBlocks(timetable, o) {
  const p = opt(o), busy = busyByDay(timetable), out = [];
  for (const d of p.days) {
    let cur = p.from;
    for (const [s, e] of busy[d] || []) {
      if (e <= p.from || s >= p.to) continue;
      if (s - cur >= p.minLen) out.push({ day: d, start: cur, end: Math.min(s, p.to) });
      cur = Math.max(cur, e);
    }
    if (p.to - cur >= p.minLen) out.push({ day: d, start: cur, end: p.to });
  }
  return out;
}
// 두 공강 목록의 겹치는 부분(최소 길이 이상만)
function intersect(a, b, minLen = DEFAULTS.minLen) {
  const out = [];
  for (const x of a) for (const y of b) {
    if (x.day !== y.day) continue;
    const s = Math.max(x.start, y.start), e = Math.min(x.end, y.end);
    if (e - s >= minLen) out.push({ day: x.day, start: s, end: e });
  }
  return out.sort((p, q) => p.day - q.day || p.start - q.start);
}
const total = (blocks) => blocks.reduce((a, b) => a + (b.end - b.start), 0);
// 여러 명이 모두 비는 시간(스터디 시간 잡기)
function commonFree(timetables, o) {
  const p = opt(o);
  if (!timetables || !timetables.length) return [];
  return timetables.slice(1).reduce((acc, tt) => intersect(acc, freeBlocks(tt, p), p.minLen), freeBlocks(timetables[0], p));
}

// 나와 공강이 겹치는 회원: 겹치는 시간이 긴 순. 시간표를 공개하지 않았거나 비어 있는 회원은 뺀다.
function matchMembers(myTimetable, members, o) {
  const p = opt(o);
  if (!hasClasses(myTimetable)) return { ok: false, reason: 'no-my-timetable', matches: [] };
  const mine = freeBlocks(myTimetable, p);
  const matches = (members || [])
    .filter((m) => m && Array.isArray(m.timetable) && hasClasses(m.timetable))
    .map((m) => { const blocks = intersect(mine, freeBlocks(m.timetable, p), p.minLen); return { id: m.id, name: m.name, blocks, totalMin: total(blocks), longest: blocks.reduce((a, b) => Math.max(a, b.end - b.start), 0) }; })
    .filter((m) => m.blocks.length)
    .sort((a, b) => b.totalMin - a.totalMin || String(a.name).localeCompare(String(b.name)));
  return { ok: true, matches, myFree: mine };
}

// 지금(한국 시간) 공강인지: 정한 시간대 안이고 수업 중이 아니면 { free:true, until: 다음 수업 시작 또는 시간대 끝(분) }
function kstNow(now = Date.now()) { const d = new Date(now + 9 * 3600e3); return { day: (d.getUTCDay() + 6) % 7, min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
function freeNow(timetable, now, o) {
  const p = opt(o), { day, min } = kstNow(now);
  if (!p.days.includes(day) || min < p.from || min >= p.to) return { free: false, reason: 'off-hours' };
  const busy = busyByDay(timetable)[day] || [];
  if (busy.some(([s, e]) => min >= s && min < e)) return { free: false, reason: 'in-class' };
  const next = busy.find(([s]) => s > min);
  return { free: true, until: next ? Math.min(next[0], p.to) : p.to };
}
// 지금 공강인 회원(시간표를 공개하고 수업이 있는 사람만), 오래 비는 순
function freeNowMembers(members, now, o) {
  return (members || []).filter((m) => m && Array.isArray(m.timetable) && hasClasses(m.timetable))
    .map((m) => ({ id: m.id, name: m.name, ...freeNow(m.timetable, now, o) }))
    .filter((m) => m.free).sort((a, b) => b.until - a.until);
}

// 수업 시작 알림: 지금(한국 시간)부터 leadMin분 안에 시작하는 수업. key는 하루 한 번만 알리기 위한 표시.
// semesterStart('YYYY-MM-DD')가 있으면 개강일부터 16주(시험 포함) 안에서만 — 방학에는 알리지 않는다.
function upcomingClasses(timetable, now = Date.now(), leadMin = 10, semesterStart = '') {
  if (semesterStart && /^\d{4}-\d{2}-\d{2}$/.test(semesterStart)) {
    const s = Date.parse(semesterStart + 'T00:00:00+09:00');
    if (now < s || now > s + 16 * 7 * 86400e3) return [];
  }
  const { day, min } = kstNow(now), date = new Date(now + 9 * 3600e3).toISOString().slice(0, 10), out = [];
  for (const c of timetable || []) for (const t of (c && c.times) || []) {
    const start = Number(t.start) * 5;
    if (Number(t.day) !== day || !(start - min > 0 && start - min <= leadMin)) continue;
    out.push({ name: c.name, place: t.place || '', start, inMin: start - min, key: `cls:${date}:${day}:${start}:${c.name}` });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------- 화면용 묶음(디자인 이식 때 그대로 쓴다) ----------
const hoursText = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h}시간${m ? ' ' + m + '분' : ''}` : `${m}분`; };
const weekText = (min) => '주 ' + hoursText(min);              // "주 7시간 30분"
const untilText = (min) => '~' + hm(min) + '까지';             // "~15:00까지"
const proposeText = (b) => label(b) + ' 어때요?';               // 채팅 제안 글

// 기준 설정 확인: 잘못된 값은 기본값으로
function sanitizePrefs(o) {
  const p = { ...DEFAULTS }, x = o || {};
  if (Array.isArray(x.days)) { const d = [...new Set(x.days.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort(); if (d.length) p.days = d; }
  const okMin = (v) => Number.isInteger(v) && v >= 0 && v <= 24 * 60 && v % 5 === 0;
  if (okMin(x.from) && okMin(x.to) && x.to - x.from >= 60) { p.from = x.from; p.to = x.to; }
  if ([30, 60, 90, 120].includes(x.minLen)) p.minLen = x.minLen;
  return p;
}
const isDefault = (o) => JSON.stringify(sanitizePrefs(o)) === JSON.stringify(DEFAULTS);

// 공강 화면 한 장에 필요한 값. members = /profiles의 members, meId = 내 id, meShared = 내 '시간표 공개' 설정
// 결과 state: 'no-my-timetable' | 'no-public'(공개 회원 없음) | 'no-match'(겹치는 공강 없음) | 'ok'
// 남의 과목 이름은 결과에 넣지 않는다(공강·겹치는 시간만).
function buildView({ myTimetable, members, meId, meShared, prefs, now } = {}) {
  const p = sanitizePrefs(prefs);
  const others = (members || []).filter((m) => m && m.id !== meId);
  const pub = others.filter((m) => Array.isArray(m.timetable) && hasClasses(m.timetable));
  const info = (m) => ({ id: m.id, name: m.nickname || m.name, avatar: m.avatar || null, online: !!m.online });
  const byId = new Map(pub.map((m) => [m.id, m]));
  const freeNowList = freeNowMembers(pub, now, p).map((x) => ({ ...info(byId.get(x.id)), until: x.until, untilText: untilText(x.until) }));
  const base = { prefs: p, customPrefs: !isDefault(p), meShared: !!meShared, publicCount: pub.length, freeNow: freeNowList, matches: [], myFree: [] };
  if (!hasClasses(myTimetable)) return { ...base, state: 'no-my-timetable' };
  if (!pub.length) return { ...base, state: 'no-public' };
  const r = matchMembers(myTimetable, pub, p);
  const matches = r.matches.map((x) => {
    const longest = x.blocks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
    return { ...info(byId.get(x.id)), blocks: x.blocks, totalMin: x.totalMin, totalText: weekText(x.totalMin), longest, longestText: label(longest),
      byDay: p.days.map((d) => ({ day: d, name: DAYS[d], blocks: x.blocks.filter((b) => b.day === d).map((b) => ({ ...b, text: hm(b.start) + '–' + hm(b.end) })) })) };
  });
  return { ...base, state: matches.length ? 'ok' : 'no-match', matches, myFree: r.myFree };
}

// 여러 명 고른 공통 공강(나 포함). ids에 해당하는 공개 시간표만 쓴다.
function groupFree(myTimetable, members, ids, prefs) {
  const p = sanitizePrefs(prefs), set = new Set(ids || []);
  const tts = (members || []).filter((m) => set.has(m.id) && Array.isArray(m.timetable) && hasClasses(m.timetable)).map((m) => m.timetable);
  if (!hasClasses(myTimetable) || !tts.length) return [];
  return commonFree([myTimetable, ...tts], p).map((b) => ({ ...b, text: label(b), lenText: hoursText(b.end - b.start), propose: proposeText(b) }));
}

const label = (b) => `${DAYS[b.day]} ${hm(b.start)}–${hm(b.end)}`;
const api = { DEFAULTS, busyByDay, hasClasses, freeBlocks, intersect, commonFree, matchMembers, freeNow, freeNowMembers, upcomingClasses, label, hm, hoursText, weekText, untilText, proposeText, sanitizePrefs, isDefault, buildView, groupFree };
if (typeof module !== 'undefined') module.exports = api;
if (typeof window !== 'undefined') window.FreeTime = api;
})();
