// enroll.js v2 — 多声纹管理（3D-Speaker ERes2Net 512 维，余弦相似度）
//   node enroll.js add <名字> <wav...>    登记/覆盖一个说话人（≥5 秒干净语音最好）
//   node enroll.js list                   看已登记的人
//   node enroll.js remove <名字>          删除
//   node enroll.js score <wav...>         给一段话打分：跟每个已登记的人有多像
const path = require('path'); const fs = require('fs');
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const VENDOR = process.env.DEEPDIVE_VENDOR || path.join(PLUGIN_ROOT, 'vendor');
const MODELS = process.env.DEEPDIVE_MODELS || path.join(VENDOR, 'models');
const m = require(path.join(VENDOR, 'node_modules', 'sherpa-onnx-node')); const sherpa = m.default || m;
const VPF = path.join(process.env.DEEPDIVE_DATA || path.join(__dirname, 'data'), 'voiceprints.json');
const ex = new sherpa.SpeakerEmbeddingExtractor({ model: path.join(MODELS, 'speaker', '3dspeaker_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx'), numThreads: 1, debug: false, provider: 'cpu' });
function norm(v){ let n=0; for (const x of v) n+=x*x; n=Math.sqrt(n)||1; const o=new Float32Array(v.length); for(let i=0;i<v.length;i++) o[i]=v[i]/n; return o; }
function cos(a,b){ const L=Math.min(a.length,b.length); let d=0,na=0,nb=0; for(let i=0;i<L;i++){ d+=a[i]*b[i]; na+=a[i]*a[i]; nb+=b[i]*b[i]; } return d/Math.sqrt(na*nb); }
function emb(wavPath){ const w = sherpa.readWave(wavPath, false); if (w.samples.length / w.sampleRate < 0.8) throw new Error('太短<0.8s: ' + wavPath); const s = ex.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); s.inputFinished(); if (!ex.isReady(s)) throw new Error('提取失败'); return emb; }
function emb0(wavPath){ const w = sherpa.readWave(wavPath, false); if (w.samples.length / w.sampleRate < 0.8) throw new Error('too short (<0.8s): ' + wavPath); const s = ex.createStream(); s.acceptWaveform({ sampleRate: w.sampleRate, samples: w.samples }); s.inputFinished(); if (!ex.isReady(s)) throw new Error('embed failed'); return norm(Float32Array.from(ex.compute(s, false))); }
function load(){ try { if(!fs.existsSync(VPF)){ fs.mkdirSync(path.dirname(VPF),{recursive:true}); const d={threshold:0.4,speakers:[]}; fs.writeFileSync(VPF,JSON.stringify(d),'utf8'); return d; } }catch(e){} return JSON.parse(fs.readFileSync(VPF, 'utf8')); }
function save(v){ v.updated = new Date().toISOString(); fs.writeFileSync(VPF, JSON.stringify(v), 'utf8'); }
const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'list') { const v = load(); console.log('threshold', v.threshold, '| speakers:', v.speakers.map(s => s.name + '(dim ' + s.embedding.length + ')').join(', ') || '(none)'); }
else if (cmd === 'add') {
  const name = args[0]; const files = args.slice(1); if (!name || !files.length) { console.log('usage: node enroll.js add <name> <wav...>'); process.exit(1); }
  const es = files.map(f => emb0(f)); const avg = new Float32Array(es[0].length); for (const e of es) for (let i=0;i<avg.length;i++) avg[i]+=e[i]/es.length; const r = norm(avg);
  const v = load(); v.speakers = v.speakers.filter(s => s.name !== name); v.speakers.push({ name, embedding: Array.from(r), source: files.map(f => path.basename(f)).join('+'), added: new Date().toISOString() }); save(v);
  console.log('ADDED', name, 'from', es.length, 'sample(s); speakers=' + v.speakers.map(s => s.name).join(','));
}
else if (cmd === 'remove') { const v = load(); const before = v.speakers.length; v.speakers = v.speakers.filter(s => s.name !== args[0]); save(v); console.log('REMOVED', args[0], before - v.speakers.length, 'left', v.speakers.map(s => s.name).join(',')); }
else if (cmd === 'score') { const v = load(); for (const f of args) { const e = emb0(f); const row = v.speakers.map(s => s.name + '=' + cos(e, Float32Array.from(s.embedding)).toFixed(3)).join(' '); console.log(path.basename(f), row); } }
else console.log('usage: enroll.js add|list|remove|score ...');
