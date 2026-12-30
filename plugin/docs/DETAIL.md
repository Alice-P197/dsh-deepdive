# DeepDive

DSH 常驻语音桥：本地麦克风拾音 → 声纹识别（只响应登记过的声音）→ SenseVoice 本机转写 → 第一层前置智能体（DSH 已配置模型 + 思考 + 工具循环）→ 直接回复/查进度/派任务进当前会话/停止任务 → 朗读回复。

## 安装

- 用 DSH 插件管理器安装发布包 `local-deepdive-0.3.0.tgz`（或 `cd plugin && npm pack` 后安装生成的 tgz）。
- 目前仅 Windows；需要 Python 3（`numpy`、`sounddevice`、`scipy`、`edge-tts`、`pywin32`）与 PATH 中的 `ffmpeg`。sherpa-onnx 运行时与模型已随包。
- Electron：宿主启用后自动拉起随包的原版灵动岛（`plugin/island/`，独立透明 Electron 浮窗，不在 DSH 窗口内）。本机没有 Electron 时会自动下载到 `~/.dsh/deepdive/electron`（约 100–200MB）；也可用环境变量 `DEEPDIVE_ELECTRON_PATH` 指定已有 `electron.exe`。
- 安装后在 设置 → DeepDive 打开「启用 DeepDive」。

## 首次使用：录入声纹（必做）

DeepDive 只响应登记过的声音，没有声纹不会触发。

1. 打开 设置 → DeepDive →「声纹录入」。
2. 点「录入声纹（5 秒）」，允许麦克风。
3. 对着麦克风自然说 5 秒话，等提示“录入成功”。
4. 说唤醒词「DeepDive」开始对话。

设置页会显示已登记的声纹名字；换人/换麦克风请重新录入。

## 第一层语音模型（前置智能体）

设置 → DeepDive →「第一层语音模型」：

- **DSH 已配置模型**：列出 DSH 里已配置的官方 DeepSeek 模型，默认自动选 v4-flash，不用另填 Key。
- **自定义 API**：填 Base URL、模型名、API Key（OpenAI 兼容 `/chat/completions`）。

自定义 API Key 明文保存在 `~/.dsh/deepdive/runtime/settings.json`（仅本机）。

它不只做闲聊，还会按需调用工具（由 DeepDive 宿主执行）：

- `get_status`：查询当前会话是否在跑、执行步骤、最近输出、队列/待输入；
- `send_to_session`：把整理好的任务或消息送进当前 DSH 会话（会话忙时用 steer 插入同一任务）；
- `stop_task`：取消当前会话正在跑的任务；
- `reply`：直接对用户说话（语音朗读）；
- `look_camera`：抓摄像头一帧，交给当前 DSH 会话的智能体观察（需先在灵动岛设置面板打开「摄像头权限」）。
- `switch_screen`：切换预览/感知的显示器（会同时清除 CUA 目标窗口，回到桌面画面）。

第一层默认能“看屏”：宿主把灵动岛实时画面每 0.9 秒保存为 `runtime/screen_latest.jpg`，调用模型时作为图像附件带上（附件服务 `attachments.saveImages`），所以“屏幕上是什么”由视觉模型直接看图回答；状态快照里的 `screen` 带当前显示器编号、画面名称和 `cua` 标记（是否 CUA 窗口画面）。

模型支持推理时，会按模型元数据启用 `reasoningEffort`（取最低推理档以保证前置响应速度）；每次用户消息附带实时状态快照，进度类问题通常一轮完成。

## 桌面灵动岛（原版 Electron 浮窗）

