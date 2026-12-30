// BGM player (ayato sound create tracks, re-encoded to 128kbps and
// loudness-matched at build time; playback only, no download links).
//
// Reliability design (BGM "mostly never plays" on phones, 2026-12-30):
// The previous design fetched each whole track (1.2-2.5MB, ~9.7MB for
// all six) into a Blob URL before playing, prefetched every stage track
// at boot, and created a brand-new <audio> element for every play().
// On a slow mobile connection the title track often was not downloaded
// yet when 「開始」 was tapped, so play() ran later, outside the tap
// gesture — which iOS/WKWebView (and strict autoplay policies) refuse
// for an element that has never played inside a gesture. The boot-time
// prefetch of all stage tracks also competed for the same bandwidth.
//
// Now:
//  - A small pool of <audio> elements is created up front and each one
//    is "unlocked" inside the first user gesture (it plays 0.05s of
//    silence), so later play() calls on those elements — after a
//    download finishes, at a loop crossfade, on a track switch from a
//    game event — are allowed even outside a gesture.
//  - Playback streams: play() assigns the bundled asset URL to the
//    element's src property synchronously (inside the tap handler when
//    there is one) and starts immediately; the browser buffers
//    progressively instead of waiting for the whole file. (The Audio
//    *constructor* URL is not routed to bundled assets in the app
//    WebView, but src property assignment is, like img/video.)
//  - A silent probe at boot (preload="metadata", no play) checks
//    whether raw asset URLs actually load in this environment. If they
//    do not — or a raw load errors / hangs while a fetched copy is
//    ready — playback falls back to fetch -> Blob URL (fetch is routed
//    to bundled assets everywhere), with the fetched bytes validated as
//    MP3 so an HTML fallback page can never be cached as "audio".
//  - Only the title track is prefetched at boot (low priority, and
//    skipped once the probe proves streaming works). Stage tracks are
//    prefetched sequentially only in the Blob-fallback environment,
//    after the first raw failure, so boot bandwidth goes to the page
//    and the title track first.
//  - play() rejections are inspected: NotAllowedError marks the track
//    "blocked" (retried on the next gesture and by a watchdog once any
//    gesture has happened — not only when navigator.userActivation
//    exists, which some WebViews lack), NotSupportedError triggers the
//    Blob fallback. `onStatusChange` reports idle/loading/blocked/
//    playing so the UI can say "読み込み中" vs "タップで再生" honestly.
//
// Leaving and returning (2026-12-30, "開いて戻ると音声が再生され
// なくなる／遅れる"): backgrounding pauses the elements and sets
// `suspended`; WebViews do not always deliver the matching
// visibilitychange on return (app switch, bfcache restore, navigating
// away and back inside the shell), so `suspended` could stick true
// and silently veto every later play()/watchdog retry. handleReturn()
// (visibility-visible / pageshow / focus from App), a self-heal in
// tick()/onGesture() whenever the document is plainly visible, and
// dispose() resetting suspended/duck state keep the flag honest.
// A track that ended while backgrounded is restarted fresh (tryPlay
// cannot revive an ended element), and raw streaming that yields
// nothing playable for RAW_HANG_MS — cold cache / dead connection
// after an app restart — falls back to a fetched Blob copy instead
// of buffering forever. SFX has the matching fix in audio.ts
// (shared AudioContext, resume from "interrupted", stale sounds
// dropped rather than played late).
//
// Start latency (2026-12-30, "BGM再生に時間がかかる"): the delay is
// mostly buffering, not game processing — playback runs on <audio>
// elements, independent of the canvas loop, and the tracks are
// already 128kbps (1.2-2.4MB, no cover art). What made starts feel
// slow: (1) the title track was only probed (preload="metadata",
// then aborted) and, once streaming was proven, deliberately not
// prefetched, so 「開始」 streamed from a cold cache; stage tracks
// were never warmed at all, so every stage start buffered cold
// while the title track faded out into silence; (2) the 0.9s
// fade-in from gain 0 (updated on a 100ms tick) made the first
// audible moment later than the first buffered moment; (3) retrying
// a stage respawned a fresh element for the same track instead of
// rewinding the buffered one; (4) the unused pixel atlas (~1.2MB)
// downloaded at boot and competed for the same bandwidth (now
// deferred in game.ts until sprite mode is selected). Fixes: warm
// the title track from boot and the likely next stage track while
// stage select / the clear screen is up (preload="auto" element,
// so the play() stream hits a warm media cache; in the
// Blob-fallback environment warm() fetches that one track's Blob
// instead — see the stall note below for how warming is kept from
// starving playback), fade in over 0.4s starting at gain 0.3, rewind
// the current element on same-track restart, and give up on a hung
// raw stream after 3.5s instead of 6s. Bitrate stays 128kbps:
// streaming start needs only the first buffer, so 96kbps would
// save little start time for a real quality loss.
//
// Stops mid-playback (2026-12-30, "BGMが止まることが増えた"): the
// warm-up downloads added for start latency ran preload="auto" (a
// full 1.2-2.5MB download, up to two at once) while another track
// was streaming, so on a slow connection the playing track starved
// and stalled — and nothing noticed: waiting/stalled were not
// monitored, isPlaying() only checked !paused, so a stalled element
// still reported "playing", the watchdog (which only retried paused
// elements) never fired, and gesture recovery saw "already playing"
// and skipped. A load that failed outright also sat idle until the
// next gesture. Fixes: warming is now single-track and gated on the
// playing track being stable (>=6s buffered ahead, or no track
// playing at all), and any stall / error / track switch / loop
// spawn immediately cancels the warm download (re-queued for when
// playback is stable again). Stall detection watches waiting/
// stalled events plus currentTime progress in tick(); a stalled
// current track reports "loading" (so the HUD pill shows) and
// recovers in stages — cancel warming, switch to a fetched Blob
// copy at the same position (or reload+seek), then rebuild the
// element — without waiting for a tap. The watchdog also restarts
// a missing current slot and retries failed loads with backoff.
//
// Stage-start gate (2026-12-30, "ステージのbgmの再生が遅い…再生される
// までローディング画面表示"): App now holds the stage start (gameplay
// and timer frozen) until isTrackPlaying(stageKey) is true, with a 60s
// safety timeout and no wait when muted / volume 0. To make that wait
// short, a warmed track's element is *adopted* as the playback slot
// instead of being released and re-streamed from a possibly cold cache
// (warm elements are pooled elements now), card hover/focus warms the
// intended stage, warm downloads run at low fetch priority, and a
// stage warm survives the title track starting (tick() still cancels
// it the moment title playback is not stable, so it cannot starve the
// playing track — the earlier stall regression stays fixed).
//
// Each track loops with a short crossfade: shortly before the current
// element ends, a second element starts the same track from the top and
// the two fade into each other, so the loop point has no silent gap or
// hard cut. Switching tracks crossfades the same way. Volume follows
// the saved settings (master x BGM volume, mute, pause ducking).
// Standalone edition: tracks are plain files under assets/media/ next
// to index.html (not bundled), so the build works before they are
// uploaded; a missing track just stays silent.
const titleUrl = "assets/media/bgm-title.mp3";
const stage1Url = "assets/media/bgm-stage1.mp3";
const stage2Url = "assets/media/bgm-stage2.mp3";
const stage3Url = "assets/media/bgm-stage3.mp3";
const stage4Url = "assets/media/bgm-stage4.mp3";
const stage5Url = "assets/media/bgm-stage5.mp3";

