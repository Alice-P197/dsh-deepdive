/* DeepDive 桌面端（小眼睛 ⇄ 灵动岛 一体变形 + 声纹状态 + 独立语音引擎 + 设置）· 2026-12-30 ·  */
(function () {
  'use strict';
  const fs = require('fs'); const path = require('path'); const os = require('os'); const { spawn } = require('child_process');
  const params = new URLSearchParams(location.search); const FULLSTAGE = params.get('fullstage') === '1';
  try { if (!FULLSTAGE) document.documentElement.classList.add('compact-window'); } catch (e) {}
  let ipc = null; try { ipc = require('electron').ipcRenderer; } catch (e) {}
  try { if (ipc) ipc.send('dd:log', 'renderer ipc ready'); } catch (e) {}
  const RT = process.env.DEEPDIVE_RUNTIME || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'deepdive', 'runtime');
  function pickDir(envKey, rels, testFile, fallback) {
    const cands = []; if (process.env[envKey]) cands.push(process.env[envKey]);
    for (const r of rels) cands.push(path.join(__dirname, r));
    for (const c of cands) { try { if (fs.existsSync(path.join(c, testFile))) return c; } catch (e) {} }
    return fallback;
  }
  const TOOL = pickDir('DEEPDIVE_TOOL', ['../voice-call', '../plugin/voice-call', '../../plugin/voice-call'], 'ear.py', path.join(__dirname, '..', 'voice-call'));
  const VDATA = process.env.DEEPDIVE_DATA || path.join(process.env.DEEPDIVE_STATE || path.dirname(RT), 'voice');
  const VENDOR = (() => {
    const cands = []; if (process.env.DEEPDIVE_VENDOR) cands.push(process.env.DEEPDIVE_VENDOR);
    cands.push(path.join(TOOL, '..', 'vendor')); cands.push(path.join(__dirname, '..', 'vendor')); cands.push(path.join(__dirname, '..', 'plugin', 'vendor'));
    for (const c of cands) { try { if (fs.existsSync(path.join(c, 'node_modules', 'sherpa-onnx-node'))) return c; } catch (e) {} }
    return path.join(__dirname, '..', 'vendor');
  })();
  const CHILD_ENV = Object.assign({}, process.env, { DEEPDIVE_RUNTIME: RT, DEEPDIVE_DATA: VDATA, DEEPDIVE_TOOL: TOOL, DEEPDIVE_VENDOR: VENDOR });
  const P = (f) => path.join(RT, f);
  const F = { CALL: P('call.on'), WAKE: P('wake.on'), MUTE: P('mute.flag'), ARMED: P('session_brain.on'), SET: P('settings.json'), STEPS: P('steps.json'), EV: P('events.jsonl'), PHASE: P('deepdive_phase.json'), SAY: P('deepdive_say.json'), LVL: P('level.txt'), UI: P('deepdive_ui.json') , OBS: P('deepdive_observe.json'), SELECT: P('screen_select.json'), TAKEOVER: P('takeover.json'), CUA: P('cua_target.json'), FG: P('foreground_window.json'), BARGE: P('barge.req') };
  const OB = P('outbox'); const SENT = path.join(OB, 'sent'); const VPF = path.join(VDATA, 'voiceprints.json'); const SAY_PY = path.join(TOOL, 'say.py');
  try { if (ipc && ipc.on) ipc.on('dd:screen-frame', (_e, payload) => { try { const d = typeof payload === 'string' ? payload : (payload && payload.data); if (!d || !spImg) return; spImg.src = d; spImg.hidden = false; if (spVideo) spVideo.hidden = true; if (payload && typeof payload === 'object' && typeof payload.index === 'number') { spIndex = payload.index; updateSpLabel(); } } catch (e) {} }); } catch (e) {}
  const $ = (id) => document.getElementById(id);
  const stage = $('stage'), islandPos = $('islandPos'), island = $('island'), tagText = $('tagText'), stateIco = $('stateIco'), capEl = $('cap'), stepsEl = $('steps'), stepCount = $('stepCount'), railFill = $('railFill'), vRail = $('vRail'), wave = $('wave'), controls = $('controls'), pop = $('popover'), screenPreview = $('screenPreview'), spImg = $('spImg'), spVideo = $('spVideo'), spSwitch = $('spSwitch'), spClose = $('spClose'), spState = $('spState'), spTip = $('spTip');
  const waveCanvas = $('waveCanvas'); const wctx = waveCanvas.getContext('2d'); const DPR = window.devicePixelRatio || 1; waveCanvas.width = 240 * DPR; waveCanvas.height = 32 * DPR; wctx.scale(DPR, DPR);
  const TAG = { standby: '待命', offline: '离线', listening: '听', thinking: '想', observing: '看', acting: '做', speaking: '说' };
  const BASE_W = { standby: 174, offline: 166, listening: 338, thinking: 312, observing: 338, speaking: 354, acting: 404 };
  const BASE_H = { standby: 48, offline: 48, listening: 56, thinking: 56, observing: 56, speaking: 56 }; const EYE = 128;
  const STATE_ICONS = {
    standby: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/></svg>',
    offline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/></svg>',
    listening: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8 21h8"/></svg>',
    thinking: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18" cy="12" r="2"/></svg>',
    observing: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/></svg>',
    acting: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l7 16 2.5-6.5L20 11z"/></svg>',
    speaking: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" stroke="none"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>'
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)); const trimStr = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
  function exists(f) { try { return fs.existsSync(f); } catch (e) { return false; } }
  function rm(f) { try { fs.unlinkSync(f); } catch (e) {} }
  function logErr(e) { try { if (ipc) ipc.send('dd:log', String((e && e.stack) || e)); } catch (x) {} }

  /* ================= 运行态 ================= */
  const S = { call: false, wake: false, armed: false, speaking: false, talking: false, steps: [], phase: null, say: null, partial: '', partialAt: 0, heard: '', heardAt: 0, observe: null, takeover: false, cuaTarget: null, settings: {} };
  let demo = null;
  let form = 'eye';
  let pos = { dock: 'top' };
  let eye = null;
  let autoOpened = false, suppressAuto = false, autoIdleTimer = null;
  let hoverIsland = false, overPop = false, pinned = false, dragging = false, interactive = false, settingsOpen = false;
  let cursor = { x: -999, y: -999 };
  let geom = { x: 0, y: 0, w: 96, h: 96 };
  let evOff = null;

  /* ================= 显示器（全局坐标）与紧凑小窗（不铺全屏、不读全局鼠标） ================= */
  let displays = []; let viewOrigin = { x: 0, y: 0 }; let winReqKey = ''; let popGeom = null;
  let spGeom = null, spOn = false; let spSources = [], spIndex = 0, spStream = null, spLoading = false, spWant = false, spSeq = 0; let spSnapTimer = null; let lastScreenCmdAt = 0; let lastTakeoverSent = false; let spModeKey = ''; let spCuaName = ''; let spCuaTarget = null; let spCuaFailedKey = '';
  function fallbackDisplay() { const w = Math.max(1, screen.width || 1920), h = Math.max(1, screen.height || 1080); return { id: 'local', primary: true, x: 0, y: 0, w, h, wx: 0, wy: 0, ww: w, wh: h }; }
  function applyDisplayState(st) {
    if (!st || !Array.isArray(st.displays) || !st.displays.length) return false;
    displays = st.displays.map((d) => ({ id: d.id, primary: !!d.primary, x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height, wx: d.workArea.x, wy: d.workArea.y, ww: d.workArea.width, wh: d.workArea.height }));
    return true;
  }
  function dsList() { return displays.length ? displays : [fallbackDisplay()]; }
  function primaryDisplay() { return dsList().find((d) => d.primary) || dsList()[0]; }
  function displayById(id) { return dsList().find((d) => d.id === id); }
  function displayAt(x, y, fallbackId) {
    const L = dsList(); let d = L.find((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
    if (!d && fallbackId !== undefined && fallbackId !== null) d = displayById(fallbackId);
    if (!d) { let best = Infinity; for (const s of L) { const dx = Math.max(s.x - x, 0, x - (s.x + s.w - 1)), dy = Math.max(s.y - y, 0, y - (s.y + s.h - 1)); const dist = dx * dx + dy * dy; if (dist < best) { best = dist; d = s; } } }
    return d || L[0];
  }
  function desktopUnion() { const L = dsList(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const d of L) { x0 = Math.min(x0, d.x); y0 = Math.min(y0, d.y); x1 = Math.max(x1, d.x + d.w); y1 = Math.max(y1, d.y + d.h); } return { x: x0, y: y0, right: x1, bottom: y1 }; }
  function clampEyeToDisplay(e) { const d = displayAt(e.x + EYE / 2, e.y + EYE / 2); return { x: Math.round(clamp(e.x, d.x, d.x + d.w - EYE)), y: Math.round(clamp(e.y, d.y, d.y + d.h - EYE)) }; }
  function computeWindowRect() {
    const rects = [{ x: geom.x - 34, y: geom.y - 34, w: geom.w + 68, h: geom.h + 68 }];
    if (lastWave && Number.isFinite(wave._gx) && Number.isFinite(wave._gy)) rects.push({ x: wave._gx - 170, y: wave._gy - 16, w: 340, h: 78 });
    if (popGeom && !pop.hidden) rects.push({ x: popGeom.x - 78, y: popGeom.y - 44, w: popGeom.w + 156, h: popGeom.h + 126 });
    if (spGeom) rects.push({ x: spGeom.x - 8, y: spGeom.y - 8, w: spGeom.w + 16, h: spGeom.h + 16 });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rects) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
    return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
  }
  function ensureCompactWindow() {
    if (FULLSTAGE) return;
    const r = computeWindowRect(); const key = [r.x, r.y, r.w, r.h].join(',');
    if (key === winReqKey) return;
    let actual = null; try { if (ipc) actual = ipc.sendSync('dd:set-bounds', r); } catch (e) {}
    if (actual && Number.isFinite(actual.x)) { viewOrigin = { x: actual.x, y: actual.y }; } else { viewOrigin = { x: r.x, y: r.y }; }
    winReqKey = key;
  }
  try { if (ipc) { const st = ipc.sendSync('dd:get-displays'); applyDisplayState(st); const wb = ipc.sendSync('dd:get-window'); if (wb && Number.isFinite(wb.x)) { viewOrigin = { x: wb.x, y: wb.y }; winReqKey = [wb.x, wb.y, wb.width, wb.height].join(','); } if (!FULLSTAGE && ipc.on) ipc.on('dd:displays', (_e, st2) => { if (applyDisplayState(st2) && !demo) { winReqKey = ''; if (settingsOpen) placePopover(); applyGeometry(); render(); try { saveState(); } catch (e) {} } }); } } catch (e) {}

  /* ================= 语音事件 / 桌面状态机（独立运行，不靠 DSH） ================= */
  const HANGUP_RE = /(挂了|挂掉|挂吧|挂电话|先挂|挂断|把电话挂|挂机|结束通话|结束对话|通话结束|结束吧|先结束|就结束|说结束|拜拜|再见|晚安|先这样|就这样吧|就到这儿|到这儿吧|不聊了)/;
  const DEF = { voice: 'zh-CN-XiaoxiaoNeural', rate: '+8%', volume: '0.65', greet: '我在。', bye: '', snap: true, wakeWord: true, wakeWords: ['DeepDive'], threshold: 0.45, sensitivity: 50, musicFilter: true, realtime: true, preview: true };
  function curSettings() { let s = {}; try { s = JSON.parse(fs.readFileSync(F.SET, 'utf8')); } catch (e) {} return Object.assign({}, DEF, s); }
  function wakeMatched(text) { const s = curSettings(); if (s.wakeWord === false) return false; const t = String(text || ''); return (Array.isArray(s.wakeWords) ? s.wakeWords : DEF.wakeWords).some((w) => w && t.indexOf(w) >= 0); }

  let talkQueue = [], sayingProc = null; let lastBargeAt = 0;
  function stopSpeaking() {
    try { talkQueue = []; } catch (e) {}
    try { if (sayingProc) { try { sayingProc.kill(); } catch (e) {} sayingProc = null; } } catch (e) {}
    try { rm(F.MUTE); } catch (e) {}
    if (S.talking) { S.talking = false; try { render(); } catch (e) {} }
    try { const files = fs.readdirSync(OB).filter((n) => /^reply-.*\.txt$/.test(n)); for (const n of files) { try { fs.unlinkSync(path.join(OB, n)); } catch (e) {} } } catch (e) {}
    try { if (ipc) ipc.send('dd:log', 'barge stop speak'); } catch (e) {}
  }
  function enqueueSpeak(text) { const t = String(text || '').trim(); if (!t) return; talkQueue.push(t); pumpSpeak(); }
  function pumpSpeak() {
    if (demo) { if (demo.view !== 'speaking') { demo.view = 'speaking'; demo.say = talkQueue[0] || demo.say || ''; } return; }
    if (sayingProc) return; if (!talkQueue.length) { if (S.talking) { S.talking = false; try { render(); } catch (e) {} } return; }
    const text = talkQueue.shift(); const s = curSettings();
    S.talking = true; try { fs.writeFileSync(F.SAY, JSON.stringify({ text, at: Date.now() }), 'utf8'); } catch (e) {}
    let p; try { p = spawn('python', [SAY_PY, '--rate=' + (s.rate || '+15%'), '--voice=' + (s.voice || DEF.voice), '--vol=' + String(s.volume || '0.30'), '--stdin'], { cwd: TOOL, windowsHide: true, env: CHILD_ENV, stdio: ['pipe', 'ignore', 'ignore'] }); } catch (e) { logErr(e); S.talking = false; return; }
    sayingProc = p; p.on('error', () => { if (sayingProc === p) { sayingProc = null; S.talking = false; } }); p.on('exit', () => { if (sayingProc === p) { sayingProc = null; } pumpSpeak(); });
    try { if (p.stdin) { p.stdin.write(text); p.stdin.end(); } } catch (e) {}
  }
  function startCall(by) {
    if (demo) { demo.view = 'listening'; demo.call = true; return; }
    if (exists(F.CALL)) return;
    try { rm(F.WAKE); fs.writeFileSync(F.CALL, String(Date.now()), 'utf8'); } catch (e) {}
    S.call = true; S.heard = ''; S.heardAt = 0; S.partial = ''; S.phase = null; S.steps = [];
    try { fs.writeFileSync(F.STEPS, '[]', 'utf8'); } catch (e) {} rm(F.PHASE);
    const s = curSettings(); if (s.greet) enqueueSpeak(s.greet);
    render();
  }
  function endCall(by) {
    if (demo) { demo.view = 'standby'; demo.call = false; return; }
    rm(F.CALL); rm(F.ARMED); rm(F.PHASE); try { fs.writeFileSync(F.STEPS, '[]', 'utf8'); } catch (e) {}
    S.call = false; S.heard = ''; S.partial = ''; S.phase = null; S.steps = [];
    const s = curSettings(); if (s.wakeWord !== false) { try { fs.writeFileSync(F.WAKE, '1', 'utf8'); } catch (e) {} }
    render();
  }
  function toggleArm() {
    if (demo) { demo.armed = !demo.armed; render(); return; }
    try { if (exists(F.ARMED)) { rm(F.ARMED); rm(F.PHASE); } else fs.writeFileSync(F.ARMED, String(Date.now()), 'utf8'); } catch (e) { logErr(e); }
    pollNow();
  }
  function toggleCall() { if (demo) { if (demo.call) { demo.call = false; demo.view = 'standby'; } else { demo.call = true; demo.view = 'listening'; } lastView = null; render(); return; } if (exists(F.CALL)) endCall('click'); else startCall('click'); }
  function pollEvents() {
    if (demo) return;
    let st; try { st = fs.statSync(F.EV); } catch (e) { evOff = null; return; }
    if (evOff === null || st.size < evOff) { evOff = st.size; return; }
    if (st.size === evOff) return;
    const len = Math.min(st.size - evOff, 256 * 1024); let buf; let fd;
    try { buf = Buffer.alloc(len); fd = fs.openSync(F.EV, 'r'); fs.readSync(fd, buf, 0, len, evOff); } catch (e) { return; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (e) {} }
    const text = buf.toString('utf8'); const cut = text.lastIndexOf('\n'); if (cut < 0) return;
    evOff += Buffer.byteLength(text.slice(0, cut + 1), 'utf8');
    const lines = text.slice(0, cut).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue; let ev; try { ev = JSON.parse(lines[i]); } catch (e) { continue; }
      if (ev.type === 'snap') { if (curSettings().snap !== false && !exists(F.CALL)) startCall('snap'); }
      else if (ev.type === 'wake') { if (!exists(F.CALL) && ev.speaker && wakeMatched(ev.text)) startCall('wake'); }
      else if (ev.type === 'partial' && ev.text) { S.partial = trimStr(ev.text); S.partialAt = Date.now(); }
      else if (ev.type === 'speech_start') { S.partial = ''; }
      else if (ev.type === 'heard') {
        if (ev.speaker && ev.text) { if (S.talking || sayingProc) stopSpeaking(); S.heard = trimStr(ev.text); S.heardAt = Date.now(); S.partial = ''; if (exists(F.CALL) && HANGUP_RE.test(S.heard)) setTimeout(() => { try { if (exists(F.CALL)) endCall('voice'); } catch (e) {} }, 350); }
      } else if (ev.type === 'call_off') { S.heard = ''; S.partial = ''; }
    }
  }
  function checkBarge() {
    try { const b = readJson(F.BARGE, null); if (b && Number(b.at || 0) > lastBargeAt) { lastBargeAt = Number(b.at || 0); if (S.talking || sayingProc) stopSpeaking(); } } catch (e) {}
  }
  function pollNow() {
    if (!demo) {
      S.call = exists(F.CALL); S.wake = exists(F.WAKE); S.armed = exists(F.ARMED); S.speaking = exists(F.MUTE) || S.talking;
      const steps = readJson(F.STEPS); S.steps = Array.isArray(steps) ? steps : [];
      S.phase = readJson(F.PHASE); S.say = readJson(F.SAY); S.settings = readJson(F.SET) || {}; S.observe = readJson(F.OBS) || null; const tk = readJson(F.TAKEOVER, null); S.takeover = !!(tk && tk.active); S.cuaTarget = readJson(F.CUA, null); checkBarge(); checkScreenCommand();
      if (S.partial && Date.now() - S.partialAt > 2600) S.partial = '';
      pollEvents();
    }
    try { render(); } catch (e) { logErr(e); }
  }
  function outboxLoop() {
    if (demo) return;
    let files = []; try { files = fs.readdirSync(OB).filter((n) => /^reply-.*\.txt$/.test(n)).sort(); } catch (e) { files = []; }
    for (const n of files) {
      const f = path.join(OB, n); let text = ''; try { text = fs.readFileSync(f, 'utf8').trim(); } catch (e) { continue; }
      try { fs.mkdirSync(SENT, { recursive: true }); fs.renameSync(f, path.join(SENT, n)); } catch (e) {}
      if (!text) continue;
      if (/^__(hangup|挂断)__$/.test(text)) { endCall('outbox'); continue; }
      if (/^__(call|接通)__$/.test(text)) { startCall('outbox'); continue; }
      enqueueSpeak(text);
    }
  }
  function initDesktop() {
    rm(F.CALL); rm(F.MUTE); rm(F.PHASE); rm(F.SAY); rm(F.BARGE); try { fs.writeFileSync(F.STEPS, '[]', 'utf8'); } catch (e) {}
    const s = curSettings(); if (s.wakeWord !== false) { try { fs.writeFileSync(F.WAKE, '1', 'utf8'); } catch (e) {} } else rm(F.WAKE);
    pollNow(); outboxLoop(); applyGeometry();
  }
  setInterval(() => { try { pollNow(); } catch (e) {} }, 130);
  setInterval(() => { try { outboxLoop(); } catch (e) {} }, 260);

  /* ================= 状态推导 ================= */
  function viewOf() {
    if (demo) return demo.view || 'standby';
    if (S.speaking || S.talking) return 'speaking';
    const obs = S.observe && Date.now() - Number(S.observe.at || 0) < 1800 ? S.observe : null;
    if (obs && obs.kind === 'watch') return 'observing';
    if (S.steps && S.steps.length) {
      const last = S.steps[S.steps.length - 1];
      if (last && last.state === 'running' && /看屏|截屏|截图|screen.?shot|capture|observe/i.test(String(last.text || ''))) return 'observing';
      return 'acting';
    }
    if (S.call) { if (S.phase && S.phase.phase === 'thinking' && S.phase.at && Date.now() - S.phase.at < 1200000) return 'thinking'; return 'listening'; }
    if (S.wake) return 'standby';
    return 'offline';
  }
  function isArmed() { return demo ? !!demo.armed : S.armed; }
  function isCall() { return demo ? (demo.call !== undefined ? demo.call : true) : S.call; }
  function stepsOf() { const a = demo ? (demo.steps || []) : (S.steps || []); return a.filter((s) => s && typeof s.text === 'string').map((s) => ({ text: s.text, state: ['running', 'done', 'fail', 'pending'].includes(s.state) ? s.state : 'running' })); }
  function captionOf(view) {
    if (demo) { if (demo.caption != null) return { text: demo.caption, partial: !!demo.partial }; if (demo.partial) return { text: demo.partial, partial: true }; if (view === 'thinking') return { text: demo.heard ? '\u201c' + demo.heard + '\u201d' : '让我想想…', partial: false }; if (view === 'speaking') return { text: demo.say || '', partial: false }; if (view === 'listening') return { text: demo.heard ? '\u201c' + demo.heard + '\u201d' : '我在听', partial: false }; return { text: '', partial: false }; }
    if (view === 'listening') { if (S.partial) return { text: S.partial, partial: true }; if (S.heard) return { text: '\u201c' + S.heard + '\u201d', partial: false }; return { text: '我在听', partial: false }; }
    if (view === 'observing') { const t = S.observe && S.observe.target ? ('观察 · ' + S.observe.target) : '观察屏幕中…'; return { text: t, partial: true }; }
    if (view === 'thinking') { const t = trimStr((S.phase && S.phase.text) || S.heard || ''); return { text: t ? '\u201c' + t + '\u201d' : '让我想想…', partial: false }; }
    if (view === 'speaking') { const t = S.say && S.say.text ? String(S.say.text) : ''; return { text: t || '…', partial: false }; }
    return { text: '', partial: false };
  }
  function actingHeight(rows) { return 71 + rows * 20 + Math.max(0, rows - 1) * 6; }

  /* ================= 形态与几何（同一壳体） ================= */
  function defaultEye() { const d = primaryDisplay(); return { x: Math.round(d.x + d.w - 246), y: Math.round(d.y + d.h - 269) }; }
  function loadState() {
    try { const p = JSON.parse(fs.readFileSync(F.UI, 'utf8')); if (p && typeof p === 'object') {
      if (p.form === 'island' || p.form === 'eye') form = p.form;
      if (p.eye && Number.isFinite(p.eye.x) && Number.isFinite(p.eye.y)) eye = { x: p.eye.x, y: p.eye.y };
      if (p.pos && ['top', 'right', 'free'].includes(p.pos.dock)) { if (p.pos.dock === 'free' && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y)) pos = { dock: 'free', x: p.pos.x, y: p.pos.y }; else if (p.pos.dock === 'right' && Number.isFinite(p.pos.y)) pos = { dock: 'right', y: p.pos.y }; else pos = { dock: 'top' }; }
      else if (p.dock && ['top', 'right', 'free'].includes(p.dock)) { pos = p.dock === 'free' ? { dock: 'free', x: p.x || 600, y: p.y || 300 } : p.dock === 'right' ? { dock: 'right', y: p.y || 300 } : { dock: 'top' }; }
    } } catch (e) {}
    if (!eye) eye = defaultEye();
    { const U = desktopUnion(); eye = { x: Math.round(clamp(eye.x, U.x, Math.max(U.x, U.right - EYE))), y: Math.round(clamp(eye.y, U.y, Math.max(U.y, U.bottom - EYE))) }; }
    if ((pos.dock === 'top' || pos.dock === 'right') && (pos.displayId === undefined || !displayById(pos.displayId))) pos.displayId = primaryDisplay().id;
  }
  function saveState() { if (demo) return; try { fs.writeFileSync(F.UI, JSON.stringify({ form, eye, pos }), 'utf8'); } catch (e) {} }
  function isVopen() { const hov = hoverIsland || dragging || pinned; return form === 'island' && pos.dock === 'right' && hov; }
  function isCollapsedRight() { return form === 'island' && pos.dock === 'right' && !(hoverIsland || dragging || pinned); }
  function targetGeometry() {
    const U = desktopUnion();
    if (form === 'eye') { const e = eye || defaultEye(); return { x: Math.round(clamp(e.x, U.x, Math.max(U.x, U.right - EYE))), y: Math.round(clamp(e.y, U.y, Math.max(U.y, U.bottom - EYE))), w: EYE, h: EYE }; }
    const view = lastView || 'offline'; const rows = Math.min(4, stepsOf().length);
    const collapsed = isCollapsedRight(); const hov = hoverIsland || dragging || pinned;
    const dockDisplay = pos.dock === 'top' || pos.dock === 'right' ? (displayById(pos.displayId) || primaryDisplay()) : primaryDisplay();
    if (collapsed) { const h = view === 'acting' ? (59 + 9 * Math.max(1, rows)) : 84; return { x: dockDisplay.x + dockDisplay.w - 14 - 56, y: Math.round(clamp(pos.y - h / 2, dockDisplay.y + 6, dockDisplay.y + dockDisplay.h - h - 6)), w: 56, h }; }
    let w = BASE_W[view] || 174; let h = view === 'acting' ? actingHeight(rows) : (BASE_H[view] || 56);
    if (view !== 'acting' && hov) w += 124;
    if (pos.dock === 'free') return { x: Math.round(clamp(pos.x, U.x, Math.max(U.x, U.right - w))), y: Math.round(clamp(pos.y, U.y, Math.max(U.y, U.bottom - h))), w, h };
    if (pos.dock === 'right') return { x: dockDisplay.x + dockDisplay.w - 14 - w, y: Math.round(clamp(pos.y - h / 2, dockDisplay.y + 6, dockDisplay.y + dockDisplay.h - h - 6)), w, h };
    return { x: dockDisplay.x + Math.round((dockDisplay.w - w) / 2), y: dockDisplay.y + 8, w, h };
  }
  function applyGeometry() {
    islandPos.dataset.dock = pos.dock;
    geom = targetGeometry();
    updateScreenPreview();
    if (lastWave) {
      const wd = displayAt(geom.x + geom.w / 2, geom.y + geom.h / 2, form === 'island' ? pos.displayId : undefined);
      wave._gx = wd ? Math.round(wd.x + wd.w / 2) : Math.round(geom.x + geom.w / 2);
      wave._gy = (form === 'island' && pos.dock === 'top') ? (geom.y + geom.h + 10) : (wd ? wd.y + 10 : 10);
    }
    if (!FULLSTAGE) ensureCompactWindow();
    islandPos.style.left = (geom.x - viewOrigin.x) + 'px'; islandPos.style.top = (geom.y - viewOrigin.y) + 'px';
    if (lastWave) {
      wave.style.top = (wave._gy - viewOrigin.y) + 'px'; wave.style.left = (wave._gx - viewOrigin.x) + 'px';
    }
    if (spGeom) { screenPreview.style.left = (spGeom.x - viewOrigin.x) + 'px'; screenPreview.style.top = (spGeom.y - viewOrigin.y) + 'px'; screenPreview.classList.add('on'); } else { screenPreview.classList.remove('on'); }
  }
  function updateSpLabel() {
    try {
      if (!spSwitch) return;
      if (spModeKey && spModeKey.indexOf('cua:') === 0) spSwitch.textContent = ((spCuaTarget && spCuaTarget.fg) ? '窗口' : 'CUA') + (spCuaName ? ' · ' + spCuaName.slice(0, 8) : '');
      else spSwitch.textContent = '屏幕 ' + (spIndex + 1) + '/' + (spSources.length || 1);
    } catch (e) {}
  }
  async function loadScreenSources() {
    if (!ipc || !ipc.invoke) return false;
    try { const r = await ipc.invoke('dd:screen-sources'); if (r && Array.isArray(r.screens) && r.screens.length) { spSources = r.screens; spIndex = Math.max(0, Math.min(r.screens.length - 1, Number(r.current) || 0)); updateSpLabel(); return true; } } catch (e) {}
    return false;
  }
  function stopSpSnapshots() { if (spSnapTimer) { clearInterval(spSnapTimer); spSnapTimer = null; } }
  function spSnapshot() {
    try {
      if (!spVideo || spVideo.hidden || spVideo.readyState < 2 || !spVideo.videoWidth) return;
      const c = spSnapshot.canvas || (spSnapshot.canvas = document.createElement('canvas'));
      const w = 640; const h = Math.max(1, Math.round(w * spVideo.videoHeight / spVideo.videoWidth));
      c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(spVideo, 0, 0, w, h);
      const data = c.toDataURL('image/jpeg', 0.62);
      const cuaNow = spModeKey.indexOf('cua:') === 0 && !!spCuaName;
      if (ipc) ipc.send('dd:screen-snapshot', { data, index: spIndex, cua: cuaNow, name: cuaNow ? spCuaName : ((spSources[spIndex] && spSources[spIndex].name) || '') });
    } catch (e) {}
  }
  function startSpSnapshots() { if (spSnapTimer) return; spSnapTimer = setInterval(spSnapshot, 900); setTimeout(spSnapshot, 150); }
  function stopSpStream() {
    stopSpSnapshots();
    try { if (spStream) { try { spStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); } catch (e) {} spStream = null; } } catch (e) {}
    try { if (spVideo) spVideo.srcObject = null; } catch (e) {}
    try { if (spOn && ipc) ipc.send('dd:screen-stream', false); } catch (e) {}
    spOn = false; spLoading = false; spSeq += 1;
  }
  async function startSpStream() {
    if (!ipc || spLoading) return;
    spLoading = true;
    let src = null, mediaSource = 'desktop';
    if (spModeKey.indexOf('cua:') === 0 && spCuaTarget) {
      try {
        const r = await ipc.invoke('dd:window-source', { windowId: spCuaTarget.windowId || '', appName: spCuaTarget.appName || '' });
        if (r && r.ok && r.id) { src = { id: r.id, name: r.name || spCuaTarget.appName || 'CUA 窗口' }; mediaSource = 'window'; }
        else { try { if (ipc) ipc.send('dd:log', 'cua window-source miss ' + String(spCuaTarget.appName || '') + ' ' + JSON.stringify((r && r.names) || []).slice(0, 200)); } catch (e) {} }
      } catch (e) {}
      if (!src) { spModeKey = 'screen'; spCuaTarget = null; spCuaName = ''; }
    }
    if (!src) {
      if (!spSources.length) { const ok = await loadScreenSources(); if (!ok) { spLoading = false; return; } }
      src = spSources[spIndex]; if (!src || !src.id) { spLoading = false; return; }
      mediaSource = 'desktop';
    }
    stopSpStream();
    const my = ++spSeq; spLoading = true;
    try {
      const sets = mediaSource === 'window'
        ? [
            { audio: false, video: { mandatory: { chromeMediaSource: 'window', chromeMediaSourceId: src.id } } },
            { audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src.id } } }
          ]
        : [{ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src.id, maxWidth: 640, maxHeight: 360, maxFrameRate: 15 } } }];
      let stream = null, lastErr = null;
      for (const cons of sets) { try { stream = await navigator.mediaDevices.getUserMedia(cons); if (stream) break; } catch (e) { lastErr = e; } }
      if (!stream) throw lastErr || new Error('no stream');
      if (my !== spSeq || !spWant) { try { stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); } catch (e) {} spLoading = false; return; }
      spStream = stream;
      if (spVideo) { spVideo.srcObject = stream; spVideo.hidden = false; try { await spVideo.play(); } catch (e) {} }
      if (spImg) spImg.hidden = true;
      spLoading = false; spOn = true; spCuaName = mediaSource === 'window' ? (src.name || '') : ''; startSpSnapshots();
      try { if (ipc) ipc.send('dd:log', 'preview stream ' + mediaSource + ' ' + src.name + (mediaSource === 'desktop' ? (' ' + (spIndex + 1) + '/' + spSources.length) : '')); } catch (e) {}
      updateSpLabel();
      return;
    } catch (e) {
      spLoading = false;
      if (mediaSource === 'window') spCuaFailedKey = spModeKey;
      try { if (ipc) ipc.send('dd:log', 'preview gUM fail ' + mediaSource + ': ' + String((e && e.message) || e)); } catch (x) {}
    }
    if (my !== spSeq || !spWant) return;
    if (mediaSource === 'window') { spCuaFailedKey = spModeKey; spModeKey = 'screen'; spCuaTarget = null; try { startSpStream(); } catch (e) {} return; }
    try { if (ipc) { ipc.send('dd:screen-display', spIndex); ipc.send('dd:screen-stream', true); spOn = true; } } catch (e) {}
  }
  function applyScreenIndex(idx) {
    if (!(idx >= 0 && idx < spSources.length)) return;
    if (idx === spIndex && (spStream || spOn)) { updateSpLabel(); return; }
    spIndex = idx; updateSpLabel();
    if (spWant && spModeKey.indexOf('cua:') !== 0) { stopSpStream(); try { startSpStream(); } catch (e) {} }
  }
  function checkScreenCommand() {
    try {
      const cmd = readJson(F.SELECT, null);
      if (!cmd || typeof cmd.at !== 'number' || cmd.at <= lastScreenCmdAt) return;
      lastScreenCmdAt = cmd.at;
      const idx = Number(cmd.index);
      if (!Number.isFinite(idx)) return;
      if (!spSources.length) { loadScreenSources().then((ok) => { if (ok) applyScreenIndex(Math.round(idx)); }).catch(() => {}); return; }
      applyScreenIndex(Math.round(idx));
    } catch (e) {}
  }
  function updateScreenPreview() {
    try {
      const view = lastView || 'offline';
      const previewOn = S.settings.preview !== false;
      const active = previewOn && !demo && form === 'island' && ['listening', 'thinking', 'observing', 'acting', 'speaking'].includes(view);
      spWant = active;
      if (!active) {
        spGeom = null;
        if (spStream || spOn || spLoading) stopSpStream();
        return;
      }
      const W = 360, H = 226;
      const d = displayAt(geom.x + geom.w / 2, geom.y + geom.h / 2, form === 'island' ? pos.displayId : undefined) || primaryDisplay();
      let x = Math.round(geom.x + geom.w / 2 - W / 2); x = Math.round(clamp(x, d.x + 8, Math.max(d.x + 8, d.x + d.w - W - 8)));
      let y = geom.y + geom.h + 14; if (y + H > d.y + d.h - 8) y = Math.max(d.y + 8, geom.y - H - 14);
      spGeom = { x, y, w: W, h: H };
      const ct = S.cuaTarget;
      let target = null;
      if (ct && (ct.appName || ct.windowId) && (S.takeover || Date.now() - Number(ct.at || 0) < 8000)) target = ct;
      if (!target && S.takeover) {
        const fg = readJson(F.FG, null);
        if (fg && fg.hwnd && fg.title && Date.now() - Number(fg.at || 0) < 4000) target = { at: fg.at, windowId: String(fg.hwnd), appName: String(fg.title), fg: true };
      }
      const cuaKey = target ? ('cua:' + (target.fg ? ('fg' + String(target.windowId || '')) : (String(target.windowId || '') + ':' + String(target.appName || '')))) : '';
      if (cuaKey && cuaKey === spCuaFailedKey) target = null;
      spCuaTarget = target;
      const wantKey = target ? cuaKey : 'screen';
      if (wantKey !== spModeKey) { spModeKey = wantKey; if (spStream || spOn || spLoading) stopSpStream(); }
      spCuaName = target ? (target.appName || '') : '';
      const tgt = spCuaName ? (' · ' + spCuaName) : (S.observe && S.observe.target ? (' · ' + S.observe.target) : '');
      spState.textContent = (S.takeover ? '接管' : (TAG[view] || view)) + tgt;
      updateSpLabel();
      if (!spStream && !spOn && !spLoading) { try { startSpStream(); } catch (e) {} }
    } catch (e) {}
  }
  function morphTo(next, auto) {
    if (next !== 'eye' && next !== 'island') return; if (next === form) { if (next === 'island' && auto) autoOpened = true; return; }
    if (next === 'eye') { autoOpened = false; suppressAuto = true; if (settingsOpen) closeSettings(); }
    else { autoOpened = !!auto; if (!auto) suppressAuto = false; }
    form = next; stage.dataset.form = form; islandPos.dataset.form = form;
    if (form === 'eye') { island.style.height = ''; lastH = null; }
    syncHoverClasses(); render(); applyGeometry();
  }
  function applyAutoLogic(view) {
    if (demo && !demo.auto) return;
    const active = ['listening', 'thinking', 'observing', 'acting', 'speaking'].includes(view);
    if (active) {
      if (autoIdleTimer) { clearTimeout(autoIdleTimer); autoIdleTimer = null; }
      if (form === 'eye' && !suppressAuto) morphTo('island', true);
    } else {
      suppressAuto = false;
      if (form === 'island' && autoOpened && !settingsOpen && !dragging) {
        if (!autoIdleTimer) autoIdleTimer = setTimeout(() => { autoIdleTimer = null; if (form === 'island' && autoOpened && !settingsOpen && !dragging) { const v = viewOf(); if (!['listening', 'thinking', 'observing', 'acting', 'speaking'].includes(v)) morphTo('eye', false); } }, 3400);
      }
    }
  }
  /* ================= 渲染 ================= */
  let lastView = null, lastCap = '', lastStepsSig = '', lastVRail = '', lastArm = null, lastCall = null, lastWave = null, lastH = null;
  const ICON_CHECK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#44ecb9" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.6l5 5L19.6 6.4"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#ff7b7b" stroke-width="2.7" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function render() {
    const view = viewOf();
    { const tagWant = S.takeover ? '接管' : (TAG[view] || view); if (tagText.textContent !== tagWant) tagText.textContent = tagWant; stage.classList.toggle('takeover', !!S.takeover); if (spTip) spTip.hidden = !S.takeover; if (S.takeover !== lastTakeoverSent) { lastTakeoverSent = S.takeover; try { if (ipc) ipc.send('dd:takeover-changed', !!S.takeover); } catch (e) {} } }
    if (view !== lastView) { stage.dataset.view = view; islandPos.dataset.view = view; tagText.textContent = S.takeover ? '接管' : (TAG[view] || view); if (stateIco) stateIco.innerHTML = STATE_ICONS[view] || STATE_ICONS.standby; island.setAttribute('aria-label', 'DeepDive · ' + (form === 'eye' ? '小眼睛' : '灵动岛') + ' · ' + (TAG[view] || view)); lastView = view; lastStepsSig = ''; lastVRail = ''; }
    const cap = captionOf(view);
    if (cap.text !== lastCap) { capEl.textContent = cap.text; lastCap = cap.text; }
    capEl.classList.toggle('is-partial', !!cap.partial);
    const all = stepsOf(); const shown = all.slice(-4);
    if (form === 'eye') { if (island.style.height) island.style.height = ''; lastH = null; }
    else if (isCollapsedRight()) { const hh = view === 'acting' ? (59 + 9 * Math.max(1, shown.length)) : 84; const hs = hh + 'px'; if (island.style.height !== hs) island.style.height = hs; lastH = null; }
    else if (view === 'acting') { const h = actingHeight(shown.length); if (h !== lastH) { island.style.height = h + 'px'; lastH = h; } }
    else { if (island.style.height) island.style.height = ''; lastH = null; }
    if (form === 'island' && view === 'acting') {
      const sig = JSON.stringify(shown) + '|' + all.length;
      if (sig !== lastStepsSig) { lastStepsSig = sig; stepsEl.innerHTML = shown.map((s) => { const ic = s.state === 'running' ? '<span class="spinner"></span>' : s.state === 'done' ? ICON_CHECK : s.state === 'fail' ? ICON_X : '<span class="pd"></span>'; return '<div class="step" data-s="' + s.state + '"><span class="sic">' + ic + '</span><span class="stxt">' + esc(s.text) + '</span></div>'; }).join('');
        let settled = 0; for (const s of all) { if (s.state === 'done' || s.state === 'fail') settled++; }
        stepCount.textContent = settled + '/' + all.length; railFill.style.width = (all.length ? Math.round(settled / all.length * 100) : 0) + '%'; }
    } else { if (stepCount.textContent) stepCount.textContent = ''; lastStepsSig = ''; }
    if (form === 'island' && pos.dock === 'right') { const vr = view === 'acting' ? 'a:' + JSON.stringify(all.slice(-4).map((s) => s.state)) : 'd:' + view; if (vr !== lastVRail) { lastVRail = vr; vRail.innerHTML = view === 'acting' ? all.slice(-4).map((s) => '<i class="v-step" data-s="' + s.state + '"></i>').join('') : '<i class="v-dot"></i><i class="v-dot"></i><i class="v-dot"></i>'; } }
    const armed = isArmed(), call = isCall();
    if (armed !== lastArm) { lastArm = armed; const b = controls.querySelector('[data-act="arm"]'); b.classList.toggle('on', armed); const t = armed ? '断开接入' : '接入会话'; b.title = t; b.setAttribute('aria-label', t); }
    if (call !== lastCall) { lastCall = call; const b = controls.querySelector('[data-act="call"]'); b.classList.toggle('on', call); const t = call ? '挂断' : '接通'; b.title = t; b.setAttribute('aria-label', t); }
    const wantWave = ['listening', 'thinking', 'observing', 'acting', 'speaking'].includes(view) || (demo && demo.wave === true);
    if (wantWave !== lastWave) { lastWave = wantWave; wave.classList.toggle('on', wantWave); }
    syncHoverClasses(); applyGeometry();
    applyAutoLogic(view);
  }
  /* ================= 麦克风电平 / 声音纹路 / 瞳孔 ================= */
  let micTarget = 0, micSmooth = 0, lastLvlTs = -1, lastLevelRead = 0;
  function readLevel() { if (demo) return; let s; try { s = fs.readFileSync(F.LVL, 'utf8'); } catch (e) { return; } const p = s.trim().split(/\s+/); const ts = Number(p[0]); if (!(ts > lastLvlTs)) return; lastLvlTs = ts; const rms = Number(p[1]) || 0; micTarget = Math.pow(clamp((rms - 0.008) / 0.11, 0, 1), 0.7); }
  function voiceEnv(t) { const a = Math.abs(Math.sin(t * 9.4 + 0.55 * Math.sin(t * 2.1))); const b = 0.62 + 0.38 * Math.sin(t * 1.7 + 0.4); const c = 0.75 + 0.25 * Math.sin(t * 23.0); return clamp(0.14 + 0.72 * Math.pow(a, 1.5) * b * c, 0, 1); }
  function demoListenEnv(t) { return clamp(0.12 + 0.62 * Math.pow(Math.abs(Math.sin(t * 6.1 + 0.5 * Math.sin(t * 1.3))), 1.3) * (0.55 + 0.45 * Math.sin(t * 2.3 + 0.8)), 0, 1); }
  const N_BARS = 45, MID = 22, RAD = 23; const radial = new Float32Array(RAD), cur = new Float32Array(RAD); let lastSample = 0;
  const PAL = { listening: { c: [196, 246, 255], e: [64, 170, 255], glow: 'rgba(86,214,255,.85)' }, thinking: { c: [255, 238, 208], e: [255, 166, 74], glow: 'rgba(255,176,92,.75)' }, observing: { c: [240, 250, 255], e: [112, 200, 255], glow: 'rgba(140,210,255,.82)' }, acting: { c: [238, 226, 255], e: [150, 122, 255], glow: 'rgba(170,142,255,.8)' }, speaking: { c: [220, 255, 242], e: [40, 222, 168], glow: 'rgba(68,232,182,.8)' }, standby: { c: [210, 224, 245], e: [150, 180, 220], glow: 'rgba(160,186,230,.5)' } };
  function mix(a, b, t) { return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)]; }
  let rafLast = 0;
  function frame(now) {
    const t = now / 1000; const dt = Math.min(0.1, Math.max(0.001, t - rafLast)); rafLast = t; const view = lastView || 'offline';
    if (now - lastLevelRead > 120) { lastLevelRead = now; readLevel(); }
    if (view === 'listening') { if (demo) micTarget = demoListenEnv(t); else if (Date.now() - lastLvlTs * 1000 > 500) micTarget *= 0.86; micSmooth += (micTarget - micSmooth) * Math.min(1, dt * 16); } else micSmooth += (0 - micSmooth) * Math.min(1, dt * 12);
    if (view === 'listening') island.style.setProperty('--lvl', clamp(micSmooth, 0, 1).toFixed(3));
    else if (view === 'speaking') island.style.setProperty('--lvl', voiceEnv(t).toFixed(3));
    else if (island.style.getPropertyValue('--lvl')) island.style.removeProperty('--lvl');
    if (form === 'eye' && lastView) {
      const r = island.getBoundingClientRect(); const cx = r.left + r.width * 0.5, cy = r.top + r.height * 0.52;
      let dx = (cursor.x - cx) / 70, dy = (cursor.y - cy) / 70; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      island.style.setProperty('--px', clamp(dx, -1, 1).toFixed(3)); island.style.setProperty('--py', clamp(dy, -1, 1).toFixed(3));
    }
    if (now - lastSample > 60) { lastSample = now; let env = 0; if (view === 'listening') env = micSmooth; else if (view === 'speaking') env = voiceEnv(t); else if (view === 'thinking') env = 0.20 + 0.10 * Math.sin(t * 2.2) + 0.05 * Math.sin(t * 3.7 + 1); else if (view === 'observing') env = 0.20 + 0.07 * Math.sin(t * 1.9) + 0.05 * Math.sin(t * 4.7); else if (view === 'acting') env = 0.22 + 0.08 * Math.sin(t * 1.6) + 0.05 * Math.sin(t * 4.3); else if (view === 'standby') env = 0.06 + 0.03 * Math.sin(t * 1.4); for (let k = RAD - 1; k >= 1; k--) radial[k] = radial[k - 1]; radial[0] = clamp(env, 0, 1); }
    for (let k = 0; k < RAD; k++) cur[k] += (radial[k] - cur[k]) * Math.min(1, dt * 15);
    if (lastWave) drawWave(view, t);
    requestAnimationFrame(frame);
  }
  function drawWave(view, t) {
    const pal = PAL[view] || PAL.standby; wctx.clearRect(0, 0, 240, 32);
    for (let i = 0; i < N_BARS; i++) { const k = Math.abs(i - MID); let v = cur[Math.min(k, RAD - 1)]; if (demo === null && view === 'listening' && !S.call) v = 0; const h = 2.6 + v * 26.5; const x = 7 + i * (226 / (N_BARS - 1)); const w = 2.45; const c = mix(pal.c, pal.e, clamp(k / 15, 0, 1)); wctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (0.5 + 0.5 * (1 - clamp(k / 17, 0, 1))).toFixed(3) + ')'; wctx.shadowColor = pal.glow; wctx.shadowBlur = 3 + 9 * v; wctx.beginPath(); if (wctx.roundRect) wctx.roundRect(x - w / 2, 16 - h / 2, w, h, 1.25); else wctx.rect(x - w / 2, 16 - h / 2, w, h); wctx.fill(); }
    wctx.shadowBlur = 0;
  }
  requestAnimationFrame(frame);

  /* ================= 光标命中 / 拖拽（眼睛可拖可点；岛可拖可吸附） ================= */
  function syncHoverClasses() {
    const hov = hoverIsland || dragging || pinned;
    islandPos.classList.toggle('is-hover', hov);
    islandPos.classList.toggle('is-vopen', isVopen());
    refreshInteractive();
  }
  function refreshInteractive() { /* 紧凑窗只覆盖浮层本身，直接接收局部鼠标事件；不再全局读光标或切换穿透 */ }
  function handleCursor(x, y) {
    if (dragging) return; cursor.x = x; cursor.y = y;
    let el = null; try { el = document.elementFromPoint(x, y); } catch (e) {}
    const oi = !!(el && el.closest && el.closest('.island'));
    const op = !!(el && el.closest && el.closest('.popover'));
    if (oi !== hoverIsland || op !== overPop) { hoverIsland = oi; overPop = op; syncHoverClasses(); applyGeometry(); }
  }
  window.addEventListener('mousemove', (e) => { handleCursor(e.clientX, e.clientY); });
  window.addEventListener('mouseleave', () => { if (dragging) return; if (hoverIsland || overPop) { hoverIsland = false; overPop = false; syncHoverClasses(); applyGeometry(); } });
  island.addEventListener('pointerleave', () => { if (dragging || pinned) return; if (hoverIsland) { hoverIsland = false; overPop = false; syncHoverClasses(); applyGeometry(); } });
  if (spSwitch) spSwitch.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); if (spModeKey.indexOf('cua:') === 0) return; if (spSources.length < 2) return; spIndex = (spIndex + 1) % spSources.length; updateSpLabel(); if (spWant) { stopSpStream(); try { startSpStream(); } catch (x) {} } });
  if (spClose) spClose.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); try { savePatch({ preview: false }); const cb = $('fScreenPreview'); if (cb) cb.checked = false; render(); } catch (x) {} });

  let dragS = null;
  island.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; if (e.target && e.target.closest && e.target.closest('button,select,input,textarea,.popover')) return;
    dragS = { id: e.pointerId, px: e.screenX, py: e.screenY, left: geom.x, top: geom.y, w: geom.w, h: geom.h, moved: false, kind: form };
    try { island.setPointerCapture(e.pointerId); } catch (x) {} e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragS || e.pointerId !== dragS.id) return; const dx = e.screenX - dragS.px, dy = e.screenY - dragS.py;
    if (!dragS.moved) { if (Math.hypot(dx, dy) < 4) return; dragS.moved = true; dragging = true; islandPos.classList.add('is-dragging'); if (settingsOpen) closeSettings(); }
    if (dragS.kind === 'eye') { const U = desktopUnion(); eye = { x: Math.round(clamp(dragS.left + dx, U.x, U.right - EYE)), y: Math.round(clamp(dragS.top + dy, U.y, U.bottom - EYE)) }; applyGeometry(); }
    else { const U = desktopUnion(); pos = { dock: 'free', x: Math.round(clamp(dragS.left + dx, U.x + 4, U.right - dragS.w - 4)), y: Math.round(clamp(dragS.top + dy, U.y + 4, U.bottom - dragS.h - 4)) }; syncHoverClasses(); applyGeometry(); }
  });
  window.addEventListener('pointerup', endDrag); window.addEventListener('pointercancel', endDrag);
  function endDrag(e) {
    if (!dragS) return; if (e && e.pointerId !== dragS.id) return; const d = dragS; dragS = null; try { island.releasePointerCapture(d.id); } catch (x) {}
    islandPos.classList.remove('is-dragging');
    if (!d.moved) { if (d.kind === 'eye') morphTo('island', false); return; }
    dragging = false;
    if (d.kind === 'eye') { eye = clampEyeToDisplay(eye); saveState(); applyGeometry(); syncHoverClasses(); return; }
    const r = { left: geom.x, top: geom.y, right: geom.x + geom.w }; const cx = r.left + geom.w / 2, cy = r.top + geom.h / 2; const dsp = displayAt(cx, cy);
    if (r.top < dsp.y + 48 && cx > dsp.x + dsp.w * 0.18 && cx < dsp.x + dsp.w * 0.82) pos = { dock: 'top', displayId: dsp.id };
    else if ((dsp.x + dsp.w) - r.right < 48) pos = { dock: 'right', displayId: dsp.id, y: Math.round(clamp(cy, dsp.y + 70, dsp.y + dsp.h - 70)) };
    else pos = { dock: 'free', x: Math.round(r.left), y: Math.round(r.top) };
    hoverIsland = true; saveState(); syncHoverClasses(); applyGeometry(); render();
  }
  controls.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-act]'); if (!b) return; e.stopPropagation(); e.preventDefault(); const act = b.dataset.act;
    if (act === 'arm') toggleArm(); else if (act === 'call') toggleCall(); else if (act === 'eye') morphTo('eye', false); else if (act === 'settings') { if (settingsOpen) closeSettings(); else openSettings(); }
  });
  /* ================= 设置面板 ================= */
  const VOICES = [
    ['zh-CN-XiaoxiaoNeural', '晓晓 · 温暖自然（推荐）'], ['zh-CN-XiaoyiNeural', '晓伊 · 活泼'], ['zh-CN-YunxiNeural', '云希 · 阳光少年'], ['zh-CN-YunyangNeural', '云扬 · 播音'], ['zh-CN-YunjianNeural', '云健 · 浑厚'], ['zh-CN-YunxiaNeural', '云夏 · 清朗少年'],
    ['zh-CN-liaoning-XiaobeiNeural', '晓北 · 东北幽默'], ['zh-CN-shaanxi-XiaoniNeural', '晓妮 · 陕西明亮'], ['zh-TW-HsiaoChenNeural', '晓臻 · 台湾温柔'], ['zh-TW-HsiaoYuNeural', '晓雨 · 台湾亲切'], ['zh-TW-YunJheNeural', '云哲 · 台湾男声'], ['zh-HK-HiuGaaiNeural', '晓佳 · 粤语'], ['zh-HK-HiuMaanNeural', '晓曼 · 粤语'], ['zh-HK-WanLungNeural', '云龙 · 粤语男声'],
    ['en-US-AvaMultilingualNeural', '艾娃 · 多语种女声'], ['en-US-EmmaMultilingualNeural', '艾玛 · 多语种女声'], ['en-US-AndrewMultilingualNeural', '安德鲁 · 多语种男声'], ['en-US-BrianMultilingualNeural', '布莱恩 · 多语种男声']
  ];
  let saveTimer = null, savedTimer = null, pendingPatch = {};
  function queuePatch(patch, delay) { if (demo) { flashSaved(); return; } Object.assign(pendingPatch, patch); clearTimeout(saveTimer); saveTimer = setTimeout(() => { const p = pendingPatch; pendingPatch = {}; savePatch(p); }, delay || 220); }
  function sensLabel(v) { return (v < 35 ? '保守' : v < 65 ? '标准' : '灵敏') + ' ' + Math.round(v); }
  function setRangeFill(el) { const min = Number(el.min), max = Number(el.max); el.style.setProperty('--p', Math.round((Number(el.value) - min) / (max - min) * 100) + '%'); }
  function flashSaved() { const el = $('fSaved'); el.classList.add('show'); clearTimeout(savedTimer); savedTimer = setTimeout(() => el.classList.remove('show'), 1500); }
  function populate() {
    const s = curSettings(); const vs = $('fVoice'); vs.innerHTML = VOICES.map((v) => '<option value="' + v[0] + '">' + esc(v[1]) + '</option>').join('') + (VOICES.some((v) => v[0] === s.voice) ? '' : '<option value="' + esc(s.voice) + '">' + esc(s.voice) + '</option>'); vs.value = s.voice || DEF.voice;
    const rate = parseInt(String(s.rate || '+15%').replace('%', ''), 10) || 0; $('fRate').value = clamp(rate, -20, 40); $('oRate').textContent = (rate > 0 ? '+' : '') + rate + '%';
    const vol = clamp(Math.round((Number(s.volume) || 0.3) * 100), 10, 100); $('fVol').value = vol; $('oVol').textContent = vol + '%';
    $('fSnap').checked = s.snap !== false; $('fWake').checked = s.wakeWord !== false; $('fWakeWords').value = (Array.isArray(s.wakeWords) && s.wakeWords.length ? s.wakeWords : DEF.wakeWords).join('，');
    const thr = clamp(Number(s.threshold) || 0.45, 0.30, 0.60); $('fThr').value = thr; $('oThr').textContent = thr.toFixed(2);
    const sens = clamp(Math.round(Number(s.sensitivity === undefined ? 50 : s.sensitivity)), 0, 100); $('fSens').value = sens; $('oSens').textContent = sensLabel(sens);
    $('fMusic').checked = s.musicFilter !== false; $('fRealtime').checked = s.realtime !== false; $('fScreenPreview').checked = s.preview !== false;
    ['fRate', 'fVol', 'fThr', 'fSens'].forEach((id) => setRangeFill($(id)));
  }
  function savePatch(patch) { if (demo) { flashSaved(); return; } const s = curSettings(); Object.assign(s, patch); if (!Array.isArray(s.wakeWords) || !s.wakeWords.length) s.wakeWords = DEF.wakeWords.slice(); try { fs.writeFileSync(F.SET, JSON.stringify(s, null, 2), 'utf8'); } catch (e) { logErr(e); } if ('threshold' in patch) { try { const vp = JSON.parse(fs.readFileSync(VPF, 'utf8')); vp.threshold = Number(patch.threshold); fs.writeFileSync(VPF, JSON.stringify(vp), 'utf8'); } catch (e) {} } if ('wakeWord' in patch && s.wakeWord === false) rm(F.WAKE); if ('wakeWord' in patch && s.wakeWord !== false && !exists(F.CALL)) { try { fs.writeFileSync(F.WAKE, '1', 'utf8'); } catch (e) {} } S.settings = s; flashSaved(); }
  function placePopover() {
    if (!settingsOpen) return; const r = geom; const pw = pop.offsetWidth || 1040; const ph = pop.offsetHeight || 560;
    const dsp = displayAt(r.x + r.w / 2, r.y + r.h / 2, form === 'island' ? pos.displayId : undefined);
    const m = 12; const minL = dsp.wx + m, maxL = Math.max(minL, dsp.wx + dsp.ww - pw - m);
    let left = clamp(r.x + r.w / 2 - pw / 2, minL, maxL); let top = r.y + r.h + 12;
    if (top + ph > dsp.wy + dsp.wh - m) top = r.y - 12 - ph;
    top = clamp(top, dsp.wy + m, Math.max(dsp.wy + m, dsp.wy + dsp.wh - ph - m));
    popGeom = { x: Math.round(left), y: Math.round(top), w: pw, h: ph };
    if (!FULLSTAGE) ensureCompactWindow();
    pop.style.left = Math.round(popGeom.x - viewOrigin.x) + 'px'; pop.style.top = Math.round(popGeom.y - viewOrigin.y) + 'px';
    const gear = controls.querySelector('[data-act="settings"]'); const gr = gear ? gear.getBoundingClientRect() : null; const ox = gr && gr.width ? ((gr.left + viewOrigin.x) + gr.width / 2 - left) : pw / 2; pop.style.setProperty('--ox', Math.round(clamp(ox, 28, pw - 28)) + 'px');
  }
  function openSettings() { if (settingsOpen) return; if (form === 'eye') morphTo('island', false); settingsOpen = true; pinned = true; populate(); try { refreshTrainStatus(); loadDevices(); } catch (e) {} pop.hidden = false; placePopover(); controls.querySelector('[data-act="settings"]').classList.add('on'); requestAnimationFrame(() => { pop.classList.add('on'); placePopover(); }); syncHoverClasses(); applyGeometry(); }
  function closeSettings() { if (!settingsOpen) return; settingsOpen = false; pinned = false; pop.classList.remove('on'); controls.querySelector('[data-act="settings"]').classList.remove('on'); setTimeout(() => { if (!settingsOpen) { pop.hidden = true; popGeom = null; applyGeometry(); } }, 260); syncHoverClasses(); applyGeometry(); }
  $('popClose').addEventListener('click', (e) => { e.stopPropagation(); closeSettings(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && settingsOpen) closeSettings(); });
  window.addEventListener('resize', () => { if (settingsOpen) placePopover(); if (!demo) applyGeometry(); });
  $('fVoice').addEventListener('change', (e) => savePatch({ voice: e.target.value }));
  $('fRate').addEventListener('input', (e) => { const v = Number(e.target.value); $('oRate').textContent = (v > 0 ? '+' : '') + v + '%'; setRangeFill(e.target); queuePatch({ rate: (v > 0 ? '+' : '') + v + '%' }, 180); });
  $('fVol').addEventListener('input', (e) => { const v = Number(e.target.value); $('oVol').textContent = v + '%'; setRangeFill(e.target); queuePatch({ volume: (v / 100).toFixed(2) }, 180); });
  $('fThr').addEventListener('input', (e) => { const v = Number(Number(e.target.value).toFixed(2)); $('oThr').textContent = v.toFixed(2); setRangeFill(e.target); queuePatch({ threshold: v }, 180); });
  $('fSens').addEventListener('input', (e) => { const v = Number(e.target.value); $('oSens').textContent = sensLabel(v); setRangeFill(e.target); queuePatch({ sensitivity: v }, 160); });
  $('fMusic').addEventListener('change', (e) => savePatch({ musicFilter: e.target.checked })); $('fScreenPreview').addEventListener('change', (e) => { savePatch({ preview: e.target.checked }); try { render(); } catch (x) {} });
  $('fRealtime').addEventListener('change', (e) => savePatch({ realtime: e.target.checked }));
  $('fSnap').addEventListener('change', (e) => savePatch({ snap: e.target.checked })); $('fWake').addEventListener('change', (e) => savePatch({ wakeWord: e.target.checked }));
  $('fWakeWords').addEventListener('change', (e) => { const arr = String(e.target.value).split(/[,，、;；\s]+/).map((x) => x.trim()).filter(Boolean).slice(0, 12); const words = arr.length ? arr : DEF.wakeWords.slice(); e.target.value = words.join('，'); savePatch({ wakeWords: words }); });
  $('fPreview').addEventListener('click', () => { const text = '你好，我是这个声音。合不合耳？'; if (demo) { demo.view = 'speaking'; demo.say = text; demo.caption = null; lastView = null; render(); return; } closeSettings(); talkQueue = [text]; pumpSpeak(); pollNow(); });


  /* ================= 录制声纹 / 录制响指 / 设备与摄像头权限 ================= */
  let trainBusy = false, deviceCache = { inputs: [], cameras: [] };
  function runTool(script, args, timeoutMs) { return new Promise((resolve) => { let p; try { p = spawn('python', [path.join(TOOL, script)].concat(args || []), { cwd: TOOL, windowsHide: true, env: CHILD_ENV }); } catch (e) { resolve({ ok: false, error: String(e) }); return; } let out = '', done = false; const fin = (v) => { if (done) return; done = true; clearTimeout(tm); resolve(v); }; const tm = setTimeout(() => { try { p.kill(); } catch (e) {} fin({ ok: false, error: '超时' }); }, timeoutMs || 15000); p.stdout.on('data', (d) => { out += String(d); }); p.on('error', (e) => fin({ ok: false, error: String(e) })); p.on('close', () => { let j = null; const lines = out.trim().split(/\r?\n/); for (let i = lines.length - 1; i >= 0; i--) { try { j = JSON.parse(lines[i]); break; } catch (e) {} } fin(j || { ok: false, error: out.slice(-100) || '无输出' }); }); }); }
  function refreshTrainStatus() {
    const vp = readJson(VPF) || { speakers: [] }; const names = (vp.speakers || []).map((x) => x.name); const own = names[0] || '';
    const vps = $('vpStatus'); if (vps) { vps.textContent = own ? ('已录入 · ' + own) : '未录入'; vps.classList.toggle('ok', !!own); }
    const pr = readJson(path.join(RT, 'snap_profile.json')); const sp = $('snapStatus'); if (sp) { sp.textContent = pr ? ('已录制 · 峰值 ' + Number(pr.samplePeak || 0).toFixed(2)) : '未录制'; sp.classList.toggle('ok', !!pr); }
    const s = curSettings(); const cam = s.camera === true; if ($('fCam')) { $('fCam').checked = cam; $('fCamDev').disabled = !cam; $('camPreviewBtn').disabled = !cam; if (!cam) { $('camPreviewWrap').hidden = true; $('camHint').textContent = ''; } else if (!$('camHint').textContent) $('camHint').textContent = ''; }
  }
  function fillCameras() { const sel = $('fCamDev'); if (!sel) return; const s = curSettings(); const cams = deviceCache.cameras || []; sel.innerHTML = '<option value="0">默认摄像头</option>' + cams.map((n, i) => '<option value="' + (i + 1) + '">' + esc(n) + '</option>').join(''); const ci = Number(s.cameraDevice || 0); sel.value = String(ci >= 0 && ci <= cams.length ? ci : 0); }
  async function loadDevices() {
    if (!deviceCache.inputs.length) { const r = await runTool('voice_train.py', ['devices'], 8000); if (r && r.ok && Array.isArray(r.inputs)) { deviceCache.inputs = r.inputs; const sel = $('fMic'); const s = curSettings(); sel.innerHTML = '<option value="">跟随系统</option>' + r.inputs.map((d) => '<option value="' + d.index + '">' + esc(d.name) + (d.default ? '（系统默认）' : '') + '</option>').join(''); const cur = (s.inputDevice === undefined || s.inputDevice === null) ? '' : String(s.inputDevice); sel.value = cur; if (sel.value !== cur) sel.value = ''; } }
    try { const p = spawn('powershell', ['-NoProfile', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPClass -eq 'Camera' -or $_.PNPClass -eq 'Image' } | Select-Object -ExpandProperty FriendlyName"], { windowsHide: true }); let o = ''; p.stdout.on('data', (d) => { o += String(d); }); p.on('close', () => { deviceCache.cameras = o.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 6); fillCameras(); }); p.on('error', () => {}); } catch (e) {}
  }
  function animBar(id, ms) { const el = $(id); if (!el) return; el.style.transition = 'none'; el.style.width = '0%'; requestAnimationFrame(() => { el.style.transition = 'width ' + ms + 'ms linear'; el.style.width = '100%'; }); }
  function micArg() { const s = curSettings(); return (s.inputDevice === undefined || s.inputDevice === null || s.inputDevice === '') ? '-1' : String(s.inputDevice); }
  function hookTrain() {
    if (!$('btnEnroll')) return;
    $('btnEnroll').addEventListener('click', async () => {
      if (trainBusy) return; trainBusy = true; const name = ((readJson(VPF, { speakers: [] }).speakers || [])[0] || {}).name || '本人';
      $('enrollBox').hidden = false; $('btnEnroll').disabled = true; $('enrollHint').textContent = '请用平常音量说 5 秒，例如：我是 DeepDive 的主人。'; animBar('enrollBar', 5000);
      try {
        try { fs.writeFileSync(P('pause.flag'), '1', 'utf8'); } catch (e) {}
        const r = await runTool('voice_train.py', ['enroll', '--seconds', '5', '--device', micArg()], 14000);
        if (!r || !r.ok) { $('enrollHint').textContent = '没听到声音，检查麦克风后再试一次。'; }
        else { $('enrollHint').textContent = '正在提取声纹…'; const rr = await new Promise((res) => { let p; try { p = spawn(process.execPath, [path.join(TOOL, 'enroll.js'), 'add', name, r.wav], { cwd: TOOL, windowsHide: true, env: Object.assign({}, CHILD_ENV, { ELECTRON_RUN_AS_NODE: '1' }) }); } catch (e) { res(false); return; } p.on('error', () => res(false)); p.on('exit', (c) => res(c === 0)); }); if (rr) { $('enrollHint').textContent = '声纹已录入并保存 ✓'; refreshTrainStatus(); } else $('enrollHint').textContent = '声纹提取失败，再试一次。'; }
      } catch (e) { $('enrollHint').textContent = '录制失败'; }
      finally { rm(P('pause.flag')); $('btnEnroll').disabled = false; trainBusy = false; setTimeout(() => { if (!trainBusy && $('enrollBox')) $('enrollBox').hidden = true; }, 2400); }
    });
    $('btnSnap').addEventListener('click', async () => {
      if (trainBusy) return; trainBusy = true; $('snapBox').hidden = false; $('btnSnap').disabled = true; $('snapHint').textContent = '对着麦克风清脆地打 1–3 个响指…'; animBar('snapBar', 3000);
      try {
        try { fs.writeFileSync(P('pause.flag'), '1', 'utf8'); } catch (e) {}
        const r = await runTool('voice_train.py', ['snap', '--seconds', '3', '--device', micArg()], 10000);
        if (r && r.ok) { $('snapHint').textContent = '响指已录制，已按您的麦克风校准 ✓'; savePatch({ snap: true }); $('fSnap').checked = true; refreshTrainStatus(); } else $('snapHint').textContent = '没听清响指，靠近麦克风、清脆一点再试。';
      } catch (e) { $('snapHint').textContent = '录制失败'; }
      finally { rm(P('pause.flag')); $('btnSnap').disabled = false; trainBusy = false; setTimeout(() => { if (!trainBusy && $('snapBox')) $('snapBox').hidden = true; }, 2400); }
    });
    $('fMic').addEventListener('change', (e) => { const v = e.target.value; const d = (deviceCache.inputs || []).find((x) => String(x.index) === v); savePatch({ inputDevice: v === '' ? '' : Number(v), inputDeviceName: d ? d.name : '' }); try { if (ipc) ipc.send('dd:restart-ear'); } catch (x) {} });
    $('fCam').addEventListener('change', (e) => { savePatch({ camera: e.target.checked }); refreshTrainStatus(); });
    $('fCamDev').addEventListener('change', (e) => savePatch({ cameraDevice: Number(e.target.value) || 0 }));
    $('camPreviewBtn').addEventListener('click', async () => { if (curSettings().camera !== true) { $('camHint').textContent = '先开摄像头权限'; return; } $('camHint').textContent = '打开中…'; const idx = Number(curSettings().cameraDevice || 0); const out = path.join(RT, 'preview_cam.jpg'); const r = await runTool('camcap.py', ['--index', String(idx), '--out', out, '--width', '640'], 8000); if (r && r.ok) { $('camPreview').src = 'file:///' + out.replace(/\\/g, '/') + '?t=' + Date.now(); $('camPreviewWrap').hidden = false; $('camHint').textContent = r.width + '×' + r.height + ' · ' + r.ts; } else { $('camHint').textContent = r && r.code === 'camera-off' ? '摄像头权限已关闭' : '打不开摄像头'; } });
  }
  hookTrain();

  /* ================= 预览 / 自检接口 ================= */
  const DEMO_DEF = {
    standby: { armed: true, call: false, wake: true }, offline: { armed: false, call: false, wake: false },
    listening: { armed: true, call: true, wake: false, partial: '帮我看一下屏幕上开着哪些窗口' },
    thinking: { armed: true, call: true, wake: false, heard: '帮我看一下屏幕上开着哪些窗口' },
    acting: { armed: true, call: true, wake: false, steps: [{ text: '看屏幕', state: 'done' }, { text: '点击「搜索」', state: 'done' }, { text: '输入文字：明天天气', state: 'running' }, { text: '读取结果', state: 'pending' }] },
    speaking: { armed: true, call: true, wake: false, say: '明天多云转晴，最高气温十二度，出门不用带伞。' }
  };
  function setDemo(spec) {
    spec = spec || {}; const view = spec.view || 'standby'; const fm = spec.form === 'island' ? 'island' : 'eye';
    demo = Object.assign({ auto: false, form: fm, view: view }, JSON.parse(JSON.stringify(DEMO_DEF[view] || DEMO_DEF.standby)), spec, { view: view });
    form = fm; autoOpened = false; settingsOpen = false; pinned = false; pop.hidden = true; pop.classList.remove('on'); dragging = false; islandPos.classList.remove('is-dragging');
    if (!eye) eye = defaultEye();
    if (spec.dock) { if (spec.dock === 'right') pos = { dock: 'right', y: Number(spec.y) || 320 }; else if (spec.dock === 'free') pos = { dock: 'free', x: Number(spec.x) || 400, y: Number(spec.y) || 200 }; else pos = { dock: 'top' }; }
    hoverIsland = !!spec.hover; overPop = false;
    lastView = null; lastCap = null; lastStepsSig = ''; lastH = null; lastWave = null; lastArm = null; lastCall = null;
    stage.dataset.form = form; islandPos.dataset.form = form;
    render(); syncHoverClasses(); applyGeometry();
  }
  window.__dd = {
    setDemo: setDemo, morphTo: (f) => morphTo(f, false), setForm: (f) => { if (demo) { demo.form = f; } morphTo(f, false); },
    simulateActivity: (v) => { if (!demo) demo = { auto: true, form: form }; demo.auto = true; suppressAuto = false; demo.view = v; Object.assign(demo, JSON.parse(JSON.stringify(DEMO_DEF[v] || DEMO_DEF.standby)), { view: v }); lastView = null; render(); },
    openSettings: openSettings, closeSettings: closeSettings,
    state: () => ({ form: form, view: lastView, dock: pos.dock, y: pos.y, x: pos.x, eye: eye, hover: hoverIsland, vopen: islandPos.classList.contains('is-vopen'), autoOpened: autoOpened, geom: geom })
  };
  if (params.get('demo')) {
    const dv = params.get('demo'); const spec = { view: dv === 'eye' ? 'standby' : (dv || 'listening'), form: params.get('form') || (dv === 'eye' ? 'eye' : 'island') };
    if (params.get('dock')) spec.dock = params.get('dock'); if (params.get('y')) spec.y = Number(params.get('y')); if (params.get('text')) spec.partial = params.get('text'); if (params.get('hover') === '1') spec.hover = true;
    setDemo(spec); setInterval(() => { try { render(); } catch (e) {} }, 400);
  } else { loadState(); stage.dataset.form = form; islandPos.dataset.form = form; initDesktop(); }
})();