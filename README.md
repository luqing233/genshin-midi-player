# Genshin MIDI Player / 风物琴师

Windows 原生 WPF 桌面项目。此仓库是后续开发的唯一工作目录；`genshin-midi-studio` 保留为迁移对照，不再修改。

## 开发运行

目前以源码调试为主，不自动发布或打包。需要 .NET 10 SDK 与 Node.js 20+。

```powershell
./scripts/run.ps1 -Dotnet 'E:\LuQing\fun\tools\dotnet-sdk\dotnet.exe'
```

默认离线试听，禁止游戏按键输出。实际演奏请在管理员 PowerShell 中加 `-Game`。
也可用 IDE 打开根目录的 `GenshinMidiPlayer.slnx`。原有 `dotnet run --project desktop/GenshinMidiPlayer.csproj -- --offline` 命令仍有效。

选择 MIDI 文件夹，单击歌曲自动载入；选择完整曲谱、动态突出旋律或仅主旋律。
支持诗琴/小号实录试听、音轨选择、暂停、跳转、速度调节、键位高亮与游戏按键输出。
实际演奏有 3 秒准备时间，切换到游戏乐器界面后演奏，F8 停止。
正式发布版本通过清单请求 UAC；调试模式不自动提权。

## 项目目录

- `desktop/Views`：窗口布局、曲谱库、预览、播放与窗口装饰。
- `desktop/Controls`、`Models`、`Services`：可复用控件、数据模型与基础服务。
- `desktop/Themes`：颜色及分类控件样式。
- `desktop/Diagnostics`：离线界面验证，不参与正常启动流程。
- `engine/src`、`native`：音乐引擎与 Windows 输入桥接。
- `engine/test`、`test-support`：回归测试、对照数据和历史实现。
- `assets`：实录音色；`scripts`：运行与检查入口。
- `docs`：架构与迁移说明；`third-party`：分发许可。

详见 [项目结构与职责](docs/ARCHITECTURE.md) 和 [迁移记录](docs/MIGRATION.md)。

缓存音频及用户设置写入 `%LOCALAPPDATA%/GenshinMidiPlayer`。
Node 引擎仅作为受桌面进程管理的子进程，界面关闭时停止按键并退出。
当前已迁移日常选曲、试听和演奏流程；重新采样、系统回环录音和历史研究页面暂未迁入桌面版。
当前试听播放使用 WPF MediaPlayer；变速时的音高保持需要单独听感验收。

## 检查与显式发布

需要 .NET 10 SDK、Node.js 20+ 与 Windows。

```powershell
cd engine
npm test
cd ..
./scripts/smoke.ps1 -Midi 'F:\原琴\谱\cyberangle.mid'
```

需要发布时才运行 `./scripts/build.ps1`，输出完整便携目录 `dist/GenshinMidiPlayer`。必须保留其中的引擎、运行时和音色文件。

可用 `-Dotnet '完整的 dotnet.exe 路径'` 指定本地 SDK。
Debug 构建不会强制提权；Release 使用 `requireAdministrator`。
仅在专门的游戏验证中启用真实按键；离线自动验证固定设置 `NO_INPUT=1`。

本地 Git 仓库名：`genshin-midi-player`，展示名称：`genshin midi player`。没有自动创建或公开远程仓库。
