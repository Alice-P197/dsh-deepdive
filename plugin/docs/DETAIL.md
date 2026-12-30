# DeepDive

DSH 常驻语音桥：本地麦克风拾音 → 声纹识别（只响应登记过的声音）→ SenseVoice 本机转写 → 第一层快速模型对话/调度 → 需要办事时把文字送进当前 DSH 会话 → 朗读回复。

## 安装

- 用 DSH 插件管理器安装发布包 `local-deepdive-0.3.0.tgz`（或 `cd plugin && npm pack` 后安装生成的 tgz）。
- 目前仅 Windows；需要 Python 3（`numpy`、`sounddevice`、`scipy`、`edge-tts`、`pywin32`）与 PATH 中的 `ffmpeg`。sherpa-onnx 运行时与模型已随包。
- 安装后在 设置 → DeepDive 打开「启用 DeepDive」。

## 首次使用：录入声纹（必做）

DeepDive 只响应登记过的声音，没有声纹不会触发。

1. 打开 设置 → DeepDive →「声纹录入」。
2. 点「录入声纹（5 秒）」，允许麦克风。
3. 对着麦克风自然说 5 秒话，等提示“录入成功”。
4. 说唤醒词「DeepDive」开始对话。

设置页会显示已登记的声纹名字；换人/换麦克风请重新录入。

## 第一层语音模型

设置 → DeepDive →「第一层语音模型」：

- **DSH 已配置模型**：列出 DSH 里已配置的官方 DeepSeek 模型，默认自动选 v4-flash，不用另填 Key。
- **自定义 API**：填 Base URL、模型名、API Key（OpenAI 兼容 `/chat/completions`）。

自定义 API Key 明文保存在 `~/.dsh/deepdive/runtime/settings.json`（仅本机）。

## 行为

- 闲聊：第一层模型直接回答，由本地 TTS 朗读，不进入 DSH 会话。
- 办事：第一层模型整理任务文字，送进当前 DSH 会话（通过会话桥），后续步骤与回复按原流程处理。

## 隐私

- 语音转写在本地 SenseVoice 完成；声纹库只存本机 `~/.dsh/deepdive/voice/voiceprints.json`。
- 朗读（edge-tts）会把待朗读文本发到微软在线 TTS，失败时回退本机 SAPI。
- 临时录音在转写完成后删除。

不依赖任何外部脚本目录或本机绝对路径。
