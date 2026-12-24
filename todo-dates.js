// 할 일 날짜 규칙(순수 계산, node 테스트: scripts/test-todo-dates.js). 날짜는 모두 'YYYY-MM-DD'
(function (root) {
  const add = (ds, n) => { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const diff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  // 반복의 기준 날짜: 이월되거나 미뤄져도 원래 정한 날짜(요일)를 지킨다
  const anchor = (t, today) => t.repeatDue || t.origDue || t.due || today;
  // 다음 회차: 기준 날짜에서 7일(매일은 1일)씩, 오늘보다 뒤인 첫 날
  function nextRepeat(t, today) {
    const step = t.repeat === 'weekly' ? 7 : 1;
    let d = add(anchor(t, today), step);
    if (d <= today) d = add(d, step * (Math.floor(diff(d, today) / step) + 1));
    return d;
  }
  // 마감 알림: 'today'(당일) | 'late'(하루 지남, 한 번) | null. 이월된 할 일은 원래 마감일로 센다
  function remind(it, today) {
    const due = it.origDue || it.due; if (!due) return null;
    const n = diff(due, today);
    return n === 0 ? 'today' : n === 1 ? 'late' : null;
  }
  // 일주일 동안 손대지 않은 [공지] 할 일인지. 별표·미루기·하위 항목이 있거나 한 번 되돌린 것은 남긴다
  const NOTICE_DAYS = 7;
  function staleNotice(t, today, dayOf) {
    if (!t.noticeId || t.done || t.skipped || t.autoSkipped || t.starred || t.deferCount || (t.subs || []).length || !t.createdAt) return false;
    return diff(dayOf(t.createdAt), today) >= NOTICE_DAYS;
  }
  const api = { anchor, nextRepeat, remind, staleNotice, NOTICE_DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TodoDates = api;
})(typeof window !== 'undefined' ? window : globalThis);
