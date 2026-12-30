// judge_daemon v3.3：clips -> 声纹先筛 -> SenseVoice 转写 -> runtime/events.jsonl + call.log
// 背景音乐/电视过滤：先做 3D-Speaker 声纹，不是主人就不跑 ASR；partial 只保留最新；实时模式 100ms 轮询。
const path = require('path'); const fs = require('fs');
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const VENDOR = process.env.DEEPDIVE_VENDOR || path.join(PLUGIN_ROOT, 'vendor');
const MODELS = process.env.DEEPDIVE_MODELS || path.join(VENDOR, 'models');
const m = require(path.join(VENDOR, 'node_modules', 'sherpa-onnx-node')); const sherpa = m.default || m;
const base = path.join(MODELS, 'sensevoice', 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17');
const HERE = __dirname; const RT = process.env.DEEPDIVE_RUNTIME || path.join(HERE, 'runtime'); const CLIPS = path.join(RT, 'clips');
for (const d of [RT, CLIPS]) fs.mkdirSync(d, { recursive: true });
const VPF = path.join(process.env.DEEPDIVE_DATA || path.join(HERE, 'data'), 'voiceprints.json'); const SET = path.join(RT, 'settings.json');
function loadVp() { try { if (!fs.existsSync(VPF)) { fs.mkdirSync(path.dirname(VPF), { recursive: true }); fs.writeFileSync(VPF, JSON.stringify({ threshold: 0.42, speakers: [] }), 'utf8'); } } catch (e) {} const v = JSON.parse(fs.readFileSync(VPF, 'utf8')); return { threshold: v.threshold || 0.42, speakers: (v.speakers || []).map(s => ({ name: s.name, e: Float32Array.from(s.embedding) })) }; }
let VP = loadVp();
try { fs.watchFile(VPF, { interval: 1500 }, () => { try { VP = loadVp(); console.log('VP_RELOAD n=' + VP.speakers.length); } catch (e) {} }); } catch (e) {}
let CFG = { sensitivity: 50, musicFilter: true, realtime: true, enabled: true }, cfgMt = 0;
function loadCfg(force) { try { const st = fs.statSync(SET); if (force || st.mtimeMs !== cfgMt) { cfgMt = st.mtimeMs; const v = JSON.parse(fs.readFileSync(SET, 'utf8')); CFG = { sensitivity: Number(v.sensitivity === undefined ? 50 : v.sensitivity), musicFilter: v.musicFilter !== false, realtime: v.realtime !== false, enabled: v.enabled !== false }; console.log('JUDGE_CFG ' + JSON.stringify(CFG)); } } catch (e) {} }
loadCfg(true);
const rec = new sherpa.OfflineRecognizer({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { senseVoice: { model: path.join(base, 'model.int8.onnx'), language: 'zh', useInverseTextNormalization: 1 }, tokens: path.join(base, 'tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0 } });
const ex = new sherpa.SpeakerEmbeddingExtractor({ model: path.join(MODELS, 'speaker', '3dspeaker_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx'), numThreads: 1, debug: false, provider: 'cpu' });
function norm(v) { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[i] / n; return o; }
function cos(a, b) { const L = Math.min(a.length, b.length); let d = 0, na = 0, nb = 0; for (let i = 0; i < L; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return d / Math.sqrt(na * nb); }
function embed(w) { try { const s = ex.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); s.inputFinished(); if (!ex.isReady(s)) return null; return norm(Float32Array.from(ex.compute(s, false))); } catch (e) { return null; } }
function bestSpeaker(e) { if (!e) return { sim: NaN, who: null, bestName: '' }; let best = -2, bestName = ''; for (const sp of VP.speakers) { const c = cos(e, sp.e); if (c > best) { best = c; bestName = sp.name; } } return { sim: best, who: best >= VP.threshold ? bestName : null, bestName }; }
function transcribe(w) { try { const s = rec.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); rec.decode(s); return fixText(((rec.getResult(s) || {}).text || '').trim()); } catch (e) { return ''; } }
function stamp() { const d = new Date(); const p = n => String(n).padStart(2, '0'); return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
function emit(obj) { obj.ts = Math.round(Date.now() / 100) / 10; try { fs.appendFileSync(path.join(RT, 'events.jsonl'), JSON.stringify(obj) + '\n', 'utf8'); } catch (e) {} }
const FIXES = [];
function fixText(t){ let s=String(t||''); for(const [re,to] of FIXES) s=s.replace(re,to); return s; }
const seen = new Set(); let lastEmitText = '', lastEmitAt = 0, lastPartialText = '', lastPartialAt = 0;
console.log('DAEMON_READY speakers=' + VP.speakers.map(s => s.name).join(','));

function handleWave(f, n, st) {
  const w = sherpa.readWave(f, false); const durSec = w.samples.length / w.sampleRate; const dur = durSec.toFixed(1);
  const isWake = n.startsWith('wake_');
  // partial：只保留最新一张；先声纹再过 ASR，背景电视/音乐不花转写算力
  if (n.startsWith('partial_')) {
    const e = embed(w); const { sim } = bestSpeaker(e); const isOwnerVoice = !isNaN(sim) && sim >= VP.threshold * (CFG.musicFilter ? 0.98 : 0.95);
    if (isOwnerVoice && durSec >= 0.25) {
      const text = transcribe(w);
      if (text && !(text === lastPartialText && Date.now() - lastPartialAt < 1200)) { lastPartialText = text; lastPartialAt = Date.now(); emit({ type: 'partial', text }); }
    }
    return;
  }
  // 整句：太短直接丢；先声纹，非主人不转写（背景音乐过滤的关键）
  if (durSec < 0.35) { fs.appendFileSync(path.join(RT, 'call.log'), `[${stamp()}] skip ${n} dur=${dur} too_short\n`, 'utf8'); return; }
  const e = embed(w); const { sim, who: who0, bestName } = bestSpeaker(e);
  if (!who0) {
    fs.appendFileSync(path.join(RT, 'call.log'), `[${stamp()}] bg ${n} dur=${dur} sim=${isNaN(sim) ? 'na' : sim.toFixed(3)} best=${bestName}\n`, 'utf8');
    return;
  }
  const text = transcribe(w); const meaningful = text.replace(/[\s，。！？、,.!?~…\"'“”‘’：:；;—\-]/g, '').length >= 1;
  const who = meaningful ? who0 : null;
  const line = `[${stamp()}] ${who ? 'OWNER:' + who : 'bg'} ${n} dur=${dur} sim=${isNaN(sim) ? 'na' : sim.toFixed(3)} best=${bestName} | ${text}`;
  if (isWake) {
    console.log('WAKE? ' + line); emit({ type: 'wake', file: n, speaker: who, sim: isNaN(sim) ? null : Math.round(sim * 1000) / 1000, text, dur: parseFloat(dur) });
  } else {
    fs.appendFileSync(path.join(RT, 'call.log'), line + '\n', 'utf8'); console.log(line);
    if (who && text && !(text === lastEmitText && Date.now() - lastEmitAt < 6000)) { lastEmitText = text; lastEmitAt = Date.now(); emit({ type: 'heard', file: n, speaker: who, sim: isNaN(sim) ? null : Math.round(sim * 1000) / 1000, text, dur: parseFloat(dur) }); }
  }
}

async function tick() {
  loadCfg(false);
  if (!CFG.enabled) {
    try { for (const n of fs.readdirSync(CLIPS)) if (n.toLowerCase().endsWith('.wav')) { try { fs.unlinkSync(path.join(CLIPS, n)); } catch (e) {} } } catch (e) {}
    setTimeout(tick, 350); return;
  }
  let names = []; try { names = fs.readdirSync(CLIPS).filter(n => n.toLowerCase().endsWith('.wav') && !seen.has(n)); } catch (e) {}
  // 整句优先，partial 按新旧排在后面
  names.sort((a, b) => (a.startsWith('partial_') ? 1 : 0) - (b.startsWith('partial_') ? 1 : 0) || a.localeCompare(b));
  const newestPartial = names.filter(x => x.startsWith('partial_')).sort().pop() || '';
  for (const n of names) {
    const f = path.join(CLIPS, n);
    try {
      const st = fs.statSync(f); if (Date.now() - st.mtimeMs < 90) continue; // still being written
      if (n.startsWith('partial_') && newestPartial && n !== newestPartial) { try { fs.unlinkSync(f); } catch (e) {} continue; }
      seen.add(n);
      handleWave(f, n, st);
      try { fs.unlinkSync(f); } catch (e) {}
    } catch (e) { console.log('JUDGE_ERR', n, String(e).slice(0, 100)); try { fs.unlinkSync(f); } catch (e2) {} }
    finally { seen.delete(n); }
  }
  setTimeout(tick, CFG.realtime ? 100 : 200);
}
setTimeout(tick, 160);
