// 동아리 › 공강 탭 화면(GPT 5차 최종 디자인 freetime.html의 freetime-component 그대로, 시연 코드 제외).
// 데이터는 Club.freeTimeData()/groupFreeTime()만 쓴다. 남의 시간표 원본·과목 이름은 받지 않는다. 연결은 club.js.
'use strict';
(() => {
  const DAYS=['월','화','수','목','금'];
  const DEFAULT_PREFS={days:[0,1,2,3,4],from:540,to:1080,minLen:30};
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clock=value=>`${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`;
  const minutes=value=>typeof value==='number'?value:/^\d{2}:\d{2}$/.test(String(value))?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
  function readPrefs(raw={}) {
    return {days:Array.isArray(raw.days)?[...new Set(raw.days.map(Number))].filter(n=>n>=0&&n<=4).sort():[...DEFAULT_PREFS.days],from:Number.isFinite(minutes(raw.from))?minutes(raw.from):540,to:Number.isFinite(minutes(raw.to))?minutes(raw.to):1080,minLen:[30,60,90,120].includes(Number(raw.minLen))?Number(raw.minLen):30};
  }
  const icon=(name)=>`<span class="sd-ico" data-icon="${name}" aria-hidden="true"></span>`;
  let mountCount=0;
  function mount(root,options={}) {
    if(!root)throw new Error('A mount root is required.');
    const club=options.club;
    if(!club||typeof club.freeTimeData!=='function')throw new Error('club.freeTimeData is required.');
    const key='free-ui-'+(++mountCount),chrome=options.chrome!==false;
    root.classList.add('free-screen');root.classList.toggle('free-embedded',!chrome);
    let view=null,loading=true,error='',group=false,selected=new Set(),blocks=[],groupLoading=false,groupError='',chosen=-1,modal=null,prefDraft=null,opener=null;
    let disposed=false,loadVersion=0,groupVersion=0,toastTimer=null,toastText='',busy=false;
    const prefs=()=>readPrefs(view?.prefs||DEFAULT_PREFS);
    const match=id=>view?.matches?.find(p=>String(p.id)===String(id));
    const member=id=>match(id)||view?.freeNow?.find(p=>String(p.id)===String(id));
    const safeCall=async(fn,message)=>{try{await fn();}catch(e){toast(message||'처리하지 못했어요. 잠시 후 다시 시도해 주세요.');}};
    function avatar(p,large=false){
      // Only the host's trusted avatar renderer may provide HTML; user names are escaped.
      const inside=options.avatarHtml?options.avatarHtml(p.name,p.avatar):esc(Array.from(String(p.name||'?'))[0]);
      return `<span class="free-avatar${p.online?' is-online':''}${large?' large':''}" data-presence="${esc(p.id)}" role="img" aria-label="${esc(p.name)} · ${p.online?'접속 중':'오프라인'}"><span class="free-avatar-content">${inside}</span></span>`;
    }
    function privacy(){return '<p class="free-privacy">시간표를 공개한 회원만 보여요 · 과목 이름은 프로필에서만 보여요</p>';}
    function rule(){const p=prefs();const labels=p.days.length===5?'평일':p.days.map(n=>DAYS[n]).join('·');return `${labels} ${clock(p.from)}–${clock(p.to)} · ${p.minLen}분 이상`;}
    function heading(){return `<div class="free-page-heading"><h1>공강 매칭</h1><button type="button" class="free-settings" data-action="prefs">기준 설정 ${view?.customPrefs?'<span aria-label="변경됨">•</span>':icon('chevron-down','⌄')}</button></div><p class="free-sub free-rule">${esc(rule())}</p>`;}
    function shareNotice(){return view.meShared===false?'<div class="free-notice">나도 공개하면 다른 사람도 나를 찾을 수 있어요.<br><button type="button" class="sd-btn sd-btn-small" data-action="share">나도 공개하기</button></div>':'';}
    function nowView(){if(!view.freeNow.length)return '';return `<section class="free-now"><div class="free-section-head"><h2>지금 공강 <span class="free-sub">${view.freeNow.length}명</span></h2>${options.nowLabel?`<span class="free-sub">${esc(options.nowLabel)}</span>`:''}</div><div class="free-now-list" aria-label="지금 공강인 회원">${view.freeNow.map(p=>`<button type="button" class="free-now-person" data-action="member" data-member="${esc(p.id)}" aria-label="${esc(p.name)}, ${esc(p.untilText)}, 겹치는 공강 보기">${avatar(p)}<span class="free-now-name">${esc(p.name)}</span><span class="free-sub">${esc(p.untilText)}</span></button>`).join('')}</div></section>`;}
    function personRow(p){return `<button type="button" class="free-person" data-action="member" data-member="${esc(p.id)}" aria-label="${esc(p.name)}님과 겹치는 공강 보기">${avatar(p)}<span><span class="free-person-name">${esc(p.name)}</span><span class="free-person-detail">${esc(p.longestText)}</span></span><span class="free-total">${esc(p.totalText)} <span aria-hidden="true">›</span></span></button>`;}
    function emptyState(){
      if(view.state==='no-my-timetable')return '<section class="free-empty"><div class="free-empty-mark" aria-hidden="true">—</div><h2>내 시간표부터 넣어 주세요</h2><p>내 수업 시간을 알아야<br>함께 비는 시간을 찾을 수 있어요.</p><button type="button" class="sd-btn sd-btn-primary sd-btn-block" data-action="timetable">시간표 입력하러 가기</button><p class="free-sub">PDF로 가져오거나 직접 입력할 수 있어요.</p></section>';
      if(view.state==='no-public')return `<section class="free-empty"><div class="free-empty-mark" aria-hidden="true">—</div><h2>아직 공개된 시간표가 없어요</h2><p>시간표 공개를 켠 회원이 생기면<br>이곳에서 겹치는 시간을 볼 수 있어요.</p>${view.meShared===false?'<button type="button" class="sd-btn sd-btn-block" data-action="share">나도 공개하기</button><p class="free-sub">내 시간표도 현재 비공개예요.<br>공개 여부는 프로필에서 바꿀 수 있어요.</p>':'<p class="free-sub">내 시간표는 공개 중이에요.<br>다른 회원이 공개하면 매칭을 볼 수 있어요.</p>'}</section>`;
      return `<section class="free-empty"><div class="free-empty-mark" aria-hidden="true">—</div><h2>조건에 맞는 공통 공강이 없어요</h2><p>시간표를 공개한 회원은 ${Number(view.publicCount)||0}명이에요.<br>요일이나 최소 공강 길이를 바꿔 보세요.</p><button type="button" class="sd-btn sd-btn-block" data-action="prefs">기준 확인하기</button></section>`;
    }
    function normalView(){
      const shared=view.state!=='no-public'?shareNotice():'';
      const listing=view.state==='ok'?`<div class="free-section-head"><h2>나와 겹치는 사람 <span class="free-sub">${view.matches.length}명</span></h2><span class="free-sub">긴 순</span></div><div class="free-list">${view.matches.map(personRow).join('')}</div>`:emptyState();
      return heading()+shared+`<div class="free-grid"><aside class="free-sidebar">${nowView()}${view.state==='ok'?'<button type="button" class="sd-btn free-group-launch" data-action="group"><span>다 같이 비는 시간</span><span>여러 명 선택 ›</span></button>':''}</aside><section class="free-matches">${listing}</section></div>`+privacy();
    }
    function groupView(){
      const result=groupLoading?'<div class="free-notice" role="status">공통 시간을 찾는 중…</div>':groupError?'<div class="free-notice" role="alert">공통 시간을 불러오지 못했어요.<br><button type="button" class="sd-btn sd-btn-small" data-action="retry-group">다시 시도</button></div>':!selected.size?'<div class="free-notice">함께할 회원을 한 명 이상 골라 주세요.</div>':!blocks.length?'<div class="free-notice">선택한 모두가 비는 시간은 없어요.<br>인원이나 기준을 바꿔 보세요.</div>':blocks.map((b,i)=>`<button type="button" class="free-block" data-action="block" data-index="${i}" aria-pressed="${chosen===i}"><span>${esc(b.text)}</span><span class="free-sub">${esc(b.lenText)}</span></button>`).join('');
      const b=!groupLoading&&!groupError?blocks[chosen]:null;
      return `<button type="button" class="free-back" data-action="home">‹ 공강 매칭</button><div class="free-page-heading"><h1>다 같이 비는 시간</h1><button type="button" class="free-settings" data-action="prefs">기준 설정</button></div><p class="free-sub">함께할 회원을 골라 주세요. 나는 자동으로 포함돼요.</p><div class="free-group-layout"><section><div class="free-pickers" aria-label="함께할 회원">${view.matches.map(p=>`<label class="free-picker"><input type="checkbox" data-select="${esc(p.id)}" ${selected.has(String(p.id))?'checked':''}>${esc(p.name)}</label>`).join('')}</div><p class="free-sub">나 + ${selected.size}명 선택 <span class="free-chip">총 ${selected.size+1}명</span></p></section><section class="free-results" aria-busy="${groupLoading}"><div class="free-section-head"><h2>모두의 공통 공강</h2>${!groupLoading&&!groupError?`<span class="free-sub">${blocks.length}개 구간</span>`:''}</div>${result}${b?`<div class="free-proposal"><p>“${esc(b.propose)}”</p><button type="button" class="sd-btn sd-btn-primary sd-btn-block" data-action="propose" ${busy?'disabled':''}>${busy?'입력칸 여는 중…':'이 시간으로 채팅방에 제안'}</button><p class="free-sub">전체방 입력칸만 채워요. 보내기는 직접 해 주세요.</p></div>`:'<p class="free-sub free-gap">시간을 고르면 채팅방에 제안할 수 있어요.</p>'}</section></div>`+privacy();
    }
    function shell(body){return `<div class="free-shell" ${modal?'inert':''}>${chrome?`<div class="free-titlebar"><span>Studeck</span><span>동아리</span></div><header class="free-club"><strong>${esc(options.clubName||'동아리')}</strong>${options.clubSubtitle?`<span>${esc(options.clubSubtitle)}</span>`:''}</header><nav class="free-tabs" aria-label="동아리 메뉴">${[['chat','채팅'],['notice','공지'],['members','멤버'],['free','공강']].map(([id,name])=>`<button type="button" data-action="club-tab" data-tab="${id}" ${id==='free'?'aria-current="page"':''}>${name}</button>`).join('')}</nav>`:''}<div class="free-scroll">${body}</div>${chrome?`<nav class="free-bottom" aria-label="앱 메뉴">${[['timetable','시간표'],['today','오늘'],['study','학습'],['club','동아리']].map(([id,name])=>`<button type="button" data-action="nav" data-nav="${id}" ${id==='club'?'aria-current="page"':''}>${name}</button>`).join('')}</nav>`:''}</div>`;}
    function memberModal(){
      const p=member(modal.id),m=match(modal.id);if(!p)return {title:'회원 정보',body:'<p class="free-notice">공개 상태가 바뀌었어요. 목록을 다시 확인해 주세요.</p>'};
      const rows=m?.byDay||[];
      return {title:'겹치는 공강',body:`<div class="free-profile-head">${avatar(p,true)}<div class="free-profile-name"><h3>${esc(p.name)}</h3><p class="free-sub">${m?'나와 '+esc(m.totalText):esc(p.untilText||'')}</p></div><button type="button" class="sd-btn sd-btn-small" data-action="profile">프로필 보기</button></div>${rows.length?rows.map(d=>`<div class="free-day"><b>${esc(d.name)}</b><div class="free-day-times">${d.blocks.map(b=>`<span class="free-time">${esc(b.text)}</span>`).join('')}</div></div>`).join(''):`<p class="free-notice">${view.state==='no-my-timetable'?'내 시간표를 넣으면 이 회원과 겹치는 시간을 볼 수 있어요.':'이 회원은 지금 공강이지만, 현재 기준에서 나와 겹치는 시간은 없어요.'}</p>`}<p class="free-sub">공강만 보여요. 과목 이름은 프로필에서 확인해요.</p>${m?'<button type="button" class="sd-btn free-sheet-action" data-action="group-with">이 회원과 다 같이 시간 찾기</button>':''}`};
    }
    function prefsModal(){const p=prefDraft||prefs();return {title:'공강 기준',body:`<form data-prefs-form><fieldset style="border:0;padding:0;margin:0"><legend class="free-sub">요일</legend><div class="free-days">${DAYS.map((d,i)=>`<label><input type="checkbox" name="day" value="${i}" ${p.days.includes(i)?'checked':''}>${d}</label>`).join('')}</div></fieldset><div class="free-field-pair"><label class="free-field">시작<input type="time" name="from" value="${clock(p.from)}" required></label><label class="free-field">끝<input type="time" name="to" value="${clock(p.to)}" required></label></div><label class="free-field">최소 공강 길이<select name="minLen">${[30,60,90,120].map(n=>`<option value="${n}" ${p.minLen===n?'selected':''}>${n}분</option>`).join('')}</select></label><p class="free-sub">이 기기에만 적용돼요. 시간표 공개 설정은 바뀌지 않아요.</p><p class="free-error" role="alert"></p><div class="free-form-actions"><button type="button" class="sd-btn" data-action="prefs-default">기본값</button><button type="submit" class="sd-btn sd-btn-primary">적용</button></div></form>`};}
    function modalHtml(){if(!modal)return '';const info=modal.type==='member'?memberModal():prefsModal();return `<div class="free-overlay"><section class="free-sheet" role="dialog" aria-modal="true" aria-labelledby="${key}-dialog-title"><div class="free-handle" aria-hidden="true"></div><div class="free-sheet-head"><h2 id="${key}-dialog-title">${info.title}</h2><button type="button" class="free-close" data-action="close" aria-label="닫기">×</button></div>${info.body}</section></div>`;}
    function focusControl(action,id){const el=[...root.querySelectorAll('[data-action]')].find(e=>e.dataset.action===action&&(id==null||e.dataset.member===String(id)));el?.focus({preventScroll:true});}
    function render(){
      if(disposed)return;const scroll=root.querySelector('.free-scroll')?.scrollTop||0;
      const body=loading?'<section aria-busy="true"><h1>공강 매칭</h1><p class="free-sub free-gap" role="status">공개된 시간표로 공강을 찾는 중…</p><div class="free-skeleton"></div><div class="free-skeleton"></div><div class="free-skeleton"></div></section>':error?'<section class="free-empty"><h1>공강 매칭</h1><p role="alert">공강 정보를 불러오지 못했어요.<br>연결을 확인하고 다시 시도해 주세요.</p><button type="button" class="sd-btn" data-action="retry">다시 시도</button></section>':group?groupView():normalView();
      root.innerHTML=shell(body)+modalHtml()+`<div class="free-toast" role="status" aria-live="polite">${esc(toastText)}</div>`;
      root.querySelector('.free-scroll').scrollTop=scroll;
      try{options.fillAvatars?.(root);options.onPaint?.(root);}catch(e){console.warn('Avatar/icon renderer failed.',e);}
    }
    function toast(text){if(disposed)return;clearTimeout(toastTimer);toastText=text;const el=root.querySelector('.free-toast');if(el)el.textContent=text;toastTimer=setTimeout(()=>{toastText='';if(!disposed){const box=root.querySelector('.free-toast');if(box)box.textContent='';}},3500);}
    function closeModal(restore=true){if(!modal)return;modal=null;prefDraft=null;render();if(restore&&opener)focusControl(opener.action,opener.id);opener=null;}
    function openModal(type,id){if(loading||error)return;const active=document.activeElement?.closest?.('[data-action]');opener={action:active?.dataset.action||'prefs',id:active?.dataset.member};modal={type,id};prefDraft=type==='prefs'?prefs():null;render();root.querySelector('.free-close')?.focus({preventScroll:true});}
    async function refresh(){
      const version=++loadVersion;++groupVersion;chosen=-1;blocks=[];groupError='';modal=null;busy=false;
      loading=true;error='';render();
      try{
        const raw=await club.freeTimeData();if(disposed||version!==loadVersion)return;
        if(!raw||!['ok','no-my-timetable','no-public','no-match'].includes(raw.state)||!Array.isArray(raw.matches)||!Array.isArray(raw.freeNow))throw new Error('Invalid freeTimeData result');
        view={...raw,matches:[...raw.matches].sort((a,b)=>b.totalMin-a.totalMin),freeNow:[...raw.freeNow]};
        selected=new Set([...selected].filter(id=>match(id)));if(view.state!=='ok')group=false;
        loading=false;render();if(group)await updateGroup();
      }catch(e){if(disposed||version!==loadVersion)return;loading=false;error='load-failed';view=null;group=false;selected.clear();render();}
    }
    async function updateGroup(focusId){
      const version=++groupVersion;chosen=-1;blocks=[];groupError='';
      if(!selected.size){groupLoading=false;render();if(focusId!=null)focusPicker(focusId);return;}
      groupLoading=true;render();if(focusId!=null)focusPicker(focusId);
      try{
        // Preserve the real ID type; Club includes the current user itself.
        const ids=[...selected].map(id=>match(id)?.id).filter(id=>id!=null);
        const result=await club.groupFreeTime(ids);
        if(disposed||version!==groupVersion||!group)return;
        if(!Array.isArray(result))throw new Error('Invalid group result');
        blocks=result;groupLoading=false;const focus=document.activeElement?.dataset.select;render();if(focus!=null)focusPicker(focus);
      }catch(e){if(disposed||version!==groupVersion||!group)return;groupLoading=false;groupError='group-failed';render();}
    }
    function focusPicker(id){[...root.querySelectorAll('[data-select]')].find(e=>e.dataset.select===String(id))?.focus({preventScroll:true});}
    async function openGroup(ids=[]){if(!view||view.state!=='ok')return;modal=null;group=true;selected=new Set(ids.map(String).filter(id=>match(id)));chosen=-1;root.querySelector('.free-scroll').scrollTop=0;await updateGroup();}
    function chooseBlock(index){if(groupLoading||groupError||!blocks[index])return;chosen=index;render();const button=root.querySelector(`[data-index="${index}"]`);button?.focus({preventScroll:true});root.querySelector('.free-proposal')?.scrollIntoView({block:'nearest',behavior:'auto'});}
    async function propose(){
      const block=blocks[chosen];if(!block||groupLoading||groupError||busy)return;
      busy=true;render();
      try{await club.prefillChat(block.propose);if(!disposed)toast('전체방 입력칸에 제안을 채웠어요. 보내기는 직접 해 주세요.');}
      catch(e){if(!disposed)toast('입력칸을 열지 못했어요. 다시 시도해 주세요.');}
      finally{busy=false;if(!disposed)render();}
    }
    async function handleClick(e){
      const b=e.target.closest('button[data-action]');if(!b||!root.contains(b))return;
      const a=b.dataset.action;
      if(a==='retry')return refresh();if(a==='retry-group')return updateGroup();
      if(a==='member')return openModal('member',b.dataset.member);if(a==='prefs')return openModal('prefs');if(a==='close')return closeModal();
      if(a==='group')return openGroup();if(a==='group-with')return openGroup([modal.id]);
      if(a==='home'){group=false;++groupVersion;groupLoading=false;chosen=-1;blocks=[];render();focusControl('group');return;}
      if(a==='block')return chooseBlock(Number(b.dataset.index));if(a==='propose')return propose();
      if(a==='profile'){const p=member(modal.id);closeModal(false);if(p)await safeCall(()=>club.memberDetail(p.id));return;}
      if(a==='share')return safeCall(()=>club.openProfileEditor(()=>{if(!disposed)refresh();}));
      if(a==='timetable')return safeCall(()=>options.shell?.goNav('timetable'));
      if(a==='club-tab'){if(b.dataset.tab==='free'){group=false;++groupVersion;chosen=-1;blocks=[];render();}else await safeCall(()=>options.onTab?.(b.dataset.tab));return;}
      if(a==='nav')return safeCall(()=>options.onNav?options.onNav(b.dataset.nav):options.shell?.goNav(b.dataset.nav));
      if(a==='prefs-default'){
        // Only edit the draft form. Nothing is persisted until Apply is clicked.
        prefDraft=readPrefs(DEFAULT_PREFS);render();root.querySelector('[data-action="prefs-default"]')?.focus({preventScroll:true});
      }
    }
    function handleChange(e){if(!e.target.matches('[data-select]'))return;const id=e.target.dataset.select;if(!match(id))return;e.target.checked?selected.add(id):selected.delete(id);updateGroup(id);}
    async function handleSubmit(e){
      if(!e.target.matches('[data-prefs-form]'))return;e.preventDefault();const form=e.target,formData=new FormData(form),from=minutes(formData.get('from')),to=minutes(formData.get('to')),days=formData.getAll('day').map(Number),minLen=Number(formData.get('minLen'));
      const errorNode=form.querySelector('.free-error');
      if(!days.length||!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>1440||from>=to||![30,60,90,120].includes(minLen)){errorNode.textContent='요일을 고르고 끝 시각을 시작보다 늦게 설정해 주세요.';return;}
      const submit=form.querySelector('[type="submit"]');submit.disabled=true;errorNode.textContent='';
      try{
        const payload={days,from,to,minLen};if(options.prefsTimeFormat==='hhmm'){payload.from=clock(from);payload.to=clock(to);}
        await club.setFreeTimePrefs(payload);if(disposed)return;closeModal(false);await refresh();if(!error)toast('이 기기의 공강 기준을 바꿨어요.');
      }catch(err){if(!disposed&&form.isConnected){errorNode.textContent='기준을 저장하지 못했어요. 다시 시도해 주세요.';submit.disabled=false;}}
    }
    function handleKey(e){if(!modal)return;if(e.key==='Escape'){e.preventDefault();closeModal();return;}if(e.key==='Tab'){const nodes=[...root.querySelectorAll('.free-sheet button:not([disabled]),.free-sheet input:not([disabled]),.free-sheet select:not([disabled])')];const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}
    root.addEventListener('click',handleClick);root.addEventListener('change',handleChange);root.addEventListener('submit',handleSubmit);root.addEventListener('keydown',handleKey);
    const api={
      ready:null,refresh,
      openMember:id=>openModal('member',id),openPrefs:()=>openModal('prefs'),openGroup,chooseBlock,
      updatePresence(entries){
        if(disposed||!view)return;const map=new Map(entries.map(p=>[String(p.id),!!p.online]));
        for(const list of [view.matches,view.freeNow])for(const p of list)if(map.has(String(p.id)))p.online=map.get(String(p.id));
        root.querySelectorAll('[data-presence]').forEach(el=>{const p=member(el.dataset.presence);if(!p)return;el.classList.toggle('is-online',!!p.online);el.setAttribute('aria-label',`${p.name} · ${p.online?'접속 중':'오프라인'}`);});
      },
      destroy(){disposed=true;++loadVersion;++groupVersion;clearTimeout(toastTimer);root.removeEventListener('click',handleClick);root.removeEventListener('change',handleChange);root.removeEventListener('submit',handleSubmit);root.removeEventListener('keydown',handleKey);root.replaceChildren();}
    };
    api.ready=refresh();return api;
  }
  window.StudeckFreeTime={mount,readPrefs,clock};
})();
