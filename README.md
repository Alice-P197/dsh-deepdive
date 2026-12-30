# DeepDive

DeepDive 是一个运行在 **DeepSeek Harness（DSH）** 里的常驻语音桥插件：本地麦克风持续拾音，通过声纹确认说话人，本地转写后由第一层快模型直接语音聊天或把任务送进当前 DSH 会话，并把回复朗读出来。

## 功能

- 常驻拾音 + 声纹识别（只响应登记过的声音）
- 桌面灵动岛（原版 Electron 独立透明浮窗，**不在 DSH 窗口内**）：随插件自动启动，可拖到桌面任意位置/多显示器；待命时是 128px 的「小眼睛」，点击或在听/在想/动手/在说时变形成灵动岛胶囊，显示状态、声纹波形、字幕与步骤；位置会记住，设置面板也在这个浮窗里（齿轮按钮）
- 本地 SenseVoice 转写 + 3D-Speaker 声纹（sherpa-onnx，运行时与模型随插件打包）
- 第一层快速模型（默认 DSH 已配置的官方 DeepSeek v4-flash）：
  - 闲聊直接回答，不进入 DSH 会话
  - 需要读写文件、写代码、查资料、操作工具等的任务，自动转交当前 DSH 会话
- 设置页：启用开关、实时对话、背景音乐过滤、识别灵敏度、声纹录入引导、第一层模型选择/自定义 API
- 运行数据只写本机 `~/.dsh/deepdive/`

## 安装

### 方式 A：下载打包好的插件（推荐）

从 Releases 下载 `local-deepdive-0.3.0.tgz`，在 DSH 的插件管理器里安装它（`plugin_manager install_bundle`），然后在 设置 → DeepDive 打开开关。启用后 DSH 宿主会自动拉起随包的原版 Electron 灵动岛（桌面独立浮窗）。

### 方式 B：从源码打包

```powershell
cd plugin
npm pack --pack-destination ..\dist
```

得到 `local-deepdive-0.3.0.tgz` 后按方式 A 安装。

> `plugin/vendor/`（sherpa-onnx 运行时 + SenseVoice/3D-Speaker 模型，约 290MB）**不入 git**：请从仓库 Releases 的插件包获取，或本地放置到 `plugin/vendor/` 后再打包。

## 运行环境（目前仅 Windows）

- DSH（已在 0.4.0-rc.2 上验证）
- Python 3，并安装：`numpy`、`sounddevice`、`scipy`、`edge-tts`、`pywin32`（SAPI 兜底）
- `ffmpeg` 在 PATH 中（用于 TTS 的 mp3→wav 转换）
- 麦克风
- Electron：插件会自动准备（先找本机已有的 Electron，否则用 `@electron/get` 下载到 `~/.dsh/deepdive/electron`，约 100–200MB）；也可设环境变量 `DEEPDIVE_ELECTRON_PATH` 指向已有的 `electron.exe`。下载与启动记录在 `~/.dsh/deepdive/diag.log`

## 首次使用：录入声纹（必做）

DeepDive **只响应登记过的声音**，没有声纹时不会触发唤醒。

1. 打开 设置 → DeepDive。
2. 找到「声纹录入」卡片，点 **「录入声纹（5 秒）」**，允许麦克风。
3. 对着麦克风自然说 5 秒话，等待提示“录入成功”。
4. 说唤醒词 **DeepDive**（可在 `~/.dsh/deepdive/runtime/settings.json` 的 `wakeWords` 中改），开始对话。

设置页会显示当前已登记的声纹名字；换人使用请重新录入。

## 第一层语音模型配置

设置 → DeepDive →「第一层语音模型」：

- **DSH 已配置模型**：列出 DSH 里已配置的官方 DeepSeek 模型（默认自动选择 v4-flash），无需再填 Key。
- **自定义 API**：填 Base URL、模型名、API Key，走 OpenAI 兼容的 `/chat/completions`。
  - 示例 Base URL：`https://api.deepseek.com`
  - 示例模型：`deepseek-v4-flash-vision-exp`

> 自定义 API Key 会以明文保存在 `~/.dsh/deepdive/runtime/settings.json`，只在本机，不会上传。

## 隐私说明

- 语音转写在本机用 SenseVoice 完成；声纹数据只存本机 `~/.dsh/deepdive/voice/voiceprints.json`。
- 朗读默认用 edge-tts，会把待朗读文本发到微软在线 TTS；失败时回退本机 SAPI。
- 唤醒/分词临时音频在转写后会删除。

## 目录结构

```
plugin/                 DSH 插件包（可 npm pack 成 tgz）
  index.js              Host：路由、第一层模型、会话桥、声纹录入
  client.js             Client：DSH 设置页 UI
  island/               原版 Electron 桌面灵动岛（小眼睛 ⇄ 灵动岛，独立浮窗，不在 DSH 窗口内）
  voice-call/           麦/判官/朗读/声纹录入/声纹提取脚本
  vendor/               sherpa-onnx 运行时与模型（不入 git）
  locale/ docs/ icon.svg
LICENSE
THIRD-PARTY-NOTICES.md
```

## 许可证

插件代码 MIT；第三方组件与模型见 `THIRD-PARTY-NOTICES.md`。

## 作者

- DeepSeek
- Xiaohei ([Alice-P197](https://github.com/Alice-P197))

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
