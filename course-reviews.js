// 동아리 강의평(앱 쪽 계산·요청). 화면은 GPT 디자인 후 붙인다.
// 서버: GET /reviews/courses?q= · GET /reviews/course?name=&professor= · PUT /reviews · GET /me/reviews · DELETE /reviews/:id
// 목록에는 작성자가 나오지 않는다(익명 표시). 내 글만 mine:true.
(function () {
const LABELS = {
  difficulty: ['쉬움', '보통', '어려움'],
  workload: ['적음', '보통', '많음'],
  grading: ['후함', '보통', '깐깐함'],
};
const BODY_MIN = 10, BODY_MAX = 1000;

// 서버와 같은 규칙(server/src/reviews.js courseKey): 띄어쓰기·분반 표시를 빼고 비교
function courseKey(name) {
  return String(name || '').normalize('NFC').toLowerCase()
    .replace(/[([]\s*\d{1,3}\s*(분반)?\s*[)\]]/g, '').replace(/\d{1,3}\s*분반/g, '')
    .replace(/[\s·.\-_/]+/g, '').slice(0, 100);
}

// 평균(1~3)을 말로: 1.4 → '쉬움', 2.0 → '보통', 2.7 → '어려움'
function labelOf(field, avg) {
  const l = LABELS[field]; if (!l || avg == null || !Number.isFinite(Number(avg))) return '';
  return l[Math.min(2, Math.max(0, Math.round(Number(avg)) - 1))];
}
const stars = (r) => { const n = Math.round(Number(r) || 0); return '★'.repeat(n) + '☆'.repeat(5 - n); };

// 강의평을 쓸 수 있는 과목: 학점 계산기에 있는 과목(학기 포함) + 지금 시간표(교수 이름). 이미 쓴 과목은 reviewed:true.
// grades = state.grades, timetable = state.timetableFull, mine = GET /me/reviews의 reviews, curTerm = Gpa.currentTerm()
function reviewTargets(grades, timetable, mine, curTerm) {
  const profBy = new Map();
  for (const c of timetable || []) if (c && c.name) profBy.set(courseKey(c.name), String(c.professor || '').trim());
  const done = new Set((mine || []).map((r) => courseKey(r.course)));
  const out = new Map();
  const add = (name, term) => {
    const k = courseKey(name); if (!k || out.has(k)) return;
    out.set(k, { course: String(name).trim(), professor: profBy.get(k) || '', term, reviewed: done.has(k) });
  };
  const terms = Object.keys((grades && grades.terms) || {}).sort().reverse();
  for (const t of terms) for (const c of grades.terms[t] || []) add(c.name, t);
  if (curTerm) for (const c of timetable || []) if (c && c.name) add(c.name, curTerm);
  // 아직 안 쓴 것 먼저, 그다음 최근 학기 순
  return [...out.values()].sort((a, b) => (a.reviewed - b.reviewed) || String(b.term).localeCompare(String(a.term)));
}

// 입력 확인: 문제가 있으면 사용자에게 보일 문장, 없으면 ''
function validate(f) {
  if (!courseKey(f && f.course)) return '과목을 골라 주세요.';
  if (!/^\d{4}-(1|2|S|W)$/.test(String(f.term || ''))) return '들은 학기를 골라 주세요.';
  if (!(f.rating >= 1 && f.rating <= 5)) return '별점을 골라 주세요.';
  for (const k of ['difficulty', 'workload', 'grading']) if (!(f[k] >= 1 && f[k] <= 3)) return { difficulty: '난이도를', workload: '과제량을', grading: '학점을' }[k] + ' 골라 주세요.';
  const n = String(f.body || '').trim().length;
  if (n < BODY_MIN) return `내용을 ${BODY_MIN}자 이상 써 주세요.`;
  if (n > BODY_MAX) return `내용은 ${BODY_MAX}자까지 쓸 수 있어요.`;
  return '';
}

// 서버 요청(토큰은 main이 붙인다). 결과는 { ok, ...서버 응답 } 또는 { ok:false, error }
const call = (m, p, b) => window.api.communityCall(m, p, b);
// main은 주소에 영문·숫자·%만 허용하므로 괄호 등도 %로 바꾼다
const enc = (v) => encodeURIComponent(v).replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const q = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + '=' + enc(v)).join('&');
const remote = {
  courses: (search = '') => call('GET', '/reviews/courses' + (search ? '?' + q({ q: search }) : '')),
  course: (name, professor = '') => call('GET', '/reviews/course?' + q({ name, professor })),
  save: (f) => { const err = validate(f); return err ? Promise.resolve({ ok: false, error: err }) : call('PUT', '/reviews', f); },
  mine: () => call('GET', '/me/reviews'),
  remove: (id) => call('DELETE', '/reviews/' + Number(id)),
};

const api = { LABELS, query: q, BODY_MIN, BODY_MAX, courseKey, labelOf, stars, reviewTargets, validate, remote };
if (typeof module !== 'undefined') module.exports = api;
if (typeof window !== 'undefined') window.CourseReviews = api;
})();
