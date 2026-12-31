const { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Notion, MEMBERS, weekStart } = require('./notion');
const pkg = require('../package.json');

// 설정 저장 위치는 이름이 바뀌어도 그대로 (예전 이름 폴더)
app.setPath('userData', path.join(app.getPath('appData'), '아비즈모 위젯'));

const ICON_W = 240, ICON_H = 76;     // 아이콘 창 (왼쪽 투명 영역에 타이머 알약)
const POPUP_W = 380, POPUP_H = 680;
const BUBBLE_W = 320, BUBBLE_H = 96;
const REFRESH_MS = 5 * 60 * 1000;    // 5분마다 노션 다시 불러오기
const UPDATE_MS = 6 * 3600 * 1000;   // 6시간마다 새 버전 확인

let iconWin, popupWin, bubbleWin, tray;
let data = null;          // 마지막으로 불러온 노션 데이터
let lastError = null;
let hasNews = false;
let bubbleTimer = null, nudgeTimer = null, refreshTimer = null;

// ---------- 설정 · 업무 기록 (내 컴퓨터에만 저장) ----------
const store = {
  file: () => path.join(app.getPath('userData'), 'settings.json'),
  read() { try { return JSON.parse(fs.readFileSync(this.file(), 'utf8')); } catch { return {}; } },
  write(obj) { fs.mkdirSync(path.dirname(this.file()), { recursive: true }); fs.writeFileSync(this.file(), JSON.stringify(obj, null, 2)); },
};
let settings = Object.assign({ token: '', me: '', nudgeMinutes: 30, nudgeOn: true, hidden: false, work: null, log: {}, pendingLogs: [] }, store.read());
let update = null; // { version, url }
const save = () => store.write(settings);
const notion = () => (settings.token ? new Notion(settings.token) : null);

// ---------- 업무 시간 ----------
const todayKey = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD
function workState() {
  const w = settings.work; // { status: 'running'|'paused', startedAt, accumulated }
  const today = settings.log[todayKey()] || 0;
  if (!w) return { status: 'idle', elapsed: 0, today };
  const elapsed = w.accumulated + (w.status === 'running' ? Date.now() - w.startedAt : 0);
  return { status: w.status, elapsed, today: today + elapsed };
}
function workAction(action) {
  const w = settings.work;
  if (action === 'start' && !w) { settings.work = { status: 'running', startedAt: Date.now(), firstStart: Date.now(), accumulated: 0, logId: null }; openLog(); }
  if (action === 'pause' && w && w.status === 'running') { w.accumulated += Date.now() - w.startedAt; w.status = 'paused'; }
  if (action === 'resume' && w && w.status === 'paused') { w.startedAt = Date.now(); w.status = 'running'; }
  if (action === 'stop' && w) {
    const elapsed = w.accumulated + (w.status === 'running' ? Date.now() - w.startedAt : 0);
    settings.log[todayKey()] = (settings.log[todayKey()] || 0) + elapsed;
    settings.pendingLogs.push({ logId: w.logId, start: w.firstStart || w.startedAt, end: Date.now(), minutes: Math.round(elapsed / 60000) });
    settings.work = null;
    flushLogs();
  }
  save();
  if (action === 'start') { bubble(startMessage()); scheduleNudge(); }
  if (action === 'stop') { clearInterval(nudgeTimer); bubble(stopMessage()); }
  if (action === 'pause') clearInterval(nudgeTimer);
  if (action === 'resume') scheduleNudge();
  broadcast();
}
// ---------- 작업 기록 → 노션 '작업 기록' ----------
async function openLog() {
  const n = notion(); const w = settings.work;
  if (!n || !w || !settings.me) return;
  try { w.logId = await n.startLog(settings.me, w.firstStart); save(); } catch { /* 종료할 때 한 줄로 다시 기록 */ }
}
let flushing = false;
async function flushLogs() {
  const n = notion();
  if (!n || flushing || !settings.pendingLogs.length) return;
  flushing = true;
  try {
    while (settings.pendingLogs.length) {
      const e = settings.pendingLogs[0];
      if (!e.logId) e.logId = await n.startLog(settings.me, e.start);
      await n.endLog(e.logId, e.end, e.minutes);
      settings.pendingLogs.shift(); save();
    }
    await refresh();
  } catch { save(); /* 다음 새로 고침 때 다시 시도 */ }
  flushing = false;
}
// 이번 주 멤버별 작업 시간(분) · 업무 중 여부
function teamStats() {
  const logs = data?.logs;
  if (!logs) return null;
  const monday = weekStart().getTime();
  const recent = Date.now() - 12 * 3600000;
  const stats = MEMBERS.map((name) => {
    const mine = logs.filter((l) => l.member === name);
    let minutes = mine.filter((l) => l.end && new Date(l.start).getTime() >= monday).reduce((a, l) => a + l.minutes, 0);
    let online = mine.some((l) => !l.end && new Date(l.start).getTime() >= recent);
    if (name === settings.me) {
      online = !!settings.work;
      minutes += settings.pendingLogs.filter((e) => e.start >= monday && !logs.some((l) => l.id === e.logId && l.end)).reduce((a, e) => a + e.minutes, 0);
      if (settings.work) minutes += Math.round(workState().elapsed / 60000);
    }
    return { name, minutes, online };
  });
  return stats;
}

