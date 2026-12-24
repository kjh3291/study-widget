const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'];
const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
const PX_PER_HOUR = 52;

const $ = (id) => document.getElementById(id);
// 운영(prod)/실험실(lab) 채널: 실험실은 GitHub 대신 실험실 서버로 동기화한다.
const IS_LAB = new URLSearchParams(location.search).get('channel') === 'lab';
// 서버 모드: 학번 로그인·서버 동기화·파일·커뮤니티. 꺼져 있으면 예전 GitHub 동기화 화면.
const SERVER_MODE = new URLSearchParams(location.search).get('server') === '1';
const SYNC_NAME = SERVER_MODE ? '서버' : 'GitHub';
$(SERVER_MODE ? 'git-box' : 'server-box')?.remove();
if (!SERVER_MODE) $('auth-gate')?.remove();
if (SERVER_MODE) $('server-box').hidden = false;
if (!IS_LAB) document.querySelectorAll('#auth-gate .lab-badge').forEach(e => e.remove()); // 시작 화면 로고의 LAB 표시는 실험실만
if (IS_LAB) $('studeck-folder-label').textContent = '바탕화면\\Studeck-Lab 폴더';
else $('btn-srv-import')?.remove(); // 운영 앱 데이터 가져오기는 실험실 전용

// ---------- 상태 ----------
const state = {
  timetableSource: 'syllabus',
  subjects: [],           // 사용자가 직접 추가한 과목
  timetableSubjects: [],  // 시간표 과목명
  todos: [],              // { id, text, subject|null, due, dueTime?, done, doneAt, createdAt }
  events: [],             // { id, title, start, end, remindDaysBefore }
  lms: null,
  notifyState: { lastSummaryDate: '', firedIds: [], seenNotices: [] },
  lmsAuto: true,
  // UI
  todoDraft: { due: null, subject: null, repeat: null },
  calYear: 0, calMonth: 0,
  selectedDay: null,
  showGeneral: false,
  lmsOpenCourse: {},
  theme: 'dark',
  opacity: 100,
  alwaysOnTop: true,
  focus: { sessions: [] },
  evtDraft: { endDate: null, remind: 3 },  // 일정 추가: 종료일(명시), 미리알림(일)
  pickEndMode: false,
  timer: null,  // { taskText, mode:'focus'|'break', remaining, running, intervalId }
  timetableFull: [],  // 시간표 subjects(name+times) — 강의계획서·직접 입력(출석에도 사용)
  attendance: { semesterStart: '', overrides: {} },  // 주차별 출석
  readIds: [],  // 읽은 공지/과제 id
  grades: { terms: {} },  // 학점 계산기: 학기별 과목·학점·성적(gpa.js) — 학점은 LMS 강의계획서에서 자동, 성적은 직접 입력
  noticeTodo: { off: {}, known: {}, seen: [] },  // 과목별 공지 → 할 일 (off: 안 받을 과목, known: 기준선 잡은 과목, seen: 처리한 공지 id)
  starredLms: [],  // 별표한 LMS 과제 id
  notifyPrefs: { morningHour: 8, deadlineAlerts: true, classAlerts: true },
  expandedTodos: {},  // 서브태스크 펼침 상태 (인메모리)
  todoSearch: '',     // 검색어
  mini: false,        // 미니 모드
  rolloverOverdue: true,  // 지난 미완료 할 일을 오늘로 자동 이월
  lmsDone: {},        // 제출 완료된 LMS 과제 기록 { id: {title, courseName, doneAt} }
  materialsDone: {},  // 다운로드한 수업 자료 { url: {course, title, path, at, sig, checkedAt} }
  assignDone: {},     // 다운로드한 제출 과제 파일 { url: {...} }
  newMaterials: [],   // 최근 받은 자료(확인 전까지 유지) [{course, title, at}]
  autoDownload: true, // 새 수업 자료 자동 다운로드
  subAddOpen: null,   // 하위 항목 입력이 열린 todo id (인메모리)
  matCourses: {},     // 과목별 자료 자동 다운로드 { [courseId]: false } = 제외 (기본 전부 켜짐)
  statsOpenSubj: {},  // 기록 탭 과목별 완료 펼침 상태 (인메모리)
  clockFormat: 'hms', // 헤더 시계 형식 'h' | 'hm' | 'hms'
  focusGoalMin: 120,  // 하루 집중 목표(분) — 집중 화면 링 게이지 기준
};


let currentTab = 'timetable';

const toMin = (v) => v * 5;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function colorFor(name) {
  let h = 0;
  for (let i = 0; i < String(name).length; i++) h = (h * 31 + String(name).charCodeAt(i)) % 360;
  return `hsl(${h}, 55%, 45%)`;
}
function cleanCourse(raw) {
  let s = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  let prev;
  do {
    prev = s;
    s = s.replace(/^(정규|비교과|일반|교양|전공|공통|강좌|과정|학부|대학원|진행\s*중|진행중|완료|예정|신청|수강)\s+/, '');
  } while (s !== prev);
  s = s.replace(/\s*\([^)]*\d[^)]*\).*$/, '').trim();
  return s || String(raw == null ? '' : raw).trim();
}