export type BgmKey = "title" | "stage1" | "stage2" | "stage3" | "stage4" | "stage5";

/** idle: nothing requested. loading: requested, not sounding yet
 *  (downloading/buffering). blocked: play() was refused by autoplay
 *  policy; the next tap/key retries. playing: actually sounding. */
export type BgmStatus = "idle" | "loading" | "blocked" | "playing";

/** Custom stages reuse the BGM of the preset stage with the same theme. */
export const BGM_FOR_THEME: Record<"town" | "bamboo" | "castle" | "karakuri" | "tenshu", BgmKey> = {
  town: "stage1",
  bamboo: "stage2",
  karakuri: "stage3",
  castle: "stage4",
  tenshu: "stage5",
};

const TRACKS: Record<BgmKey, string> = {
  title: titleUrl, // event03_土佐七色染布 (Tosa 7color dyecloth)
  stage1: stage1Url, // dungeon02_無限回廊 (Dream Corridor)
  stage2: stage2Url, // dungeon01_洞窟 (cave)
  stage3: stage3Url, // battle03_月下 (under the moonlight) — karakuri mansion
  stage4: stage4Url, // event01_main title — castle (was stage3 before insert)
  stage5: stage5Url, // battle04_焼き討ち (Burned down) — tenshu (was stage4)
};

const FADE_IN_SEC = 0.4;
const FADE_OUT_SEC = 0.7;
const LOOP_CROSSFADE_SEC = 1.6;
const DUCK_FACTOR = 0.18;
/** Minimum gap between watchdog play() retries. */
const RETRY_GAP_MS = 1000;
/** No currentTime progress for this long (while supposedly playing)
 *  counts as a stall, even if no waiting/stalled event arrived. */
const STALL_DETECT_MS = 2500;
/** Stall recovery stages: first Blob-switch / reload+seek, then a
 *  fresh element. Intervals are measured from the previous stage. */
const STALL_STAGE_MS = [5000, 8000];
/** Warming another track is only allowed once the playing track has
 *  at least this much audio buffered ahead of the playhead. */
const WARM_MIN_BUFFER_AHEAD_SEC = 6;
/** Failed-load retry backoff in the watchdog (doubles, capped). */
const FAILED_RETRY_BASE_MS = 8000;
const FAILED_RETRY_MAX_MS = 30000;
/** Raw streaming that has not produced canplay in this long, while a
 *  fetched Blob copy is already ready, switches to the Blob copy. */
const RAW_HANG_MS = 3500;
/** How long the boot probe waits before giving up (result: unknown). */
const PROBE_TIMEOUT_MS = 8000;
/** Pool size: current + fading-out + loop-next + one spare. */
const POOL_SIZE = 4;

/** 0.05s of silence as a WAV data URI, used to unlock pooled elements
 *  inside a user gesture. Built in code so there is no long base64
 *  literal to mistype. */
function silentWavUrl(): string {
  const sampleRate = 8000;
  const samples = 400; // 0.05s, 8bit mono (128 = silence)
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  ascii(36, "data");
  view.setUint32(40, samples, true);
  bytes.fill(128, 44);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}
const SILENT_WAV = silentWavUrl();

interface PooledElement {
  el: HTMLAudioElement;
  /** Has played (silence) inside a user gesture, so later play()
   *  calls outside a gesture are allowed on this element. */
  unlocked: boolean;
  inUse: boolean;
  /** Bumped when the element is acquired, cancelling a pending
   *  unlock cleanup that would otherwise pause real playback. */
  token: number;
}

interface Slot {
  pooled: PooledElement;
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
  /** How the current src was provided. */
  srcMode: "none" | "raw" | "blob";
  srcAssignedAt: number;
  /** readyState reached canplay (or playing) for the current src. */
  canPlay: boolean;
  /** play() was refused with NotAllowedError for the current src. */
  blocked: boolean;
  /** Blob fallback already tried for this slot. */
  fallbackTried: boolean;
  /** Load failed even after the fallback; watchdog/gesture re-attaches. */
  failed: boolean;
  lastPlayAttempt: number;
  /** The current src has actually sounded at least once (stall
   *  detection only applies after that; initial buffering is the
   *  RAW_HANG fallback's job). */
  everPlayed: boolean;
  /** Stall tracking: last observed playhead position / when it last
   *  advanced, when the current stall episode began, and how many
   *  recovery stages have already run for it. */
  lastProgressTime: number;
  lastProgressAt: number;
  stallSince: number | null;
  stallStage: number;
  /** Bumped on every src assignment so stale async fallbacks (an
   *  error/stall fetch resolving after a newer assignment) cannot
   *  reset playback. */
  srcGen: number;
  /** Position to seek to once the new src can seek (Blob switch /
   *  rebuild preserving the playhead). */
  pendingSeek: number | null;
  /** A stall-recovery fetch is in flight for this slot. */
  recovering: boolean;
  /** When the load failed / how many times, for watchdog backoff. */
  failedAt: number;
  failCount: number;
}

/** Every gesture that can unlock audio; listened for in capture phase. */
const GESTURE_EVENTS = [
  "pointerdown", "pointerup", "mousedown", "click",
  "touchstart", "touchend", "keydown", "wheel",
] as const;

export class BgmPlayer {
  /** Called whenever the playback status changes. */
  onStatusChange: ((status: BgmStatus) => void) | null = null;
  /** Called when a track becomes ready to start instantly (warm
   *  element buffered / Blob copy fetched / slot can play). Drives
   *  the loading overlay's BGM line. */
  onReadyChange: (() => void) | null = null;
  private pool: PooledElement[] = [];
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
  /** Any user gesture seen since construction (watchdog gate; some
   *  WebViews have no navigator.userActivation). */
  private hasGesture = false;
  private lastStatus: BgmStatus = "idle";
  /** Whether raw asset URLs load via src assignment here:
   *  null = not known yet, true = streaming works, false = use Blob. */
  private rawWorks: boolean | null = null;
  private probeDone: Promise<void> | null = null;
  private stagesPrefetchStarted = false;
  /** preload="auto" element warming the media cache for the track
   *  that is about to be played (title at boot, next stage at stage
   *  select). At most ONE at a time, and only started while the
   *  playing track is stable (see canWarmNow): a full-track warm
   *  download competing with the playing stream was starving it
   *  into stalls on slow connections. */
  private warmEls = new Map<BgmKey, PooledElement>();
  /** Track asked to warm but waiting for a stable-playback window
   *  (latest request wins; re-queued when a warm download is
   *  cancelled to protect playback). */
  private pendingWarm: BgmKey | null = null;
  /** Tracks known ready to start instantly (warm canplay / Blob
   *  cached / slot canplay). Kept after the warm element is
   *  released: the media cache stays warm. */
  private readyKeys = new Set<BgmKey>();
  /** Bumped on dispose so async prefetch loops stop. */
  private generation = 0;

