# 风物琴师 · Genshin MIDI Player

[![CI](https://github.com/luqing233/genshin-midi-player/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/luqing233/genshin-midi-player/actions/workflows/ci.yml)
[![GitHub release](https://img.shields.io/github/v/release/luqing233/genshin-midi-player)](https://github.com/luqing233/genshin-midi-player/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Windows 原生桌面 MIDI 演奏工具：读取本地 MIDI，按游戏乐器音域转换键位，用实录音色试听，并向游戏窗口发送按键完成自动演奏。界面使用 C# / WPF，转谱与合成由随包的本地 Node.js 引擎完成，不依赖浏览器、WebView 或 HTTP 服务。

A native Windows MIDI auto-player for Genshin Impact instruments, built with WPF and a local Node.js engine.

> 本项目为非官方爱好者项目，与米哈游 / HoYoverse 无隶属关系，也未获其背书。「原神」名称、游戏内容及游戏内音色的权利属于相应权利人。仓库不附带歌曲曲谱，请自行准备有权使用的 MIDI 文件，并遵守游戏服务条款。

![主界面（离线试听）](docs/images/main-window.png)

## 功能

- 选择本地文件夹即可列出其中所有 `.mid` / `.midi`，单击自动载入；支持搜索与音轨勾选。
- 三种编排：完整曲谱、动态突出旋律、仅主旋律；诗琴 21 键与小号 14 键分别建模。
- 诗琴使用实录自然尾音；小号按持续发声与松键释放处理，试听与演奏均支持变速。
- 试听进度条、音轨竖线与琴键高亮同步；拖动定位时保留原来的播放或暂停状态。
- 「实际演奏」预留 3 秒切回游戏乐器页面；按 **F8** 随时停止，播放中可调速。
- 深色圆角原生窗口，曲谱库与音轨区域按 7:3 排列且可拖动调节。

## 下载与安装

前往 [Releases](https://github.com/luqing233/genshin-midi-player/releases) 下载最新版本。

- **推荐：`GenshinMidiPlayer-<版本>-win-x64-Setup.exe`**。只需下载这一个文件，运行安装向导，在“附加任务”页可勾选创建桌面快捷方式；内含 .NET、Node.js 和音色资源，不会联网下载运行依赖。
- **便携版：`GenshinMidiPlayer-<版本>-win-x64-Portable.zip`**。完整解压后运行 `GenshinMidiPlayer.exe`；不能只复制其中的 EXE，必须保留相邻资源与 `runtime` 目录。
- `SHA256SUMS.txt` 提供两个下载文件的 SHA-256 校验值。

支持 Windows 10 / 11 x64。安装程序和正式应用会请求管理员权限，以向游戏发送按键；发行包未做代码签名，Windows 可能提示未知发布者。

## 使用

1. 选择存放 `.mid` / `.midi` 的文件夹，单击歌曲载入。发行包不包含歌曲曲谱。
2. 选择乐器，以及完整曲谱、动态突出旋律或仅主旋律。可在左侧勾选音轨；拖动分隔条调整曲谱列表与音轨区域比例。
3. 在「试听」中生成并播放实录音色；进度滑块与音轨竖线同步，拖动定位保留原来的播放或暂停状态。
4. 在「实际演奏」中开始播放，利用 3 秒准备时间切换到原神对应乐器页面；按 **F8** 停止演奏。
5. 播放期间可调整速度。音轨中的灰色音符表示不参与当前演奏。

诗琴使用自然衰减的拨弦采样，小号按持续发声及松键释放处理。游戏乐器音域、半音和复音能力有限，转换无法保证任意 MIDI 与原编配完全一致；WPF MediaPlayer 变速时的音高保持仍需听感验收。

## 工作原理

桌面端启动随包的 Node.js 引擎，通过标准输入/输出上的 JSON 行协议调用转谱、移调、旋律突出与试听渲染；演奏时由 Windows 按键桥接把键位发送到前台游戏窗口。全程在本机完成，不监听端口、不访问网络。

## 从源码运行

需要 Windows、.NET 10 SDK、Node.js 20+。引擎没有额外 npm 运行依赖。

```powershell
./scripts/run.ps1
```

默认离线试听，不输出游戏按键。实际演奏请在管理员 PowerShell 中运行 `./scripts/run.ps1 -Game`。可通过 `-Dotnet '完整的 dotnet.exe 路径'` 指定 SDK，或使用 IDE 打开 `GenshinMidiPlayer.slnx`。

## 测试

```powershell
npm --prefix engine test
```

部分引擎回归测试会与本地曲库中的特定歌曲逐音对照，仓库不附带这些曲谱；将环境变量 `MIDI_LIBRARY` 指向存放 MIDI 的文件夹即可启用，未设置时自动跳过，不会失败：

```powershell
$env:MIDI_LIBRARY = 'D:\Music\MIDI'
npm --prefix engine test
```

原生界面与音频冒烟检查默认使用仓库里的测试夹具。检查使用独立试听缓存，并保留现有曲库设置。

```powershell
./scripts/smoke.ps1
node scripts/check-rpc.mjs 'D:\Music\example.mid'
```

## 编译与发布

在 Windows x64 上使用 .NET 10 SDK、x64 Node.js 20+ 和 Inno Setup 6.7 或更高版本。先将桌面项目与 `engine/package.json` 的版本号更新为相同的 `X.Y.Z`。

```powershell
./scripts/build.ps1 -DebugOnly
./scripts/package.ps1
```

打包脚本会先运行引擎回归和原生窗口离线测试，再生成自包含的正式应用、安装包、便携 ZIP 和 SHA-256 校验文件。三个发行文件位于 `dist/releases/<版本>`。脚本从 PATH 或 Inno Setup 的默认安装目录查找编译器，也可以传入 `-Iscc` 和 `-Dotnet` 指定路径。单独运行 `./scripts/build.ps1` 可以生成便携应用目录。

在 **64 位管理员 PowerShell** 中运行下面的命令，可在干净机器上验证正式安装包。验证会核对两个下载文件的校验值，通过便携版和安装版各渲染一次试听，逐文件对比安装内容，并检查开始菜单、系统卸载登记和用户文件保留情况。

```powershell
./scripts/verify-install.ps1 -ReleaseDirectory '.\dist\releases\0.3.2' -InstallDirectory 'C:\Test Apps\GenshinMidiPlayer'
```

已有安装时，显式传入已登记的路径和 `-UpgradeInstalled`。该模式依次执行原地升级、覆盖安装、卸载、重新安装，最后保留新版。日志和截图在 `artifacts/install-verification`。GitHub Actions 的 **Release check** 工作流也可以手动运行，在干净的 Windows 环境生成并验证发行文件，供下载。

## 目录

| 路径 | 职责 |
| --- | --- |
| `desktop/Views` | 窗口、曲谱库、播放与预览 |
| `desktop/Controls`、`Themes` | 自绘音轨与统一控件样式 |
| `desktop/Models`、`Services` | 数据模型、本地设置与引擎通信 |
| `engine/src`、`engine/native` | 转谱、试听合成与 Windows 输入桥接 |
| `engine/test`、`engine/test-support` | 回归测试与历史对照 |
| `assets` | 已验证的乐器音色 |
| `scripts`、`packaging` | 开发检查、发布与安装脚本 |
| `docs`、`third-party` | 架构文档、界面截图及第三方许可 |

详见 [架构说明](docs/ARCHITECTURE.md) 与 [迁移记录](docs/MIGRATION.md)。

## 隐私

- 所有处理都在本机完成：程序不发起网络请求，不收集遥测，不上传任何数据。
- 设置与试听缓存位于 `%LOCALAPPDATA%\GenshinMidiPlayer`，卸载时保留；试听缓存每次启动引擎会删除超过 24 小时的文件，并把总量控制在 512 MB 以内。
- 关闭窗口会停止按键并结束引擎子进程。

## 许可证与声明

- 源代码以 [MIT 许可证](LICENSE) 发布。
- `assets/` 中的乐器音色录制自游戏内乐器，相关权利归原权利人所有，仅随本项目用于个人学习与试听，不在 MIT 许可范围内，请勿用于商业用途。
- 随包运行时与第三方组件保留各自许可，见 [third-party](third-party)。
- 本项目为非官方项目，与米哈游 / HoYoverse 无隶属关系；游戏名称与内容版权归其权利人。使用本项目产生的任何后果由使用者自行承担。

欢迎通过 Issue 反馈问题或提交 Pull Request；涉及转谱算法的改动请保持 `npm --prefix engine test` 全部通过，并附上多首曲目的对照说明。