// ---------- 인라인 SVG 아이콘 ----------
const SVG = (p) => `<svg viewBox="0 0 24 24" class="isvg">${p}</svg>`;
const ICO = {
  sun: SVG('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  arrow: SVG('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  moon: SVG('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  calendar: SVG('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
  inbox: SVG('<path d="M5 5h14l2 7v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/><path d="M3 12h4l2 3h6l2-3h4"/>'),
  pin: SVG('<path d="M9 3h6l-1 6 3 3H7l3-3-1-6zM12 15v6"/>'),
  mega: SVG('<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 8a4 4 0 0 1 0 8"/>'),
  undo: SVG('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  check: SVG('<path d="M20 6 9 17l-5-5"/>'),
  tag: SVG('<path d="M20.6 13.4 12 22l-9-9V3h10z"/><circle cx="7.5" cy="7.5" r="1.6"/>'),
  play: SVG('<path d="M8 5.5v13l10-6.5z"/>'),
  pause: SVG('<path d="M8 5v14M16 5v14"/>'),
  stop: SVG('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>'),
  x: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
  chevD: SVG('<path d="M6 9l6 6 6-6"/>'),
  chevL: SVG('<path d="M15 6l-6 6 6 6"/>'),
  chevR: SVG('<path d="M9 6l6 6-6 6"/>'),
  star: SVG('<path d="M12 3.5l2.7 5.5 6 .9-4.35 4.25 1 6L12 17.3 6.65 20.15l1-6L3.3 9.9l6-.9z"/>'),
  checkbox: SVG('<path d="M9 11l3 3 8-8"/><path d="M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11"/>'),
  clock: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  repeat: SVG('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>'),
  search: SVG('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  edit: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  minimize: SVG('<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>'),
};

// ---------- 토스트 ----------
let toastTimer = null;
function showToast(msg, actionLabel, onAction, ms) {
  const box = $('toast'); if (!box) return;
  box.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="t-msg">${escapeHtml(msg)}</span>` + (actionLabel ? `<span class="t-act">${escapeHtml(actionLabel)}</span>` : '');
  box.appendChild(el);
  if (actionLabel && onAction) el.querySelector('.t-act').onclick = () => { onAction(); hideToast(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms || 5000);
}
function hideToast() { const b = $('toast'); if (b) b.innerHTML = ''; }

// ---------- 상단 요약 바 ----------
function renderSummary() {
  renderOnboarding(); renderSemesterCard();
  const bar = $('summary'); if (!bar) return;
  const today = todayStr();
  const todayCount = activeItems().filter((i) => !i.done && i.due === today).length;
  const up = state.events.map((e) => ({ e, d: daysUntil(e.start) })).filter((x) => x.d !== null && x.d >= 0).sort((a, b) => a.d - b.d)[0];
  let left = `오늘 <b>${todayCount}</b>개 남음`;
  if (up) { const dd = up.d === 0 ? '오늘' : 'D-' + up.d; left += ` <span class="sum-sep">·</span> ${escapeHtml(up.e.title.length > 10 ? up.e.title.slice(0, 10) + '…' : up.e.title)} <b>${dd}</b>`; }
  let right = '';
  const t = state.timer;
  if (t) {
    const task = t.taskText && t.taskText.length > 12 ? t.taskText.slice(0, 12) + '…' : (t.taskText || '집중');
    right = `<span class="tm ${t.running ? '' : 'paused'}"><span class="tm-time">⏱ ${fmtClock(t.elapsed || 0)}</span>`
      + `<span class="tm-task" title="${escapeHtml(t.taskText || '')}">${escapeHtml(task)}</span>`
      + `<button class="tm-btn" data-tm="pause" title="${t.running ? '일시정지' : '계속'}">${t.running ? ICO.pause : ICO.play}</button>`
      + `<button class="tm-btn" data-tm="stop" title="정지">${ICO.stop}</button></span>`;
  } else {
    right = `<button class="tm-start" data-tm="start" title="집중 타이머 시작">${ICO.clock}<span>집중</span></button>`;
  }
  bar.innerHTML = `<div class="sum-left">${left}</div><div class="sum-right">${right}</div>`;
}

// ---------- 헤더 시계 ----------
function updateClock() {
  const el = $('term'); if (!el) return;
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  el.textContent = state.clockFormat === 'h' ? `${hh}시` : state.clockFormat === 'hm' ? `${hh}:${mm}` : `${hh}:${mm}:${ss}`;
}

// ---------- 미니 모드 ----------
function toggleMini() {
  state.mini = !state.mini;
  $('app').classList.toggle('mini', state.mini);
  window.api.setMini(state.mini);
  if (state.mini) renderMini();
}
function renderMini() {
  const today = todayStr();
  const items = activeItems().filter((i) => !i.done && (i.due === today || i.starred || (daysUntil(i.due) !== null && daysUntil(i.due) <= 0))).sort(sortByDue);
  $('mini-list').innerHTML = `<div class="cat-head cat-today"><span class="ico">${ICO.sun}</span>오늘 할 일<span class="cat-count">${items.length}</span></div>`
    + (items.length ? items.map((it) => todoBlock(it, true)).join('') : '<div class="empty-note">오늘 할 일 없음 🎉</div>');
}
// 현재 보이는 할 일 목록(미니/전체)을 다시 그린다
function renderList() { if (state.mini) renderMini(); else renderTodos(); }
// 방금 렌더된 하위 항목 입력칸에 포커스(보이는 목록 기준)
function focusSubAdd() { const box = state.mini ? $('mini-list') : $('todo-list'); const inp = box && box.querySelector('[data-subadd]'); if (inp) inp.focus(); }

// ---------- 집중 타이머 (카운트업 스톱워치) ----------
// 공부 날짜는 새벽 5시 기준(열품타처럼 새벽 공부는 전날로). 서버 랭킹(server/src/focus.js)과 같은 규칙
const FOCUS_DAY_START_HOUR = 5;
function focusDay(t = Date.now()) { return fmtD(new Date(t - FOCUS_DAY_START_HOUR * 3600 * 1000)); }
const sessionSec = (s) => Number(s.seconds) || (s.minutes || 0) * 60;
// 지금 재는 상태를 서버에 알린다(공부 시간 공개한 경우 동아리원에게 '공부 중'으로 보임)
function reportFocus() {
  const t = state.timer;
  window.Community?.focus(t ? { state: t.running ? 'running' : 'paused', subject: t.subject || null, elapsed: t.elapsed || 0 } : { state: 'stopped' });
}
function fmtClock(sec) { const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; }
function startFocus(taskText, subject) {
  stopTimer(true);
  state.timer = { taskText: taskText || '집중', subject: subject || null, elapsed: 0, running: true, intervalId: null, startedAt: Date.now() };
  state.timer.intervalId = setInterval(timerTick, 1000);
  reportFocus();
  enterFocus();  // 전용 전체화면으로 진입
  renderSummary();
}
function timerTick() {
  const t = state.timer; if (!t || !t.running) return;
  t.elapsed = (t.elapsed || 0) + 1;  // 0초부터 올라감
  const fv = $('focus-view');
  if (fv && !fv.classList.contains('hidden')) renderFocus();
  renderSummary();
}
function pauseTimer() { const t = state.timer; if (!t) return; t.running = !t.running; reportFocus(); renderSummary(); }
function stopTimer(silent) {
  const t = state.timer; if (!t) { if (!silent) renderSummary(); return; }
  clearInterval(t.intervalId);
  if ((t.elapsed || 0) >= 60) logFocus(t.taskText, t.subject, t.elapsed, t.startedAt);
  state.timer = null;
  reportFocus();
  exitFocus();
  if (!silent) { renderSummary(); if (currentTab === 'stats') renderStats(); }
}

// ---------- 집중 전용 전체화면 (B 링 · 오늘 누적) ----------
function fmtHMS(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
// 오늘 그 과목(작업)에 쌓은 총 공부시간(초) = 오늘 세션 합 + 진행 중 elapsed
function todayFocusSec(subject) {
  const today = focusDay();
  const key = subject || null;
  let sec = ((state.focus && state.focus.sessions) || [])
    .filter((s) => s.date === today && (s.subject || null) === key)
    .reduce((a, s) => a + sessionSec(s), 0);
  const t = state.timer;
  if (t && (t.subject || null) === key) sec += (t.elapsed || 0);
  return sec;
}
function enterFocus() { const fv = $('focus-view'); if (fv) { fv.classList.remove('hidden'); renderFocus(); } }
function exitFocus() { const fv = $('focus-view'); if (fv) fv.classList.add('hidden'); }
function renderFocus() {
  const fv = $('focus-view'); if (!fv) return;
  const t = state.timer; if (!t) { fv.classList.add('hidden'); return; }
  const subj = t.subject || null;
  const cum = todayFocusSec(subj);
  const goalSec = Math.max(1, (state.focusGoalMin || 120) * 60);
  const frac = Math.max(0, Math.min(1, cum / goalSec));
  const R = 86, C = 2 * Math.PI * R, off = C * (1 - frac);
  const goalMin = state.focusGoalMin || 120;
  const goalLabel = goalMin % 60 === 0 ? `${goalMin / 60}시간` : `${goalMin}분`;
  const cumMin = Math.round(cum / 60);
  fv.innerHTML = `
    <div class="fv-top"><button class="fv-back" id="fv-back">${ICO.chevL}<span>나가기</span></button></div>
    <div class="fv-center">
      <span class="fv-subj">${escapeHtml(subj || '집중')}</span>
      <div class="fv-ring">
        <svg viewBox="0 0 200 200">
          <circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--line2)" stroke-width="8"/>
          <circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--accent)" stroke-width="8" stroke-linecap="round"
            stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 100 100)"/>
        </svg>
        <div class="fv-time-wrap"><div class="fv-time">${fmtHMS(cum)}</div><span class="fv-sub">오늘 누적</span></div>
      </div>
      <span class="fv-task" title="${escapeHtml(t.taskText || '')}">${escapeHtml(t.taskText || '')}</span>
    </div>
    <div class="fv-controls">
      <button class="fv-btn" id="fv-pause" title="${t.running ? '일시정지' : '계속'}">${t.running ? ICO.pause : ICO.play}</button>
      <button class="fv-btn danger" id="fv-stop" title="정지">${ICO.stop}</button>
    </div>
    <div class="fv-foot">오늘 이 과목 <b>${cumMin >= 60 ? `${Math.floor(cumMin / 60)}시간 ${cumMin % 60}분` : `${cumMin}분`}</b> <span class="sum-sep">·</span> 목표 ${goalLabel}</div>`;
}
// 집중 기록은 지우지 않는다. 서버가 한 번에 받는 크기(5MB)를 넘지 않게 아주 많을 때만(하루 10번씩 5년 이상) 가장 오래된 것부터 넘친 만큼 뺀다
const FOCUS_MAX = 20000;
function trimFocusSessions() { const n = state.focus.sessions.length - FOCUS_MAX; if (n > 0) state.focus.sessions = state.focus.sessions.slice(n); }
function logFocus(task, subject, seconds, startedAt) {
  if (!seconds) return;
  // date=시작 시각의 공부 날짜(새벽 5시 기준), seconds=정확한 시간, minutes=예전 버전 호환
  const start = startedAt || Date.now() - seconds * 1000;
  state.focus.sessions.push({ date: focusDay(start), start: new Date(start).toISOString(), seconds: Math.round(seconds), minutes: Math.round(seconds / 60), task: task || '', subject: subject || null });
  trimFocusSessions();
  persist({ focus: state.focus });
  if (currentTab === 'stats') renderStats();
}
// 과목을 골라 (또는 과목 없이) 스톱워치를 시작하는 팝오버
function openTimerStart(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  const mk = (lbl, subj) => { const o = document.createElement('div'); o.className = 'opt'; o.textContent = lbl; o.onclick = () => { closePopover(); startFocus(subj || '집중', subj || null); }; popEl.appendChild(o); };
  mk('과목 없이 집중', null);
  const subs = allSubjects();
  if (subs.length) { const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep); subs.forEach((s) => mk(s, s)); }
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}

// ---------- 저장 ----------
let _saveQueue = null, _unsaved = [], _syncInFlight = null, _editEpoch = 0, _syncStatus = {}, _quitting = false;
function showSyncStatus(status) {
  _syncStatus = { ..._syncStatus, ...status };
  const phase = _unsaved.length ? 'saving' : _syncStatus.phase;
  const labels = { saving: '기기에 저장 중…', pending: '기기 저장됨 · 업로드 대기', syncing: SYNC_NAME + ' 동기화 중…', synced: SYNC_NAME + ' 업로드 완료', conflict: '충돌 확인 필요', error: '동기화 실패 · 다시 시도 필요', idle: '기기에 저장됨' };
  $('sync-label').textContent = labels[phase] || labels.idle;
  $('sync-label').title = _syncStatus.error || (_syncStatus.lastSuccessfulAt ? '최근 ' + SYNC_NAME + ' 동기화: ' + new Date(_syncStatus.lastSuccessfulAt).toLocaleString() + '\n다른 기기는 실행 후 동기화해야 반영됩니다.' : '외부 파일 변경은 1분마다 확인합니다. 지금 동기화로 즉시 확인할 수 있습니다.');
  $('sync-now').disabled = phase === 'syncing';
  $('sync-resolve').hidden = !_syncStatus.conflicts;
  if ($('git-sync-msg')) $('git-sync-msg').textContent = _syncStatus.error || $('sync-label').textContent;
}
function flushSaves() {
  if (_saveQueue) return _saveQueue;
  _saveQueue = Promise.resolve().then(async () => {
    while (_unsaved.length) {
      const entry = _unsaved[0];
      await window.api.saveConfig(entry.patch, entry.conflictBases);
      _unsaved.shift();
    }
  }).finally(() => { _saveQueue = null; });
  return _saveQueue;
}
function persist(patch, conflictBases) {
  _editEpoch++;
  _unsaved.push({ patch: JSON.parse(JSON.stringify(patch)), conflictBases });
  showSyncStatus({ phase: 'saving' });
  const saving = flushSaves();
  saving.then(() => {
    showSyncStatus({ phase: state.syncEnabled ? 'pending' : 'idle', error: '' });
    if (sharedFields.some(key => Object.hasOwn(patch, key))) scheduleGitSync();
  }).catch(error => {
    $('sync-label').textContent = '기기 저장 실패 · 종료하지 마세요';
    $('sync-label').title = error.message;
    $('git-sync-msg').textContent = '기기 저장 실패: ' + error.message;
  });
  return saving;
}
function applySharedState(remote) {
  const patch = sharedSnapshot(remote);
  Object.assign(state, patch);
  applyTheme(); applyClockFormat();
  $('inp-focus-goal').value = state.focusGoalMin / 60;
  $('inp-morning').value = String(state.notifyPrefs.morningHour).padStart(2, '0') + ':00';
  $('inp-deadline').checked = state.notifyPrefs.deadlineAlerts !== false;
  $('inp-classalert').checked = state.notifyPrefs.classAlerts !== false;
  $('inp-rollover').checked = state.rolloverOverdue;
  $('inp-lms-auto').checked = state.lmsAuto;
  $('inp-autodl').checked = state.autoDownload;
  $('inp-opacity').value = state.opacity;
  $('inp-top').checked = state.alwaysOnTop;
  window.api.setOpacity(state.opacity / 100);
  window.api.setAlwaysOnTop(state.alwaysOnTop);
  if (state.timetableFull.length) renderTimetable(state.timetableFull);
  else showTimetableState('empty');
  renderSummary(); rerenderTodoAreas(); updateLmsBadge();
  if (currentTab === 'schedule') renderCalendar();
  if (currentTab === 'stats') renderStats();
  if (currentTab === 'attend') renderAttendance();
  if (currentTab === 'lms') renderLms();
}
function initSync(resolution) {
  if (_syncInFlight) return _syncInFlight;
  _syncInFlight = (async () => {
    await flushSaves();
    const st = await window.api.gitSyncStatus();
    state.syncEnabled = !!st?.enabled;
    if (!state.syncEnabled) { showSyncStatus({ phase: 'idle', conflicts: null, error: '' }); return { ok: false, error: '동기화 연결 설정이 필요합니다.' }; }
    const baseline = JSON.parse(JSON.stringify(sharedSnapshot(state))), epoch = _editEpoch;
    showSyncStatus({ phase: 'syncing', error: '', conflicts: null });
    const result = await window.api.gitSync(resolution);
    if (!result?.ok) { showSyncStatus({ phase: result?.conflicts ? 'conflict' : 'error', error: result?.error || '동기화 실패', conflicts: result?.conflicts || null }); return result; }
    state.syncReady = true;
    if (result.snapshot) {
      if (epoch === _editEpoch) applySharedState(result.snapshot);
      else {
        // Edits made while the network was busy stay visible and are merged with incoming changes.
        const merged = window.SyncModel.mergeShared(baseline, sharedSnapshot(state), result.snapshot);
        applySharedState(merged.data);
        const patch = {}, conflictBases = {};
        for (const key of sharedFields) if (!window.SyncModel.equal(merged.data[key], result.snapshot[key])) patch[key] = merged.data[key];
        for (const conflict of merged.conflicts) conflictBases[conflict.path[0]] = window.SyncModel.version(baseline[conflict.path[0]]);
        if (Object.keys(patch).length) await persist(patch, conflictBases);
        result.pending = true;
      }
    }
    showSyncStatus({ ...result.status, phase: result.pending ? 'pending' : 'synced' });
    reportFileSync(result.files);
    if (result.kept) showToast(`다른 기기에서도 고친 항목 ${result.kept}개는 이 기기의 최신 수정으로 맞췄어요 (이전 값은 서버 기록에 보관)`);
    if (result.pending) scheduleGitSync();
    return result;
  })().catch(error => { showSyncStatus({ phase: 'error', error: error.message }); return { ok: false, error: error.message }; })
    .finally(() => { _syncInFlight = null; });
  return _syncInFlight;
}
// Present timetable values in the same weekdays and clock units as the editor.
function syncCompareText(version, field) {
  if (!version.exists) return '삭제됨';
  const value = version.value;
  const clock = n => String(Math.floor(n * 5 / 60)).padStart(2, '0') + ':' + String(n * 5 % 60).padStart(2, '0');
  if (typeof value === 'boolean') return field === 'done' ? (value ? '완료' : '미완료') : (value ? '예' : '아니요');
  if (Array.isArray(value) && field === 'times') return value.map(t => `${'월화수목금토일'[t.day] || '?'} ${clock(t.start)}–${clock(t.end)} · ${t.place || '장소 없음'}`).join('\n') || '수업 시간 없음';
  if (Array.isArray(value) && field === 'timetableFull') return value.map(course => syncCompareText({ exists: true, value: course }, 'course')).join('\n\n') || '시간표 없음';
  if (value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.times)) return `${value.name || '이름 없음'} · ${value.professor || '교수 없음'}\n${syncCompareText({ exists: true, value: value.times }, 'times')}`;
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  return value == null ? '없음' : String(value);
}
function syncCompareRows(item) {
  const local = item.local, remote = item.remote;
  const value = (x, key) => ({ exists: x.exists && Object.hasOwn(x.value || {}, key), value: x.value?.[key] });
  if (local.exists && remote.exists && local.value && remote.value && !Array.isArray(local.value) && !Array.isArray(remote.value) && typeof local.value === 'object' && typeof remote.value === 'object') {
    return [...new Set([...Object.keys(local.value), ...Object.keys(remote.value)])]
      .filter(key => !window.SyncModel.equal(local.value[key], remote.value[key]))
      .map(key => ({ field: key, local: value(local, key), remote: value(remote, key), base: item.base ? value(item.base, key) : null }));
  }
  return [{ field: item.path?.at(-1), local, remote, base: item.base }];
}
function openSyncConflicts() {
  const conflict = _syncStatus.conflicts;
  if (!conflict || document.getElementById('sync-conflicts')) return;
  const ov = document.createElement('div'); ov.id = 'sync-conflicts';
  ov.style.cssText = 'position:absolute;inset:0;z-index:40;background:var(--bg);padding:16px;overflow:auto;font-size:12px;';
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', '동기화 충돌 확인');
  const names = { todos: '할 일', events: '일정', focus: '집중 기록', attendance: '출석', readIds: '읽은 공지', starredLms: '중요 과제', lmsDone: '완료 과제', subjects: '과목', identifier: '시간표 공유 링크', timetableFull: '시간표', timetableSource: '시간표 입력 방식', newMaterials: '새 자료', notifyState: '알림 기록', notifyPrefs: '알림 설정', theme: '테마', clockFormat: '시계 표시', focusGoalMin: '집중 목표', focusDayStart: '집중 날짜 기준', rolloverOverdue: '지난 할 일 이월', lmsAuto: 'LMS 자동 갱신', autoDownload: '자료 자동 다운로드', matCourses: '자료 수집 과목', noticeTodo: '공지 할 일 과목', grades: '학점 계산기', currentTerm: '지금 학기', semesterArchive: '지난 학기 기록', opacity: '투명도', alwaysOnTop: '항상 위에 표시', text: '내용', title: '제목', done: '완료 여부', due: '마감일', dueTime: '마감 시간', subject: '과목', starred: '중요 표시', repeat: '반복', subs: '세부 할 일', start: '시작', end: '종료', sessions: '공부 기록', minutes: '공부 시간', morningHour: '아침 알림 시간', deadlineAlerts: '마감 알림', professor: '교수', times: '수업 시간', place: '강의실', name: '이름' };
  const text = syncCompareText;
  ov.innerHTML = '<h2 style="font-size:15px">양쪽 변경 비교</h2><p>선택하기 전에는 자동으로 덮어쓰지 않습니다. 파일은 두 버전을 모두 보관할 수도 있습니다.</p>';
  const choices = {};
  for (const item of conflict.items) {
    const row = document.createElement('div'); row.style.cssText = 'padding:12px 0;border-bottom:1px solid var(--line);';
    const label = item.path ? item.path.map(p => {
      if (typeof p !== 'object') return names[p] || '항목';
      const entry = Array.isArray(state[item.path[0]]) ? state[item.path[0]].find(x => p.name ? x.name?.normalize('NFC') === p.name : x.id === p.id) : null;
      return p.name || entry?.name || entry?.text || entry?.title || item.local.value?.name || item.remote.value?.name || item.local.value?.text || item.remote.value?.text || '수정 항목';
    }).join(' / ') : item.file;
    const details = syncCompareRows(item).map(pair => {
      const field = names[pair.field] || (typeof pair.field === 'string' ? pair.field : '내용');
      const before = pair.base ? `<div style="color:var(--muted);margin-top:6px">변경 전: <span style="white-space:pre-wrap">${escapeHtml(text(pair.base, pair.field))}</span></div>` : '';
      return `<div class="sync-difference"><div>${escapeHtml(field)} · ${!pair.local.exists || !pair.remote.exists ? '삭제와 수정 비교' : '값이 다름'}</div>${before}<div style="display:flex;gap:8px;margin:8px 0"><div style="min-width:0;flex:1">이 기기<pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(text(pair.local, pair.field))}</pre></div><div style="min-width:0;flex:1">${SYNC_NAME}에 저장된 내용<pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(text(pair.remote, pair.field))}</pre></div></div></div>`;
    }).join('');
    row.innerHTML = `<b>${escapeHtml(label)}</b>${details}`;
    const select = document.createElement('select'); select.setAttribute('aria-label', label + ' 버전 선택');
    select.innerHTML = '<option value="">사용할 버전 선택</option><option value="local">이 기기 버전</option><option value="remote">' + SYNC_NAME + ' 버전</option>' + (item.both ? '<option value="both">둘 다 보관 (GitHub 사본 추가)</option>' : '');
    select.onchange = () => { choices[item.id] = select.value; }; row.appendChild(select); ov.appendChild(row);
  }
  const message = document.createElement('p'); message.setAttribute('role', 'alert'); ov.appendChild(message);
  const later = document.createElement('button'); later.className = 'btn'; later.textContent = '나중에'; later.onclick = () => ov.remove();
  const apply = document.createElement('button'); apply.className = 'btn primary'; apply.textContent = '선택한 내용으로 동기화';
  apply.onclick = async () => {
    if (conflict.items.some(i => !choices[i.id])) { message.textContent = '모든 항목에서 사용할 버전을 선택해 주세요.'; return; }
    apply.disabled = true;
    const result = await initSync({ kind: conflict.kind, token: conflict.token, choices });
    ov.remove();
    if (!result?.ok) { showToast(result?.error || '동기화 실패'); if (_syncStatus.conflicts) openSyncConflicts(); }
  };
  ov.append(later, apply); $('app').appendChild(ov); later.focus();
}
function askOfflineExit(message) {
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.id = 'sync-exit';
    ov.style.cssText = 'position:absolute;inset:0;z-index:50;background:var(--bg);padding:24px;font-size:13px;';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', '동기화 전 종료');
    ov.innerHTML = `<h2 style="font-size:16px">${SYNC_NAME} 전송이 끝나지 않았습니다</h2><p>${escapeHtml(message)}</p><p>변경 내용은 이 기기에 저장되어 있습니다. 지금 종료하면 다음 실행 때 다시 전송하며, 그전에는 다른 기기에 반영되지 않습니다.</p><button id="exit-stay" class="btn primary">앱으로 돌아가기</button> <button id="exit-offline" class="btn">기기에 보관하고 종료</button>`;
    $('app').appendChild(ov);
    const done = value => { ov.remove(); resolve(value); };
    ov.querySelector('#exit-stay').onclick = () => done(false);
    ov.querySelector('#exit-offline').onclick = () => done(true);
    ov.querySelector('#exit-stay').focus();
  });
}
async function requestQuit(after) {
  if (_quitting) return;
  _quitting = true;
  try {
    await flushSaves();
    const epoch = _editEpoch, st = await window.api.gitSyncStatus();
    if (st.enabled) {
      const result = await initSync();
      await flushSaves();
      if ((!result?.ok || result.pending || epoch !== _editEpoch) && !await askOfflineExit(result?.error || '아직 업로드하지 않은 변경이 있습니다.')) return;
    }
    await flushSaves();
    if (typeof after === 'function') await after(); else window.api.close();
  } catch (error) { showToast('기기에 저장하지 못해 종료를 멈췄습니다: ' + error.message); }
  finally { _quitting = false; }
}
function saveTodos() { persist({ todos: state.todos }); }
function saveEvents() { persist({ events: state.events }); }
function saveSubjects() { persist({ subjects: state.subjects }); }
function saveNotifyState() { persist({ notifyState: state.notifyState }); }

// ---------- 날짜 ----------
function fmtD(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function todayMidnight() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function todayStr() { return fmtD(new Date()); }
function parseDate(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
function addDaysStr(dateStr, n) { const d = parseDate(dateStr) || todayMidnight(); d.setDate(d.getDate() + n); return fmtD(d); }
function daysUntil(dateStr) { const d = parseDate(dateStr); if (!d) return null; return Math.round((d - todayMidnight()) / 86400000); }
function dueDateTime(dateStr, timeStr) {
  const d = parseDate(dateStr); if (!d) return null;
  let hh = 23, mm = 59;
  if (timeStr) { const m = String(timeStr).match(/(\d{1,2}):(\d{2})/); if (m) { hh = +m[1]; mm = +m[2]; } }
  d.setHours(hh, mm, 0, 0); return d;
}
function ddayBadge(dateStr, done, timeStr) {
  const days = daysUntil(dateStr);
  if (done) return { label: '완료', cls: 'done' };
  if (days === null) return null;
  if (days < 0) return { label: `지남 ${-days}일`, cls: 'over' };
  // 실제 마감 시각 기준으로 24시간 미만이면 '시간/분 남음'(날짜상 내일이어도)
  const due = dueDateTime(dateStr, timeStr);
  const ms = due ? due - Date.now() : null;
  if (ms !== null) {
    if (ms <= 0) return { label: '마감 지남', cls: 'over' };
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return { label: `${mins}분 남음`, cls: 'today' };
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) { const rem = mins % 60; return { label: rem ? `${hrs}시간 ${rem}분 남음` : `${hrs}시간 남음`, cls: 'today' }; }
  }
  return { label: `D-${days}`, cls: days <= 3 ? 'soon' : '' };
}
function holidayName(ds) { return window.Holidays ? Holidays.name(ds) : null; }   // 한국 공휴일·대체공휴일(holidays.js)
function dueLabel(dateStr) {
  const d = daysUntil(dateStr);
  if (d === 0) return '오늘';
  if (d === 1) return '내일';
  if (d === 2) return '모레';
  const dt = parseDate(dateStr);
  return dt ? `${dt.getMonth() + 1}/${dt.getDate()}` : '오늘';
}

// ---------- 탭 ----------
function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  ['timetable', 'todos', 'schedule', 'lms', 'stats', 'attend'].forEach((t) => $('view-' + t).classList.toggle('hidden', t !== tab));
  if (tab === 'todos') renderTodos();
  if (tab === 'schedule') {
    // 탭을 떠났다 돌아오면 항상 오늘 날짜로 복귀(이전 선택 날짜/기간 입력 초기화)
    const n = new Date(); state.calYear = n.getFullYear(); state.calMonth = n.getMonth();
    state.selectedDay = todayStr();
    state.evtDraft = { endDate: null, remind: 3 };
    state.pickEndMode = false;
    renderCalendar();
  }
  if (tab === 'lms') renderLms();
  if (tab === 'stats') renderStats();
  if (tab === 'attend') renderAttendance();
  renderSummary();
  updateLmsBadge();
}

// =====================================================================
// 시간표
// =====================================================================
function showTimetableState(view) {
  $('empty').classList.toggle('hidden', view !== 'empty');
  $('status').classList.toggle('hidden', view !== 'status');
  $('grid-wrap').classList.toggle('hidden', view !== 'grid');
}
function setStatus(msg) { $('status').textContent = msg; showTimetableState('status'); }

function renderTimetable(subjects) {
  state.timetableSubjects = [...new Set(subjects.map((s) => s.name).filter(Boolean))];
  const changed = JSON.stringify(state.timetableFull) !== JSON.stringify(subjects);
  state.timetableFull = subjects;
  if (changed) persist({ timetableFull: subjects });
  let minStart = Infinity, maxEnd = -Infinity, maxDay = 4;
  for (const s of subjects) for (const t of s.times) {
    minStart = Math.min(minStart, toMin(t.start));
    maxEnd = Math.max(maxEnd, toMin(t.end));
    if (t.day > maxDay) maxDay = t.day;
  }
  if (!isFinite(minStart)) { minStart = 9 * 60; maxEnd = 18 * 60; }
  const gridStart = Math.min(9 * 60, Math.floor(minStart / 60) * 60);
  const gridEnd = Math.max(18 * 60, Math.ceil(maxEnd / 60) * 60);
  const pxPerMin = PX_PER_HOUR / 60;
  const height = (gridEnd - gridStart) * pxPerMin;
  const nDays = maxDay + 1;

  let head = '<div class="headrow"><div class="gutter"></div>';
  for (let d = 0; d < nDays; d++) head += `<div class="dhead">${DAY_NAMES[d]}</div>`;
  head += '</div>';
  let gutter = `<div class="gutter" style="height:${height}px">`;
  for (let m = gridStart; m <= gridEnd; m += 60) gutter += `<div class="hlabel" style="top:${(m - gridStart) * pxPerMin}px">${Math.floor(m / 60)}</div>`;
  gutter += '</div>';
  let cols = `<div class="days" style="height:${height}px">`;
  for (let d = 0; d < nDays; d++) {
    let col = '<div class="col">';
    for (let m = gridStart; m <= gridEnd; m += 60) col += `<div class="hourline" style="top:${(m - gridStart) * pxPerMin}px"></div>`;
    for (const s of subjects) for (const t of s.times) {
      if (t.day !== d) continue;
      const top = (toMin(t.start) - gridStart) * pxPerMin;
      const h = (toMin(t.end) - toMin(t.start)) * pxPerMin;
      col += `<div class="block" data-subj="${escapeHtml(s.name)}" title="클릭: ${escapeHtml(s.name)} 과목 폴더 열기 · 우클릭: LMS·폴더·집중 메뉴" style="top:${top}px;height:${h}px;--subject-color:${window.Focus ? Focus.colorVar(s.name) : colorFor(s.name)}">
        <div class="b-name">${escapeHtml(s.name)}</div>
        ${t.place ? `<div class="b-place">${escapeHtml(t.place)}</div>` : ''}
        ${s.professor ? `<div class="b-prof">${escapeHtml(s.professor)}</div>` : ''}
      </div>`;
    }
    col += '</div>'; cols += col;
  }
  cols += '</div>';
  $('grid-wrap').innerHTML = head + `<div class="grid">${gutter}${cols}</div>`;
  showTimetableState('grid');
}


// =====================================================================
// 할 일
// =====================================================================
function allSubjects() {
  const lmsCourses = ((state.lms && state.lms.courses) || []).map((c) => cleanCourse(c.name)).filter(Boolean);
  return [...new Set([...state.timetableSubjects, ...lmsCourses, ...state.subjects])];
}

// LMS 항목을 내가 직접 완료로 바꾼 것(제출이 없는 데모·안내 등이 계속 떠 있지 않게). 기록은 lmsDone에 manual로
function lmsManualDone(id) { const r = state.lmsDone && state.lmsDone[id]; return !!(r && r.manual); }
async function setLmsManualDone(id, done, opts = {}) {
  const a = ((state.lms && state.lms.assignments) || []).find((x) => x.id === id);
  if (done) {
    if (!a) return false;
    if (!opts.skipConfirm && !(await UI.confirm({ title: 'LMS 과제예요. 정말 완료로 할까요?', body: `'${a.title}'을(를) 완료로 표시하고 할 일 목록에서 뺄게요. LMS에 제출된 건 아니에요(제출 상태는 그대로). 완료한 일에서 되돌릴 수 있어요.`, ok: '완료로 하기' }))) return false;
    state.lmsDone[id] = { title: a.title, courseName: a.courseName, doneAt: Date.now(), manual: true };
  } else if (lmsManualDone(id)) delete state.lmsDone[id];
  else return false;
  persist({ lmsDone: state.lmsDone });
  rerenderTodoAreas(); renderSummary();
  return true;
}
// 수동 할 일 + LMS 과제를 하나의 항목 리스트로
function activeItems() {
  const items = [];
  state.todos.forEach((t) => {
    if (t.skipped) return;  // '넘김' 처리한 할 일은 활성 목록에서 제외
    items.push({
      kind: 'todo', id: t.id, text: t.text, subject: t.subject || null, due: t.due, time: t.dueTime, done: t.done, starred: !!t.starred, repeat: t.repeat || null, subs: t.subs || [], origDue: t.origDue || null, deferCount: t.deferCount || 0,
      noticeUrl: t.noticeUrl || null,
    });
  });
  const asg = (state.lms && state.lms.assignments) || [];
  asg.forEach((a) => items.push({
    kind: 'lms', id: a.id, text: a.title, subject: cleanCourse(a.courseName) || '기타', due: a.due, time: a.dueTime, done: a.submitted || lmsManualDone(a.id), submitted: !!a.submitted, url: a.url, starred: state.starredLms.includes(a.id),
  }));
  return items;
}
function sortByDue(a, b) {
  const da = daysUntil(a.due), db = daysUntil(b.due);
  if (da === null && db === null) return 0;
  if (da === null) return 1;
  if (db === null) return -1;
  if (da !== db) return da - db;
  const ta = dueDateTime(a.due, a.time), tb = dueDateTime(b.due, b.time);
  return (ta ? ta.getTime() : 0) - (tb ? tb.getTime() : 0);
}

// 지난 미완료 할 일을 오늘로 자동 이월. origDue(최초 밀린 날짜)를 보존해 "N일 밀림" 표시.
// 수동 할 일(state.todos)만 대상 — LMS 과제는 실제 제출 마감이라 건드리지 않음.
function rolloverOverdue() {
  if (state.rolloverOverdue === false) return false;
  const today = todayStr();
  let changed = false;
  for (const t of state.todos) {
    if (t.done || t.skipped || !t.due) continue;
    if (t.due < today) {
      if (!t.origDue) t.origDue = t.due;
      t.due = today;
      changed = true;
    }
  }
  if (changed) saveTodos();
  return changed;
}

// 일주일 동안 손대지 않은 [공지] 할 일은 '넘긴 할 일'로 옮긴다(지우지 않음 — 되돌리면 다시 옮기지 않는다)
function tidyNoticeTodos() {
  const today = todayStr();
  const old = state.todos.filter((t) => TodoDates.staleNotice(t, today, (ms) => fmtD(new Date(ms))));
  if (!old.length) return 0;
  old.forEach((t) => { t.skipped = true; t.autoSkipped = true; t.doneAt = Date.now(); });
  saveTodos();
  showToast(`일주일 지난 공지 ${old.length}개를 할 일에서 넘겼어요`, '실행 취소', () => { old.forEach(({ id }) => { const t = state.todos.find((x) => x.id === id); if (t) { t.skipped = false; t.doneAt = null; } }); rolloverOverdue(); saveTodos(); rerenderTodoAreas(); renderSummary(); });
  return old.length;
}

// 할 일 행(2차 디자인): 체크 + 제목(두 줄) + 별 / 둘째 줄 과목·마감·LMS / 마우스·포커스 때 하위 추가·집중·삭제
function todoRow(it, showSubj) {
  const b = ddayBadge(it.due, it.done, it.time);
  const badgeCls = b ? ({ over: 'sd-badge-danger', today: 'sd-badge-accent', soon: 'sd-badge-warning', done: 'sd-badge-success' }[b.cls] || '') : '';
  const badge = b ? `<span class="sd-badge dday ${b.cls} ${badgeCls}">${b.label}</span>` : '';
  let defer = '';
  if (!it.done) {
    if (it.deferCount) defer = `<span class="sd-badge sd-badge-warning" title="내가 뒤로 미룬 횟수">${it.deferCount}번 미룸</span>`;
    else if (it.origDue) defer = `<span class="sd-badge" title="원래 마감 ${escapeHtml(it.origDue)}">${-daysUntil(it.origDue)}일 밀림</span>`;
  }
  const subj = showSubj && it.subject ? `<span class="sd-badge subj-chip" title="${escapeHtml(it.subject)}"><span class="sd-color-dot" style="--subject-color:${window.Focus ? Focus.colorVar(it.subject) : 'var(--accent)'}"></span>${escapeHtml(it.subject)}</span>` : '';
  const ico = (n) => `<span class="sd-ico" data-icon="${n}" aria-hidden="true"></span>`;
  const play = `<button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-play="${escapeHtml(it.text)}" data-play-subj="${escapeHtml(it.subject || '')}">${ico('play')}집중 시작</button>`;
  const title = escapeHtml(it.text);
  if (it.kind === 'lms') {
    return `<article class="sd-task todo ${it.done ? 'done' : ''}" data-id="${escapeHtml(it.id)}" data-kind="lms" data-url="${escapeHtml(it.url || '')}">
      <div class="sd-task-main">${it.submitted
        ? `<label class="sd-check" title="LMS에 제출됨"><input type="checkbox" class="check info" disabled checked/><span class="sd-sr-only">${title} 제출됨</span></label>`
        : `<label class="sd-check" title="눌러서 완료로 바꾸기"><input type="checkbox" class="check" data-lmsdone="${escapeHtml(it.id)}" ${it.done ? 'checked' : ''}/><span class="sd-sr-only">${title} 완료</span></label>`}
        <div class="sd-grow"><div class="sd-task-title todo-text" title="${title}">${title}</div><div class="sd-task-badges">${subj}${badge}<span class="sd-badge">LMS</span></div></div>
        <button type="button" class="sd-btn sd-btn-ghost sd-btn-icon sd-task-star star ${it.starred ? 'on' : ''}" data-star-lms="${escapeHtml(it.id)}" aria-label="중요 표시" aria-pressed="${!!it.starred}">${ico('star')}</button></div>
      <div class="sd-task-actions">${play}<button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-open="${escapeHtml(it.url)}">${ico('external-link')}제출하러 가기</button></div>
    </article>`;
  }
  const rep = it.repeat ? `<span class="sd-badge">${ico('repeat')}${it.repeat === 'weekly' ? '매주' : '매일'}</span>` : '';
  const subs = it.subs || [];
  const subsBadge = subs.length ? `<button type="button" class="sd-badge subs-badge" data-expand="${it.id}" aria-expanded="${!!state.expandedTodos[it.id]}" title="하위 항목 펼치기/접기">하위 ${subs.filter((x) => x.done).length}/${subs.length}</button>` : '';
  return `<article class="sd-task todo ${it.done ? 'done' : ''}" data-id="${it.id}" data-kind="todo">
    <div class="sd-task-main"><label class="sd-check"><input type="checkbox" class="check" data-toggle="${it.id}" ${it.done ? 'checked' : ''}/><span class="sd-sr-only">${title} 완료</span></label>
      <div class="sd-grow"><div class="sd-task-title todo-text" data-edit="${it.id}" title="더블클릭해 수정">${title}</div>
        ${subj || badge || defer || rep || subsBadge || it.noticeUrl ? `<div class="sd-task-badges">${subj}${badge}${defer}${rep}${subsBadge}${it.noticeUrl ? `<button type="button" class="sd-badge" data-opennotice="${it.id}" title="LMS 공지 바로 열기 (다 읽고 체크하면 사라져요)">${ico('external-link')}공지 보기</button>` : ''}</div>` : ''}</div>
      <button type="button" class="sd-btn sd-btn-ghost sd-btn-icon sd-task-star star ${it.starred ? 'on' : ''}" data-star="${it.id}" aria-label="중요 표시" aria-pressed="${!!it.starred}">${ico('star')}</button></div>
    <div class="sd-task-actions"><button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-addsub="${it.id}">${ico('list-plus')}하위 할 일</button>${play}
      <button type="button" class="sd-btn sd-btn-ghost sd-btn-icon" data-del="${it.id}" aria-label="할 일 삭제">${ico('trash-2')}</button></div>
  </article>`;
}
function subPanel(it) {
  const subs = it.subs || [];
  const rows = subs.map((s, i) => `<div class="sub ${s.done ? 'done' : ''}"><input type="checkbox" class="check sub-check" data-subtoggle="${it.id}:${i}" ${s.done ? 'checked' : ''}/><span class="sub-text" data-subedit="${it.id}:${i}" title="더블클릭해서 고치기">${escapeHtml(s.text)}</span><span class="x" data-subdel="${it.id}:${i}">${ICO.x}</span></div>`).join('');
  const adder = state.subAddOpen === it.id
    ? `<input type="text" class="sub-input" data-subadd="${it.id}" placeholder="하위 항목 입력 후 Enter" autocomplete="off"/>`
    : `<button class="sub-addbtn" data-subaddbtn="${it.id}">＋ 하위 항목 추가</button>`;
  return `<div class="subs">${rows}${adder}</div>`;
}
function todoBlock(it, showSubj) {
  const expanded = it.kind === 'todo' && state.expandedTodos[it.id];
  return todoRow(it, showSubj) + (expanded ? subPanel(it) : '');
}

function renderTodos() {
  rolloverOverdue();
  updateDraftChips();
  const today = todayStr();
  const si = $('td-search'); const q = (state.todoSearch || '').trim().toLowerCase();

  // 검색 모드: 활성+완료 전체를 플랫 필터
  if (q) {
    const all = activeItems().concat(state.todos.filter((t) => t.done).map((t) => ({ kind: 'todo', id: t.id, text: t.text, subject: t.subject || null, due: t.due, time: t.dueTime, done: true, starred: !!t.starred, repeat: t.repeat || null, subs: t.subs || [], origDue: t.origDue || null, deferCount: t.deferCount || 0 })));
    const hit = all.filter((i) => (i.text || '').toLowerCase().includes(q) || (i.subject || '').toLowerCase().includes(q));
    const open = hit.filter((i) => !i.done).sort(sortByDue), closed = hit.filter((i) => i.done);
    $('todo-list').innerHTML = hit.length
      ? `<section class="sd-task-group"><h3>검색 결과 <span class="sd-muted">${open.length}</span></h3>${open.map((it) => todoBlock(it, true)).join('') || '<p class="sd-muted sd-gap">남은 할 일이 없어요.</p>'}</section>`
        + (closed.length ? `<details class="sd-task-group done-group"><summary>완료한 일 <span class="sd-muted">${closed.length}</span></summary>${closed.map((it) => todoBlock(it, true)).join('')}</details>` : '')
      : '<div class="empty-note">검색 결과가 없어요.</div>';
    updateDoneButton();
    return;
  }

  const active = activeItems().filter((i) => !i.done);

  // 한 할 일은 위에서부터 처음 맞는 묶음 하나에만 나온다(2차 디자인: 같은 할 일이 두 번 보이지 않게)
  const urgent = active.filter((i) => i.starred || (daysUntil(i.due) !== null && daysUntil(i.due) <= 2 && i.due >= today)).sort(sortByDue);
  const inUrgent = new Set(urgent.map((i) => i.kind + i.id));
  const rest = active.filter((i) => !inUrgent.has(i.kind + i.id));
  const todayList = rest.filter((i) => i.due === today || !i.due).sort(sortByDue);
  const upcoming = rest.filter((i) => i.due && i.due > today).sort(sortByDue);
  const backlog = rest.filter((i) => i.due && i.due < today).sort(sortByDue);

  let html = '';
  const section = (cls, label, items) => {
    if (!items.length) return '';
    return `<section class="sd-task-group ${cls}"><h3>${label} <span class="sd-muted">${items.length}</span></h3>${items.map((it) => todoBlock(it, true)).join('')}</section>`;
  };
  html += section('cat-urgent', '중요·임박', urgent);
  html += section('cat-today', '오늘', todayList);
  html += section('cat-soon', '예정', upcoming);
  html += section('cat-backlog', '지난', backlog);
  updateDoneButton();

  if (!html) html = '<div class="empty-note">할 일이 없어요. 위에 적고 Enter를 눌러보세요. 완료한 일은 <b>기록</b> 탭에 쌓입니다.</div>';
  $('todo-list').innerHTML = html;
}

function updateDraftChips() {
  const d = state.todoDraft;
  const dueSet = d.due && d.due !== todayStr();
  const dIcon = (!d.due || d.due === todayStr()) ? ICO.sun : ICO.calendar;
  $('chip-date').innerHTML = dIcon + `<span>${escapeHtml(d.due ? dueLabel(d.due) : '오늘')}</span>`;
  $('chip-date').classList.toggle('set', !!dueSet);
  $('chip-subject').innerHTML = ICO.tag + `<span>${escapeHtml(d.subject || '과목 없음')}</span>`;
  $('chip-subject').classList.toggle('set', !!d.subject);
  const rep = d.repeat;
  $('chip-repeat').innerHTML = ICO.repeat + `<span>${rep === 'daily' ? '매일' : rep === 'weekly' ? '매주' : '반복 없음'}</span>`;
  $('chip-repeat').classList.toggle('set', !!rep);
}
function openRepeatPopover(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  [['반복 없음', null], ['매일', 'daily'], ['매주', 'weekly']].forEach(([lbl, val]) => {
    const o = document.createElement('div'); o.className = 'opt' + (state.todoDraft.repeat === val ? ' active' : ''); o.textContent = lbl;
    o.onclick = () => { state.todoDraft.repeat = val; closePopover(); updateDraftChips(); };
    popEl.appendChild(o);
  });
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}

// 완료 토글 (토스트로 실행취소 제공) — 할 일/달력 어디서든 사용
// 반복 할 일을 완료하면 다음 회차가 생긴다. 완료를 취소할 때 그 회차가 아직 손대지 않은 그대로면 함께 지운다(중복 방지)
function removeSpawnedRepeat(t) {
  if (!t.repeat || !t.doneAt) return null;
  const nextDue = t.nextDue || addDaysStr(t.due || todayStr(), t.repeat === 'weekly' ? 7 : 1);   // nextDue: 완료할 때 만든 회차의 날짜
  const twin = state.todos.find((x) => x.id !== t.id && !x.done && x.repeat === t.repeat && x.text === t.text && (x.subject || null) === (t.subject || null)
    && x.due === nextDue && (x.createdAt || 0) >= t.doneAt - 1000 && !(x.subs || []).some((s) => s.done));
  if (twin) state.todos = state.todos.filter((x) => x !== twin);
  return twin || null;
}
function toggleTodo(id, checked) {
  const t = state.todos.find((x) => x.id === id);
  if (!t) return;
  if (!checked && t.done) removeSpawnedRepeat(t);
  if (checked && t.repeat) t.repeatDue = TodoDates.anchor(t, todayStr());   // 완료를 취소해도 원래 요일을 잃지 않게
  t.done = checked; t.doneAt = checked ? Date.now() : null;
  if (checked) delete t.origDue;  // 완료본엔 밀림 마커 불필요
  let spawnedId = null;
  if (checked && t.repeat) {
    const nextDue = t.nextDue = TodoDates.nextRepeat(t, todayStr());
    spawnedId = uid();
    state.todos.push({ id: spawnedId, text: t.text, subject: t.subject, due: nextDue, done: false, doneAt: null, createdAt: Date.now(), repeat: t.repeat, subs: (t.subs || []).map((s) => ({ text: s.text, done: false })) });
  }
  saveTodos();
  rerenderTodoAreas();
  if (checked) {
    const short = t.text.length > 18 ? t.text.slice(0, 18) + '…' : t.text;
    showToast(`'${short}' 완료`, '실행취소', () => {
      t.done = false; t.doneAt = null;
      if (spawnedId) state.todos = state.todos.filter((x) => x.id !== spawnedId);
      saveTodos(); rerenderTodoAreas();
    });
  }
}
function updateDoneButton() {
  const b = $('btn-done-list'); if (!b) return;
  const today = todayStr(), isToday = (ts) => ts && fmtD(new Date(ts)) === today;
  const n = state.todos.filter((t) => t.done && isToday(t.doneAt)).length + Object.values(state.lmsDone || {}).filter((r) => r && r.manual && isToday(r.doneAt)).length;
  b.querySelector('span:last-child').textContent = n ? `오늘 완료 ${n}` : '완료한 일';
  b.setAttribute('aria-label', `완료한 일 보기, 오늘 완료 ${n}개`);
}
// 완료한 일 시트
//  - 오늘 제목 옆: 최근 3일 완료만, 위에 '전체' + 완료가 있는 과목 칩
//  - 과목 리포트: { subject } 로 열면 그 과목에서 지금까지 완료한 일 전체(칩 없음)
// 체크를 풀면 그 자리에서 바로 빠지고 할 일 목록으로 돌아간다(실행 취소 가능). 3일 제한은 보여 주는 범위일 뿐, 기록 데이터는 지우지 않는다(돌아보기 계산에 씀)
const DONE_DAYS = 3;
const NO_SUBJECT = '과목 없음';
function openDoneSheet(opts = {}) {
  const fixed = opts.subject || null;
  let filter = '전체';
  const inRange = (t) => {
    if (!t.done || !t.doneAt || t.skipped) return false;
    if (fixed) return (t.subject || NO_SUBJECT) === fixed;
    return fmtD(new Date(t.doneAt)) >= addDaysStr(todayStr(), -(DONE_DAYS - 1));   // 오늘·어제·그제
  };
  const dayLabel = (ts) => { const d = fmtD(new Date(ts)), today = todayStr(); if (d === today) return '오늘'; if (d === addDaysStr(today, -1)) return '어제';
    const x = new Date(ts); return `${x.getMonth() + 1}월 ${x.getDate()}일 ${'일월화수목금토'[x.getDay()]}요일`; };
  const s = UI.sheet(fixed ? `${fixed} · 완료한 일` : '완료한 일', '<div class="done-body"></div>');
  const body = s.el.querySelector('.done-body');
  function render() {
    // 직접 완료로 바꾼 LMS 항목도 함께(여기서 체크를 풀면 다시 할 일 목록으로)
    const lmsManual = Object.entries(state.lmsDone || {}).filter(([, r]) => r && r.manual && r.doneAt)
      .map(([id, r]) => ({ id: 'lms:' + id, lmsId: id, text: r.title || '과제', subject: cleanCourse(r.courseName) || null, done: true, doneAt: r.doneAt }));
    const all = [...state.todos, ...lmsManual].filter(inRange).sort((a, b) => b.doneAt - a.doneAt);
    // 칩: 완료가 있는 과목만(많은 순). 고른 과목이 비면 전체로
    const counts = {};
    all.forEach((t) => { const k = t.subject || NO_SUBJECT; counts[k] = (counts[k] || 0) + 1; });
    const subjects = Object.keys(counts).sort((a, b) => (a === NO_SUBJECT) - (b === NO_SUBJECT) || counts[b] - counts[a] || a.localeCompare(b));
    if (filter !== '전체' && !counts[filter]) filter = '전체';
    const list = filter === '전체' ? all : all.filter((t) => (t.subject || NO_SUBJECT) === filter);
    if (!all.length) {
      body.innerHTML = `<div class="sd-empty"><span class="sd-ico" data-icon="circle-check" aria-hidden="true"></span>
        <h3>${fixed ? '이 과목에서 완료한 일이 아직 없어요.' : '최근 완료한 일이 없어요.'}</h3><p>할 일을 체크하면 여기 모여요.</p></div>`;
      return;
    }
    let rows = '', last = '';
    for (const t of list) {
      const g = dayLabel(t.doneAt);
      if (g !== last) { rows += `<h3 class="done-day">${g}</h3>`; last = g; }
      rows += `<div class="done-row" data-id="${escapeHtml(t.id)}"><label class="sd-check"><input type="checkbox" class="check" checked data-undone="${escapeHtml(t.id)}" aria-label="${escapeHtml(t.text)} 완료 취소"><span class="done-text">${escapeHtml(t.text)}</span></label>
        <span class="done-meta">${!fixed && filter === '전체' && t.subject ? `<span class="sd-badge">${escapeHtml(t.subject)}</span>` : ''}<span class="sd-muted">${new Date(t.doneAt).toTimeString().slice(0, 5)}</span></span></div>`;
    }
    body.innerHTML = `<p class="sd-muted">체크를 풀면 완료가 취소되고 할 일 목록으로 돌아가요.${fixed ? ` 지금까지 완료한 ${all.length}개예요.` : ` 최근 ${DONE_DAYS}일까지 보여요. 과목별 전체는 학습 › 기록 › 과목에서 볼 수 있어요.`}</p>
      ${!fixed && subjects.length > 1 ? `<div class="sd-chip-row" role="group" aria-label="과목으로 거르기">${['전체', ...subjects].map((k) =>
        `<button type="button" class="sd-chip" data-filter="${escapeHtml(k)}" aria-pressed="${filter === k}">${escapeHtml(k)} <span>${k === '전체' ? all.length : counts[k]}</span></button>`).join('')}</div>` : ''}
      <div class="done-list">${rows}</div>`;
  }
  s.el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-filter]'); if (!c) return;
    filter = c.dataset.filter; render();
    s.el.querySelector(`[data-filter="${CSS.escape(filter)}"]`)?.focus({ preventScroll: true });
  });
  s.el.addEventListener('change', (e) => {
    const box = e.target.closest('[data-undone]'); if (!box || box.checked) return;
    if (box.dataset.undone.startsWith('lms:')) {
      const id = box.dataset.undone.slice(4), rec = state.lmsDone[id] && { ...state.lmsDone[id] };
      setLmsManualDone(id, false).then(() => {
        render();
        showToast('LMS 항목 완료를 취소했어요', '실행 취소', () => { if (rec) { state.lmsDone[id] = rec; persist({ lmsDone: state.lmsDone }); rerenderTodoAreas(); } if (body.isConnected) render(); });
      });
      return;
    }
    const t = state.todos.find((x) => x.id === box.dataset.undone); if (!t) return;
    const before = { done: t.done, doneAt: t.doneAt, origDue: t.origDue };
    const twin = removeSpawnedRepeat(t);
    t.done = false; t.doneAt = null;
    saveTodos(); rerenderTodoAreas();
    render();   // 바로 목록에서 빠짐(마지막이면 빈 화면, 그 과목 완료가 없어지면 칩도 사라짐)
    showToast(`'${t.text.length > 18 ? t.text.slice(0, 18) + '…' : t.text}' 완료를 취소했어요`, '실행 취소', () => {
      Object.assign(t, before); if (twin) state.todos.push(twin);
      saveTodos(); rerenderTodoAreas(); if (body.isConnected) render();
    });
  });
  render();
}
function rerenderTodoAreas() {
  if (currentTab === 'todos') renderTodos();
  if (currentTab === 'schedule') renderCalendar();
  if (currentTab === 'stats') renderStats();
  if (state.mini) renderMini();
  renderSummary();
}

function addTodo() {
  const text = $('td-text').value.trim();
  if (!text) { $('td-text').focus(); return; }
  const d = state.todoDraft;
  state.todos.push({ id: uid(), text, subject: d.subject || null, due: d.due || todayStr(), done: false, doneAt: null, createdAt: Date.now(), repeat: d.repeat || null, subs: [] });
  saveTodos();
  $('td-text').value = '';
  state.todoDraft = { due: todayStr(), subject: null, repeat: null }; // 추가 후 기본값으로 초기화
  renderTodos();
  $('td-text').focus();
}

// ---------- 칩 팝오버 ----------
let popEl = null;
function closePopover() { if (popEl) { popEl.remove(); popEl = null; } document.removeEventListener('mousedown', onDocDown, true); }
function onDocDown(e) { if (popEl && !popEl.contains(e.target) && !e.target.closest('.chip')) closePopover(); }
function placePopover(anchor) {
  const app = $('app'), ar = anchor.getBoundingClientRect(), br = app.getBoundingClientRect();
  // 창 높이를 넘지 않게 최대 높이 제한 + 스크롤 (작은 창에서 아래가 잘리지 않게)
  popEl.style.maxHeight = (app.clientHeight - 16) + 'px';
  popEl.style.overflowY = 'auto';
  let left = ar.left - br.left;
  left = Math.min(left, app.clientWidth - popEl.offsetWidth - 8);
  popEl.style.left = Math.max(8, left) + 'px';
  let top = ar.bottom - br.top + 4;
  const h = popEl.offsetHeight;
  if (top + h > app.clientHeight - 8) top = Math.max(8, app.clientHeight - 8 - h); // 아래로 넘치면 위로 끌어올림
  popEl.style.top = top + 'px';
}
function openDatePopover(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  const row = document.createElement('div'); row.className = 'prow';
  const opts = [
    [ICO.sun, '오늘', todayStr()],
    [ICO.arrow, '내일', addDaysStr(todayStr(), 1)],
    [ICO.calendar, '모레', addDaysStr(todayStr(), 2)],
    [ICO.moon, '주말', comingWeekend()],
  ];
  opts.forEach(([ic, lbl, val]) => {
    const c = document.createElement('button');
    c.className = 'dchip' + (state.todoDraft.due === val ? ' active' : '');
    c.innerHTML = ic + `<span>${lbl}</span>`;
    c.onclick = () => { state.todoDraft.due = val; closePopover(); updateDraftChips(); };
    row.appendChild(c);
  });
  popEl.appendChild(row);
  const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep);
  const di = document.createElement('input'); di.type = 'date'; di.value = state.todoDraft.due || todayStr();
  di.onchange = () => { if (di.value) { state.todoDraft.due = di.value; closePopover(); updateDraftChips(); } };
  popEl.appendChild(di);
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
function openSubjectPopover(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  const mk = (lbl, val, active) => {
    const o = document.createElement('div'); o.className = 'opt' + (active ? ' active' : ''); o.textContent = lbl;
    o.onclick = () => { state.todoDraft.subject = val; closePopover(); updateDraftChips(); };
    popEl.appendChild(o);
  };
  mk('과목 없음', null, !state.todoDraft.subject);
  allSubjects().forEach((s) => mk(s, s, state.todoDraft.subject === s));
  const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep);
  const add = document.createElement('div'); add.className = 'opt'; add.textContent = '+ 과목 직접 추가';
  add.onclick = async () => {
    closePopover();
    const name = await miniPrompt('추가할 과목 이름');
    if (!name) return;
    if (!state.subjects.includes(name)) { state.subjects.push(name); saveSubjects(); }
    state.todoDraft.subject = name; updateDraftChips();
  };
  popEl.appendChild(add);
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
function comingWeekend() {
  const d = todayMidnight(); const day = d.getDay();
  let add = (6 - day + 7) % 7; // 다가오는 토요일(오늘이 토요일이면 오늘)
  d.setDate(d.getDate() + add); return fmtD(d);
}

// =====================================================================
// 일정 (월 달력)
// =====================================================================
function renderCalendar() {
  if (!state.calYear) { const n = new Date(); state.calYear = n.getFullYear(); state.calMonth = n.getMonth(); }
  const y = state.calYear, m = state.calMonth;
  $('cal-title').textContent = `${y}년 ${m + 1}월`;

  const first = new Date(y, m, 1);
  const startDow = first.getDay();
  const gridStart = new Date(y, m, 1 - startDow);
  const today = todayStr();

  // 그날 마감 할 일/과제 집계 (달력 점 마커)
  const byDay = {};
  activeItems().filter((i) => !i.done && i.due).forEach((i) => {
    const b = byDay[i.due] = byDay[i.due] || { task: 0, lms: 0 };
    if (i.kind === 'lms') b.lms++; else b.task++;
  });

  let html = '<div class="cal-grid">';
  ['일', '월', '화', '수', '목', '금', '토'].forEach((d, i) => {
    html += `<div class="cal-dow ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</div>`;
  });
  for (let i = 0; i < 42; i++) {
    const cur = new Date(gridStart); cur.setDate(gridStart.getDate() + i);
    const ds = fmtD(cur);
    const inMonth = cur.getMonth() === m;
    const dow = cur.getDay();
    const evs = state.events.filter((ev) => ds >= ev.start && ds <= (ev.end || ev.start));
    const hol = holidayName(ds);
    let cell = `<div class="cal-cell ${inMonth ? '' : 'other'} ${ds === today ? 'today' : ''} ${ds === state.selectedDay ? 'selected' : ''} ${hol ? 'holiday' : (dow === 0 ? 'sun' : dow === 6 ? 'sat' : '')}" data-day="${ds}">`;
    cell += `<div class="cal-daynum">${cur.getDate()}</div>`;
    if (hol) cell += `<div class="cal-hol" title="${escapeHtml(hol)}">${escapeHtml(hol)}</div>`;
    evs.slice(0, 2).forEach((ev) => {
      cell += `<div class="cal-ev" style="background:${colorFor(ev.title)}" title="${escapeHtml(ev.title)}">${escapeHtml(ev.title)}</div>`;
    });
    if (evs.length > 2) cell += `<div class="cal-more">+${evs.length - 2}</div>`;
    const dd = byDay[ds];
    if (dd) {
      const total = dd.task + dd.lms; let shown = 0, dots = '';
      for (let k = 0; k < dd.task && shown < 3; k++, shown++) dots += '<span class="cal-dot task"></span>';
      for (let k = 0; k < dd.lms && shown < 3; k++, shown++) dots += '<span class="cal-dot lms"></span>';
      if (total > shown) dots += `<span class="more">+${total - shown}</span>`;
      cell += `<div class="cal-dots">${dots}</div>`;
    }
    cell += '</div>';
    html += cell;
  }
  html += '</div>';
  $('calendar').innerHTML = html;

  if (state.selectedDay) renderDayPanel(state.selectedDay);
  else $('day-panel').classList.add('hidden');
}

