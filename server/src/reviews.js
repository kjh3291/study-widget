// 동아리 강의평: 회원이 들은 과목에 별점·난이도·과제량·학점 후하기·한 줄~긴 글을 남긴다.
// - 익명: 목록에는 작성자를 내보내지 않는다(내 글만 mine:true). DB에는 수정·삭제·탈퇴 정리를 위해 user_id를 둔다.
// - 한 사람이 같은 과목·교수에 한 개만(다시 쓰면 고침). 탈퇴 계정이 완전히 지워지면 함께 지워진다(CASCADE).
// - 운영진은 부적절한 글을 지울 수 있다(누가 썼는지는 보이지 않음).
import { pool } from './db.js';
import { authenticate, RANK } from './auth.js';

const BODY_MIN = 10, BODY_MAX = 1000;
const TERM_RE = /^\d{4}-(1|2|S|W)$/;

// 과목 이름 정리: 띄어쓰기·분반 표시('(01)', '[02분반]', '01분반')를 빼고 비교한다. "자료 구조(01)" = "자료구조"
export function courseKey(name) {
  return String(name || '').normalize('NFC').toLowerCase()
    .replace(/[([]\s*\d{1,3}\s*(분반)?\s*[)\]]/g, '').replace(/\d{1,3}\s*분반/g, '')
    .replace(/[\s·.\-_/]+/g, '').slice(0, 100);
}
export const profKey = (p) => String(p || '').normalize('NFC').replace(/\s+/g, '').replace(/교수(님)?$/, '').slice(0, 40);
const cleanName = (s, max) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max);
const score = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : 0; };

const row = (r, me) => ({
  id: r.id, course: r.course_name, professor: r.professor, term: r.term,
  rating: r.rating, difficulty: r.difficulty, workload: r.workload, grading: r.grading,
  body: r.body, createdAt: r.created_at, updatedAt: r.updated_at, mine: r.user_id === me,
});
const avg = (n) => (n == null ? null : Math.round(Number(n) * 10) / 10);
const summaryOf = (s) => ({
  count: s.count, rating: avg(s.rating), difficulty: avg(s.difficulty), workload: avg(s.workload), grading: avg(s.grading),
});

const hits = new Map();
const tooMany = (uid) => { const now = Date.now(), l = (hits.get(uid) || []).filter(t => now - t < 3600e3); l.push(now); hits.set(uid, l); return l.length > 20; };

