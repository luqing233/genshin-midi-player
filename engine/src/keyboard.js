import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function powershellPath() {
  if (process.env.POWERSHELL_PATH) return process.env.POWERSHELL_PATH;
  const windowsPowerShell = path.join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return fs.existsSync(windowsPowerShell) ? windowsPowerShell : "powershell.exe";
}

function spawnPowerShell(scriptName) {
  return spawn(
    powershellPath(),
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      path.join(PROJECT_ROOT, "native", scriptName),
    ],
    {
      cwd: PROJECT_ROOT,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}

function inputMethod(method) {
  return ["background", "scancode", "virtual"].includes(method) ? method : "background";
}

function inputError(message) {
  const explanations = {
    TARGET_NOT_FOUND: "未找到原神窗口，请先打开游戏并进入乐器界面。",
    TARGET_AMBIGUOUS: "检测到多个原神窗口，请只保留一个游戏实例。",
    TARGET_MINIMIZED: "原神已最小化，后台演奏需要游戏保持未最小化。",
    TARGET_INVALID: "原神窗口已失效，请确认游戏后重新开始演奏。",
    TARGET_NOT_READY: "键盘目标未就绪，请重新开始演奏。",
    INPUT_DISABLED: "离线验证模式禁止键盘输出。",
  };
  for (const [code, explanation] of Object.entries(explanations)) {
    if (message.includes(code)) return new Error(explanation);
  }
  if (/error=5\b/.test(message)) return new Error("键盘消息被拒绝，请以管理员身份运行播放器。");
  return new Error(message);
}

export class KeyboardBridge {
  constructor({ logger = console, startProcess = spawnPowerShell } = {}) {
    this.logger = logger;
    this.startProcess = startProcess;
    this.process = null;
    this.startPromise = null;
    this.ready = false;
    this.stderr = "";
    this.disposed = false;
    this.frameVersion = 0;
    this.lastError = null;
    this.targetRequest = null;
    this.targetQueue = Promise.resolve();
    this.onError = null;
  }

  async ensureStarted() {
    if (this.disposed) throw new Error("Keyboard bridge is closed.");
    if (process.platform !== "win32" && this.startProcess === spawnPowerShell) {
      throw new Error("Keyboard output is only available on Windows.");
    }
    if (this.ready) return;
    if (!this.startPromise) {
      this.startPromise = this.#start().catch((error) => {
        this.startPromise = null;
        throw error;
      });
    }
    await this.startPromise;
    if (this.disposed) throw new Error("Keyboard bridge is closed.");
  }

  #fail(error) {
    this.lastError = error;
    this.frameVersion++;
    if (this.targetRequest) {
      this.targetRequest.reject(error);
      this.targetRequest = null;
    } else if (!this.disposed) {
      this.onError?.(error);
    }
  }

  #start() {
    return new Promise((resolve, reject) => {
      const child = this.startProcess("KeyBridge.ps1");
      this.process = child;
      this.stderr = "";
      let settled = false;
      let stdoutBuffer = "";
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill();
        reject(new Error("The Windows keyboard bridge did not become ready."));
      }, 30_000);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim() === "READY" && !settled) {
            settled = true;
            clearTimeout(timeout);
            this.ready = true;
            resolve();
          } else if (line.trim() === "TARGET_READY") {
            this.targetRequest?.resolve();
            this.targetRequest = null;
          } else if (line.startsWith("ERROR ")) {
            this.#fail(inputError(line.slice(6)));
          }
        }
      });

      child.stdin.on("error", (error) => this.#fail(error));
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => {
        this.stderr = `${this.stderr}${chunk}`.slice(-4000);
      });

      child.once("error", (error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(error);
        } else {
          this.#fail(error);
        }
      });

      child.once("exit", (code) => {
        this.ready = false;
        this.process = null;
        this.startPromise = null;
        const error = new Error(`Keyboard bridge exited with code ${code}. ${this.stderr}`.trim());
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(error);
        }
        if (!this.disposed) {
          this.logger.error(error.message);
          this.#fail(error);
        }
      });
    });
  }

  async prepare(method = "background") {
    if (process.env.NO_INPUT === "1") throw inputError("INPUT_DISABLED");
    const pending = this.targetQueue.then(async () => {
      await this.ensureStarted();
      this.lastError = null;
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => this.#fail(new Error("选择原神窗口超时。")), 5000);
        this.targetRequest = {
          resolve: () => { clearTimeout(timeout); resolve(); },
          reject: (error) => { clearTimeout(timeout); reject(error); },
        };
        this.process.stdin.write(`TARGET ${inputMethod(method)}\n`);
      });
    });
    this.targetQueue = pending.catch(() => {});
    return pending;
  }

  async applyFrame(releaseKeys, pressKeys, method = "background") {
    const version = this.frameVersion;
    await this.ensureStarted();
    if (version !== this.frameVersion || this.disposed) return;
    if (process.env.NO_INPUT === "1") throw inputError("INPUT_DISABLED");
    if (this.lastError) throw this.lastError;
    const sanitize = (keys) =>
      [...new Set(keys)].filter((key) => /^[A-Z]$/.test(key)).slice(0, 8);
    const release = sanitize(releaseKeys);
    const press = sanitize(pressKeys);
    if (release.length === 0 && press.length === 0) return;
    const releaseArg = release.length > 0 ? release.join(",") : "-";
    const pressArg = press.length > 0 ? press.join(",") : "-";
    this.process.stdin.write(`FRAME ${releaseArg} ${pressArg} ${inputMethod(method)}\n`);
  }

  async releaseAll() {
    this.frameVersion++;
    if (!this.ready || !this.process || this.process.stdin.destroyed) return;
    this.process.stdin.write("ALLUP\n");
  }

  async ping() {
    await this.ensureStarted();
    return true;
  }

  dispose() {
    this.disposed = true;
    this.frameVersion++;
    this.targetRequest?.reject(new Error("Keyboard bridge is closed."));
    this.targetRequest = null;
    const child = this.process;
    if (child) {
      if (!child.stdin.destroyed) child.stdin.end("ALLUP\n");
      const timeout = setTimeout(() => child.kill(), 1500);
      timeout.unref();
      child.once("exit", () => clearTimeout(timeout));
    }
    this.ready = false;
    this.process = null;
    this.startPromise = null;
  }
}

export class HotkeyBridge {
  constructor({ onHotkey, logger = console, startProcess = spawnPowerShell } = {}) {
    this.onHotkey = onHotkey;
    this.logger = logger;
    this.startProcess = startProcess;
    this.process = null;
    this.startPromise = null;
    this.disposed = false;
  }

  start() {
    if ((process.platform !== "win32" && this.startProcess === spawnPowerShell) || this.startPromise || this.disposed) return;
    this.startPromise = new Promise((resolve) => {
      const child = this.startProcess("HotkeyBridge.ps1");
      this.process = child;
      let stdoutBuffer = "";
      let ready = false;

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim() === "READY" && !ready) {
            ready = true;
            resolve();
          } else if (line.startsWith("HOTKEY ")) {
            const key = line.trim().slice("HOTKEY ".length);
            this.onHotkey?.(key);
          }
        }
      });

      child.once("error", (error) => {
        this.logger.error(`Global hotkey listener failed: ${error.message}`);
        if (!ready) resolve();
      });

      child.once("exit", () => {
        this.process = null;
        this.startPromise = null;
        if (!ready) resolve();
      });
    });
  }

  dispose() {
    this.disposed = true;
    if (this.process) {
      this.process.kill();
      this.process = null;
    }
    this.startPromise = null;
  }
}