function renderDayPanel(ds) {
  state.selectedDay = ds;
  const d = parseDate(ds);
  const evs = state.events.filter((ev) => ds >= ev.start && ds <= (ev.end || ev.start));
  const panel = $('day-panel');
  panel.classList.remove('hidden');
  let html = `<div class="dp-title">${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})</div>`;
  html += evs.length ? evs.map((ev) => {
    const range = ev.end && ev.end !== ev.start ? ` <span class="evt-date">~${ev.end}</span>` : '';
    return `<div class="evt"><div class="evt-body"><div class="evt-title">${escapeHtml(ev.title)}${range}</div>
      <div class="evt-date">${ev.remindDaysBefore ? `${ev.remindDaysBefore}일 전 알림` : '알림 없음'}</div></div>
      <span class="x" data-del-ev="${ev.id}" title="삭제" style="cursor:pointer;color:var(--muted);font-size:15px;">×</span></div>`;
  }).join('') : '<div class="empty-note" style="padding:4px 2px;">이 날 일정이 없어요. 아래에서 추가하세요.</div>';

  // 그날 마감 할 일/과제
  const dayItems = activeItems().filter((i) => i.due === ds && !i.done).sort(sortByDue);
  if (dayItems.length) {
    html += '<div class="dp-sub">할 일 · 과제</div>';
    html += dayItems.map((it) => {
      const b = ddayBadge(it.due, false, it.time);
      const badge = b ? `<span class="dday ${b.cls}">${b.label}</span>` : '';
      if (it.kind === 'lms') {
        return `<div class="dp-task"><span class="lms-badge">LMS</span><span class="t" title="${escapeHtml(it.text)}">${escapeHtml(it.text)}</span>${badge}</div>`;
      }
      return `<div class="dp-task"><input type="checkbox" class="check" data-toggle="${it.id}" ${it.done ? 'checked' : ''}/><span class="t" title="${escapeHtml(it.text)}">${escapeHtml(it.text)}</span>${badge}</div>`;
    }).join('');
  }

  const ed = state.evtDraft.endDate;
  const rem = state.evtDraft.remind;
  const rangeChip = (lbl, val) => `<button class="dchip2 ${((val === 0 && !ed) || (val > 0 && ed === addDaysStr(ds, val))) ? 'sel' : ''}" data-endoff="${val}">${lbl}</button>`;
  const remChip = (lbl, val) => `<button class="dchip2 ${rem === val ? 'sel' : ''}" data-remind="${val}">${lbl}</button>`;
  html += `<div class="dp-add">
    <input type="text" id="dp-title-input" placeholder="일정 제목 (예: 중간고사)" />
    <div class="rowline"><span class="lbl">기간</span>
      ${rangeChip('하루', 0)}${rangeChip('+2일', 2)}${rangeChip('+3일', 3)}${rangeChip('+1주', 7)}
      <button class="dchip2 ${state.pickEndMode ? 'sel' : ''}" data-pickend="1">달력에서 선택</button>
    </div>
    <div class="rowline"><span class="lbl">미리 알림</span>
      ${remChip('없음', 0)}${remChip('1일 전', 1)}${remChip('3일 전', 3)}
      <span style="flex:1"></span>
      <button id="dp-add-btn" class="btn primary mini">추가</button>
    </div>
    ${ed ? `<div class="lbl" style="margin-top:3px;">기간: ${ds} ~ <b style="color:var(--text)">${ed}</b></div>` : ''}
    ${state.pickEndMode ? `<div class="lbl" style="margin-top:3px;color:var(--accent);">달력에서 종료일(더 늦은 날짜)을 눌러주세요…</div>` : ''}
  </div>`;
  panel.innerHTML = html;
}

function addEventOnSelected() {
  const ds = state.selectedDay; if (!ds) return;
  const el = $('dp-title-input'); const title = el ? el.value.trim() : '';
  if (!title) { if (el) el.focus(); return; }
  const end = (state.evtDraft.endDate && state.evtDraft.endDate > ds) ? state.evtDraft.endDate : null;
  const remind = state.evtDraft.remind || 0;
  state.events.push({ id: uid(), title, start: ds, end, remindDaysBefore: remind });
  saveEvents();
  state.evtDraft = { endDate: null, remind: 3 };
  state.pickEndMode = false;
  renderCalendar();
  renderSummary();
}

