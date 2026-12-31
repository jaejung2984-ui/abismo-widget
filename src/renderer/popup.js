const app = document.getElementById('app');
// window.api는 preload에서 전역으로 들어옴

let S = null;                 // main에서 받은 상태
let lastKey = '';
const ui = { view: 'main', tab: 'todo', member: null, board: '전체', pastId: null, decisions: {}, refreshing: false, error: '' };

// ---------- 도우미 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (n) => (n || '').slice(1);
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function fmtDate(str, withTime) {
  if (!str) return '';
  const d = new Date(str);
  let s = `${d.getMonth() + 1}/${d.getDate()} (${DAYS[d.getDay()]})`;
  if (withTime && str.length > 10) s += ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return s;
}
function dday(str) {
  const a = startOfToday(); const b = new Date(str); b.setHours(0, 0, 0, 0);
  const d = Math.round((b - a) / 86400000);
  return d === 0 ? 'D-day' : d > 0 ? `D-${d}` : `D+${-d}`;
}
const hms = (ms) => { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const isoDate = (d) => d.toLocaleDateString('sv-SE');
const svgRefresh = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.7-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M12.3 1.8v2.6H9.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const svgGear = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

// ---------- 데이터 계산 ----------
const D = () => S?.data || { todos: [], meetings: [], posts: [], tracks: [] };
function meetingsSplit() {
  const now = new Date(); const today = startOfToday();
  const ms = D().meetings;
  const next = ms.find((m) => new Date(m.date) >= today) || null;
  const past = ms.filter((m) => new Date(m.date) < now && m !== next).reverse();
  return { next, past, last: past[0] || null };
}
const trackName = (id) => D().tracks.find((t) => t.id === id)?.title;
function todosOf(member) {
  const { last } = meetingsSplit();
  const since = last ? new Date(last.date) : new Date(Date.now() - 14 * 86400000);
  const mine = D().todos.filter((t) => t.members.includes(member));
  const open = mine.filter((t) => !t.done).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const done = mine.filter((t) => t.done && new Date(t.edited) >= since);
  return { open, done };
}

// ---------- 화면 ----------
function header() {
  const upd = S?.data?.loadedAt ? new Date(S.data.loadedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + ' 업데이트' : '';
  return `<div class="head"><h1>아비즈모</h1><div class="tools">
    <span class="updated">${esc(upd)}</span>
    <button class="icon-btn ${ui.refreshing ? 'spin' : ''}" data-act="refresh" aria-label="노션 새로 고침" title="노션 새로 고침">${svgRefresh}</button>
    <button class="icon-btn" data-act="setup" aria-label="설정" title="설정">${svgGear}</button>
    <button class="icon-btn" data-act="close" aria-label="닫기">✕</button></div></div>`;
}
function errorBox() {
  const msg = ui.error || S?.error;
  const upd = S?.update ? `<button class="update" data-act="update">새 버전 v${esc(S.update.version)}이 나왔어요 <b>받기 ↓</b></button>` : '';
  return upd + (msg ? `<div class="error">${esc(msg)}</div>` : '');
}
const isOnline = (name) => !!S.team?.find((t) => t.name === name)?.online;
// 멤버 프로필 이미지 (assets/avatars). 없으면 이름 글자로 표시
const AVATAR = { '최재정': 'jaejung', '한승우': 'seungwoo', '남민지': 'minji', '장민준': 'minjun', '최우아': 'ua' };
function avatarInner(m) {
  return AVATAR[m] ? `<img src="../../assets/avatars/${AVATAR[m]}.png" alt="">` : esc(short(m));
}
function memberRow() {
  const sel = ui.member || S.settings.me;
  return `<div class="members">${S.members.map((m) => {
    const n = todosOf(m).open.length;
    return `<button class="member ${m === sel ? 'sel' : ''}" data-act="member" data-v="${esc(m)}">
      <span class="avatar">${avatarInner(m)}${n ? `<span class="count">${n}</span>` : ''}${isOnline(m) ? '<span class="dot" title="업무 중"></span>' : ''}</span><span class="name">${esc(short(m))}${m === S.settings.me ? ' (나)' : ''}</span></button>`;
  }).join('')}</div>`;
}
function tabs() {
  const t = (k, l) => `<button class="${ui.tab === k ? 'on' : ''}" data-act="tab" data-v="${k}">${l}</button>`;
  return `<div class="tabs">${t('todo', '할 일')}${t('board', '게시판')}${t('meeting', '회의')}${t('team', '팀')}</div>`;
}

function todoTab() {
  const member = ui.member || S.settings.me;
  const isMe = member === S.settings.me;
  const { open, done } = todosOf(member);
  const { next } = meetingsSplit();
  const today = startOfToday();
  let h = `<div class="sec">${esc(short(member))} · 남은 일 ${open.length}<small>${next ? `다음 회의 ${esc(fmtDate(next.date))}까지` : ''}</small></div>`;
  if (!open.length) h += `<div class="empty">남은 일이 없어요</div>`;
  for (const t of open) {
    const late = t.due && new Date(t.due) < today;
    const meta = [t.due ? `<span class="${late ? 'late' : ''}">기한 ${esc(fmtDate(t.due))}${late ? ' · 지남' : ''}</span>` : '', ...t.tracks.map((id) => esc(trackName(id) || ''))].filter(Boolean).join(' · ');
    h += `<label class="todo ${isMe ? '' : 'ro'}"><input type="checkbox" data-act="done" data-v="${t.id}" ${isMe ? '' : 'disabled'} aria-label="완료"><span><span class="t">${esc(t.title)}</span>${meta ? `<div class="m">${meta}</div>` : ''}</span></label>`;
  }
  if (isMe) h += `<button class="add" data-act="add">+ 할 일 카드 만들기</button>`;
  h += `<div class="sec">이번에 완료한 일 ${done.length}<small>지난 회의 이후</small></div>`;
  if (!done.length) h += `<div class="empty">아직 없어요</div>`;
  for (const t of done) {
    h += `<div class="done-row"><span class="ck">✓</span><span class="tx">${esc(t.title)}</span>${isMe ? `<button class="icon-btn" style="margin-left:auto;width:24px;height:24px;font-size:11px" data-act="undo" data-v="${t.id}" aria-label="완료 취소" title="완료 취소">↺</button>` : ''}</div>`;
  }
  if (!isMe) h += `<div class="note">다른 팀원의 할 일은 보기만 할 수 있어요</div>`;
  return h;
}

const TYPE_COLOR = { '아이데이션': '#FDEBD9', '논의사항': '#FDE7EF', '이슈사항': '#EFE6DD' };
function boardTab() {
  const posts = D().posts;
  const types = ['전체', '아이데이션', '논의사항', '이슈사항'];
  let h = `<div class="chips">${types.map((t) => {
    const n = t === '전체' ? posts.length : posts.filter((p) => p.type === t).length;
    return `<button class="chip ${ui.board === t ? 'on' : ''}" data-act="board" data-v="${t}">${t} ${n}</button>`;
  }).join('')}</div>`;
  const list = ui.board === '전체' ? posts : posts.filter((p) => p.type === ui.board);
  if (!list.length) h += `<div class="empty">진행 중인 글이 없어요</div>`;
  for (const p of list) {
    h += `<button class="post" data-act="open" data-v="${esc(p.url)}">
      <span>${p.type ? `<span class="badge" style="background:${TYPE_COLOR[p.type] || '#F2F3F5'}">${esc(p.type)}</span> ` : ''}${p.importance ? `<span class="m">중요도 ${esc(p.importance)}</span>` : ''}</span>
      <span class="t">${esc(p.title)}</span>
      <span class="m">${esc([p.fields.join(', '), p.author, fmtDate(p.created), p.status].filter(Boolean).join(' · '))}</span></button>`;
  }
  h += `<div class="note">완료 · 보류된 글은 숨겨요. 누르면 노션에서 열려요</div>`;
  return h;
}

const fmtMin = (m) => { const h = Math.floor(m / 60); return h ? `${h}시간 ${m % 60}분` : `${m}분`; };
function teamTab() {
  const team = S.team;
  if (!team) return `<div class="empty">노션 '작업 기록'을 불러오지 못했어요. ↻ 를 눌러 다시 시도해 주세요</div>`;
  const list = [...team].sort((a, b) => b.minutes - a.minutes);
  const max = Math.max(60, ...list.map((t) => t.minutes));
  const total = list.reduce((a, t) => a + t.minutes, 0);
  let h = `<div class="sec">이번 주 작업 시간<small>월요일부터 · 팀 합계 ${esc(fmtMin(total))}</small></div>`;
  for (const t of list) {
    h += `<div class="lb ${t.name === S.settings.me ? 'me' : ''}">
      <span class="who">${esc(short(t.name))}${t.name === S.settings.me ? ' (나)' : ''}${t.online ? '<span class="live">업무 중</span>' : ''}</span>
      <span class="bar"><span style="width:${Math.round((t.minutes / max) * 100)}%"></span></span>
      <span class="min">${esc(fmtMin(t.minutes))}</span></div>`;
  }
  h += `<div class="note">'업무 시작하기'부터 '업무 종료'까지가 노션 기록 › 작업 기록에 쌓여요. 일시정지한 시간은 빠져요</div>`;
  return h;
}

function meetingTab() {
  const { next, past, last } = meetingsSplit();
  let h = `<div class="sec">다음 회의</div>`;
  if (next) {
    const items = last ? D().todos.filter((t) => t.meetings.includes(last.id)) : [];
    const doneN = items.filter((t) => t.done).length;
    h += `<button class="next" data-act="next"><span class="top"><span class="when">${esc(fmtDate(next.date, true))}</span><span class="dday">${esc(dday(next.date))}</span></span>
      <span class="m" style="font-size:12px;color:#6B7280">${esc([next.kind, next.mode].filter(Boolean).join(' · '))}</span>
      <span class="foot"><span>해오기로 한 일 ${items.length}개 중 ${doneN}개 완료</span><b>보기 ›</b></span></button>`;
  } else h += `<div class="empty">잡힌 회의가 없어요. 노션 회의 캘린더에 날짜를 넣어 주세요</div>`;
  h += `<div class="sec">지난 회의</div>`;
  if (!past.length) h += `<div class="empty">지난 회의가 없어요</div>`;
  for (const m of past.slice(0, 3)) {
    h += `<button class="row-btn" data-act="past" data-v="${m.id}"><span><div class="t">${esc(fmtDate(m.date))} ${esc(m.kind || m.title)}</div><div class="m">회의록 보기</div></span><span class="chev">›</span></button>`;
  }
  return h;
}

function footer() {
  const w = S.work || { status: 'idle' };
  let h = `<div class="foot-bar">`;
  if (w.status === 'idle') h += `<div class="work"><button class="btn primary" data-act="work" data-v="start">업무 시작하기</button></div>`;
  else {
    h += `<div class="timer"><span>${w.status === 'paused' ? '일시정지 중' : '업무 중'} · 오늘 <span id="today">${hms(w.today)}</span></span><b id="elapsed">${hms(w.elapsed)}</b></div>`;
    h += `<div class="work">${w.status === 'running' ? `<button class="btn ghost" data-act="work" data-v="pause">일시정지</button>` : `<button class="btn ghost" data-act="work" data-v="resume">이어하기</button>`}<button class="btn dark" data-act="work" data-v="stop">업무 종료</button></div>`;
  }
  return h + '</div>';
}

function mainView() {
  const body = ui.tab === 'todo' ? todoTab() : ui.tab === 'board' ? boardTab() : ui.tab === 'team' ? teamTab() : meetingTab();
  return header() + errorBox() + tabs() + (ui.tab === 'todo' ? memberRow() : '') + `<div class="body">${S.data ? body : '<div class="empty">노션을 불러오는 중이에요…</div>'}</div>` + footer();
}

function subHead(title, sub) {
  return `<div class="subhead"><button class="icon-btn" data-act="back" aria-label="뒤로">‹</button><h2>${esc(title)}<small>${esc(sub)}</small></h2></div>`;
}
function nextView() {
  const { next, last } = meetingsSplit();
  if (!next) { ui.view = 'main'; return mainView(); }
  let h = subHead(`${fmtDate(next.date, true)} ${next.kind || ''}`, `${[next.mode, dday(next.date)].filter(Boolean).join(' · ')} · 해오기로 한 일`);
  h += `<div class="body">`;
  const items = last ? D().todos.filter((t) => t.meetings.includes(last.id)) : [];
  if (!items.length) h += `<div class="empty">지난 회의에서 정한 할 일이 없어요</div>`;
  for (const m of S.members) {
    const mine = items.filter((t) => t.members.includes(m));
    if (!mine.length) continue;
    h += `<div class="group"><div class="gh">${esc(m)}<small>${mine.filter((t) => t.done).length} / ${mine.length}</small></div>${mine.map((t) => t.done ? `<div class="gi d"><span class="ck">✓</span><span class="tx">${esc(t.title)}</span></div>` : `<div class="gi"><span class="o">○</span><span>${esc(t.title)}</span></div>`).join('')}</div>`;
  }
  if (last) h += `<div class="note">${esc(fmtDate(last.date))} 회의에서 정한 '다음 회의까지 할 일'이에요</div>`;
  return h + `</div>`;
}
function pastView() {
  const m = D().meetings.find((x) => x.id === ui.pastId);
  if (!m) { ui.view = 'main'; return mainView(); }
  let h = subHead(`${fmtDate(m.date, true)} ${m.kind || ''}`, `${m.mode || ''} · 회의록`) + `<div class="body"><div class="sec">결정한 것</div>`;
  const dec = ui.decisions[m.id];
  if (dec === undefined) h += `<div class="empty">회의록을 불러오는 중이에요…</div>`;
  else if (dec === null) h += `<div class="empty">회의록을 불러오지 못했어요</div>`;
  else if (!dec.length) h += `<div class="empty">회의록에 '결정한 것' 항목이 없어요</div>`;
  else h += dec.map((d) => `<div class="decision">${esc(d)}</div>`).join('');
  return h + `</div><div class="foot-bar"><button class="btn ghost" data-act="open" data-v="${esc(m.url)}">노션에서 회의록 전체 보기 ↗</button></div>`;
}
function addView() {
  const { next } = meetingsSplit();
  const tracks = [...D().tracks].sort((a, b) => (a.status === '진행 중' ? -1 : 0) - (b.status === '진행 중' ? -1 : 0));
  return subHead('할 일 카드 만들기', `담당: ${S.settings.me} (나)`) + `<form class="body" id="addForm">
    <div class="field"><label for="f-title">할 일</label><input id="f-title" required placeholder="예: HUD 시안 피드백 반영" autocomplete="off"></div>
    <div class="field"><label for="f-due">목표일</label><input id="f-due" type="date" value="${next ? esc(next.date.slice(0, 10)) : ''}"><span class="hint">기본값은 다음 회의 날짜예요</span></div>
    <div class="field"><label for="f-track">관련 업무 (선택)</label><select id="f-track"><option value="">선택 안 함</option>${tracks.map((t) => `<option value="${t.id}">${esc(t.title)}${t.part ? ` · ${esc(t.part)}` : ''}</option>`).join('')}</select></div>
    <div class="info">만들기를 누르면 노션 할 일 DB에 바로 생겨요. 출처 회의는 가장 최근 회의로 자동 연결돼요</div>
    ${ui.error ? `<div class="error" style="margin:0">${esc(ui.error)}</div>` : ''}
    <div class="work"><button type="button" class="btn ghost" data-act="back">취소</button><button type="submit" class="btn primary" style="flex:2" id="f-submit">카드 만들기</button></div>
  </form>`;
}
function setupView() {
  const s = S.settings;
  return subHead('설정', '이 컴퓨터에만 저장돼요') + `<form class="body" id="setupForm">
    <div class="field"><label for="s-me">나는 누구</label><select id="s-me" required><option value="">고르기</option>${S.members.map((m) => `<option ${m === s.me ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
    <div class="field"><label for="s-token">노션 연결 키</label><input id="s-token" type="password" placeholder="${s.hasToken ? '저장돼 있어요 · 바꿀 때만 입력' : 'ntn_ 로 시작하는 키'}" autocomplete="off"><span class="hint">재정이 단톡방에 공유한 키를 붙여 넣어 주세요</span></div>
    <label class="toggle"><input type="checkbox" id="s-nudge" ${s.nudgeOn ? 'checked' : ''}> 업무 중 말풍선 알림</label>
    <div class="field"><label for="s-min">알림 간격 (분)</label><input id="s-min" type="number" min="5" max="180" value="${esc(s.nudgeMinutes)}"></div>
    ${ui.error ? `<div class="error" style="margin:0">${esc(ui.error)}</div>` : ''}
    <div class="work"><button type="submit" class="btn primary">저장</button></div>
    <div class="note">트레이(메뉴 막대)의 고래 아이콘에서 '로그인할 때 자동 실행'을 켤 수 있어요</div>
  </form>`;
}

function render(force) {
  if (!S) return;
  if (!S.settings.hasToken || !S.settings.me) ui.view = 'setup';
  const key = JSON.stringify([S.data, S.settings, S.error, S.work?.status, S.update, ui.tab === 'team' ? S.team : 0, ui]);
  if (!force && key === lastKey) { tick(); return; }
  if (!force && (ui.view === 'add' || ui.view === 'setup') && lastKey) { lastKey = key; return; } // 입력 중엔 다시 그리지 않기
  lastKey = key;
  const v = { main: mainView, next: nextView, past: pastView, add: addView, setup: setupView }[ui.view] || mainView;
  const scroll = app.querySelector('.body')?.scrollTop || 0;
  app.innerHTML = v();
  const body = app.querySelector('.body'); if (body) body.scrollTop = scroll;
  bindForms();
}
function tick() {
  const w = S.work; if (!w || w.status === 'idle') return;
  const e = document.getElementById('elapsed'); if (e) e.textContent = hms(w.elapsed);
  const t = document.getElementById('today'); if (t) t.textContent = hms(w.today);
}

function bindForms() {
  const add = document.getElementById('addForm');
  if (add) add.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = document.getElementById('f-submit'); btn.disabled = true; btn.textContent = '만드는 중…';
    try {
      await api.createTodo({ title: document.getElementById('f-title').value.trim(), due: document.getElementById('f-due').value || null, trackId: document.getElementById('f-track').value || null, meetingId: meetingsSplit().last?.id || null });
      ui.error = ''; ui.view = 'main'; ui.tab = 'todo'; ui.member = null; render(true);
    } catch (e) { ui.error = '노션에 만들지 못했어요: ' + e.message; render(true); }
  });
  const setup = document.getElementById('setupForm');
  if (setup) setup.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const token = document.getElementById('s-token').value.trim();
    if (!token && !S.settings.hasToken) { ui.error = '노션 연결 키를 넣어 주세요'; render(true); return; }
    S = await api.saveSettings({ token, me: document.getElementById('s-me').value, nudgeOn: document.getElementById('s-nudge').checked, nudgeMinutes: document.getElementById('s-min').value });
    ui.error = ''; ui.view = 'main'; render(true);
  });
}

app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const { act, v } = el.dataset;
  if (act === 'done') return; // change 이벤트에서 처리
  if (act === 'refresh') { ui.refreshing = true; render(true); S = await api.refresh(); ui.refreshing = false; render(true); }
  if (act === 'setup') { ui.view = 'setup'; ui.error = ''; render(true); }
  if (act === 'close') api.hidePopup();
  if (act === 'member') { ui.member = v; render(true); }
  if (act === 'tab') { ui.tab = v; render(true); }
  if (act === 'board') { ui.board = v; render(true); }
  if (act === 'open') api.open(v);
  if (act === 'update') api.openUpdate();
  if (act === 'add') { ui.view = 'add'; ui.error = ''; render(true); document.getElementById('f-title')?.focus(); }
  if (act === 'back') { ui.view = 'main'; ui.error = ''; render(true); }
  if (act === 'next') { ui.view = 'next'; render(true); }
  if (act === 'past') {
    ui.view = 'past'; ui.pastId = v; render(true);
    if (ui.decisions[v] === undefined) {
      try { ui.decisions[v] = await api.decisions(v); } catch { ui.decisions[v] = null; }
      render(true);
    }
  }
  if (act === 'undo') { try { await api.setDone(v, false); } catch (e) { ui.error = '노션에 반영하지 못했어요: ' + e.message; render(true); } }
  if (act === 'work') { S = await api.work(v); render(true); }
});
app.addEventListener('change', async (ev) => {
  const el = ev.target; if (el.dataset?.act !== 'done') return;
  el.disabled = true;
  try { await api.setDone(el.dataset.v, true); ui.error = ''; }
  catch (e) { el.checked = false; el.disabled = false; ui.error = '노션에 반영하지 못했어요: ' + e.message; render(true); }
});

api.onState((s) => { S = s; render(); });
api.state().then((s) => { S = s; render(true); });