const fmtDur = (ms) => { const m = Math.floor(ms / 60000); const h = Math.floor(m / 60); return h ? `${h}시간 ${m % 60}분` : `${m}분`; };

// ---------- 말풍선 문구 ----------
const shortName = (n) => (n || '').slice(1);
function myOpenTodos() { return (data?.todos || []).filter((t) => !t.done && t.members.includes(settings.me)); }
function nextMeeting() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return (data?.meetings || []).find((m) => new Date(m.date) >= start) || null;
}
function dday(dateStr) {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(dateStr); b.setHours(0, 0, 0, 0);
  const d = Math.round((b - a) / 86400000);
  return d === 0 ? 'D-day' : d > 0 ? `D-${d}` : `D+${-d}`;
}
function startMessage() {
  const n = myOpenTodos().length;
  const m = nextMeeting();
  return `오늘 할 일 ${n}개${m ? ` · 다음 회의 ${dday(m.date)}` : ''}`;
}
function stopMessage() { return `오늘 ${fmtDur(workState().today)} 작업했어요. 수고했어요`; }
function scheduleNudge() {
  clearInterval(nudgeTimer);
  if (!settings.nudgeOn) return;
  nudgeTimer = setInterval(() => {
    const ws = workState();
    if (ws.status !== 'running') return;
    const first = myOpenTodos()[0];
    bubble(`${fmtDur(ws.elapsed)}째 작업 중이에요${first ? ` · 지금 할 일: ${first.title}` : ''}`);
  }, Math.max(5, settings.nudgeMinutes) * 60000);
}

// ---------- 노션 불러오기 ----------
async function refresh() {
  const n = notion();
  if (!n) { broadcast(); return; }
  try {
    const prev = data;
    data = await n.loadAll();
    lastError = null;
    if (prev) detectNews(prev, data);
    if (settings.pendingLogs.length) setTimeout(flushLogs, 0);
    if (settings.work && !settings.work.logId) openLog();
  } catch (e) {
    lastError = e.status === 401 ? '노션 키가 맞지 않아요. 설정에서 다시 넣어 주세요' : e.status === 404 ? '노션 페이지에 연결 권한이 없어요. 아비즈모 페이지에 연결(integration)을 추가해 주세요' : '노션을 불러오지 못했어요: ' + e.message;
  }
  broadcast();
}
function detectNews(prev, next) {
  const wasDone = new Set(prev.todos.filter((t) => t.done).map((t) => t.id));
  const newlyDone = next.todos.filter((t) => t.done && !wasDone.has(t.id) && !t.members.includes(settings.me));
  const prevPosts = new Set(prev.posts.map((p) => p.id));
  const newPosts = next.posts.filter((p) => !prevPosts.has(p.id));
  if (newlyDone.length || newPosts.length) hasNews = true;
  if (newlyDone.length && workState().status === 'running') {
    const t = newlyDone[0];
    bubble(`${shortName(t.members[0])}님이 ‘${t.title}’ 완료!`);
  }
}

