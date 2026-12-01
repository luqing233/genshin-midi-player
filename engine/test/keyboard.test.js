import assert from "node:assert/strict";
import test from "node:test";
import { KeyboardBridge } from "../src/keyboard.js";

test(
  "starts the Windows SendInput bridge",
  { skip: process.platform !== "win32" },
  async () => {
    const bridge = new KeyboardBridge({ logger: { error() {} } });
    try {
      assert.equal(await bridge.ping(), true);
      assert.equal(bridge.ready, true);
    } finally {
      bridge.dispose();
    }
  },
);
