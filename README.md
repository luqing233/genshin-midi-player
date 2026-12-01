# 风物琴师 · Genshin MIDI Player

Windows 原生桌面 MIDI 演奏工具。使用 C# / WPF 界面，通过本地 Node.js 子进程解析曲谱、转换键位和生成实录音色试听，无需浏览器或 Web 服务。

## 下载与安装

前往 [Releases](https://github.com/luqing233/genshin-midi-player/releases) 下载最新版本。仓库为私有，需要登录获得访问权限的 GitHub 账号。

- **推荐：`GenshinMidiPlayer-版本-win-x64-Setup.exe`**。只需下载这一个文件，运行安装向导即可；内含 .NET、Node.js 和音色资源，不需要另装开发环境，也不会联网下载运行依赖。
- **便携版：`GenshinMidiPlayer-版本-win-x64-Portable.zip`**。完整解压后运行 `GenshinMidiPlayer.exe`。不能只复制其中的 EXE，必须保留相邻资源和运行时目录。
- `SHA256SUMS.txt` 提供两个下载文件的 SHA-256 校验值。

支持 Windows 10 / 11 x64。安装程序和正式应用会请求管理员权限，以向游戏发送按键。当前发行版未做代码签名，Windows 可能显示未知发布者。

## 使用

1. 选择存放 `.mid` / `.midi` 的文件夹，单击歌曲载入；发行包不包含歌曲曲谱。
2. 选择乐器，以及完整曲谱、动态突出旋律或仅主旋律。可在左侧勾选音轨；拖动分隔条调整曲谱列表与音轨区域比例。
3. 在「试听」中生成并播放实录音色；进度滑块与音轨竖线同步，拖动定位保留原来的播放或暂停状态。
4. 在「实际演奏」中开始播放，利用 3 秒准备时间切换到原神对应乐器页面；按 **F8** 停止演奏。
5. 播放期间可调整速度。音轨中的灰色音符表示不参与当前演奏。

诗琴使用自然衰减的拨弦采样，小号按持续发声及松键释放处理。游戏乐器音域、半音和复音能力有限，转换无法保证任意 MIDI 与原编配完全一致。当前 WPF MediaPlayer 变速时的音高保持仍需听感验收。

设置与试听缓存位于 `%LOCALAPPDATA%/GenshinMidiPlayer`，卸载保留这些数据及用户的 MIDI 文件。试听缓存是临时文件：每次启动引擎会删除超过 24 小时的试听，并把缓存总量压到 512 MB 以内。关闭窗口会停止按键并关闭引擎子进程。重新采样与系统回环录音尚未迁入桌面版。

## 源码运行

需要 Windows、.NET 10 SDK、Node.js 20+。引擎没有额外 npm 运行依赖。

```powershell
./scripts/run.ps1
```

默认离线试听，不输出游戏按键。实际演奏请在管理员 PowerShell 中运行 `./scripts/run.ps1 -Game`。可通过 `-Dotnet '完整的 dotnet.exe 路径'` 指定 SDK，或使用 IDE 打开 `GenshinMidiPlayer.slnx`。

## 验证

```powershell
npm --prefix engine test
./scripts/smoke.ps1 -Midi 'D:\Music\example.mid'
node scripts/check-rpc.mjs 'D:\Music\example.mid'
```

离线检查固定禁用真实游戏输入，覆盖转换回归、采样渲染、原生播放解码与进度联动。

## 打包

```powershell
# 生成包含运行时和资源的完整便携目录
./scripts/build.ps1
# 使用 NSIS 3 的便携编译器生成安装 EXE、便携 ZIP 与校验文件
./scripts/package.ps1 -MakeNsis 'D:\Tools\nsis\makensis.exe'
```

两条命令可传入 `-Dotnet`。输出位于 `dist`；打包脚本从 C# 项目读取版本号。工具下载：[NSIS 官方页面](https://nsis.sourceforge.io/Download)。发布过程不会上传个人曲谱、缓存、调试产物或本机工具。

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
| `docs`、`third-party` | 架构文档及第三方许可 |

详见 [架构说明](docs/ARCHITECTURE.md) 与 [迁移记录](docs/MIGRATION.md)。Node.js 及所附运行时保留各自许可；游戏名称和音色相关权利属于相应权利人。本仓库为私人开发项目，与游戏官方无隶属关系。
