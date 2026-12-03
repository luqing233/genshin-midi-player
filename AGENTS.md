# genshin-midi-player

This is the active project for all future changes. The sibling genshin-midi-studio is a read-only migration reference; do not edit it.

- Windows native WPF desktop UI only. Do not reintroduce WebView, Electron, browser UI or a listening HTTP server.
- Preserve existing MIDI conversion and instrument-specific rendering behavior. Validate algorithm changes with the engine tests and multi-song comparisons.
- Keep the matte charcoal palette (#17181A). Native controls share desktop/Themes/Theme.xaml.
- UI communicates with the Node engine through JSON lines on redirected stdin/stdout. stdout is protocol-only.
- Production EXE requests administrator privileges; offline smoke checks must never send game keys.
- Build: scripts/build.ps1. Test: npm test inside engine; scripts/smoke.ps1 after build.
- Generated binaries, SDKs and user recordings do not belong in Git. Keep verified sound banks in assets.

- Do not publish or package unless explicitly requested. Debug builds and offline checks are allowed.
- MainWindow feature partials live in desktop/Views; reusable controls, models and services have dedicated directories. See docs/ARCHITECTURE.md.
- Legacy browser helpers and superseded study algorithms are test-only under engine/test-support, never runtime dependencies.
