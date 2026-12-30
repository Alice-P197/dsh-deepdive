// DeepDive 桌面端主进程（Electron · 独立运行，不依赖 DSH，也不依赖旧的小眼睛浮窗）
// 紧凑透明小窗：只包住小眼睛/灵动岛/设置面板，不占全屏、不轮询全局鼠标、不做点击穿透；自带耳朵/判官守护与桌面心跳。
const { app, BrowserWindow, screen, ipcMain, desktopCapturer, globalShortcut, Notification } = require('electron');
const path = require('path'); const fs = require('fs'); const os = require('os');
const { spawn, execFileSync } = require('child_process');

const argv = process.argv.slice(1);
function arg(name) { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : '') : null; }
function argVal(prefix) { const hit = argv.find((a) => a.startsWith(prefix + '=')); return hit ? hit.slice(prefix.length + 1) : null; }
const SHOOT = arg('--shoot');
const SELFTEST = argv.includes('--selftest');
const DEMO_VAL = argVal('--demo');
const OUT = arg('--selftest-out');
const RT = process.env.DEEPDIVE_RUNTIME || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'deepdive', 'runtime');
const DATA_ROOT = process.env.DEEPDIVE_STATE || path.dirname(RT);
function pickDir(envKey, rels, testFile, fallback) {
  const cands = []; if (process.env[envKey]) cands.push(process.env[envKey]);
  for (const r of rels) cands.push(path.join(__dirname, r));
  for (const c of cands) { try { if (fs.existsSync(path.join(c, testFile))) return c; } catch (e) {} }
  return fallback;
}
const TOOL = pickDir('DEEPDIVE_TOOL', ['../voice-call', '../plugin/voice-call', '../../plugin/voice-call'], 'ear.py', path.join(__dirname, '..', 'voice-call'));
const VDATA = process.env.DEEPDIVE_DATA || path.join(DATA_ROOT, 'voice');
const VENDOR = (() => {
  const cands = []; if (process.env.DEEPDIVE_VENDOR) cands.push(process.env.DEEPDIVE_VENDOR);
  cands.push(path.join(TOOL, '..', 'vendor')); cands.push(path.join(__dirname, '..', 'vendor')); cands.push(path.join(__dirname, '..', 'plugin', 'vendor'));
  for (const c of cands) { try { if (fs.existsSync(path.join(c, 'node_modules', 'sherpa-onnx-node'))) return c; } catch (e) {} }
  return path.join(__dirname, '..', 'vendor');
})();
process.env.DEEPDIVE_RUNTIME = RT; process.env.DEEPDIVE_DATA = VDATA; process.env.DEEPDIVE_TOOL = TOOL; process.env.DEEPDIVE_VENDOR = VENDOR;
const HEART = path.join(RT, 'deepdive_ui.on');
const STATE_DIR = process.env.DEEPDIVE_STATE || DATA_ROOT;
const ISOLATED = SHOOT || SELFTEST || DEMO_VAL !== null;
const FULLSTAGE_TEST = ISOLATED;

let win = null; let quitting = false; const kids = {}; let hbTimer = null, backTimer = null, enabledTimer = null; let lastEnabled = null;
const SETTINGS_FILE = path.join(RT, 'settings.json');
function pluginEnabled() { try { const j = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); return j.enabled !== false; } catch (e) { return true; } }
function applyEnabledState() { if (ISOLATED || quitting) return; const en = pluginEnabled(); if (en !== lastEnabled) { lastEnabled = en; log('plugin-enabled', en); if (!en) { killKid('ear'); killKid('judge'); } else { ensureBackend(); } } if (!win || win.isDestroyed()) return; try { if (en) { if (!win.isVisible()) win.showInactive(); } else if (win.isVisible()) win.hide(); } catch (e) {} }
function log(...a) { try { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.appendFileSync(path.join(STATE_DIR, 'ui.log'), '[' + new Date().toISOString() + '] ' + a.join(' ') + '\n'); } catch (e) {} }
if ((SHOOT || SELFTEST) && !process.env.DEEPDIVE_STATE) { try { app.setPath('userData', path.join(app.getPath('temp'), SELFTEST ? 'deepdive-selftest' : 'deepdive-shoot')); } catch (e) {} }

