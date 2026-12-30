// BGM player (ayato sound create tracks, re-encoded to 128kbps and
// loudness-matched at build time; playback only, no download links).
//
// Why fetch + Blob URL instead of `new Audio(assetUrl)`:
// the artifact runs inside the Muse app's sandboxed WebView, where the
// bundled asset files are NOT reachable by their relative "./assets/…"
// URL from a media element created in JS (the runtime rewrites img/video
// src attributes and fetch(), but not the Audio constructor). That made
// stage BGM silently fail to load on device while working in a desktop
// browser. fetch() IS routed to the bundled assets in every environment,
// so each track is fetched once, cached as a Blob URL, and played from
// that. Prefetching ahead of time also means play() can run synchronously
// inside the tap/key handler, satisfying autoplay policies.
//
// Each track loops with a short crossfade: shortly before the current
// element ends, a second element starts the same track from the top and
// the two fade into each other, so the loop point has no silent gap or
// hard cut. Switching tracks crossfades the same way.
//
// Volume follows the saved settings: master volume x BGM volume, muted
// silences it, and pausing ducks it so the pause menu (and its volume
// sliders) can be heard. Playback is attempted immediately on load (it
// starts at once where autoplay is allowed). If a play() is refused
// (autoplay policy before the first interaction), playback retries on
// ANY user gesture — tap/click anywhere, touch, key, wheel — and via a
// watchdog once the document has had user activation, so a track that
// should be playing never stays silent. `onPlayingChange` reports when
// audio is actually sounding so the UI can show/hide a "tap for BGM"
// hint; a refused autoplay never surfaces an error.
// Standalone edition: tracks are plain files under assets/media/ next to
// index.html, referenced by document-relative path (not bundled), so the
// text-only GitHub push works before the mp3s are uploaded manually.
// A track that 404s is marked unavailable and playback stays silent
// instead of retrying forever; the game itself is unaffected.
const titleUrl = "assets/media/bgm-title.mp3";
const stage1Url = "assets/media/bgm-stage1.mp3";
const stage2Url = "assets/media/bgm-stage2.mp3";
const stage3Url = "assets/media/bgm-stage3.mp3";
const stage4Url = "assets/media/bgm-stage4.mp3";
const stage5Url = "assets/media/bgm-stage5.mp3";

export type BgmKey = "title" | "stage1" | "stage2" | "stage3" | "stage4" | "stage5";

/** Custom stages reuse the BGM of the preset stage with the same theme. */
export const BGM_FOR_THEME: Record<"town" | "bamboo" | "castle" | "karakuri", BgmKey> = {
  town: "stage1",
  bamboo: "stage2",
  karakuri: "stage3",
  castle: "stage4",
};

const TRACKS: Record<BgmKey, string> = {
  title: titleUrl, // event03_土佐七色染布 (Tosa 7color dyecloth)
  stage1: stage1Url, // dungeon02_無限回廊 (Dream Corridor)
  stage2: stage2Url, // dungeon01_洞窟 (cave)
  stage3: stage3Url, // battle03_月下 (under the moonlight) — karakuri mansion
  stage4: stage4Url, // event01_main title — castle (was stage3 before insert)
  stage5: stage5Url, // battle04_焼き討ち (Burned down) — tenshu (was stage4)
};

const FADE_IN_SEC = 0.9;
const FADE_OUT_SEC = 0.7;
const LOOP_CROSSFADE_SEC = 1.6;
const DUCK_FACTOR = 0.18;
/** Minimum gap between watchdog play() retries. */
const RETRY_GAP_MS = 2000;

interface Slot {
  el: HTMLAudioElement;
  key: BgmKey;
  /** Current fade gain 0..1 and where it is heading. */
  gain: number;
  target: number;
  /** Gain units per second. */
  rate: number;
  /** True for the slot that owns the loop crossfade. */
  current: boolean;
  /** Loop crossfade already spawned for this pass. */
  loopSpawned: boolean;
  /** src has been assigned (Blob URL resolved or raw fallback). */
  srcReady: boolean;
  /** One error recovery attempt per slot. */
  errorRetried: boolean;
  lastPlayAttempt: number;
}

/** Every gesture that can unlock audio; listened for in capture phase. */
const GESTURE_EVENTS = [
  "pointerdown", "pointerup", "mousedown", "click",
  "touchstart", "touchend", "keydown", "wheel",
] as const;

