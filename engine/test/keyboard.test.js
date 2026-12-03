import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PassThrough, Writable } from "node:stream";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";
import { HotkeyBridge, KeyboardBridge } from "../src/keyboard.js";
import { normalizeOptions } from "../src/prepare-song.js";

function fixture({ ready = true, acknowledge = true } = {}) {
  const commands = [];
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.stdin = new Writable({
    write(chunk, encoding, done) {
      commands.push(chunk.toString());
      if (acknowledge && chunk.toString().startsWith("TARGET ")) {
        queueMicrotask(() => child.stdout.write("TARGET_READY\n"));
      }
      done();
    },
    final(done) {
      done();
      queueMicrotask(() => child.emit("exit", 0));
    },
  });
  child.killed = false;
  child.kill = () => { child.killed = true; child.emit("exit", 1); };
  const bridge = new KeyboardBridge({
    logger: { error() {} },
    startProcess: () => {
      if (ready) queueMicrotask(() => child.stdout.write("READY\n"));
      return child;
    },
  });
  return { bridge, child, commands };
}

test("starts the Windows keyboard bridge without selecting a game or sending keys", { skip: process.platform !== "win32" }, async () => {
  const bridge = new KeyboardBridge({ logger: { error() {} } });
  try {
    assert.equal(await bridge.ping(), true);
    assert.equal(bridge.ready, true);
  } finally {
    bridge.dispose();
  }
});

test("slow Windows startup can become ready without selecting a target or sending keys", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bridge, child, commands } = fixture({ ready: false });
  try {
    const started = bridge.ensureStarted();
    t.mock.timers.tick(15_000);
    assert.equal(child.killed, false);
    assert.equal(bridge.ready, false);
    assert.deepEqual(commands, []);
    child.stdout.write("READY\n");
    await started;
    t.mock.timers.tick(30_000);
    assert.equal(bridge.ready, true);
    assert.equal(child.killed, false);
    assert.deepEqual(commands, []);
  } finally { bridge.dispose(); }
});

test("Windows startup still terminates after the bounded readiness timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { bridge, child, commands } = fixture({ ready: false });
  try {
    const rejected = assert.rejects(bridge.ensureStarted(), /did not become ready/);
    t.mock.timers.tick(29_999);
    assert.equal(child.killed, false);
    t.mock.timers.tick(1);
    await rejected;
    assert.equal(child.killed, true);
    assert.equal(bridge.ready, false);
    assert.deepEqual(commands, []);
  } finally { bridge.dispose(); }
});

test("native background protocol uses only self-owned hidden windows", { skip: process.platform !== "win32" }, async () => {
  const { stdout } = await promisify(execFile)(process.env.POWERSHELL_PATH || "powershell.exe", [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
    fileURLToPath(new URL("../test-support/key-bridge-check.ps1", import.meta.url)),
  ], { windowsHide: true, timeout: 120_000 });
  const result = JSON.parse(stdout.replace(/^\uFEFF/, ""));
  assert.equal(result.ok, true);
  assert.ok(result.assertions > 0);
  assert.ok(result.actualPostMessages > 0);
  assert.equal(result.realSendInputCalls, 0);
  assert.equal(result.realGameEnumeration, false);
});

test("stop then prepare again waits for the earlier target handshake", async () => {
  const { bridge, child, commands } = fixture({ acknowledge: false });
  try {
    const first = bridge.prepare();
    await nextTurn();
    await bridge.releaseAll();
    const second = bridge.prepare("virtual");
    await nextTurn();
    assert.deepEqual(commands, ["TARGET background\n", "ALLUP\n"]);
    child.stdout.write("TARGET_READY\n");
    await first;
    await nextTurn();
    assert.equal(commands.at(-1), "TARGET virtual\n");
    child.stdout.write("TARGET_READY\n");
    await second;
    await bridge.applyFrame([], ["A"], "virtual");
    assert.equal(commands.at(-1), "FRAME - A virtual\n");
  } finally { bridge.dispose(); }
});

test("a failed earlier target selection does not reject the queued retry", async () => {
  const { bridge, child, commands } = fixture({ acknowledge: false });
  try {
    const first = assert.rejects(bridge.prepare(), /最小化/);
    await nextTurn();
    const retry = bridge.prepare();
    child.stdout.write("ERROR TARGET_MINIMIZED\n");
    await first;
    await nextTurn();
    assert.deepEqual(commands, ["TARGET background\n", "TARGET background\n"]);
    child.stdout.write("TARGET_READY\n");
    await retry;
    await bridge.applyFrame([], ["A"]);
    assert.equal(commands.at(-1), "FRAME - A background\n");
  } finally { bridge.dispose(); }
});

test("dispose rejects pending and queued selections without sending another TARGET", async () => {
  const { bridge, commands } = fixture({ acknowledge: false });
  const first = assert.rejects(bridge.prepare(), /closed/);
  await nextTurn();
  const queued = assert.rejects(bridge.prepare(), /closed/);
  bridge.dispose();
  await Promise.all([first, queued]);
  assert.deepEqual(commands, ["TARGET background\n", "ALLUP\n"]);
});

