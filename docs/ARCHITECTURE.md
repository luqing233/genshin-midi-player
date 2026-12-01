# 项目结构与职责

```text
genshin-midi-player/
├─ GenshinMidiPlayer.slnx       IDE / .NET 解决方案入口
├─ desktop/
│  ├─ App.xaml                 WPF 资源与窗口启动入口
│  ├─ Views/                   主窗口布局及按功能拆分的事件逻辑
│  ├─ Controls/                可复用的原生绘制控件
│  ├─ Models/                  曲谱、乐器和预览音符数据模型
│  ├─ Services/                引擎通信、本地文件及设置服务
│  ├─ Themes/                  统一颜色和分类控件样式
│  └─ Diagnostics/             显式 --smoke-test 才运行的离线检查
├─ engine/
│  ├─ src/                     运行时 MIDI / 转谱 / 音色 / 演奏模块
│  │  ├─ desktop-rpc.js        标准输入输出协议入口
│  │  ├─ score-transpose.js    运行时移调建议算法
│  │  └─ audio/               WAV 读写等音频基础能力
│  ├─ native/                  Windows 按键和热键桥接
│  ├─ test/                    回归测试及固定对照数据
│  └─ test-support/            测试断言、旧浏览器行为和历史算法对照
├─ assets/                     经验证的乐器实录音色
├─ scripts/                    运行、验证、构建脚本
├─ docs/                       架构及迁移记录
├─ third-party/                第三方分发许可
├─ artifacts/                  本机调试与验证产物，不进 Git
└─ dist/                       显式发布时的产物，不进 Git
```

## 桌面代码边界

`MainWindow.xaml.cs` 保留共享会话状态和启动/退出接线；其余 partial 文件分别管理：

| 文件 | 职责 |
|---|---|
| MainWindow.Library.cs | 文件夹、搜索、选曲和音轨选择 |
| MainWindow.Preview.cs | 引擎参数及转谱预览数据应用 |
| MainWindow.Playback.cs | 试听、游戏演奏、速度、跳转与状态轮询 |
| MainWindow.Keyboard.cs | 帧进度与琴键呈现 |
| MainWindow.WindowChrome.cs | 标题栏、窗口按钮与系统圆角 |
| Diagnostics/MainWindow.Diagnostics.cs | 原生离线验证及截图 |

这些 partial 仍属于同一个窗口，并共享会话状态；这次没有引入完整 MVVM 或更换事件流程。可复用能力放在 Services/Controls，避免继续堆到窗口事件中。

`Services/LibrarySettings.cs` 负责文件枚举和设置读写；`EngineClient.cs` 负责引擎生命周期与 RPC。窗口不能自行启动 HTTP 服务或引用旧项目目录。

## 样式与依赖

主题入口为 `Themes/Theme.xaml`。颜色集中在 Palette，分类字典通过 DynamicResource 引用颜色，避免跨字典的加载顺序问题。布局放 Views，禁止将固定窗口布局写入通用控件样式。

生产引擎只能依赖 src、native 和 assets。test-support/browser 只是旧浏览器行为的回归对照，不是 WebUI；test-support/legacy 保存已停用的研究算法，仅由测试引用。

## 验证与开发约定

- `.editorconfig` 统一编码、换行、缩进和 C# 格式。
- 用 `dotnet format whitespace desktop/GenshinMidiPlayer.csproj --no-restore` 整理 C# 格式。
- 修改路径后运行引擎测试、RPC 检查和原生 smoke 检查。
- smoke 输出到 artifacts/desktop-smoke-bin，与正在使用的常规 Debug 程序隔离。
- 暂不自动打包或发布。构建产物及历史验证音频保持忽略，不混入源码。