/* ---------- 语音后端守护：耳朵 ear.py + 判官 judge_daemon.js（已在跑就不重复起；谁起的谁退出时清） ---------- */
function psRx(x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "''"); }
function psCount(needle, exe) { try { const exeCond = exe ? ` -and $_.Name -eq '${exe}'` : ''; const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '${needle}'${exeCond} -and $_.ProcessId -ne ${process.pid} } | Measure-Object).Count`], { encoding: 'utf8', windowsHide: true, timeout: 8000 }); return parseInt(out.trim(), 10) || 0; } catch (e) { return 0; } }
function spawnKid(name, cmd, args, extraEnv) { if (quitting || kids[name]) return; let p; try { p = spawn(cmd, args, { cwd: TOOL, windowsHide: true, env: { ...process.env, COMPANION_DEEPDIVE: '1', ...(extraEnv || {}) }, stdio: 'ignore' }); } catch (e) { log('spawn-fail', name, String(e)); return; } kids[name] = p; p.on('error', (e) => log('kid-error', name, String(e))); p.on('exit', () => { if (kids[name] === p) delete kids[name]; }); log('kid-spawn', name, p.pid); }
function ensureBackend() {
  if (ISOLATED || quitting || !pluginEnabled()) return;
  try { if (!kids.ear && psCount(psRx(path.join(TOOL, 'ear.py')), 'python.exe') === 0) spawnKid('ear', 'python', [path.join(TOOL, 'ear.py')]); } catch (e) {}
  try { if (!kids.judge && psCount(psRx(path.join(TOOL, 'judge_daemon.js'))) === 0) spawnKid('judge', process.execPath, [path.join(TOOL, 'judge_daemon.js')], { ELECTRON_RUN_AS_NODE: '1' }); } catch (e) {}
}
function killKid(name) { const p = kids[name]; if (!p) return; try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} delete kids[name]; }
function touchHeartbeat() { if (ISOLATED) return; try { fs.writeFileSync(HEART, JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8'); } catch (e) {} }
function clearHeartbeat() { if (ISOLATED) return; try { const j = JSON.parse(fs.readFileSync(HEART, 'utf8')); if (j && j.pid === process.pid) fs.unlinkSync(HEART); } catch (e) {} }

function displaySnapshot() {
  const all = screen.getAllDisplays(); const primary = screen.getPrimaryDisplay();
  const list = ISOLATED ? [primary] : all;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const d of list) { minX = Math.min(minX, d.bounds.x); minY = Math.min(minY, d.bounds.y); maxX = Math.max(maxX, d.bounds.x + d.bounds.width); maxY = Math.max(maxY, d.bounds.y + d.bounds.height); }
  return { origin: { x: minX, y: minY }, width: maxX - minX, height: maxY - minY,
    displays: list.map((d) => ({ id: d.id, primary: d.id === primary.id, bounds: { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height }, workArea: { x: d.workArea.x, y: d.workArea.y, width: d.workArea.width, height: d.workArea.height }, scaleFactor: d.scaleFactor || 1 })) };
}
function unionFromSnapshot(s) { return { x: s.origin.x, y: s.origin.y, width: s.width, height: s.height }; }
let cursorOrigin = { x: 0, y: 0 };
function syncDisplaySurface(notify) {
  const snap = displaySnapshot();
  if (win && !win.isDestroyed() && notify) { try { win.webContents.send('dd:displays', snap); } catch (e) {} }
  log('display-layout', snap.displays.length + ' screens available');
}

function createWindow() {
  const snap = displaySnapshot(); const pd = screen.getPrimaryDisplay(); const pb = pd.bounds;
  const init = FULLSTAGE_TEST ? { x: pb.x, y: pb.y, width: pb.width, height: pb.height } : { x: pb.x + pb.width - 380, y: pb.y + pb.height - 340, width: 340, height: 300 };
  win = new BrowserWindow({
    x: init.x, y: init.y, width: init.width, height: init.height,
    transparent: true, frame: false, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, focusable: true, show: false, backgroundThrottling: false, title: 'DeepDive',
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, spellcheck: false, backgroundThrottling: false, devTools: true }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
  win.on('closed', () => { win = null; });
  const query = {};
  if (FULLSTAGE_TEST) query.fullstage = '1';
  if (DEMO_VAL !== null) {
    query.demo = DEMO_VAL || 'listening';
    for (const k of ['form', 'view', 'dock', 'text', 'settings', 'hover', 'y']) { const v = argVal('--' + k); if (v !== null) query[k] = v; }
    win.loadFile(path.join(__dirname, 'index.html'), { query });
  } else if (SHOOT || SELFTEST) {
    query.demo = 'eye';
    win.loadFile(path.join(__dirname, 'index.html'), { query });
  } else {
    win.loadFile(path.join(__dirname, 'index.html'), { query });
  }
  win.once('ready-to-show', () => { if (pluginEnabled()) { try { win.showInactive(); } catch (e) {} } touchHeartbeat(); let ab = null; try { ab = win.getBounds(); } catch (e) {} log('shown', init.width + 'x' + init.height, 'actual', JSON.stringify(ab)); try { win.webContents.send('dd:displays', snap); } catch (e) {} setTimeout(() => { try { win.webContents.executeJavaScript('({w:innerWidth,h:innerHeight,dpr:devicePixelRatio,sx:screenX,sy:screenY})').then((m) => log('viewport', JSON.stringify(m))).catch((e) => log('viewport-fail', String(e))); } catch (e) {} }, 900); });
  win.webContents.on('render-process-gone', (_e, det) => { log('render-gone', JSON.stringify(det)); if (!quitting && !ISOLATED) setTimeout(() => { try { if (!win || win.isDestroyed()) createWindow(); else win.reload(); } catch (e) {} }, 900); });
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => { if (level >= 2) log('console', String(message).slice(0, 220), sourceId + ':' + line); });
}

ipcMain.on('dd:get-displays', (e) => { try { e.returnValue = displaySnapshot(); } catch (err) { e.returnValue = null; } });
ipcMain.on('dd:get-window', (e) => { try { e.returnValue = win && !win.isDestroyed() ? win.getBounds() : null; } catch (err) { e.returnValue = null; } });
ipcMain.on('dd:set-bounds', (e, r) => {
  try {
    if (!win || win.isDestroyed() || !r) { e.returnValue = null; return; }
    const width = Math.max(96, Math.round(Number(r.w || r.width) || 96)), height = Math.max(96, Math.round(Number(r.h || r.height) || 96));
    const x = Math.round(Number(r.x) || 0), y = Math.round(Number(r.y) || 0);
    const cur = win.getBounds(); if (cur.x !== x || cur.y !== y || cur.width !== width || cur.height !== height) win.setBounds({ x, y, width, height });
    if (!ISOLATED && pluginEnabled() && !win.isVisible()) { try { win.showInactive(); } catch (err) {} }
    e.returnValue = win.getBounds();
  } catch (err) { log('set-bounds-fail', String(err)); e.returnValue = null; }
});
ipcMain.on('dd:log', (_e, m) => { log('renderer', String(m).slice(0, 800)); });
let fgWatcher = null;
function stopFgWatcher() {
  try { if (fgWatcher) { try { fgWatcher.kill(); } catch (e) {} } } catch (e) {}
  fgWatcher = null;
  try { fs.unlinkSync(path.join(RT, 'foreground_window.json')); } catch (e) {}
}
function startFgWatcher() {
  if (fgWatcher) return;
  try {
    const script = path.join(__dirname, 'fgwin.ps1');
    if (!fs.existsSync(script)) return;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ParentPid', String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    fgWatcher = p;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += String(d); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        try { const j = JSON.parse(line); if (j && j.hwnd) { j.at = Date.now(); fs.writeFileSync(path.join(RT, 'foreground_window.json'), JSON.stringify(j), 'utf8'); } } catch (e) {}
      }
    });
    p.on('exit', () => { if (fgWatcher === p) fgWatcher = null; });
  } catch (e) {}
}
ipcMain.on('dd:takeover-changed', (_e, active) => { try { log('takeover', active ? 'on' : 'off'); if (active) { startFgWatcher(); if (Notification && Notification.isSupported && Notification.isSupported()) { new Notification({ title: 'DeepDive 已接管键盘鼠标', body: '按 Ctrl+Alt+F8 立即停止接管' }).show(); } } else { stopFgWatcher(); } } catch (e) {} });
ipcMain.on('dd:quit', () => app.quit());
let screenTimer = null, screenBusy = false, screenDisplayIndex = 0;
ipcMain.handle('dd:screen-sources', async () => {
  try {
    const displays = screen.getAllDisplays(); const primary = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false });
    const screens = [];
    displays.forEach((d, i) => {
      const s = sources.find((x) => String(x.display_id) === String(d.id)) || sources[i] || null;
      if (s) screens.push({ id: s.id, name: s.name || ('屏幕 ' + (i + 1)), displayId: d.id, primary: d.id === primary.id, bounds: d.bounds });
    });
    let current = 0;
    try { const wb = win && !win.isDestroyed() ? win.getBounds() : null; if (wb) { const wd = screen.getDisplayMatching(wb); const idx = screens.findIndex((x) => String(x.displayId) === String(wd.id)); if (idx >= 0) current = idx; } } catch (e) {}
    try { fs.writeFileSync(path.join(RT, 'screen_sources.json'), JSON.stringify({ screens: screens.map((x, i) => ({ index: i + 1, name: x.name, primary: !!x.primary, bounds: x.bounds })), current, at: Date.now() }), 'utf8'); } catch (e) {}
    log('screen-sources', screens.length + ' screens current=' + current);
    return { screens, current };
  } catch (e) { log('screen-sources-fail', String(e)); return { screens: [], current: 0 }; }
});
ipcMain.handle('dd:window-source', async (_e, q) => {
  try {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 }, fetchWindowIcons: false });
    const wid = String((q && q.windowId) || '').replace(/[^0-9a-fx]/gi, '');
    const app = String((q && q.appName) || '').toLowerCase();
    let pick = null;
    if (wid) pick = sources.find((s) => { const id = String(s.id || ''); return id === 'window:' + wid + ':0' || id.includes(':' + wid + ':') || id.endsWith(':' + wid); });
    if (!pick && app) {
      const named = sources.filter((s) => String(s.name || '').toLowerCase().includes(app));
      pick = named.find((s) => !/program manager|任务栏|桌面|new notification/i.test(String(s.name || ''))) || named[0] || null;
    }
    if (!pick) return { ok: false, names: sources.slice(0, 12).map((s) => String(s.name || '').slice(0, 60)) };
    log('window-source', 'app=' + String(app).slice(0, 30) + ' name=' + String(pick.name || '').slice(0, 50));
    return { ok: true, id: pick.id, name: pick.name || '' };
  } catch (e) { log('window-source-fail', String(e)); return { ok: false, error: String(e) }; }
});
ipcMain.on('dd:screen-display', (_e, idx) => { screenDisplayIndex = Math.max(0, Number(idx) || 0); });
ipcMain.on('dd:screen-snapshot', (_e, payload) => {
  try {
    const d = String((payload && payload.data) || ''); const i = d.indexOf(','); if (i < 0) return;
    const buf = Buffer.from(d.slice(i + 1), 'base64'); if (!buf.length) return;
    fs.writeFileSync(path.join(RT, 'screen_latest.jpg'), buf);
    fs.writeFileSync(path.join(RT, 'screen_latest.json'), JSON.stringify({ at: Date.now(), index: Number(payload && payload.index) || 0, name: String((payload && payload.name) || '').slice(0, 60), cua: !!(payload && payload.cua), bytes: buf.length }), 'utf8');
  } catch (e) {}
});
ipcMain.on('dd:screen-stream', (_e, on) => {
  try {
    if (!on) { if (screenTimer) { clearInterval(screenTimer); screenTimer = null; } return; }
    if (screenTimer) return;
    const tick = async () => {
      if (screenBusy) return;
      if (!win || win.isDestroyed()) { if (screenTimer) { clearInterval(screenTimer); screenTimer = null; } return; }
      screenBusy = true;
      try {
        const displays = screen.getAllDisplays();
        const idx = Math.max(0, Math.min(displays.length - 1, screenDisplayIndex));
        const d = displays[idx] || screen.getPrimaryDisplay();
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 480, height: 270 }, fetchWindowIcons: false });
        if (!sources || !sources.length) return;
        const pick = sources.find((s) => String(s.display_id) === String(d.id)) || sources[idx] || sources[0];
        const img = pick && pick.thumbnail;
        if (img && !img.isEmpty()) win.webContents.send('dd:screen-frame', img.toDataURL());
      } catch (e) {} finally { screenBusy = false; }
    };
    screenTimer = setInterval(tick, 400); tick();
  } catch (e) {}
});
ipcMain.on('dd:restart-ear', () => { try { if (!pluginEnabled()) return; if (kids.ear) { killKid('ear'); setTimeout(() => { try { ensureBackend(); } catch (e) {} }, 500); } } catch (e) {} });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 截图（透明窗口 capturePage，用于设计走查） ---------- */
async function shoot(dir) {
  fs.mkdirSync(dir, { recursive: true });
  await sleep(1200); const run = (code) => win.webContents.executeJavaScript(code, true);
  const shots = [
    { name: '01-eye-standby', spec: { form: 'eye', view: 'standby' } },
    { name: '02-eye-listening', spec: { form: 'eye', view: 'listening' } },
    { name: '03-eye-thinking', spec: { form: 'eye', view: 'thinking' } },
    { name: '04-eye-speaking', spec: { form: 'eye', view: 'speaking' } },
    { name: '05-island-standby', spec: { form: 'island', view: 'standby' } },
    { name: '06-island-listening', spec: { form: 'island', view: 'listening' } },
    { name: '07-island-thinking', spec: { form: 'island', view: 'thinking' } },
    { name: '08-island-acting', spec: { form: 'island', view: 'acting' } },
    { name: '09-island-speaking', spec: { form: 'island', view: 'speaking' } },
    { name: '10-island-hover', spec: { form: 'island', view: 'standby', hover: true } },
    { name: '11-right-listening', spec: { form: 'island', view: 'listening', dock: 'right', y: 330 } },
    { name: '12-right-acting', spec: { form: 'island', view: 'acting', dock: 'right', y: 360 } },
    { name: '13-right-acting-open', spec: { form: 'island', view: 'acting', dock: 'right', y: 330, hover: true } },
    { name: '14-settings', spec: { form: 'island', view: 'standby', hover: true, dock: 'top' }, settings: true },
    { name: '15-morph-eye-to-island-1', spec: { form: 'island', view: 'standby' }, morphShot: true, wait: 120 },
    { name: '16-morph-eye-to-island-2', spec: { form: 'island', view: 'standby' }, morphShot: true, wait: 240 }
  ];
  for (const s of shots) {
    if (s.morphShot) {
      await run('window.__dd.setDemo(' + JSON.stringify({ form: 'eye', view: 'standby', dock: 'top', hover: false }) + ')');
      await sleep(1100);
      await run('window.__dd.morphTo("island")');
      await sleep(s.wait);
    } else {
      await run('window.__dd.setDemo(' + JSON.stringify(s.spec) + ')');
      await sleep(1200);
      if (s.settings) { await run('window.__dd.openSettings()'); await sleep(750); }
    }
    const img = await win.webContents.capturePage(); const p = path.join(dir, s.name + '.png'); fs.writeFileSync(p, img.toPNG()); log('shot', s.name);
  }
  await sleep(150); quitting = true; app.quit();
}

/* ---------- 交互自检（--selftest，隔离 userData，不碰真实运行时） ---------- */
async function selftest() {
  const out = []; const run = (c) => win.webContents.executeJavaScript(c, true);
  const mv = (x, y, btn) => win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y), button: btn || undefined });
  const down = (x, y) => win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const up = (x, y) => win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const click = (x, y) => { down(x, y); up(x, y); };
  const check = (name, ok, info) => out.push({ name, ok: !!ok, info });
  try {
    await sleep(2000);
    let st = await run("window.__dd.state()"); check('starts as eye form', st.form === 'eye', st);
    // 眼睛中心
    let pt = await run("(()=>{const r=document.getElementById('island').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:Math.round(r.width)}})()");
    check('eye is ~128px dragon-pupil ball', pt.w >= 126 && pt.w <= 130, pt);
    mv(pt.x, pt.y); await sleep(500);
    st = await run("window.__dd.state()"); check('hover eye (interactive)', st.hover === true, st);
    // click eye -> morph to island
    click(pt.x, pt.y); await sleep(1200);
    mv(120, 700); await sleep(900);
    st = await run("({s:window.__dd.state(),w:Math.round(document.getElementById('island').getBoundingClientRect().width),h:Math.round(document.getElementById('island').getBoundingClientRect().height)})");
    check('click eye morphs into island (collapses to base pill when cursor away)', st.s.form === 'island' && st.w === 174 && st.h === 48, st);
    // hover island -> expands controls
    const top = await run("(()=>{const r=document.getElementById('island').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:Math.round(r.width)}})()");
    mv(top.x, top.y); await sleep(900);
    st = await run("({s:window.__dd.state(),w:Math.round(document.getElementById('island').getBoundingClientRect().width)})"); check('hover island expands controls', st.s.hover === true && st.w === 298, st);
    // gear opens settings (origin from gear)
    pt = await run("(()=>{const r=document.querySelector('[data-act=settings]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
    mv(pt.x, pt.y); await sleep(120); click(pt.x, pt.y); await sleep(650);
    st = await run("({open:!document.getElementById('popover').hidden,on:document.getElementById('popover').classList.contains('on'),r:(()=>{const r=document.getElementById('popover').getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}})()})");
    check('gear opens settings', st.open && st.on && st.r.w >= 330 && st.r.x >= 0 && st.r.x + st.r.w <= 1920, st);
    // capsule slider input works (keyboard arrow on range)
    await run("(()=>{const el=document.getElementById('fRate');el.focus();return true})()");
    st = await run("({tag:document.activeElement&&document.activeElement.id, thumb:getComputedStyle(document.getElementById('fRate'),'::-webkit-slider-thumb').width, track:getComputedStyle(document.getElementById('fRate'),'::-webkit-slider-runnable-track').borderRadius})");
    check('slider styled as capsule track/thumb', /px/.test(st.thumb) && parseFloat(st.thumb) >= 24, st);
    // close settings
    pt = await run("(()=>{const r=document.getElementById('popClose').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
    mv(pt.x, pt.y); await sleep(150); click(pt.x, pt.y); await sleep(550);
    st = await run("({open:!document.getElementById('popover').hidden})"); check('close settings', st.open === false, st);
    // drag island body to free position
    await run("window.__dd.setForm('island')"); await sleep(200);
    mv(880, 30); await sleep(850);
    const body = await run("(()=>{const r=document.getElementById('island').getBoundingClientRect();return {x:r.left+70,y:r.top+r.height/2,left:Math.round(r.left),top:Math.round(r.top)}})()");
    mv(body.x, body.y); await sleep(150);
    down(body.x, body.y); await sleep(60);
    const tx = body.x - 260, ty = body.y + 300;
    for (let i = 1; i <= 8; i++) { mv(body.x + (tx - body.x) * i / 8, body.y + (ty - body.y) * i / 8, 'left'); await sleep(35); }
    up(tx, ty); await sleep(800);
    st = await run("({s:window.__dd.state(),r:(()=>{const r=document.getElementById('island').getBoundingClientRect();return {x:Math.round(r.left),y:Math.round(r.top)}})()})");
    check('drag island frees position', st.s.dock === 'free' && st.s.x === body.left - 260 && st.s.y === body.top + 300 && st.r.x === st.s.x && st.r.y === st.s.y, st);
    // drag to right edge -> dock right
    const b2 = await run("(()=>{const r=document.getElementById('island').getBoundingClientRect();return {x:r.left+60,y:r.top+22}})()");
    mv(b2.x, b2.y); await sleep(120); down(b2.x, b2.y); await sleep(60);
    for (let i = 1; i <= 10; i++) { mv(b2.x + (1840 - b2.x) * i / 10, b2.y + (300 - b2.y) * i / 10, 'left'); await sleep(35); }
    up(1840, 300); await sleep(900);
    st = await run("window.__dd.state()"); check('drag right edge docks right', st.dock === 'right' && Math.abs(st.y - 300) < 50, st);
    // move away -> collapses to vertical pill
    mv(120, 700); await sleep(900);
    st = await run("({s:window.__dd.state(),w:Math.round(document.getElementById('island').getBoundingClientRect().width)})"); check('away collapses right dock to vertical pill', st.s.form === 'island' && st.w === 56, st);
    // hover pill -> flyout
    mv(1920 - 40, 300); await sleep(1000);
    st = await run("({s:window.__dd.state(),w:Math.round(document.getElementById('island').getBoundingClientRect().width)})"); check('hover right pill expands flyout', st.w > 240, st);
    // click eye button -> morph back to eye at eye position
    pt = await run("(()=>{const r=document.querySelector('[data-act=eye]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
    mv(pt.x, pt.y); await sleep(150); click(pt.x, pt.y); await sleep(400); mv(120, 700); await sleep(800);
    st = await run("({s:window.__dd.state(),w:Math.round(document.getElementById('island').getBoundingClientRect().width),h:Math.round(document.getElementById('island').getBoundingClientRect().height)})");
    check('collapse button morphs back to eye', st.s.form === 'eye' && st.w === 128 && st.h === 128, st);
    // auto: active view opens island; back to standby auto closes to eye
    await run("window.__dd.simulateActivity('listening')"); await sleep(1200);
    st = await run("window.__dd.state()"); check('activity auto-morphs eye -> island', st.form === 'island', st);
    await run("window.__dd.simulateActivity('standby')"); await sleep(4600);
    st = await run("window.__dd.state()"); check('idle auto-morphs island -> eye', st.form === 'eye', st);
  } catch (e) { check('exception', false, String((e && e.stack) || e)); }
  log('selftest', JSON.stringify(out)); if (OUT) { try { fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8'); } catch (e) {} }
  setTimeout(() => { quitting = true; app.quit(); }, 300);
}

if (!ISOLATED && !app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win && !win.isDestroyed()) { try { win.showInactive(); } catch (e) {} } });
  app.whenReady().then(() => {
    createWindow();
    if (!ISOLATED) {
      try { const ok = globalShortcut.register('CommandOrControl+Alt+F8', () => { try { fs.writeFileSync(path.join(RT, 'stop.req'), String(Date.now()), 'utf8'); } catch (e) {} try { if (win && !win.isDestroyed()) { if (!win.isVisible()) win.showInactive(); win.webContents.send('dd:takeover-stop'); } } catch (e) {} }); log('hotkey-register', ok ? 'ctrl+alt+f8 ok' : 'failed'); } catch (e) { log('hotkey-fail', String(e)); }
      touchHeartbeat(); hbTimer = setInterval(touchHeartbeat, 1500);
      ensureBackend(); backTimer = setInterval(ensureBackend, 6000); enabledTimer = setInterval(() => { try { applyEnabledState(); } catch (e) {} }, 400); applyEnabledState();
      let dispTimer = null; const onDisplayChange = () => { clearTimeout(dispTimer); dispTimer = setTimeout(() => { try { syncDisplaySurface(true); } catch (e) { log('display-sync-fail', String(e)); } }, 180); };
      try { screen.on('display-added', onDisplayChange); screen.on('display-removed', onDisplayChange); screen.on('display-metrics-changed', onDisplayChange); } catch (e) {}
    }
    if (SHOOT) win.webContents.once('did-finish-load', () => { shoot(SHOOT).catch((e) => { log('shoot-fail', String((e && e.stack) || e)); app.exit(1); }); });
    if (SELFTEST) win.webContents.once('did-finish-load', () => { selftest(); });
  });
  app.on('before-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} try { stopFgWatcher(); } catch (e) {} quitting = true; if (screenTimer) { clearInterval(screenTimer); screenTimer = null; } if (hbTimer) clearInterval(hbTimer); if (backTimer) clearInterval(backTimer); if (enabledTimer) clearInterval(enabledTimer); clearHeartbeat(); killKid('ear'); killKid('judge'); });
  app.on('window-all-closed', () => { app.quit(); });
}