// =====================================================================
// LMS
// =====================================================================
function fmtSync(ts) {
  if (!ts) return '없음';
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// ---------- 과목별 공지 → 할 일 ----------
// 기본은 모든 과목의 새 공지(아직 안 읽은 것)를 오늘 할 일로 넣는다. 받기 싫은 과목만 '할 일 받기' 버튼에서 체크를 푼다(off).
// 할 일의 '공지 보기'로 바로 읽고, 할 일은 사용자가 체크해야 사라진다(읽기만 해서는 그대로).
// 처음 보는 과목(기능을 처음 켰을 때·새 학기)은 지금 있는 공지를 기준선으로만 기록하고 넣지 않는다(한꺼번에 쏟아지지 않게).
// 꺼 둔 과목의 공지도 seen에 기록해 두어, 다시 켜도 지난 공지가 몰려 들어오지 않는다.
// 두 기기가 같은 공지로 할 일을 만들어도 id가 같아 동기화에서 하나로 합쳐진다.
const noticeTodoId = (nid) => 'ntc-' + [...String(nid)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36);
function noticeTodoOn(cn) { return !((state.noticeTodo && state.noticeTodo.off) || {})[cn]; }
function setNoticeTodo(cn, on) {
  const nt = { off: {}, known: {}, seen: [], ...(state.noticeTodo || {}) };
  nt.off = { ...nt.off };
  if (on) delete nt.off[cn]; else nt.off[cn] = true;
  state.noticeTodo = nt; persist({ noticeTodo: nt });
}
function syncNoticeTodos() {
  const nt = { off: {}, known: {}, seen: [], ...(state.noticeTodo || {}) };
  const off = nt.off || {}, known = { ...(nt.known || {}) };
  const seen = new Set(nt.seen || []); let added = 0;
  const list = ((state.lms && state.lms.courseNotices) || []).filter((n) => n && n.id);
  const fresh = new Set(list.map((n) => cleanCourse(n.courseName)).filter((cn) => cn && !known[cn]));
  list.forEach((n) => {
    const cn = cleanCourse(n.courseName);
    if (!cn || seen.has(n.id)) return;
    seen.add(n.id);
    if (fresh.has(cn) || off[cn]) return;   // 처음 보는 과목은 기준선만, 꺼 둔 과목은 기록만
    if (isRead(n.id)) return;   // 이미 읽은 공지는 넣지 않음
    const id = noticeTodoId(n.id);
    if (state.todos.some((t) => t.id === id)) return;
    state.todos.push({ id, text: '[공지] ' + n.title, subject: cn, due: todayStr(), done: false, doneAt: null, createdAt: Date.now(), noticeId: n.id, noticeUrl: n.url });
    added++;
  });
  fresh.forEach((cn) => { known[cn] = true; });
  state.noticeTodo = { ...nt, known, seen: [...seen].slice(-2000) };
  persist({ noticeTodo: state.noticeTodo });
  if (added) saveTodos();
  return added;
}
function openNoticeTodo(id) {
  const t = state.todos.find((x) => x.id === id); if (!t || !t.noticeUrl) return;
  markRead(t.noticeId); window.api.lmsOpen(t.noticeUrl); updateLmsBadge();
  if (currentTab === 'lms') renderLms();
}

function allNotices() {
  const l = state.lms || {};
  return [...(l.courseNotices || []), ...(l.generalNotices || []), ...(l.notices || [])];
}

function renderLms() {
  const st = $('lms-status'), lms = state.lms;
  if (!lms || !lms.courses || !lms.courses.length) st.innerHTML = '아직 데이터가 없습니다. <b>로그인</b> 후 <b>새로고침</b>을 눌러주세요.';
  else if (lms.sessionValid === false) st.innerHTML = '세션이 만료됐어요. <b>로그인</b>을 다시 해주세요.';
  else { const uc = unreadCount(); st.innerHTML = `강좌 <b>${lms.courses.length}</b>개 · 마지막 동기화 <b>${fmtSync(lms.lastSync)}</b>${uc ? ` · <b style="color:var(--accent)">미확인 ${uc}</b>` : ''}`; }

  const box = $('lms-content');
  if (!lms) { box.innerHTML = '<div class="empty-note">LMS 과제·공지·진도가 여기에 표시됩니다.</div>'; return; }

  // 과목별 공지 (지난버전 notices는 전체로 취급)
  const course = (lms.courseNotices || []);
  const general = (lms.generalNotices || (lms.courseNotices ? [] : (lms.notices || [])));
  // 과목명 → 과목 메인 페이지 URL (공지 옆 바로가기용)
  const courseUrlByName = {};
  (lms.courses || []).forEach((c) => { const cn = cleanCourse(c.name); if (cn && c.url && !courseUrlByName[cn]) courseUrlByName[cn] = c.url; });

  let html = '';

  // 새로 받은 수업 자료 패널 (확인 전까지 유지)
  if (state.newMaterials && state.newMaterials.length) {
    html += `<div class="newmat"><div class="newmat-head"><span class="ico">${ICO.inbox}</span><b>새로 받은 자료</b><span class="acc-count">${state.newMaterials.length}</span><button class="mini-read" id="clear-newmat" title="목록 지우기">확인</button></div>`;
    html += state.newMaterials.slice(0, 20).map((m) => {
      const isAsg = m.kind === 'assign';
      const tag = m.changed ? '<span class="lms-badge" style="background:var(--danger-soft);color:var(--danger);">수정</span>' : (isAsg ? '<span class="lms-badge">과제</span>' : '');
      return `<div class="newmat-row"><span class="subj-dot" style="background:${colorFor(m.course)}"></span><span class="nm-course" title="${escapeHtml(m.course)}">${escapeHtml(m.course)}</span>${tag}<span class="nm-title" title="${escapeHtml(m.title)}">${escapeHtml(m.title)}</span><button class="fbtn" data-${isAsg ? 'asgfolder' : 'matfolder'}="${escapeHtml(m.course)}">폴더</button></div>`;
    }).join('');
    html += `</div>`;
  }
  // 자동 다운로드 OFF일 때 안 받은 자료 안내
  if (!state.autoDownload) {
    const undone = ((lms.materials) || []).filter((m) => m && m.url && !state.materialsDone[m.url]);
    if (undone.length) html += `<div class="newmat"><div class="newmat-head"><span class="ico">${ICO.inbox}</span><b>안 받은 자료</b><span class="acc-count">${undone.length}</span><button class="mini-read" id="get-newmat" title="모두 다운로드">모두 받기</button></div></div>`;
  }

  html += `<div class="lms-section-title"><span class="ico">${ICO.pin}</span>과목별 공지사항<span style="flex:1"></span><button class="mini-read" id="ntset" title="새 공지를 할 일로 받을 과목 선택">${ICO.edit}<span style="margin-left:3px;">할 일 받기</span></button></div>`;
  if (course.length) {
    const byCourse = {};
    course.forEach((n) => (byCourse[cleanCourse(n.courseName)] = byCourse[cleanCourse(n.courseName)] || []).push(n));
    Object.keys(byCourse).forEach((cn) => {
      const open = !!state.lmsOpenCourse[cn];
      const hasUnread = byCourse[cn].some((n) => !isRead(n.id));
      html += `<div class="acc-head" data-course="${escapeHtml(cn)}">
        <span class="subj-dot" style="background:${colorFor(cn)}"></span>
        <span class="name" title="${escapeHtml(cn)}">${escapeHtml(cn)}</span>
        ${hasUnread ? '<span class="unread-dot"></span>' : ''}
        ${dueChipHtml(window.LmsNotices && LmsNotices.nearestChip(byCourse[cn], todayStr()))}
        <span class="acc-count">${byCourse[cn].length}</span>
        ${courseUrlByName[cn] ? `<button class="mini-read" data-gocourse="${escapeHtml(courseUrlByName[cn])}" title="과목 페이지 열기">바로가기</button>` : ''}
        ${hasUnread ? `<button class="mini-read" data-readcourse="${escapeHtml(cn)}" title="이 과목 공지 모두 읽음">읽음</button>` : ''}
        <span class="acc-caret ${open ? 'open' : ''}">${ICO.chevD}</span>
      </div>`;
      if (open) html += `<div class="acc-body">${byCourse[cn].slice(0, 10).map((n) => noticeRow(n, false)).join('')}</div>`;
    });
  } else {
    html += '<div class="empty-note">과목별 공지를 아직 못 찾았어요.</div>';
  }

  // 전체 공지 (접기)
  html += `<div class="lms-section-title gen-toggle" id="gen-toggle" style="cursor:pointer;"><span class="ico">${ICO.mega}</span>전체 공지사항 <span style="font-size:10px;color:var(--muted);font-weight:600;">(${general.length})</span><span class="acc-caret ${state.showGeneral ? 'open' : ''}">${ICO.chevD}</span></div>`;
  if (state.showGeneral) {
    html += general.length ? general.slice(0, 15).map((n) => noticeRow(n, true)).join('') : '<div class="empty-note">전체 공지가 없습니다.</div>';
  }

  // 자료·과제 폴더 (과목별 바탕화면\Studeck 폴더 열기)
  // 자동받기에서 제외(false)한 과목은 폴더 목록에도 표시하지 않음
  const courseNames = (lms.courses || []).filter((c) => c.track !== false && state.matCourses[c.id] !== false)
    .map((c) => cleanCourse(c.name)).filter((v, i, a) => v && a.indexOf(v) === i);
  if (courseNames.length) {
    html += `<div class="lms-section-title"><span class="ico">${ICO.inbox}</span>자료 · 과제 폴더<span style="flex:1"></span><button class="mini-read" id="matset" title="자동 다운로드할 과목 선택">${ICO.edit}<span style="margin-left:3px;">자동받기</span></button></div>`;
    html += courseNames.map((cn) => `<div class="folder-row"><span class="subj-dot" style="background:${colorFor(cn)}"></span><span class="name" title="${escapeHtml(cn)}">${escapeHtml(cn)}</span><button class="fbtn" data-matfolder="${escapeHtml(cn)}">자료</button><button class="fbtn" data-auxfolder="${escapeHtml(cn)}">보조</button><button class="fbtn" data-asgfolder="${escapeHtml(cn)}">과제</button></div>`).join('');
  }

  box.innerHTML = html;
  updateLmsBadge();
}
// 공지 한 줄(A안): 안 읽음 점 · 제목(안 읽으면 굵게) / 아래 한 줄에 과목 · 올린 날짜 · 마감 D-day 칩
function dueChipHtml(c) {
  return c ? `<span class="n-due ${c.tone}" title="${escapeHtml(c.title)}">${escapeHtml(c.label)}</span>` : '';
}
function noticeRow(n, showCourse) {
  const cn = cleanCourse(n.courseName);
  const unread = !isRead(n.id);
  const N = window.LmsNotices, today = todayStr();
  const chip = N ? N.deadlineChip(N.parseDeadline(n.title, n.date, today), today) : null;
  const posted = N ? N.postedLabel(n.date, today) : (n.date || '');
  return `<div class="notice ${unread ? 'is-unread' : ''}" data-open="${escapeHtml(n.url)}" data-nid="${escapeHtml(n.id)}">
    <span class="n-dot">${unread ? '<span class="unread-dot" aria-label="안 읽음"></span>' : ''}</span>
    <div class="n-main">
      <span class="n-title" title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</span>
      <div class="n-meta">
        ${showCourse ? `<span class="n-course" title="${escapeHtml(cn)}">${escapeHtml(cn || 'LMS')}</span>` : ''}
        ${posted ? `<span class="n-date" title="${escapeHtml(n.date || '')}">${escapeHtml(posted)}</span>` : ''}
        ${dueChipHtml(chip)}
      </div>
    </div>
  </div>`;
}

// 읽음 상태
function isRead(id) { return state.readIds.includes(id); }
function markRead(id) { if (id && !state.readIds.includes(id)) { state.readIds.push(id); if (state.readIds.length > 1000) state.readIds = state.readIds.slice(-800); persist({ readIds: state.readIds }); } }
function unreadCount() { return allNotices().filter((n) => !isRead(n.id)).length; }
function updateLmsBadge() {
  const btn = document.querySelector('.tabs button[data-tab="lms"]'); if (!btn) return;
  const n = unreadCount() + ((state.newMaterials && state.newMaterials.length) || 0);
  btn.classList.toggle('has-badge', n > 0);
  btn.setAttribute('data-badge', n > 99 ? '99+' : String(n));
}

async function lmsLogin() {
  $('lms-status').textContent = '로그인 중… 창이 뜨면 직접 로그인해주세요';
  const r = await window.api.lmsLogin();
  if (r && r.auto) showToast('저장된 정보로 LMS에 자동 로그인했어요');
  else state._credBrokenToast = false;
  await doLmsRefresh(false);
  renderSummary();   // 로그인 안내 띠 갱신
  loadLmsRemember();  // 방금 기억한 학번 표시
}
// 새로고침 결과에서 '새로 제출된' LMS 과제를 감지해 완료로 기록(+축하).
// 완료 기록은 state.lmsDone에 영구 저장 → 목록에서 사라져도 기록 탭에 남는다.
function detectLmsSubmissions(prevById) {
  const asg = (state.lms && state.lms.assignments) || [];
  let changed = false;
  const transitioned = [];
  asg.forEach((a) => {
    if (!a.submitted) return;
    if (lmsManualDone(a.id)) { state.lmsDone[a.id] = { ...state.lmsDone[a.id], manual: false }; changed = true; return; }   // 직접 완료했던 것이 실제로 제출됨: 기록 유지, 축하는 안 함
    if (!state.lmsDone[a.id]) {
      state.lmsDone[a.id] = { title: a.title, courseName: a.courseName, doneAt: Date.now() };
      changed = true;
      const prev = prevById[a.id];
      if (prev && !prev.submitted) transitioned.push(a); // 이번에 진짜 제출된 것만 축하
    }
  });
  if (changed) persist({ lmsDone: state.lmsDone });
  if (transitioned.length) {
    const cn = cleanCourse(transitioned[0].courseName) || 'LMS';
    showToast(transitioned.length === 1 ? `✅ ${cn} 과제 제출 완료!` : `✅ 과제 ${transitioned.length}개 제출 완료!`);
    transitioned.slice(0, 3).forEach((a) => window.api.notify('과제 제출 완료', `${cleanCourse(a.courseName) || 'LMS'} · ${a.title}`));
    if (currentTab === 'stats') renderStats();
  }
}

// 새 수업 자료를 감지해 자동 다운로드(바탕화면\Studeck\수업자료\과목) + "새로 받은 자료"에 기록.
// 수업자료는 Git과 독립적으로 신규 다운로드·하루 1회 변경 확인. 수동 새로고침은 즉시 재확인.
// 파일명 중복은 main에서 방지(existed), 변경분은 같은 위치 덮어쓰기(changed).
async function syncDownloads(list, doneMap, kind, force) {
  if (kind === 'assign' && state.syncEnabled && !state.syncReady) return { gotNew: [], changed: [] };
  const DAY = 24 * 60 * 60 * 1000, now = Date.now();
  let cand = (list || []).filter((m) => m && m.url);
  if (!force) cand = cand.filter((m) => state.matCourses[m.courseId] !== false); // 제외 과목만 빼고 전부
  const items = [];
  // 경로별 주인: 같은 경로를 여러 항목이 쓰면 가장 먼저 받은 항목만 그 경로를 갖고, 나머지는 새 이름으로 다시 받는다
  const owner = {};
  Object.entries(doneMap).sort((a, b) => (a[1].at || 0) - (b[1].at || 0)).forEach(([url, r]) => { if (r && r.path && !r.same) { const k = r.path.toLowerCase(); if (!owner[k]) owner[k] = url; } });
  const avoidFor = (url) => Object.entries(owner).filter(([, u]) => u !== url).map(([p]) => p);
  cand.forEach((m) => {
    let rec = doneMap[m.url];
    const course = cleanCourse(m.courseName) || '기타';
    // 수업자료만: 다른 항목과 겹친 경로 → 새 이름으로(과제는 같은 이름 재제출이면 덮어쓰는 게 맞음)
    // (내용이 똑같아 다른 항목의 파일을 같이 쓰는 기록(same)은 그대로 둔다 — 또 받으면 같은 파일이 두 개 생김)
    if (kind === 'material' && rec && rec.path && !rec.same && owner[rec.path.toLowerCase()] !== m.url) rec = null;
    // 과제인데 기록 경로가 '수업자료' 폴더면(옛 버그로 잘못 저장됨) 신규로 재수집 — 과제 폴더 이름은 사용자가 바꿀 수 있어서 '과제'로 검사하지 않음
    const wrongFolder = rec && rec.path && kind === 'assign' && /[\\/]수업자료[\\/]/.test(rec.path);
    if (!rec || wrongFolder) items.push({ url: m.url, course, title: m.title, kind, mode: 'new', avoid: kind === 'material' ? avoidFor(m.url) : [] });
    else if (rec.missing && !force) return;   // 사용자 폴더에서 지운 자료: 다시 확인하지 않음
    else if (kind === 'assign' || force || !rec.checkedAt || (now - rec.checkedAt) > DAY) items.push({ url: m.url, course, title: m.title, kind, mode: 'recheck', dest: rec.path, sig: rec.sig, shared: !!rec.same, avoid: kind === 'material' ? avoidFor(m.url) : [] });
  });
  if (!items.length) return { gotNew: [], changed: [] };
  const byUrl = {}; items.forEach((it) => (byUrl[it.url] = it));
  let results = [];
  try { results = (await window.api.lmsDownload(items)) || []; } catch (e) { return { gotNew: [], changed: [] }; }
  const gotNew = [], changed = [];
  results.forEach((r) => {
    if (!r || !r.ok) return;
    const it = byUrl[r.url]; if (!it) return;
    const prev = doneMap[r.url];
    doneMap[r.url] = { course: it.course, title: r.filename || it.title, path: r.path, at: (prev && prev.at) || now, sig: r.sig, checkedAt: now, ...(r.same ? { same: true } : {}), ...(r.missing ? { missing: true } : {}) };
    if (r.changed && it.mode === 'recheck') changed.push({ course: it.course, title: r.filename || it.title, at: now, kind, changed: true });
    else if (!prev && !r.existed) gotNew.push({ course: it.course, title: r.filename || it.title, at: now, kind });
  });
  return { gotNew, changed };
}
async function downloadNewMaterials(force) {
  if (!state.autoDownload && !force) return;
  const mat = await syncDownloads((state.lms && state.lms.materials) || [], state.materialsDone, 'material', force);
  const asg = await syncDownloads((state.lms && state.lms.assignFiles) || [], state.assignDone, 'assign', force);
  const gotNew = [...mat.gotNew, ...asg.gotNew], changed = [...mat.changed, ...asg.changed];
  if (!gotNew.length && !changed.length) { persist({ materialsDone: state.materialsDone, assignDone: state.assignDone }); return; }
  const tagged = [...changed, ...gotNew];
  state.newMaterials = [...tagged, ...state.newMaterials].slice(0, 50);
  persist({ materialsDone: state.materialsDone, assignDone: state.assignDone, newMaterials: state.newMaterials });
  const parts = [];
  const newMat = gotNew.filter((g) => g.kind !== 'assign').length, newAsg = gotNew.filter((g) => g.kind === 'assign').length;
  if (newMat) parts.push(`새 자료 ${newMat}개`);
  if (newAsg) parts.push(`새 과제 ${newAsg}개`);
  if (changed.length) parts.push(`수정 ${changed.length}개`);
  showToast(`📁 ${parts.join(' · ')}`);
  window.api.notify('LMS 파일 ' + tagged.length + '개 업데이트', tagged.slice(0, 5).map((g) => `${g.changed ? '[수정] ' : g.kind === 'assign' ? '[과제] ' : ''}${g.course} · ${g.title}`).join('\n'));
  updateLmsBadge();
  if (currentTab === 'lms') renderLms();
  scheduleGitSync();  // 새 파일 받았으면 GitHub 동기화 예약
}

// 학점 계산기: LMS 강좌 → 이번 학기 과목 목록, 학점·전공 여부는 강의계획서에서(하루 한 번, 새 과목만 실제로 읽음).
// 성적은 사용자가 직접 입력. 학점을 못 읽은 강좌(비교과 등)는 넣지 않는다.
let _gradesSyncAt = 0;
async function syncGradesFromLms(force) {
  if (!window.Gpa || !window.api.lmsCourseInfo) return;
  if (!force && Date.now() - _gradesSyncAt < 24 * 3600e3) return;
  const courses = ((state.lms && state.lms.courses) || []).filter((c) => c && c.id && c.name);
  if (!courses.length) return;
  _gradesSyncAt = Date.now();
  let info = {};
  try { info = (await window.api.lmsCourseInfo(courses.map((c) => c.id))) || {}; } catch (e) { return; }
  const byName = {};
  courses.forEach((c) => { const i = info[c.id]; if (i && i.credits) byName[cleanCourse(c.name) || c.name] = i; });
  const r = window.Gpa.syncTermCourses(state.grades, window.Gpa.currentTerm(), courses.map((c) => cleanCourse(c.name) || c.name), byName);
  if (r.changed) { state.grades = r.grades; persist({ grades: state.grades }); }
}
async function doLmsRefresh(silent) {
  if (!silent) $('lms-status').textContent = '동기화 중…';
  const res = await window.api.lmsRefresh();
  if (res.needLogin) {
    state.lms = res.lms || Object.assign({}, state.lms, { sessionValid: false });
    if (!silent && currentTab === 'lms') $('lms-status').innerHTML = res.credBroken ? '학교 비밀번호가 바뀐 것 같아요. <b>로그인</b>을 눌러 한 번만 다시 연동해주세요.' : '로그인이 필요합니다. <b>로그인</b>을 눌러주세요.';
    if (res.credBroken && !state._credBrokenToast) { state._credBrokenToast = true; showToast('LMS 자동 로그인 실패 — 비밀번호가 바뀌었으면 한 번만 다시 로그인해주세요'); }
    renderSummary();
    return;
  }
  if (res.error) { if (!silent) $('lms-status').textContent = '오류: ' + res.error; return; }
  const prevSeen = state.notifyState.seenNotices || [];
  const prevAssignById = {};
  ((state.lms && state.lms.assignments) || []).forEach((a) => { prevAssignById[a.id] = a; });
  state.lms = res.lms;
  detectLmsSubmissions(prevAssignById);
  const noticeTodos = syncNoticeTodos();
  if (noticeTodos) showToast(`새 공지 ${noticeTodos}개를 오늘 할 일에 넣었어요`);
  await downloadNewMaterials(!silent);
  syncGradesFromLms(!silent);   // 학점 계산기: 이번 학기 과목·학점 채우기(기다리지 않음)

  const notices = allNotices();
  if (!prevSeen.length && notices.length) {
    state.notifyState.seenNotices = notices.map((n) => n.id); saveNotifyState();
  } else {
    const fresh = notices.filter((n) => !prevSeen.includes(n.id));
    fresh.slice(0, 5).forEach((n) => window.api.notify('새 공지 · ' + cleanCourse(n.courseName), n.title));
    if (fresh.length) { state.notifyState.seenNotices = [...new Set([...prevSeen, ...notices.map((n) => n.id)])].slice(-400); saveNotifyState(); }
  }
  if (currentTab === 'lms') renderLms();
  rerenderTodoAreas();
  updateLmsBadge();
  renderSummary();   // 로그인 안내 띠·남은 개수 갱신
}
// 로그인이 풀렸다고 표시된 상태에서 앱으로 돌아오면(창 포커스·화면 보임) 실제 세션을 다시 확인해
// 이미 로그인돼 있으면 바로 새로고침한다. 30초에 한 번만.
let _lmsRecheckAt = 0;
async function recheckLmsSession() {
  if (!(state.lms && state.lms.sessionValid === false)) return;
  if (Date.now() - _lmsRecheckAt < 30000) return;
  _lmsRecheckAt = Date.now();
  const s = await window.api.lmsStatus().catch(() => null);
  if (s && s.valid) await doLmsRefresh(true);
}
window.addEventListener('focus', recheckLmsSession);
document.addEventListener('visibilitychange', () => { if (!document.hidden) recheckLmsSession(); });

// =====================================================================
// 기록 (완료 통계)
// =====================================================================
// 완료 항목 통합: 내가 체크한 할 일 + 제출 완료된 LMS 과제(state.lmsDone).
// LMS 완료는 lmsDone에 영구 저장되어 과제가 목록에서 사라져도 기록에 남는다.
function completedItems() {
  const out = state.todos.filter((t) => t.done && t.doneAt)
    .map((t) => ({ kind: 'todo', id: t.id, text: t.text, subject: t.subject || '기타', doneAt: t.doneAt }));
  const md = state.lmsDone || {};
  Object.keys(md).forEach((id) => {
    const r = md[id];
    if (r && r.doneAt) out.push({ kind: 'lms', id, text: r.title || '과제', subject: cleanCourse(r.courseName) || '기타', doneAt: r.doneAt });
  });
  return out;
}
// 돌아보기(review.js) 입력: 앱 상태를 계산용 모양으로
function reviewData() {
  const lms = ((state.lms && state.lms.assignments) || []).map((a) => ({ id: a.id, title: a.title, course: cleanCourse(a.courseName) || null, due: a.due, submitted: !!a.submitted || lmsManualDone(a.id) }));
  const lmsDone = {};
  Object.entries(state.lmsDone || {}).forEach(([id, r]) => { if (r) lmsDone[id] = { doneAt: r.doneAt, title: r.title, course: cleanCourse(r.courseName) || null }; });
  // 출석: 이미 시작한 수업 주차만(자동 출석 포함)
  const attendance = {};
  if (attStartMonday()) for (const c of attSubjects()) {
    const list = [];
    for (let w = 1; w <= ATT_WEEKS; w++) { const cs = classStartDateTime(c, w); if (cs ? cs.getTime() <= Date.now() : (state.attendance.overrides[c] || {})[w] !== undefined) { const v = effectiveAtt(c, w); if (v) list.push(v); } }
    attendance[c] = list;
  }
  return { todos: state.todos, lms, lmsDone, sessions: (state.focus && state.focus.sessions) || [], courses: state.timetableSubjects || [], attendance, events: state.events || [] };
}
// 미룬 일 정리함 동작: tomorrow | weekend | date(YYYY-MM-DD) | skip | delete
function reviewAct(id, action, date) {
  const t = state.todos.find((x) => x.id === id); if (!t) return false;
  const today = todayStr();
  if (action === 'tomorrow') deferTodo(id, addDaysStr(today, 1));
  else if (action === 'weekend') { const d = new Date(); const toSat = (6 - d.getDay() + 7) % 7 || 7; deferTodo(id, addDaysStr(today, toSat)); }
  else if (action === 'date' && date) deferTodo(id, date);
  else if (action === 'skip') { t.skipped = true; t.doneAt = Date.now(); saveTodos(); rerenderTodoAreas(); }
  else if (action === 'delete') { state.todos = state.todos.filter((x) => x.id !== id); saveTodos(); rerenderTodoAreas(); }
  else return false;
  return true;
}
function renderStats() {
  const today = todayStr();
  const done = completedItems();
  const total = done.length;
  const doneDates = new Set(done.map((t) => fmtD(new Date(t.doneAt))));

  // 이번 주(월요일 기준)
  const ws = todayMidnight(); ws.setDate(ws.getDate() - ((ws.getDay() + 6) % 7));
  const wsStr = fmtD(ws);
  const week = done.filter((t) => fmtD(new Date(t.doneAt)) >= wsStr).length;

  // 연속 달성
  let streak = 0; const d = todayMidnight();
  if (!doneDates.has(fmtD(d))) d.setDate(d.getDate() - 1);
  while (doneDates.has(fmtD(d))) { streak++; d.setDate(d.getDate() - 1); }

  let html = `<div class="stat-hero">
    <div class="stat-card"><div class="stat-num accent">${week}</div><div class="stat-label">이번 주 완료</div></div>
    <div class="stat-card"><div class="stat-num ok">${total}</div><div class="stat-label">누적 완료</div></div>
    <div class="stat-card"><div class="stat-num warn">${streak}</div><div class="stat-label">연속 달성(일)</div></div>
  </div>`;

  // 공부 시간은 '집중 기록' 한곳에서 본다(2차 디자인). 여기서는 바로 가는 줄만
  html += `<button type="button" class="sd-menu-row" data-open-records><span class="sd-menu-icon"><span class="sd-ico" data-icon="chart-no-axes-column" aria-hidden="true"></span></span><span class="sd-grow"><strong>공부 시간은 집중 기록에서</strong><span class="sd-muted">일·주·월 공부 시간, 과목 비율, 세션</span></span><span class="sd-ico" data-icon="chevron-right" aria-hidden="true"></span></button>`;

  // 이월(밀린) 할 일 현황 — 자동 이월과 맞물림
  const deferred = state.todos.filter((t) => !t.done && !t.skipped && t.origDue).length;
  if (deferred) html += `<div class="study-line defer-line">${ICO.repeat} 이월된 할 일 <b>${deferred}</b>개 — 오늘 목록으로 옮겨져 있어요</div>`;

  // 넘긴 할 일 (부드럽게 남겨둔 미완료)
  const skippedList = state.todos.filter((t) => t.skipped).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  if (skippedList.length) {
    html += `<div class="sec-head first">넘긴 할 일 <span style="color:var(--muted);font-weight:600;">${skippedList.length}</span></div>`;
    html += skippedList.slice(0, 10).map((t) => `<div class="done-item skip"><span class="di-check skip">${ICO.x}</span>
      <span class="di-text" title="${escapeHtml(t.text)}">${escapeHtml(t.text)}</span>
      ${t.subject ? `<span class="subj-chip">${escapeHtml(t.subject)}</span>` : ''}
      <span class="di-undo" data-restore="${escapeHtml(t.id)}" title="되돌리기">${ICO.undo}</span></div>`).join('');
  }

  // 완료 잔디(히트맵) — 최근 12주
  html += `<div class="sec-head first">완료 잔디 (최근 12주)</div>` + heatmapHtml(done);

  if (!total) {
    html += '<div class="empty-note">아직 완료한 할 일이 없어요. 하나씩 체크하거나 LMS 과제를 제출하면 여기에 기록이 쌓여요. 💪</div>';
    $('stats-content').innerHTML = html;
    return;
  }

  // 과목별 완료
  const bySubj = {};
  done.forEach((t) => { const k = t.subject || '기타'; bySubj[k] = (bySubj[k] || 0) + 1; });
  const names = Object.keys(bySubj).sort((a, b) => bySubj[b] - bySubj[a]);
  const max = Math.max(...names.map((n) => bySubj[n]));
  html += `<div class="sec-head first">과목별 완료 <span style="color:var(--muted);font-weight:600;">· 과목명을 눌러 펼치기</span></div>`;
  html += names.map((n) => {
    const open = !!state.statsOpenSubj[n];
    let row = `<div class="stat-bar-row clickable" data-subjrow="${escapeHtml(n)}">
      <span class="stat-bar-name" title="${escapeHtml(n)}">${escapeHtml(n)}</span>
      <span class="stat-bar-track"><span class="stat-bar-fill" style="width:${Math.round(bySubj[n] / max * 100)}%;background:${colorFor(n)}"></span></span>
      <span class="stat-bar-val">${bySubj[n]}</span>
    </div>`;
    if (open) {
      const items = done.filter((t) => (t.subject || '기타') === n).sort((a, b) => b.doneAt - a.doneAt);
      row += `<div class="subj-done-list">` + items.map((t) => {
        const dd = new Date(t.doneAt);
        return `<div class="subj-done-item">${t.kind === 'lms' ? '<span class="lms-badge">LMS</span>' : ''}<span class="sd-text" title="${escapeHtml(t.text)}">${escapeHtml(t.text)}</span><span class="sd-date">${dd.getMonth() + 1}/${dd.getDate()}</span></div>`;
      }).join('') + `</div>`;
    }
    return row;
  }).join('');

  // 최근 완료
  const recent = done.slice().sort((a, b) => b.doneAt - a.doneAt).slice(0, 10);
  html += `<div class="sec-head" style="margin-top:12px;">최근 완료</div>`;
  html += recent.map((t) => {
    const dd = new Date(t.doneAt);
    const isLms = t.kind === 'lms';
    return `<div class="done-item"><span class="di-check">${ICO.check}</span>
      ${isLms ? '<span class="lms-badge">LMS</span>' : ''}
      <span class="di-text" title="${escapeHtml(t.text)}">${escapeHtml(t.text)}</span>
      <span class="di-date">${dd.getMonth() + 1}/${dd.getDate()}</span>
      ${isLms ? '' : `<span class="di-undo" data-undo="${t.id}" title="되돌리기">${ICO.undo}</span>`}</div>`;
  }).join('');

  $('stats-content').innerHTML = html;
}

// 완료 잔디 히트맵 (최근 12주)
function heatmapHtml(done) {
  const counts = {};
  done.forEach((t) => { const d = fmtD(new Date(t.doneAt)); counts[d] = (counts[d] || 0) + 1; });
  const end = todayMidnight();
  const start = new Date(end); start.setDate(start.getDate() - end.getDay() - 11 * 7); // 12주, 일요일 정렬
  const today = todayStr();
  let cols = '';
  for (let w = 0; w < 12; w++) {
    let cells = '';
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start); cur.setDate(start.getDate() + w * 7 + d);
      const ds = fmtD(cur);
      if (ds > today) { cells += '<div class="heat-cell empty"></div>'; continue; }
      const c = counts[ds] || 0;
      const lv = c === 0 ? 0 : c === 1 ? 1 : c === 2 ? 2 : 3;
      cells += `<div class="heat-cell l${lv}" title="${ds} · ${c}개"></div>`;
    }
    cols += `<div class="heat-col">${cells}</div>`;
  }
  return `<div class="heat-scroll"><div class="heat">${cols}</div></div>`;
}

// =====================================================================
// 출석 (주차별 수동 관리)
// =====================================================================
const ATT_WEEKS = 15;
function attSubjects() { return [...new Set(state.timetableSubjects)]; }
function attStartMonday() {
  const s = parseDate(state.attendance.semesterStart);
  if (!s) return null;
  const m = new Date(s); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); // 그 주 월요일
  return m;
}
function subjectDays(subj) {
  const s = (state.timetableFull || []).find((x) => x.name === subj);
  if (!s) return [];
  return [...new Set((s.times || []).map((t) => t.day))].sort((a, b) => a - b);
}
// 그 주차의 첫 수업(가장 이른 요일·교시)의 시작 시각까지 반영한 Date. 공휴일은 건너뛰고, 그 주 수업이 모두 공휴일이면 null
function classStartDateTime(subj, week) {
  const mon = attStartMonday(); if (!mon) return null;
  const s = (state.timetableFull || []).find((x) => x.name === subj);
  if (!s || !s.times || !s.times.length) return null;
  const dayOf = (t) => { const x = new Date(mon); x.setDate(x.getDate() + (week - 1) * 7 + Number(t.day)); return x; };
  const ft = s.times.slice().sort((a, b) => a.day - b.day || a.start - b.start).find((t) => !holidayName(fmtD(dayOf(t))));
  if (!ft) return null;
  const d = new Date(mon);
  d.setDate(d.getDate() + (week - 1) * 7 + Number(ft.day));
  d.setHours(0, 0, 0, 0);
  d.setMinutes(toMin(ft.start)); // 자정 기준 분 → 실제 수업 시작 시각
  return d;
}
function defaultAtt(subj, week) {
  const cs = classStartDateTime(subj, week); if (!cs) return '';
  // 그날이 아니라 '수업 시작 시각'이 지나야 자동 출석
  return cs.getTime() <= Date.now() ? '출석' : '';
}
function effectiveAtt(subj, week) {
  const ov = state.attendance.overrides[subj] || {};
  return ov[week] !== undefined ? ov[week] : defaultAtt(subj, week);
}
// 출석 칸 누르기: 출석 → 지각 → 결석 → 미정 → 자동(attendance.js). 공결·병결은 우클릭·길게 눌러 고른다
function setAtt(subj, week, value) {
  const ov = state.attendance.overrides;
  ov[subj] = ov[subj] || {};
  if (value === undefined) delete ov[subj][week]; else ov[subj][week] = value;
  persist({ attendance: state.attendance });
  renderAttendance();
}
function cycleAtt(subj, week) {
  const cur = (state.attendance.overrides[subj] || {})[week];
  setAtt(subj, week, Attendance.next(cur, defaultAtt(subj, week)));
}
function openAttMenu(subj, week, x, y) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover menu'; popEl.setAttribute('role', 'menu');
  const head = document.createElement('div'); head.className = 'opt-head'; head.textContent = `${subj} · ${week}주차`; popEl.appendChild(head);
  const cur = effectiveAtt(subj, week);
  const add = (label, value) => { const o = document.createElement('div'); o.className = 'opt' + (value === cur ? ' active' : ''); o.setAttribute('role', 'menuitem'); o.textContent = label;
    o.onclick = () => { closePopover(); setAtt(subj, week, value); }; popEl.appendChild(o); };
  Attendance.MAIN.forEach((v) => add(v, v));
  const sep = () => { const d = document.createElement('div'); d.className = 'opt-sep'; popEl.appendChild(d); };
  sep(); Attendance.EXCUSED.forEach((v) => add(Attendance.info(v).label, v));
  sep(); add(defaultAtt(subj, week) ? '자동(수업 시작하면 출석)' : '자동(수업 전)', undefined);
  $('app').appendChild(popEl); placeAtCursor(x, y);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
