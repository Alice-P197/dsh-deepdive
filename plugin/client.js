// DeepDive · DSH 客户端：当前会话上报 + DSH 设置页「DeepDive」。
// 语音转接/步骤/朗读都在 DSH 宿主（plugin/index.js）；DeepDive 自己不执行鼠标或 CUA，电脑操作交给 DSH 自身工具。
window.__ModuleLoader__.load({
  id: '@local/deepdive',
  factory(require) {
    const React = require('react'); const h = React.createElement; const useEffect = React.useEffect, useState = React.useState, useRef = React.useRef;
    const rt = { ctx: null, sessions: null, lastSid: '' };
    const S = { ok: false, enabled: true, state: 'offline', armed: false, call: false, owner: '', bridge: false, turn: false };
    async function api(path, body) { try { const init = { method: body !== undefined ? 'POST' : 'GET', credentials: 'same-origin' }; if (body !== undefined) { init.headers = { 'content-type': 'application/json' }; init.body = JSON.stringify(body); } const r = await fetch('/deepdive/v1/' + path, init); return await r.json(); } catch (e) { return { ok: false }; } }
    function liveSessions() {
      try { const c = rt.ctx && rt.ctx.sessions; if (c && c.list && typeof c.list.getSnapshot === 'function') { const s = c.list.getSnapshot(); if (s && s.byId) return s; } } catch (e) {}
      return rt.sessions;
    }
    function activeSid() {
      const snap = liveSessions(); const byId = (snap && snap.byId) || {}; const vals = Object.entries(byId);
      let best = null, bid = '';
      function consider(s, id) {
        if (!s || s.origin === 'subagent' || s.origin === 'side' || s.parentSessionId) return;
        const sid = s.id || s.sessionId || id || ''; if (!sid) return;
        if (!best || (s.updatedAt || 0) > (best.updatedAt || 0)) { best = s; bid = sid; }
      }
      for (const [id, s] of vals) if (s && s.retainedBy && Number(s.retainedBy.mainView || 0) > 0) consider(s, id);
      if (bid) return bid;
      for (const [id, s] of vals) consider(s, id);
      return bid;
    }
    function reportTarget() { const sid = activeSid(); if (!sid) return; const now = Date.now(); if (sid !== rt.lastSid || now - (rt.lastSentAt || 0) > 5000) { rt.lastSid = sid; rt.lastSentAt = now; api('target', { sid }); } }
    let started = false;
    let ttsMuted = false, ttsRestoreTimer = null;
    function ttsPill() { try { return document.querySelector('.dsh-tts-auto-pill'); } catch (e) { return null; } }
    function syncTtsMute(turnActive) {
      if (turnActive) { if (ttsRestoreTimer) { clearTimeout(ttsRestoreTimer); ttsRestoreTimer = null; } if (!ttsMuted) { const b = ttsPill(); if (b && b.getAttribute('aria-pressed') === 'true') { try { b.click(); } catch (e) {} ttsMuted = true; api('diag', { msg: 'tts-autoread muted for DeepDive turn' }); } } }
      else if (ttsMuted && !ttsRestoreTimer) { ttsRestoreTimer = setTimeout(function () { ttsRestoreTimer = null; if (ttsMuted) { const b = ttsPill(); if (b && b.getAttribute('aria-pressed') !== 'true') { try { b.click(); } catch (e) {} api('diag', { msg: 'tts-autoread restored' }); } } ttsMuted = false; }, 2500); }
    }
    function start() { if (started) return; started = true; setInterval(async () => { const st = await api('status'); if (st && st.ok) { S.ok = true; S.enabled = st.enabled !== false; S.state = st.state; S.armed = !!st.armed; S.call = !!st.call; S.owner = st.owner || ''; S.bridge = !!st.bridge; S.turn = !!st.turn; syncTtsMute(S.enabled && S.turn); } else S.ok = false; reportTarget(); }, 900); setInterval(reportTarget, 300); }
    function SessionTap(props) { const useSs = props && props.useSessions; const snap = useSs ? useSs((v) => v) : null; useEffect(() => { if (snap) { rt.sessions = snap; reportTarget(); } }, [snap]); return h('span', { 'data-dd': 'tap', style: { display: 'none' } }); }

    const SECTION_CSS = `
.dd-set,.dd-set:hover,.dd-set:focus-within{background:transparent !important;}
.dd-set{max-width:720px;padding:4px 2px 26px;color:#edf2ff;font-family:'Segoe UI Variable Display','Segoe UI','Microsoft YaHei UI','Microsoft YaHei',sans-serif;}
.dd-hero{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px;}
.dd-hero-l{display:flex;align-items:center;gap:13px;min-width:0;}
.dd-mark{width:38px;height:38px;border-radius:12px;flex:none;display:flex;align-items:center;justify-content:center;color:#eaf7ff;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.11);box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 4px 12px rgba(0,0,0,.14);}
.dd-mark svg{display:block;}
.dd-title{font-size:21px;line-height:1.15;font-weight:650;letter-spacing:.1px;color:#fff;}
.dd-sub{margin-top:5px;font-size:12.5px;line-height:1.45;color:rgba(196,208,235,.62);}
.dd-pill{flex:none;display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 12px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid rgba(255,255,255,.10);background:rgba(255,255,255,.045);color:rgba(215,224,244,.72);}
.dd-pill i{width:7px;height:7px;border-radius:50%;background:#7d8799;}
.dd-pill.on{border-color:rgba(84,226,183,.28);background:rgba(68,220,170,.09);color:#9ff1d5;}
.dd-pill.on i{background:#52e0b4;box-shadow:0 0 9px rgba(80,230,180,.75);}
.dd-card{border-radius:16px;border:1px solid rgba(255,255,255,.085);background:linear-gradient(180deg,rgba(255,255,255,.052),rgba(255,255,255,.026));padding:15px 16px;margin-top:12px;box-shadow:inset 0 1px 0 rgba(255,255,255,.04);}
.dd-card.master{display:flex;align-items:center;justify-content:space-between;gap:18px;border-color:rgba(105,170,255,.16);background:linear-gradient(115deg,rgba(90,150,255,.10),rgba(255,255,255,.026) 52%);}
.dd-card.off{opacity:.55;}
.dd-card-title{font-size:14px;font-weight:650;color:#f2f6ff;}
.dd-card-desc{margin-top:5px;font-size:12px;line-height:1.5;color:rgba(192,204,230,.55);}
.dd-switch{appearance:none;-webkit-appearance:none;border:0;padding:0;margin:0;flex:none;width:46px;height:26px;border-radius:999px;background:rgba(255,255,255,.14);position:relative;cursor:pointer;transition:background .2s ease,box-shadow .2s ease;outline:none;}
.dd-switch:focus-visible{box-shadow:0 0 0 3px rgba(120,170,255,.35);}
.dd-switch:after{content:"";position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.42);transition:transform .26s cubic-bezier(.32,1.26,.36,1);}
.dd-switch.on{background:linear-gradient(180deg,#7bc9ff,#4c98ff);box-shadow:0 0 14px rgba(80,155,255,.40);}
.dd-switch.on:after{transform:translateX(20px);}
.dd-switch:disabled{opacity:.45;cursor:default;}
.dd-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px;}
.dd-stat{border-radius:14px;border:1px solid rgba(255,255,255,.075);background:rgba(255,255,255,.032);padding:12px 13px;min-width:0;}
.dd-stat-k{font-size:11px;font-weight:600;letter-spacing:.7px;color:rgba(170,190,230,.58);}
.dd-stat-v{margin-top:7px;font-size:14px;font-weight:600;color:#eef4ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.dd-stat-v.good{color:#7be6c1;}
.dd-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px;}
.dd-row + .dd-row{border-top:1px solid rgba(255,255,255,.06);}
.dd-row-l b{display:block;font-size:13px;font-weight:600;color:#edf2ff;}
.dd-row-l span{display:block;margin-top:3px;font-size:11.5px;color:rgba(188,200,228,.50);}
.dd-slider{display:flex;align-items:center;gap:14px;padding-top:10px;margin-top:2px;border-top:1px solid rgba(255,255,255,.06);}
.dd-slider label{flex:none;width:86px;font-size:13px;font-weight:600;color:#edf2ff;}
.dd-range{-webkit-appearance:none;appearance:none;flex:1;min-width:0;height:28px;margin:0;background:transparent;cursor:pointer;--p:50%;}
.dd-range::-webkit-slider-runnable-track{height:22px;border-radius:999px;background:linear-gradient(90deg,#69c8ff 0%,#668cff 100%) 0 0 / var(--p,50%) 100% no-repeat,rgba(255,255,255,.095);box-shadow:inset 0 0 0 1px rgba(255,255,255,.10),inset 0 2px 5px rgba(0,0,0,.30);}
.dd-range::-webkit-slider-thumb{-webkit-appearance:none;width:34px;height:22px;margin-top:0;border-radius:999px;border:0;background:linear-gradient(90deg,transparent 12px,rgba(88,118,190,.42) 13px 14px,transparent 15px,transparent 19px,rgba(88,118,190,.42) 20px 21px,transparent 22px),linear-gradient(180deg,#ffffff 0%,#e8f0fc 100%);box-shadow:0 1px 3px rgba(0,0,0,.48),inset 0 -1px 1px rgba(0,0,0,.10),inset 0 1px 0 rgba(255,255,255,.96);transition:box-shadow .18s ease,transform .2s cubic-bezier(.32,1.26,.36,1);}
.dd-range:hover::-webkit-slider-thumb{box-shadow:0 1px 3px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.96),0 0 14px rgba(140,190,255,.60);}
.dd-range:active::-webkit-slider-thumb{transform:scale(1.04);}
.dd-range:disabled{opacity:.45;cursor:default;}
.dd-range::-moz-range-track{height:22px;border-radius:999px;background:rgba(255,255,255,.095);box-shadow:inset 0 0 0 1px rgba(255,255,255,.10);}
.dd-range::-moz-range-progress{height:22px;border-radius:999px;background:linear-gradient(90deg,#69c8ff,#668cff);}
.dd-range::-moz-range-thumb{width:34px;height:22px;border:0;border-radius:999px;background:linear-gradient(180deg,#fff,#e8f0fc);box-shadow:0 1px 3px rgba(0,0,0,.48);}
.dd-slider output{flex:none;min-width:70px;text-align:center;padding:6px 9px;border-radius:999px;background:rgba(255,255,255,.06);box-shadow:inset 0 0 0 1px rgba(255,255,255,.055);font-size:11.5px;font-weight:600;color:#dce8ff;font-variant-numeric:tabular-nums;white-space:nowrap;}
.dd-select,.dd-input{height:32px;box-sizing:border-box;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#edf2ff;font-size:12px;padding:0 10px;outline:none;max-width:240px;}
.dd-input{width:220px;}.dd-select{width:200px;}
.dd-select option{color:#15171c;background:#fff;}
.dd-btn{flex:none;height:32px;padding:0 14px;border-radius:9px;border:1px solid rgba(120,170,255,.35);background:rgba(80,140,255,.18);color:#eaf2ff;font-size:12px;font-weight:600;cursor:pointer;}
.dd-btn:hover{background:rgba(80,140,255,.28);}
.dd-btn:disabled{opacity:.45;cursor:default;}
.dd-foot{display:flex;justify-content:space-between;gap:12px;margin-top:14px;padding:0 3px;font-size:11.5px;color:rgba(184,198,228,.48);line-height:1.5;}
.dd-saved{color:#7be6c1;white-space:nowrap;}
@media(max-width:620px){.dd-grid{grid-template-columns:1fr;}}
`;
    function DeepDiveGlyph(props) { const s = props && props.size ? props.size : 22; const mono = !!(props && props.mono); const gid = 'ddwg' + s + (mono ? 'm' : 'c'); const fill = mono ? 'currentColor' : 'url(#' + gid + ')'; const bars = [[2.9,10,4.2,.62],[6.8,7.2,9.6,.82],[10.7,4.6,14.8,1],[14.6,7.2,9.6,.82],[18.5,10,4.2,.62]]; return h('svg', { width: s, height: s, viewBox: '0 0 24 24', 'aria-hidden': true }, mono ? null : h('defs', null, h('linearGradient', { id: gid, x1: '0', y1: '0', x2: '1', y2: '1' }, h('stop', { offset: '0%', stopColor: '#d6f3ff' }), h('stop', { offset: '100%', stopColor: '#6ea9ff' }))), bars.map(function (b, i) { return h('rect', { key: i, x: b[0], y: b[1], width: 2.4, height: b[2], rx: 1.2, fill: fill, fillOpacity: b[3] }); })); }
    function Switch(props) { return h('button', { type: 'button', role: 'switch', 'aria-checked': !!props.checked, 'aria-label': props.label || '', disabled: !!props.disabled, className: 'dd-switch' + (props.checked ? ' on' : ''), onClick: function () { if (!props.disabled && props.onChange) props.onChange(!props.checked); } }); }
    function DeepDiveSection() {
      const [st, setSt] = useState({ ok: false, enabled: true, state: 'offline', owner: '', bridge: false, turn: false });
      const [cfg, setCfg] = useState(null); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState(''); const [models, setModels] = useState([]); const [vp, setVp] = useState({ speakers: [], threshold: 0.45 }); const [enrolling, setEnrolling] = useState(false); const [enrollMsg, setEnrollMsg] = useState('');
      const timerRef = useRef(null);
      async function refresh() { const a = await api('status'); if (a && a.ok) setSt(a); const b = await api('config'); if (b && b.ok) setCfg(b); const v = await api('voiceprints'); if (v && v.ok) setVp(v); }
      useEffect(function () { let alive = true; refresh(); api('models').then(function (r) { if (alive && r && r.ok) setModels(r.models || []); }); const t = setInterval(refresh, 1400); return function () { alive = false; clearInterval(t); if (timerRef.current) clearTimeout(timerRef.current); }; }, []);
      async function patch(p) { setBusy(true); const r = await api('settings', p); if (r && r.ok) { const b = await api('config'); if (b && b.ok) setCfg(b); const a = await api('status'); if (a && a.ok) setSt(a); setSaved('已保存'); setTimeout(function () { setSaved(''); }, 1700); } else setSaved('保存失败，请重试'); setBusy(false); }
      function local(k, v) { setCfg(function (old) { return Object.assign({}, old || {}, { [k]: v }); }); if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = setTimeout(function () { patch({ [k]: v }); }, 220); }
      const enabled = st.enabled !== false; const c = cfg || { sensitivity: 50, musicFilter: true, realtime: true };
      const stateText = !enabled ? '已关闭' : ({ speaking: '在说', listening: '在听', thinking: '在想', acting: '动手', idle: '待命', offline: '离线' }[st.state] || st.state || '离线');
      const sens = Math.max(0, Math.min(100, Math.round(Number(c.sensitivity) || 0)));
      const sensTxt = (sens < 35 ? '保守' : sens < 65 ? '标准' : '灵敏') + ' ' + sens;
      return h('div', { className: 'dd-set' },
        h('style', null, SECTION_CSS),
        h('div', { className: 'dd-hero' },
          h('div', { className: 'dd-hero-l' }, h('div', { className: 'dd-mark', 'aria-hidden': true }, h(DeepDiveGlyph, { size: 23 })), h('div', null, h('div', { className: 'dd-title' }, 'DeepDive'), null)),
          h('div', { className: 'dd-pill' + (enabled ? ' on' : '') }, h('i'), enabled ? '运行中' : '已关闭')),
        h('div', { className: 'dd-card master' },
          h('div', null, h('div', { className: 'dd-card-title' }, '启用 DeepDive')),
          h(Switch, { checked: enabled, disabled: busy, label: '启用 DeepDive', onChange: function (v) { setSt(Object.assign({}, st, { enabled: v })); patch({ enabled: v }); } })),
        h('div', { className: 'dd-grid' },
          h('div', { className: 'dd-stat' }, h('div', { className: 'dd-stat-k' }, '当前状态'), h('div', { className: 'dd-stat-v' + (enabled ? ' good' : '') }, stateText)),
          h('div', { className: 'dd-stat' }, h('div', { className: 'dd-stat-k' }, '桌面端'), h('div', { className: 'dd-stat-v' }, !enabled ? '已关闭' : (st.owner === 'desktop' ? '在线' : st.owner === 'host' ? '宿主接管' : '未运行'))),
          h('div', { className: 'dd-stat' }, h('div', { className: 'dd-stat-k' }, '会话桥'), h('div', { className: 'dd-stat-v' + (st.bridge && enabled ? ' good' : '') }, !enabled ? '已停止' : (st.bridge ? '已连接' : '未连接')))),
        h('div', { className: 'dd-card' + (enabled ? '' : ' off') },
          h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '实时对话')), h(Switch, { checked: c.realtime !== false, disabled: !enabled || busy, label: '实时对话', onChange: function (v) { setCfg(Object.assign({}, c, { realtime: v })); patch({ realtime: v }); } })),
          h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '背景音乐过滤')), h(Switch, { checked: c.musicFilter !== false, disabled: !enabled || busy, label: '背景音乐过滤', onChange: function (v) { setCfg(Object.assign({}, c, { musicFilter: v })); patch({ musicFilter: v }); } })),
          h('div', { className: 'dd-slider' }, h('label', { htmlFor: 'dd-sens' }, '识别灵敏度'), h('input', { id: 'dd-sens', className: 'dd-range', type: 'range', min: 0, max: 100, step: 1, value: sens, disabled: !enabled || busy, style: { '--p': sens + '%' }, onChange: function (e) { local('sensitivity', Number(e.target.value)); } }), h('output', null, sensTxt))),
        h('div', { className: 'dd-card' + (enabled ? '' : ' off') },
          h('div', { className: 'dd-card-title' }, '声纹录入'),
          h('div', { className: 'dd-card-desc' }, 'DeepDive 只响应登记过的声音。首次使用（或换了麦克风/人）请点下面的按钮，对着麦克风自然说 5 秒话完成录入。'),
          h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '已登记声纹'), h('span', null, (vp.speakers && vp.speakers.length) ? ('已登记：' + vp.speakers.join('、')) : '未登记，语音不会触发（先录入）')), h('button', { type: 'button', className: 'dd-btn', disabled: busy || enrolling || !enabled, onClick: async function () { setEnrolling(true); setEnrollMsg('正在录音 5 秒，请对着麦克风说话…'); const nm = (vp.speakers && vp.speakers[0]) || '本人'; const r = await api('enroll', { name: nm, seconds: 5 }); if (r && r.ok) { setVp({ speakers: r.speakers || [nm], threshold: r.threshold || 0.45 }); setEnrollMsg('录入成功：' + r.speaker + '，说唤醒词试试'); } else { setEnrollMsg((r && (r.message || r.code)) || '录入失败'); } setEnrolling(false); } }, enrolling ? '录入中…' : '录入声纹（5 秒）')),
          enrollMsg ? h('div', { className: 'dd-card-desc' }, enrollMsg) : null,
          h('div', { className: 'dd-card-desc' }, '步骤：1) 点按钮并允许麦克风 2) 自然说话 5 秒 3) 成功提示后，说唤醒词「DeepDive」开始对话。'),
        ),
        h('div', { className: 'dd-card' + (enabled ? '' : ' off') },
          h('div', { className: 'dd-card-title' }, '第一层智能体'),
          h('div', { className: 'dd-card-desc' }, '前置智能体：调用 DSH 已配置的模型，可思考、查任务进度、把任务送进当前会话、停止任务或直接答复；也可以自己填 API Key。'),
          h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '语音聊天（第一层）'), h('span', null, '直接对话 / 查进度 / 派任务进当前会话 / 停止任务')), h(Switch, { checked: c.voiceChat !== false, disabled: !enabled || busy, label: '语音聊天（第一层）', onChange: function (v) { setCfg(Object.assign({}, c, { voiceChat: v })); patch({ voiceChat: v }); } })),
          h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '模型来源'), h('span', null, '选择已配置的官方模型，或用自定义 API')), h('select', { className: 'dd-select', value: c.firstMode === 'custom' ? 'custom' : 'dsh', disabled: busy, onChange: function (e) { const v = e.target.value; setCfg(Object.assign({}, c, { firstMode: v })); patch({ firstMode: v }); } }, h('option', { value: 'dsh' }, 'DSH 已配置模型'), h('option', { value: 'custom' }, '自定义 API'))),
          c.firstMode === 'custom' ? h('div', null,
            h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, 'API Base URL')), h('input', { key: 'u' + (c.customBaseUrl || ''), className: 'dd-input', type: 'text', defaultValue: c.customBaseUrl || 'https://api.deepseek.com', placeholder: 'https://api.deepseek.com', disabled: busy, onBlur: function (e) { patch({ customBaseUrl: e.target.value.trim() }); } })),
            h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '模型')), h('input', { key: 'm' + (c.customModel || ''), className: 'dd-input', type: 'text', defaultValue: c.customModel || 'deepseek-v4-flash-vision-exp', placeholder: 'deepseek-v4-flash-vision-exp', disabled: busy, onBlur: function (e) { patch({ customModel: e.target.value.trim() }); } })),
            h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, 'API Key')), h('input', { key: 'k' + (c.hasCustomKey ? '1' : '0'), className: 'dd-input', type: 'password', defaultValue: '', placeholder: c.hasCustomKey ? '已保存（留空不改）' : 'sk-...', disabled: busy, onBlur: function (e) { const v = e.target.value.trim(); if (v) { e.target.value = ''; patch({ customApiKey: v }); } } }))
          ) : h('div', { className: 'dd-row' }, h('div', { className: 'dd-row-l' }, h('b', null, '选择模型'), h('span', null, '来自 DSH 已配置的官方 DeepSeek 模型')), h('select', { className: 'dd-select', value: (c.firstProvider && c.firstModel) ? (c.firstProvider + '/' + c.firstModel) : '', disabled: busy, onChange: function (e) { const val = e.target.value; if (!val) { setCfg(Object.assign({}, c, { firstProvider: '', firstModel: '' })); patch({ firstProvider: '', firstModel: '' }); return; } const i = val.indexOf('/'); const p = { firstProvider: val.slice(0, i), firstModel: val.slice(i + 1) }; setCfg(Object.assign({}, c, p)); patch(p); } }, h('option', { value: '' }, '自动（官方 v4-flash）'), (models || []).map(function (m) { const val = m.provider + '/' + m.model; return h('option', { key: val, value: val }, (m.name || m.model) + ' · ' + m.provider); }))),
        ),
        saved ? h('div', { className: 'dd-foot' }, h('span', { className: 'dd-saved' }, saved)) : null);
    }
    function SectionIcon(props) { return h(DeepDiveGlyph, { size: props && props.size ? props.size : 16, mono: true }); }

    return { inject: ['slots', 'sessions'], apply: function (ctx) {
      rt.ctx = ctx;
      ctx.effect(function () {
        const ds = [];
        try { ds.push(ctx.slots.inject('conversation.chat.assistant-actions', function () { return ctx.slots.register({ name: 'conversation.chat.assistant-actions', id: 'deepdive-tap', order: 33 }, SessionTap); })); } catch (e) {}
        try { ds.push(ctx.slots.inject('settings.section', function () { return ctx.slots.register({ name: 'settings.section', id: 'deepdive', order: 56, label: function () { return 'DeepDive'; } }, DeepDiveSection); })); } catch (e) {}
        try { ds.push(ctx.slots.inject('settings.section.icon', function () { return ctx.slots.register({ name: 'settings.section.icon', id: 'deepdive', order: 56, label: function () { return 'DeepDive'; } }, SectionIcon); })); } catch (e) {}
        start();
        return function () { ds.forEach(function (d) { try { d(); } catch (e) {} }); started = false; };
      }, 'deepdive thin client');
    } };
  }
});
