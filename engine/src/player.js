import { EventEmitter } from "node:events";
import { HotkeyBridge, KeyboardBridge } from "./keyboard.js";
import { prepareMappedSong, normalizeOptions } from "./prepare-song.js";
import { buildNoteTimeline, buildScoreTimeline, buildTapTimeline, TAP_HOLD_MS } from "./playback-timeline.js";

// Preserve the public imports used by external scripts.
export { normalizeOptions, prepareMappedSong } from "./prepare-song.js";
export { buildNoteTimeline, buildScoreTimeline, buildTapTimeline, TAP_HOLD_MS } from "./playback-timeline.js";

const DEFAULT_OPTIONS = normalizeOptions();

export class Player extends EventEmitter {
  constructor({
    keyboard = new KeyboardBridge(),
    prepareSong = prepareMappedSong,
    createHotkeyBridge = true,
    now = () => Date.now(),
  } = {}) {
    super();
    this.keyboard = keyboard;
    this.playbackVersion = 0;
    this.keyboard.onError = (error) => this.#inputFailed(error);
    this.prepareSong = prepareSong;
    this.now = now;
    this.state = "idle";
    this.title = "";
    this.songId = null;
    this.instrumentId = null;
    this.startOffsetMs = 0;
    this.playStartOffsetMs = 0;
    this.pausedSourceTimeMs = 0;
    this.lastPlayRequest = null;
    this.startAt = 0;
    this.startedAt = 0;
    this.durationMs = 0;
    this.countdownEndsAt = 0;
    this.timer = null;
    this.activeKeys = [];
    this.heldCounts = new Map();
    this.timeline = [];
    this.cursor = 0;
    this.noteIndex = 0;
    this.totalNotes = 0;
    this.totalGroups = 0;
    this.lastError = null;
    this.lastStopReason = null;
    this.dryRun = false;
    this.generatedAt = 0;
    this.hotkeys = createHotkeyBridge
      ? new HotkeyBridge({
          onHotkey: (key) => this.handleHotkey(key),
        })
      : null;
  }

  async prewarm() {
    try {
      await this.keyboard.ensureStarted();
      this.hotkeys?.start();
    } catch (error) {
      this.lastError = error.message;
    }
  }

  async play(
    { song, songId, title, instrumentId, options = {} },
    { preserveOrigin = false } = {},
  ) {
    this.stop("replaced", { silent: true });
    const version = this.playbackVersion;
    const requestedStartOffset = Math.max(0, Math.round(Number(options.startOffsetMs) || 0));
    if (!preserveOrigin) this.playStartOffsetMs = requestedStartOffset;
    this.lastPlayRequest = {
      song,
      songId,
      title,
      instrumentId,
      options: { ...options, startOffsetMs: requestedStartOffset },
    };
    const prepared = this.prepareSong(song, { ...options, instrumentId });
    if (prepared.notes.length === 0) {
      throw new Error("当前筛选下没有可演奏的音符。");
    }

    this.timeline = buildNoteTimeline(prepared.notes, prepared.options.speed);
    if (prepared.options.playbackMode === "score") {
      this.timeline = buildScoreTimeline(prepared.notes, prepared.options.speed);
    } else if (prepared.options.playbackMode === "tap") {
      this.timeline = buildTapTimeline(prepared.notes, prepared.options.speed);
    }
    this.durationMs = this.timeline.at(-1)?.timeMs ?? 0;
    this.totalNotes = prepared.notes.length;
    this.totalGroups = this.timeline.length;
    this.cursor = 0;
    this.noteIndex = 0;
    this.heldCounts.clear();
    this.lastPreparedOptions = prepared.options;
    this.dryRun = prepared.options.dryRun;
    this.playbackMode = prepared.options.playbackMode;
    this.lastError = null;
    this.lastStopReason = null;
    this.title = title || "未命名曲谱";
    this.songId = songId;
    this.instrumentId = instrumentId;
    this.startOffsetMs = prepared.options.startOffsetMs;
    this.pausedSourceTimeMs = this.startOffsetMs;

    if (!this.dryRun) {
      try {
        await this.keyboard.prepare(prepared.options.inputMethod);
      } catch (error) {
        if (version !== this.playbackVersion) return this.getStatus();
        this.#inputFailed(error, version);
        throw error;
      }
      if (version !== this.playbackVersion) return this.getStatus();
      this.hotkeys?.start();
    }

    const now = this.now();
    this.countdownEndsAt = now + prepared.options.leadIn * 1000;
    this.startAt = this.countdownEndsAt;
    this.startedAt = now;
    this.state = prepared.options.leadIn > 0 ? "countdown" : "playing";
    this.generatedAt = now;
    this.emit("change", this.getStatus());

    if (this.state === "countdown") {
      this.timer = setTimeout(() => {
        this.state = "playing";
        this.#scheduleNext();
        this.emit("change", this.getStatus());
      }, prepared.options.leadIn * 1000);
    } else {
      this.#scheduleNext();
    }
    return this.getStatus();
  }