function renderAttendance() {
  const box = $('att-grid'); if (!box) return;
  const si = $('att-start'); if (si) si.value = state.attendance.semesterStart || '';
  const subs = attSubjects();
  if (!subs.length) { box.innerHTML = '<div class="empty-note">시간표를 먼저 등록하면 과목별 출석표가 만들어져요.<br/>(시간표 탭 → 강의계획서 PDF 가져오기 또는 시간 직접 입력)</div>'; return; }
  if (!state.attendance.semesterStart) { box.innerHTML = '<div class="empty-note">위에서 <b>개강일</b>을 한 번 정해주세요.<br/>지난 수업은 자동 출석으로 채워지고, 지각·결석·미정은 칸을 눌러, 공결·병결(출석 인정)은 우클릭으로 바꿔요.</div>'; return; }
  let head = '<tr><th class="att-name-h">과목</th>';
  for (let w = 1; w <= ATT_WEEKS; w++) head += `<th>${w}</th>`;
  head += '<th class="att-sum-h">결석</th></tr>';
  let rows = '';
  subs.forEach((subj) => {
    let absent = 0, cells = '';
    for (let w = 1; w <= ATT_WEEKS; w++) {
      const stt = effectiveAtt(subj, w);
      if (stt === '결석') absent++;
      const inf = Attendance.info(stt);
      cells += `<td><div class="att-cell ${inf ? inf.cls : ''}" data-subj="${escapeHtml(subj)}" data-week="${w}" title="${w}주차 ${inf ? inf.label : classStartDateTime(subj, w) ? '수업 전' : '공휴일'} · 누르면 바꾸기, 우클릭하면 출석 인정(공결·병결)">${inf ? inf.short : ''}</div></td>`;
    }
    rows += `<tr><td class="att-name" title="${escapeHtml(subj)}">${escapeHtml(subj)}</td>${cells}<td class="att-sum ${absent >= 3 ? 'warn' : ''}">${absent}</td></tr>`;
  });
  box.innerHTML = `<div class="att-legend">눌러서 변경 · <span class="lg ok">출</span>석 <span class="lg warn">지</span>각 <span class="lg danger">결</span>석 <span class="lg unknown">?</span>미정 · 우클릭: <span class="lg info">공</span>·<span class="lg info">병</span> 출석 인정</div><div class="att-scroll"><table class="att-table">${head}${rows}</table></div>`;
}

// =====================================================================
// 알림 스케줄러
// =====================================================================
function fired(key) { return state.notifyState.firedIds.includes(key); }
function markFired(key) {
  state.notifyState.firedIds.push(key);
  if (state.notifyState.firedIds.length > 500) state.notifyState.firedIds = state.notifyState.firedIds.slice(-400);
  saveNotifyState();
}
function checkNotifications() {
  const today = todayStr();
  // 아침 요약: 설정된 시각(기본 08시) 이후, 하루 1회
  if (state.notifyState.lastSummaryDate !== today && new Date().getHours() >= (state.notifyPrefs.morningHour || 0)) {
    buildMorningSummary();
    state.notifyState.lastSummaryDate = today; saveNotifyState();
  }
  state.events.forEach((ev) => {
    const d = daysUntil(ev.start); if (d === null) return;
    const key = `ev:${ev.id}:${today}`;
    if (d >= 0 && d <= (ev.remindDaysBefore || 0) && !fired(key)) {
      window.api.notify('일정 알림', `${ev.title} — ${d === 0 ? '오늘' : 'D-' + d}`); markFired(key);
    }
  });
  // 수업 시작 10분 전 알림(시간표 기준, 학기 중에만 — 공휴일과 방학(개강일을 안 넣었어도)에는 알리지 않는다)
  if (state.notifyPrefs.classAlerts !== false && window.FreeTime && !holidayName(today) && (!window.Semester || Semester.inSession(semesterState(), today))) {
    window.FreeTime.upcomingClasses(state.timetableFull, Date.now(), 10).forEach((c) => {
      if (fired(c.key)) return;
      window.api.notify(`${c.inMin}분 뒤 수업`, `${c.name}${c.place ? ' · ' + c.place : ''}`); markFired(c.key);
    });
  }
  if (state.notifyPrefs.deadlineAlerts === false) return;
  activeItems().filter((i) => !i.done && i.due).forEach((it) => {
    const when = TodoDates.remind(it, today);   // 마감 당일과 다음 날만. 그 뒤엔 아침 요약의 개수로만
    const key = `${it.kind}:${it.id}:${today}`;
    if (when && !fired(key)) {
      const where = it.subject ? `[${it.subject}] ` : '';
      window.api.notify(it.kind === 'lms' ? '과제 마감' : '할 일 마감', `${where}${it.text} — ${when === 'today' ? '오늘 마감' : '기한 지남'}`);
      markFired(key);
    }
  });
}
function buildMorningSummary() {
  const parts = [];
  const todayEvents = state.events.filter((ev) => {
    const s = daysUntil(ev.start), e = ev.end ? daysUntil(ev.end) : null;
    return s !== null && s <= 0 && (e === null ? s === 0 : e >= 0);
  });
  const dueToday = activeItems().filter((i) => !i.done && daysUntil(i.due) !== null && daysUntil(i.due) <= 0);
  if (todayEvents.length) parts.push(`오늘 일정 ${todayEvents.length}건`);
  if (dueToday.length) parts.push(`마감·지난 할 일 ${dueToday.length}건`);
  window.api.notify('오늘 요약', parts.length ? parts.join(' · ') : '오늘 마감/일정 없음. 좋은 하루!');
}

let lastTickDate = todayStr();
function tick() {
  checkNotifications();
  const changed = todayStr() !== lastTickDate;
  lastTickDate = todayStr();
  if (changed) { rolloverOverdue(); tidyNoticeTodos(); }  // 자정 넘겨 켜둔 경우 지난 할 일 이월
  if (currentTab === 'todos' || currentTab === 'lms') reRenderDynamic();
  else if (changed && (currentTab === 'schedule' || currentTab === 'stats')) reRenderDynamic();
  renderSummary();
}
function reRenderDynamic() {
  const v = $('view-' + currentTab); const top = v ? v.scrollTop : 0;
  if (currentTab === 'todos') renderTodos();
  else if (currentTab === 'schedule') renderCalendar();
  else if (currentTab === 'lms') renderLms();
  else if (currentTab === 'stats') renderStats();
  if (v) v.scrollTop = top;
}

// =====================================================================
// 이벤트 바인딩
// =====================================================================
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
$('btn-settings').onclick = openSettings;
$('btn-min').onclick = () => window.api.minimize();
$('btn-mini').onclick = toggleMini;
$('btn-close').onclick = requestQuit;
$('sync-now').onclick = () => state.syncEnabled ? initSync() : openSettings();
$('sync-resolve').onclick = openSyncConflicts;
window.api.onSyncStatus(showSyncStatus);
window.api.onRequestQuit(() => requestQuit());
// 첫 실행 안내(onboarding.js): 오늘 화면 위 '시작하기' 체크리스트. 실제로 하면 체크되고, 다 하거나 닫으면 사라진다
function renderOnboarding() {
  const box = $('onboard'); if (!box || !window.Onboarding || !state.semesterReady) return;   // 설정을 다 읽은 뒤에만
  const s = { lms: state.lms, timetableFull: state.timetableFull, todos: state.todos, onboarding: state.onboarding || {}, serverMode: SERVER_MODE, focusSessions: state.focus && state.focus.sessions };
  if (!s.onboarding.dismissed && !(s.onboarding.since <= Date.now())) { s.onboarding = state.onboarding = { ...s.onboarding, since: Onboarding.since(s) }; persist({ onboarding: state.onboarding }); }
  box.hidden = !Onboarding.visible(s); if (box.hidden) return;
  const list = Onboarding.steps(s), n = list.filter((x) => x.done).length;
  const ico = (name) => `<span class="sd-ico" data-icon="${name}" aria-hidden="true"></span>`;
  box.innerHTML = `<div class="onboard-head"><h2 id="onboard-title">Studeck 시작하기 <span class="sd-muted">${n}/${list.length}</span></h2>
      <button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-onboard-close>닫기</button></div>
    <div class="sd-progress" role="progressbar" aria-label="시작하기 진행" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${n}"><span style="--progress:${Math.round(n / list.length * 100)}%"></span></div>
    <ol class="onboard-steps">${list.map((x) => `<li class="${x.done ? 'done' : ''}"><button type="button" data-onboard="${x.id}" ${x.done ? 'aria-disabled="true"' : ''}>
      ${ico(x.done ? 'circle-check' : 'chevron-right')}<span class="sd-grow"><strong>${escapeHtml(x.title)}</strong>${x.done ? '' : `<span class="sd-muted">${escapeHtml(x.desc)}</span>`}</span></button></li>`).join('')}</ol>`;
}
function setOnboarding(patch) { state.onboarding = { ...(state.onboarding || {}), ...patch }; persist({ onboarding: state.onboarding }); renderOnboarding(); }
$('onboard').addEventListener('click', (e) => {
  if (e.target.closest('[data-onboard-close]')) { setOnboarding({ dismissed: true }); showToast('시작하기를 닫았어요. 사용법은 동아리 안내문에서 다시 볼 수 있어요.'); return; }
  const b = e.target.closest('[data-onboard]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
  const id = b.dataset.onboard;
  if (id === 'lms') lmsLogin();
  else if (id === 'timetable') window.Shell?.goNav('timetable');
  else if (id === 'todo') $('td-text')?.focus();
  else if (id === 'focus') window.Focus?.open();   // 공부 기록이 한 번 생기면 저절로 체크
  else if (id === 'club') { setOnboarding({ clubVisited: true }); window.Shell?.goNav('club'); }
});
document.querySelector('#nav [data-nav="club"]')?.addEventListener('click', () => { if (!(state.onboarding || {}).clubVisited) setOnboarding({ clubVisited: true }); });
// 새 학기 도우미(semester.js): 3월·9월이 되면 오늘 화면에 '새 학기 준비' 카드. 지난 학기 시간표·출석은 보관함으로
function semesterState() { return { currentTerm: state.currentTerm, timetableFull: state.timetableFull, attendance: state.attendance, semesterArchive: state.semesterArchive, semesterSnooze: state.semesterSnooze }; }
function applySemester(patch) {
  Object.assign(state, patch);
  if ('timetableFull' in patch) renderTimetable(state.timetableFull || []);
  if ('attendance' in patch) renderAttendance();
  persist(patch);
  renderSemesterCard();
}
function renderSemesterCard() {
  const box = $('semester-card'); if (!box || !window.Semester || !state.semesterReady) return;   // 설정을 다 읽기 전에 학기를 기록하면 안내가 영영 안 뜬다
  let c = Semester.check(semesterState(), todayStr());
  if (c.setTerm && c.setTerm !== state.currentTerm) { state.currentTerm = c.setTerm; persist({ currentTerm: c.setTerm }); c = Semester.check(semesterState(), todayStr()); }   // 학기를 처음 기록한 직후에도 바로 안내
  box.hidden = !c.prompt; if (!c.prompt) return;
  box.innerHTML = `<div class="onboard-head"><h2 id="semester-title">${escapeHtml(c.kind === 'end' ? c.fromLabel + '가 끝났어요' : c.toLabel + '가 시작됐어요')}</h2>
      <button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-sem-later>나중에</button></div>
    <p class="sd-muted" style="margin:0">${escapeHtml(c.fromLabel)} 시간표·출석을 '지난 학기 기록'에 보관하고 새 시간표를 넣을 수 있게 비워요. 할 일·공부 기록·자료 폴더는 그대로예요.</p>
    <div class="sd-row" style="justify-content:flex-start;gap:8px"><button type="button" class="sd-btn sd-btn-small sd-btn-primary" data-sem-start>${c.kind === 'end' ? '지난 학기로 보관하기' : '새 학기 준비하기'}</button></div>`;
}
$('semester-card').addEventListener('click', async (e) => {
  if (e.target.closest('[data-sem-later]')) { const days = Semester.check(semesterState(), todayStr()).kind === 'end' ? 14 : 3; state.semesterSnooze = addDaysStr(todayStr(), days); persist({ semesterSnooze: state.semesterSnooze }); renderSemesterCard(); showToast(`${days}일 뒤에 다시 알려 드릴게요.`); return; }
  if (!e.target.closest('[data-sem-start]')) return;
  const c = Semester.check(semesterState(), todayStr()); if (!c.prompt) return;
  if (!(await UI.confirm({ title: c.kind === 'end' ? `${c.fromLabel}를 보관할까요?` : `${c.toLabel}를 시작할까요?`, body: `${c.fromLabel} 시간표(${state.timetableFull.length}과목)와 출석 기록을 지난 학기 기록에 보관하고 비워요. 언제든 설정 › 학습 › 지난 학기 기록에서 다시 볼 수 있어요.`, ok: c.kind === 'end' ? '보관하기' : '새 학기 시작' }))) return;
  const before = semesterState();
  applySemester(Semester.start(before, todayStr()));
  showToast(c.kind === 'end' ? `${c.fromLabel}를 보관했어요. 다음 시간표가 나오면 넣어 주세요.` : `${c.toLabel}를 시작했어요. 시간표를 넣어 주세요.`, '실행 취소', () => applySemester(Semester.undo({ ...semesterState() }, c.from)));
  window.Shell?.goNav('timetable');
});
function openSemesterArchive() {
  const list = Semester.summary(semesterState());
  const s = UI.sheet('지난 학기 기록', list.length ? `<div class="sd-stack">${list.map((a) => `<div class="frow sd-file-row" data-term="${escapeHtml(a.term)}"><div class="sd-grow"><strong>${escapeHtml(a.label)}</strong>
      <span class="sd-muted">${a.subjects.length}과목${a.subjects.length ? ' · ' + escapeHtml(a.subjects.slice(0, 4).join(', ')) + (a.subjects.length > 4 ? ' 외' : '') : ''} · 결석 ${a.absent} · 지각 ${a.late}</span></div>
      <button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-sem-restore>이 학기로 되돌리기</button></div>`).join('')}</div>`
    : '<p class="sd-muted">아직 보관한 학기가 없어요. 3월·9월에 새 학기를 시작하면 지난 시간표·출석이 여기 보관돼요.</p>');
  s.el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sem-restore]'); if (!b) return;
    const term = b.closest('[data-term]').dataset.term;
    if (!(await UI.confirm({ title: `${Semester.termLabel(term)}로 되돌릴까요?`, body: '지금 시간표·출석을 지우고 그 학기 시간표·출석을 다시 꺼내요. 잘못 시작했을 때만 쓰세요.', ok: '되돌리기', danger: true }))) return;
    applySemester(Semester.undo(semesterState(), term)); s.close(); showToast(`${Semester.termLabel(term)}로 되돌렸어요.`);
  });
}
$('btn-semester-archive').onclick = openSemesterArchive;
// 새 버전 업그레이드 띠(updater.js): 있으면 오늘 화면 위에. 누르면 받기 → 다 받으면 저장·동기화 뒤 설치하고 다시 시작
function showUpdate(st) {
  const b = $('update-banner'); if (!b || !st) return;
  const show = ['available', 'downloading', 'ready', 'installing'].includes(st.state);
  b.hidden = !show; if (!show) return;
  const v = st.version ? `v${st.version}` : '새 버전';
  const manual = st.mode === 'manual';
  b.setAttribute('aria-busy', String(st.state === 'downloading' || st.state === 'installing'));
  $('update-title').textContent = st.state === 'downloading' ? `${v} 받는 중… ${st.percent || 0}%` : st.state === 'ready' || st.state === 'installing' ? `${v} 설치 중… 곧 다시 시작해요` : `새 버전 ${v}이 있어요`;
  $('update-desc').textContent = st.error || (manual ? '눌러서 내려받기 페이지를 열어요. 받은 파일로 설치하면 돼요.' : st.state === 'available' ? `지금 v${st.current}. 누르면 받아서 설치하고 다시 시작해요(할 일·설정은 그대로).` : '저장하고 동기화한 뒤 설치해요.');
  $('update-btn').textContent = manual ? '받으러 가기' : st.state === 'available' ? '업그레이드' : st.state === 'downloading' ? `${st.percent || 0}%` : '설치 중';
  // 다 받았으면 저장·동기화를 마친 뒤 설치(한 번만)
  if (st.state === 'ready' && !showUpdate.installing && showUpdate.requested) {
    showUpdate.installing = true;
    requestQuit(() => window.api.updateInstall()).finally(() => { showUpdate.installing = false; });
  }
}
if (window.api.onUpdateStatus) {
  window.api.onUpdateStatus(showUpdate);
  window.api.updateStatus().then(showUpdate).catch(() => {});
  $('update-banner').onclick = async () => {
    showUpdate.requested = true;
    const r = await window.api.updateStart();
    if (r && r.ready) window.api.updateStatus().then(showUpdate);
    else if (r && !r.ok && r.error) showToast(r.error);
  };
}
// 미니 목록도 아래 공용 할 일 핸들러를 사용합니다.
// 미니 모드에서도 우클릭 메뉴/더블클릭 편집 동작하게
$('mini-list').addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.todo'); if (!row) return;
  e.preventDefault(); openTodoMenu(row.dataset.kind, row.dataset.id, e.clientX, e.clientY);
});
$('mini-list').addEventListener('dblclick', (e) => {
  const ed = e.target.closest('[data-edit]'); if (ed) startEditTodo(ed.dataset.edit);
});

$('td-add').onclick = addTodo;
$('td-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.repeat) { e.preventDefault(); addTodo(); } });
$('chip-date').onclick = () => openDatePopover($('chip-date'));
$('chip-subject').onclick = () => openSubjectPopover($('chip-subject'));
$('chip-repeat').onclick = () => openRepeatPopover($('chip-repeat'));
$('td-search').addEventListener('input', () => { state.todoSearch = $('td-search').value; renderTodos(); });

$('cal-prev').onclick = () => { if (--state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderCalendar(); };
$('cal-next').onclick = () => { if (++state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderCalendar(); };
$('cal-today').onclick = () => { const n = new Date(); state.calYear = n.getFullYear(); state.calMonth = n.getMonth(); state.selectedDay = todayStr(); renderCalendar(); };

$('lms-login').onclick = lmsLogin;
$('lms-refresh').onclick = () => doLmsRefresh(false);
$('lms-readall').onclick = () => {
  allNotices().forEach((n) => { if (!state.readIds.includes(n.id)) state.readIds.push(n.id); });
  persist({ readIds: state.readIds }); renderLms(); updateLmsBadge();
};

$('summary').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tm]'); if (!b) return;
  if (b.dataset.tm === 'pause') pauseTimer();
  else if (b.dataset.tm === 'stop') stopTimer();
  else if (b.dataset.tm === 'start') openTimerStart(b);
});
// 집중 전용화면 컨트롤
$('focus-view').addEventListener('click', (e) => {
  if (e.target.closest('#fv-back')) { exitFocus(); renderSummary(); return; }   // 전체화면만 닫고 타이머는 계속
  if (e.target.closest('#fv-pause')) { pauseTimer(); renderFocus(); return; }
  if (e.target.closest('#fv-stop')) { stopTimer(); return; }                    // 종료+기록(자동 exitFocus)
});
// 시간표 과목 이름 ↔ LMS 강좌: 띄어쓰기 무시하고 같거나 한쪽이 다른 쪽을 포함하면 같은 과목으로 본다
// (시간표 '데이터 구조' ↔ LMS '데이터구조'). 자료 폴더 이름은 LMS 쪽 이름을 쓰므로 폴더도 이걸로 연다
function lmsCourseFor(name) {
  const sq = (v) => String(v || '').normalize('NFC').replace(/\s+/g, '');
  const want = sq(name); if (!want) return null;
  const list = ((state.lms && state.lms.courses) || []).map((c) => ({ name: cleanCourse(c.name), url: c.url })).filter((c) => c.name);
  return list.find((c) => sq(c.name) === want) || list.find((c) => sq(c.name).includes(want) || want.includes(sq(c.name))) || null;
}
// 시간표 수업 블록 클릭 → 수업자료·보조자료·과제가 있는 과목 폴더 열기
$('grid-wrap').addEventListener('click', (e) => {
  const blk = e.target.closest('.block'); if (!blk || !blk.dataset.subj) return;
  window.api.openStudeckFolder('subject', (lmsCourseFor(blk.dataset.subj) || {}).name || blk.dataset.subj);
});
// 시간표 수업 블록 우클릭 → LMS 바로가기·자료 폴더·집중·이 과목 할 일 등
$('grid-wrap').addEventListener('contextmenu', (e) => {
  const blk = e.target.closest('.block'); if (!blk || !blk.dataset.subj) return;
  e.preventDefault();
  openSubjectMenu(blk.dataset.subj, e.clientX, e.clientY);
});
function openSubjectMenu(subj, x, y) {
  closePopover();
  const lc = lmsCourseFor(subj), folderName = (lc && lc.name) || subj;
  popEl = document.createElement('div'); popEl.className = 'popover menu'; popEl.setAttribute('role', 'menu');
  const head = document.createElement('div'); head.className = 'opt-head'; head.textContent = subj; popEl.appendChild(head);
  const add = (label, fn, disabled) => { const o = document.createElement('div'); o.className = 'opt' + (disabled ? ' disabled' : ''); o.setAttribute('role', 'menuitem'); o.textContent = label;
    if (disabled) o.title = disabled; else o.onclick = () => { closePopover(); fn(); }; popEl.appendChild(o); };
  const sep = () => { const d = document.createElement('div'); d.className = 'opt-sep'; popEl.appendChild(d); };
  add('LMS 과목 페이지 열기', () => window.api.lmsOpen(lc.url), lc && lc.url ? '' : 'LMS에 로그인해 새로고침하면 연결돼요');
  sep();
  add('과목 폴더 열기', () => window.api.openStudeckFolder('subject', folderName));
  add('수업자료 폴더', () => window.api.openStudeckFolder('materials', folderName));
  add('보조자료 폴더', () => window.api.openStudeckFolder('aux', folderName));
  add('과제 폴더', () => window.api.openStudeckFolder('assignment', folderName));
  if (window.FileTree) add('내 자료에서 보기', () => openMyFilesPanel(folderName));
  sep();
  add('이 과목 집중 시작', () => startFocus('', subj));
  add('이 과목 할 일 보기', () => { window.Shell?.goNav('today'); const si = $('td-search'); if (si) { si.value = subj; si.dispatchEvent(new Event('input', { bubbles: true })); } });
  add('이 과목 완료한 일', () => openDoneSheet({ subject: subj }));
  sep();
  add('자료 저장 위치 설정', () => openMaterialLocationPanel());
  $('app').appendChild(popEl); placeAtCursor(x, y);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}

// 위임 클릭 (일반 목록 + 미니 목록 공용)
function onTodoListClick(e) {
  const expand = e.target.closest('[data-expand]');
  const addsub = e.target.closest('[data-addsub]');
  const subdel = e.target.closest('[data-subdel]');
  const play = e.target.closest('[data-play]');
  const star = e.target.closest('[data-star]');
  const starLms = e.target.closest('[data-star-lms]');
  const del = e.target.closest('[data-del]'); const open = e.target.closest('[data-open]');
  if (subdel) { const [id, i] = subdel.dataset.subdel.split(':'); const t = state.todos.find((x) => x.id === id); if (t && t.subs) { t.subs.splice(+i, 1); saveTodos(); renderList(); } return; }
  const subaddbtn = e.target.closest('[data-subaddbtn]');
  if (expand) { state.expandedTodos[expand.dataset.expand] = !state.expandedTodos[expand.dataset.expand]; renderList(); return; }
  if (addsub) { const id = addsub.dataset.addsub; state.expandedTodos[id] = true; state.subAddOpen = id; renderList(); focusSubAdd(); return; }
  if (subaddbtn) { state.subAddOpen = subaddbtn.dataset.subaddbtn; renderList(); focusSubAdd(); return; }
  if (star) { const t = state.todos.find((x) => x.id === star.dataset.star); if (t) { t.starred = !t.starred; saveTodos(); renderList(); } return; }
  if (starLms) { const id = starLms.dataset.starLms; const i = state.starredLms.indexOf(id); if (i >= 0) state.starredLms.splice(i, 1); else state.starredLms.push(id); persist({ starredLms: state.starredLms }); renderList(); return; }
  if (play) { startFocus(play.dataset.play, play.dataset.playSubj || null); return; }
  if (del) {
    const t = state.todos.find((x) => x.id === del.dataset.del); if (!t) return;
    UI.confirm({ title: '할 일을 지울까요?', body: `'${t.text}'${(t.subs || []).length ? `과 하위 할 일 ${t.subs.length}개` : ''}를 지워요.`, ok: '지우기', danger: true }).then((ok) => {
      if (!ok) return;
      state.todos = state.todos.filter((x) => x.id !== t.id); saveTodos(); renderList(); renderSummary();
    });
    return;
  }
  if (open) { window.api.lmsOpen(open.dataset.open); return; }
  const openNotice = e.target.closest('[data-opennotice]');
  if (openNotice) { openNoticeTodo(openNotice.dataset.opennotice); return; }
  // 할 일 칸을 클릭하면 아래 동작(하위 할 일·집중·삭제 등)을 펼친다. 마우스가 칸 밖으로 나가면 자동으로 접힘
  if (e.detail > 1 || e.target.closest('button, a, input, label, textarea, select, [contenteditable]')) return;   // 더블클릭(제목 수정)은 펼침 토글 안 함
  const row = e.target.closest('.sd-task');
  if (!row || !row.querySelector('.sd-task-actions')) return;
  const on = !row.classList.contains('show-actions');
  document.querySelectorAll('.sd-task.show-actions').forEach((x) => x.classList.remove('show-actions'));
  if (on) {
    row.classList.add('show-actions');
    row.addEventListener('mouseleave', () => row.classList.remove('show-actions'), { once: true });
  }
}
function onTodoListChange(e) {
  const sub = e.target.closest('[data-subtoggle]');
  if (sub) { const [id, i] = sub.dataset.subtoggle.split(':'); const t = state.todos.find((x) => x.id === id); if (t && t.subs && t.subs[+i]) { t.subs[+i].done = sub.checked; saveTodos(); renderList(); } return; }
  const lmsBox = e.target.closest('[data-lmsdone]');
  if (lmsBox) { const want = lmsBox.checked; lmsBox.checked = !want; setLmsManualDone(lmsBox.dataset.lmsdone, want).then((ok) => { if (!ok && lmsBox.isConnected) lmsBox.checked = !want; }); return; }
  const tog = e.target.closest('[data-toggle]'); if (tog) toggleTodo(tog.dataset.toggle, tog.checked);
}
function onTodoListKeydown(e) {
  if (e.isComposing || e.keyCode === 229 || e.repeat) return;
  const add = e.target.closest('[data-subadd]');
  if (!add) return;
  if (e.key === 'Enter') {
    const v = add.value.trim(); if (!v) return;
    const t = state.todos.find((x) => x.id === add.dataset.subadd);
    if (t) { t.subs = t.subs || []; t.subs.push({ text: v, done: false }); saveTodos(); state.subAddOpen = add.dataset.subadd; renderList(); focusSubAdd(); }
  } else if (e.key === 'Escape') {
    collapseSubAdd(add.dataset.subadd); renderList();
  }
}
['todo-list', 'mini-list'].forEach((id) => {
  $(id).addEventListener('click', onTodoListClick);
  $(id).addEventListener('change', onTodoListChange);
  $(id).addEventListener('keydown', onTodoListKeydown);
});
// 하위 항목 추가 취소: 입력을 비운 채 접을 때, 하위 항목이 하나도 없으면 패널까지 완전히 접는다
function collapseSubAdd(id) {
  state.subAddOpen = null;
  const t = state.todos.find((x) => x.id === id);
  if (t && !(t.subs && t.subs.length)) state.expandedTodos[id] = false;
}
// 하위 항목 입력이 비어 있는 채 포커스를 잃으면 접기(입력칸·빈 패널이 안 남게)
['todo-list', 'mini-list'].forEach((id) => $(id).addEventListener('focusout', (e) => {
  const add = e.target.closest && e.target.closest('[data-subadd]');
  if (add && !add.value.trim()) { collapseSubAdd(add.dataset.subadd); setTimeout(() => renderList(), 0); }
}));
// 제목 인라인 편집 (더블클릭 / 우클릭 메뉴 '수정' 공용)
function startEditTodo(id) {
  const t = state.todos.find((x) => x.id === id); if (!t) return;
  const ed = document.querySelector(`[data-edit="${id}"]`); if (!ed) return;
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'edit-input'; inp.value = t.text;
  ed.replaceWith(inp); inp.focus(); inp.select();
  let committed = false;
  const commit = (save) => { if (committed) return; committed = true; if (save) { const v = inp.value.trim(); if (v) { t.text = v; saveTodos(); } } renderTodos(); };
  inp.addEventListener('keydown', (ev) => { if (ev.isComposing || ev.keyCode === 229 || ev.repeat) return; if (ev.key === 'Enter') commit(true); if (ev.key === 'Escape') commit(false); });
  inp.addEventListener('blur', () => commit(true));
}
$('todo-list').addEventListener('dblclick', (e) => {
  const se = e.target.closest('[data-subedit]'); if (se) return startEditSub(se);
  const ed = e.target.closest('[data-edit]'); if (!ed) return;
  startEditTodo(ed.dataset.edit);
});
$('mini-list').addEventListener('dblclick', (e) => { const se = e.target.closest('[data-subedit]'); if (se) startEditSub(se); });
// 하위 할 일 고치기: 글자를 더블클릭 → 그 자리에서 입력, Enter·바깥 클릭이면 저장, Esc면 취소(비우면 그대로 둠)
function startEditSub(span) {
  const [id, i] = span.dataset.subedit.split(':');
  const t = state.todos.find((x) => x.id === id); const s = t && t.subs && t.subs[+i];
  if (!s || span.querySelector('input')) return;
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'sub-input'; inp.value = s.text; inp.autocomplete = 'off';
  span.replaceWith(inp); inp.focus(); inp.select();
  let closed = false;
  const close = (save) => {
    if (closed) return; closed = true;
    const v = inp.value.trim();
    if (save && v && v !== s.text) { s.text = v; saveTodos(); }
    rerenderTodoAreas();
  };
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) { ev.preventDefault(); close(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); close(false); }
  });
  inp.addEventListener('blur', () => close(true));
}
// 우클릭 컨텍스트 메뉴 (노션풍)
function placeAtCursor(x, y) {
  const app = $('app'), br = app.getBoundingClientRect();
  popEl.style.maxHeight = (app.clientHeight - 16) + 'px';
  popEl.style.overflowY = 'auto';
  let left = x - br.left, top = y - br.top;
  left = Math.min(left, app.clientWidth - popEl.offsetWidth - 8);
  top = Math.min(top, app.clientHeight - popEl.offsetHeight - 8);
  popEl.style.left = Math.max(8, left) + 'px';
  popEl.style.top = Math.max(8, top) + 'px';
}
// 밀린/오늘 할 일을 나중으로 미루기(수동 due 이동, origDue는 최초 밀림일 보존)
function deferTodo(id, dateStr) {
  const t = state.todos.find((v) => v.id === id); if (!t || !dateStr) return;
  // 현재 마감보다 '더 뒤로' 옮길 때만 미룸 횟수 증가(앞으로 당기면 유지)
  if (t.due && dateStr > t.due) t.deferCount = (t.deferCount || 0) + 1;
  if (t.repeat) t.repeatDue = TodoDates.anchor(t, todayStr());   // 이번 회차만 미루고 반복 요일은 그대로
  delete t.origDue; // '밀림'(자동 기한초과)과 구분
  t.due = dateStr; saveTodos(); rerenderTodoAreas();
}
function openDeferMenu(id, x, y) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover menu';
  const add = (label, fn) => { const o = document.createElement('div'); o.className = 'opt'; o.textContent = label; o.onclick = () => { closePopover(); fn(); }; popEl.appendChild(o); };
  add('내일로', () => deferTodo(id, addDaysStr(todayStr(), 1)));
  add('모레로', () => deferTodo(id, addDaysStr(todayStr(), 2)));
  add('이번 주말로', () => deferTodo(id, comingWeekend()));
  add('다음 주로', () => deferTodo(id, addDaysStr(todayStr(), 7)));
  const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep);
  const di = document.createElement('input'); di.type = 'date'; di.value = todayStr();
  di.onchange = () => { if (di.value) { const v = di.value; closePopover(); deferTodo(id, v); } };
  popEl.appendChild(di);
  $('app').appendChild(popEl); placeAtCursor(x, y);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