test("global hotkeys are forwarded once before any playback, including split stdout chunks", async () => {
  const { child } = fixture();
  const keys = [];
  let starts = 0;
  const hotkeys = new HotkeyBridge({
    onHotkey: key => keys.push(key),
    startProcess: name => { assert.equal(name, "HotkeyBridge.ps1"); starts++; return child; },
  });
  try {
    hotkeys.start();
    hotkeys.start();
    child.stdout.write("READY\r\nHOTKEY F");
    child.stdout.write("9\r\nHOTKEY F10\nHOTKEY F11\n");
    await nextTurn();
    assert.equal(starts, 1);
    assert.deepEqual(keys, ["F9", "F10", "F11"]);
  } finally { hotkeys.dispose(); }
  assert.equal(child.killed, true);
  hotkeys.start();
  assert.equal(starts, 1);
});

test("background input is the default; existing foreground modes remain explicit", () => {
  assert.equal(normalizeOptions().inputMethod, "background");
  assert.equal(normalizeOptions({ inputMethod: "invalid" }).inputMethod, "background");
  for (const inputMethod of ["background", "scancode", "virtual"]) {
    assert.equal(normalizeOptions({ inputMethod }).inputMethod, inputMethod);
  }
});

test("selects a target before accepting background frame commands", async () => {
  const { bridge, commands } = fixture();
  try {
    await bridge.prepare();
    assert.deepEqual(commands, ["TARGET background\n"]);
    await bridge.applyFrame(["Q", "Q", "lower", "A\nALLUP"], ["A", "S", "A", "7"]);
    assert.equal(commands.at(-1), "FRAME Q A,S background\n");
    await bridge.applyFrame([], ["D"], "not-a-method");
    assert.equal(commands.at(-1), "FRAME - D background\n");
    await bridge.releaseAll();
    assert.equal(commands.at(-1), "ALLUP\n");
  } finally { bridge.dispose(); }
});

test("preserves explicit foreground input mode in target selection and frames", async () => {
  const { bridge, commands } = fixture();
  try {
    for (const method of ["scancode", "virtual"]) {
      await bridge.prepare(method);
      assert.equal(commands.at(-1), `TARGET ${method}\n`);
      await bridge.applyFrame([], ["A"], method);
      assert.equal(commands.at(-1), `FRAME - A ${method}\n`);
    }
  } finally { bridge.dispose(); }
});

test("propagates native target selection errors without falling back to SendInput", async () => {
  const { bridge, child, commands } = fixture({ acknowledge: false });
  try {
    const selection = bridge.prepare();
    const rejected = assert.rejects(selection, /最小化/);
    await nextTurn();
    child.stdout.write("ERROR TARGET_MINIMIZED\n");
    await rejected;
    await assert.rejects(bridge.applyFrame([], ["A"]), /最小化/);
    assert.deepEqual(commands, ["TARGET background\n"]);
  } finally { bridge.dispose(); }
});

test("reports runtime errors and locks new frames until a successful target selection", async () => {
  const { bridge, child, commands } = fixture();
  const errors = [];
  bridge.onError = error => errors.push(error.message);
  try {
    await bridge.prepare();
    child.stdout.write("ERROR PostMessage error=5\n");
    assert.match(errors[0], /管理员/);
    await assert.rejects(bridge.applyFrame([], ["A"]), /管理员/);
    assert.deepEqual(commands, ["TARGET background\n"]);
    await bridge.releaseAll();
    assert.equal(commands.at(-1), "ALLUP\n");
    await bridge.prepare();
    await bridge.applyFrame([], ["A"]);
    assert.equal(commands.at(-1), "FRAME - A background\n");
  } finally { bridge.dispose(); }
});

test("stopping during startup discards pending frames instead of sending keys later", async () => {
  const { bridge, child, commands } = fixture({ ready: false });
  try {
    const frame = bridge.applyFrame([], ["A"]);
    await bridge.releaseAll();
    child.stdout.write("READY\n");
    await frame;
    assert.deepEqual(commands, []);
  } finally { bridge.dispose(); }
});

test("bridge exit notifies the player even when the process exits cleanly", async () => {
  const { bridge, child } = fixture();
  const errors = [];
  bridge.onError = error => errors.push(error.message);
  try {
    await bridge.prepare();
    child.emit("exit", 0);
    assert.equal(bridge.ready, false);
    assert.match(errors[0], /exited/);
  } finally { bridge.dispose(); }
});

test("dispose drains ALLUP and EOF before any forced termination", async () => {
  const { bridge, child, commands } = fixture();
  await bridge.prepare();
  bridge.dispose();
  assert.equal(commands.at(-1), "ALLUP\n");
  assert.equal(child.stdin.writableEnded, true);
  assert.equal(child.killed, false);
  await assert.rejects(bridge.ensureStarted(), /closed/);
});

test("NO_INPUT rejects selection and frames without writing input commands", async () => {
  const { bridge, commands } = fixture();
  const before = process.env.NO_INPUT;
  process.env.NO_INPUT = "1";
  try {
    await assert.rejects(bridge.prepare(), /离线验证/);
    await assert.rejects(bridge.applyFrame([], ["A"]), /离线验证/);
    assert.deepEqual(commands, []);
  } finally {
    bridge.dispose();
    if (before === undefined) delete process.env.NO_INPUT;
    else process.env.NO_INPUT = before;
  }
});
