# 开发与贡献

在 Windows x64 上，从仓库根目录运行以下命令。开发需要 .NET 10 SDK 和 Node.js 20+；打包另需 x64 Node.js 和 Inno Setup 6.7+。若 SDK 或打包工具安装在非标准目录，可向运行或构建脚本传入 `-Dotnet`，向打包脚本传入 `-Iscc`，值均为相应 EXE 的完整路径。

## 修改代码

| 修改内容 | 主要入口 |
| --- | --- |
| 窗口、曲谱库、进度与琴键 | `desktop/Views`、`desktop/Controls`、`desktop/Themes` |
| 桌面与引擎的通信 | `desktop/Services/EngineClient.cs`、`engine/src/desktop-rpc.js` |
| 转谱、移调、乐器映射与合成 | `engine/src`，对应测试在 `engine/test` |
| Windows 键盘与停止热键 | `engine/native` |
| 安装向导、桌面快捷方式、旧版升级 | `packaging/installer.iss`、`scripts/verify-install.ps1` |

窗口通过重定向的 stdin/stdout 与本地引擎交换 JSON 行。引擎日志写入 stderr。音色资源在 `assets`，旧算法与浏览器参考实现在 `engine/test-support`。各模块的职责见[架构说明](ARCHITECTURE.md)。

## 验证修改

| 命令 | 检查内容 |
| --- | --- |
| `npm.cmd --prefix engine test` | 转谱、映射、音频包络、按键调度及逐曲回归。优先使用本地同名 MIDI，否则使用仓库已有夹具。缺少额外曲谱的用例会标为跳过。 |
| `node scripts/check-rpc.mjs` | 启动真实引擎，检查 MIDI 载入、预览、试听渲染、离线按键保护和退出。可追加 MIDI 路径。 |
| `./scripts/build.ps1 -DebugOnly` | 编译 WPF 桌面应用。 |
| `./scripts/smoke.ps1` | 运行原生窗口，检查预览、音频解码、跳转和琴键。报告及截图在 `artifacts`。可通过 `-Midi` 替换输入。 |

需要补充特定曲目的回归时，设置 `$env:MIDI_LIBRARY = 'D:\Music\MIDI'` 后重新运行引擎测试。修改算法的 PR 请附上曲目、乐器、编排模式和修改前后对照。修改界面请附运行截图；报告播放问题时请注明 Windows 版本、应用版本和复现步骤。提交前检查 `git diff --check`，将本机曲库、缓存、SDK 和构建产物留在工作区。

## 打包与安装验证

在 `desktop/GenshinMidiPlayer.csproj` 和 `engine/package.json` 使用同一个 `X.Y.Z` 版本号，然后执行：

```powershell
./scripts/package.ps1
```

脚本执行引擎测试与 WPF 离线检查，编译自包含应用，然后生成安装 EXE、便携 ZIP 和 `SHA256SUMS.txt`。输出在 `dist/releases/<版本>`。只需便携目录时运行 `./scripts/build.ps1`。

在干净的 Windows 机器上，使用 **64 位管理员 PowerShell** 验证发行文件：

```powershell
$version = (Get-Content engine/package.json -Raw | ConvertFrom-Json).version
./scripts/verify-install.ps1 -ReleaseDirectory "./dist/releases/$version" -InstallDirectory 'C:\Test Apps\GenshinMidiPlayer'
```

检查覆盖文件哈希、便携与安装版启动、自定义目录、开始菜单、桌面快捷方式、卸载和用户数据保留。已有安装时，使用已登记路径并显式传入 `-UpgradeInstalled`，该模式会升级、临时卸载并装回新版。日志位于 `artifacts/install-verification`。

GitHub 托管的 Windows 可能没有音频输出设备。发布工作流遇到该设备错误时，仍运行音色渲染、界面和安装验证，并在报告中将 `audioDeviceAvailable` 记为 `false`、`playingSeekPreserved` 记为 `null`。本地脚本默认要求实际播放检查通过。

## 维护者发布

1. 将 `desktop/GenshinMidiPlayer.csproj` 与 `engine/package.json` 更新为相同且尚未发布的 `X.Y.Z`，完成本地验证后推送到功能分支，并通过 PR 合并到 `main`。
2. 在 GitHub Actions 中选择 **Release**，对 `main` 手动运行一次，无需填写标签、草稿或构建运行 ID。普通推送仍只运行 CI，不会发布。
3. 工作流先检查版本是否已占用，再运行引擎测试、离线协议、WPF 检查、打包及完整安装/卸载验证；全部成功后，自动为本次触发的提交创建 `vX.Y.Z` 标签和带自动生成说明的 Release 草稿。
4. 云端上传安装包、便携包及 `SHA256SUMS.txt`，在草稿阶段重新下载并核验 SHA-256，通过后公开为最新版，再复核公开附件。发行文件不会绕经本机下载。

打包和安装验证只使用只读仓库权限，发布任务单独申请 `contents: write` 和 `actions: read`。已有标签或 Release（包括草稿）会拒绝覆盖；公开前失败时可能保留标签或草稿供排查，处理后再重试。当前版本已发布时，需先更新版本号，不能直接再次发布。