function openTodoMenu(kind, id, x, y) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover menu';
  const add = (label, fn, danger) => { const o = document.createElement('div'); o.className = 'opt' + (danger ? ' danger' : ''); o.textContent = label; o.onclick = () => { closePopover(); fn(); }; popEl.appendChild(o); };
  if (kind === 'lms') {
    const it = activeItems().find((i) => i.id === id) || {};
    add('집중 시작', () => startFocus(it.text, it.subject));
    add('제출 페이지 열기', () => { if (it.url) window.api.lmsOpen(it.url); });
    if (!it.submitted) add(it.done ? '완료 취소' : '완료로 표시', () => setLmsManualDone(id, !it.done));
    add(state.starredLms.includes(id) ? '별표 해제' : '별표', () => { const i = state.starredLms.indexOf(id); if (i >= 0) state.starredLms.splice(i, 1); else state.starredLms.push(id); persist({ starredLms: state.starredLms }); renderTodos(); });
  } else {
    const t = state.todos.find((v) => v.id === id); if (!t) return;
    add('집중 시작', () => startFocus(t.text, t.subject || null));
    add('하위 항목 추가', () => { state.expandedTodos[id] = true; state.subAddOpen = id; renderList(); focusSubAdd(); });
    add('미루기…', () => openDeferMenu(id, x, y));
    add(t.skipped ? '넘김 해제' : '넘김으로 표시', () => { t.skipped = !t.skipped; if (t.skipped) { t.doneAt = Date.now(); } saveTodos(); rerenderTodoAreas(); });
    add(t.starred ? '별표 해제' : '별표', () => { t.starred = !t.starred; saveTodos(); renderTodos(); });
    add('수정', () => startEditTodo(id));
    add(t.done ? '완료 취소' : '완료로 표시', () => toggleTodo(id, !t.done));
    add('삭제', () => { state.todos = state.todos.filter((v) => v.id !== id); saveTodos(); renderTodos(); renderSummary(); }, true);
  }
  $('app').appendChild(popEl);
  placeAtCursor(x, y);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