  constructor() {
    this.ensurePool();
    this.probeRaw();
  }

  /** True while any slot is actually sounding (incl. crossfade
   *  tails). readyState >= 3 (HAVE_FUTURE_DATA) is required: a
   *  stalled element is !paused yet silent, and counting it as
   *  playing used to veto both the watchdog and gesture recovery. */
  isPlaying(): boolean {
    return this.slots.some(
      (s) => !s.el.paused && !s.el.ended && s.el.readyState >= 3
        && (s.target > 0 || s.gain > 0.01),
    );
  }

  /**
   * True when this exact track is actually sounding now: it owns the
   * current slot, is not paused/seeking/ended, has future data
   * buffered, and is not in a stall episode. Unlike getStatus() ===
   * "playing" (which a crossfade tail of the previous track can
   * satisfy while the new track is still buffering), this is the
   * stage-start gate's release condition.
   */
  isTrackPlaying(key: BgmKey): boolean {
    const cur = this.slots.find((s) => s.current);
    return !!cur && cur.key === key && cur.target > 0
      && !cur.el.paused && !cur.el.ended && !cur.el.seeking
      && cur.el.readyState >= 3 && cur.stallSince === null;
  }

  /** Explicit retry from a tap on the stage-BGM loading overlay. */
  retry() {
    this.hasGesture = true;
    this.healSuspended();
    this.ensurePool();
    for (const pooled of this.pool) this.unlock(pooled);
    this.resumeDesired();
    this.notifyStatus();
  }

  getStatus(): BgmStatus {
    if (!this.key) return "idle";
    const cur = this.slots.find((s) => s.current);
    // A stalled current track is "loading" even if a crossfade tail
    // is still audible: the HUD pill should say so.
    if (cur && cur.stallSince !== null) return "loading";
    if (this.isPlaying()) return "playing";
    if (cur?.blocked) return "blocked";
    return "loading";
  }

  /** True when `key` can start (near-)instantly: Blob copy cached,
   *  warm element buffered, or a slot for it can already play. */
  isReady(key: BgmKey): boolean {
    return this.readyKeys.has(key)
      || this.blobUrls.has(key)
      || (this.warmEls.get(key)?.el.readyState ?? 0) >= 3
      || this.slots.some((s) => s.key === key && s.canPlay);
  }

  private markReady(key: BgmKey) {
    if (this.readyKeys.has(key)) return;
    this.readyKeys.add(key);
    this.onReadyChange?.();
  }

  private notifyStatus() {
    const status = this.getStatus();
    if (status === this.lastStatus) return;
    this.lastStatus = status;
    this.onStatusChange?.(status);
  }

  /** Master volume / mute / BGM volume from the saved settings. */
  setLevels(master: number, muted: boolean, bgmLevel: number) {
    // Guard against NaN / out-of-range saved values: assigning NaN
    // to el.volume throws in some engines and would break the tick.
    const clamp = (v: number, fallback: number) =>
      Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
    this.master = clamp(master, 0.7);
    this.muted = muted;
    this.bgmLevel = clamp(bgmLevel, 0.5);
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
    this.healSuspended();
    this.ensurePool();
    this.duckTarget = 1;
    const cur = this.slots.find((s) => s.current);
    if (!restart && this.key === key && cur && cur.key === key && cur.target > 0) {
      // A warm download for another track (e.g. the next stage, warmed
      // while the title track plays) survives: tick() cancels it the
      // moment this playback is not stable, so it cannot starve it.
      if (this.warmEls.has(key)) this.releaseWarm(key);
      if (cur.failed) this.reattach(cur);
      else if (cur.stallSince !== null) this.recoverStalled(cur);
      else this.tryPlay(cur);
      this.ensureTimer();
      this.notifyStatus();
      return;
    }
    // Restarting the track that is already loaded (stage retry):
    // rewind the buffered element instead of spawning a fresh one
    // that has to buffer from a cold cache again.
    if (restart && cur && cur.key === key && cur.target > 0 && cur.canPlay && !cur.failed) {
      if (this.warmEls.has(key)) this.releaseWarm(key);
      this.key = key;
      cur.loopSpawned = false;
      // The seek back to 0 may itself need buffering (the head may
      // have been evicted): reset progress tracking so the stall
      // ladder watches the seek instead of trusting the old state.
      cur.stallSince = null;
      cur.stallStage = 0;
      cur.lastProgressTime = 0;
      cur.lastProgressAt = performance.now();
      try { cur.el.currentTime = 0; } catch { /* not seekable yet */ }
      cur.gain = Math.max(cur.gain, 0.3);
      cur.target = 1;
      cur.rate = 1 / FADE_IN_SEC;
      this.tryPlay(cur);
      this.ensureTimer();
      this.applyVolumes();
      this.notifyStatus();
      return;
    }
    this.key = key;
    // Adopt the warmed element for this track if there is one: its
    // buffered data carries straight into playback instead of being
    // released and re-streamed from a possibly cold cache. Every
    // other warm download is dropped — the track starting now owns
    // the bandwidth; callers re-ask for the next track afterwards
    // (clear screen, stage select) and that warm then waits for
    // stable playback.
    const warmPooled = this.warmEls.get(key);
    if (warmPooled) this.warmEls.delete(key);
    this.cancelWarm(true);
    for (const slot of this.slots) {
      slot.current = false;
      slot.target = 0;
      slot.rate = 1 / FADE_OUT_SEC;
    }
    const slot = this.spawn(key, warmPooled);
    // Start part-way up the fade so the first buffered audio is
    // actually audible, not 0.9s of near-silence.
    slot.gain = 0.3;
    slot.target = 1;
    slot.rate = 1 / FADE_IN_SEC;
    this.attachSource(slot);
    this.ensureTimer();
    this.applyVolumes();
    this.notifyStatus();
  }

  /** Fade out and stop everything. */
  stop() {
    this.key = null;
    this.duckTarget = 1;
    this.cancelWarm(true);
    for (const slot of this.slots) {
      slot.current = false;
      slot.target = 0;
      slot.rate = 1 / FADE_OUT_SEC;
    }
    if (this.slots.length > 0) this.ensureTimer();
    this.notifyStatus();
  }

  /** Pause menu open: duck under the menu instead of stopping outright. */
  setDucked(ducked: boolean) {
    this.duckTarget = ducked ? DUCK_FACTOR : 1;
    if (this.slots.length > 0) this.ensureTimer();
    if (!ducked) this.resumeDesired();
  }

