# 第三方组件与模型声明

本仓库的 `plugin/voice-call/` 脚本为 MIT；`plugin/vendor/` 下的运行时/模型与通过 Python 调用的库遵循各自上游许可证：

| 组件 | 版本/来源 | 许可证 |
|---|---|---|
| sherpa-onnx-node / sherpa-onnx-win-x64 | 2.0.4，https://github.com/k2-fsa/sherpa-onnx | Apache-2.0 |
| sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17 | https://github.com/k2-fsa/sherpa-onnx（模型目录自带 LICENSE/README） | 见模型目录 LICENSE |
| 3dspeaker_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx | 3D-Speaker，随 sherpa-onnx 模型发布 | 见上游许可证 |
| SenseVoice 模型 | https://github.com/FunAudioLLM/SenseVoice | 见模型目录 LICENSE |
| edge-tts（Python 包，运行时依赖） | 用户环境安装 | Apache-2.0/LGPL 等，见上游 |
| Electron（桌面灵动岛运行时，首次启用自动下载） | https://github.com/electron/electron | MIT |
| @electron/get / @electron-internal/extract-zip（npm 依赖） | npm registry | MIT / 见各自 LICENSE |
| Noto Sans SC 可变字体（`plugin/island/assets/fonts/NotoSansSC-VF.ttf`） | https://fonts.google.com/noto | SIL Open Font License 1.1 |

发布者应在 Release 附件中保留各上游 LICENSE 与 README 文件（`plugin/vendor/models/.../LICENSE` 已随包保留），并在发布前再次核对模型许可证允许再分发。