  #scheduleNext() {
    if (this.state !== "playing") return;
    clearTimeout(this.timer);
    const event = this.timeline[this.cursor];
    if (!event) {
      this.#finish();
      return;
    }

    const delay = Math.max(0, this.startAt + event.timeMs - this.now());
    this.timer = setTimeout(() => this.#fireDueEvents(), delay);
  }

  #fireDueEvents() {
    if (this.state !== "playing") return;
    const elapsed = this.now() - this.startAt;
    const version = this.playbackVersion;
    let fired = false;

    while (this.cursor < this.timeline.length && this.timeline[this.cursor].timeMs <= elapsed + 2) {
      const event = this.timeline[this.cursor];
      if (this.playbackMode === "score") {
        const releaseKeys = [...this.heldCounts.keys()];
        this.heldCounts.clear();
        for (const key of event.keys) this.heldCounts.set(key, 1);
        this.activeKeys = [...event.keys];
        this.noteIndex += event.noteCount;
        if (!this.dryRun) {
          this.keyboard
            .applyFrame(releaseKeys, event.keys, this.lastPreparedOptions?.inputMethod)
            .catch((error) => this.#inputFailed(error, version));
        }
        this.cursor += 1;
        fired = true;
        continue;
      }
      const releaseKeys = new Set();

      for (const [key, count] of event.offCounts) {
        const held = this.heldCounts.get(key) ?? 0;
        const remaining = held - count;
        if (remaining > 0) {
          this.heldCounts.set(key, remaining);
        } else if (held > 0) {
          this.heldCounts.delete(key);
          releaseKeys.add(key);
        }
      }

      for (const [key, count] of event.onCounts) {
        const held = this.heldCounts.get(key) ?? 0;
        if (held > 0) releaseKeys.add(key);
        this.heldCounts.set(key, held + count);
      }

      this.activeKeys = [...this.heldCounts.keys()];
      this.noteIndex += event.onNoteCount;
      if (!this.dryRun) {
        this.keyboard
          .applyFrame(
            [...releaseKeys],
            event.onKeys,
            this.lastPreparedOptions?.inputMethod,
          )
          .catch((error) => this.#inputFailed(error, version));
      }
      this.cursor += 1;
      fired = true;
    }

    if (fired) {
      this.generatedAt = this.now();
      this.emit("change", this.getStatus());
    }

    this.#scheduleNext();
  }

  #inputFailed(error, version = this.playbackVersion) {
    if (version !== this.playbackVersion || this.lastError) return;
    this.lastError = error.message;
    this.stop("input-error");
  }