- 启用后，宿主自动启动随包的原版 Electron 灵动岛：一个独立透明、置顶的桌面浮窗，**不在 DSH 窗口内**，可以拖到桌面任意位置，也支持多显示器。
- 待命时是 128px 的「小眼睛」，工作循环时变形成灵动岛胶囊；状态为 **听 / 想 / 看 / 做 / 说**，各带动态图标与对应颜色的声音纹路，空闲后自动收回小眼睛。
- 工作态下方跟随一条实时屏幕视频流（默认跟随灵动岛所在屏幕），回到空闲自动收起；可在预览里点「屏幕 1/2」切换显示器，点「×」或灵动岛设置面板的「屏幕预览」开关关闭。
- 视频流也是感知源：画面帧（640px JPEG，约 0.9 秒一帧）写入 `~/.dsh/deepdive/runtime/screen_latest.jpg` + `screen_latest.json`，供第一层模型看图；关掉预览就不采集。
- CUA 窗口联动：DSH 官方 CUA 提交操作时，宿主写 `runtime/cua_target.json`（`appName` / `windowId`，操作完成后用 `finished` 的 `windowId` 补全）；灵动岛匹配该应用窗口并用 `desktopCapturer` 的窗口源拉一条窗口视频流（匹配不到或窗口流失败自动退回桌面流），预览显示「CUA · 应用名」。
- 前台窗口兜底：接管期间若没有 CUA 目标窗口，灵动岛主进程运行一个轻量前台窗口监视器（`fgwin.ps1`，只在接管期间启动，退出即停），把当前前台窗口写入 `runtime/foreground_window.json`，预览自动跟到被操作的应用窗口（显示「窗口 · 标题」）。
- 电脑接管：CUA 操作进行期间宿主写 `runtime/takeover.json`，灵动岛变红并显示「电脑接管中 · 按 Ctrl+Alt+F8 退出」，系统通知同步提示；全局快捷键 `Ctrl+Alt+F8` 写 `runtime/stop.req`，宿主立即取消当前任务并回到桌面预览。
- 小眼睛可拖到任意位置；灵动岛可吸附顶部/右侧边缘或自由摆放；位置会记住。齿轮按钮打开原版设置面板（音色、语速、音量、唤醒词、灵敏度、音乐过滤、麦克风、声纹录制等）。
- 启用/禁用与宿主同步：设置里关闭「启用 DeepDive」后浮窗自动隐藏，重新打开再显示。

## 感知与 CUA

- `看` 状态来自 DSH 官方 CUA 的 `cua/operation-submit` 事件：读取/截图/观察类操作显示「看」，输入/点击类显示「做」。
- 摄像头：灵动岛设置面板的「摄像头权限」打开后可用 `camcap.py` 抓帧（`look_camera` 或岛内预览）；未开启时 `camcap.py` 会拒绝并返回 `camera-off`。
- 电脑键鼠不在 DeepDive 里实现：任务交给当前 DSH 会话的智能体，由 DSH 官方 CUA / 工具链执行。官方 `cua_run_code` / `cua` 只在带 CUA 的 Agent 预设（Standard / Creator 等）中挂载，Chat 预设默认没有；要语音直接驱动官方 CUA，目标会话需使用带 CUA 的预设。

## 行为

- 闲聊 / 简单问答：第一层直接 `reply`，由本地 TTS 朗读，不进入 DSH 会话。
- 查进度：第一层先 `get_status` 拿当前会话状态，再根据结果 `reply`，不编造。
- 办事 / 长任务 / CUA：第一层用 `send_to_session` 把任务送进当前 DSH 会话（当前打开的会话，含新建空白会话；不会固定旧会话），后续步骤与最终回复按原流程处理；DSH 窗口不开也能跑。
- 看摄像头：用户要求看摄像头时，第一层调用 `look_camera` 抓一帧并送进当前会话，由会话的智能体观察。
- 接入会话（连续对话）：灵动岛上的「接入会话」打开后常驻生效，宿主自动保持通话监听，不需要每句都说唤醒词；语音仍先由第一层处理（闲聊、查进度、派任务、停止），不会把闲聊原文倒进当前会话。只有关闭「语音聊天（第一层）」时才由接入会话直通当前会话。
- 停止：说「停一下 / 停下 / 停止 / 别做了 / 取消任务」或挂断，会调用会话取消接口停掉当前任务。
- 打断：朗读期间（`runtime/mute.flag` 存在）耳朵仍检测说话（阈值取 `max(0.060, floor*3.2, 播放电平中位数*2.4)` 并要求持续 0.24 秒，避免把自己播报的回声当成你）；一旦触发就写 `runtime/barge.req`，宿主和灵动岛立刻杀掉正在朗读的 `say.py`、清掉 `mute.flag` 和排队的回复，耳朵同时把这句话接着收成正常 clip 交给判官/第一层。

## 隐私

- 语音转写在本地 SenseVoice 完成；声纹库只存本机 `~/.dsh/deepdive/voice/voiceprints.json`。
- 朗读（edge-tts）会把待朗读文本发到微软在线 TTS，失败时回退本机 SAPI。
- 临时录音在转写完成后删除。
- 摄像头画面只在本机抓取/传给当前 DSH 会话；需要灵动岛设置里的「摄像头权限」显式打开。

不依赖任何外部脚本目录或本机绝对路径。