export class BgmPlayer {
  /** Called whenever actual sounding playback starts or stops. */
  onPlayingChange: ((playing: boolean) => void) | null = null;
  /** Called when a track file turns out to be missing (or appears). */
  onUnavailableChange: ((key: BgmKey, unavailable: boolean) => void) | null = null;
  private unavailable = new Set<BgmKey>();
  private slots: Slot[] = [];
  /** Track that should be playing now (null = silence). */
  private key: BgmKey | null = null;
  private master = 0.7;
  private bgmLevel = 0.5;
  private muted = false;
  private duckTarget = 1;
  private duckFactor = 1;
  private suspended = false;
  private timer: number | null = null;
  private lastTick = 0;
  private blobUrls = new Map<BgmKey, string>();
  private resolving = new Map<BgmKey, Promise<string>>();
  private gestureArmed = false;
  private lastNotifiedPlaying = false;

  /** True while any slot is actually sounding (incl. crossfade tails). */
  isPlaying(): boolean {
    return this.slots.some(
      (s) => !s.el.paused && !s.el.ended && (s.target > 0 || s.gain > 0.01),
    );
  }

  private notifyPlaying() {
    const playing = this.isPlaying();
    if (playing === this.lastNotifiedPlaying) return;
    this.lastNotifiedPlaying = playing;
    this.onPlayingChange?.(playing);
  }

  /** Master volume / mute / BGM volume from the saved settings. */
  setLevels(master: number, muted: boolean, bgmLevel: number) {
    this.master = master;
    this.muted = muted;
    this.bgmLevel = bgmLevel;
    this.applyVolumes();
    // Slider / mute taps are user gestures: a good moment to (re)start a
    // track whose earlier play() was refused.
    this.resumeDesired();
  }

  /**
   * Play a track, crossfading from whatever is playing. Without
   * `restart`, asking for the track that is already current just makes
   * sure it is actually playing (title -> title keeps its place).
   */
  play(key: BgmKey, restart = false) {
    if (this.unavailable.has(key)) {
      // File not uploaded yet: silence is the correct behaviour. Clear
      // any current track so switching to a missing one still fades out.
      this.key = key;
      for (const slot of this.slots) {
        slot.current = false;
        slot.target = 0;
        slot.rate = 1 / FADE_OUT_SEC;
      }
      if (this.slots.length > 0) this.ensureTimer();
      return;
    }
    this.armGestureRetry();
    this.duckTarget = 1;
    const cur = this.slots.find((s) => s.current);
    if (!restart && this.key === key && cur && cur.key === key && cur.target > 0) {
      this.tryPlay(cur);
      this.ensureTimer();
      return;
    }
    this.key = key;
    for (const slot of this.slots) {
      slot.current = false;
      slot.target = 0;
      slot.rate = 1 / FADE_OUT_SEC;
    }
    const slot = this.spawn(key);
    slot.target = 1;
    slot.rate = 1 / FADE_IN_SEC;
    this.attachSource(slot);
    this.ensureTimer();
  }

  /** Fade out and stop everything. */
  stop() {
    this.key = null;
    this.duckTarget = 1;
    for (const slot of this.slots) {
      slot.current = false;
      slot.target = 0;
      slot.rate = 1 / FADE_OUT_SEC;
    }
    if (this.slots.length > 0) this.ensureTimer();
  }

  /** Pause menu open: duck under the menu instead of stopping outright. */
  setDucked(ducked: boolean) {
    this.duckTarget = ducked ? DUCK_FACTOR : 1;
    if (this.slots.length > 0) this.ensureTimer();
    if (!ducked) this.resumeDesired();
  }

