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

export class KeyboardBridge {
  constructor({ logger = console } = {}) {
    this.logger = logger;
    this.process = null;
    this.startPromise = null;
    this.ready = false;
    this.stderr = "";
    this.disposed = false;
  }

  async ensureStarted() {
    if (process.platform !== "win32") {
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
  }

  #start() {
    return new Promise((resolve, reject) => {
      const child = spawnPowerShell("KeyBridge.ps1");
      this.process = child;
      this.stderr = "";
      let settled = false;
      let stdoutBuffer = "";
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill();
        reject(new Error("The Windows keyboard bridge did not become ready."));
      }, 10_000);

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
          }
        }
      });

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk) => {
        this.stderr = `${this.stderr}${chunk}`.slice(-4000);
      });

      child.once("error", (error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(error);
        }
      });

      child.once("exit", (code) => {
        this.ready = false;
        this.process = null;
        this.startPromise = null;
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(
            new Error(
              `The Windows keyboard bridge exited with code ${code}. ${this.stderr}`.trim(),
            ),
          );
        } else if (!this.disposed && code !== 0) {
          this.logger.error(`Keyboard bridge exited with code ${code}. ${this.stderr}`.trim());
        }
      });
    });
  }

  async applyFrame(releaseKeys, pressKeys, method = "scancode") {
    await this.ensureStarted();
    const sanitize = (keys) =>
      [...new Set(keys)].filter((key) => /^[A-Z]$/.test(key)).slice(0, 8);
    const release = sanitize(releaseKeys);
    const press = sanitize(pressKeys);
    if (release.length === 0 && press.length === 0) return;
    const safeMethod = method === "virtual" ? "virtual" : "scancode";
    const releaseArg = release.length > 0 ? release.join(",") : "-";
    const pressArg = press.length > 0 ? press.join(",") : "-";
    this.process.stdin.write(`FRAME ${releaseArg} ${pressArg} ${safeMethod}\n`);
  }

  async releaseAll() {
    if (!this.ready || !this.process) return;
    this.process.stdin.write("ALLUP\n");
  }

  async ping() {
    await this.ensureStarted();
    return true;
  }

  dispose() {
    this.disposed = true;
    if (this.process) {
      this.process.stdin.end();
      this.process.kill();
    }
    this.ready = false;
    this.process = null;
    this.startPromise = null;
  }
}

export class HotkeyBridge {
  constructor({ onHotkey, logger = console } = {}) {
    this.onHotkey = onHotkey;
    this.logger = logger;
    this.process = null;
    this.startPromise = null;
    this.disposed = false;
  }

  start() {
    if (process.platform !== "win32" || this.startPromise || this.disposed) return;
    this.startPromise = new Promise((resolve) => {
      const child = spawnPowerShell("HotkeyBridge.ps1");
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
