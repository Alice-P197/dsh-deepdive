// DeepDive · DSH 插件 Host
// 不依赖 DSH 聊天界面：宿主进程自己盯当前会话事件 → 语音指令进会话 → 多步状态/答完播报；也不依赖桌面端：桌面端不在时自己管耳朵/判官/说话/接通。
import * as fs from 'node:fs';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, unlinkSync, openSync, readSync, closeSync, appendFileSync, renameSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const name = 'deepdive';
export const inject = ['webServer'];
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));
const DEF = { voice: 'zh-CN-XiaoxiaoNeural', rate: '+8%', volume: '0.65', greet: '我在。', bye: '', snap: true, wakeWord: true, wakeWords: ['DeepDive'], threshold: 0.45, sensitivity: 50, musicFilter: true, realtime: true, enabled: true, voiceChat: true, firstMode: 'dsh', firstProvider: '', firstModel: '', customBaseUrl: '', customModel: 'deepseek-v4-flash-vision-exp', customApiKey: '' };
const err = (s, c, m) => { const e = new Error(m); e.status = s; e.code = c; return e; };
function readBody(req, limit = 512 * 1024) { return new Promise((res, rej) => { let n = 0; const ch = []; req.on('data', (c) => { n += c.length; if (n > limit) { rej(err(413, 'too-large', 'body too large')); try { req.destroy(); } catch {} return; } ch.push(c); }); req.on('end', () => { if (!ch.length) return res({}); try { res(JSON.parse(Buffer.concat(ch).toString('utf8'))); } catch { rej(err(400, 'bad-json', 'invalid json')); } }); req.on('error', rej); }); }
const HANGUP_RE = /(挂了|挂掉|挂吧|挂电话|先挂|挂断|把电话挂|挂机|结束通话|结束对话|通话结束|结束吧|先结束|就结束|说结束|拜拜|再见|晚安|先这样|就这样吧|就到这儿|到这儿吧|不聊了)/;
const STOP_RE = /(停一下|停下来|停下|停止|停手|停吧|先停|别做了|不做了|别弄了|不用做了|不要做了|别干了|取消任务|取消当前任务|取消这个任务|停止任务|停止当前任务|停下任务|中断任务|中止任务|中断一下|停[。！!，,. ]*$)/;
function cleanSpeech(raw) { let t = String(raw || ''); t = t.replace(/```[\s\S]*?```/g, '，代码略，').replace(/`([^`]*)`/g, '$1'); t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '链接'); t = t.replace(/[#*>_~|]/g, '').replace(/^\s*[-•+]\s*/gm, '').replace(/\r/g, ' ').replace(/\s+/g, ' ').trim(); if (t.length > 360) t = t.slice(0, 360) + '…'; return t; }
const TOOL_MAP = [[/screen.?shot|capture|screencap|看屏|截屏/i, '看屏幕'], [/click|left.?click|right.?click|double.?click/i, '点击'], [/scroll/i, '滚动页面'], [/drag/i, '拖拽'], [/move.?mouse|cursor/i, '移动鼠标'], [/type.?text|type_text|write.?text|input.?text|keyboard.?type/i, '输入文字'], [/press.?key|hotkey|key.?comb|key_press/i, '按键'], [/cua|computer.?use|windows.?mcp|desktop|gui/i, '操控电脑'], [/pwsh|powershell|bash|shell|terminal|exec|run.?command|command/i, '运行命令'], [/apply.?patch|edit|write|create|patch|replace/i, '写入文件'], [/read|view.?file|open.?file|cat|list.?dir|glob|grep/i, '读取文件'], [/web.?search|search|browse|fetch|http|url/i, '查找资料'], [/todo|plan/i, '整理计划'], [/subagent|agent|task/i, '分派子任务']];
function toolLabel(name, args) {
  const n = String(name || 'tool'); let label = ''; for (const [re, zh] of TOOL_MAP) { if (re.test(n)) { label = zh; break; } }
  if (!label) label = n.replace(/^mcp[_-]?|^functions?[_-]?|^tools?[_-]?/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 24) || '动手';
  let detail = ''; try { const a = typeof args === 'string' ? JSON.parse(args) : args; if (a && typeof a === 'object') { const c = a.command || a.cmd || a.query || a.text || a.path || a.file_path || a.filePath || a.url || a.title || ''; if (c && typeof c === 'string') detail = c.replace(/\s+/g, ' ').trim(); } } catch (e) {}
  if (detail && label === '运行命令') return '运行命令 · ' + detail.split(' ')[0].slice(0, 14);
  if (detail && (label === '查找资料' || label === '读取文件')) return label + ' · ' + detail.split(/[\\/]/).filter(Boolean).pop().slice(0, 14);
  if (detail && label === '输入文字') return '输入 ' + detail.slice(0, 14);
  return label;
}

export function apply(ctx, config = {}) {
  const TOOL = config.toolDir || process.env.COMPANION_TOOL || join(PLUGIN_DIR, 'voice-call');
  const PYTHON = config.python || process.env.DEEPDIVE_PYTHON || 'python';
  const DATA = config.dataDir || (process.env.DSH_HOME ? join(process.env.DSH_HOME, 'deepdive') : join(os.homedir(), '.dsh', 'deepdive'));
  const RT = join(DATA, 'runtime'); const OB = join(RT, 'outbox'); const SENT = join(OB, 'sent');
  const CALL = join(RT, 'call.on'); const WAKE = join(RT, 'wake.on'); const MUTE = join(RT, 'mute.flag'); const ARMED = join(RT, 'session_brain.on');
  const VDATA = join(DATA, 'voice'); const SET = join(RT, 'settings.json'); const VPF = join(VDATA, 'voiceprints.json'); const STEPS = join(RT, 'steps.json'); const EV = join(RT, 'events.jsonl');
  const PHASEF = join(RT, 'deepdive_phase.json'); const SAYF = join(RT, 'deepdive_say.json'); const HEART = join(RT, 'deepdive_ui.on'); const TARGETF = join(RT, 'deepdive_target.json'); const OBSF = join(RT, 'deepdive_observe.json'); const SCREEN_LATEST = join(RT, 'screen_latest.jpg'); const SCREEN_META = join(RT, 'screen_latest.json'); const SCREEN_SOURCES = join(RT, 'screen_sources.json'); const SCREEN_SELECT = join(RT, 'screen_select.json'); const TAKEOVERF = join(RT, 'takeover.json'); const STOPREQ = join(RT, 'stop.req'); const BARGE = join(RT, 'barge.req'); const CUATARGET = join(RT, 'cua_target.json');
  const ISLAND_DIR = join(PLUGIN_DIR, 'island');
  const ISLAND_ELECTRON_DIR = join(DATA, 'electron');
  const ISLAND_ELECTRON_REL = process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? join('Electron.app', 'Contents', 'MacOS', 'Electron') : 'electron';
  const ISLAND_ELECTRON_VERSION = process.env.DEEPDIVE_ELECTRON_VERSION || '33.4.11';
  const ISLAND_ELECTRON_MIRROR = process.env.DEEPDIVE_ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/';
  try { mkdirSync(DATA, { recursive: true }); mkdirSync(RT, { recursive: true }); mkdirSync(VDATA, { recursive: true }); mkdirSync(OB, { recursive: true }); mkdirSync(SENT, { recursive: true }); } catch {}
  const diag = (e, m) => { try { appendFileSync(join(DATA, 'diag.log'), `[${new Date().toISOString()}] ${e} ${String(m || '').slice(0, 1000)}\n`, 'utf8'); } catch {} };
  const rm = (f) => { try { unlinkSync(f); } catch {} };
  const exists = (f) => { try { return existsSync(f); } catch { return false; } };
  function readJson(f, d = null) { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } }
  const writeJson = (f, o) => { try { writeFileSync(f, JSON.stringify(o), 'utf8'); } catch {} };
  const settings = () => ({ ...DEF, ...(readJson(SET, {}) || {}) });
  const isEnabled = () => settings().enabled !== false;
  function stopHostSide() { rm(CALL); rm(WAKE); rm(MUTE); rm(PHASEF); writeSteps([]); }
  const steps = () => { const a = readJson(STEPS, []); return Array.isArray(a) ? a : []; };
  const writeSteps = (list) => { try { writeFileSync(STEPS, JSON.stringify(list), 'utf8'); } catch {} };
  function outbox(text) { mkdirSync(OB, { recursive: true }); const t = String(text || '').trim(); if (!t) return ''; let n = Date.now(); let f = join(OB, `reply-${n}.txt`); while (existsSync(f)) { n += 1; f = join(OB, `reply-${n}.txt`); } writeFileSync(f, t, 'utf8'); return f; }
  function uiAlive() { try { const st = statSync(HEART); return Date.now() - st.mtimeMs < 7000; } catch { return false; } }
  function psCount(needle, exe) { try { const exeCond = exe ? ` -and $_.Name -eq '${exe}'` : ''; const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '${needle}'${exeCond} -and $_.ProcessId -ne ${process.pid} } | Measure-Object).Count`], { encoding: 'utf8', windowsHide: true, timeout: 8000 }); return parseInt(out.trim(), 10) || 0; } catch { return 0; } }

  // ---- 语音后端：耳朵/判官（桌面端在跑时通常由桌面端守护；DSH 单独跑时由这里守护）----
  const kids = {}; let quitting = false;
  const KID_ENV = { ...process.env, COMPANION_DEEPDIVE: '1', DEEPDIVE_RUNTIME: RT, DEEPDIVE_DATA: VDATA, DEEPDIVE_VENDOR: join(PLUGIN_DIR, 'vendor') };
  const rxEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "''");
  const earNeedle = rxEscape(join(TOOL, 'ear.py'));
  const judgeNeedle = rxEscape(join(TOOL, 'judge_daemon.js'));
  // ---- 桌面灵动岛（原版 Electron 浮窗）：随插件自动拉起；不在 DSH 窗口内绘制 ----
  let islandProc = null, islandSpawnAt = 0, islandBusy = false, islandElectronDownload = null, islandElectronWarned = false;
  function islandElectronCandidates() {
    const c = [];
    if (config.electron) c.push(String(config.electron));
    if (process.env.DEEPDIVE_ELECTRON_PATH) c.push(process.env.DEEPDIVE_ELECTRON_PATH);
    c.push(join(ISLAND_ELECTRON_DIR, ISLAND_ELECTRON_REL));
    c.push(join(PLUGIN_DIR, 'node_modules', 'electron', 'dist', ISLAND_ELECTRON_REL));
    c.push(join(process.env.DSH_HOME || join(os.homedir(), '.dsh'), 'electron', ISLAND_ELECTRON_REL));
    return c;
  }
  function findIslandElectron() {
    for (const c of islandElectronCandidates()) { try { if (c && existsSync(c) && statSync(c).isFile()) return c; } catch {} }
    return '';
  }
  async function downloadIslandElectron() {
    if (islandElectronDownload) return islandElectronDownload;
    const job = (async () => {
      try {
        mkdirSync(ISLAND_ELECTRON_DIR, { recursive: true });
        diag('island-electron-download', 'v' + ISLAND_ELECTRON_VERSION + ' -> ' + ISLAND_ELECTRON_DIR);
        const { downloadArtifact } = await import('@electron/get');
        const zipPath = await downloadArtifact({ version: 'v' + ISLAND_ELECTRON_VERSION, artifactName: 'electron', mirrorOptions: { mirror: ISLAND_ELECTRON_MIRROR.replace(/\/$/, '') + '/' }, downloadOptions: { quiet: true } });
        const { default: extract } = await import('@electron-internal/extract-zip');
        await extract(zipPath, { dir: ISLAND_ELECTRON_DIR });
        const exe = join(ISLAND_ELECTRON_DIR, ISLAND_ELECTRON_REL);
        if (!existsSync(exe)) { diag('island-electron-fail', '解压后没有找到 ' + ISLAND_ELECTRON_REL); return ''; }
        diag('island-electron-ready', exe);
        return exe;
      } catch (e) { diag('island-electron-fail', (e && e.message) || e); return ''; }
    })();
    islandElectronDownload = job;
    try { return await job; } finally { if (islandElectronDownload === job) islandElectronDownload = null; }
  }
  async function ensureIsland() {
    try {
      if (quitting || !isEnabled() || !existsSync(join(ISLAND_DIR, 'main.js'))) return;
      if (uiAlive()) return;
      if (islandProc && islandProc.exitCode === null && !islandProc.killed) return;
      if (islandBusy || Date.now() - islandSpawnAt < 20000) return;
      islandBusy = true; islandSpawnAt = Date.now();
      let exe = findIslandElectron();
      if (!exe) exe = await downloadIslandElectron();
      if (!exe) { if (!islandElectronWarned) { islandElectronWarned = true; diag('island-skip', '没有可用的 Electron；可设 DEEPDIVE_ELECTRON_PATH 指向 electron.exe'); } return; }
      if (quitting || !isEnabled() || uiAlive()) return;
      const env = { ...KID_ENV, DEEPDIVE_STATE: DATA, DEEPDIVE_ELECTRON: exe };
      delete env.ELECTRON_RUN_AS_NODE;
      const p = spawn(exe, [ISLAND_DIR], { cwd: ISLAND_DIR, env, stdio: 'ignore', windowsHide: false });
      islandProc = p;
      p.on('error', (e) => diag('island-spawn-error', (e && e.message) || e));
      p.on('exit', () => { if (islandProc === p) islandProc = null; });
      diag('island-spawn', 'pid=' + p.pid + ' exe=' + exe);
    } catch (e) { diag('island-spawn-fail', (e && e.message) || e); }
    finally { islandBusy = false; }
  }
  function spawnKid(name, cmd, args, extraEnv) { if (quitting || kids[name]) return; let p; try { p = spawn(cmd, args, { cwd: TOOL, windowsHide: true, env: { ...KID_ENV, ...(extraEnv || {}) }, stdio: 'ignore' }); } catch (e) { diag('spawn-fail', name + ' ' + e); return; } kids[name] = p; p.on('error', (e) => diag('kid-error', name + ' ' + e)); p.on('exit', () => { if (kids[name] === p) delete kids[name]; }); diag('kid-spawn', name + ' pid=' + p.pid); }
  function ensureBackend() { if (quitting || !isEnabled()) return; try { if (!kids.ear && psCount(earNeedle, 'python.exe') === 0) spawnKid('ear', PYTHON, [join(TOOL, 'ear.py')]); } catch (e) {} try { if (!kids.judge && psCount(judgeNeedle) === 0) spawnKid('judge', process.execPath, [join(TOOL, 'judge_daemon.js')], { ELECTRON_RUN_AS_NODE: '1' }); } catch (e) {} }
  // ---- Host 自带状态机（桌面端不在时顶班：唤醒/响指/挂断/问候/吃 outbox 自己说）----
  let saying = null; let lastPartial = '', lastPartialAt = 0, lastHeard = '', lastHeardAt = 0; let lastBargeAt = 0;
  function hostSay(text) { const t = String(text || '').trim(); if (!isEnabled() || !t || saying) return; const s = settings(); try { const p = spawn(PYTHON, [join(TOOL, 'say.py'), '--rate=' + (s.rate || '+15%'), '--voice=' + (s.voice || DEF.voice), '--vol=' + String(s.volume || '0.30'), '--stdin'], { cwd: TOOL, windowsHide: true, env: KID_ENV, stdio: ['pipe', 'ignore', 'ignore'] }); saying = p; p.on('error', () => { if (saying === p) saying = null; }); p.on('exit', () => { if (saying === p) saying = null; }); try { p.stdin.write(t); p.stdin.end(); } catch (e) {} } catch (e) { diag('host-say-fail', e); } }
  function hostStartCall(by) { if (!isEnabled() || exists(CALL)) return; rm(WAKE); try { writeFileSync(CALL, String(Date.now()), 'utf8'); } catch {} rm(PHASEF); writeSteps([]); diag('host-call-start', by); const s = settings(); if (s.greet) hostSay(s.greet); }
  function hostEndCall(by) { rm(CALL); rm(ARMED); rm(PHASEF); writeSteps([]); const s = settings(); if (isEnabled() && s.wakeWord !== false) { try { writeFileSync(WAKE, '1', 'utf8'); } catch {} } diag('host-call-end', by); }
  function hostWakeMatched(text) { const s = settings(); if (s.wakeWord === false) return false; const t = String(text || ''); const ws = Array.isArray(s.wakeWords) ? s.wakeWords : DEF.wakeWords; return ws.some((w) => w && t.indexOf(w) >= 0); }
  function hostOutboxPump() { if (saying) return; let files = []; try { files = readdirSync(OB).filter((n) => /^reply-.*\.txt$/.test(n)).sort(); } catch { return; } for (const n of files) { const f = join(OB, n); let text = ''; try { text = readFileSync(f, 'utf8').trim(); } catch { continue; } try { renameSync(f, join(SENT, n)); } catch {} if (!text) continue; if (/^__(hangup|挂断)__$/.test(text)) { hostEndCall('outbox'); continue; } if (/^__(call|接通)__$/.test(text)) { hostStartCall('outbox'); continue; } hostSay(text); break; } }

  // ---- Host 内置会话桥：不依赖 DSH 界面，在宿主进程里直接把语音送进当前会话并盯事件 ----
  let bridgeApi = null; let turn = null; let pickCache = { sid: '', at: 0 };
  try { if (typeof ctx.inject === 'function') { ctx.inject(['sessionController'], (scope) => { try { bridgeApi = scope.sessionController || (typeof scope.get === 'function' ? scope.get('sessionController') : null); diag('bridge-ready', !!bridgeApi); } catch (e) { diag('bridge-inject', e); } }); } else { bridgeApi = ctx.sessionController || null; diag('bridge-ready', !!bridgeApi); } } catch (e) { diag('bridge-inject', e); }
  let llm = null;
  try { if (typeof ctx.inject === 'function') { ctx.inject(['llm'], (scope) => { try { llm = scope.llm || (typeof scope.get === 'function' ? scope.get('llm') : null); diag('llm-ready', !!llm); } catch (e) { diag('llm-inject', e); } }); } else { llm = ctx.llm || null; diag('llm-ready', !!llm); } } catch (e) { diag('llm-inject', e); }
  let attachmentsSvc = null;
  try { if (typeof ctx.inject === 'function') { ctx.inject(['attachments'], (scope) => { try { attachmentsSvc = scope.attachments || (typeof scope.get === 'function' ? scope.get('attachments') : null); diag('attachments-ready', !!attachmentsSvc); } catch (e) { diag('attachments-inject', e); } }); } else { attachmentsSvc = ctx.attachments || null; diag('attachments-ready', !!attachmentsSvc); } } catch (e) { diag('attachments-inject', e); }
  async function pickTarget() {
    const j = readJson(TARGETF, null); if (j && j.sid && Date.now() - (j.at || 0) < 7 * 86400000) { if (pickCache.sid !== j.sid) { pickCache = { sid: j.sid, at: Date.now() }; diag('target-ui', j.sid); } return j.sid; }
    if (Date.now() - pickCache.at < 15000 && pickCache.sid) return pickCache.sid;
    if (!bridgeApi) return '';
    try { const ac = new AbortController(); const v = await bridgeApi.list({}, ac.signal); const items = (v && v.items) || []; const cand = items.filter((x) => x && x.sessionId && !x.blank && !x.parentSessionId && x.origin !== 'subagent').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); if (cand.length) { pickCache = { sid: cand[0].sessionId, at: Date.now() }; diag('target-recent', cand[0].sessionId); return cand[0].sessionId; } } catch (e) { diag('target-list-fail', e); }
    return '';
  }
  function bridgeFinish(t, outcome, sayText) {
    if (!t || t.done) return; t.done = true; const ok = outcome === 'ok';
    for (const st of t.steps) { if (st.state === 'running') st.state = ok ? 'done' : (outcome === 'aborted' ? 'done' : 'fail'); if (st.state === 'pending') st.state = 'done'; }
    if (t.steps.length) writeSteps(t.steps.map((x) => ({ text: x.text, state: x.state }))); rm(PHASEF);
    let text = sayText !== undefined ? sayText : ''; if (ok) text = cleanSpeech(t.lastAssistant) || '好了。';
    diag('bridge finish ' + outcome + ' steps=' + t.steps.length + ' say=' + String(text).slice(0, 40));
    if (text) { writeJson(SAYF, { text, at: Date.now() }); outbox(text); }
    const wait = Math.max(1600, Math.min(9000, text.length * 55)); setTimeout(() => { if (turn === t) writeSteps([]); }, wait);
  }
  function onSessionEvent(session, ev) {
    if (!turn || turn.done || !ev || typeof ev.seq !== 'number') return; const sid = session && (session.id || session.sessionId); if (sid && sid !== turn.sid) return;
    try {
      if (!turn.userSeen) { if (ev.type !== 'user/message') return; const d = ev.data || {}; const content = d.content || (d.message && d.message.content) || []; let txt = ''; for (const c of content) if (c && c.type === 'text' && c.text) txt += c.text; if (txt.indexOf(turn.text.slice(0, 24)) >= 0 || (turn.text.length > 10 && txt.indexOf(turn.text) >= 0)) { turn.userSeen = true; turn.userAt = Date.now(); diag('bridge turn-user seq=' + ev.seq); } return; }
      if (ev.type === 'tool/call') { const d = ev.data || {}; const cid = d.callId || ('c' + ev.seq); if (turn.callMap[cid] === undefined) { const step = { text: toolLabel(d.name, d.arguments), state: 'running' }; turn.steps.push(step); turn.callMap[cid] = turn.steps.length - 1; if (turn.steps.length === 1) rm(PHASEF); writeSteps(turn.steps.map((x) => ({ text: x.text, state: x.state }))); } }
      else if (ev.type === 'tool/result') { const d = ev.data || {}; const msg = d.message || {}; const cid = msg.toolCallId || d.callId || ''; const idx = turn.callMap[cid]; if (idx !== undefined) { const step = turn.steps[idx]; if (step) { step.state = (msg.isError || d.error) ? 'fail' : 'done'; writeSteps(turn.steps.map((x) => ({ text: x.text, state: x.state }))); } } }
      else if (ev.type === 'assistant/message') { const content = (ev.data && ev.data.message && ev.data.message.content) || []; let txt = ''; for (const c of content) if (c && c.type === 'text' && c.text) txt += c.text; txt = txt.trim(); if (txt) turn.lastAssistant = txt; }
      else if (ev.type === 'turn/end') { const kind = (ev.data && ev.data.reason && ev.data.reason.kind) || 'completed'; if (kind === 'completed' || kind === 'max-tokens') bridgeFinish(turn, 'ok'); else if (kind === 'aborted') bridgeFinish(turn, 'aborted', ''); else bridgeFinish(turn, 'error', '这事没办成，中途出错了。'); }
    } catch (e) { diag('bridge-ev-exc', e); }
  }
  function runCapture(cmd, args, timeoutMs, extraEnv) {
    return new Promise((resolve) => {
      let out = '', err = '', done = false, p;
      try { p = spawn(cmd, args, { cwd: TOOL, windowsHide: true, env: { ...KID_ENV, ...(extraEnv || {}) }, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { resolve({ ok: false, out: '', err: String(e) }); return; }
      const finish = (ok) => { if (done) return; done = true; clearTimeout(timer); try { if (!p.killed) p.kill(); } catch {} resolve({ ok, out, err }); };
      const timer = setTimeout(() => finish(false), Math.max(5000, timeoutMs || 15000));
      p.stdout.on('data', (d) => { out += String(d); });
      p.stderr.on('data', (d) => { err += String(d); });
      p.on('error', (e) => { err += String(e); finish(false); });
      p.on('close', (code) => finish(code === 0));
    });
  }
  function listVoiceprints() {
    const v = readJson(VPF, null);
    const speakers = v && Array.isArray(v.speakers) ? v.speakers.map((x) => String((x && x.name) || '')).filter(Boolean) : [];
    const threshold = v && Number.isFinite(Number(v.threshold)) ? Number(v.threshold) : 0.45;
    return { threshold, speakers };
  }
  let enrollBusy = false;
  async function enrollVoice(name, seconds) {
    if (enrollBusy) return { ok: false, code: 'busy', message: '正在录入中，请稍候' };
    enrollBusy = true;
    try {
      mkdirSync(RT, { recursive: true }); mkdirSync(VDATA, { recursive: true });
      const wav = join(RT, 'enroll_tmp.wav');
      const sec = Math.max(3, Math.min(10, Number(seconds) || 5));
      const rec = await runCapture(PYTHON, [join(TOOL, 'voice_train.py'), 'enroll', '--seconds', String(sec), '--device', '-1', '--out', wav], (sec + 15) * 1000);
      let rj = null; try { const lines = String(rec.out || '').trim().split(/\r?\n/); rj = JSON.parse(lines[lines.length - 1] || '{}'); } catch {}
      if (!rec.ok || !rj || rj.ok !== true) { try { unlinkSync(wav); } catch {} return { ok: false, code: 'record-failed', message: (rj && rj.error) || String(rec.err || '录音失败，请检查麦克风').slice(0, 200), seconds: sec }; }
      const nm = String(name || '').trim().slice(0, 40) || '本人';
      const add = await runCapture(process.execPath, [join(TOOL, 'enroll.js'), 'add', nm, wav], 30000, { ELECTRON_RUN_AS_NODE: '1' });
      try { unlinkSync(wav); } catch {}
      if (!add.ok || !/^ADDED\b/.test(String(add.out || '').trim())) { return { ok: false, code: 'embed-failed', message: String(add.err || add.out || '声纹提取失败').slice(0, 200) }; }
      const vp = listVoiceprints();
      return { ok: true, speaker: nm, speakers: vp.speakers, threshold: vp.threshold, seconds: sec, message: '声纹录入成功' };
    } finally { enrollBusy = false; }
  }
  async function dispatchHostVoice(text) {
    const t0 = String(text || '').trim(); if (!isEnabled() || !t0) return; if (HANGUP_RE.test(t0)) return;
    if (!bridgeApi) { diag('bridge no sessionController'); return; }
    if (turn && !turn.done) {
      try { const ac = new AbortController(); await bridgeApi.prompt({ requestId: randomUUID(), sessionId: turn.sid, mode: 'steer', content: [{ type: 'text', text: t0 }], clientTimeZone: 'Asia/Shanghai' }, ac.signal); diag('bridge steer sid=' + String(turn.sid).slice(0, 16) + ' text=' + t0.slice(0, 30)); }
      catch (e) { diag('bridge steer-fail', (e && e.message) || e); }
      return;
    }
    const sid = await pickTarget(); if (!sid) { diag('bridge no target'); return; }
    const t = { sid, text: t0, at: Date.now(), requestId: randomUUID(), userSeen: false, steps: [], callMap: {}, lastAssistant: '', done: false }; turn = t;
    writeSteps([]); writeJson(PHASEF, { phase: 'thinking', text: t0, at: Date.now() });
    try { const ac = new AbortController(); await bridgeApi.prompt({ requestId: t.requestId, sessionId: sid, mode: 'queue', content: [{ type: 'text', text: t0 }], clientTimeZone: 'Asia/Shanghai' }, ac.signal); diag('bridge sent sid=' + String(sid).slice(0, 16) + ' text=' + t0.slice(0, 30)); } catch (e) { diag('bridge prompt-fail', (e && e.message) || e); bridgeFinish(t, 'error', '没送进会话。'); }
  }
  /* ---- 前置智能体（第一层）：调用 DSH 已配置模型，可思考，带工具循环 ---- */
  let firstModelCache = null; const firstHist = []; let firstSeq = 0; let stopBusy = false; let lastCallSeen = false; let lastCuaAt = 0;
  const firstInfoCache = new Map();
  const FIRST_MODELS = ['deepseek-v4-flash-vision-exp', 'deepseek-v4-flash', 'deepseek-v4.1-flash', 'deepseek-flash'];
  function isOfficialDeepSeek(x) { return x && (x.provider === 'deepseek' || /deepseek.*(official|官方)/i.test(x.providerName || '')); }
  async function resolveFirstModel() {
    const s = settings();
    if (s.firstProvider && s.firstModel) return { provider: s.firstProvider, model: s.firstModel };
    if (!llm) return null;
    let provs = []; try { provs = llm.listProviders() || []; } catch (e) { diag('first-providers', e); return null; }
    const all = [];
    for (const p of provs) {
      const pid = p && (p.id || p.provider || p.name); if (!pid) continue;
      try { const ms = await llm.listModels(pid); for (const m of (ms || [])) if (m && m.id) all.push({ provider: pid, providerName: (p && p.name) || '', model: m.id, name: m.name || m.id }); } catch (e) {}
    }
    let hit = null;
    for (const want of FIRST_MODELS) { hit = all.find((x) => x.model === want && isOfficialDeepSeek(x)); if (hit) break; }
    if (!hit) hit = all.find((x) => isOfficialDeepSeek(x) && /flash/i.test(x.model)) || null;
    if (hit) { firstModelCache = hit; diag('first-model', hit.provider + '/' + hit.model); }
    return hit;
  }
  function parseFirstJson(raw) {
    const s = String(raw || ''); const start = s.indexOf('{'); if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { try { const o = JSON.parse(s.slice(start, i + 1)); return o && typeof o === 'object' ? o : null; } catch { return null; } } }
    }
    return null;
  }
  function firstSystemPrompt() {
    return [
      '你是 DeepDive 语音助手的前置智能体，用中文简洁、口语化地回答用户（通常一到三句）。',
      '你调用的是 DSH 已配置的模型；你可以思考，也可以调度 DSH 会话与工具。',
      '只输出一个 JSON 对象，不要输出任何其它文字：{"actions":[{"tool":"工具名","args":{...}}]}',
      '可用工具（按数组顺序执行）：',
      '1) reply {"text":"对用户说的话"}：直接回答用户，会由语音朗读，不写入 DSH 会话。',
      '2) get_status {}：查询当前 DSH 会话的任务状态（是否在跑、执行步骤、最近输出、队列/待输入），你会拿到结果后再决定怎么回答。',
      '3) send_to_session {"text":"送进当前 DSH 会话的任务或消息"}：把完整任务/消息交给当前 DSH 会话里的完整智能体；它拥有 DSH 配置的模型、思考、工具链与 CUA（键盘/鼠标操作），DSH 窗口不开也能执行。会话正忙时会把消息插进当前任务。',
      '4) stop_task {}：取消当前 DSH 会话里正在执行的任务。',
      '5) look_camera {"task":"让会话智能体看摄像头画面后做什么"}：抓取摄像头一帧，交给当前 DSH 会话的智能体观察（需要先在灵动岛设置面板打开「摄像头权限」）。',
      '6) switch_screen {"which":2}：把视频流与屏幕感知切换到第 which 块显示器（从 1 开始；状态快照 screens 有列表和当前序号）。切换后后续回合会收到新屏幕截图。',
      '规则：',
      '- 调用模型时若附带了屏幕截图，那是当前显示器的实时屏幕画面（屏幕感知）；回答“屏幕上有什么/现在什么情况/点哪里”等直接看图，不要编造；没收到截图就如实说屏幕感知没开或没画面。',
      '- 用户要切换屏幕/看另一块屏：调用 switch_screen；用户要操作电脑、键盘鼠标、CUA：先看屏幕（必要时 switch_screen）再用 send_to_session 把完整任务发进当前会话，由 DSH 官方 CUA/工具链执行；接管时屏幕下方会显示接管提示，用户可按 Ctrl+Alt+F8 退出。',
      '- 用户让你看摄像头、看周围、看屏幕上的人或物：调用 look_camera；权限没开时 reply 告诉用户去灵动岛设置面板打开「摄像头权限」。',
      '- 每次用户消息都会附上“当前状态快照”；用户问进度、状态、做到哪了，直接用快照内容 reply，只有快照不够新或不细时才调用 get_status，不要编造。',
      '- 用户要办长程任务、操作电脑、键盘鼠标、CUA、读写文件、写代码、查资料、跑命令：用 send_to_session 把整理好的完整任务发进当前会话；电脑键鼠操作由 DSH 自带 CUA/工具链执行，不要自己写键鼠脚本。',
      '- 用户要停止/取消任务：调用 stop_task。',
      '- 闲聊、简单问答：直接 reply。',
      '- 调用 send_to_session 或 stop_task 时，请在同一轮的 actions 里紧接着给出 reply 确认（例如 actions:[send_to_session, reply]），不要为确认多发一轮。',
      '- 尽量一次调用完成：通常 actions 只需要 1 个 reply；需要派任务时 actions 是 [send_to_session, reply]。'
    ].join('\n');
  }
  function buildFirstPrompt(text, toolLog, snap) {
    const hist = firstHist.slice(-6).map((x) => (x.role === 'user' ? '用户：' : '助手：') + x.text).join('\n');
    let prompt = '';
    if (hist) prompt += '对话历史：\n' + hist + '\n\n';
    if (snap) prompt += '当前状态快照（实时）：' + JSON.stringify(snap) + '\n\n';
    prompt += '用户刚才说：' + text;
    if (toolLog && toolLog.length) prompt += '\n\n刚才工具执行结果：\n' + toolLog.join('\n') + '\n请基于这些结果决定下一步（只输出 JSON）。';
    return { sys: firstSystemPrompt(), prompt };
  }
  async function prepareScreenAttachment() {
    try {
      const meta = readJson(SCREEN_META, null); if (!meta || Date.now() - Number(meta.at || 0) > 5000) return null;
      if (!attachmentsSvc || typeof attachmentsSvc.saveImages !== 'function') return null;
      const bytes = readFileSync(SCREEN_LATEST); if (!bytes || bytes.length < 100) return null;
      const refs = await attachmentsSvc.saveImages([{ data: bytes, mediaType: 'image/jpeg', name: 'screen.jpg' }]);
      return refs && refs[0] ? refs[0] : null;
    } catch (e) { diag('screen-attach-fail', (e && e.message) || e); return null; }
  }
  async function firstLayerCallDsh(sel, sys, prompt, imageRef) {
    const startedAt = Date.now();
    const ac = new AbortController(); const timer = setTimeout(() => { try { ac.abort(); } catch {} }, 30000);
    let out = '', think = '', errMsg = '', reasoningEffort = '';
    try {
      try {
        const ck = sel.provider + '/' + sel.model;
        let info = firstInfoCache.get(ck);
        if (!info) { info = await llm.resolveModelInfo(sel.provider, sel.model); firstInfoCache.set(ck, info); }
        const r = info && info.reasoning;
        if (r && Array.isArray(r.efforts) && r.efforts.length) {
          const pick = r.efforts.find((e) => /^(low|minimal|fast|none)$/i.test(String(e.id))) || r.efforts.find((e) => String(e.id) === String(r.defaultEffort)) || r.efforts[0];
          reasoningEffort = pick.id;
        }
      } catch (e) { diag('first-model-info', (e && e.message) || e); }
      const content = [{ type: 'text', text: prompt }]; if (imageRef) content.push({ type: 'image', attachment: imageRef });
      const req = { provider: sel.provider, model: sel.model, system: sys, messages: [{ role: 'user', content }], maxTokens: 800, signal: ac.signal };
      if (reasoningEffort) req.reasoningEffort = reasoningEffort; else req.temperature = 0.5;
      diag('first-call', sel.provider + '/' + sel.model + (reasoningEffort ? ' reasoning=' + reasoningEffort : '') + (imageRef ? ' screen=1' : ' screen=0'));
      for await (const ch of llm.stream(req)) {
        if (!ch) continue;
        if (ch.type === 'text-delta' && typeof ch.text === 'string') out += ch.text;
        else if (ch.type === 'reasoning-delta' && typeof ch.text === 'string') think += ch.text;
        if (ch.type === 'finish' && ch.reason && ch.reason.kind === 'error') errMsg = JSON.stringify(ch.reason.error || ch.reason).slice(0, 300);
      }
    } catch (e) { errMsg = String((e && e.message) || e); }
    finally { clearTimeout(timer); diag('first-call ms=' + (Date.now() - startedAt)); }
    return { out, think, errMsg };
  }
  async function firstLayerCallCustom(sys, prompt) {
    const s = settings();
    const base = String(s.customBaseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
    const model = String(s.customModel || 'deepseek-v4-flash-vision-exp').trim();
    const key = String(s.customApiKey || '').trim();
    if (!key || !model) return { out: '', errMsg: '未填写自定义 API Key 或模型名' };
    const startedAt = Date.now();
    const ac = new AbortController(); const timer = setTimeout(() => { try { ac.abort(); } catch {} }, 30000);
    try {
      const res = await fetch(base + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ model, max_tokens: 800, temperature: 0.5, messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }] }), signal: ac.signal });
      if (!res.ok) { let t = ''; try { t = await res.text(); } catch {} return { out: '', errMsg: 'HTTP ' + res.status + ' ' + String(t).slice(0, 200) }; }
      const j = await res.json(); const c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return { out: typeof c === 'string' ? c : '', errMsg: '' };
    } catch (e) { return { out: '', errMsg: String((e && e.message) || e) }; }
    finally { clearTimeout(timer); diag('first-custom ms=' + (Date.now() - startedAt)); }
  }
  async function firstModelCall(sys, prompt, imageRef) {
    const s = settings();
    if (s.firstMode === 'custom') {
      const r = await firstLayerCallCustom(sys, prompt);
      if (r.errMsg && !r.out) { diag('first-layer-fail', r.errMsg); return null; }
      return { out: r.out };
    }
    if (!llm) return null;
    const sel = await resolveFirstModel(); if (!sel) return null;
    const r = await firstLayerCallDsh(sel, sys, prompt, imageRef);
    if (r.errMsg && !r.out) { diag('first-layer-fail', r.errMsg); return null; }
    return { out: r.out, think: r.think };
  }
  function speakReply(text) {
    const t = String(text || '').trim(); if (!t || !isEnabled()) return;
    writeJson(SAYF, { text: t, at: Date.now() });
    if (uiAlive()) outbox(t); else hostSay(t);
  }
  async function cancelBridgeTurn(why, sayText, keepFirst) {
    if (stopBusy) return; stopBusy = true;
    try {
      if (!keepFirst) firstSeq += 1; rm(PHASEF);
      const t = (turn && !turn.done) ? turn : null;
      let sid = t ? t.sid : '';
      if (!sid) { try { sid = await pickTarget(); } catch (e) {} }
      let canceled = false;
      if (sid && bridgeApi && typeof bridgeApi.cancel === 'function') {
        try { const r = bridgeApi.cancel({ sessionId: sid }); if (r && typeof r.then === 'function') await r; canceled = true; diag('bridge cancel', String(why || '') + ' sid=' + String(sid).slice(0, 16)); }
        catch (e) { diag('bridge cancel-fail', (e && e.message) || e); }
      }
      const say = sayText === undefined ? '好，停了。' : String(sayText || '');
      if (t) bridgeFinish(t, 'aborted', say);
      else if (say && (exists(CALL) || canceled)) speakReply(say);
      else diag('cancel-noop', String(why || ''));
    } finally { stopBusy = false; }
  }
  async function sessionStateOf(sid) {
    if (!sid || !bridgeApi || typeof bridgeApi.state !== 'function') return null;
    try { const ac = new AbortController(); const r = bridgeApi.state({ sessionId: sid }, ac.signal); return r && typeof r.then === 'function' ? await r : r; }
    catch (e) { diag('session-state-fail', (e && e.message) || e); return null; }
  }
  async function taskStatus() {
    let sid = (turn && turn.sid) || '';
    if (!sid) { try { sid = await pickTarget(); } catch (e) {} }
    const st = await sessionStateOf(sid);
    const stps = steps();
    return {
      session: sid ? String(sid).slice(0, 24) : '',
      running: !!(st && (st.running || st.active)),
      active: !!(st && st.active),
      queue: (st && Array.isArray(st.queue)) ? st.queue.length : 0,
      pendingInput: (st && Array.isArray(st.pendingInput)) ? st.pendingInput : [],
      screens: (() => { try { const ss = readJson(SCREEN_SOURCES, null); return ss && Array.isArray(ss.screens) ? ss.screens.map((x, i) => ({ which: i + 1, name: x.name || ('屏幕' + (i + 1)), primary: !!x.primary })) : []; } catch (e) { return []; } })(),
      screen: (() => { const m = readJson(SCREEN_META, null); return m ? { which: (Number(m.index) || 0) + 1, name: m.name || '', cua: !!m.cua, fresh: Date.now() - Number(m.at || 0) < 5000 } : null; })(),
      preview: settings().preview !== false,
      takeover: !!((turn && !turn.done) || (lastCuaAt && Date.now() - lastCuaAt < 3000)),
      voiceTurn: !!(turn && !turn.done),
      call: exists(CALL),
      armed: exists(ARMED),
      steps: stps.slice(-8).map((x) => String((x && x.text) || '').slice(0, 60) + ':' + String((x && x.state) || '')),
      lastAssistant: turn && turn.lastAssistant ? String(turn.lastAssistant).slice(0, 300) : '',
      phase: readJson(PHASEF, null)
    };
  }
  async function runFirstTool(act) {
    const tool = String((act && act.tool) || '').trim();
    const a = (act && act.args) || {};
    if (tool === 'reply' || tool === 'say') {
      const t = cleanSpeech(String(a.text || a.reply || ''));
      if (!t) return { tool: 'reply', ok: false, error: 'empty text' };
      speakReply(t); return { tool: 'reply', ok: true, spoken: true, text: t };
    }
    if (tool === 'get_status') { const st = await taskStatus(); return { tool: 'get_status', ok: true, status: st }; }
    if (tool === 'send_to_session') {
      const t = String(a.text || a.task || '').trim(); if (!t) return { tool: 'send_to_session', ok: false, error: 'empty text' };
      const steered = !!(turn && !turn.done);
      await dispatchHostVoice(t);
      return { tool: 'send_to_session', ok: true, sent: t.slice(0, 120), mode: steered ? 'steer' : 'new' };
    }
    if (tool === 'stop_task') { await cancelBridgeTurn('first-layer', '', true); return { tool: 'stop_task', ok: true }; }
    if (tool === 'switch_screen') {
      const ss = readJson(SCREEN_SOURCES, null); const list = ss && Array.isArray(ss.screens) ? ss.screens : [];
      if (!list.length) return { tool: 'switch_screen', ok: false, error: 'no-screens', message: '还没拿到屏幕列表（需要先开启屏幕预览并等待一帧）' };
      const meta = readJson(SCREEN_META, null); const cur = meta ? (Number(meta.index) || 0) : 0;
      let idx = -1;
      if (a.which !== undefined && a.which !== null && Number.isFinite(Number(a.which))) idx = Math.round(Number(a.which)) - 1;
      if (!(idx >= 0 && idx < list.length)) idx = (cur + 1) % list.length;
      try { rm(CUATARGET); } catch (e) {}
      const cmdAt = Date.now(); writeJson(SCREEN_SELECT, { index: idx, at: cmdAt });
      let fresh = false;
      for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 150)); const m = readJson(SCREEN_META, null); if (m && Number(m.index) === idx && Number(m.at || 0) >= cmdAt) { fresh = true; break; } }
      diag('switch_screen', 'which=' + (idx + 1) + ' fresh=' + fresh);
      return { tool: 'switch_screen', ok: true, which: idx + 1, name: list[idx].name || ('屏幕' + (idx + 1)), total: list.length, fresh };
    }
    if (tool === 'look_camera') {
      const st = settings();
      if (st.camera !== true) return { tool: 'look_camera', ok: false, error: 'camera-off', message: '摄像头权限未开启：请在灵动岛设置面板打开「摄像头权限」' };
      const outFile = join(RT, 'cam_live.jpg');
      const rec = await runCapture(PYTHON, [join(TOOL, 'camcap.py'), '--index', String(st.cameraDevice || 0), '--out', outFile, '--width', '640'], 12000);
      let cj = null; try { const lines = String(rec.out || '').trim().split(/\r?\n/); cj = JSON.parse(lines[lines.length - 1] || '{}'); } catch (e) {}
      if (!rec.ok || !cj || cj.ok !== true) return { tool: 'look_camera', ok: false, error: 'camera-fail', message: (cj && cj.error) || '摄像头抓取失败' };
      if (turn && !turn.done) return { tool: 'look_camera', ok: false, busy: true, message: '当前会话还有任务在跑，等它结束或先停止' };
      if (!bridgeApi) return { tool: 'look_camera', ok: false, error: 'no-bridge' };
      const sid = await pickTarget(); if (!sid) return { tool: 'look_camera', ok: false, error: 'no-target' };
      let b64 = ''; try { b64 = readFileSync(outFile).toString('base64'); } catch (e) {}
      if (!b64) return { tool: 'look_camera', ok: false, error: 'camera-read-fail' };
      const text = String(a.task || a.text || '用户让你看摄像头画面，请先观察摄像头画面再回答或行动。').trim();
      const t = { sid, text, at: Date.now(), requestId: randomUUID(), userSeen: false, steps: [], callMap: {}, lastAssistant: '', done: false }; turn = t;
      writeSteps([]); writeJson(PHASEF, { phase: 'thinking', text: '看摄像头', at: Date.now() });
      try { const ac = new AbortController(); await bridgeApi.prompt({ requestId: t.requestId, sessionId: sid, mode: 'queue', content: [{ type: 'text', text }, { type: 'image', mediaType: 'image/jpeg', data: b64, name: 'camera.jpg' }], clientTimeZone: 'Asia/Shanghai' }, ac.signal); diag('bridge camera sent sid=' + String(sid).slice(0, 16)); }
      catch (e) { diag('bridge camera-fail', (e && e.message) || e); bridgeFinish(t, 'error', '摄像头画没送进会话。'); }
      return { tool: 'look_camera', ok: true, sent: true };
    }
    return { tool: tool || 'unknown', ok: false, error: 'unknown tool' };
  }
  async function dispatchFirstLayer(text) {
    const t0 = String(text || '').trim(); if (!isEnabled() || !t0) return;
    if (HANGUP_RE.test(t0)) return;
    const startedMs = Date.now();
    const my = ++firstSeq;
    writeJson(PHASEF, { phase: 'thinking', text: t0.slice(0, 120), at: Date.now() });
    let spoke = '', toolLog = [], hadTool = false, modelUnavailable = false;
    try {
      for (let round = 0; round < 4; round++) {
        if (my !== firstSeq) { diag('first-layer cancelled'); return; }
        let snap = null; try { snap = await taskStatus(); } catch (e) {}
        const { sys, prompt } = buildFirstPrompt(t0, toolLog, snap);
        let screenRef = null; try { screenRef = await prepareScreenAttachment(); } catch (e) {}
        const r = await firstModelCall(sys, prompt, screenRef);
        if (my !== firstSeq) { diag('first-layer cancelled'); return; }
        if (!r) { modelUnavailable = true; break; }
        const out = String(r.out || '').trim();
        if (!out) break;
        const d = parseFirstJson(out);
        if (!d) { const t = cleanSpeech(out); if (t) { speakReply(t); spoke = t; } break; }
        let actions = Array.isArray(d.actions) ? d.actions : null;
        if (!actions) {
          if (d.route === 'session') { actions = [{ tool: 'send_to_session', args: { text: d.text || t0 } }]; if (d.reply) actions.push({ tool: 'reply', args: { text: d.reply } }); }
          else actions = [{ tool: 'reply', args: { text: d.reply || d.text || '' } }];
        }
        if (!actions.length) break;
        diag('first-layer round=' + (round + 1) + ' tools=' + actions.map((x) => String((x && x.tool) || '')).join(','));
        let needMore = false;
        for (const act of actions) {
          if (my !== firstSeq) { diag('first-layer cancelled'); return; }
          const tool = String((act && act.tool) || '');
          const res = await runFirstTool(act);
          if (res && res.spoken) spoke = res.text || spoke;
          else { hadTool = true; needMore = true; toolLog.push(JSON.stringify(res).slice(0, 1400)); diag('first-layer tool ' + tool + ' ok=' + (res && res.ok)); }
        }
        if (spoke || !needMore || round === 3) break;
      }
      if (my !== firstSeq) { diag('first-layer cancelled'); return; }
      if (modelUnavailable) {
        if (exists(ARMED)) { await dispatchHostVoice(t0); return; }
        const msg = '我这边模型暂时没接通。'; speakReply(msg); spoke = msg; diag('first-layer fallback no-model');
      }
      if (!spoke && !hadTool && exists(ARMED)) { await dispatchHostVoice(t0); return; }
      if (spoke) { firstHist.push({ role: 'user', text: t0 }); firstHist.push({ role: 'assistant', text: spoke }); while (firstHist.length > 16) firstHist.shift(); }
      diag('first-layer done ms=' + (Date.now() - startedMs) + ' spoke=' + (spoke ? '1' : '0') + ' tool=' + (hadTool ? '1' : '0'));
    } catch (e) { diag('first-layer-exc', e); }
    finally { if (my === firstSeq) rm(PHASEF); }
  }
  function statusPayload() {
    const en = isEnabled(); const speaking = en && (exists(MUTE) || !!saying); const call = en && exists(CALL); const wake = en && exists(WAKE); const st = en ? steps() : [];
    const ob = readJson(OBSF, null); const observing = !!(ob && ob.kind === 'watch' && Date.now() - Number(ob.at || 0) < 1800); const state = !en ? 'disabled' : (speaking ? 'speaking' : (observing ? 'observing' : (st.length ? 'acting' : (call ? ((readJson(PHASEF, null) || {}).phase === 'thinking' ? 'thinking' : 'listening') : (wake ? 'idle' : 'offline')))));
    let level = 0; try { const p = readFileSync(join(RT, 'level.txt'), 'utf8').trim().split(/\s+/); if (p.length >= 2 && Date.now() / 1000 - Number(p[0]) < 1.8) level = Math.max(0, Math.min(1, Number(p[1]) || 0)); } catch {}
    return { ok: true, at: Date.now(), enabled: en, state, call, wake, speaking, observing, armed: en && exists(ARMED), steps: st, phase: readJson(PHASEF, null), say: readJson(SAYF, null), owner: uiAlive() ? 'desktop' : 'host', bridge: !!bridgeApi, turn: !!(en && turn && !turn.done), llm: !!llm, voiceChat: settings().voiceChat !== false, firstModel: firstModelCache ? (firstModelCache.provider + '/' + firstModelCache.model) : (settings().firstProvider && settings().firstModel ? settings().firstProvider + '/' + settings().firstModel : ''), level, partial: Date.now() - lastPartialAt < 2600 ? lastPartial : '', heard: Date.now() - lastHeardAt < 6000 ? lastHeard : '' };
  }
  function eventsSince(req) {
    const q = (() => { try { return new URL(req.url, 'http://x').searchParams; } catch { return new URLSearchParams(); } })();
    let st; try { st = statSync(EV); } catch { return { ok: true, offset: 0, events: [] }; }
    const size = st.size; const raw = q.get('after'); const num = raw === null || raw === '' ? NaN : Number(raw); const off = Number.isFinite(num) && num >= 0 && num <= size ? num : size; if (size <= off) return { ok: true, offset: size, events: [] };
    const n = Math.min(size - off, 512 * 1024); const fd = openSync(EV, 'r'); let buf; try { buf = Buffer.alloc(n); readSync(fd, buf, 0, n, off); } finally { closeSync(fd); }
    const text = buf.toString('utf8'); const cut = text.lastIndexOf('\n'); if (cut < 0) return { ok: true, offset: off, events: [] };
    const evs = []; for (const l of text.slice(0, cut).split(/\r?\n/)) { if (!l.trim()) continue; try { evs.push(JSON.parse(l)); } catch {} }
    return { ok: true, offset: off + Buffer.byteLength(text.slice(0, cut + 1), 'utf8'), events: evs };
  }
  function route(method, handler) { return async (req, res) => { const send = (s, p) => { try { res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(p)); } catch {} }; if (req.method !== method) return send(405, { ok: false, code: 'method' }); try { const body = method === 'POST' ? await readBody(req) : {}; send(200, await handler(body, req)); } catch (e) { const s = Number.isInteger(e && e.status) ? e.status : 500; if (s >= 500) diag('request-failed', (e && e.stack) || e); send(s, { ok: false, code: (e && e.code) || 'error', message: String((e && e.message) || e) }); } }; }
  const routes = [
    ['/deepdive/v1/status', 'GET', async () => statusPayload()],
    ['/deepdive/v1/config', 'GET', async () => { const v = settings(); return { ok: true, enabled: v.enabled !== false, realtime: v.realtime !== false, musicFilter: v.musicFilter !== false, sensitivity: v.sensitivity === undefined ? 50 : Number(v.sensitivity), threshold: Number(v.threshold || 0.45), wakeWord: v.wakeWord !== false, snap: v.snap !== false, voice: v.voice || DEF.voice, voiceChat: v.voiceChat !== false, firstMode: v.firstMode === 'custom' ? 'custom' : 'dsh', firstProvider: v.firstProvider || '', firstModel: v.firstModel || '', customBaseUrl: v.customBaseUrl || '', customModel: v.customModel || '', hasCustomKey: !!v.customApiKey }; }],
    ['/deepdive/v1/models', 'GET', async () => { const list = []; if (llm) { let provs = []; try { provs = llm.listProviders() || []; } catch (e) {} for (const p of provs) { const pid = p && (p.id || p.provider || p.name); if (!pid) continue; if (!(pid === 'deepseek' || /deepseek.*(official|官方)/i.test((p && p.name) || ''))) continue; try { const ms = await llm.listModels(pid); for (const m of (ms || [])) if (m && m.id) list.push({ provider: pid, model: m.id, name: m.name || m.id }); } catch (e) {} } } return { ok: true, models: list, default: firstModelCache || list[0] || null }; }],
    ['/deepdive/v1/events', 'GET', async (_b, req) => eventsSince(req)],
    ['/deepdive/v1/target', 'POST', async (b) => { const sid = String((b && b.sid) || '').trim().slice(0, 120); if (!sid) return { ok: false }; writeJson(TARGETF, { sid, at: Date.now() }); pickCache = { sid, at: Date.now() }; return { ok: true }; }],
    ['/deepdive/v1/call', 'POST', async () => { if (!isEnabled()) return { ok: false, disabled: true }; outbox('__call__'); if (!uiAlive()) hostStartCall('api'); return { ok: true }; }],
    ['/deepdive/v1/hangup', 'POST', async () => { outbox('__hangup__'); if (!uiAlive()) hostEndCall('api'); return { ok: true }; }],
    ['/deepdive/v1/say', 'POST', async (b) => { const t = String((b && b.text) || '').trim(); if (!t) return { ok: false }; writeJson(SAYF, { text: t, at: Date.now() }); outbox(t); rm(PHASEF); return { ok: true }; }],
    ['/deepdive/v1/phase', 'POST', async (b) => { const phase = b && b.phase === 'thinking' ? 'thinking' : null; if (phase) writeJson(PHASEF, { phase, text: String((b && b.text) || '').slice(0, 200), at: Date.now() }); else rm(PHASEF); return { ok: true, phase }; }],
    ['/deepdive/v1/arm', 'POST', async (b) => { const on = !!(b && b.on) && isEnabled(); if (on) { try { writeFileSync(ARMED, String(Date.now()), 'utf8'); } catch {} } else { rm(ARMED); rm(PHASEF); } return { ok: true, armed: exists(ARMED) }; }],
    ['/deepdive/v1/steps', 'POST', async (b) => { if (b && b.reset) { writeSteps([]); return { ok: true, steps: [] }; } const list = Array.isArray(b && b.steps) ? b.steps.slice(-8).map((s) => ({ text: String((s && s.text) || '').slice(0, 60), state: ['running', 'done', 'fail', 'pending'].includes(s && s.state) ? s.state : 'running' })) : []; writeSteps(list); return { ok: true, steps: list }; }],
    ['/deepdive/v1/settings', 'POST', async (b) => {
      const cur = settings(); const allow = ['voice', 'rate', 'volume', 'greet', 'bye', 'wakeWord', 'wakeWords', 'threshold', 'snap', 'sensitivity', 'musicFilter', 'realtime', 'enabled', 'voiceChat', 'firstMode', 'firstProvider', 'firstModel', 'customBaseUrl', 'customModel', 'customApiKey', 'camera', 'cameraDevice']; const next = { ...cur };
      for (const k of allow) if (b && k in b) next[k] = b[k];
      if ('enabled' in next) next.enabled = next.enabled !== false;
      if ('sensitivity' in next) next.sensitivity = Math.max(0, Math.min(100, Math.round(Number(next.sensitivity) || 0)));
      if ('musicFilter' in next) next.musicFilter = next.musicFilter !== false;
      if ('realtime' in next) next.realtime = next.realtime !== false;
      if ('voiceChat' in next) next.voiceChat = next.voiceChat !== false;
      if ('firstProvider' in next) next.firstProvider = String(next.firstProvider || '').trim().slice(0, 80);
      if ('firstModel' in next) next.firstModel = String(next.firstModel || '').trim().slice(0, 120);
      if ('firstMode' in next) next.firstMode = next.firstMode === 'custom' ? 'custom' : 'dsh';
      if ('customBaseUrl' in next) next.customBaseUrl = String(next.customBaseUrl || '').trim().slice(0, 300);
      if ('customModel' in next) next.customModel = String(next.customModel || '').trim().slice(0, 120);
      if ('customApiKey' in next) next.customApiKey = String(next.customApiKey || '').trim().slice(0, 500);
      if (!Array.isArray(next.wakeWords) || !next.wakeWords.length) next.wakeWords = DEF.wakeWords;
      writeFileSync(SET, JSON.stringify(next, null, 2), 'utf8');
      if ('threshold' in next) { try { const vp = JSON.parse(readFileSync(VPF, 'utf8')); vp.threshold = Math.max(0.30, Math.min(0.60, Number(next.threshold) || 0.45)); writeFileSync(VPF, JSON.stringify(vp), 'utf8'); } catch {} }
      if (next.enabled === false) { stopHostSide(); diag('settings-disabled'); }
      else if (next.wakeWord !== false && !exists(CALL)) { try { writeFileSync(WAKE, '1', 'utf8'); } catch {} }
      return { ok: true, settings: next };
    }],
    ['/deepdive/v1/voiceprints', 'GET', async () => { const vp = listVoiceprints(); return { ok: true, threshold: vp.threshold, speakers: vp.speakers, hasOwner: vp.speakers.length > 0 }; }],
    ['/deepdive/v1/enroll', 'POST', async (b) => enrollVoice(b && b.name, b && b.seconds)],
    ['/deepdive/v1/diag', 'POST', async (b) => { diag('client', String((b && b.msg) || '').slice(0, 1500)); return { ok: true }; }],
  ];

  ctx.effect(() => {
    const ds = routes.map(([p, m, h]) => ctx.webServer.register({ kind: 'exact', path: p, handler: route(m, h) }));
    diag('routes-registered', routes.map((r) => r[0]).join(' | '));
    let offEv = null; try { offEv = statSync(EV).size; } catch { offEv = 0; }
    let lastOwner = null; let lastEnabledState = null; let lastTakeover = null;
    if (isEnabled() && !uiAlive()) { rm(CALL); rm(MUTE); rm(PHASEF); writeSteps([]); if (settings().wakeWord !== false) { try { writeFileSync(WAKE, '1', 'utf8'); } catch {} } }
    let offSession = null; try { offSession = ctx.on ? ctx.on('session/event', onSessionEvent) : null; } catch (e) { diag('bridge-on-fail', e); }
    let offCua = null; try { offCua = ctx.on ? ctx.on('cua/operation-submit', (ev) => { try { lastCuaAt = Date.now(); const method = String((ev && ev.method) || ''); const act = /click|type|press|key|scroll|drag|mouse|paste|setval|invoke|perform|launch|activate|show/i.test(method); const watch = !act && /screenshot|screen|capture|access|state|list|find|get|read|window|app|observe|inspect/i.test(method); if (watch || act) { const tg = (ev && ev.target) || {}; const rec = { at: Date.now(), method, kind: watch ? 'watch' : 'act', target: tg.appName ? String(tg.appName).slice(0, 40) : '' }; writeJson(OBSF, rec); const cuat = Object.assign({}, rec, { appName: String(tg.appName || '').slice(0, 60), windowId: String(tg.windowId || '') }); writeJson(CUATARGET, cuat); try { const fin = ev && ev.finished; if (fin && typeof fin.then === 'function') { fin.then((r) => { try { const wid = r && r.windowId ? String(r.windowId) : ''; if (!wid) return; const cur = readJson(CUATARGET, null); if (!cur || cur.at !== cuat.at || cur.windowId) return; writeJson(CUATARGET, Object.assign({}, cur, { windowId: wid })); diag('cua-window', wid); } catch (e) {} }).catch(() => {}); } } catch (e) {} diag('cua-observe', (watch ? 'watch ' : 'act ') + method + (tg.appName ? ' app=' + String(tg.appName).slice(0, 40) : '')); } } catch (e) {} }) : null; } catch (e) { diag('cua-on-fail', e); }
    try { writeJson(TAKEOVERF, { active: false, at: Date.now() }); rm(STOPREQ); } catch (e) {}
    ensureBackend();
    try { ensureIsland(); } catch (e) {}
    const tick = setInterval(() => {
      try {
        const en = isEnabled();
        if (lastEnabledState === null) lastEnabledState = en;
        if (!en) { if (lastEnabledState !== false) { lastEnabledState = false; stopHostSide(); diag('plugin-disabled'); } return; }
        if (lastEnabledState === false) { lastEnabledState = true; diag('plugin-enabled'); try { ensureBackend(); ensureIsland(); const ee = settings(); if (!exists(CALL) && ee.wakeWord !== false) writeFileSync(WAKE, '1', 'utf8'); } catch (e) {} }
        if (isEnabled() && exists(ARMED) && !exists(CALL)) { try { rm(WAKE); writeFileSync(CALL, String(Date.now()), 'utf8'); diag('continuous-call-start'); } catch (e) {} }
        const takeoverActive = !!((turn && !turn.done) || (lastCuaAt && Date.now() - lastCuaAt < 3000));
        if (takeoverActive !== lastTakeover) { lastTakeover = takeoverActive; writeJson(TAKEOVERF, { active: takeoverActive, at: Date.now(), hint: 'Ctrl+Alt+F8' }); diag('takeover', takeoverActive ? 'on' : 'off'); }
        if (exists(STOPREQ)) { rm(STOPREQ); lastCuaAt = 0; diag('stop-hotkey'); cancelBridgeTurn('hotkey').catch((e) => diag('cancel-turn', e)); }
        { const bg = readJson(BARGE, null); if (bg && Number(bg.at || 0) > lastBargeAt) { lastBargeAt = Number(bg.at || 0); try { if (saying && saying.pid) { try { saying.kill(); } catch (e) {} saying = null; } } catch (e) {} rm(MUTE); try { for (const n of readdirSync(OB).filter((x) => /^reply-.*\.txt$/.test(x))) { try { rm(join(OB, n)); } catch (e) {} } } catch (e) {} diag('barge-stop'); } }
        const owner = uiAlive();
        if (owner !== lastOwner) { lastOwner = owner; diag('owner', owner ? 'desktop（桌面端当班，host 让位）' : 'host（桌面端不在，DSH 独立顶班）'); if (!owner && !exists(CALL) && settings().wakeWord !== false) { try { writeFileSync(WAKE, '1', 'utf8'); } catch {} } }
        { const callNow = exists(CALL); if (lastCallSeen && !callNow && turn && !turn.done) { cancelBridgeTurn('call-off').catch((e) => diag('cancel-turn', e)); } lastCallSeen = callNow; }
        // 事件增量
        let st; try { st = statSync(EV); } catch { st = null; }
        if (st) { if (offEv === null || st.size < offEv) offEv = st.size; if (st.size > offEv) { const len = Math.min(st.size - offEv, 256 * 1024); let buf; let fd; try { buf = Buffer.alloc(len); fd = openSync(EV, 'r'); readSync(fd, buf, 0, len, offEv); } catch {} finally { if (fd !== undefined) try { closeSync(fd); } catch {} } if (buf) { const text = buf.toString('utf8'); const cut = text.lastIndexOf('\n'); if (cut >= 0) { offEv += Buffer.byteLength(text.slice(0, cut + 1), 'utf8'); for (const l of text.slice(0, cut).split(/\r?\n/)) { if (!l.trim()) continue; let ev; try { ev = JSON.parse(l); } catch { continue; } if (ev.type === 'partial' && ev.text) { lastPartial = String(ev.text).trim(); lastPartialAt = Date.now(); } else if (ev.type === 'speech_start') { lastPartial = ''; } if (ev.type === 'heard' && ev.speaker && ev.text) { const txt = String(ev.text).trim(); if (txt) { lastHeard = txt; lastHeardAt = Date.now(); lastPartial = ''; const stopWord = STOP_RE.test(txt); const hangWord = HANGUP_RE.test(txt); if (!owner && exists(CALL) && hangWord) { setTimeout(() => { try { if (!uiAlive() && exists(CALL)) hostEndCall('voice'); } catch {} }, 350); } if ((stopWord && exists(CALL)) || ((stopWord || hangWord) && turn && !turn.done)) { cancelBridgeTurn('voice').catch((e) => diag('cancel-turn', e)); } else if (exists(CALL) && !hangWord) { if (settings().voiceChat !== false) dispatchFirstLayer(txt).catch((e) => diag('first-layer-dispatch', e)); else if (exists(ARMED)) dispatchHostVoice(txt).catch((e) => diag('bridge-dispatch', e)); } } } if (!owner) { if (ev.type === 'snap') { if (settings().snap !== false && !exists(CALL)) hostStartCall('snap'); } else if (ev.type === 'wake') { if (!exists(CALL) && ev.speaker && hostWakeMatched(ev.text)) hostStartCall('wake'); } } } } } } }
        if (!owner && !saying) hostOutboxPump();
        if (turn && !turn.done && Date.now() - turn.at > 1200000) bridgeFinish(turn, 'error', '等太久了，这次先算了。');
      } catch (e) { diag('tick', e); }
    }, 120);
    const backTimer = setInterval(() => { try { ensureBackend(); } catch (e) {} try { ensureIsland(); } catch (e) {} }, 9000);
    return () => { quitting = true; clearInterval(tick); clearInterval(backTimer); try { writeJson(TAKEOVERF, { active: false, at: Date.now() }); } catch (e) {} for (const d of ds) { try { d(); } catch {} } try { if (typeof offSession === 'function') offSession(); } catch {} try { if (typeof offCua === 'function') offCua(); } catch {} for (const k of Object.keys(kids)) { try { if (kids[k] && kids[k].pid) execFileSync('taskkill', ['/PID', String(kids[k].pid), '/T', '/F'], { windowsHide: true }); } catch {} } if (islandProc && islandProc.exitCode === null) { try { execFileSync('taskkill', ['/PID', String(islandProc.pid), '/T', '/F'], { windowsHide: true }); } catch {} } };
  }, 'deepdive standalone bridge + backend');
}