$('todo-list').addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.todo'); if (!row) return;
  e.preventDefault();
  openTodoMenu(row.dataset.kind, row.dataset.id, e.clientX, e.clientY);
});
$('calendar').addEventListener('click', (e) => {
  const cell = e.target.closest('[data-day]'); if (!cell) return;
  const day = cell.dataset.day;
  if (state.pickEndMode && state.selectedDay && day > state.selectedDay) {
    state.evtDraft.endDate = day; state.pickEndMode = false;
    renderDayPanel(state.selectedDay); renderCalendar(); return;
  }
  state.evtDraft = { endDate: null, remind: state.evtDraft.remind };
  state.pickEndMode = false;
  renderDayPanel(day); renderCalendar();
});
$('day-panel').addEventListener('click', (e) => {
  if (e.target.closest('#dp-add-btn')) { addEventOnSelected(); return; }
  const eo = e.target.closest('[data-endoff]');
  if (eo) { const v = +eo.dataset.endoff; state.evtDraft.endDate = v > 0 ? addDaysStr(state.selectedDay, v) : null; state.pickEndMode = false; renderDayPanel(state.selectedDay); return; }
  const rm = e.target.closest('[data-remind]');
  if (rm) { state.evtDraft.remind = +rm.dataset.remind; renderDayPanel(state.selectedDay); return; }
  if (e.target.closest('[data-pickend]')) { state.pickEndMode = true; renderDayPanel(state.selectedDay); renderCalendar(); return; }
  const del = e.target.closest('[data-del-ev]');
  if (del) { state.events = state.events.filter((ev) => ev.id !== del.dataset.delEv); saveEvents(); renderCalendar(); renderSummary(); }
});
$('day-panel').addEventListener('keydown', (e) => { if (!e.isComposing && e.keyCode !== 229 && !e.repeat && e.key === 'Enter' && e.target.id === 'dp-title-input') addEventOnSelected(); });
$('day-panel').addEventListener('change', (e) => {
  const lmsBox = e.target.closest('[data-lmsdone]');
  if (lmsBox) { const want = lmsBox.checked; lmsBox.checked = !want; setLmsManualDone(lmsBox.dataset.lmsdone, want).then((ok) => { if (!ok && lmsBox.isConnected) lmsBox.checked = !want; }); return; }
  const tog = e.target.closest('[data-toggle]'); if (tog) toggleTodo(tog.dataset.toggle, tog.checked);
});
// 자동 다운로드 대상 과목 선택 팝오버 (기본 전부 꺼짐 → 체크한 과목만)
function openMatCoursesPopover(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  popEl.style.maxHeight = '70vh'; popEl.style.overflowY = 'auto'; popEl.style.minWidth = '200px';
  const head = document.createElement('div');
  head.style.cssText = 'font-size:11px;font-weight:800;color:var(--muted);padding:4px 8px 6px;border-bottom:1px solid var(--line);margin-bottom:4px;';
  head.textContent = '자동 다운로드할 과목';
  popEl.appendChild(head);
  const courses = ((state.lms && state.lms.courses) || []).filter((c) => c.track !== false);
  if (!courses.length) { const em = document.createElement('div'); em.className = 'opt'; em.style.color = 'var(--muted)'; em.textContent = '추적 중인 강좌가 없어요'; popEl.appendChild(em); }
  courses.forEach((c) => {
    const o = document.createElement('label'); o.className = 'opt'; o.style.display = 'flex'; o.style.gap = '8px'; o.style.alignItems = 'center';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = state.matCourses[c.id] !== false;
    cb.onchange = () => { if (cb.checked) delete state.matCourses[c.id]; else state.matCourses[c.id] = false; persist({ matCourses: state.matCourses }); };
    const sp = document.createElement('span'); sp.textContent = cleanCourse(c.name); sp.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    o.appendChild(cb); o.appendChild(sp); popEl.appendChild(o);
  });
  const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep);
  const hint = document.createElement('div'); hint.className = 'opt'; hint.style.cssText = 'cursor:default;color:var(--muted);font-size:11px;white-space:normal;'; hint.textContent = '기본은 전부 자동으로 받아요. 안 받을 과목만 체크를 해제하세요.';
  popEl.appendChild(hint);
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
// 공지 → 할 일 받을 과목(자동받기와 같은 모양): 기본 전부, 받기 싫은 과목만 체크 해제
function openNoticeTodoPopover(anchor) {
  closePopover();
  popEl = document.createElement('div'); popEl.className = 'popover';
  popEl.style.maxHeight = '70vh'; popEl.style.overflowY = 'auto'; popEl.style.minWidth = '200px';
  const head = document.createElement('div');
  head.style.cssText = 'font-size:11px;font-weight:800;color:var(--muted);padding:4px 8px 6px;border-bottom:1px solid var(--line);margin-bottom:4px;';
  head.textContent = '새 공지를 할 일로 받을 과목';
  popEl.appendChild(head);
  const names = [...((state.lms && state.lms.courses) || []).filter((c) => c.track !== false).map((c) => cleanCourse(c.name)),
    ...((state.lms && state.lms.courseNotices) || []).map((n) => cleanCourse(n.courseName))].filter((v, i, a) => v && a.indexOf(v) === i);
  if (!names.length) { const em = document.createElement('div'); em.className = 'opt'; em.style.color = 'var(--muted)'; em.textContent = '공지가 있는 과목이 없어요'; popEl.appendChild(em); }
  names.forEach((cn) => {
    const o = document.createElement('label'); o.className = 'opt'; o.style.display = 'flex'; o.style.gap = '8px'; o.style.alignItems = 'center';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = noticeTodoOn(cn);
    cb.onchange = () => setNoticeTodo(cn, cb.checked);
    const sp = document.createElement('span'); sp.textContent = cn; sp.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    o.appendChild(cb); o.appendChild(sp); popEl.appendChild(o);
  });
  const sep = document.createElement('div'); sep.className = 'sep'; popEl.appendChild(sep);
  const hint = document.createElement('div'); hint.className = 'opt'; hint.style.cssText = 'cursor:default;color:var(--muted);font-size:11px;white-space:normal;';
  hint.textContent = '기본은 전부 받아요. 새 공지가 올라오면 오늘 할 일에 들어가고, 읽고 체크하면 사라져요. 받기 싫은 과목만 체크를 해제하세요.';
  popEl.appendChild(hint);
  $('app').appendChild(popEl); placePopover(anchor);
  setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
}
$('lms-content').addEventListener('click', (e) => {
  const go = e.target.closest('[data-gocourse]');
  if (go) { window.api.lmsOpen(go.dataset.gocourse); return; }
  if (e.target.closest('#ntset')) { openNoticeTodoPopover(e.target.closest('#ntset')); return; }
  if (e.target.closest('#matset')) { openMatCoursesPopover(e.target.closest('#matset')); return; }
  const mf = e.target.closest('[data-matfolder]');
  if (mf) { window.api.openStudeckFolder('materials', mf.dataset.matfolder); return; }
  const xf = e.target.closest('[data-auxfolder]');
  if (xf) { window.api.openStudeckFolder('aux', xf.dataset.auxfolder); return; }
  const af = e.target.closest('[data-asgfolder]');
  if (af) { window.api.openStudeckFolder('assignment', af.dataset.asgfolder); return; }
  if (e.target.closest('#clear-newmat')) { state.newMaterials = []; persist({ newMaterials: [] }); renderLms(); updateLmsBadge(); return; }
  if (e.target.closest('#get-newmat')) { downloadNewMaterials(true); return; }
  const rc = e.target.closest('[data-readcourse]');
  if (rc) {
    const cn = rc.dataset.readcourse;
    ((state.lms && state.lms.courseNotices) || []).filter((n) => cleanCourse(n.courseName) === cn).forEach((n) => { if (!state.readIds.includes(n.id)) state.readIds.push(n.id); });
    persist({ readIds: state.readIds }); renderLms(); updateLmsBadge(); return;
  }
  const acc = e.target.closest('[data-course]');
  if (acc) { const cn = acc.dataset.course; state.lmsOpenCourse[cn] = !state.lmsOpenCourse[cn]; renderLms(); return; }
  if (e.target.closest('#gen-toggle')) { state.showGeneral = !state.showGeneral; renderLms(); return; }
  const notice = e.target.closest('.notice');
  if (notice) { markRead(notice.dataset.nid); window.api.lmsOpen(notice.dataset.open); renderLms(); return; }
  const open = e.target.closest('[data-open]'); if (open) window.api.lmsOpen(open.dataset.open);
});
$('stats-content').addEventListener('click', (e) => {
  const row = e.target.closest('[data-subjrow]');
  if (row) { const n = row.dataset.subjrow; state.statsOpenSubj[n] = !state.statsOpenSubj[n]; renderStats(); return; }
  const restore = e.target.closest('[data-restore]');
  if (restore) { const t = state.todos.find((x) => x.id === restore.dataset.restore); if (t) { t.skipped = false; t.doneAt = null; rolloverOverdue(); saveTodos(); renderStats(); rerenderTodoAreas(); } return; }
  const u = e.target.closest('[data-undo]'); if (!u) return;
  const t = state.todos.find((x) => x.id === u.dataset.undo);
  if (t) { t.done = false; t.doneAt = null; rolloverOverdue(); saveTodos(); renderStats(); renderSummary(); }
});
$('att-grid').addEventListener('click', (e) => {
  const c = e.target.closest('[data-subj]'); if (c) cycleAtt(c.dataset.subj, +c.dataset.week);
});
$('att-grid').addEventListener('contextmenu', (e) => {
  const c = e.target.closest('[data-subj]'); if (!c) return;
  e.preventDefault(); openAttMenu(c.dataset.subj, +c.dataset.week, e.clientX, e.clientY);
});
// 터치(길게 누르기 0.5초)도 같은 메뉴
let _attPress = null;
$('att-grid').addEventListener('pointerdown', (e) => {
  const c = e.target.closest('[data-subj]'); if (!c || e.pointerType === 'mouse') return;
  _attPress = setTimeout(() => { _attPress = 'fired'; openAttMenu(c.dataset.subj, +c.dataset.week, e.clientX, e.clientY); }, 500);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => $('att-grid').addEventListener(ev, () => { if (_attPress && _attPress !== 'fired') clearTimeout(_attPress); }));
$('att-grid').addEventListener('click', (e) => { if (_attPress === 'fired') { _attPress = null; e.stopImmediatePropagation(); } }, true);
$('att-start').addEventListener('change', () => {
  state.attendance.semesterStart = $('att-start').value || '';
  persist({ attendance: state.attendance });
  renderAttendance();
});

// ---------- 설정 ----------
function openSettings() { $('settings-err').textContent = ''; $('settings').classList.remove('hidden'); refreshGitStatus(); }
$('btn-cancel').onclick = () => { $('settings-err').textContent = ''; $('settings').classList.add('hidden'); };
$('inp-opacity').oninput = () => { state.opacity = Number($('inp-opacity').value); window.api.setOpacity(state.opacity / 100); persist({ opacity: state.opacity }); };
$('inp-top').onchange = () => { state.alwaysOnTop = $('inp-top').checked; window.api.setAlwaysOnTop(state.alwaysOnTop); persist({ alwaysOnTop: state.alwaysOnTop }); };
$('inp-lms-auto').onchange = () => { state.lmsAuto = $('inp-lms-auto').checked; persist({ lmsAuto: state.lmsAuto }); };
// LMS 학번 기억(이 기기 전용, 동기화 안 함): 끄면 기억한 학번도 지운다
function showLmsRemember(r) {
  if (!r) return;
  $('inp-lms-remember').checked = !!r.enabled;
  $('lms-remember-desc').textContent = r.enabled
    ? (r.masked ? `기억한 학번 ${r.masked} · 이 기기에만 저장해요.` : '다음 로그인 때 입력한 학번을 이 기기에만 기억해요.')
    : '끄면 기억한 학번을 지워요.';
  // 자동 로그인(이 기기 전용 · 비밀번호는 암호화 저장, 서버로 보내지 않음)
  $('inp-lms-autologin').checked = !!r.autoLogin;
  $('inp-lms-autologin').disabled = !r.autoAvailable;
  $('lms-autologin-desc').textContent = !r.autoAvailable ? '이 기기에서는 암호화 저장을 쓸 수 없어 자동 로그인을 못 해요.'
    : !r.autoLogin ? '꺼져 있어요. 로그인이 풀리면 LMS 창에서 직접 로그인해요.'
    : r.autoBroken ? '학교 비밀번호가 바뀐 것 같아요. LMS 탭에서 한 번만 다시 로그인하면 다시 자동으로 돼요.'
    : r.autoReady ? '연동됨 · 로그인이 풀리면 알아서 다시 로그인해요. 비밀번호는 이 기기에만 암호화해 두고 서버로 보내지 않아요.'
    : '다음에 LMS 창에서 한 번 로그인하면 그 뒤로는 자동으로 로그인해요. 비밀번호는 이 기기에만 암호화해 둬요.';
}
async function loadLmsRemember() { try { if (window.api.lmsRememberGet) showLmsRemember(await window.api.lmsRememberGet()); } catch (e) {} }
$('inp-lms-remember').onchange = async () => { try { showLmsRemember(await window.api.lmsRememberSet($('inp-lms-remember').checked)); } catch (e) {} };
$('inp-lms-autologin').onchange = async () => { try { showLmsRemember(await window.api.lmsAutoLoginSet($('inp-lms-autologin').checked)); } catch (e) {} };
$('inp-morning').onchange = () => { const h = parseInt(($('inp-morning').value || '8').split(':')[0], 10); state.notifyPrefs.morningHour = isNaN(h) ? 8 : h; persist({ notifyPrefs: state.notifyPrefs }); };
$('inp-classalert').onchange = () => { state.notifyPrefs.classAlerts = $('inp-classalert').checked; persist({ notifyPrefs: state.notifyPrefs }); };
$('inp-deadline').onchange = () => { state.notifyPrefs.deadlineAlerts = $('inp-deadline').checked; persist({ notifyPrefs: state.notifyPrefs }); };
$('inp-rollover').onchange = () => { state.rolloverOverdue = $('inp-rollover').checked; persist({ rolloverOverdue: state.rolloverOverdue }); if (state.rolloverOverdue) rolloverOverdue(); rerenderTodoAreas(); };
$('inp-autodl').onchange = () => { state.autoDownload = $('inp-autodl').checked; persist({ autoDownload: state.autoDownload }); };
if ($('inp-focus-goal')) $('inp-focus-goal').onchange = () => {
  const h = parseFloat($('inp-focus-goal').value);
  state.focusGoalMin = (!isNaN(h) && h > 0) ? Math.round(h * 60) : 120;
  persist({ focusGoalMin: state.focusGoalMin });
  const fv = $('focus-view'); if (fv && !fv.classList.contains('hidden')) renderFocus();
};
$('btn-open-studeck').onclick = () => window.api.openStudeckFolder('root');
// 자료 저장 위치(이 기기 전용): LMS 수업자료·과제를 받을 폴더. 보조자료는 서버와 맞추는 자료라 늘 Studeck 폴더
async function openMaterialLocationPanel() {
  const P = UI.panel('mat-location-panel', '자료 저장 위치', '설정');
  const ico = (n) => `<span class="sd-ico" data-icon="${n}" aria-hidden="true"></span>`;
  const courses = ((state.lms && state.lms.courses) || []).filter((c) => c.track !== false).map((c) => cleanCourse(c.name)).filter((v, i, a) => v && a.indexOf(v) === i);
  const HOW = { default: '기본 위치', root: '전체 위치 안 과목 폴더', readme: 'README 제목이 같은 폴더', course: '과목별로 지정' };
  const render = async () => {
    const r = await window.api.materialsSettings(courses);
    P.sub.hidden = false;
    P.sub.textContent = '이 기기에만 적용돼요. 수업자료·과제는 LMS에서 다시 받을 수 있어서 서버에 올리지 않아요.';
    P.body.innerHTML = `<h3 class="sd-gap">전체 위치</h3>
      <div class="frow sd-file-row"><div class="sd-grow"><strong class="sd-truncate" title="${escapeHtml(r.root || r.defaultRoot)}">${escapeHtml(r.root || r.defaultRoot)}</strong>
        <span class="sd-muted">${r.root ? '고른 폴더 안에 과목 폴더를 만들어요(README.md 첫 줄이 과목명인 폴더가 있으면 그 폴더).' : '기본: Studeck 폴더'}</span></div>
        <button type="button" class="sd-btn sd-btn-small" data-root-choose>${ico('folder-open')}고르기</button>
        ${r.root ? '<button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-root-reset>기본으로</button>' : ''}</div>
      <h3 class="sd-gap-lg">과목 폴더 안 하위 폴더 이름</h3>
      <div class="sd-row sd-gap"><div class="sd-field sd-grow"><label for="mat-sub-material">수업자료</label><input class="sd-input" id="mat-sub-material" value="${escapeHtml(r.subdirs.material)}" maxlength="60"></div>
        <div class="sd-field sd-grow"><label for="mat-sub-assign">과제</label><input class="sd-input" id="mat-sub-assign" value="${escapeHtml(r.subdirs.assign)}" maxlength="60"></div></div>
      <button type="button" class="sd-btn sd-btn-small sd-gap" data-sub-save>이름 저장</button>
      <h3 class="sd-gap-lg">과목별 위치 <span class="sd-muted">${r.courses.length}</span></h3>
      ${r.courses.map((c) => `<div class="frow sd-file-row" data-course="${escapeHtml(c.name)}"><div class="sd-grow"><strong class="sd-truncate">${escapeHtml(c.name)}</strong>
          <span class="sd-muted sd-truncate" title="${escapeHtml(c.courseDir)}">${escapeHtml(HOW[c.how] || '')} · ${escapeHtml(c.courseDir)}</span></div>
          <button type="button" class="sd-btn sd-btn-small" data-course-choose>고르기</button>
          ${c.folder ? '<button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-course-reset>해제</button>' : ''}</div>`).join('') || '<p class="sd-muted sd-gap">LMS에 로그인하면 과목이 보여요.</p>'}
      <p class="sd-muted sd-gap-lg">기본이 아닌 위치에서는 옮기거나 지운 자료를 다시 받지 않고, 교수님이 바꾼 자료의 이전 판은 이 기기 백업에 남겨요. 이미 받은 자료는 옮기지 않아요(새로 받는 자료부터 적용).</p>`;
  };
  P.el.addEventListener('click', async (e) => {
    const save = async (patch, msg) => { await window.api.materialsSave(patch); showToast(msg); await render(); updateMatLocationLabel(); };
    if (e.target.closest('[data-root-choose]')) { const d = await window.api.materialsChooseDir('수업자료·과제를 받을 폴더'); if (d) await save({ root: d }, '전체 위치를 바꿨어요'); return; }
    if (e.target.closest('[data-root-reset]')) return save({ root: '' }, '기본 위치(Studeck 폴더)로 돌렸어요');
    if (e.target.closest('[data-sub-save]')) return save({ subdirs: { material: $('mat-sub-material').value, assign: $('mat-sub-assign').value } }, '하위 폴더 이름을 저장했어요');
    const row = e.target.closest('[data-course]'); if (!row) return;
    if (e.target.closest('[data-course-choose]')) { const d = await window.api.materialsChooseDir(row.dataset.course + ' 자료 폴더'); if (d) await save({ course: row.dataset.course, folder: d }, `${row.dataset.course} 위치를 정했어요`); return; }
    if (e.target.closest('[data-course-reset]')) return save({ course: row.dataset.course, folder: '' }, `${row.dataset.course} 과목별 위치를 해제했어요`);
  });
  render();
}
async function updateMatLocationLabel() {
  try { const r = await window.api.materialsSettings([]); $('mat-location-label').textContent = r.root ? `전체 위치: ${r.root}` : 'LMS 수업자료·과제를 받을 폴더 (이 기기에만)'; } catch (e) {}
}
$('btn-mat-location').onclick = openMaterialLocationPanel;
updateMatLocationLabel();
// GitHub 동기화
async function refreshGitStatus() {
  try {
    const s = await window.api.gitSyncStatus();
    if (SERVER_MODE) {
      $('srv-who').textContent = s?.enabled ? `로그인: ${s.displayName || s.username} (${s.username})${s.role === 'owner' ? ' · 최고 관리자' : s.role === 'admin' ? ' · 운영진' : ''}` : '';
      state.serverRole = s?.role || 'member';
      $('admin-box').hidden = !(s?.enabled && (s.role === 'admin' || s.role === 'owner'));
      if (!$('admin-box').hidden) refreshAdminList();
      if (s?.enabled) refreshFileUsage();
    }
    if (s && s.repo && $('inp-git-repo') && !$('inp-git-repo').value) $('inp-git-repo').value = s.repo;
    state.syncEnabled = !!s?.enabled;
    if (s?.enabled) showSyncStatus(s);
    else $('git-sync-msg').textContent = '연결 안 됨';
  } catch (e) {}
}
if ($('btn-git-connect')) $('btn-git-connect').onclick = async () => {
  const repo = $('inp-git-repo').value.trim(), token = $('inp-git-token').value.trim();
  if (!repo || !token) { $('git-sync-msg').textContent = '저장소(owner/이름)와 토큰을 입력하세요.'; return; }
  $('git-sync-msg').textContent = '연결·동기화 중…';
  let r = await window.api.gitConnect(repo, token);
  if (r && r.ok) { state.syncEnabled = true; r = await initSync(); }
  if (!r?.ok) $('git-sync-msg').textContent = r?.error || '연결 실패';
  $('inp-git-token').value = '';
};
if ($('btn-git-sync')) $('btn-git-sync').onclick = async () => {
  $('git-sync-msg').textContent = '동기화 중…';
  const r = await initSync();
  if (!r?.ok) $('git-sync-msg').textContent = r?.error || '동기화 실패';
};
// 실험실: 시작 화면(로그인·가입 신청) + 설정의 서버 계정·운영진 승인. 비밀번호는 저장하지 않는다.
const STUDENT_ID_RE = /^(\d{8,10}|[a-z][a-z0-9_]{2,23})$/; // 학번(운영진 계정 아이디는 서버가 따로 허용·확인)
function showGate(on, message = '', tone = '') {
  if (!SERVER_MODE) return;
  $('auth-gate').hidden = !on;
  gateMsg(message, tone);
  if (on) setTimeout(() => ($('gate-login').hidden ? $('gate-s-id') : ($('gate-l-id').value ? $('gate-l-pw') : $('gate-l-id'))).focus(), 50);
}
function gateMsg(text, tone = '') { const m = $('gate-msg'); if (!m) return; m.textContent = text; m.className = tone; }
// 시작 화면 탭: login | signup | reset(비밀번호 찾기) | change(임시 비밀번호 → 새 비밀번호)
// pending(가입 신청 뒤 승인 대기)도 같은 자리에서 보여 준다
const GATE_HEAD = { login: ['Studeck', 'COSMIC과 함께, 오늘도 한 걸음.'], signup: ['가입 신청', '동아리 운영진이 확인 후 승인해드려요.'],
  pending: ['신청을 보냈어요.', '운영진의 승인을 기다리고 있어요.'], reset: ['비밀번호 찾기', '학번에 연결한 GitHub 계정으로 본인을 확인해요.'],
  change: ['새 비밀번호', '임시 비밀번호로 로그인했어요. 새 비밀번호를 정해 주세요.'] };
function gateTab(which) {
  for (const t of ['login', 'signup', 'pending', 'reset', 'change']) $('gate-' + t).hidden = which !== t;
  $('gate-tab-login').classList.toggle('on', which === 'login'); $('gate-tab-signup').classList.toggle('on', which === 'signup');
  $('gate-forgot').hidden = which !== 'login';
  document.querySelector('#auth-gate .gate-tabs').hidden = which === 'change' || which === 'login';
  $('gate-title').textContent = GATE_HEAD[which][0]; $('gate-sub').textContent = GATE_HEAD[which][1];
  gateMsg('');
}
const CONSENT_VERSION = '2026-10-v1';
let _tempPassword = null; // 임시 비밀번호로 로그인한 직후 새 비밀번호를 정할 때만 잠깐 기억
// 로그인 만료·정지 등으로 서버가 거부하면 로그아웃 처리하고 시작 화면으로 돌아간다.
async function handleAuthLost(error) {
  if (!SERVER_MODE || !/로그인이 만료|승인 대기|권한이 없습니다/.test(error || '')) return false;
  await window.api.serverLogout();
  state.syncEnabled = false;
  showGate(true, error, 'err');
  return true;
}
let _adminSeen = -1;
async function refreshAdminList(notify = false) {
  if (!SERVER_MODE || !['admin', 'owner'].includes(state.serverRole)) return;
  const r = await window.api.adminUsers();
  if (!r?.ok) { $('admin-list').textContent = r?.error || '불러오기 실패'; return; }
  const pending = r.users.filter(u => u.status === 'pending');
  $('admin-count').textContent = pending.length ? String(pending.length) : '';
  $('admin-list').innerHTML = pending.length ? pending.map(u => `<div class="admin-row"><div class="who"><b>${escapeHtml(u.displayName)}</b> ${escapeHtml(u.username)}<small>신청 ${new Date(u.createdAt).toLocaleString()}</small></div>
      <button class="sd-btn sd-btn-small sd-btn-primary" data-admin="approve" data-id="${u.id}">승인</button><button class="sd-btn sd-btn-small" data-admin="reject" data-id="${u.id}">거절</button></div>`).join('')
    : '<span style="font-size:11px;color:var(--muted)">대기 중인 가입 신청이 없습니다.</span>';
  if (notify && pending.length > Math.max(_adminSeen, 0)) {
    window.api.notify('Studeck 가입 신청', `승인 대기 ${pending.length}건 — 설정 > 서버 동기화에서 확인하세요.`);
    showToast(`가입 신청 ${pending.length}건이 승인을 기다려요`);
  }
  _adminSeen = pending.length;
}
if (SERVER_MODE) {
  const msg = t => { if (t && !/중…$/.test(t)) showToast(t); };   // 서버 모드: 상태는 #sync-label 한 줄, 결과 알림은 토스트
  $('gate-tab-login').onclick = () => gateTab('login');
  $('gate-tab-signup').onclick = () => gateTab('signup');
  $('gate-close').onclick = () => $('btn-close').click();
  $('gate-min').onclick = () => window.api.minimize();
  $('gate-login').onsubmit = async e => {
    e.preventDefault();
    const id = $('gate-l-id').value.trim(), pw = $('gate-l-pw').value;
    if (!id || !pw) return gateMsg('학번과 비밀번호를 입력하세요.', 'err');
    $('gate-l-btn').disabled = true; gateMsg('로그인 중…');
    try {
      const r = await window.api.serverLogin(id, pw);
      $('gate-l-pw').value = '';
      if (!r?.ok) return gateMsg(r?.error || '로그인 실패', 'err');
      state.syncEnabled = true;
      if (r.user?.mustChangePassword) { _tempPassword = pw; gateTab('change'); return gateMsg('운영진이 발급한 임시 비밀번호입니다. 새 비밀번호를 정해 주세요.'); }
      await afterLogin();
    } finally { $('gate-l-btn').disabled = false; }
  };
  async function afterLogin() {
    showGate(false);
    await refreshGitStatus();
    const s = await initSync();
    if (!s?.ok && !(await handleAuthLost(s?.error))) showToast(s?.error || '동기화 실패');
    refreshAdminList(true);
  }
  $('gate-change').onsubmit = async e => {
    e.preventDefault();
    const pw = $('gate-c-pw').value, pw2 = $('gate-c-pw2').value;
    if (pw.length < 8) return gateMsg('비밀번호는 8자 이상이어야 합니다.', 'err');
    if (pw !== pw2) return gateMsg('비밀번호 확인이 일치하지 않습니다.', 'err');
    if (!_tempPassword) { await window.api.serverLogout(); gateTab('login'); return gateMsg('다시 로그인해 주세요.', 'err'); }
    $('gate-c-btn').disabled = true;
    try {
      const r = await window.api.accountPassword(_tempPassword, pw);
      if (!r?.ok) return gateMsg(r?.error || '변경 실패', 'err');
      _tempPassword = null; $('gate-c-pw').value = ''; $('gate-c-pw2').value = '';
      showToast('새 비밀번호로 바꿨어요');
      await afterLogin();
    } finally { $('gate-c-btn').disabled = false; }
  };
  $('gate-forgot').onclick = () => { gateTab('reset'); $('gate-r-id').value = $('gate-l-id').value; };
  $('gate-reset').onsubmit = async e => {
    e.preventDefault();
    const id = $('gate-r-id').value.trim(), pw = $('gate-r-pw').value, pw2 = $('gate-r-pw2').value;
    if (!id) return gateMsg('학번을 입력하세요.', 'err');
    if (pw.length < 8) return gateMsg('새 비밀번호는 8자 이상이어야 합니다.', 'err');
    if (pw !== pw2) return gateMsg('비밀번호 확인이 일치하지 않습니다.', 'err');
    const token = await githubDeviceFlow();
    if (!token) return;
    const r = await window.api.githubReset(id, token, pw);
    if (!r?.ok) return gateMsg(r?.error || '비밀번호 찾기 실패', 'err');
    $('gate-r-pw').value = ''; $('gate-r-pw2').value = '';
    gateTab('login'); $('gate-l-id').value = id;
    gateMsg('비밀번호를 바꿨어요. 새 비밀번호로 로그인하세요. (다른 기기는 다시 로그인해야 해요)', 'ok');
  };
  $('gate-signup').onsubmit = async e => {
    e.preventDefault();
    const id = $('gate-s-id').value.trim(), name = $('gate-s-name').value.trim(), pw = $('gate-s-pw').value, pw2 = $('gate-s-pw2').value;
    if (!STUDENT_ID_RE.test(id)) return gateMsg('학번을 숫자로 정확히 입력하세요.', 'err');
    if (name.length < 2) return gateMsg('이름을 입력하세요.', 'err');
    if (pw.length < 8) return gateMsg('비밀번호는 8자 이상이어야 합니다.', 'err');
    if (pw !== pw2) return gateMsg('비밀번호 확인이 일치하지 않습니다.', 'err');
    if (!$('gate-s-consent').checked || !$('gate-s-consent2').checked) return gateMsg('두 가지 안내에 모두 동의해야 가입할 수 있어요.', 'err');
    $('gate-s-btn').disabled = true; gateMsg('신청 중…');
    try {
      const r = await window.api.serverSignup(id, pw, name, CONSENT_VERSION);
      if (!r?.ok) return gateMsg(r?.error || '가입 신청 실패', 'err');
      $('gate-s-pw').value = ''; $('gate-s-pw2').value = '';
      $('gate-l-id').value = id;
      if (r.status === 'approved') { gateTab('login'); gateMsg('가입 완료! 로그인하세요.', 'ok'); } else gateTab('pending');
    } finally { $('gate-s-btn').disabled = false; }
  };
  $('btn-srv-sync').onclick = async () => {
    msg('동기화 중…');
    const r = await initSync();
    if (!r?.ok && !(await handleAuthLost(r?.error))) msg(r?.error || '동기화 실패');
  };
  $('btn-srv-logout').onclick = async () => {
    if (!(await UI.confirm({ title: '로그아웃할까요?', body: '시작 화면으로 돌아가요. 이 기기의 데이터는 남아 있고, 다시 로그인하면 이어서 동기화해요.', ok: '로그아웃' }))) return;
    const r = await window.api.serverLogout();
    if (!r?.ok) return msg(r?.error || '로그아웃 실패');
    state.syncEnabled = false; state.serverRole = 'member';
    window.Club?.reset();
    $('settings').classList.add('hidden');
    showGate(true, '로그아웃했습니다.');
  };
  if ($('btn-srv-import')) $('btn-srv-import').onclick = async () => {
    if (!(await UI.confirm({ title: '운영 앱 데이터를 가져올까요?', body: '운영 앱(Studeck)의 할 일·일정·시간표·설정을 이 실험실 앱으로 복사해요. 운영 앱의 데이터는 바뀌지 않아요.', ok: '가져오기' }))) return;
    const r = await window.api.importProdData();
    if (!r?.ok) return msg(r?.error || '가져오기 실패');
    showToast(`가져왔어요: 할 일 ${r.todos}개, 일정 ${r.events}개, 시간표 ${r.courses}과목, 파일 ${r.files}개. 새로 고친 뒤 서버로 올려요.`);
    await new Promise(res => setTimeout(res, 1800));
    location.reload();
  };
  $('btn-admin-refresh').onclick = () => refreshAdminList();
  $('admin-list').onclick = async e => {
    const b = e.target.closest('[data-admin]'); if (!b) return;
    const row = b.closest('.admin-row'), who = row.querySelector('.who b').textContent;
    if (b.dataset.admin === 'reject' && !(await UI.confirm({ title: `${who}님의 가입 신청을 거절할까요?`, body: '신청이 삭제되고, 다시 신청할 수 있어요.', ok: '거절', danger: true }))) return;
    let position = null;
    if (b.dataset.admin === 'approve') {
      position = await Roles.pickPosition({ title: '가입 승인', name: who, current: 'member', confirmLabel: '승인' });
      if (!position) return;
    }
    b.disabled = true;
    const r = await window.api.adminAction(b.dataset.id, b.dataset.admin, position);
    if (!r?.ok) { b.disabled = false; return showToast(r?.error || '처리 실패'); }
    showToast(b.dataset.admin === 'approve' ? `${who}님을 ${Roles.POS[position]}(으)로 승인했어요` : `${who}님의 신청을 거절했어요`);
    refreshAdminList();
  };
  // 운영진: 5분마다 새 가입 신청 확인
  setInterval(() => { if (state.syncEnabled && !_quitting) refreshAdminList(true); }, 5 * 60 * 1000);
}
// 실험실: 서버 파일 사용량·휴지통·이전 버전
const fmtSize = n => n >= 1024 * 1024 * 1024 ? (n / 1024 / 1024 / 1024).toFixed(2) + 'GB' : n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
async function refreshFileUsage() {
  if (!SERVER_MODE || !state.syncEnabled || !$('srv-usage')) return;
  const r = await window.api.filesOverview();
  $('srv-usage').textContent = r?.ok ? `보조자료 파일 ${r.current.length}개 · ${fmtSize(r.usage.used)} / ${fmtSize(r.usage.limit)}` : (r?.error || '파일 정보를 불러오지 못했습니다');
  if (r?.ok && $('srv-usage-bar')) { const pct = Math.min(100, Math.round(r.usage.used / r.usage.limit * 100)); $('srv-usage-bar').firstElementChild.style.setProperty('--progress', pct + '%'); $('srv-usage-bar').setAttribute('aria-valuenow', pct); }
  return r;
}
// 동기화 결과 중 사용자가 알아야 할 것만 알림
function reportFileSync(f) {
  if (!SERVER_MODE || !f) return;
  if (!f.ok) return showToast('파일 동기화 실패: ' + f.error);
  // 학기 정리 예정(30일·7일·하루 전)·완료 알림은 단계마다 한 번만
  (f.termNotices || []).filter((n) => !fired(n.id)).slice(0, 1).forEach((n) => { markFired(n.id); window.api.notify(n.title, n.body); showToast(n.short || n.body); });
  if (f.deleteHeld) showToast(`보조자료 ${f.deleteHeld}개가 한꺼번에 사라져서 서버에서는 지우지 않고 보류했어요. 폴더 위치를 확인해 주세요`);
  else if (f.quotaFull) showToast(`서버 저장 공간${f.quotaLimit ? `(${fmtSize(f.quotaLimit)})` : ''}이 가득 차서 일부 파일을 올리지 못했어요`);
  else if (f.kept) showToast(`다른 기기에서도 고친 파일 ${f.kept}개는 최신 수정으로 맞췄어요 (이전 수정은 '이전 버전'에 보관)`);
  else if (f.downloaded + f.trashedLocal > 0) showToast(`다른 기기의 파일 변경 ${f.downloaded + f.trashedLocal}건을 받았어요` + (f.trashedLocal ? ' (지워진 파일은 휴지통으로)' : ''));
  if (f.uploaded + f.downloaded + f.removedRemote + f.trashedLocal) refreshFileUsage();
}
async function openFilesPanel() {
  const P = UI.panel('files-panel', '휴지통 · 이전 버전', '파일과 저장공간');
  const ico = (n) => `<span class="sd-ico" data-icon="${n}" aria-hidden="true"></span>`;
  P.body.innerHTML = '<div class="sd-skeleton-row"><span class="sd-skeleton" style="flex:1"></span></div><span class="sd-sr-only" role="status">불러오는 중</span>';
  const render = async () => {
    const r = await refreshFileUsage();
    if (!r?.ok) { P.body.innerHTML = `<div class="sd-empty"><span class="sd-ico" data-icon="circle-alert" aria-hidden="true"></span><h3>불러오지 못했어요.</h3><p>${escapeHtml(r?.error || '연결을 확인해 주세요.')}</p><button type="button" class="sd-btn" data-retry>다시 시도</button></div>`; return; }
    const when = t => new Date(t).toLocaleString();
    P.sub.hidden = false; P.sub.textContent = `사용량 ${fmtSize(r.usage.used)} / ${fmtSize(r.usage.limit)} · 파일 1개 최대 ${fmtSize(r.usage.fileMax)} · 30일 보관`;
    P.body.innerHTML = `<h3 class="sd-gap">휴지통 <span class="sd-muted">${r.trash.length}</span></h3>
      ${r.trash.length ? r.trash.map(t => `<div class="frow sd-file-row"><div class="sd-grow"><strong class="sd-truncate">${escapeHtml(t.path)}</strong><span class="sd-muted">${when(t.deletedAt)} 삭제 · ${fmtSize(t.size)}</span></div>
          <button type="button" class="sd-btn sd-btn-small" data-restore="${escapeHtml(t.path)}">${ico('rotate-cw')}복구</button></div>`).join('')
        : '<p class="sd-muted sd-gap">휴지통이 비어 있어요.</p>'}
      <h3 class="sd-gap-lg">서버에 있는 파일 <span class="sd-muted">${r.current.length}</span></h3>
      ${r.current.map(f => `<div class="frow sd-file-row" data-path="${escapeHtml(f.path)}"><div class="sd-grow"><strong class="sd-truncate">${escapeHtml(f.path)}</strong><span class="sd-muted">${when(f.updatedAt)} 수정 · ${fmtSize(f.size)}</span></div>
          <button type="button" class="sd-btn sd-btn-small sd-btn-ghost" data-versions>${ico('history')}이전 버전</button></div>`).join('') || '<p class="sd-muted sd-gap">아직 서버에 올린 파일이 없어요.</p>'}`;
  };
  P.el.addEventListener('click', async e => {
    if (e.target.closest('[data-retry]')) return render();
    const restore = e.target.closest('[data-restore]');
    if (restore) {
      restore.disabled = true;
      const r = await window.api.filesRestore(restore.dataset.restore);
      if (!r?.ok) { restore.disabled = false; return showToast(r?.error || '복구 실패'); }
      showToast('복구했어요. 이 기기 폴더에도 다시 받아요'); await initSync(); return render();
    }
    const vbtn = e.target.closest('[data-versions]');
    if (vbtn) {
      const row = vbtn.closest('.frow'), p = row.dataset.path;
      row.querySelectorAll('.vrow').forEach(x => x.remove());
      vbtn.disabled = true;
      const r = await window.api.filesVersions(p);
      vbtn.disabled = false;
      if (!r?.ok) return showToast(r?.error || '불러오기 실패');
      if (!r.versions.length) return row.insertAdjacentHTML('beforeend', '<div class="vrow"><span class="sd-muted">이전 버전이 없어요.</span></div>');
      row.insertAdjacentHTML('beforeend', r.versions.map(v => `<div class="vrow"><span class="sd-muted">${new Date(v.updatedAt).toLocaleString()} 수정본 · ${fmtSize(v.size)}</span><button type="button" class="sd-btn sd-btn-small" data-revert="${v.vid}">이걸로 되돌리기</button></div>`).join(''));
      return;
    }
    const rv = e.target.closest('[data-revert]');
    if (rv) {
      const p = rv.closest('.frow').dataset.path;
      if (!(await UI.confirm({ title: '이 버전으로 되돌릴까요?', body: `'${p}'을(를) 선택한 버전으로 되돌려요. 지금 파일은 이전 버전으로 남아요.`, ok: '되돌리기' }))) return;
      rv.disabled = true;
      const r = await window.api.filesRevert(p, Number(rv.dataset.revert));
      if (!r?.ok) { rv.disabled = false; return showToast(r?.error || '되돌리기 실패'); }
      showToast('되돌렸어요. 이 기기 폴더에도 반영해요'); await initSync(); return render();
    }
  });
  render();
}
if (SERVER_MODE) $('btn-srv-files').onclick = openFilesPanel;
// 내 자료: 과목 › 보조자료(서버) · 수업자료 · 과제(GPT 디자인 컴포넌트 my-files.js, 데이터는 file-tree.js가 만든다)
// 앱은 이 기기 파일을 열고, 웹(나중)은 서버에 없는 수업자료·과제를 LMS 원본 링크로 바로 받게 한다
const FILE_VIEW_MODE = window.api && window.api.openMyFile ? 'app' : 'web';
async function loadMyFilesData() {
  const r = SERVER_MODE && state.syncEnabled && window.api.filesTree ? await window.api.filesTree() : null;
  const entries = [...FileTree.serverEntries(r?.ok ? r.remote : {}),
    ...FileTree.lmsEntries(FILE_VIEW_MODE, { lms: state.lms, materialsDone: state.materialsDone, assignDone: state.assignDone, cleanCourse })];
  let local = {};
  if (FILE_VIEW_MODE === 'app' && window.api.myFilesLocal) {
    try { local = await window.api.myFilesLocal(entries.filter((e) => e.source !== 'lms').map((e) => ({ id: FileTree.fileId(e), rel: e.source === 'server' ? e.path : '', abs: e.localPath || '' }))); } catch (e) { local = {}; }
  }
  return { data: FileTree.toDesignData(entries, { local, usage: r?.ok ? r.usage : null }), offline: !!(SERVER_MODE && state.syncEnabled && !r?.ok), error: r?.error };
}
async function openMyFilesPanel(startCourse = '') {
  const P = UI.panel('my-files-panel', '내 자료', '설정');
  const host = document.createElement('div');
  host.className = 'sd-files-scope';
  P.body.appendChild(host);
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'auto';
  const screen = SdMyFiles.mount(host, {
    data: { usage: 0, quota: 0, courses: [], files: [] },
    initialState: { platform: FILE_VIEW_MODE, theme, status: 'loading' },
    onBack: () => P.close(),
    onRetry: async () => { if (SERVER_MODE && state.syncEnabled) await initSync(); const r = await loadMyFilesData(); if (r.offline) throw new Error(r.error || 'offline'); return r.data; },
    onAction: async ({ action, file }) => {
      if (!file) return;
      if (action === 'open' || action === 'reveal') {
        const r = await window.api.openMyFile(file.rel ? { rel: file.rel, reveal: action === 'reveal' } : { abs: file.abs, reveal: action === 'reveal' });
        if (!r?.ok) { showToast(r?.error || '열지 못했어요'); throw new Error('open'); }
      } else if (action === 'download') {
        // 앱: 서버에는 있는데 이 기기에 없는 보조자료 → 동기화로 받기
        showToast('이 기기로 받는 중…'); await initSync(); screen.setData((await loadMyFilesData()).data);
      } else if (action === 'download-lms') {
        if (file.url) (window.api.lmsOpen ? window.api.lmsOpen(file.url) : window.open(file.url, '_blank', 'noopener'));
      }
    },
  });
  const first = await loadMyFilesData();
  if (!P.el.isConnected) return;
  screen.setData(first.data);
  screen.update({ course: first.data.courses.some((c) => c.id === startCourse) ? startCourse : null,
    status: first.offline ? 'offline' : first.data.files.length ? 'normal' : 'empty' });
}
$('btn-my-files').onclick = () => openMyFilesPanel();
// 실험실: GitHub 기기 인증 · 내 계정 · 회원 관리
// GitHub 기기 인증: 코드를 보여 주고 github.com/login/device에서 입력할 때까지 기다린다. 토큰을 돌려주거나 취소 시 null.
function githubDeviceFlow() {
  return new Promise(async resolve => {
    const start = await window.api.githubDeviceStart();
    if (!start?.ok) { showToast(start?.error || 'GitHub 인증을 시작하지 못했습니다'); gateMsg(start?.error || '', 'err'); return resolve(null); }
    const ov = document.createElement('div'); ov.className = 'panel-ov gh-flow-v2'; ov.id = 'gh-flow';
    ov.innerHTML = `<main class="sd-content sd-login"><div class="sd-page-head"><div><h1>GitHub 인증</h1>
        <p class="sd-page-subtitle">브라우저에 열린 ${escapeHtml(start.verificationUri)} 화면에 아래 코드를 입력해주세요.</p></div></div>
      <div class="sd-login-code" aria-label="인증 코드 ${escapeHtml(start.userCode.split('').join(' '))}">${escapeHtml(start.userCode)}</div>
      <div class="sd-actions"><button type="button" class="sd-btn" id="gh-copy"><span class="sd-ico" data-icon="copy" aria-hidden="true"></span>코드 복사</button></div>
      <p class="sd-muted sd-gap" id="gh-state" role="status">인증을 기다리고 있어요.</p>
      <button type="button" class="sd-btn sd-btn-ghost sd-btn-block sd-gap" id="gh-cancel">취소</button></main>`;
    $('app').appendChild(ov);
    let stop = false, wait = (start.interval || 5) * 1000;
    const finish = v => { stop = true; ov.remove(); resolve(v); };
    ov.querySelector('#gh-copy').onclick = () => { navigator.clipboard.writeText(start.userCode); showToast('코드를 복사했어요'); };
    ov.querySelector('#gh-cancel').onclick = () => finish(null);
    const deadline = Date.now() + (start.expiresIn || 900) * 1000;
    while (!stop && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, wait));
      if (stop) return;
      const p = await window.api.githubDevicePoll(start.deviceCode);
      if (p?.ok) return finish(p.accessToken);
      if (p?.slowDown) wait += 5000;
      if (!p?.pending) { showToast(p?.error || 'GitHub 인증 실패'); return finish(null); }
    }
    if (!stop) { showToast('시간이 지나 코드가 만료됐어요. 다시 시도하세요.'); finish(null); }
  });
}