export function registerReviews(app) {
  // 과목 목록(검색): 강의평이 있는 과목, 최근 글 순. q가 있으면 이름에 포함되는 과목만.
  app.get('/reviews/courses', { preHandler: authenticate }, async (req) => {
    const q = courseKey(req.query.q);
    const { rows } = await pool.query(`SELECT course_key, (array_agg(course_name ORDER BY updated_at DESC))[1] AS name,
        array_agg(DISTINCT professor) FILTER (WHERE professor <> '') AS professors,
        count(*)::int AS count, avg(rating) AS rating, max(updated_at) AS last
      FROM course_reviews WHERE ($1 = '' OR strpos(course_key, $1) > 0)
      GROUP BY course_key ORDER BY last DESC LIMIT 100`, [q]);
    return { courses: rows.map(r => ({ key: r.course_key, name: r.name, professors: r.professors || [], count: r.count, rating: avg(r.rating), updatedAt: r.last })) };
  });

  // 한 과목의 강의평. professor를 주면 그 교수 것만(요약도 그 기준).
  app.get('/reviews/course', { preHandler: authenticate }, async (req, reply) => {
    const key = courseKey(req.query.name), pk = profKey(req.query.professor);
    if (!key) return reply.code(400).send({ error: 'bad_course' });
    const args = pk ? [key, pk] : [key];
    const where = `course_key = $1${pk ? ' AND professor_key = $2' : ''}`;
    const { rows } = await pool.query(`SELECT * FROM course_reviews WHERE ${where} ORDER BY updated_at DESC LIMIT 200`, args);
    const { rows: [s] } = await pool.query(`SELECT count(*)::int AS count, avg(rating) AS rating, avg(difficulty) AS difficulty,
      avg(workload) AS workload, avg(grading) AS grading FROM course_reviews WHERE ${where}`, args);
    const { rows: profs } = await pool.query(`SELECT (array_agg(professor ORDER BY updated_at DESC))[1] AS professor, count(*)::int AS count
      FROM course_reviews WHERE course_key = $1 AND professor <> '' GROUP BY professor_key ORDER BY count DESC`, [key]);
    return { key, summary: summaryOf(s), professors: profs, reviews: rows.map(r => row(r, req.user.id)) };
  });

  // 강의평 쓰기·고치기(같은 과목·교수면 내 글을 고친다)
  app.put('/reviews', { preHandler: authenticate }, async (req, reply) => {
    const b = req.body || {};
    const name = cleanName(b.course, 100), key = courseKey(name);
    // '김교수님'·'김 교수님'은 '김교수'로 저장(목록에 같은 교수가 두 번 나오지 않게)
    const professor = cleanName(b.professor, 40).replace(/\s*님$/, ''), pk = profKey(professor);
    const term = String(b.term || '');
    const rating = score(b.rating, 5), difficulty = score(b.difficulty, 3), workload = score(b.workload, 3), grading = score(b.grading, 3);
    const body = String(b.body || '').normalize('NFC').trim().slice(0, BODY_MAX);
    if (!key) return reply.code(400).send({ error: 'bad_course' });
    if (!TERM_RE.test(term)) return reply.code(400).send({ error: 'bad_term' });
    if (!rating || !difficulty || !workload || !grading) return reply.code(400).send({ error: 'bad_score' });
    if (body.length < BODY_MIN) return reply.code(400).send({ error: 'too_short', min: BODY_MIN });
    if (tooMany(req.user.id)) return reply.code(429).send({ error: 'too_many' });
    const { rows: [r] } = await pool.query(`INSERT INTO course_reviews
        (user_id, course_key, course_name, professor_key, professor, term, rating, difficulty, workload, grading, body)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT (user_id, course_key, professor_key) DO UPDATE SET course_name = EXCLUDED.course_name, professor = EXCLUDED.professor,
        term = EXCLUDED.term, rating = EXCLUDED.rating, difficulty = EXCLUDED.difficulty, workload = EXCLUDED.workload,
        grading = EXCLUDED.grading, body = EXCLUDED.body, updated_at = now()
      RETURNING *, (xmax = 0) AS created`, [req.user.id, key, name, pk, professor, term, rating, difficulty, workload, grading, body]);
    return { review: row(r, req.user.id), created: r.created };
  });

  app.get('/me/reviews', { preHandler: authenticate }, async (req) => {
    const { rows } = await pool.query('SELECT * FROM course_reviews WHERE user_id = $1 ORDER BY updated_at DESC', [req.user.id]);
    return { reviews: rows.map(r => row(r, req.user.id)) };
  });

  // 지우기: 내 글, 또는 운영진(부적절한 글 정리)
  app.delete('/reviews/:id', { preHandler: authenticate }, async (req, reply) => {
    const id = Number(req.params.id);
    const { rows: [cur] } = await pool.query('SELECT user_id FROM course_reviews WHERE id = $1', [id]);
    if (!cur) return reply.code(404).send({ error: 'not_found' });
    const admin = (RANK[req.user.role] || 0) >= RANK.admin;
    if (cur.user_id !== req.user.id && !admin) return reply.code(403).send({ error: 'not_yours' });
    await pool.query('DELETE FROM course_reviews WHERE id = $1', [id]);
    if (cur.user_id !== req.user.id) req.log.info({ admin: req.user.username, action: 'review-delete', id }, 'admin action');
    return { ok: true };
  });
}
