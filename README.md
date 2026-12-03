# 风物琴师 · Genshin MIDI Player

把本地 MIDI 转为原神乐器可以演奏的键位，先用实录音色试听，再切换到游戏演奏。支持 Windows 10 / 11 x64。桌面界面使用 WPF，转谱、音频合成和按键调度在本机运行。

[下载最新版本](https://github.com/luqing233/genshin-midi-player/releases/latest) · [开发与贡献指南](docs/DEVELOPMENT.md) · [架构说明](docs/ARCHITECTURE.md) · [MIT 源码许可证](LICENSE)

![播放器试听界面，可查看旋律、低音、播放进度和实时琴键](docs/images/player-preview.png)

## 安装

| Release 附件 | 用途 |
| --- | --- |
| `*-win-x64-Setup.exe` | 推荐。内置 .NET、Node.js 和音色资源。首次安装可选目录，支持中文和空格。在“附加任务”页可勾选创建桌面快捷方式。 |
| `*-win-x64-Portable.zip` | 完整解压后运行目录中的 `GenshinMidiPlayer.exe`，保留同目录的运行时、引擎和音色文件。 |
| `SHA256SUMS.txt` | 用 PowerShell 的 `Get-FileHash -Algorithm SHA256 <文件路径>` 对照下载文件。 |

安装版通过 Windows 的“已安装的应用”卸载。升级使用已有目录；如需换盘，先卸载再选择新目录。卸载会保留用户添加的文件和本地设置。安装程序和正式 EXE 会请求管理员权限，以支持游戏内按键；目前的发行文件未签名。

## 试听与演奏

1. 选择存放 `.mid` 或 `.midi` 的文件夹，单击曲目。可以搜索歌曲或勾选参与转换的音轨。
2. 选择乐器与编排。**完整曲谱**保留多声部，**动态突出旋律**弱化遮盖主旋律的伴奏，**仅主旋律**提取旋律线。风物之诗琴使用 21 键，小号使用 14 键，分别处理拨弦衰减和长音释放。
3. 点击“开始试听”。拖动时间线可以定位，底部琴键显示正在发声的音。灰色音符表示它未参与当前演奏。
4. 游戏中先打开对应乐器，再切换到“实际演奏”。点击开始后有 3 秒准备时间，默认使用后台键盘演奏：原神保持未最小化即可，可切换到其他软件，按 **F8** 停止。只保留一个原神窗口；游戏最小化或窗口失效时停止输出，恢复后重新开始。

快捷键在播放器后台时同样生效，作用于当前模式和选曲：**F9** 开始 / 暂停 / 继续，**F10** 减慢 0.1 倍，**F11** 加快 0.1 倍（速度范围 0.5～2.5 倍），**F8** 停止游戏演奏。

设置和试听缓存位于 `%LOCALAPPDATA%\GenshinMidiPlayer`。程序在本机读取、转换和播放曲谱。音域、半音和同时发声的键数受游戏乐器限制。

## 从源码运行

准备 Windows x64、Git、**.NET 10 SDK** 和 **Node.js 20 或更高版本**。在 PowerShell 中执行：

```powershell
git clone https://github.com/luqing233/genshin-midi-player.git
cd genshin-midi-player
./scripts/run.ps1
```

默认打开离线试听模式。引擎只使用 Node.js 内置模块，克隆后即可运行。需要测试游戏内演奏时，从管理员 PowerShell 运行 `./scripts/run.ps1 -Game`。使用 IDE 可直接打开 `GenshinMidiPlayer.slnx`。

运行与持续集成相同的引擎检查，再验证原生窗口：

```powershell
npm.cmd --prefix engine test
node scripts/check-rpc.mjs
./scripts/smoke.ps1
```

这些命令会使用仓库中的测试夹具，离线验证不会向游戏发送按键。额外的本地曲库测试、打包和安装验证见[开发与贡献指南](docs/DEVELOPMENT.md)。

## 许可证与归属

源代码采用 [MIT 许可证](LICENSE)。`assets/` 中的游戏乐器实录音色权利属于原权利人，仅用于个人学习与试听，不适用源码的 MIT 许可。发行包的运行时许可见 [third-party](third-party)。仓库中的 MIDI 夹具用于回归测试，应用发行包不包含曲库。

本项目为非官方爱好者工具，与米哈游 / HoYoverse 无隶属关系，也未获其背书。请使用有权使用的 MIDI，并遵守游戏服务条款。