const ROLE_LABEL = { owner: '최고 관리자', admin: '관리자', member: '일반 회원' };   // 권한(직책과 따로)
// 내 계정: 정보 · GitHub 연결 · 비밀번호 변경(시트) · 탈퇴(비밀번호 확인 시트 → 최종 확인)
async function openAccountPanel() {
  const P = UI.panel('account-panel', '내 계정', '계정과 보안');
  const ico = (n) => `<span class="sd-ico" data-icon="${n}" aria-hidden="true"></span>`;
  const render = async () => {
    const r = await window.api.accountMe();
    if (!r?.ok) { P.body.innerHTML = `<div class="sd-empty"><span class="sd-ico" data-icon="circle-alert" aria-hidden="true"></span><h3>불러오지 못했어요.</h3><p>${escapeHtml(r?.error || '')}</p></div>`; return; }
    const u = r.user;
    P.body.innerHTML = `<div class="sd-info-row"><span class="sd-muted">이름</span><strong>${escapeHtml(u.displayName)}</strong></div>
      <div class="sd-info-row"><span class="sd-muted">학번</span><strong>${escapeHtml(u.username)}</strong></div>
      <div class="sd-info-row"><span class="sd-muted">권한</span><strong>${ROLE_LABEL[u.role] || u.role}</strong></div>
      ${await Roles.accountPositionHtml(u)}
      <div class="sd-info-row"><span class="sd-muted">이메일</span><strong>${escapeHtml(u.email || '없음')}</strong></div>
      <div class="sd-info-row"><span class="sd-muted">가입일</span><strong>${new Date(u.createdAt).toLocaleDateString()}</strong></div>
      <div class="sd-setting-row stacked"><div class="sd-setting-copy"><strong>GitHub 연결</strong><p>${u.githubLogin ? `${escapeHtml(u.githubLogin)}에 연결돼 있어요. 비밀번호를 잊었을 때 본인 확인에 써요.` : '연결하면 GitHub 메일이 대표 메일이 되고, 비밀번호를 잊었을 때 GitHub로 본인 확인을 할 수 있어요.'}</p></div>
        <div class="sd-setting-control sd-actions">${u.githubLogin
          ? `<button type="button" class="sd-btn sd-btn-small" data-gh-relink>${ico('refresh-cw')}다시 연결</button><button type="button" class="sd-btn sd-btn-small sd-btn-ghost sd-danger-text" data-gh-unlink>연결 해제</button>`
          : `<button type="button" class="sd-btn sd-btn-small sd-btn-primary" data-gh-link>${ico('github')}GitHub 연결</button>`}</div></div>
      <button type="button" class="sd-menu-row" data-pw><span class="sd-menu-icon">${ico('key-round')}</span><span class="sd-grow"><strong>비밀번호 변경</strong><span class="sd-muted">바꾸면 다른 기기는 다시 로그인해야 해요.</span></span>${ico('chevron-right')}</button>
      ${u.role === 'owner' ? '' : `<div class="sd-danger-zone"><h3>회원 탈퇴</h3><p class="sd-muted sd-gap">탈퇴하면 바로 로그인이 막히고, 내 데이터·파일은 30일 뒤 완전히 삭제돼요. 그 전에는 운영진에게 복구를 요청할 수 있어요.</p>
        <button type="button" class="sd-btn sd-btn-ghost sd-danger-text sd-gap" data-withdraw>탈퇴하기</button></div>`}`;
  };
  const pwField = (id, label) => `<div class="sd-field"><label for="${id}">${label}</label><input type="password" class="sd-input" id="${id}" autocomplete="off"></div>`;
  P.el.addEventListener('click', async e => {
    if (e.target.closest('[data-gh-link],[data-gh-relink]')) {
      const token = await githubDeviceFlow(); if (!token) return;
      const x = await window.api.accountGithubLink(token);
      if (!x?.ok) return showToast(x?.error || '연결 실패');
      showToast('GitHub을 연결했어요'); return render();
    }
    if (e.target.closest('[data-gh-unlink]')) {
      if (!(await UI.confirm({ title: 'GitHub 연결을 해제할까요?', body: '비밀번호를 잊으면 운영진에게 임시 비밀번호를 받아야 해요.', ok: '연결 해제', danger: true }))) return;
      const x = await window.api.accountGithubUnlink(); if (!x?.ok) return showToast(x?.error || '해제 실패');
      return render();
    }
    if (e.target.closest('[data-posreq]')) return Roles.requestOfficer(render);
    if (e.target.closest('[data-posreq-cancel]')) return Roles.cancelRequest(render);
    if (e.target.closest('[data-pw]')) {
      const s = UI.sheet('비밀번호 변경', `<form id="ac-pw" novalidate>${pwField('ac-cur', '현재 비밀번호')}${pwField('ac-new', '새 비밀번호 (8자 이상)')}${pwField('ac-new2', '새 비밀번호 확인')}
        <p class="sd-error" id="ac-err" hidden></p><button class="sd-btn sd-btn-primary sd-btn-block">바꾸기</button></form>`);
      s.el.querySelector('#ac-pw').onsubmit = async ev => {
        ev.preventDefault();
        const err = t => { const el = s.el.querySelector('#ac-err'); el.textContent = t; el.hidden = false; };
        const cur = $('ac-cur').value, n = $('ac-new').value, n2 = $('ac-new2').value;
        if (n.length < 8) return err('새 비밀번호는 8자 이상이어야 해요.');
        if (n !== n2) return err('새 비밀번호 확인이 일치하지 않아요.');
        const x = await window.api.accountPassword(cur, n);
        if (!x?.ok) return err(x?.error || '변경 실패');
        s.close(); showToast('비밀번호를 바꿨어요');
      };
      return;
    }
    if (e.target.closest('[data-withdraw]')) {
      const s = UI.sheet('회원 탈퇴', `<form id="ac-wd" novalidate><p class="sd-muted">본인 확인을 위해 비밀번호를 입력해주세요. 30일 뒤 내 데이터·파일이 완전히 삭제돼요.</p>
        ${pwField('ac-wd-pw', '비밀번호')}<p class="sd-error" id="ac-wd-err" hidden></p><button class="sd-btn sd-btn-danger sd-btn-block">탈퇴하기</button></form>`);
      s.el.querySelector('#ac-wd').onsubmit = async ev => {
        ev.preventDefault();
        const pw = $('ac-wd-pw').value; if (!pw) return;
        if (!(await UI.confirm({ title: '정말 탈퇴할까요?', body: '바로 로그인이 막히고, 30일 뒤 내 데이터와 파일이 완전히 삭제돼요.', ok: '탈퇴', danger: true }))) return;
        const x = await window.api.accountWithdraw(pw);
        if (!x?.ok) { const el = s.el.querySelector('#ac-wd-err'); el.textContent = x?.error || '탈퇴 실패'; el.hidden = false; return; }
        s.close(); P.close(); $('settings').classList.add('hidden');
        state.syncEnabled = false;
        showGate(true, '탈퇴했습니다. 30일 안에는 운영진에게 복구를 요청할 수 있어요.');
      };
    }
  });
  render();
}
// 회원 관리(운영진): 검색 · 정지/해제 · 임시 비밀번호 · 운영진 지정(최고 관리자) · 삭제/복구
async function openMembersPanel() {
  const P = UI.panel('members-panel', '회원 관리', '운영진 관리');
  const myRole = state.serverRole;
  let query = '';
  const render = async () => {
    const r = await window.api.adminUsers();
    if (!r?.ok) { P.body.innerHTML = `<div class="sd-empty"><span class="sd-ico" data-icon="circle-alert" aria-hidden="true"></span><h3>불러오지 못했어요.</h3><p>${escapeHtml(r?.error || '')}</p></div>`; return; }
    const rank = { owner: 3, admin: 2, member: 1 }, canTouch = u => (rank[u.role] || 0) < (rank[myRole] || 0);
    const daysLeft = u => Math.max(0, 30 - Math.floor((Date.now() - new Date(u.deletedAt).getTime()) / 86400000));
    const match = u => !query || (u.displayName + u.username).toLowerCase().includes(query);
    const row = (u, acts) => `<div class="mrow sd-member-row" data-id="${u.id}" data-name="${escapeHtml(u.displayName)}">
      <div class="sd-row"><span class="sd-avatar">${escapeHtml(u.displayName.slice(0, 1))}</span><div class="sd-grow"><strong>${escapeHtml(u.displayName)}</strong>
        ${Roles.badges(u.role, u.position)}${u.status === 'suspended' ? '<span class="sd-badge sd-badge-danger">정지</span>' : ''}
        <span class="sd-muted" style="display:block">${escapeHtml(u.username)} · ${u.githubLogin ? 'GitHub ' + escapeHtml(u.githubLogin) : 'GitHub 미연결'} · 가입 ${new Date(u.createdAt).toLocaleDateString()}${u.deletedAt ? ' · ' + daysLeft(u) + '일 뒤 완전 삭제' : ''}</span></div></div>
      ${acts ? `<div class="sd-actions acts">${acts}</div>` : ''}</div>`;
    const btn = (act, label, extra = '') => `<button type="button" class="sd-btn sd-btn-small" data-act="${act}" ${extra}>${label}</button>`;
    // 직책: 관리자는 자기보다 낮은 권한의 회원을 부원↔임원, 회장이 걸리면 최고 관리자만. 최고 관리자는 본인 직책도
    const canPosition = u => (myRole === 'owner' || (canTouch(u) && u.position !== 'president')) && (u.status === 'approved' || u.status === 'suspended');
    const posBtn = u => canPosition(u) ? btn('position', '직책 변경', `data-pos="${u.position || 'member'}"`) : '';
    const active = r.users.filter(u => (u.status === 'approved' || u.status === 'suspended') && match(u));
    const deleted = r.users.filter(u => u.status === 'deleted' && match(u));
    P.sub.hidden = false; P.sub.textContent = `내 권한: ${ROLE_LABEL[myRole]}`;
    const focused = document.activeElement?.id === 'mem-q';
    P.body.innerHTML = `<label class="sd-search"><span class="sd-ico" data-icon="search" aria-hidden="true"></span><span class="sd-sr-only">회원 검색</span><input id="mem-q" type="search" placeholder="이름이나 학번으로 찾기" value="${escapeHtml(query)}"></label>
      <h3 class="sd-gap-lg">회원 <span class="sd-muted">${active.length}</span></h3>
      ${active.map(u => row(u, canTouch(u) ? [posBtn(u),
        u.status === 'suspended' ? btn('approve', '정지 해제') : btn('suspend', '정지'),
        u.status === 'approved' ? btn('temp-password', '임시 비밀번호') : '',
        myRole === 'owner' && u.status === 'approved' ? (u.role === 'admin' ? btn('role', '운영진 해제', 'data-role="member"') : btn('role', '운영진 지정', 'data-role="admin"')) : '',
        btn('delete', '삭제', 'class="sd-btn sd-btn-small sd-btn-ghost sd-danger-text"').replace('class="sd-btn sd-btn-small" ', '')].join('') : posBtn(u))).join('') || '<p class="sd-muted sd-gap">찾는 회원이 없어요.</p>'}
      <h3 class="sd-gap-lg">삭제된 회원 <span class="sd-muted">${deleted.length} · 30일 안에 복구 가능</span></h3>
      ${deleted.map(u => row(u, canTouch(u) ? btn('restore', '복구') : '')).join('') || '<p class="sd-muted sd-gap">없어요.</p>'}`;
    if (focused) { const q = $('mem-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  };
  P.el.addEventListener('input', e => { if (e.target.id === 'mem-q') { query = e.target.value.trim().toLowerCase(); render(); } });
  P.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const rowEl = b.closest('.mrow'), id = rowEl.dataset.id, name = rowEl.dataset.name, act = b.dataset.act;
    if (act === 'position') {
      const pos = await Roles.pickPosition({ title: '직책 변경', name, current: b.dataset.pos });
      if (!pos || pos === b.dataset.pos) return;
      const x = await window.api.adminAction(id, 'position', pos);
      if (!x?.ok) return showToast(x?.error || '바꾸지 못했어요');
      showToast(`${name}님의 직책을 ${Roles.POS[pos]}(으)로 바꿨어요`); return render();
    }
    const ask = { suspend: `${name}님을 정지할까요? 접속이 바로 끊겨요.`, delete: `${name}님을 삭제할까요? 바로 로그인이 막히고 30일 뒤 데이터가 완전히 삭제돼요.`,
      'temp-password': `${name}님의 임시 비밀번호를 만들까요? 지금 비밀번호와 로그인이 모두 끊겨요.`, role: b.dataset.role === 'admin' ? `${name}님을 운영진으로 지정할까요?` : `${name}님의 운영진 권한을 해제할까요?` }[act];
    if (ask && !(await UI.confirm({ title: `${name}님 · ${b.textContent.trim()}`, body: ask, ok: b.textContent.trim(), danger: ['suspend', 'delete'].includes(act) }))) return;
    b.disabled = true;
    const x = await window.api.adminAction(id, act, b.dataset.role);
    if (!x?.ok) { b.disabled = false; return showToast(x?.error || '처리 실패'); }
    if (act === 'temp-password') {
      const s = UI.sheet('임시 비밀번호', `<p class="sd-muted">${escapeHtml(name)}님에게 직접 전달해 주세요. 첫 로그인 때 새 비밀번호로 바꾸게 돼요. 이 창을 닫으면 다시 볼 수 없어요.</p>
        <div class="sd-login-code" id="temp-pw">${escapeHtml(x.tempPassword)}</div><div class="sd-actions"><button type="button" class="sd-btn" data-copy-temp><span class="sd-ico" data-icon="copy" aria-hidden="true"></span>복사</button><button type="button" class="sd-btn sd-btn-primary" data-sheet-close>확인</button></div>`);
      s.el.querySelector('[data-copy-temp]').onclick = () => { navigator.clipboard.writeText(x.tempPassword); showToast('복사했어요'); };
    } else showToast({ approve: '정지를 풀었어요', suspend: '정지했어요', delete: '삭제했어요(30일 보관)', restore: '복구했어요', role: '역할을 바꿨어요' }[act] || '처리했어요');
    render(); refreshAdminList();
  });
  render();
}
if (SERVER_MODE) { $('btn-account').onclick = openAccountPanel; $('btn-members').onclick = openMembersPanel; }
// 파일 변경 후 자동 동기화(디바운스) — 연결돼 있을 때만
let _gitSyncT = null;
function scheduleGitSync() {
  clearTimeout(_gitSyncT);
  _gitSyncT = setTimeout(async () => {
    try { if (state.syncEnabled && !_quitting) await initSync(); } catch (e) {}
  }, 8000);
}
$('inp-autostart').onchange = async () => {
  const on = await window.api.setAutoStart($('inp-autostart').checked);
  $('inp-autostart').checked = on;
  showToast(on ? '윈도우 시작 시 자동 실행을 켰어요' : '자동 실행을 껐어요');
};

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  ['dark', 'light', 'cbnu', 'baekjoon', 'gray'].forEach((t) => { const b = $('theme-' + t); if (b) b.classList.toggle('sel', state.theme === t); });
}
function setTheme(t) { state.theme = t; persist({ theme: t }); applyTheme(); }
function applyClockFormat() {
  ['h', 'hm', 'hms'].forEach((f) => { const b = $('clk-' + f); if (b) b.classList.toggle('sel', state.clockFormat === f); });
  updateClock();
}
function setClockFormat(f) { state.clockFormat = f; persist({ clockFormat: f }); applyClockFormat(); }
$('clk-h').onclick = () => setClockFormat('h');
$('clk-hm').onclick = () => setClockFormat('hm');
$('clk-hms').onclick = () => setClockFormat('hms');
$('theme-dark').onclick = () => setTheme('dark');
$('theme-light').onclick = () => setTheme('light');
$('theme-cbnu').onclick = () => setTheme('cbnu');
$('theme-baekjoon').onclick = () => setTheme('baekjoon');
$('theme-gray').onclick = () => setTheme('gray');
$('btn-lms-dump').onclick = async () => {
  $('lms-dump-msg').textContent = '저장 중…';
  const r = await window.api.lmsDump();
  $('lms-dump-msg').textContent = r && r.dir ? `저장됨: ${r.dir}` : ('오류: ' + (r && r.error || '실패'));
};

// A draft remains local to the preview until the user explicitly applies it.
function previewSyllabus(result) {
  const ov = document.createElement('div');
  ov.id = 'syllabus-preview';
  ov.style.cssText = 'position:absolute;inset:0;z-index:30;background:var(--bg);padding:18px;overflow:auto;display:flex;flex-direction:column;gap:10px;font-size:12px;';
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', '강의계획서 미리보기');
  ov.innerHTML = `<h2 style="font-size:15px">강의계획서 미리보기</h2>
    <div>${escapeHtml(result.filename)}</div><div style="color:var(--muted)">${escapeHtml(result.warning)}</div>
    <label>과목명 <input id="sy-name" type="text" style="width:100%" /></label>
    <label>교수 (선택) <input id="sy-prof" type="text" style="width:100%" /></label>
    <div id="sy-times"></div><button id="sy-add" class="btn mini">수업 시간 추가</button>
    <label>반영 방법 <select id="sy-target" style="width:100%"><option value="">새 과목으로 추가</option></select></label>
    <div style="color:var(--muted);line-height:1.6">선택한 과목만 추가·교체합니다. 반영한 시간표는 기기 간 공유됩니다.</div>
    <div id="sy-error" style="color:#ff7b7b" role="alert"></div>
    <div style="display:flex;gap:8px"><button id="sy-cancel" class="btn" style="flex:1">취소</button><button id="sy-apply" class="btn primary" style="flex:1">확인 후 시간표 반영</button></div>`;
  $('app').appendChild(ov);
  const q = id => ov.querySelector('#' + id);
  q('sy-name').value = result.draft.name; q('sy-prof').value = result.draft.professor;
  const baseline = JSON.stringify(state.timetableFull);
  state.timetableFull.forEach((s, i) => {
    const option = document.createElement('option'); option.value = String(i); option.textContent = s.name + ' 교체'; q('sy-target').appendChild(option);
  });
  const matching = state.timetableFull.map((s, i) => s.name === result.draft.name ? i : -1).filter(i => i >= 0);
  if (matching.length === 1) q('sy-target').value = String(matching[0]);
  const addTime = (time = { day: '', start: '', end: '', place: '' }) => {
    const row = document.createElement('div'); row.className = 'sy-time';
    row.style.cssText = 'border:1px solid var(--line);padding:10px;border-radius:8px;margin-bottom:8px;display:flex;flex-wrap:wrap;gap:8px;';
    row.innerHTML = `<label>요일 <select class="sy-day"><option value="">선택</option>${DAY_NAMES.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></label>
      <label>시작 <input class="sy-start" type="time" step="300" /></label><label>종료 <input class="sy-end" type="time" step="300" /></label>
      <label>강의실 <input class="sy-place" type="text" /></label><button class="btn mini sy-remove">삭제</button>`;
    for (const key of ['day', 'start', 'end', 'place']) row.querySelector('.sy-' + key).value = time[key];
    row.querySelector('.sy-remove').onclick = () => row.remove();
    q('sy-times').appendChild(row);
  };
  result.draft.times.forEach(addTime); q('sy-add').onclick = () => addTime();
  const close = () => { ov.remove(); $('btn-syllabus').focus(); };
  q('sy-cancel').onclick = close;
  ov.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.isComposing) close(); });
  q('sy-apply').onclick = () => {
    try {
      if (JSON.stringify(state.timetableFull) !== baseline) throw new Error('다른 기기 또는 새로고침으로 시간표가 바뀌었습니다. 취소 후 PDF를 다시 열어 주세요.');
      const draft = { name: q('sy-name').value, professor: q('sy-prof').value, times: [...ov.querySelectorAll('.sy-time')].map(row => Object.fromEntries(['day', 'start', 'end', 'place'].map(key => [key, row.querySelector('.sy-' + key).value]))) };
      const subject = syllabusSubject(draft);
      const subjects = mergeSyllabus(state.timetableFull, subject, q('sy-target').value);
      state.timetableSource = 'syllabus'; state.timetableFull = subjects;
      persist({ timetableSource: 'syllabus', timetableFull: subjects });
      renderTimetable(subjects); close();
      $('syllabus-msg').textContent = '강의계획서 시간표를 반영했습니다.';
    } catch (error) { q('sy-error').textContent = error.message; }
  };
  q('sy-name').focus();
}
function manualTimetable(message = '요일·시간·강의실을 직접 입력해 주세요.') {
  const result = parseSyllabus('');
  previewSyllabus({ ...result, filename: '시간표 직접 입력', warning: message });
}
$('btn-manual-timetable').onclick = () => manualTimetable();
$('btn-syllabus').onclick = async () => {
  $('btn-syllabus').disabled = true; $('syllabus-msg').textContent = 'PDF를 선택하면 내용을 읽어 미리 보여드립니다…';
  try {
    const result = await window.api.importSyllabus();
    $('syllabus-msg').textContent = '';
    if (result.canceled) return;
    if (!result.ok) { manualTimetable(result.error + ' 아래에 수업 시간을 직접 입력할 수 있습니다.'); return; }
    previewSyllabus(result);
  } catch (error) { $('syllabus-msg').textContent = error.message; }
  finally { $('btn-syllabus').disabled = false; }
};

// ---------- 미니 프롬프트 ----------
function miniPrompt(title) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.style.cssText = 'position:absolute;inset:0;z-index:30;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;';
    ov.innerHTML = `<div style="background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:16px;width:80%;max-width:280px;">
      <div style="font-size:12px;margin-bottom:8px;">${escapeHtml(title)}</div>
      <input type="text" id="mp-in" style="width:100%;margin-bottom:10px;" />
      <div style="display:flex;gap:8px;"><button class="btn" id="mp-cancel" style="flex:1;">취소</button><button class="btn primary" id="mp-ok" style="flex:1;">확인</button></div>
    </div>`;
    $('app').appendChild(ov);
    const inp = ov.querySelector('#mp-in'); inp.focus();
    const done = (v) => { ov.remove(); resolve(v); };
    ov.querySelector('#mp-cancel').onclick = () => done(null);
    ov.querySelector('#mp-ok').onclick = () => done(inp.value.trim() || null);
    inp.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229 || e.repeat) return; if (e.key === 'Enter') done(inp.value.trim() || null); if (e.key === 'Escape') done(null); });
  });
}

// =====================================================================
// 초기화
// =====================================================================
// 실험실 앱 표시: 운영 앱과 헷갈리지 않게 헤더에 LAB 배지
if (IS_LAB) {
  document.title = 'Studeck Lab';
  document.querySelector('header .brand')?.insertAdjacentHTML('beforeend', '<span class="lab-badge">LAB</span>');
}

(async () => {
  const cfg = await window.api.loadConfig();
  state.syncEnabled = !!cfg.sync?.enabled;
  state.serverRole = cfg.sync?.role || 'member';
  if (SERVER_MODE && !state.syncEnabled) showGate(true); // 서버 모드: 로그인 전에는 시작 화면만
  state.opacity = typeof cfg.opacity === 'number' ? cfg.opacity : 100;
  state.alwaysOnTop = cfg.alwaysOnTop !== false;
  if (cfg.opacity) { $('inp-opacity').value = cfg.opacity; window.api.setOpacity(cfg.opacity / 100); }
  if (typeof cfg.alwaysOnTop === 'boolean') { $('inp-top').checked = cfg.alwaysOnTop; window.api.setAlwaysOnTop(cfg.alwaysOnTop); }
  state.subjects = cfg.subjects || [];
  state.todos = cfg.todos || [];
  state.events = cfg.events || [];
  state.lms = cfg.lms || null;
  state.notifyState = Object.assign({ lastSummaryDate: '', firedIds: [], seenNotices: [] }, cfg.notifyState || {});
  state.lmsAuto = cfg.lmsAuto !== false;
  $('inp-lms-auto').checked = state.lmsAuto;
  loadLmsRemember();
  state.theme = ['light', 'cbnu', 'baekjoon', 'gray'].includes(cfg.theme) ? cfg.theme : 'dark';
  applyTheme();
  state.focus = cfg.focus && Array.isArray(cfg.focus.sessions) ? cfg.focus : { sessions: [] };
  state.attendance = cfg.attendance && typeof cfg.attendance === 'object' ? { semesterStart: cfg.attendance.semesterStart || '', overrides: cfg.attendance.overrides || {} } : { semesterStart: '', overrides: {} };
  state.readIds = Array.isArray(cfg.readIds) ? cfg.readIds : [];
  state.starredLms = Array.isArray(cfg.starredLms) ? cfg.starredLms : [];
  state.notifyPrefs = Object.assign({ morningHour: 8, deadlineAlerts: true, classAlerts: true }, cfg.notifyPrefs || {});
  $('inp-classalert').checked = state.notifyPrefs.classAlerts !== false;
  $('inp-morning').value = String(state.notifyPrefs.morningHour).padStart(2, '0') + ':00';
  $('inp-deadline').checked = state.notifyPrefs.deadlineAlerts !== false;
  state.rolloverOverdue = cfg.rolloverOverdue !== false;
  $('inp-rollover').checked = state.rolloverOverdue;
  state.lmsDone = (cfg.lmsDone && typeof cfg.lmsDone === 'object') ? cfg.lmsDone : {};
  state.onboarding = (cfg.onboarding && typeof cfg.onboarding === 'object') ? cfg.onboarding : {};   // 첫 실행 안내(이 기기 전용)
  state.currentTerm = typeof cfg.currentTerm === 'string' ? cfg.currentTerm : '';
  state.semesterArchive = (cfg.semesterArchive && typeof cfg.semesterArchive === 'object') ? cfg.semesterArchive : {};
  state.semesterSnooze = typeof cfg.semesterSnooze === 'string' ? cfg.semesterSnooze : '';   // '나중에'(이 기기)
  state.materialsDone = (cfg.materialsDone && typeof cfg.materialsDone === 'object') ? cfg.materialsDone : {};
  state.assignDone = (cfg.assignDone && typeof cfg.assignDone === 'object') ? cfg.assignDone : {};
  // v1.1.10: 과제 파일이 잘못된 폴더(수업자료)로 저장되던 기록 1회 초기화 → 다음 새로고침에 '과제' 폴더로 재수집
  if (!cfg.assignFix1) { state.assignDone = {}; persist({ assignDone: {}, assignFix1: true }); }
  // v1.0.11: 예전 잘못 받은 기록(view.php HTML) 1회 초기화 → 다음 새로고침에 올바른 파일로 재다운로드
  if (!cfg.materialsFix2) { state.materialsDone = {}; persist({ materialsDone: {}, materialsFix2: true }); }
  state.newMaterials = Array.isArray(cfg.newMaterials) ? cfg.newMaterials : [];
  state.autoDownload = cfg.autoDownload !== false;
  $('inp-autodl').checked = state.autoDownload;
  state.matCourses = (cfg.matCourses && typeof cfg.matCourses === 'object') ? cfg.matCourses : {};
  state.grades = (cfg.grades && typeof cfg.grades === 'object' && cfg.grades.terms) ? cfg.grades : { terms: {} };
  state.noticeTodo = (cfg.noticeTodo && typeof cfg.noticeTodo === 'object') ? { off: {}, known: {}, seen: [], ...cfg.noticeTodo } : { off: {}, known: {}, seen: [] };
  state.clockFormat = ['h', 'hm', 'hms'].includes(cfg.clockFormat) ? cfg.clockFormat : 'hms';
  applyClockFormat();
  state.focusGoalMin = (typeof cfg.focusGoalMin === 'number' && cfg.focusGoalMin > 0) ? cfg.focusGoalMin : 120;
  state.focusDayStart = (Number.isInteger(cfg.focusDayStart) && cfg.focusDayStart >= 0 && cfg.focusDayStart < 1440) ? cfg.focusDayStart : 300;  // 집중 공부일 시작(분, 기본 05:00)
  if ($('inp-focus-goal')) $('inp-focus-goal').value = String(Math.round(state.focusGoalMin / 60 * 10) / 10);
  try { $('inp-autostart').checked = await window.api.getAutoStart(); } catch (e) {}
  state.todoDraft = { due: todayStr(), subject: null, repeat: null };
  rolloverOverdue();  // 실행 시 지난 미완료 할 일을 오늘로 이월
  tidyNoticeTodos();
  renderSummary();
  updateClock();
  setInterval(updateClock, 1000);  // 헤더 시계(초 단위)
  updateLmsBadge();

  if (Array.isArray(cfg.timetableFull) && cfg.timetableFull.length) renderTimetable(cfg.timetableFull);
  else showTimetableState('empty');
  state.semesterReady = true; renderOnboarding(); renderSemesterCard();

  if (state.lms && state.lms.courses && state.lms.courses.length) {
    window.api.lmsStatus().then((s) => { if (s && s.valid) doLmsRefresh(true); });
  }
  // 시작 시 GitHub에서 최신 자료·개인데이터 받아오기(+로컬 변경 올리기)
  const firstSync = await initSync();
  if (SERVER_MODE && state.syncEnabled && !(firstSync?.ok === false && await handleAuthLost(firstSync.error))) {
    const me = await window.api.serverRefreshMe();
    if (me?.ok) state.serverRole = me.role;
    // 임시 비밀번호를 아직 안 바꿨으면 다시 로그인해서 바꾸게 한다.
    if (me?.mustChangePassword) { await window.api.serverLogout(); state.syncEnabled = false; gateTab('login'); showGate(true, '임시 비밀번호로 로그인한 뒤 새 비밀번호를 정해 주세요.', 'err'); }
    refreshAdminList(true);
  }
  setInterval(async () => {
    if (!state.syncEnabled || _quitting) return;
    const r = await initSync();
    if (r?.ok === false) handleAuthLost(r.error);
  }, 60000);

  // 과제 제출 창을 닫으면 자동 새로고침 → 제출한 과제가 '완료'로 전환
  window.api.onSubmissionClosed(() => {
    if (state.lms && state.lms.courses && state.lms.courses.length && state.lms.sessionValid !== false) {
      setTimeout(() => doLmsRefresh(true), 600);
    }
  });

  setTimeout(tick, 2500);
  setInterval(tick, 60 * 1000);
  setInterval(() => { if (state.lmsAuto) doLmsRefresh(true); }, 3 * 60 * 60 * 1000);

  // LMS 세션 킵얼라이브: 10분마다 로그인 페이지를 살짝 불러와 서버 활동 갱신(+쿠키 영구화).
  // 위젯이 켜져 있는 한 idle 타임아웃으로 세션이 끊기지 않는다. 끊겼으면 1회 알림.
  setInterval(async () => {
    if (!(state.lms && state.lms.courses && state.lms.courses.length)) return;
    if (state.lms.sessionValid === false) return;
    const s = await window.api.lmsStatus();
    if (s && !s.valid) {
      state.lms.sessionValid = false;
      persist({ lms: state.lms });
      window.api.notify('LMS 로그인 필요', 'LMS 세션이 만료됐어요. LMS 탭에서 다시 로그인해주세요.');
      if (currentTab === 'lms') renderLms();
    }
  }, 10 * 60 * 1000);
})();