  /** Tab hidden: freeze playback; visible again: resume where it left off. */
  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) {
      if (!suspended) this.handleReturn();
      return;
    }
    this.suspended = suspended;
    if (suspended) {
      for (const slot of this.slots) slot.el.pause();
    } else {
      this.resumeDesired();
      this.ensureTimer();
    }
    this.notifyStatus();
  }

  /**
   * The page is back in the foreground (visibilitychange-visible,
   * pageshow after a bfcache restore, window focus). WebViews do not
   * always deliver the matching visibility event after the app is
   * backgrounded or the player navigates away and back, which used to
   * leave `suspended` stuck true: every play()/watchdog retry then
   * early-returned and BGM never sounded again until a full reload.
   * Clearing the flag here (and self-healing it in tick()/onGesture()
   * whenever the document is plainly visible) plus an immediate
   * resumeDesired() makes the return path not depend on one event.
   * No-op before 「開始」 (key is null), so the title stays silent.
   */
  handleReturn() {
    if (document.hidden) return;
    this.suspended = false;
    this.ensurePool();
    this.resumeDesired();
    if (this.slots.length > 0) this.ensureTimer();
    this.notifyStatus();
  }

  /** A stuck `suspended` flag must never outlive actual visibility. */
  private healSuspended() {
    if (this.suspended && !document.hidden) this.suspended = false;
  }

  /**
   * Warm a track that is about to be played, without playing it.
   * Streaming environment: a muted preload="auto" element downloads
   * the track into the media cache, so the later play() stream
   * starts from warm cache instead of buffering cold. Blob-fallback
   * environment: fetch that one track's Blob copy (play() there
   * waits for the whole file, so having it ready is the point).
   *
   * Warming must never starve the track that is playing now — that
   * competition is what made BGM stop mid-playback after warm-up
   * was added. So: at most one warm download at a time, it only
   * *starts* while playback is stable (canWarmNow), and it is
   * cancelled the moment playback needs the bandwidth (track
   * switch, loop spawn, stall, error), then re-queued for the next
   * stable window. The request itself is just recorded here; tick()
   * starts it when the window opens.
   */
  warm(key: BgmKey) {
    if (key === this.key || this.blobUrls.has(key)) return;
    if (this.warmEls.has(key)) return;
    this.pendingWarm = key; // latest request wins
    this.ensureTimer(); // tick() opens the warm window when stable
    this.tryStartWarm();
  }

  /** Seconds of audio buffered ahead of the playhead (0 if unknown). */
  private bufferedAhead(el: HTMLAudioElement): number {
    try {
      const ranges = el.buffered;
      for (let i = 0; i < ranges.length; i++) {
        if (ranges.start(i) <= el.currentTime && el.currentTime <= ranges.end(i)) {
          return ranges.end(i) - el.currentTime;
        }
      }
    } catch { /* buffered unavailable in some WebViews */ }
    return 0;
  }

  /**
   * May a warm download start now? Only when nothing is playing
   * (boot: warming the title track) or the current track is
   * sounding with plenty buffered ahead — never while it is still
   * buffering, stalled, or about to loop into a fresh element.
   */
  private canWarmNow(): boolean {
    if (document.hidden || this.suspended) return false;
    if (!this.key) return true;
    const cur = this.slots.find((s) => s.current);
    if (!cur) return false;
    if (!cur.everPlayed || cur.el.paused || cur.el.ended) return false;
    if (cur.stallSince !== null || cur.el.readyState < 3) return false;
    // Fully buffered (buffered to the end) is stable by definition:
    // the playing track needs no more bandwidth, loop spawn included
    // (the next pass streams the same URL from cache).
    if (Number.isFinite(cur.el.duration)
      && this.bufferedAhead(cur.el) >= cur.el.duration - cur.el.currentTime - 0.5) return true;
    if (Number.isFinite(cur.el.duration)
      && cur.el.currentTime >= cur.el.duration - LOOP_CROSSFADE_SEC - 2) return false;
    return this.bufferedAhead(cur.el) >= WARM_MIN_BUFFER_AHEAD_SEC;
  }

  private tryStartWarm() {
    const key = this.pendingWarm;
    if (!key || key === this.key || this.blobUrls.has(key)) {
      if (key === this.key || (key && this.blobUrls.has(key))) this.pendingWarm = null;
      return;
    }
    if (this.warmEls.has(key)) { this.pendingWarm = null; return; }
    if (!this.canWarmNow()) return; // tick() retries when stable
    this.pendingWarm = null;
    if (this.rawWorks === false) {
      void this.resolveUrl(key)
        .then(() => this.markReady(key))
        .catch(() => {});
      return;
    }
    // One warm download at a time: a newer request replaces the old.
    // The warm element is a pooled element, so play() can adopt it
    // (buffered data included) instead of re-streaming the track.
    for (const other of [...this.warmEls.keys()]) this.releaseWarm(other);
    const pooled = this.acquire();
    const el = pooled.el;
    el.preload = "auto";
    el.muted = true;
    el.volume = 0;
    this.setFetchPriority(el, "low");
    this.warmEls.set(key, pooled);
    el.src = TRACKS[key];
    el.load();
  }

  private releaseWarm(key: BgmKey) {
    const pooled = this.warmEls.get(key);
    if (!pooled) return;
    this.warmEls.delete(key);
    const el = pooled.el;
    el.pause();
    el.removeAttribute("src");
    el.load();
    el.muted = false;
    el.volume = 0;
    pooled.inUse = false;
  }

  /** Warm downloads yield to the playing stream where the engine
   *  supports fetch priority; playback elements ask for high. */
  private setFetchPriority(el: HTMLAudioElement, value: "low" | "high") {
    try {
      (el as HTMLAudioElement & { fetchPriority?: string }).fetchPriority = value;
    } catch { /* unsupported engine */ }
  }

  /**
   * Cancel any warm download to give the bandwidth back to
   * playback. With `dropPending` the queued request is forgotten
   * too (track switch: the caller re-asks for the next track);
   * otherwise it is re-queued and resumes once playback is stable
   * again (stall / error / loop spawn).
   */
  private cancelWarm(dropPending: boolean) {
    const active = [...this.warmEls.keys()];
    for (const key of active) this.releaseWarm(key);
    if (dropPending) {
      this.pendingWarm = null;
    } else if (!this.pendingWarm) {
      const requeue = active.find((k) => k !== this.key);
      if (requeue) this.pendingWarm = requeue;
    }
  }

  /** Wait until warming may start (used by Blob prefetch loops). */
  private async waitForWarmWindow(generation: number): Promise<boolean> {
    while (generation === this.generation) {
      if (this.canWarmNow()) return true;
      await new Promise((r) => window.setTimeout(r, 500));
    }
    return false;
  }

  /**
   * Boot prefetch for the title track: warm it (above), and in the
   * Blob-fallback environment also fetch its Blob copy first, then
   * the stage tracks sequentially, so stage starts there do not
   * wait for a full download. Waits for the boot probe to learn
   * which environment this is.
   */
  prefetch(key: BgmKey) {
    this.warm(key);
    if (this.rawWorks === true) return;
    const generation = this.generation;
    const fetchBlob = async () => {
      // At boot nothing is playing, so this starts immediately; if
      // the probe only failed after playback began, the fetch waits
      // for a stable window instead of competing with the stream
      // (attachSource's own fallback fetch is not gated — that one
      // *is* the playback).
      if (key !== this.key && !(await this.waitForWarmWindow(generation))) return;
      await this.resolveUrl(key).catch(() => {});
      if (this.blobUrls.has(key)) this.markReady(key);
      this.prefetchStages();
    };
    if (this.rawWorks === false) {
      void fetchBlob();
      return;
    }
    void this.probeDone?.then(() => {
      if (this.rawWorks !== true) void fetchBlob();
    });
  }

  /** Prefetch stage tracks one by one. Only in the Blob-fallback
   *  environment (called internally after the first raw failure);
   *  when streaming works, stage starts stream and need no prefetch.
   *  Each fetch waits for a stable-playback window: downloading
   *  ~8MB of stage tracks back-to-back while a track streams was
   *  another way playback got starved in this environment. */
  prefetchStages() {
    if (this.rawWorks !== false || this.stagesPrefetchStarted) return;
    this.stagesPrefetchStarted = true;
    const generation = this.generation;
    const order: BgmKey[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];
    void (async () => {
      for (const key of order) {
        if (this.blobUrls.has(key)) continue;
        if (key !== this.key && !(await this.waitForWarmWindow(generation))) return;
        await this.resolveUrl(key).catch(() => {});
        if (this.blobUrls.has(key)) this.markReady(key);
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
    for (const slot of this.slots) slot.el.pause();
    this.slots = [];
    this.generation += 1; // stop async prefetch loops
    this.pendingWarm = null;
    this.readyKeys.clear();
    for (const key of [...this.warmEls.keys()]) this.releaseWarm(key);
    for (const pooled of this.pool) {
      // Release the element fully: pause alone can leave a download /
      // decoder alive in the WebView after the app unmounts.
      pooled.el.pause();
      pooled.el.removeAttribute("src");
      pooled.el.load();
      pooled.el.remove();
    }
    this.pool = [];
    this.key = null;
    // The player object may be reused after a remount (same App
    // instance, effect cleanup + re-run): a `suspended`/`ducked`
    // state from before the unmount must not silence the next mount.
    this.suspended = false;
    this.duckTarget = 1;
    this.duckFactor = 1;
    this.notifyStatus();
    for (const url of this.blobUrls.values()) URL.revokeObjectURL(url);
    this.blobUrls.clear();
    this.resolving.clear();
    this.stagesPrefetchStarted = false;
    // rawWorks / hasGesture survive: they describe the environment and
    // the session, and the player may be reused after a remount.
  }

  // -- element pool ---------------------------------------------------------

  private ensurePool() {
    this.armGestureRetry();
    while (this.pool.length < POOL_SIZE) this.pool.push(this.createPooled());
  }

  private createPooled(): PooledElement {
    const el = document.createElement("audio");
    el.loop = false; // looping is the crossfade in tick(), not el.loop
    el.preload = "auto";
    el.volume = 0;
    el.setAttribute("aria-hidden", "true");
    el.style.display = "none";
    document.body.appendChild(el);
    const pooled: PooledElement = { el, unlocked: false, inUse: false, token: 0 };
    const slotOf = () => this.slots.find((s) => s.el === el);
    el.addEventListener("error", () => {
      const slot = slotOf();
      if (slot) { this.onSlotError(slot); return; }
      for (const [key, pooled] of this.warmEls) {
        if (pooled.el === el) { this.releaseWarm(key); break; }
      }
    });
    // 'playing' is the authoritative "sound is coming out" signal (a
    // resolved play() promise alone can precede an immediate pause).
    el.addEventListener("playing", () => {
      const slot = slotOf();
      if (slot) {
        slot.canPlay = true;
        slot.blocked = false;
        slot.everPlayed = true;
        slot.failCount = 0;
        // Sound is flowing again: the stall episode is over.
        slot.stallSince = null;
        slot.stallStage = 0;
        slot.lastProgressTime = el.currentTime;
        slot.lastProgressAt = performance.now();
        if (slot.srcMode === "raw") this.rawWorks = true;
        this.markReady(slot.key);
      }
      this.notifyStatus();
    });
    el.addEventListener("canplay", () => {
      const slot = slotOf();
      if (slot) {
        slot.canPlay = true;
        if (slot.srcMode === "raw") this.rawWorks = true;
        this.applyPendingSeek(slot);
        this.markReady(slot.key);
        return;
      }
      for (const [key, pooled] of this.warmEls) {
        if (pooled.el === el) { this.markReady(key); break; }
      }
    });
    el.addEventListener("loadedmetadata", () => {
      const slot = slotOf();
      if (slot) this.applyPendingSeek(slot);
    });
    // Buffer starvation mid-playback. Mark the stall immediately
    // (status -> loading, warm download cancelled) instead of
    // waiting for tick()'s progress check to notice silence.
    const onStallEvent = () => {
      const slot = slotOf();
      if (slot) this.noteStall(slot);
    };
    el.addEventListener("waiting", onStallEvent);
    el.addEventListener("stalled", onStallEvent);
    el.addEventListener("pause", () => this.notifyStatus());
    el.addEventListener("ended", () => this.notifyStatus());
    return pooled;
  }

  private acquire(): PooledElement {
    this.ensurePool();
    const pooled =
      this.pool.find((p) => !p.inUse && p.unlocked) ??
      this.pool.find((p) => !p.inUse) ??
      (() => {
        const extra = this.createPooled();
        this.pool.push(extra);
        return extra;
      })();
    pooled.inUse = true;
    pooled.token += 1; // cancel any pending unlock cleanup
    pooled.el.muted = false;
    this.setFetchPriority(pooled.el, "high");
    return pooled;
  }

  private release(slot: Slot) {
    slot.el.pause();
    // Stop any in-flight download of the faded-out track.
    slot.el.removeAttribute("src");
    slot.el.load();
    slot.pooled.inUse = false;
  }

  /** Play silence on an idle pooled element inside a user gesture, so
   *  this element may play real audio later, outside a gesture. */
  private unlock(pooled: PooledElement) {
    if (pooled.unlocked || pooled.inUse) return;
    pooled.unlocked = true; // the attempt inside the gesture is what counts
    const token = pooled.token;
    const el = pooled.el;
    el.muted = true;
    el.src = SILENT_WAV;
    const cleanup = () => {
      if (pooled.token !== token || pooled.inUse) return;
      el.pause();
      el.muted = false;
    };
    const p = el.play();
    if (p) p.then(cleanup).catch(cleanup);
    else cleanup();
  }

  // -- source loading -------------------------------------------------------

  /**
   * Silent boot probe: does assigning a raw bundled-asset URL to an
   * audio element's src actually load in this environment? Never
   * plays; on success the element stays on as the title track's
   * warm element. The result decides streaming vs the fetch->Blob
   * fallback.
   */
  private probeRaw() {
    if (this.rawWorks !== null || this.probeDone) return;
    this.probeDone = new Promise<void>((resolve) => {
      // A pooled element: on success it stays as the title warm
      // element and 「開始」 adopts it with its buffer intact.
      const pooled = this.acquire();
      const el = pooled.el;
      // preload="auto", not "metadata": the probe doubles as the
      // title track's warm element (kept in warmEls on success or
      // timeout), so the download it starts is the one 「開始」
      // later streams from cache, not a throwaway metadata fetch
      // that gets aborted just as it gets going.
      el.preload = "auto";
      el.muted = true;
      el.volume = 0;
      this.setFetchPriority(el, "low");
      let settled = false;
      const settle = (works: boolean | null) => {
        if (settled) return;
        settled = true;
        if (works !== null && this.rawWorks === null) {
          this.rawWorks = works;
          // Stage-track prefetching is chained after the title
          // prefetch (see prefetch()), not started here, so the title
          // track keeps first claim on the bandwidth.
        }
        if (works === false || this.key === "title") {
          // Raw URLs do not load here, or the title track is already
          // playing. Release only if this element is still the warm
          // element — if 「開始」 adopted it, it is the playing slot
          // and must not be touched.
          if (this.warmEls.get("title") === pooled) this.releaseWarm("title");
        }
        // Otherwise the element simply stays registered in warmEls
        // (it was put there before the download started, below).
        resolve();
      };
      el.addEventListener("loadedmetadata", () => settle(true));
      el.addEventListener("error", () => settle(false));
      window.setTimeout(() => settle(null), PROBE_TIMEOUT_MS);
      // Register as the title warm element *before* starting the
      // download: prefetch("title") runs right after construction
      // and must see this element instead of creating a second one
      // downloading the same track in parallel. (canplay marking
      // ready is handled by the pooled element's own listener.)
      if (!this.warmEls.has("title")) this.warmEls.set("title", pooled);
      el.src = TRACKS.title;
    });
  }

  /**
   * Resolve a track to a fetched Blob URL: fetch the bundled asset
   * (routed correctly in the app WebView and in a plain browser alike)
   * and cache it. The bytes are validated as MP3 (ID3 tag or MPEG
   * frame sync) so an HTML fallback page served with status 200 is
   * never cached as audio. Falls back to the raw asset URL if every
   * fetch fails, so the src assignment still gets its chance.
   */
  private resolveUrl(key: BgmKey): Promise<string> {
    const cached = this.blobUrls.get(key);
    if (cached) return Promise.resolve(cached);
    const pending = this.resolving.get(key);
    if (pending) return pending;
    const raw = TRACKS[key];
    const candidates = [raw, raw.replace(/^\.\//, "")].filter(
      (v, i, a) => a.indexOf(v) === i,
    );
    const promise = (async (): Promise<string> => {
      for (const candidate of candidates) {
        // Bounded fetch: a hung connection must not block the
        // fallback (or stall recovery) forever.
        const controller = new AbortController();
        const abortTimer = window.setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch(candidate, {
            priority: "low", signal: controller.signal,
          } as RequestInit);
          if (!res.ok) continue;
          const blob = await res.blob();
          if (blob.size === 0) continue;
          const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
          const isMp3 =
            (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) || // "ID3"
            (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0); // frame sync
          if (!isMp3) continue;
          // Force the MIME type: some hosts serve .mp3 as octet-stream,
          // which strict WebViews refuse to play.
          const url = URL.createObjectURL(
            new Blob([blob], { type: "audio/mpeg" }),
          );
          this.blobUrls.set(key, url);
          this.markReady(key);
          return url;
        } catch {
          // try the next candidate / raw fallback
        } finally {
          window.clearTimeout(abortTimer);
        }
      }
      return raw;
    })();
    this.resolving.set(key, promise);
    void promise.finally(() => {
      if (this.resolving.get(key) === promise) this.resolving.delete(key);
    });
    return promise;
  }

  private spawn(key: BgmKey, adopted?: PooledElement): Slot {
    const pooled = adopted ?? this.acquire();
    if (adopted) {
      // Warmed element adopted as the playback slot: keep its src and
      // buffer, just unmute it (volume is set by applyVolumes()).
      pooled.token += 1;
      pooled.el.muted = false;
      pooled.el.volume = 0;
      this.setFetchPriority(pooled.el, "high");
    }
    pooled.el.dataset.bgm = key;
    const slot: Slot = {
      pooled, el: pooled.el, key, gain: 0, target: 0, rate: 1 / FADE_IN_SEC,
      current: true, loopSpawned: false,
      srcMode: adopted ? "raw" : "none",
      srcAssignedAt: adopted ? performance.now() : 0,
      canPlay: adopted ? pooled.el.readyState >= 3 : false,
      blocked: false, fallbackTried: false, failed: false,
      lastPlayAttempt: 0, everPlayed: false,
      lastProgressTime: 0, lastProgressAt: performance.now(),
      stallSince: null, stallStage: 0, srcGen: 0, pendingSeek: null,
      recovering: false, failedAt: 0, failCount: 0,
    };
    this.slots.push(slot);
    return slot;
  }

  private setSrc(slot: Slot, url: string, mode: "raw" | "blob") {
    slot.srcMode = mode;
    slot.srcAssignedAt = performance.now();
    slot.canPlay = false;
    slot.blocked = false;
    slot.srcGen += 1;
    // The new src gets a fresh chance: stall timing restarts (the
    // recovery stage counter is kept by the caller when this is a
    // stall-recovery switch, so the ladder keeps escalating).
    slot.stallSince = null;
    slot.lastProgressTime = slot.pendingSeek ?? 0;
    slot.lastProgressAt = performance.now();
    // Property assignment (not the Audio constructor): the app runtime
    // rewrites src assignments to reachable URLs, and Blob URLs pass
    // through untouched in every environment.
    slot.el.src = url;
  }

  /** Seek to the preserved playhead once the new src can seek. */
  private applyPendingSeek(slot: Slot) {
    if (slot.pendingSeek === null) return;
    const pos = slot.pendingSeek;
    if (!Number.isFinite(slot.el.duration)) return; // wait for metadata
    slot.pendingSeek = null;
    if (pos > 0.25 && pos < slot.el.duration - 0.5) {
      try { slot.el.currentTime = pos; } catch { /* not seekable */ }
    }
    slot.lastProgressTime = slot.el.currentTime;
    slot.lastProgressAt = performance.now();
  }

  /**
   * The current track stopped sounding mid-playback (waiting /
   * stalled event, or tick() saw the playhead freeze). First
   * response is always to stop competing with it: cancel the warm
   * download. Recovery stages run from tick() / gestures.
   */
  private noteStall(slot: Slot) {
    if (!slot.current || slot.target <= 0 || !slot.everPlayed) return;
    if (this.suspended || slot.el.paused || slot.el.ended) return;
    if (slot.stallSince === null) {
      slot.stallSince = performance.now();
      this.cancelWarm(false);
      this.notifyStatus();
    }
  }

  /** Switch a slot's source while keeping the playhead position. */
  private switchSrcPreserving(slot: Slot, url: string, mode: "raw" | "blob") {
    const pos = slot.el.currentTime;
    slot.pendingSeek = Number.isFinite(pos) ? pos : null;
    this.setSrc(slot, url, mode);
    slot.el.load();
    this.applyPendingSeek(slot);
    this.tryPlay(slot);
    this.notifyStatus();
  }

  /**
   * One recovery stage for a stalled current track. Stage 1: move
   * to a fetched Blob copy at the same position (fetching it if
   * needed — the raw stream is evidently not delivering), or
   * reload+seek when already on Blob / the fallback was tried.
   * Stage 2: rebuild on a fresh pooled element at the same
   * position, fading the stuck one out. Serialized via
   * `recovering` + srcGen so overlapping async fallbacks cannot
   * reset each other.
   */
  private recoverStalled(slot: Slot) {
    if (!slot.current || slot.target <= 0 || slot.recovering) return;
    this.cancelWarm(false);
    slot.stallStage += 1;
    slot.stallSince = performance.now(); // next stage's interval
    if (slot.stallStage >= 2) {
      const pos = slot.el.currentTime;
      slot.current = false;
      slot.target = 0;
      slot.rate = 1 / 0.3;
      slot.stallSince = null;
      const next = this.spawn(slot.key);
      next.gain = Math.max(slot.gain, 0.3);
      next.target = 1;
      next.rate = 1 / FADE_IN_SEC;
      next.pendingSeek = Number.isFinite(pos) && pos > 0.25 ? pos : null;
      this.attachSource(next);
      this.ensureTimer();
      this.applyVolumes();
      this.notifyStatus();
      return;
    }
    const cached = this.blobUrls.get(slot.key);
    if (slot.srcMode === "raw" && cached) {
      this.switchSrcPreserving(slot, cached, "blob");
      return;
    }
    if (slot.srcMode === "raw" && !slot.fallbackTried) {
      slot.fallbackTried = true;
      slot.recovering = true;
      const gen = slot.srcGen;
      void this.resolveUrl(slot.key).then((url) => {
        slot.recovering = false;
        if (!this.slots.includes(slot) || !slot.current || slot.target <= 0) return;
        if (slot.srcGen !== gen) return; // a newer assignment won
        if (slot.stallSince === null && slot.el.readyState >= 3) return; // recovered
        this.switchSrcPreserving(slot, url, url === TRACKS[slot.key] ? "raw" : "blob");
      }).catch(() => { slot.recovering = false; });
      return;
    }
    // Already on a Blob copy (or fallback exhausted): reload the
    // element and seek back — clears a wedged decoder/connection.
    const pos = slot.el.currentTime;
    slot.pendingSeek = Number.isFinite(pos) ? pos : null;
    slot.srcGen += 1;
    slot.stallSince = performance.now();
    slot.lastProgressAt = performance.now();
    slot.el.load();
    this.applyPendingSeek(slot);
    this.tryPlay(slot);
    this.notifyStatus();
  }

  /**
   * Give a slot its source and start playback. Streaming raw first
   * (synchronous, so play() stays inside the caller's gesture and
   * buffering is progressive); a ready Blob copy is used when there is
   * one, and is fetched as the fallback when raw URLs are known not
   * to load here. The element is gesture-unlocked either way, so the
   * asynchronous Blob path can still start without another tap.
   */
  private attachSource(slot: Slot) {
    if (slot.srcMode === "raw" && slot.el.src) {
      // Adopted warm element: the download is already in flight (or
      // buffered) on this element — just play it from the top.
      if (slot.el.currentTime > 0.25) {
        try { slot.el.currentTime = 0; } catch { /* not seekable yet */ }
      }
      this.tryPlay(slot);
      return;
    }
    const cached = this.blobUrls.get(slot.key);
    if (cached) {
      this.setSrc(slot, cached, "blob");
      this.tryPlay(slot);
      return;
    }
    if (this.rawWorks === false) {
      slot.srcMode = "none";
      const gen = slot.srcGen;
      void this.resolveUrl(slot.key).then((url) => {
        if (!this.slots.includes(slot) || slot.target <= 0 || slot.srcGen !== gen) return;
        this.setSrc(slot, url, url === TRACKS[slot.key] ? "raw" : "blob");
        this.tryPlay(slot);
        this.notifyStatus();
      });
      return;
    }
    this.setSrc(slot, TRACKS[slot.key], "raw");
    this.tryPlay(slot);
  }

  /** Re-attach a slot whose load failed outright (gesture/watchdog). */
  private reattach(slot: Slot) {
    slot.failed = false;
    slot.fallbackTried = false;
    slot.everPlayed = false;
    slot.stallSince = null;
    slot.stallStage = 0;
    slot.srcGen += 1; // invalidate any stale async fallback
    this.attachSource(slot);
  }

  private onSlotError(slot: Slot) {
    if (!slot.current || slot.target <= 0) return;
    // Playback needs the bandwidth for its own fallback fetch.
    this.cancelWarm(false);
    if (slot.srcMode === "raw" && !slot.fallbackTried) {
      // Raw asset URLs do not load in this environment: switch this
      // slot (and, via prefetchStages, future stage starts) to the
      // fetch -> Blob path, keeping the playhead if it had sounded.
      slot.fallbackTried = true;
      this.rawWorks = false;
      this.prefetchStages();
      const gen = slot.srcGen;
      void this.resolveUrl(slot.key).then((url) => {
        if (!this.slots.includes(slot) || slot.target <= 0 || slot.srcGen !== gen) return;
        this.switchSrcPreserving(slot, url, url === TRACKS[slot.key] ? "raw" : "blob");
      });
      return;
    }
    if (slot.srcMode === "blob" && !slot.fallbackTried) {
      // A cached Blob copy failed to decode: drop it, fetch again once.
      slot.fallbackTried = true;
      const cached = this.blobUrls.get(slot.key);
      if (cached) {
        URL.revokeObjectURL(cached);
        this.blobUrls.delete(slot.key);
        this.readyKeys.delete(slot.key);
      }
      const gen = slot.srcGen;
      void this.resolveUrl(slot.key).then((url) => {
        if (!this.slots.includes(slot) || slot.target <= 0 || slot.srcGen !== gen) return;
        this.switchSrcPreserving(slot, url, url === TRACKS[slot.key] ? "raw" : "blob");
      });
      return;
    }
    // Even the fallback failed. Stay "loading" (never an error
    // popup); the watchdog retries with backoff and the next
    // gesture re-attaches immediately via resumeDesired().
    slot.failed = true;
    slot.failedAt = performance.now();
    slot.failCount += 1;
    slot.stallSince = null;
    this.notifyStatus();
  }

  // -- playback -------------------------------------------------------------

  private tryPlay(slot: Slot) {
    if (this.suspended || slot.srcMode === "none" || !slot.el.paused || slot.el.ended) {
      return;
    }
    slot.lastPlayAttempt = performance.now();
    const p = slot.el.play();
    if (p) {
      p.catch((err: unknown) => {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError") {
          // Autoplay policy refused: the next gesture (and the
          // watchdog, once any gesture has happened) retries.
          slot.blocked = true;
          this.notifyStatus();
        } else if (name === "NotSupportedError") {
          this.onSlotError(slot);
        }
        // AbortError (interrupted by pause/src change) is expected
        // during crossfades and needs no recovery.
      });
    }
  }

  /** Make sure the desired track is actually playing (gesture recovery). */
  private resumeDesired() {
    this.healSuspended();
    if (!this.key || this.suspended) return;
    const cur = this.slots.find((s) => s.current);
    if (cur && cur.key === this.key && cur.target > 0) {
      if (cur.failed) this.reattach(cur);
      // A track that ended while backgrounded (loop crossfade never
      // got a tick) cannot be revived by tryPlay(); start it fresh.
      else if (cur.el.ended) this.play(this.key, true);
      // Stalled but !paused: tryPlay() would no-op, so run a
      // recovery stage now instead of waiting for the ladder timer.
      else if (cur.stallSince !== null
        && performance.now() - cur.stallSince > 1500) this.recoverStalled(cur);
      else this.tryPlay(cur);
    } else {
      this.play(this.key);
    }
  }

  private onGesture = () => {
    this.hasGesture = true;
    // A tap means the page is visible, whatever the last
    // visibilitychange said.
    this.healSuspended();
    // Unlock every idle pooled element inside this gesture, so tracks
    // that start later (download finished, loop crossfade, game-event
    // track switch) are allowed to play without another tap. This runs
    // in the capture phase, before e.g. the 「開始」 click handler, so
    // the element that handler acquires is already unlocked.
    for (const pooled of this.pool) this.unlock(pooled);
    // The first interaction of any kind, anywhere on screen, starts the
    // BGM (no specific button needed); later gestures recover any track
    // whose play() was refused. Already-playing tracks are untouched:
    // resumeDesired() -> tryPlay() no-ops while the element is playing.
    if (this.key && !this.isPlaying()) this.resumeDesired();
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
    // Watchdog self-heal: if the document is visible again but the
    // visibility event was missed, un-stick `suspended` so the
    // recovery below can run (this is the periodic check that a
    // stopped track restarts on its own after returning).
    this.healSuspended();

    // Duck / un-duck smoothly.
    const duckRate = dt / 0.35;
    if (this.duckFactor < this.duckTarget) {
      this.duckFactor = Math.min(this.duckTarget, this.duckFactor + duckRate);
    } else if (this.duckFactor > this.duckTarget) {
      this.duckFactor = Math.max(this.duckTarget, this.duckFactor - duckRate);
    }

    if (this.key && !this.suspended) {
      const cur = this.slots.find((s) => s.current);
      const gestureSeen = this.hasGesture
        || (navigator.userActivation?.hasBeenActive ?? false);
      if (!cur || cur.key !== this.key || cur.target <= 0) {
        // Watchdog: a track should be playing but no slot owns it
        // (released by a fade race, ended with its loop already
        // spawned, ...). Restart it instead of sitting silent.
        if (gestureSeen) this.play(this.key);
      } else if (!cur.loopSpawned
        && (cur.el.ended
          || (Number.isFinite(cur.el.duration)
            && cur.el.duration > LOOP_CROSSFADE_SEC + 1
            && cur.el.currentTime >= cur.el.duration - LOOP_CROSSFADE_SEC))) {
        // Loop crossfade: start the next pass before this one ends.
        // `ended` covers a track that finished while ticks were
        // throttled in the background (or whose duration never
        // loaded): spawn the next pass instead of sitting silent.
        // The next pass owns the bandwidth while it buffers.
        this.cancelWarm(false);
        cur.loopSpawned = true;
        cur.current = false;
        cur.target = 0;
        cur.rate = 1 / LOOP_CROSSFADE_SEC;
        cur.stallSince = null;
        const next = this.spawn(this.key);
        next.target = 1;
        next.rate = 1 / LOOP_CROSSFADE_SEC;
        this.attachSource(next);
      } else if (cur.failed) {
        // Watchdog: a load that failed outright used to wait for
        // the next tap. Retry with backoff once the user has
        // interacted (so play() is allowed).
        const backoff = Math.min(
          FAILED_RETRY_MAX_MS,
          FAILED_RETRY_BASE_MS * 2 ** Math.max(0, cur.failCount - 1),
        );
        if (gestureSeen && now - cur.failedAt > backoff) this.reattach(cur);
      } else {
        // Stall detection by playhead progress (waiting/stalled
        // events mark it sooner via noteStall). Only after the
        // track has sounded once; initial buffering is RAW_HANG's
        // job below.
        if (cur.everPlayed && !cur.el.paused && !cur.el.ended) {
          if (cur.el.currentTime > cur.lastProgressTime + 0.05) {
            cur.lastProgressTime = cur.el.currentTime;
            cur.lastProgressAt = now;
            if (cur.stallSince !== null && cur.el.readyState >= 3) {
              cur.stallSince = null;
              cur.stallStage = 0;
            }
          } else if (now - cur.lastProgressAt > STALL_DETECT_MS) {
            this.noteStall(cur);
          }
        }
        if (cur.stallSince !== null) {
          // Recovery ladder: escalate if the stall persists.
          const interval = STALL_STAGE_MS[Math.min(cur.stallStage, STALL_STAGE_MS.length - 1)] ?? 8000;
          if (now - cur.stallSince > interval) this.recoverStalled(cur);
        } else if (
          cur.srcMode === "raw" && !cur.canPlay && !cur.fallbackTried
          && now - cur.srcAssignedAt > RAW_HANG_MS
        ) {
          // Raw streaming has produced nothing playable for a while —
          // after an app restart the WebView cache may be cold and the
          // connection that was buffering can be dead. Switch to a
          // fetched Blob copy (fetching it now if needed) instead of
          // waiting on the hung stream indefinitely.
          cur.fallbackTried = true;
          this.cancelWarm(false);
          const cached = this.blobUrls.get(cur.key);
          if (cached) {
            this.switchSrcPreserving(cur, cached, "blob");
          } else {
            const gen = cur.srcGen;
            void this.resolveUrl(cur.key).then((url) => {
              if (!this.slots.includes(cur) || cur.target <= 0 || cur.canPlay) return;
              if (cur.srcGen !== gen) return;
              this.switchSrcPreserving(cur, url, url === TRACKS[cur.key] ? "raw" : "blob");
            });
          }
        } else if (
          cur.srcMode !== "none" && cur.el.paused && !cur.el.ended
          && now - cur.lastPlayAttempt > RETRY_GAP_MS
          && gestureSeen
        ) {
          // Watchdog: the desired track is loaded but not playing
          // (refused play(), WebView hiccup). Once the user has
          // interacted at all, retrying is allowed; before that the
          // gesture listener handles it.
          this.tryPlay(cur);
        }
      }
    }

    // Warm downloads yield to playback: cancel one that is running
    // while playback is no longer stable (buffer draining, hidden,
    // suspended), and start a queued one when a stable window
    // opens. At boot (no track playing) warming the title track is
    // the whole point, so it is left alone.
    if (this.warmEls.size > 0 && this.key && !this.canWarmNow()) {
      this.cancelWarm(false);
    } else {
      this.tryStartWarm();
    }

    // Advance fades and release finished slots back to the pool.
    for (const slot of [...this.slots]) {
      if (slot.gain < slot.target) {
        slot.gain = Math.min(slot.target, slot.gain + slot.rate * dt);
      } else if (slot.gain > slot.target) {
        slot.gain = Math.max(slot.target, slot.gain - slot.rate * dt);
      }
      if (slot.target === 0 && slot.gain <= 0.001) {
        this.release(slot);
        this.slots = this.slots.filter((s) => s !== slot);
      }
    }
    this.applyVolumes();
    this.notifyStatus();

    // Keep ticking while a track is desired or a warm request is
    // queued: the watchdog / warm window checks live here, and a
    // stopped timer would silently disable both.
    if (this.slots.length === 0 && !this.key && !this.pendingWarm
      && this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  };

  private applyVolumes() {
    const base = this.muted ? 0 : this.master * this.bgmLevel * this.duckFactor;
    for (const slot of this.slots) {
      const v = base * slot.gain;
      slot.el.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    }
  }
}