  #finish() {
    clearTimeout(this.timer);
    this.timer = null;
    this.activeKeys = [];
    this.heldCounts.clear();
    if (!this.dryRun) this.keyboard.releaseAll().catch(() => {});
    this.state = "finished";
    this.generatedAt = this.now();
    this.emit("change", this.getStatus());
  }

  pause() {
    if (this.state !== "playing" && this.state !== "countdown") {
      return this.getStatus();
    }
    this.playbackVersion++;
    this.pausedSourceTimeMs = this.getStatus().sourceTimeMs;
    clearTimeout(this.timer);
    this.timer = null;
    this.activeKeys = [];
    this.heldCounts.clear();
    this.keyboard.releaseAll().catch(() => {});
    this.state = "paused";
    this.generatedAt = this.now();
    this.emit("change", this.getStatus());
    return this.getStatus();
  }

  async resume() {
    if (this.state !== "paused" || !this.lastPlayRequest) {
      return this.getStatus();
    }
    return this.play(
      {
        ...this.lastPlayRequest,
        options: {
          ...this.lastPlayRequest.options,
          startOffsetMs: this.pausedSourceTimeMs,
          leadIn: 0,
        },
      },
      { preserveOrigin: true },
    );
  }

  async swap(request) {
    if (this.state !== "playing" && this.state !== "countdown") {
      return this.play(request);
    }
    const position = this.getStatus().sourceTimeMs;
    return this.play(
      {
        ...request,
        options: {
          ...request.options,
          startOffsetMs: position,
          leadIn: 0,
        },
      },
      { preserveOrigin: true },
    );
  }

  setSpeed(value) {
    const speed = normalizeOptions({ speed: value }).speed;
    const previous = this.lastPreparedOptions?.speed ?? 1;
    if (!this.lastPlayRequest || speed === previous) return this.getStatus();
    const now = this.now();
    const ratio = previous / speed;
    // Keep the event cursor and held keys. Only future scheduling changes;
    // sustained notes are neither released nor retriggered at the speed change.
    this.timeline = this.timeline.map(event => ({ ...event, timeMs: event.timeMs * ratio }));
    this.durationMs *= ratio;
    if (this.state === 'playing') this.startAt = now - (now - this.startAt) * ratio;
    this.lastPreparedOptions.speed = speed;
    this.lastPlayRequest.options.speed = speed;
    if (this.state === 'playing') this.#scheduleNext();
    this.generatedAt = now;
    const status = this.getStatus();
    this.emit('change', status);
    return status;
  }

  async togglePause() {
    if (this.state === "paused") return this.resume();
    if (this.state === "playing" || this.state === "countdown") {
      return this.pause();
    }
    if (this.lastPlayRequest) {
      return this.play({
        ...this.lastPlayRequest,
        options: { ...this.lastPlayRequest.options, startOffsetMs: this.playStartOffsetMs },
      });
    }
    return this.getStatus();
  }

  async seek(sourceTimeMs) {
    if (!this.lastPlayRequest) return this.getStatus();
    const songDuration = this.lastPlayRequest.song.durationMs;
    const target = Math.max(
      this.playStartOffsetMs,
      Math.min(songDuration, Math.round(Number(sourceTimeMs) || 0)),
    );

    if (this.state === "paused") {
      this.pausedSourceTimeMs = target;
      this.generatedAt = this.now();
      this.emit("change", this.getStatus());
      return this.getStatus();
    }

    if (this.state === "playing" || this.state === "countdown") {
      return this.play(
        {
          ...this.lastPlayRequest,
          options: {
            ...this.lastPlayRequest.options,
            startOffsetMs: target,
            leadIn: 0,
          },
        },
        { preserveOrigin: true },
      );
    }

    return this.getStatus();
  }

  async seekRelative(deltaMs) {
    if (
      this.state !== "playing" &&
      this.state !== "countdown" &&
      this.state !== "paused"
    ) {
      return this.getStatus();
    }
    return this.seek(this.getStatus().sourceTimeMs + deltaMs);
  }

  async restart() {
    if (!this.lastPlayRequest) return this.getStatus();
    return this.play(
      {
        ...this.lastPlayRequest,
        options: {
          ...this.lastPlayRequest.options,
          startOffsetMs: this.playStartOffsetMs,
          leadIn: 0,
        },
      },
      { preserveOrigin: true },
    );
  }

  handleHotkey(key) {
    const reportError = (error) => {
      this.lastError = error.message;
      this.emit("change", this.getStatus());
    };

    if (key === "F8") {
      this.stop("hotkey");
    } else if (key === "F9") {
      this.togglePause().catch(reportError);
    } else if (key === "F10" || key === "F11") {
      const step = key === "F10" ? -0.1 : 0.1;
      this.setSpeed(Math.round((this.getStatus().speed + step) * 100) / 100);
    } else if (key === "F12") {
      this.restart().catch(reportError);
    }
  }

  stop(reason = "user", { silent = false } = {}) {
    this.playbackVersion++;
    clearTimeout(this.timer);
    this.timer = null;
    const wasActive =
      this.state === "playing" ||
      this.state === "countdown" ||
      this.state === "paused";
    this.activeKeys = [];
    this.heldCounts.clear();
    this.pausedSourceTimeMs = this.startOffsetMs;
    if (wasActive) {
      this.state = "stopped";
      this.lastStopReason = reason;
    } else if (this.state === "finished" && reason === "user") {
      this.state = "stopped";
      this.lastStopReason = reason;
    }
    this.generatedAt = this.now();
    this.keyboard.releaseAll().catch(() => {});
    if (!silent) this.emit("change", this.getStatus());
  }

  getStatus() {
    const now = this.now();
    const speed = this.lastPreparedOptions?.speed ?? 1;
    let elapsedMs = 0;
    let progress = 0;
    let remainingMs = this.durationMs;
    let countdownRemainingMs = 0;
    let sourceTimeMs = this.startOffsetMs;

    if (this.state === "countdown") {
      countdownRemainingMs = Math.max(0, this.countdownEndsAt - now);
      progress = 0;
    } else if (this.state === "playing") {
      elapsedMs = Math.max(0, now - this.startAt);
      progress = this.durationMs > 0 ? Math.min(1, elapsedMs / this.durationMs) : 0;
      remainingMs = Math.max(0, this.durationMs - elapsedMs);
      sourceTimeMs = this.startOffsetMs + Math.min(elapsedMs, this.durationMs) * speed;
    } else if (this.state === "finished") {
      elapsedMs = this.durationMs;
      progress = 1;
      remainingMs = 0;
      sourceTimeMs = this.startOffsetMs + this.durationMs * speed;
    } else if (this.state === "paused") {
      elapsedMs = Math.max(0, this.pausedSourceTimeMs - this.startOffsetMs) / speed;
      progress = this.durationMs > 0 ? Math.min(1, elapsedMs / this.durationMs) : 0;
      remainingMs = Math.max(0, this.durationMs - elapsedMs);
      sourceTimeMs = this.pausedSourceTimeMs;
    }

    return {
      state: this.state,
      speed,
      title: this.title,
      songId: this.songId,
      instrumentId: this.instrumentId,
      startOffsetMs: this.startOffsetMs,
      sourceTimeMs: Math.round(sourceTimeMs),
      elapsedMs: Math.round(elapsedMs),
      durationMs: Math.round(this.durationMs),
      remainingMs: Math.round(remainingMs),
      countdownRemainingMs: Math.ceil(countdownRemainingMs / 1000),
      progress,
      noteIndex: this.noteIndex,
      totalNotes: this.totalNotes,
      groupIndex: this.cursor,
      totalGroups: this.totalGroups,
      activeKeys: this.activeKeys,
      dryRun: this.dryRun,
      playbackMode: this.playbackMode ?? DEFAULT_OPTIONS.playbackMode,
      inputMethod: this.lastPreparedOptions?.inputMethod ?? DEFAULT_OPTIONS.inputMethod,
      lastError: this.lastError,
      lastStopReason: this.lastStopReason,
      generatedAt: this.generatedAt,
    };
  }

  dispose() {
    this.stop("shutdown");
    this.keyboard.onError = null;
    this.keyboard.dispose();
    this.hotkeys?.dispose();
  }
}
