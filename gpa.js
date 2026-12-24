// 학점 계산기(충북대 4.5 만점). 화면 없이 계산·자료 정리만 — UI는 GPT 디자인 후 붙인다.
// state.grades = { terms: { '2026-2': [{ id, name, credits, grade, creditsFrom: 'lms'|'manual', major }] } }
//  - grade: 'A+','A0','B+','B0','C+','C0','D+','D0','F','P','NP' 또는 ''(아직 입력 안 함)
//  - P/NP는 평점 계산에서 빠지고, P만 취득 학점에 들어간다. F는 평점에는 들어가고 취득 학점에는 안 들어간다.
(function () {
// 화면에서는 다른 스크립트와 전역 이름이 겹치지 않게 감싼다(window.Gpa만 내보냄)
const POINTS = { 'A+': 4.5, A0: 4.0, 'B+': 3.5, B0: 3.0, 'C+': 2.5, C0: 2.0, 'D+': 1.5, D0: 1.0, F: 0 };
const GRADES = [...Object.keys(POINTS), 'P', 'NP'];

function normGrade(g) {
  const s = String(g || '').trim().toUpperCase().replace(/０/g, '0');
  if (/^[ABCD]$/.test(s)) return s + '0';           // 'A' → 'A0'
  if (/^[ABCD]O$/.test(s)) return s[0] + '0';        // 'AO' 오타
  return GRADES.includes(s) ? s : '';
}
function normCredits(c) {
  const n = Number(c);
  return Number.isFinite(n) && n > 0 && n <= 30 ? Math.round(n * 2) / 2 : 0;   // 0.5 단위
}

// 강의계획서(학사시스템 보고서 뷰어) 글에서 학점·이수구분 읽기.
// 뷰어는 글자마다 줄을 나눠 그리므로 줄바꿈을 없애고 읽는다: "이수구분전공필수학점/시수3-3-0강의시간…"
function parseSyllabusInfo(text) {
  const t = String(text || '').normalize('NFC').replace(/[\r\n]+/g, '');
  let credits = 0;
  const m1 = t.match(/학\s*점\s*\/\s*시\s*수\s*(\d+(?:\.\d)?)\s*-\s*\d+(?:\.\d)?\s*-\s*\d+(?:\.\d)?/);
  if (m1) credits = normCredits(m1[1]);
  if (!credits) credits = parseCredits(t);
  const m2 = t.match(/이\s*수\s*구\s*분\s*([가-힣]{2,8}?)(?=학\s*점|교\s*과|강\s*의|$)/);
  const category = m2 ? m2[1] : '';
  return { credits, category, major: /^전공/.test(category) };
}
// 일반 글에서 학점 읽기: "학점 3", "학점: 3.0", "3학점"
function parseCredits(text) {
  const t = String(text || '').normalize('NFC').replace(/\s+/g, ' ');
  const pats = [/학\s*점\s*[:：]?\s*(\d+(?:\.\d)?)(?!\s*-)/, /(\d+(?:\.\d)?)\s*학\s*점/];
  for (const re of pats) { const m = t.match(re); if (m) { const c = normCredits(m[1]); if (c) return c; } }
  return 0;
}

function summarize(list) {
  let pts = 0, gpaCredits = 0, earned = 0, attempted = 0, pending = 0;
  for (const c of list || []) {
    const cr = normCredits(c.credits), g = normGrade(c.grade);
    if (!cr) continue;
    if (!g) { pending += cr; continue; }
    attempted += cr;
    if (g === 'P') { earned += cr; continue; }
    if (g === 'NP') continue;
    pts += POINTS[g] * cr; gpaCredits += cr;
    if (g !== 'F') earned += cr;
  }
  // 평점은 소수 셋째 자리에서 버림(학교 성적표 방식), 표시용은 둘째 자리
  const gpa = gpaCredits ? Math.floor((pts / gpaCredits) * 100) / 100 : null;
  return { gpa, gpaCredits, earned, attempted, pending, points: Math.round(pts * 100) / 100 };
}

// 학기 키 정렬: '2025-1' < '2025-S'(여름) < '2025-2' < '2025-W'(겨울)
const TERM_ORDER = { 1: 1, S: 2, 2: 3, W: 4 };
function termSortKey(k) { const m = /^(\d{4})-(1|2|S|W)$/.exec(k) || []; return m[1] ? Number(m[1]) * 10 + TERM_ORDER[m[2]] : 0; }
function termLabel(k) { const m = /^(\d{4})-(1|2|S|W)$/.exec(k); if (!m) return k; return `${m[1]}년 ${{ 1: '1학기', 2: '2학기', S: '여름학기', W: '겨울학기' }[m[2]]}`; }
// 지금 학기(한국 시간): 3~8월 1학기, 9~12월 2학기, 1~2월은 전년도 2학기(semester.js와 같은 기준. 8월 LMS에는 아직 1학기 강좌가 보인다)
function currentTerm(now = Date.now()) {
  const d = new Date(now + 9 * 3600e3), y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1;
  return mo <= 2 ? `${y - 1}-2` : mo <= 8 ? `${y}-1` : `${y}-2`;
}

function report(grades) {
  const terms = (grades && grades.terms) || {};
  const keys = Object.keys(terms).sort((a, b) => termSortKey(a) - termSortKey(b));
  const byTerm = keys.map((k) => ({ term: k, label: termLabel(k), ...summarize(terms[k]) }));
  const all = keys.flatMap((k) => terms[k] || []);
  const total = summarize(all);
  const major = summarize(all.filter((c) => c.major));
  return { total, major, byTerm };
}

// 뱃지 그림(assets/badges/<등급>.png): A+ A0 B+ B0 C+ C0 D+ D0 F P NP 11종.
// 과목 하나의 성적이면 그 등급 그대로, 평균(숫자)이면 가장 가까운 등급(딱 가운데면 높은 등급. D0(1.0)와 F(0) 사이는 0.5).
const STEPS = [[4.25, 'A+'], [3.75, 'A0'], [3.25, 'B+'], [2.75, 'B0'], [2.25, 'C+'], [1.75, 'C0'], [1.25, 'D+'], [0.5, 'D0']];
function badgeFor(gradeOrGpa) {
  if (typeof gradeOrGpa === 'number') {
    if (!Number.isFinite(gradeOrGpa)) return '';
    const hit = STEPS.find(([min]) => gradeOrGpa >= min);
    return hit ? hit[1] : 'F';
  }
  return normGrade(gradeOrGpa);
}
const badgeSrc = (badge) => (badge ? `assets/badges/${encodeURIComponent(badge)}.png` : '');

// LMS 강좌 목록으로 이번 학기 과목 채우기: 이미 있는 과목(이름 같음)은 성적·직접 고친 학점을 그대로 두고, 새 과목만 추가.
// infoByName: { 과목명: { credits, major } } (LMS 강의계획서에서 읽은 값). 학점을 못 읽은 과목(비교과 강좌 등)은 넣지 않는다.
// 직접 고친 학점·전공 여부(creditsFrom:'manual')는 덮어쓰지 않는다.
function syncTermCourses(grades, term, courseNames, infoByName = {}) {
  const g = { terms: { ...((grades && grades.terms) || {}) } };
  const list = (g.terms[term] || []).map((c) => ({ ...c }));
  // 개강 직후에는 LMS가 아직 지난 학기 강좌를 보여 준다: 목록의 절반 이상이 바로 앞 학기 과목이면 그 과목들은 새 학기에 넣지 않는다
  const [ty, tn] = String(term).split('-'), prev = tn === '1' ? `${ty - 1}-2` : tn === '2' ? `${ty}-1` : '';
  const before = new Set((g.terms[prev] || []).map((c) => c.name)), names = (courseNames || []).map((x) => String(x || '').normalize('NFC').trim()).filter(Boolean);
  const stale = names.filter((x) => before.has(x)).length * 2 >= names.length ? before : new Set();
  const byName = new Map(list.map((c) => [c.name, c]));
  let changed = false;
  for (const raw of courseNames || []) {
    const name = String(raw || '').normalize('NFC').trim();
    if (!name) continue;
    const info = infoByName[name] || {};
    const cr = normCredits(info.credits);
    const cur = byName.get(name);
    if (!cur) {
      if (!cr || stale.has(name)) continue;
      const c = { id: 'g-' + term + '-' + hash(name), name, credits: cr, grade: '', creditsFrom: 'lms', origin: 'lms', major: !!info.major };
      list.push(c); byName.set(name, c); changed = true;
    } else if (cr && cur.creditsFrom !== 'manual' && (cur.credits !== cr || cur.major !== !!info.major)) { cur.credits = cr; cur.major = !!info.major; cur.creditsFrom = 'lms'; changed = true; }
  }
  if (!changed) return { grades: grades || { terms: {} }, changed: false };
  g.terms[term] = list;
  return { grades: g, changed: true };
}
function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h.toString(36); }

const api = { POINTS, GRADES, normGrade, normCredits, parseCredits, parseSyllabusInfo, summarize, report, badgeFor, badgeSrc, currentTerm, termLabel, termSortKey, syncTermCourses };
if (typeof module !== 'undefined') module.exports = api;
if (typeof window !== 'undefined') window.Gpa = api;
})();
