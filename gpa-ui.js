// 학점 계산기(학습 › 학점 계산기) — GPT 최종 디자인(design-request/gpt-gpa-final) 이식.
// 계산은 gpa.js(window.Gpa), 자료는 state.grades(내 기기끼리만 동기화). 화면 시트는 디자인대로 화면 안 아래 시트.
(function () {
  const G = window.Gpa;
  const GRADES = G.GRADES;
  const PARTS = [['1', '1학기'], ['S', '여름'], ['2', '2학기'], ['W', '겨울']];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n) => `<span class="sd-ico" data-icon="${n}" aria-hidden="true"></span>`;
  const gpaText = (n) => (n == null ? '—' : Number(n).toFixed(2));
  const creditsText = (n) => Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  const sumCredits = (rows) => rows.reduce((a, c) => a + (G.normCredits(c.credits) || 0), 0);

  const M = { expanded: new Set(), term: '', id: '', dialog: '', opener: null, back: null, loading: false };
  const view = () => $('view-gpa');
  const screen = () => view().querySelector('.gpa-screen');
  const cur = () => G.currentTerm();
  const grades = () => (state.grades && state.grades.terms ? state.grades : (state.grades = { terms: {} }));
  const course = () => (grades().terms[M.term] || []).find((c) => c.id === M.id);
  const lmsLinked = () => !!(state.lms && state.lms.courses && state.lms.courses.length);

  function badge(grade, large) {
    if (!GRADES.includes(grade)) return '';
    return `<span class="gpa-badge${large ? ' gpa-badge-large' : ''}"><img src="${G.badgeSrc(grade)}" alt="${grade} 배지"><span class="gpa-badge-fallback" aria-hidden="true">${grade}</span></span>`;
  }
  function summary(r) {
    return `<section class="gpa-summary" aria-label="전체 성적 요약"><div class="gpa-summary-top"><div><p class="gpa-caption">전체 평점</p><div class="gpa-score gpa-number">${gpaText(r.total.gpa)} <small>/ 4.5</small></div></div>${r.total.gpa == null ? '' : badge(G.badgeFor(r.total.gpa), true)}</div>
      <div class="gpa-metrics"><span><span class="gpa-caption">전공 평점</span><strong class="gpa-number">${gpaText(r.major.gpa)}</strong></span><span><span class="gpa-caption">취득 학점</span><strong class="gpa-number">${creditsText(r.total.earned)}학점</strong></span></div>
      ${r.total.pending ? `<p class="gpa-caption gpa-pending">성적 대기 ${creditsText(r.total.pending)}학점</p>` : ''}<p class="gpa-caption gpa-pending">평점 반영 ${creditsText(r.total.gpaCredits)}학점</p></section>`;
  }
  function flow(r) {
    if (r.byTerm.length < 2) return '';
    return `<section class="gpa-flow" aria-label="학기별 평점"><h2>학기 흐름</h2><p class="gpa-caption">4.5 만점 · 학기를 누르면 과목으로 이동</p><div class="gpa-chart">${r.byTerm.map((t) => `<button type="button" data-action="jump" data-term="${esc(t.term)}" class="${t.term === cur() ? 'is-current' : ''}" aria-label="${esc(t.label)} 평점 ${gpaText(t.gpa)}, 과목 목록으로 이동"><span class="gpa-chart-value gpa-number">${gpaText(t.gpa)}</span><span class="gpa-chart-track">${t.gpa == null ? '' : `<span class="gpa-chart-mark" style="height:${Math.max(2, (t.gpa / 4.5) * 56)}px"></span>`}</span><span>${esc(t.term.replace('-S', '-여름').replace('-W', '-겨울'))}</span></button>`).join('')}</div></section>`;
  }
  function row(c, term) {
    const g = G.normGrade(c.grade);
    return `<li class="gpa-course"><div><div class="gpa-course-name">${esc(c.name)}</div><div class="gpa-course-meta">${creditsText(c.credits)}학점 · ${c.major ? '전공' : '교양·기타'}${c.creditsFrom === 'manual' ? ' <span class="gpa-manual">· 직접 고침</span>' : ''}</div></div>
      <button class="gpa-grade-button${g ? '' : ' is-pending'}" type="button" data-action="grade" data-term="${esc(term)}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} 성적 ${g || '아직 없음'}, 선택">${badge(g)}<span>${g || '성적 선택'}</span></button>
      <button class="gpa-more" type="button" data-action="menu" data-term="${esc(term)}" data-id="${esc(c.id)}" aria-label="${esc(c.name)} 더 보기">${icon('ellipsis')}</button></li>`;
  }
  function termView(term, rows, r) {
    const open = M.expanded.has(term), t = r.byTerm.find((x) => x.term === term), panel = 'gpa-term-' + term;
    return `<section class="gpa-term" data-term-section="${esc(term)}"><button type="button" class="gpa-term-toggle" data-action="toggle-term" data-term="${esc(term)}" aria-expanded="${open}" aria-controls="${panel}"><span><span class="gpa-term-name">${esc(t.label)}</span>${term === cur() ? ' <span class="gpa-caption">이번 학기</span>' : ''}<span class="gpa-term-sub">학기 평점 ${gpaText(t.gpa)} · 수강 ${creditsText(sumCredits(rows))}학점${t.pending ? ' · 대기 ' + creditsText(t.pending) + '학점' : ''}</span></span><span class="gpa-term-chevron" aria-hidden="true">${open ? '⌃' : '⌄'}</span></button>
      <div id="${panel}" ${open ? '' : 'hidden'}>${rows.length ? `<ul class="gpa-course-list">${rows.map((c) => row(c, term)).join('')}</ul>` : '<p class="gpa-term-empty">아직 과목이 없어요. 첫 과목을 추가해 보세요.</p>'}<button type="button" class="sd-btn gpa-add-course" data-action="add-course" data-term="${esc(term)}">${icon('plus')} 과목 직접 추가</button></div></section>`;
  }
  function body(r) {
    const terms = grades().terms, keys = Object.keys(terms);
    if (!keys.length && M.loading) return `<section aria-busy="true" aria-label="학점 읽는 중"><div class="gpa-notice" role="status">강의계획서에서 학점 읽는 중…<br>과목당 몇 초 걸릴 수 있어요.</div>${((state.lms && state.lms.courses) || []).slice(0, 6).map((c) => `<div class="gpa-course"><div><div>${esc(cleanCourse(c.name) || c.name)}</div><div class="gpa-skeleton"></div></div><span class="gpa-caption">확인 중</span></div>`).join('')}</section>`;
    if (!keys.length) return `<section class="gpa-empty"><div class="gpa-empty-mark" aria-hidden="true">—</div><h2>이번 학기 과목을 불러올까요?</h2><p>${lmsLinked() ? '이번 학기 강의계획서에서 학점을 아직 못 읽었어요. 다시 읽거나 직접 추가해 주세요' : 'LMS에 로그인하면 이번 학기 과목과 학점이 자동으로 들어와요'}</p>${lmsLinked() ? '<button class="sd-btn sd-btn-primary" data-action="reload" type="button">학점 다시 읽기</button>' : '<button class="sd-btn sd-btn-primary" data-action="login" type="button">LMS로 가기</button>'}<button class="sd-btn sd-btn-ghost" data-action="add-term" type="button">지난 학기 직접 추가</button></section>`;
    const curRows = terms[cur()] || [];
    const first = curRows.length && curRows.every((c) => !G.normGrade(c.grade)) && keys.length === 1;
    return `${first ? `<div class="gpa-notice">이번 학기 ${curRows.length}과목 · ${creditsText(sumCredits(curRows))}학점을 불러왔어요.<br>오른쪽에서 성적을 골라 주세요.</div>` : ''}${keys.sort((a, b) => G.termSortKey(b) - G.termSortKey(a)).map((t) => termView(t, terms[t], r)).join('')}<button class="sd-btn gpa-add-term" type="button" data-action="add-term">${icon('plus')} 학기 추가</button>`;
  }
  function render() {
    const r = G.report(grades());
    const scroll = screen() ? screen().querySelector('.gpa-scroll')?.scrollTop || 0 : 0;
    view().innerHTML = `<section class="gpa-screen" aria-label="학점 계산기"><div class="gpa-scroll"><div class="gpa-page-header"><button class="sd-btn sd-btn-ghost gpa-back" type="button" data-action="back">${icon('chevron-left')}${esc(M.back ? M.back.label : '학습')}</button><h1>학점 계산기</h1><p class="gpa-caption">수업은 자동으로, 성적만 골라요</p></div>
      <div class="gpa-layout"><aside class="gpa-overview">${summary(r)}${flow(r)}</aside><div class="gpa-terms">${body(r)}<footer class="gpa-privacy"><p>성적은 나만 볼 수 있어요</p><p>내 기기 사이에서만 동기화돼요</p></footer></div></div></div>
      <div class="gpa-dialog-overlay" hidden></div></section>`;
    screen().querySelector('.gpa-scroll').scrollTop = scroll;
  }

  function save(message) {
    persist({ grades: state.grades });
    closeDialog(false); render();
    const b = [...screen().querySelectorAll('[data-action="grade"]')].find((x) => x.dataset.id === M.id);
    (b || screen().querySelector('[data-action="add-term"]'))?.focus({ preventScroll: true });
    if (message) showToast(message);
  }
  function closeDialog(restore = true) {
    const root = screen(); if (!root) return;
    root.querySelector('.gpa-dialog')?.remove(); root.querySelector('.gpa-dialog-overlay').hidden = true; M.dialog = '';
    if (restore && M.opener?.isConnected) M.opener.focus();
  }
  const options = (values, sel) => values.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  function showDialog(type) {
    if (!M.dialog) M.opener = document.activeElement;
    M.dialog = type;
    const root = screen(), c = course();
    root.querySelector('.gpa-dialog')?.remove(); root.querySelector('.gpa-dialog-overlay').hidden = false;
    let title = '', html = '';
    if (type === 'grade') {
      const g = G.normGrade(c.grade);
      title = '성적 선택';
      html = `<h2>${esc(c.name)}</h2><p class="gpa-caption">${creditsText(c.credits)}학점 · ${c.major ? '전공' : '교양·기타'}</p><div class="gpa-grade-grid">${GRADES.map((x) => `<button type="button" class="gpa-grade-choice" data-action="pick-grade" data-grade="${x}" aria-pressed="${g === x}">${badge(x)}<span>${x}</span></button>`).join('')}<button type="button" class="gpa-grade-choice" data-action="pick-grade" data-grade="" aria-pressed="${!g}">아직 없음</button></div><p class="gpa-dialog-hint">P·NP는 평점에서 제외돼요. P만 취득 학점에 포함돼요.<br>F는 평점에 포함되지만 취득 학점에는 포함되지 않아요.</p>`;
    } else if (type === 'add-term') {
      const [y, p] = cur().split('-');
      title = '학기 추가';
      html = `<form data-form="term"><label class="gpa-field">연도<input name="year" type="number" min="2000" max="2100" step="1" value="${y}" required></label><label class="gpa-field">학기<select name="part">${options(PARTS, p === '2' ? '1' : '2')}</select></label><p class="gpa-dialog-hint">학기를 만든 다음 과목과 성적을 넣을 수 있어요.</p><p class="gpa-error" role="alert"></p><button class="sd-btn sd-btn-primary sd-btn-block" type="submit">학기 만들기</button></form>`;
    } else if (type === 'add-course' || type === 'edit') {
      const editing = type === 'edit';
      title = editing ? '과목 정보 고치기' : '과목 직접 추가';
      html = `<p class="gpa-caption">${esc(G.termLabel(M.term))}</p><form data-form="${editing ? 'edit' : 'course'}"><label class="gpa-field">과목명<input name="name" value="${editing ? esc(c.name) : ''}" placeholder="예: 자료구조" maxlength="120" required ${editing ? 'readonly' : ''}></label>
        <div class="gpa-form-pair"><label class="gpa-field">학점<input name="credits" type="number" min="0.5" max="30" step="0.5" value="${editing ? c.credits : 3}" required></label><label class="gpa-field">구분<select name="major">${options([['true', '전공'], ['false', '교양·기타']], editing ? String(!!c.major) : 'true')}</select></label></div>
        ${editing ? '' : `<label class="gpa-field">성적<select name="grade">${options([['', '아직 없음'], ...GRADES.map((x) => [x, x])], '')}</select></label>`}
        <p class="gpa-dialog-hint">${editing ? '직접 고친 학점과 전공 여부는 LMS가 다시 덮어쓰지 않아요.' : '학점은 0.5 단위로 입력할 수 있어요.'}</p><p class="gpa-error" role="alert"></p><button class="sd-btn sd-btn-primary sd-btn-block" type="submit">${editing ? '변경 저장' : '과목 추가'}</button></form>`;
    } else if (type === 'menu') {
      title = c.name;
      html = `<p class="gpa-caption">${creditsText(c.credits)}학점 · ${c.major ? '전공' : '교양·기타'}</p><div class="gpa-menu-actions"><button type="button" class="sd-btn" data-action="edit">${icon('square-pen')} 학점·전공 여부 고치기</button><button type="button" class="sd-btn sd-danger-text" data-action="delete">${icon('trash-2')} 과목 삭제</button></div>`;
    } else if (type === 'delete') {
      title = '과목을 삭제할까요?';
      html = `<p class="gpa-confirm-copy">‘${esc(c.name)}’의 과목과 성적 기록을 삭제합니다.${c.origin !== 'manual' && M.term === cur() && lmsLinked() ? '<br><br>LMS에서 가져온 이번 학기 과목은 다음 동기화 때 다시 들어와요.' : ''}</p><div class="gpa-dialog-actions"><button type="button" class="sd-btn" data-action="close">취소</button><button type="button" class="sd-btn sd-btn-danger" data-action="confirm-delete">삭제</button></div>`;
    }
    const d = document.createElement('dialog');
    d.className = 'gpa-dialog'; d.setAttribute('open', ''); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'gpa-dialog-title');
    d.innerHTML = `<div class="gpa-handle" aria-hidden="true"></div><div class="gpa-dialog-head"><h2 id="gpa-dialog-title">${esc(title)}</h2><button type="button" class="gpa-close" data-action="close" aria-label="닫기">×</button></div>${html}`;
    root.append(d);
    const f = type === 'grade' ? (d.querySelector('[aria-pressed="true"]') || d.querySelector('button')) : d.querySelector('input:not([readonly]),select,button');
    f?.focus({ preventScroll: true });
  }

  function onClick(e) {
    if (e.target.closest('.gpa-dialog-overlay')) return closeDialog();
    const b = e.target.closest('button[data-action]'); if (!b) return;
    const a = b.dataset.action;
    if (b.dataset.term) M.term = b.dataset.term;
    if (b.dataset.id) M.id = b.dataset.id;
    if (['grade', 'menu', 'add-term', 'add-course', 'edit', 'delete'].includes(a)) return showDialog(a);
    if (a === 'close') return closeDialog();
    if (a === 'back') return M.back.go();
    if (a === 'login') { lmsLogin(); return; }
    if (a === 'reload') return reload();
    if (a === 'pick-grade') {
      const c = course(); if (!c) return closeDialog();
      c.grade = b.dataset.grade;
      return save(b.dataset.grade ? `${b.dataset.grade} 성적을 반영했어요.` : '성적 대기로 바꿨어요.');
    }
    if (a === 'toggle-term') {
      M.expanded.has(M.term) ? M.expanded.delete(M.term) : M.expanded.add(M.term);
      render(); [...screen().querySelectorAll('[data-action="toggle-term"]')].find((x) => x.dataset.term === M.term)?.focus({ preventScroll: true });
    }
    if (a === 'jump') {
      M.expanded.add(M.term); render();
      const t = [...screen().querySelectorAll('[data-term-section]')].find((x) => x.dataset.termSection === M.term);
      t?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      t?.querySelector('button')?.focus({ preventScroll: true });
    }
    if (a === 'confirm-delete') {
      grades().terms[M.term] = (grades().terms[M.term] || []).filter((x) => x.id !== M.id);
      save('과목을 삭제했어요.');
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    const form = e.target, data = new FormData(form), err = form.querySelector('.gpa-error');
    if (form.dataset.form === 'term') {
      const year = Number(data.get('year')), part = String(data.get('part'));
      if (!Number.isInteger(year) || year < 2000 || year > 2100) { err.textContent = '연도를 확인해 주세요.'; return; }
      const term = year + '-' + part;
      if (grades().terms[term]) { err.textContent = '이미 추가한 학기예요. 다른 학기를 선택해 주세요.'; return; }
      state.grades = { terms: { ...grades().terms, [term]: [] } };
      M.expanded.add(term); M.term = term;
      save('학기를 추가했어요. 과목을 넣어 주세요.');
      [...screen().querySelectorAll('[data-term-section]')].find((x) => x.dataset.termSection === term)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const name = String(data.get('name') || '').normalize('NFC').trim(), credits = Number(data.get('credits')), major = data.get('major') === 'true';
    if (!name) { err.textContent = '과목명을 입력해 주세요.'; return; }
    if (!Number.isFinite(credits) || credits <= 0 || credits > 30 || !Number.isInteger(credits * 2)) { err.textContent = '학점을 0.5 단위의 양수로 입력해 주세요.'; return; }
    if (form.dataset.form === 'edit') {
      Object.assign(course(), { credits, major, creditsFrom: 'manual' });
      return save('직접 고친 값을 저장했어요.');
    }
    const grade = G.normGrade(data.get('grade'));
    const list = grades().terms[M.term] || (grades().terms[M.term] = []);
    if (list.some((c) => c.name === name)) { err.textContent = '이 학기에 같은 이름의 과목이 있어요.'; return; }
    M.id = 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    list.push({ id: M.id, name, credits, grade, major, creditsFrom: 'manual', origin: 'manual' });
    M.expanded.add(M.term);
    save('과목을 추가했어요.');
  }
  function onKey(e) {
    const d = screen()?.querySelector('.gpa-dialog'); if (!d) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
    if (e.key === 'Tab') {
      const f = [...d.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled])')], first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  async function reload() {
    M.loading = true; render();
    try { await syncGradesFromLms(true); } finally { M.loading = false; }
    if (!view().classList.contains('hidden')) render();
  }
  function open(back) {
    M.back = back || { label: '학습', nav: 'study', go: () => window.Shell.goNav('study') };
    M.expanded.add(cur());
    window.Shell.showView('view-gpa', M.back.nav);
    render();
    // 이번 학기 과목이 아직 없고 LMS가 연결돼 있으면 바로 읽어 온다(하루 한 번 제한과 별개)
    if (lmsLinked() && !(grades().terms[cur()] || []).length && !M.loading) reload();
  }
  view().addEventListener('click', onClick);
  view().addEventListener('submit', onSubmit);
  view().addEventListener('keydown', onKey);
  view().addEventListener('error', (e) => { if (e.target.matches?.('.gpa-badge img')) e.target.parentElement.classList.add('is-missing'); }, true);
  // 동기화로 성적이 바뀌면(다른 기기) 보이는 동안 다시 그린다. 시트가 열려 있으면 기다린다
  const baseSummary = renderSummary;
  renderSummary = function () { baseSummary(); if (!view().classList.contains('hidden') && !M.dialog) render(); };

  window.GpaUI = { open, render };
})();
