# DeepDive

DeepDive 是一个运行在 **DeepSeek Harness（DSH）** 里的常驻语音桥插件：本地麦克风持续拾音，通过声纹确认说话人，本地转写后由前置智能体（调用 DSH 已配置模型，可思考、带工具）直接回答、查询任务进度、派任务进当前 DSH 会话或停止任务，并把回复朗读出来。

## 功能

- 常驻拾音 + 声纹识别（只响应登记过的声音）
- 桌面灵动岛（原版 Electron 独立透明浮窗，**不在 DSH 窗口内**）：随插件自动启动，可拖到桌面任意位置/多显示器；待命时是 128px 的「小眼睛」，工作循环时变形成灵动岛胶囊，显示 **听 / 想 / 看 / 做 / 说** 五态动态图标、声音纹路、字幕与步骤；工作态下方跟随实时屏幕画面预览（单条视频流，默认跟随灵动岛所在屏幕，可点预览里的「屏幕 1/2」切换显示器，点「×」或灵动岛设置里的「屏幕预览」开关可关掉）；位置会记住，设置面板也在这个浮窗里（齿轮按钮）
- 视频流就是模型的“眼睛”：工作态每 0.9 秒把当前画面（所选显示器，或 CUA 操作的目标窗口）存成最新帧，作为图像附件交给第一层模型；CUA 操作某个窗口时预览自动切到该窗口并显示「CUA · 应用名」，元数据带 `cua:true` 和窗口名
- 本地 SenseVoice 转写 + 3D-Speaker 声纹（sherpa-onnx，运行时与模型随插件打包）
- 第一层前置智能体（调用 DSH 已配置的模型；支持思考时自动启用推理强度，为响应速度默认取最低推理档）：
  - 直接回答闲聊，不进入 DSH 会话
- 工具循环：`get_status` 查询当前会话任务进度/步骤/最近输出（每次还会附带实时状态快照，问进度通常一轮就能答）；`send_to_session` 把任务或消息送进当前 DSH 会话（会话忙时以 steer 插入）；`stop_task` 停止当前任务；`reply` 直接回复；`look_camera` 抓摄像头一帧交给当前 DSH 会话的智能体观察；`switch_screen` 让第一层自己切换预览/感知的显示器（会同时清除 CUA 目标窗口）
- 第一层默认带当前屏幕最新一张图（`screen_latest.jpg`）回答“屏幕上是什么 / 看屏”这类问题；关闭「屏幕预览」设置后不采集画面
- 电脑接管提示：DSH 官方 CUA 执行键盘鼠标操作期间，灵动岛底部显示「电脑接管中 · 按 Ctrl+Alt+F8 退出」，系统通知也会提示；按全局快捷键 `Ctrl+Alt+F8` 立即取消当前任务并退出接管
- 接管期间预览窗口：优先显示官方 CUA 操作的目标窗口；没有 CUA 目标事件时（例如会话用其他桌面工具操作）自动跟随当前前台窗口（被操作的应用），退出接管后回到桌面流
  - 长任务、写代码、查资料、操作电脑、CUA（键盘/鼠标）等交给当前 DSH 会话的完整智能体执行（DSH 窗口不开也能跑）；电脑操作使用 DSH 官方 CUA / 工具链，DeepDive 不自己实现键鼠操作
  - 连续对话：灵动岛上的「接入会话」打开后常驻生效，自动保持通话监听，不需要每句都说唤醒词；打开一次即可连续说。连续期间语音仍先由第一层处理：闲聊直接回答、办事由第一层送进当前会话（当前打开的会话，含新建的空白会话）；只有关闭「语音聊天（第一层）」时才直通会话。
- 停止任务/挂断：说「停一下 / 停下 / 停止 / 别做了 / 取消任务」会取消当前会话正在跑的任务并留在连续对话；说「挂了吧」或点挂断会结束连续对话（同时取消任务），之后说唤醒词「DeepDive」可重新开始
- 打断：它朗读时你直接开口即可打断——检测到说话立刻停掉当前朗读、清空排队语音，并把你说的这句作为下一句输入（朗读期间用更高阈值检测，避免把自己的声音当成你）
- 摄像头与外设：灵动岛设置面板可打开摄像头权限并预览；前置智能体可用 `look_camera` 感知摄像头画面。官方 CUA（`cua_run_code` / `cua`）按会话的 Agent 预设挂载（Standard / Creator 等有；Chat 预设默认不挂），语音任务发进当前会话后由该会话的 DSH 官方工具链执行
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