  /** Tab hidden: freeze playback; visible again: resume where it left off. */
  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (suspended) {
      for (const slot of this.slots) slot.el.pause();
    } else {
      for (const slot of this.slots) {
        if (slot.target > 0 && !slot.el.ended) this.tryPlay(slot);
      }
      this.ensureTimer();
    }
  }

  /** Fetch + cache a track's Blob URL ahead of time (no playback). */
  prefetch(key: BgmKey) {
    void this.resolveUrl(key).catch(() => {});
  }

  /** Prefetch the stage tracks one by one so stage starts are instant. */
  prefetchStages() {
    const order: BgmKey[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];
    void (async () => {
      for (const key of order) {
        await this.resolveUrl(key).catch(() => {});
      }
    })();
  }

  dispose() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.gestureArmed) {
      for (const type of GESTURE_EVENTS) {
        window.removeEventListener(type, this.onGesture, true);
      }
      this.gestureArmed = false;
    }
    for (const slot of this.slots) {
      slot.el.pause();
      slot.el.remove();
    }
    this.slots = [];
    this.key = null;
    this.notifyPlaying();
    for (const url of this.blobUrls.values()) URL.revokeObjectURL(url);
    this.blobUrls.clear();
    this.resolving.clear();
  }

  // -- source loading -------------------------------------------------------

  /**
   * Resolve a track to a playable URL: fetch the bundled asset (routed
   * correctly in the app WebView and in a plain browser alike) and cache
   * it as a Blob URL. Falls back to the raw asset URL if fetch fails, so
   * the src assignment below still gets its chance.
   */
  private resolveUrl(key: BgmKey): Promise<string> {
    const cached = this.blobUrls.get(key);
    if (cached) return Promise.resolve(cached);
    const pending = this.resolving.get(key);
    if (pending) return pending;
    const raw = TRACKS[key];
    const candidates = [raw, `./${raw}`];
    const promise = (async (): Promise<string> => {
      let sawHttpError = false;
      for (const candidate of candidates) {
        try {
          const res = await fetch(candidate);
          if (!res.ok) { sawHttpError = true; continue; }
          const blob = await res.blob();
          if (blob.size === 0) { sawHttpError = true; continue; }
          // Force the MIME type: some hosts serve .mp3 as octet-stream,
          // which strict WebViews refuse to play.
          const url = URL.createObjectURL(
            new Blob([blob], { type: "audio/mpeg" }),
          );
          this.blobUrls.set(key, url);
          if (this.unavailable.delete(key)) {
            this.onUnavailableChange?.(key, false);
          }
          return url;
        } catch {
          // fetch itself refused (e.g. file:// pages cannot fetch):
          // fall through to the raw-path fallback below, where the
          // audio element can still load the file directly.
        }
      }
      if (sawHttpError) {
        // The host answered but the file is not there (mp3s not uploaded
        // yet): mark unavailable so nothing retries or promises sound.
        if (!this.unavailable.has(key)) {
          this.unavailable.add(key);
          this.onUnavailableChange?.(key, true);
        }
        throw new Error(`BGM file missing: ${raw}`);
      }
      return raw;
    })();
    this.resolving.set(key, promise);
    // then(cleanup, cleanup), not finally(): a missing-file rejection
    // must not surface as an unhandled promise rejection in the console.
    const cleanup = () => {
      if (this.resolving.get(key) === promise) this.resolving.delete(key);
    };
    void promise.then(cleanup, cleanup);
    return promise;
  }

  private spawn(key: BgmKey): Slot {
    const el = document.createElement("audio");
    el.loop = false; // looping is the crossfade in tick(), not el.loop
    el.preload = "auto";
    el.volume = 0;
    el.setAttribute("aria-hidden", "true");
    el.dataset.bgm = key;
    el.style.display = "none";
    document.body.appendChild(el);
    const slot: Slot = {
      el, key, gain: 0, target: 0, rate: 1 / FADE_IN_SEC,
      current: true, loopSpawned: false, srcReady: false,
      errorRetried: false, lastPlayAttempt: 0,
    };
    el.addEventListener("error", () => this.onSlotError(slot));
    // 'playing' is the authoritative "sound is coming out" signal (a
    // resolved play() promise alone can precede an immediate pause).
    el.addEventListener("playing", () => this.notifyPlaying());
    el.addEventListener("pause", () => this.notifyPlaying());
    el.addEventListener("ended", () => this.notifyPlaying());
    this.slots.push(slot);
    return slot;
  }

  /** Assign the (prefetched if possible) source and start playback. */
  private attachSource(slot: Slot) {
    const cached = this.blobUrls.get(slot.key);
    if (cached) {
      // Synchronous: play() stays inside the caller's user-gesture handler.
      this.setSrc(slot, cached);
      this.tryPlay(slot);
      return;
    }
    void this.resolveUrl(slot.key).then((url) => {
      if (!this.slots.includes(slot) || slot.target <= 0) return;
      this.setSrc(slot, url);
      this.tryPlay(slot);
    }).catch(() => {
      // Missing track file: drop the slot, stay silent, keep playing.
      slot.el.remove();
      this.slots = this.slots.filter((s) => s !== slot);
      this.notifyPlaying();
    });
  }

  private setSrc(slot: Slot, url: string) {
    slot.srcReady = true;
    // Property assignment (not the Audio constructor): the app runtime
    // rewrites src assignments to reachable URLs, and Blob URLs pass
    // through untouched in every environment.
    slot.el.src = url;
  }

  private onSlotError(slot: Slot) {
    // A load/decode error on the current track: drop the cached Blob URL,
    // fetch the asset again and retry once instead of staying silent.
    if (slot.errorRetried || !slot.current || slot.target <= 0) return;
    slot.errorRetried = true;
    const cached = this.blobUrls.get(slot.key);
    if (cached) {
      URL.revokeObjectURL(cached);
      this.blobUrls.delete(slot.key);
    }
    slot.srcReady = false;
    void this.resolveUrl(slot.key).then((url) => {
      if (!this.slots.includes(slot) || slot.target <= 0) return;
      this.setSrc(slot, url);
      slot.el.load();
      this.tryPlay(slot);
    }).catch(() => {
      slot.el.remove();
      this.slots = this.slots.filter((s) => s !== slot);
      this.notifyPlaying();
    });
  }

  // -- playback -------------------------------------------------------------

  private tryPlay(slot: Slot) {
    if (this.suspended || !slot.srcReady || !slot.el.paused || slot.el.ended) {
      return;
    }
    slot.lastPlayAttempt = performance.now();
    const p = slot.el.play();
    if (p) {
      // Refused (autoplay policy) or interrupted: the gesture listener and
      // the tick watchdog retry; never surface as an unhandled rejection.
      p.catch(() => {});
    }
  }

  /** Make sure the desired track is actually playing (gesture recovery). */
  private resumeDesired() {
    if (!this.key || this.suspended) return;
    const cur = this.slots.find((s) => s.current);
    if (cur && cur.key === this.key && cur.target > 0) {
      this.tryPlay(cur);
    } else {
      this.play(this.key);
    }
  }

  private onGesture = () => {
    // The first interaction of any kind, anywhere on screen, starts the
    // BGM (no specific button needed); later gestures recover any track
    // whose play() was refused. Already-playing tracks are untouched:
    // resumeDesired() -> tryPlay() no-ops while the element is playing.
    if (!this.isPlaying()) this.resumeDesired();
  };

  private armGestureRetry() {
    if (this.gestureArmed) return;
    this.gestureArmed = true;
    // Capture phase + passive: runs before any control's own handler and
    // never blocks scrolling or taps, so play() stays inside the gesture.
    for (const type of GESTURE_EVENTS) {
      window.addEventListener(type, this.onGesture, { capture: true, passive: true });
    }
  }

  private ensureTimer() {
    if (this.timer !== null) return;
    this.lastTick = performance.now();
    this.timer = window.setInterval(this.tick, 100);
  }

  private tick = () => {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.lastTick) / 1000);
    this.lastTick = now;

    // Duck / un-duck smoothly.
    const duckRate = dt / 0.35;
    if (this.duckFactor < this.duckTarget) {
      this.duckFactor = Math.min(this.duckTarget, this.duckFactor + duckRate);
    } else if (this.duckFactor > this.duckTarget) {
      this.duckFactor = Math.max(this.duckTarget, this.duckFactor - duckRate);
    }

    if (this.key && !this.suspended) {
      const cur = this.slots.find((s) => s.current);
      // Loop crossfade: start the next pass before this one ends.
      if (cur && !cur.loopSpawned && Number.isFinite(cur.el.duration)
        && cur.el.duration > LOOP_CROSSFADE_SEC + 1
        && cur.el.currentTime >= cur.el.duration - LOOP_CROSSFADE_SEC) {
        cur.loopSpawned = true;
        cur.current = false;
        cur.target = 0;
        cur.rate = 1 / LOOP_CROSSFADE_SEC;
        const next = this.spawn(this.key);
        next.target = 1;
        next.rate = 1 / LOOP_CROSSFADE_SEC;
        this.attachSource(next);
      } else if (
        cur && cur.srcReady && cur.target > 0 && cur.el.paused && !cur.el.ended
        && now - cur.lastPlayAttempt > RETRY_GAP_MS
        && (navigator.userActivation?.hasBeenActive ?? false)
      ) {
        // Watchdog: the desired track is loaded but not playing (refused
        // play(), WebView hiccup). Once the user has interacted, retrying
        // is allowed; before that the gesture listener handles it.
        this.tryPlay(cur);
      }
    }

    // Advance fades and drop finished slots.
    for (const slot of [...this.slots]) {
      if (slot.gain < slot.target) {
        slot.gain = Math.min(slot.target, slot.gain + slot.rate * dt);
      } else if (slot.gain > slot.target) {
        slot.gain = Math.max(slot.target, slot.gain - slot.rate * dt);
      }
      if (slot.target === 0 && slot.gain <= 0.001) {
        slot.el.pause();
        slot.el.remove();
        this.slots = this.slots.filter((s) => s !== slot);
      }
    }
    this.applyVolumes();
    this.notifyPlaying();

    if (this.slots.length === 0 && this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  };

  private applyVolumes() {
    const base = this.muted ? 0 : this.master * this.bgmLevel * this.duckFactor;
    for (const slot of this.slots) {
      slot.el.volume = Math.min(1, Math.max(0, base * slot.gain));
    }
  }
}
