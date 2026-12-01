# Genshin MIDI Player / 风物琴师

Windows 原生 WPF 桌面项目。此仓库是后续开发的唯一工作目录；`genshin-midi-studio` 保留为迁移对照，不再修改。

## 运行

发布目录 `dist/GenshinMidiPlayer` 整体复制到目标电脑，双击 `GenshinMidiPlayer.exe`。
正式版本启动时通过 EXE 清单申请管理员权限，Windows UAC 需要用户确认。
无需安装 Node.js 或 .NET；发布目录已携带运行时。不要单独移动 EXE。

选择 MIDI 文件夹，单击歌曲自动载入；选择完整曲谱、动态突出旋律或仅主旋律。
支持诗琴/小号实录试听、音轨选择、暂停、跳转、速度调节、键位高亮与游戏按键输出。
实际演奏有 3 秒准备时间，切换到游戏乐器界面后演奏，F8 停止。
取消管理员授权时不会启动正式版本。调试版本或 `--offline` 可用于无键盘输出的验证。

## 架构

- `desktop/`：WPF 原生控件、音符绘制、音频播放、文件夹选择。
- `engine/src/desktop-rpc.js`：JSON Lines 标准输入/输出通信；不启动 HTTP 服务。
- `engine/src/`：迁移保留的 MIDI 解析、转谱、动态声部、模拟音色与实际演奏算法。
- `engine/native/`：现阶段保留的 Windows SendInput / 全局热键桥接。
- `assets/`：经过验证的 21 键诗琴与 14 键小号实录资源。
- `engine/test/`：迁移的算法回归测试。
- `scripts/`：构建、发布和离线验证。

缓存音频及用户设置写入 `%LOCALAPPDATA%/GenshinMidiPlayer`。
Node 引擎仅作为受桌面进程管理的子进程，界面关闭时停止按键并退出。
当前已迁移日常选曲、试听和演奏流程；重新采样、系统回环录音和历史研究页面暂未迁入桌面版。
当前试听播放使用 WPF MediaPlayer；变速时的音高保持需要单独听感验收。

## 开发与打包

需要 .NET 10 SDK、Node.js 20+ 与 Windows。

```powershell
cd engine
npm test
cd ..
./scripts/build.ps1
./scripts/smoke.ps1 -Midi 'F:\原琴\谱\cyberangle.mid'
```

可用 `-Dotnet '完整的 dotnet.exe 路径'` 指定本地 SDK。
Debug 构建不会强制提权；Release 使用 `requireAdministrator`。
仅在专门的游戏验证中启用真实按键；离线自动验证固定设置 `NO_INPUT=1`。

本地 Git 仓库名：`genshin-midi-player`，展示名称：`genshin midi player`。没有自动创建或公开远程仓库。
