# voice-call

随 DeepDive 插件打包的语音脚本集合，不依赖外部目录：

| 文件 | 作用 |
|---|---|
| `ear.py` | 麦克风拾音、VAD 切句、电平输出、写入临时 wav 与事件 |
| `judge_daemon.js` | 声纹过滤 + SenseVoice 本机转写，写出 `events.jsonl` |
| `say.py` | 文本朗读（edge-tts → wav → 播放；失败回退本机 SAPI） |
| `voice_train.py` | 麦克风设备列表、采集声纹样本 wav |
| `enroll.js` | 从 wav 提取 3D-Speaker 声纹并写入 `voiceprints.json` |

运行目录由环境变量指定（插件宿主会传入）：

- `DEEPDIVE_RUNTIME`：运行态与临时文件目录（默认 `~/.dsh/deepdive/runtime`）
- `DEEPDIVE_DATA`：声纹库目录（默认 `~/.dsh/deepdive/voice`）
- `DEEPDIVE_VENDOR` / `DEEPDIVE_MODELS`：随包的 sherpa-onnx 运行时与模型目录（默认 `plugin/vendor`）

脚本本身不含个人声纹或密钥；声纹在首次使用时通过设置页「声纹录入」生成。