// ---------- 창 ----------
function workArea() { return screen.getPrimaryDisplay().workArea; }
function createIconWindow() {
  const wa = workArea();
  iconWin = new BrowserWindow({
    width: ICON_W, height: ICON_H, x: wa.x + wa.width - ICON_W - 12, y: wa.y + wa.height - ICON_H - 12,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    focusable: true, webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  iconWin.setAlwaysOnTop(true, 'floating');
  iconWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  iconWin.setIgnoreMouseEvents(true, { forward: true });
  iconWin.loadFile(path.join(__dirname, 'renderer', 'icon.html'));
}
function createPopupWindow() {
  popupWin = new BrowserWindow({
    width: POPUP_W, height: POPUP_H, show: false, frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  popupWin.setAlwaysOnTop(true, 'floating');
  popupWin.loadFile(path.join(__dirname, 'renderer', 'popup.html'));
  popupWin.on('blur', () => { if (!popupWin.webContents.isDevToolsOpened()) { popupWin.hide(); lastHide = Date.now(); } });
}
function createBubbleWindow() {
  bubbleWin = new BrowserWindow({
    width: BUBBLE_W, height: BUBBLE_H, show: false, frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  bubbleWin.setAlwaysOnTop(true, 'floating');
  bubbleWin.setIgnoreMouseEvents(true);
  bubbleWin.loadFile(path.join(__dirname, 'renderer', 'bubble.html'));
}
let lastHide = 0;
function togglePopup() {
  if (popupWin.isVisible()) { popupWin.hide(); return; }
  if (Date.now() - lastHide < 300) return; // 아이콘을 눌러 닫을 때 바로 다시 열리지 않게
  const b = iconWin.getBounds();
  const wa = workArea();
  const x = Math.min(b.x + b.width - POPUP_W, wa.x + wa.width - POPUP_W - 8);
  const y = Math.max(wa.y + 8, b.y - POPUP_H - 8);
  popupWin.setBounds({ x, y, width: POPUP_W, height: POPUP_H });
  hasNews = false;
  popupWin.show(); popupWin.focus();
  broadcast();
  refresh();
}
function bubble(text) {
  if (!bubbleWin || !text || settings.hidden) return;
  const b = iconWin.getBounds();
  bubbleWin.setBounds({ x: b.x + b.width - BUBBLE_W - 4, y: b.y - BUBBLE_H + 4, width: BUBBLE_W, height: BUBBLE_H });
  bubbleWin.webContents.send('bubble', text);
  bubbleWin.showInactive();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleWin.hide(), 7000);
}

function snapshot() {
  return { settings: { me: settings.me, hasToken: !!settings.token, nudgeOn: settings.nudgeOn, nudgeMinutes: settings.nudgeMinutes }, members: MEMBERS, data, team: teamStats(), error: lastError, work: workState(), hasNews, update, version: app.getVersion() };
}
function broadcast() {
  const s = snapshot();
  for (const w of [iconWin, popupWin]) if (w && !w.isDestroyed()) w.webContents.send('state', s);
}

// ---------- IPC ----------
ipcMain.handle('state', () => snapshot());
ipcMain.handle('refresh', async () => { await refresh(); return snapshot(); });
ipcMain.handle('save-settings', async (_e, s) => {
  if (typeof s.token === 'string' && s.token.trim()) settings.token = s.token.trim();
  if (s.me) settings.me = s.me;
  if (typeof s.nudgeOn === 'boolean') settings.nudgeOn = s.nudgeOn;
  if (s.nudgeMinutes) settings.nudgeMinutes = Number(s.nudgeMinutes);
  save(); scheduleNudge();
  await refresh();
  return snapshot();
});
ipcMain.handle('set-done', async (_e, { id, done }) => {
  await notion().setDone(id, done);
  const t = data?.todos.find((x) => x.id === id);
  if (t) { t.done = done; t.edited = new Date().toISOString(); }
  broadcast();
  return true;
});
ipcMain.handle('create-todo', async (_e, input) => {
  const created = await notion().createTodo({ ...input, member: settings.me });
  if (data) data.todos.push(created);
  broadcast();
  return created;
});
ipcMain.handle('decisions', async (_e, id) => notion().meetingDecisions(id));
ipcMain.handle('work', (_e, action) => { workAction(action); return snapshot(); });
ipcMain.on('open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.on('toggle-popup', () => togglePopup());
ipcMain.on('hide-popup', () => popupWin.hide());
ipcMain.on('open-update', () => { if (update) shell.openExternal(update.url); });
ipcMain.on('icon-hover', (_e, over) => iconWin.setIgnoreMouseEvents(!over, { forward: true }));

// ---------- 시작 ----------
app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  createIconWindow(); createPopupWindow(); createBubbleWindow();
  const trayImg = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'whale.png')).resize({ width: 18, height: 18 });
  tray = new Tray(trayImg);
  tray.setToolTip('아비즈모 위젯');
  buildTrayMenu();
  if (settings.hidden) iconWin.once('ready-to-show', () => iconWin.hide());
  iconWin.webContents.once('did-finish-load', () => { if (settings.hidden) iconWin.hide(); });
  checkUpdate();
  setInterval(checkUpdate, UPDATE_MS);
  refresh();
  refreshTimer = setInterval(refresh, REFRESH_MS);
  if (settings.work?.status === 'running') scheduleNudge();
  setInterval(() => { if (settings.work) broadcast(); }, 1000); // 타이머 표시
  if (!settings.token || !settings.me) setTimeout(togglePopup, 800); // 첫 실행이면 설정 화면부터
});
app.on('window-all-closed', (e) => e.preventDefault());

// ---------- 메뉴 막대(트레이) ----------
function setHidden(hidden) {
  settings.hidden = hidden; save();
  if (hidden) { iconWin.hide(); bubbleWin.hide(); } else iconWin.showInactive();
  buildTrayMenu();
}
function buildTrayMenu() {
  if (!tray) return;
  const items = [];
  if (update) items.push({ label: `새 버전 받기 (v${update.version})`, click: () => shell.openExternal(update.url) }, { type: 'separator' });
  items.push(
    { label: '팝업 열기', click: () => togglePopup() },
    { label: '노션 새로 고침', click: () => refresh() },
    { type: 'separator' },
    { label: '고래 아이콘 숨기기', type: 'checkbox', checked: settings.hidden, click: (i) => setHidden(i.checked) },
    { label: '로그인할 때 자동 실행', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { type: 'separator' },
    { label: `아비즈모 위젯 v${app.getVersion()}`, enabled: false },
    { label: '종료', click: () => app.quit() },
  );
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

// ---------- 새 버전 확인 (GitHub 릴리스) ----------
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate() {
  const repo = pkg.updateRepo;
  if (!repo) return;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return;
    const rel = await res.json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (!version || !newer(version, app.getVersion())) return;
    const want = process.platform === 'darwin' ? '.dmg' : '.exe';
    const asset = (rel.assets || []).find((a) => a.name.endsWith(want) && (process.platform !== 'darwin' || a.name.includes(process.arch === 'arm64' ? 'arm64' : 'x64')))
      || (rel.assets || []).find((a) => a.name.endsWith(want));
    const first = !update || update.version !== version;
    update = { version, url: asset ? asset.browser_download_url : rel.html_url };
    buildTrayMenu(); broadcast();
    if (first) bubble(`새 버전 v${version}이 나왔어요. 팝업에서 받을 수 있어요`);
  } catch { /* 인터넷이 없으면 다음에 다시 */ }
}
