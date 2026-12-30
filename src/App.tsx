import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
  Game, WEAPON_LABEL, WEAPON_ORDER, powerLevelFor,
  type GamePhase, type HudState, type WeaponKind,
} from "./game";
import { Sfx } from "./audio";
import { BgmPlayer, BGM_FOR_THEME, type BgmKey, type BgmStatus } from "./bgm";
import {
  PRESET_STAGES, customToStage, defaultCustomStage, presetStage,
  type CustomStageData, type PresetStageId, type Theme,
} from "./stages";
import { Editor, type EditorInitial } from "./Editor";
// Standalone edition: title illustrations are plain files under
// assets/media/ next to index.html (not bundled). If they have not been
// uploaded yet the <img> hides itself on error and the title screen
// still shows the title and 開始 button over black.
const titleIllustration = "assets/media/title-illustration.webp";
const titleIllustrationPortrait = "assets/media/title-illustration-portrait.webp";

function fmtTime(ms: number) {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

const COMBO_LABEL: Record<WeaponKind, string[]> = {
  katana: ["", "刀 1段目 横斬り", "刀 2段目 切り返し", "刀 3段目 大斬り!",
    "刀 4段目!", "刀 5段目!", "刀 6段目!"],
  spear: ["", "槍 突き", "槍 薙ぎ払い!"],
  gun: ["", "鉄砲 発砲!"],
  bomb: ["", "爆弾 投擲!"],
};
const ATTACK_GLYPH: Record<WeaponKind, string> = {
  katana: "斬", spear: "突", gun: "撃", bomb: "投",
};
const THEME_LABEL: Record<Theme, string> = { town: "城下", bamboo: "竹林", castle: "城郭", karakuri: "屋敷", tenshu: "天守閣" };

/** Small hand-drawn SVG icon per weapon (no image assets). */
function WeaponIcon({ weapon }: { weapon: WeaponKind }) {
  const common = {
    viewBox: "0 0 48 48", className: "h-7 w-7 sm:h-8 sm:w-8",
    fill: "none", stroke: "currentColor", strokeWidth: 3,
    strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (weapon) {
    case "katana":
      return (
        <svg {...common}>
          <path d="M15 33 Q31 25 41 7 Q34 29 19 37 Z" fill="currentColor" stroke="none" />
          <path d="M11 31 L17 37" strokeWidth={2.5} />
          <path d="M6 42 L13 35" strokeWidth={5} />
        </svg>
      );
    case "spear":
      return (
        <svg {...common}>
          <path d="M7 43 L34 16" strokeWidth={4} />
          <path d="M33 17 L44 4 L38 21 Z" fill="currentColor" stroke="none" />
          <path d="M31 20 q-4 4 -3 9 M34 17 q-1 5 2 9" stroke="#e05244" strokeWidth={2.5} />
        </svg>
      );
    case "gun":
      return (
        <svg {...common}>
          <path d="M15 17 L43 12" strokeWidth={5} />
          <path d="M8 36 Q14 25 25 20 L27 27 Q18 32 13 40 Q9 40 8 36 Z" fill="currentColor" stroke="none" />
          <path d="M22 27 q1 5 -3 7" strokeWidth={2.5} />
        </svg>
      );
    case "bomb":
      return (
        <svg {...common}>
          <circle cx={23} cy={31} r={12} fill="currentColor" stroke="none" />
          <path d="M19 20 h8" strokeWidth={5} />
          <path d="M24 18 Q26 11 33 9" strokeWidth={2.5} />
          <path d="M36 4 v6 M33 7 h6 M34 5 l4 4 M38 5 l-4 4" stroke="#ffd75e" strokeWidth={2.5} />
        </svg>
      );
  }
}

/**
 * Radio-style weapon selector: four icon buttons, tap switches instantly.
 * Each button carries its own interval gauge (gun reload / bomb cooldown)
 * along the bottom edge; cooldowns keep ticking while another weapon is out.
 */
function WeaponSelect({
  hud, onSelect,
}: {
  hud: HudState;
  onSelect: (w: WeaponKind) => void;
}) {
  return (
    <div role="radiogroup" aria-label="武器選択" className="flex items-center gap-2 sm:gap-2.5">
      {WEAPON_ORDER.map((w) => {
        const selected = hud.weapon === w;
        const ready = hud.cooldownReady[w];
        const cooling = ready < 1;
        const stateLabel = cooling
          ? w === "gun" ? "装填中" : "クールダウン中"
          : "使用可能";
        return (
          <button
            key={w} type="button" role="radio" aria-checked={selected}
            aria-label={`武器：${WEAPON_LABEL[w]}（${stateLabel}）`}
            // Pointer-down (not click) so a second finger can switch weapons
            // while the first keeps holding movement. Click covers keyboard.
            onPointerDown={(e) => { e.preventDefault(); onSelect(w); }}
            onClick={() => onSelect(w)}
            onContextMenu={(e) => e.preventDefault()}
            className={`weapon-btn relative flex h-[3.75rem] w-[3.75rem] touch-none select-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-2xl transition active:scale-95 sm:h-16 sm:w-16 ${
              selected
                ? "bg-[#c0392b] text-white shadow-lg ring-2 ring-[#ffd75e]"
                : "bg-white/10 text-white/75 ring-1 ring-white/25"
            }`}
          >
            <span className={cooling ? "opacity-45" : ""}>
              <WeaponIcon weapon={w} />
            </span>
            <span className="text-[10px] font-bold leading-none">{WEAPON_LABEL[w]}</span>
            {(w === "gun" || w === "bomb") && (
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 bg-black/55">
                <span
                  className={`block h-full ${cooling ? "bg-[#ffd75e]" : "bg-[#7fc97f]"}`}
                  style={{ width: `${Math.round(ready * 100)}%` }}
                />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
const STAGE_IDS: PresetStageId[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];

type CustomStageRow = ApiResponse<typeof api, "listCustomStages">["stages"][number];

type Current =
  | { kind: "preset"; stageId: PresetStageId }
  | { kind: "custom"; id?: number; name: string; testPlay: boolean };

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const sfxRef = useRef<Sfx | null>(null);
  if (!sfxRef.current) sfxRef.current = new Sfx();
  const bgmRef = useRef<BgmPlayer | null>(null);
  if (!bgmRef.current) bgmRef.current = new BgmPlayer();
  // BGM track for the stage currently loaded (custom stages follow theme).
  const trackRef = useRef<BgmKey>("stage1");

  const [phase, setPhase] = useState<GamePhase>("title");
  // Boot lands on the title illustration with a single 「開始」 button;
  // pressing it starts the BGM and moves to stage select (phase stays
  // "title" underneath). Returning via 「ステージ選択へ」 skips the
  // title screen, so this only ever flips true -> false.
  const [titleScreen, setTitleScreen] = useState(true);
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<HudState>({
    hp: 5, maxHp: 5, kills: 0, totalEnemies: 13, timeMs: 0, combo: 0,
    weapon: "katana", koban: 0, powerLevel: 0, powerNext: 8,
    cooldownReady: { katana: 1, spear: 1, gun: 1, bomb: 1 },
    boss: null, gateLocked: false, remainingEnemies: 0,
  });
  const [result, setResult] = useState<{
    timeMs: number; kills: number; isBest?: boolean;
    kobanBefore?: number; kobanAfter?: number;
  } | null>(null);
  const [volume, setVolume] = useState(0.7);
  const [bgmVolume, setBgmVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  // BGM playback status. Playback only starts from the title screen's
  // 「開始」 button; until sound actually begins, stage select shows a
  // small hint that distinguishes loading (slow connection) from
  // blocked (autoplay refused, tap to retry) and muted / volume 0.
  const [bgmStatus, setBgmStatus] = useState<BgmStatus>("idle");
  // Title track buffered enough to start instantly (warm element
  // canplay / Blob copy ready), reported by BgmPlayer.onReadyChange.
  // The loading overlay waits for this (or for playback/mute), not
  // for playback itself: BGM only starts at the 「開始」 tap, so
  // waiting for "playing" would deadlock the overlay.
  const [titleBgmReady, setTitleBgmReady] = useState(false);
  // Stage-BGM gate: starting a stage (incl. retry / next stage /
  // custom / test play) waits until that stage's BGM is actually
  // sounding, under a translucent black loading overlay, with
  // gameplay and the timer frozen (beginPlay is not called yet).
  // Muted / volume 0 starts immediately; a 60s safety timeout (same
  // as the initial loading overlay) releases the gate so a failed
  // load can never trap the player. `shown` lags 250ms so an
  // already-buffered track starts with no overlay flicker, while
  // the invisible blocker still swallows taps from the first frame.
  const [stageBgmWait, setStageBgmWait] = useState<{ key: BgmKey; shown: boolean } | null>(null);
  const stageBgmWaitRef = useRef<{ key: BgmKey; token: number } | null>(null);
  const stageBgmWaitTokenRef = useRef(0);
  const stageBgmShownTimerRef = useRef<number | null>(null);
  const stageBgmTimeoutRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (stageBgmShownTimerRef.current !== null) window.clearTimeout(stageBgmShownTimerRef.current);
    if (stageBgmTimeoutRef.current !== null) window.clearTimeout(stageBgmTimeoutRef.current);
  }, []);
  const [current, setCurrent] = useState<Current>({ kind: "preset", stageId: "stage1" });
  const [notice, setNotice] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorInitial, setEditorInitial] = useState<EditorInitial>(() => defaultCustomStage());
  const [editorKey, setEditorKey] = useState(0);
  const settingsLoaded = useRef(false);
  const currentRef = useRef(current);
  currentRef.current = current;
  const editorVisibleRef = useRef(editorVisible);
  editorVisibleRef.current = editorVisible;

  const queryClient = useQueryClient();
  // staleTime + no refetch-on-focus: with the defaults (staleTime 0)
  // every return to the app refetched the records and the full
  // custom-stage list (cells included, the heaviest payload here),
  // competing for bandwidth/CPU with the BGM stream that is trying
  // to resume at exactly that moment. All writes from this client
  // invalidate explicitly, and server actions push invalidation, so
  // a minute of staleness is safe.
  const state = useQuery({
    queryKey: ["state"], queryFn: () => api.getState({}),
    staleTime: 60_000, refetchOnWindowFocus: false,
  });
  const customStages = useQuery({
    queryKey: ["customStages"],
    queryFn: () => api.listCustomStages({}),
    staleTime: 60_000, refetchOnWindowFocus: false,
  });

  // Loading overlay: until the saved data (records / unlocks /
  // koban), the custom stages, and the BGM (title track buffered
  // enough to start instantly) are all ready, the whole screen is
  // covered by a translucent black overlay with per-item progress,
  // so the player never sees locked-looking stages or taps into
  // silence. BGM readiness means "can start instantly", not
  // "playing": playback begins at the 「開始」 tap, and muted /
  // volume-0 / autoplay-blocked all count as ready so the overlay
  // can never deadlock. Safety valve: if loading takes over 60s
  // the overlay shrinks to a non-blocking pill and the game is
  // fully operable. Once the initial load completes it never
  // blocks again (stage starts have their own BGM gate below; a
  // mid-play stall only gets the pill / HUD note). A 250ms delay
  // keeps instant loads from flashing it.
  const dataLoading = state.isLoading || customStages.isLoading;
  const bgmReady = muted || volume === 0 || bgmVolume === 0
    || bgmStatus === "playing" || bgmStatus === "blocked" || titleBgmReady;
  const initialLoading = dataLoading || !bgmReady;
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  useEffect(() => {
    if (!initialLoading && !initialLoadDone) setInitialLoadDone(true);
  }, [initialLoading, initialLoadDone]);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLoadTimedOut(true), 60_000);
    return () => clearTimeout(t);
  }, []);
  const bgmLoading = bgmStatus === "loading" && !muted && volume > 0 && bgmVolume > 0;
  const anyLoading = dataLoading || bgmLoading || (!initialLoadDone && initialLoading);
  const [loadingShown, setLoadingShown] = useState(false);
  useEffect(() => {
    if (!anyLoading) { setLoadingShown(false); return; }
    const t = setTimeout(() => setLoadingShown(true), 250);
    return () => clearTimeout(t);
  }, [anyLoading]);
  const initialBlocking = !initialLoadDone && !loadTimedOut && initialLoading;
  const loadingBlocking = loadingShown && phase === "title" && !editorVisible
    && initialBlocking;
  const loadingPill = loadingShown && phase === "title" && !editorVisible
    && anyLoading && !loadingBlocking;

  const saveClear = useMutation({
    mutationFn: (args: { stageId: PresetStageId; timeMs: number; kills: number }) =>
      api.saveClear(args),
    onSuccess: (data) => {
      setResult((r) => (r ? { ...r, isBest: data.isBestTime } : r));
      queryClient.invalidateQueries({ queryKey: ["state"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "記録の保存に失敗しました"),
  });
  const saveCustomClear = useMutation({
    mutationFn: (args: { id: number; timeMs: number; kills: number }) =>
      api.saveCustomClear(args),
    onSuccess: (data) => {
      setResult((r) => (r ? { ...r, isBest: data.isBestTime } : r));
      queryClient.invalidateQueries({ queryKey: ["customStages"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "記録の保存に失敗しました"),
  });
  const deleteCustom = useMutation({
    mutationFn: (id: number) => api.deleteCustomStage({ id }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ["customStages"] });
    },
    onError: (e) => setNotice(e instanceof Error ? e.message : "削除に失敗しました"),
  });
  const saveSettings = useMutation({
    mutationFn: (args: { volume: number; bgmVolume: number; muted: boolean }) => api.saveSettings(args),
    onError: () => {},
  });
  // Koban wallet: persisted on every pickup / game-over halving, like
  // the stage-unlock state, so it carries across stages and restarts.
  const saveKoban = useMutation({
    mutationFn: (koban: number) => api.saveKoban({ koban }),
    onSuccess: (data) => {
      queryClient.setQueryData(["state"], (old: typeof state.data) =>
        old ? { ...old, koban: data.koban } : old);
    },
    onError: () => {},
  });
  const saveKobanRef = useRef(saveKoban.mutate);
  saveKobanRef.current = saveKoban.mutate;
  const [kobanSynced, setKobanSynced] = useState(false);
  const kobanSyncedRef = useRef(false);
  const pendingKobanRef = useRef<number | null>(null);
  const runStartKobanRef = useRef(0);
  const applyLoadedKoban = useCallback((loaded: number) => {
    const game = gameRef.current;
    if (!game || kobanSyncedRef.current) return;
    kobanSyncedRef.current = true;
    setKobanSynced(true);
    if (game.phase === "playing") {
      // Loading finished mid-run (the overlay timed out and the player
      // started): keep whatever was collected on top of the wallet.
      const delta = Math.max(0, game.kobanCount - runStartKobanRef.current);
      game.setKoban(loaded + delta);
      if (delta > 0) saveKobanRef.current(loaded + delta);
    } else {
      game.setKoban(loaded);
    }
  }, []);
  useEffect(() => {
    if (state.data) {
      pendingKobanRef.current = state.data.koban;
      applyLoadedKoban(state.data.koban);
    }
  }, [state.data, applyLoadedKoban]);
  const saveClearRef = useRef(saveClear.mutate);
  saveClearRef.current = saveClear.mutate;
  const saveCustomClearRef = useRef(saveCustomClear.mutate);
  saveCustomClearRef.current = saveCustomClear.mutate;

  // Apply saved sound settings once loaded.
  useEffect(() => {
    if (state.data && !settingsLoaded.current) {
      settingsLoaded.current = true;
      setVolume(state.data.volume);
      setBgmVolume(state.data.bgmVolume);
      setMuted(state.data.muted);
      bgmRef.current?.setLevels(state.data.volume, state.data.muted, state.data.bgmVolume);
      // 素材版（sprite mode) is shelved for now: always render Canvas版,
      // whatever graphics mode was saved previously. The sprite code and
      // atlas stay in the bundle for a possible future rebuild.
      gameRef.current?.setGraphicsMode("canvas");
      const sfx = sfxRef.current;
      if (sfx) {
        sfx.volume = state.data.volume;
        sfx.muted = state.data.muted;
        sfx.applyGain();
      }
    }
  }, [state.data]);

  // Game lifecycle
  useEffect(() => {
    const canvas = canvasRef.current;
    const sfx = sfxRef.current;
    if (!canvas || !sfx) return;
    const game = new Game(canvas, sfx);
    gameRef.current = game;
    game.onHud = (h) => setHud(h);
    game.onClear = (timeMs, kills) => {
      bgmRef.current?.play("title");
      // Warm the next stage's track while the clear screen is up, so
      // 「次のステージへ」 does not buffer cold.
      const cur0 = currentRef.current;
      if (cur0.kind === "preset") {
        const next = STAGE_IDS[STAGE_IDS.indexOf(cur0.stageId) + 1];
        if (next) bgmRef.current?.warm(next);
      }
      setPhase("clear");
      setResult({ timeMs, kills });
      const cur = currentRef.current;
      if (cur.kind === "preset") {
        saveClearRef.current({ stageId: cur.stageId, timeMs, kills });
      } else if (cur.id !== undefined && !cur.testPlay) {
        saveCustomClearRef.current({ id: cur.id, timeMs, kills });
      }
    };
    game.onKobanChange = (koban) => saveKobanRef.current(koban);
    game.onGameOver = (kills, kobanBefore, kobanAfter) => {
      bgmRef.current?.play("title");
      setPhase("gameover");
      setResult({ timeMs: 0, kills, kobanBefore, kobanAfter });
    };
    if (pendingKobanRef.current !== null)
      applyLoadedKoban(pendingKobanRef.current);
    game.start();
    // The title screen is silent: BGM starts when 「開始」 is pressed
    // (a user gesture, so autoplay policy allows it). BgmPlayer streams
    // the track from that press and unlocks its audio elements inside
    // the gesture, so even on a slow connection playback begins as soon
    // as enough has buffered — no full download first. Prefetching the
    // title track here warms the media cache while the title screen is
    // up (and, in the Blob-fallback environment, fetches its Blob copy),
    // so 「開始」 does not stream from cold. Stage tracks are not warmed
    // at boot (they used to compete for the same bandwidth); the likely
    // next stage track is warmed at stage select instead (below).
    // onStatusChange drives stage select's loading / tap-for-BGM hint.
    if (bgmRef.current) {
      bgmRef.current.onStatusChange = setBgmStatus;
      setBgmStatus(bgmRef.current.getStatus());
      const bgm = bgmRef.current;
      bgm.onReadyChange = () => setTitleBgmReady(bgm.isReady("title"));
      setTitleBgmReady(bgm.isReady("title"));
    }
    bgmRef.current?.prefetch("title");
    return () => {
      game.destroy();
      gameRef.current = null;
      bgmRef.current?.dispose();
    };
  }, []);

  // Freeze BGM while the tab/app is hidden; resume on return.
  // Returning is signalled several ways because WebViews do not
  // always deliver the matching visibilitychange after the app is
  // backgrounded or the player navigates away and back (the old
  // single-listener version could leave BGM suspended forever and
  // the SFX AudioContext frozen in "interrupted", so sound never
  // came back or played late). Every return path resumes both the
  // BGM player and the SFX context; both are no-ops before 「開始」
  // (title screen stays silent) and while already playing.
  // Likewise every pointer/key gesture unlocks SFX (BgmPlayer arms
  // its own gesture listener), so the two audio paths are unlocked
  // by the same tap instead of only specific buttons.
  useEffect(() => {
    const onReturn = () => {
      if (document.hidden) return;
      bgmRef.current?.handleReturn();
      sfxRef.current?.handleReturn();
    };
    const onVisibility = () => {
      if (document.hidden) bgmRef.current?.setSuspended(true);
      else onReturn();
    };
    const onGesture = () => sfxRef.current?.unlock();
    const onPageHide = () => bgmRef.current?.setSuspended(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pointerdown", onGesture, { capture: true, passive: true });
    window.addEventListener("touchend", onGesture, { capture: true, passive: true });
    window.addEventListener("keydown", onGesture, { capture: true });
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pointerdown", onGesture, { capture: true });
      window.removeEventListener("touchend", onGesture, { capture: true });
      window.removeEventListener("keydown", onGesture, { capture: true });
    };
  }, []);

  // While stage select is up, warm the track of the stage most
  // likely to be played next (stage 1 first, then the last played),
  // so starting it does not buffer cold while the title track fades
  // into silence. Only one track is warmed here; tapping a different
  // stage card warms that track on pointerdown (below).
  useEffect(() => {
    if (phase === "title" && !titleScreen && !editorVisible)
      bgmRef.current?.warm(trackRef.current);
  }, [phase, titleScreen, editorVisible]);

  const bgmAudible = !muted && volume > 0 && bgmVolume > 0;

  const finishStageBgmWait = useCallback((token: number) => {
    if (stageBgmWaitRef.current?.token !== token) return;
    stageBgmWaitRef.current = null;
    if (stageBgmShownTimerRef.current !== null) window.clearTimeout(stageBgmShownTimerRef.current);
    if (stageBgmTimeoutRef.current !== null) window.clearTimeout(stageBgmTimeoutRef.current);
    stageBgmShownTimerRef.current = null;
    stageBgmTimeoutRef.current = null;
    setStageBgmWait(null);
    const game = gameRef.current;
    if (!game) return;
    game.clearInput();
    setResult(null);
    setPaused(false);
    setNotice("");
    game.beginPlay();
    setPhase("playing");
  }, []);

  const beginCurrent = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    const sfx = sfxRef.current;
    const game = gameRef.current;
    if (!sfx || !game) return;
    sfx.unlock();
    runStartKobanRef.current = game.kobanCount;
    // User gesture (tap / Enter): safe to start BGM. play() runs
    // inside this handler and streams (adopting the warmed element
    // when there is one). The stage itself only starts once that
    // track is actually sounding — until then the loading overlay
    // covers the screen and gameplay/timer stay frozen, so a slow
    // buffer never costs the player time or a head start for the
    // enemies. Muted / volume 0 and already-playing tracks (retry
    // of a buffered track) start immediately with no overlay.
    const key = trackRef.current;
    const bgm = bgmRef.current;
    bgm?.play(key, true);
    if (!bgmAudible || !bgm || bgm.isTrackPlaying(key)) {
      setResult(null);
      setPaused(false);
      setNotice("");
      game.beginPlay();
      setPhase("playing");
      return;
    }
    game.clearInput();
    if (game.phase === "playing") game.paused = true; // retry: freeze the old run
    const token = ++stageBgmWaitTokenRef.current;
    stageBgmWaitRef.current = { key, token };
    setStageBgmWait({ key, shown: false });
    stageBgmShownTimerRef.current = window.setTimeout(() => {
      if (stageBgmWaitRef.current?.token === token)
        setStageBgmWait({ key, shown: true });
    }, 250);
    // Safety valve, same 60s as the initial loading overlay: a
    // failed / hung load releases the gate and the stage starts
    // anyway (the HUD pill keeps showing the BGM state).
    stageBgmTimeoutRef.current = window.setTimeout(
      () => finishStageBgmWait(token), 60_000);
  }, [bgmAudible, finishStageBgmWait]);

  // Release the stage-BGM gate the moment the track sounds (polled:
  // the status callback alone can miss it when a crossfade tail kept
  // the status at "playing"), or if the player mutes meanwhile.
  useEffect(() => {
    if (!stageBgmWait) return;
    const { key } = stageBgmWait;
    const check = () => {
      const wait = stageBgmWaitRef.current;
      if (!wait || wait.key !== key) return;
      if (!bgmAudible || bgmRef.current?.isTrackPlaying(key))
        finishStageBgmWait(wait.token);
    };
    check();
    const id = window.setInterval(check, 100);
    return () => window.clearInterval(id);
  }, [stageBgmWait, bgmAudible, finishStageBgmWait]);

  const startPreset = useCallback((stageId: PresetStageId) => {
    if (stageBgmWaitRef.current) return;
    const game = gameRef.current;
    if (!game) return;
    setCurrent({ kind: "preset", stageId });
    currentRef.current = { kind: "preset", stageId };
    trackRef.current = stageId;
    game.setKobanEarning(true);
    setEditorOpen(false);
    setEditorVisible(false);
    game.setStage(presetStage(stageId));
    beginCurrent();
  }, [beginCurrent]);

  const startCustom = useCallback((row: CustomStageRow) => {
    if (stageBgmWaitRef.current) return;
    const game = gameRef.current;
    if (!game) return;
    const cur: Current = { kind: "custom", id: row.id, name: row.name, testPlay: false };
    setCurrent(cur);
    currentRef.current = cur;
    trackRef.current = BGM_FOR_THEME[row.theme];
    game.setKobanEarning(true);
    setEditorOpen(false);
    setEditorVisible(false);
    game.setStage(customToStage(
      { name: row.name, theme: row.theme, widthTiles: row.widthTiles, cells: row.cells },
      `custom-${row.id}`,
    ));
    beginCurrent();
  }, [beginCurrent]);

  const testPlay = useCallback((data: CustomStageData, savedId?: number) => {
    if (stageBgmWaitRef.current) return;
    const game = gameRef.current;
    if (!game) return;
    const cur: Current = { kind: "custom", id: savedId, name: data.name, testPlay: true };
    setCurrent(cur);
    currentRef.current = cur;
    trackRef.current = BGM_FOR_THEME[data.theme];
    game.setKobanEarning(false); // test play neither earns nor loses koban
    setEditorVisible(false); // editor stays mounted (hidden) so edits survive
    game.setStage(customToStage(data, "custom-test"));
    beginCurrent();
  }, [beginCurrent]);

  const backToEditor = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    bgmRef.current?.play("title");
    const game = gameRef.current;
    if (game) {
      game.phase = "title";
      game.paused = false;
    }
    setPaused(false);
    setPhase("title");
    setEditorVisible(true);
  }, []);

  const openEditor = useCallback((initial: EditorInitial) => {
    if (stageBgmWaitRef.current) return;
    bgmRef.current?.play("title");
    setEditorInitial(initial);
    setEditorKey((k) => k + 1);
    setEditorOpen(true);
    setEditorVisible(true);
  }, []);

  // 「開始」 on the title screen: start the BGM inside this gesture
  // handler, then show stage select.
  const startFromTitle = useCallback(() => {
    // While the initial load (saved data / custom stages / BGM) is
    // still running, the overlay blocks taps; block Enter the same
    // way until it completes or the safety timeout shrinks the
    // overlay to a pill.
    if (initialBlocking || stageBgmWaitRef.current) return;
    sfxRef.current?.unlock();
    bgmRef.current?.play("title");
    setTitleScreen(false);
  }, [initialBlocking]);

  const toTitle = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    setTitleScreen(false); // 「ステージ選択へ」 never returns to the title screen
    bgmRef.current?.play("title");
    const game = gameRef.current;
    if (!game) return;
    game.reset();
    game.phase = "title";
    game.paused = false;
    setPaused(false);
    setPhase("title");
  }, []);

  const togglePause = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    const game = gameRef.current;
    if (!game || game.phase !== "playing") return;
    game.paused = !game.paused;
    setPaused(game.paused);
    bgmRef.current?.setDucked(game.paused);
  }, []);

  const selectWeapon = useCallback((w: WeaponKind) => {
    if (stageBgmWaitRef.current) return;
    sfxRef.current?.unlock();
    gameRef.current?.setWeapon(w);
  }, []);

  const applySound = useCallback((vol: number, mute: boolean, bgmVol: number) => {
    const sfx = sfxRef.current;
    if (sfx) {
      sfx.volume = vol;
      sfx.muted = mute;
      sfx.unlock();
      sfx.applyGain();
    }
    bgmRef.current?.setLevels(vol, mute, bgmVol);
    saveSettings.mutate({ volume: vol, bgmVolume: bgmVol, muted: mute });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard controls
  useEffect(() => {
    const held = new Set<string>();
    const syncMove = () => {
      const left = held.has("left");
      const right = held.has("right");
      gameRef.current?.setMove(left === right ? 0 : left ? -1 : 1);
    };
    const down = (e: KeyboardEvent) => {
      if (editorVisibleRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) return;
      const k = e.key.toLowerCase();
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "tab"].includes(k)) e.preventDefault();
      // Stage-BGM loading gate: no input (incl. Enter retry) until
      // the track sounds and the stage actually starts.
      if (stageBgmWaitRef.current) return;
      if (e.repeat) return;
      const game = gameRef.current;
      if (!game) return;
      if (k === "arrowleft" || k === "a") { held.add("left"); syncMove(); }
      else if (k === "arrowright" || k === "d") { held.add("right"); syncMove(); }
      else if (k === " " || k === "z" || k === "arrowup" || k === "w") {
        sfxRef.current?.unlock();
        game.pressJump();
      } else if (k === "x" || k === "j" || k === "k") {
        sfxRef.current?.unlock();
        game.pressAttack();
      } else if (k === "c" || k === "tab") {
        e.preventDefault();
        sfxRef.current?.unlock();
        game.cycleWeapon();
      } else if (k === "1" || k === "2" || k === "3" || k === "4") {
        sfxRef.current?.unlock();
        game.setWeapon(WEAPON_ORDER[Number(k) - 1] ?? "katana");
      } else if (k === "p" || k === "escape") togglePause();
      else if (k === "enter") {
        if (titleScreen && phase === "title") startFromTitle();
        else if (phase !== "playing") beginCurrent();
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") { held.delete("left"); syncMove(); }
      else if (k === "arrowright" || k === "d") { held.delete("right"); syncMove(); }
      else if (k === " " || k === "z" || k === "arrowup" || k === "w") {
        gameRef.current?.releaseJump();
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [phase, titleScreen, startFromTitle, beginCurrent, togglePause]);

  // Touch / pointer buttons (multi-touch via pointer capture per button)
  const holdProps = (onDown: () => void, onUp?: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (stageBgmWaitRef.current) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      sfxRef.current?.unlock();
      onDown();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onUp?.();
    },
    onPointerCancel: () => onUp?.(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const records = state.data;
  const walletKoban = kobanSynced ? hud.koban : (records?.koban ?? hud.koban);
  // Playable stages are not always a prefix: the castle stage stays open
  // for players who unlocked it before the karakuri stage was inserted.
  const unlockedStages = new Set<PresetStageId>(records?.unlockedStages ?? ["stage1"]);
  const playing = phase === "playing";
  const currentLabel = current.kind === "preset"
    ? presetStage(current.stageId).name
    : `${current.testPlay ? "テストプレイ: " : ""}${current.name}`;
  const nextStageId: PresetStageId | null =
    current.kind === "preset"
      ? STAGE_IDS[STAGE_IDS.indexOf(current.stageId) + 1] ?? null
      : null;

  const soundControls = (
    <div className="flex items-center gap-2">
      <button type="button" aria-label={muted ? "音を出す" : "ミュート"}
        onClick={() => { setMuted(!muted); applySound(volume, !muted, bgmVolume); }}
        className="shrink-0 rounded-lg bg-white/10 px-2.5 py-2 text-sm ring-1 ring-white/25 active:scale-95 sm:px-3">
        {muted ? "🔇" : "🔊"}
      </button>
      <label className="hidden items-center gap-2 text-xs text-white/70 sm:flex">
        音量
        <input
          type="range" min={0} max={100} value={Math.round(volume * 100)}
          aria-label="音量"
          className="w-24 accent-[#c0392b] lg:w-32"
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            setVolume(v);
            const sfx = sfxRef.current;
            if (sfx) { sfx.volume = v; sfx.unlock(); sfx.applyGain(); }
            bgmRef.current?.setLevels(v, muted, bgmVolume);
          }}
          onPointerUp={() => applySound(volume, muted, bgmVolume)}
          onKeyUp={() => applySound(volume, muted, bgmVolume)}
        />
      </label>
    </div>
  );

  const volumeSlider = (label: string, value: number, onLive: (v: number) => void) => (
    <label className="flex items-center gap-3 text-xs font-bold text-white/80">
      <span className="w-16 shrink-0 text-left">{label}</span>
      <input
        type="range" min={0} max={100} value={Math.round(value * 100)}
        aria-label={label}
        className="min-w-0 flex-1 accent-[#c0392b]"
        onChange={(e) => onLive(Number(e.target.value) / 100)}
        onPointerUp={() => applySound(volume, muted, bgmVolume)}
        onKeyUp={() => applySound(volume, muted, bgmVolume)}
      />
      <span className="w-10 shrink-0 text-right tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );

  return (
    <div
      className="game-shell text-[#f5efe0]"
      // Long-press / drag on the game surface must not select button text
      // or open the browser callout menu (text inputs keep their menu).
      onContextMenu={(e) => {
        if (!(e.target instanceof HTMLInputElement)
          && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
      }}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Top black band: HUD */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 bg-black px-2 pb-1.5 pt-2 sm:gap-2 sm:px-3">
        <div className="flex min-w-0 items-center gap-2">
          {phase !== "title" ? (
            <span aria-label={`体力 ${hud.hp} / ${hud.maxHp}`}
              className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-base leading-none tracking-[0.1em] ring-1 ring-white/15 sm:px-2.5 sm:text-lg">
              {Array.from({ length: hud.maxHp }, (_, i) => (
                <span key={i} className={i < hud.hp ? "text-[#ff5a4e]" : "text-white/30"}>♥</span>
              ))}
            </span>
          ) : (
            <span className="font-serif text-base font-bold tracking-wide sm:text-lg">戦国横スクロール</span>
          )}
          {phase !== "title" && (
            <span
              aria-label={`小判 ${hud.koban}枚、武器強化レベル${hud.powerLevel}${hud.powerNext !== null ? `、次の強化まであと${hud.powerNext - hud.koban}枚` : "、最大レベル"}`}
              className="shrink-0 rounded-lg bg-[#4a3808]/80 px-1.5 py-1 text-[11px] font-bold tabular-nums text-[#ffd75e] ring-1 ring-[#ffd75e]/40 sm:px-2.5 sm:text-sm">
              小判{hud.koban}
              <span className="ml-1 text-[#ffe9a8]">Lv{hud.powerLevel}</span>
              {hud.powerNext !== null && (
                <span className="ml-1 hidden font-semibold text-white/60 min-[640px]:inline">
                  次{hud.powerNext}枚
                </span>
              )}
            </span>
          )}
          <span className="hidden min-w-0 truncate text-xs text-white/70 min-[760px]:block sm:text-sm">
            {currentLabel}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {playing && !stageBgmWait && bgmStatus === "loading" && !muted && volume > 0 && bgmVolume > 0 && (
            <span aria-live="polite"
              className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-white/80 ring-1 ring-white/15 sm:text-xs">
              ♪ BGM読み込み中…
            </span>
          )}
          {hud.combo > 0 && playing && (
            <span className="hidden rounded-lg bg-[#c0392b] px-2.5 py-1 text-xs font-bold min-[560px]:block sm:text-sm">
              {COMBO_LABEL[hud.weapon][hud.combo] ?? ""}
            </span>
          )}
          {phase !== "title" && (
            <>
              <span className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold tabular-nums ring-1 ring-white/15 sm:px-2.5 sm:text-sm">
                撃破 {hud.kills}/{hud.totalEnemies}
              </span>
              {hud.gateLocked && (
                <span className="shrink-0 rounded-lg bg-[#7a3324] px-2 py-1 text-xs font-bold tabular-nums ring-1 ring-[#ffb3a0]/50 sm:px-2.5 sm:text-sm"
                  aria-label={`門は閉まっています。残り敵${hud.remainingEnemies}体`}>
                  門 残り{hud.remainingEnemies}体
                </span>
              )}
              <span className="hidden shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold tabular-nums ring-1 ring-white/15 min-[560px]:block sm:px-2.5 sm:text-sm">
                {fmtTime(hud.timeMs)}
              </span>
            </>
          )}
          {playing && (
            <button type="button" onClick={togglePause} aria-label={paused ? "再開" : "一時停止"}
              className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1.5 text-sm font-bold ring-1 ring-white/25 active:scale-95 sm:px-3">
              {paused ? "▶" : "❚❚"}
            </button>
          )}
          {soundControls}
        </div>
      </div>

      {/* Stage (letterboxed, full width on phones) */}
      <div className="game-stage-wrap">
        <div className="game-frame overflow-hidden bg-[#10182b] shadow-2xl ring-1 ring-white/20">
          <canvas
            ref={canvasRef}
            aria-label="戦国2D横スクロールアクション ゲーム画面"
            className="absolute inset-0 block h-full w-full touch-none select-none"
          />
        </div>
      </div>

      {/* Weapon radio bar: just above the controller, in the bottom black
          band (bottom-centre overlay in short landscape). Interval gauges
          live on the gun / bomb icons themselves. */}
      {playing && (
        <div className="weapon-bar">
          <WeaponSelect hud={hud} onSelect={selectWeapon} />
          <span aria-live="polite"
            className="hidden w-24 text-xs font-bold text-[#ffd75e] min-[520px]:block">
            {hud.cooldownReady[hud.weapon] < 1
              ? hud.weapon === "gun" ? "鉄砲 装填中…" : "爆弾 準備中…"
              : ""}
          </span>
        </div>
      )}

      {/* Touch controls directly under the weapon bar (side margins in
          short landscape). The stage + weapon bar + controls form one
          block centred in the black letterbox, so the buttons sit well
          above the phone's bottom system bar; see theme.css. */}
      <div className="game-controls">
        {playing && !paused ? (
          <>
            {/* Wide gap between ◀ and ▶ so a thumb can't hit both. */}
            <div className="move-cluster flex gap-6 sm:gap-7">
              <button
                type="button" aria-label="左へ移動"
                className="touch-btn flex touch-none select-none h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full bg-[#1e3a5f] text-2xl text-white ring-2 ring-white/40 active:bg-[#2a4d7d] sm:h-20 sm:w-20"
                {...holdProps(
                  () => gameRef.current?.setMove(-1),
                  () => gameRef.current?.setMove(0),
                )}
              >◀</button>
              <button
                type="button" aria-label="右へ移動"
                className="touch-btn flex touch-none select-none h-[4.5rem] w-[4.5rem] items-center justify-center rounded-full bg-[#1e3a5f] text-2xl text-white ring-2 ring-white/40 active:bg-[#2a4d7d] sm:h-20 sm:w-20"
                {...holdProps(
                  () => gameRef.current?.setMove(1),
                  () => gameRef.current?.setMove(0),
                )}
              >▶</button>
            </div>
            <div className="controls-center hidden flex-col items-center gap-1.5 min-[620px]:flex">
              <div className="flex gap-2">
                <button type="button" onClick={togglePause} aria-label="一時停止"
                  className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-bold ring-1 ring-white/25 active:scale-95">
                  ❚❚ 停止
                </button>
                <button type="button" onClick={beginCurrent} aria-label="最初からやり直す"
                  className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-bold ring-1 ring-white/25 active:scale-95">
                  最初から
                </button>
                {current.kind === "custom" && current.testPlay && (
                  <button type="button" onClick={backToEditor}
                    className="rounded-lg bg-[#2e6b46] px-3.5 py-2 text-xs font-bold text-white ring-1 ring-white/25 active:scale-95">
                    編集に戻る
                  </button>
                )}
              </div>
              <span className="hidden text-[11px] text-white/50 lg:block">
                ←→/AD 移動 ・ Space/Z ジャンプ ・ X/J 攻撃 ・ C/Tab・1〜4 武器切替 ・ P 一時停止
              </span>
            </div>
            <div className="flex items-end gap-2.5 sm:gap-3">
              <button
                type="button" aria-label={`${WEAPON_LABEL[hud.weapon]}で攻撃`}
                className="touch-btn flex touch-none select-none h-[4.5rem] w-[4.5rem] flex-col items-center justify-center rounded-full bg-[#c0392b] text-white ring-2 ring-white/40 active:bg-[#d64536] sm:h-20 sm:w-20"
                {...holdProps(() => gameRef.current?.pressAttack())}
              >
                <span className="text-xl font-bold leading-none">{ATTACK_GLYPH[hud.weapon]}</span>
                <span className="text-[10px] leading-tight">{WEAPON_LABEL[hud.weapon]}</span>
              </button>
              <button
                type="button" aria-label="ジャンプ"
                className="touch-btn-lg flex touch-none select-none h-20 w-20 flex-col items-center justify-center rounded-full bg-[#2e6b46] text-white ring-2 ring-white/40 active:bg-[#38855a] sm:h-[5.5rem] sm:w-[5.5rem]"
                {...holdProps(
                  () => gameRef.current?.pressJump(),
                  () => gameRef.current?.releaseJump(),
                )}
              >
                <span className="text-xl font-bold leading-none">跳</span>
                <span className="text-[10px] leading-tight">ジャンプ</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="min-w-0 truncate text-xs text-white/60 sm:text-sm">
              {currentLabel}
              {records && current.kind === "preset" && records.stages[current.stageId].clearCount > 0 && (
                <>　ベスト {records.stages[current.stageId].bestTimeMs !== null
                  ? fmtTime(records.stages[current.stageId].bestTimeMs ?? 0) : "—"}
                  ・クリア{records.stages[current.stageId].clearCount}回</>
              )}
            </span>
            <span className="controls-center hidden text-[11px] text-white/50 lg:block">
              ←→/AD 移動 ・ Space/Z ジャンプ ・ X/J 攻撃 ・ C/Tab 武器切替（刀・槍・鉄砲・爆弾）
            </span>
          </>
        )}
      </div>

      {/* Bottom black band below the controls: takes the same share of
          the leftover height as the band above the stage, which is what
          lifts the controller clear of the bottom system bar. */}
      <div className="game-bottom-spacer" aria-hidden="true" />

      {/* Pause overlay */}
      {playing && paused && (
        <div className="fixed inset-0 z-10 flex items-center justify-center overflow-y-auto bg-black/60 p-3">
          <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl bg-[#1a2440]/95 p-5 shadow-2xl ring-1 ring-white/20">
            <p className="font-serif text-3xl font-bold tracking-widest">一時停止</p>
            <WeaponSelect hud={hud} onSelect={selectWeapon} />
            <div className="flex w-full flex-col gap-2.5">
              {volumeSlider("音量", volume, (v) => {
                setVolume(v);
                const sfx = sfxRef.current;
                if (sfx) { sfx.volume = v; sfx.unlock(); sfx.applyGain(); }
                bgmRef.current?.setLevels(v, muted, bgmVolume);
              })}
              {volumeSlider("BGM音量", bgmVolume, (v) => {
                setBgmVolume(v);
                bgmRef.current?.setLevels(volume, muted, v);
              })}
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button type="button" onClick={togglePause}
                className="rounded-lg bg-[#c0392b] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                再開する
              </button>
              <button type="button" onClick={beginCurrent}
                className="rounded-lg bg-white/15 px-6 py-3 font-bold text-white ring-1 ring-white/40 active:scale-95">
                最初から
              </button>
              {current.kind === "custom" && current.testPlay && (
                <button type="button" onClick={backToEditor}
                  className="rounded-lg bg-[#2e6b46] px-6 py-3 font-bold text-white ring-1 ring-white/40 active:scale-95">
                  編集に戻る
                </button>
              )}
              <button type="button" onClick={toTitle}
                className="rounded-lg bg-white/15 px-6 py-3 font-bold text-white ring-1 ring-white/40 active:scale-95">
                ステージ選択へ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Title screen: illustration + 「開始」 only. Pressing 開始 starts
          the BGM and reveals stage select below. */}
      {phase === "title" && titleScreen && !editorVisible && (
        <div className="fixed inset-0 z-10 overflow-hidden bg-black">
          {/* Two illustrations, picked by orientation via <picture> so
              only the one shown is downloaded: a dedicated portrait
              composition (900x1600, daimyo above, hero and Hanzo in
              the middle, jingasa ashigaru below) for portrait phones,
              and the wide composition (1919x900) for landscape /
              desktop. Both fill the screen with object-cover; the
              portrait art's ratio is close to a phone's, so the side
              crop stays small and no main character is cut off. */}
          <picture>
            <source media="(orientation: portrait)" srcSet={titleIllustrationPortrait} />
            <img
              src={titleIllustration}
              alt="満月と城を背に、主人公が大名と対峙し、半蔵と陣笠の足軽たちが構えるイラスト"
              className="absolute inset-0 h-full w-full object-cover object-[45%_50%] landscape:object-[40%_50%]"
              draggable={false}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
            />
          </picture>
          {/* Darken top/bottom so the title and button stay readable
              over the busy illustration, portrait phones included. */}
          <div aria-hidden className="absolute inset-0 bg-black/15" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/75 via-transparent to-black/80" />
          <div className="relative flex h-full flex-col items-center justify-between px-6 pb-safe pt-14 text-center sm:pt-16">
            <div>
              <h1 className="font-serif text-4xl font-bold tracking-[0.18em] text-[#f5efe0] [text-shadow:0_2px_18px_rgba(0,0,0,0.9),0_0_2px_rgba(0,0,0,0.9)] sm:text-6xl">
                戦国横スクロール
              </h1>
              <p className="mt-3 text-sm font-semibold tracking-wider text-[#ffd75e] [text-shadow:0_1px_10px_rgba(0,0,0,0.95)] sm:text-base">
                刀・槍・鉄砲・爆弾を使い分け、城下から天守閣へ
              </p>
            </div>
            <div className="mb-12 flex flex-col items-center gap-3 sm:mb-14">
              <button
                type="button" onClick={startFromTitle}
                aria-label="開始（ステージ選択へ）"
                className="min-w-56 rounded-2xl bg-[#c0392b] px-14 py-4 font-serif text-3xl font-bold tracking-[0.35em] text-white shadow-2xl ring-2 ring-[#ffd75e] transition active:scale-95"
              >
                開始
              </button>
              <p className="text-xs font-semibold text-white/85 [text-shadow:0_1px_8px_rgba(0,0,0,0.95)]">
                ♪ 開始でBGMが流れ、ステージ選択へ進みます
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Stage select overlay */}
      {phase === "title" && !titleScreen && !editorVisible && (
        <div className="fixed inset-0 z-10 overflow-y-auto bg-gradient-to-b from-black/55 via-black/25 to-black/70">
          <div className="mx-auto flex min-h-full w-full max-w-2xl items-center p-3 pb-6 pt-4">
            <div className="w-full rounded-2xl bg-[#f5efe0]/97 p-4 text-[#2b2b2b] shadow-2xl sm:p-6">
              <h1 className="text-center font-serif text-2xl font-bold tracking-wide text-[#1e3a5f] sm:text-3xl">
                戦国横スクロール
              </h1>
              <p className="mt-1 text-center text-xs text-[#6b5d43] sm:text-sm">
                ステージを選んで出陣。クリアすると次のステージが開放されます
              </p>
              <p className="mx-auto mt-2 w-fit rounded-full bg-[#4a3808]/90 px-3.5 py-1 text-center text-xs font-bold tabular-nums text-[#ffd75e] ring-1 ring-[#ffd75e]/40 sm:text-sm"
                aria-label={`所持小判 ${walletKoban}枚、武器強化レベル${powerLevelFor(walletKoban)}`}>
                所持小判 {walletKoban}枚 ・ 武器強化 Lv{powerLevelFor(walletKoban)}
                <span className="ml-1.5 font-semibold text-white/70">ステージを跨いで持ち越し</span>
              </p>
              {state.isError && (
                <p className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-center text-xs font-bold text-[#a93226]" aria-live="polite">
                  記録・開放状態の読み込みに失敗しました。ステージ1のみ表示しています。開き直すと再読み込みします。
                </p>
              )}
              {/* BGM status hint: BGM normally starts at 「開始」. Until
                  it is actually sounding, say why — still loading on a
                  slow connection, refused by autoplay policy (any tap
                  retries), muted, or volume at 0 — instead of silence
                  with no explanation. */}
              {!state.isLoading && bgmStatus !== "playing" && (muted || volume === 0 || bgmVolume === 0 || bgmStatus === "loading" || bgmStatus === "blocked") && (
                <p aria-live="polite"
                  className="pointer-events-none mx-auto mt-2 w-fit rounded-full bg-[#1e3a5f]/10 px-3 py-1 text-center text-[11px] font-semibold text-[#1e3a5f] ring-1 ring-[#1e3a5f]/20">
                  {muted
                    ? "♪ ミュート中です（下の🔇ボタンで音が出ます）"
                    : volume === 0 || bgmVolume === 0
                      ? "♪ BGM音量が0になっています（下のスライダーで調整できます）"
                      : bgmStatus === "blocked"
                        ? "♪ 画面をタップするとBGMが流れます"
                        : "♪ BGM読み込み中…（通信が遅い場合は少し待つと流れ始めます）"}
                </p>
              )}
              {notice && (
                <p className="mt-2 rounded-lg bg-[#fdecea] px-3 py-2 text-center text-xs font-bold text-[#a93226]" aria-live="polite">
                  {notice}
                </p>
              )}

              {/* Preset stages */}
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {PRESET_STAGES.map((stage, i) => {
                  const stageId = STAGE_IDS[i]!;
                  const locked = !unlockedStages.has(stageId);
                  const rec = records?.stages[stageId];
                  return (
                    <button
                      key={stage.id} type="button" disabled={locked}
                      onPointerDown={() => { if (!locked) bgmRef.current?.warm(stageId); }}
                      onMouseEnter={() => { if (!locked) bgmRef.current?.warm(stageId); }}
                      onFocus={() => { if (!locked) bgmRef.current?.warm(stageId); }}
                      onClick={() => startPreset(stageId)}
                      aria-label={locked ? `${stage.name}（未開放）` : `${stage.name}をプレイ`}
                      className={`rounded-xl p-3 text-left ring-1 transition active:scale-[0.98] ${
                        locked
                          ? "cursor-not-allowed bg-[#e7dcc0]/70 text-[#8a7a5c] ring-[#d8c9a3]"
                          : "bg-white/80 text-[#2b2b2b] shadow ring-[#d8c9a3] hover:bg-white"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-serif text-base font-bold text-[#1e3a5f]">
                          {stage.name.replace(/^ステージ\d /, "")}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          locked ? "bg-[#cbbd97] text-[#6b5d43]" : "bg-[#c0392b] text-white"
                        }`}>
                          {locked ? "未開放" : `ステージ${i + 1}`}
                        </span>
                      </span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-[#6b5d43]">
                        {locked
                          ? `ステージ${i}をクリアすると開放`
                          : stage.subtitle}
                      </span>
                      <span className="mt-1.5 block text-[11px] font-semibold text-[#6b5d43]">
                        敵{stage.spawns.length}体{stage.boss ? `＋${stage.boss.name}` : ""}
                        {stage.goalKind === "gate" ? "・全敵撃破で門が開く" : ""}
                        {rec && rec.clearCount > 0 && (
                          <>　ベスト {rec.bestTimeMs !== null ? fmtTime(rec.bestTimeMs) : "—"}
                            ・最大撃破{rec.bestKills}体・クリア{rec.clearCount}回</>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Custom stages */}
              <div className="mt-5 flex items-center justify-between gap-2">
                <h2 className="font-serif text-base font-bold text-[#1e3a5f]">カスタムステージ</h2>
                <button type="button" onClick={() => openEditor(defaultCustomStage())}
                  className="rounded-lg bg-[#2e6b46] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
                  ＋ マップエディタで作る
                </button>
              </div>
              {customStages.isLoading ? (
                <p className="mt-2 text-xs text-[#6b5d43]">読み込み中…</p>
              ) : (customStages.data?.stages.length ?? 0) === 0 ? (
                <p className="mt-2 text-xs leading-relaxed text-[#6b5d43]">
                  まだありません。エディタで地形や敵を配置して、自分だけのステージを作れます。
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {customStages.data!.stages.map((row) => {
                    const enemies = Object.values(row.cells.enemy).filter((k) =>
                      ["ashigaru", "spear", "bow", "gun", "ninja", "kite"].includes(k)).length;
                    return (
                      <li key={row.id}
                        className="flex flex-wrap items-center gap-2 rounded-xl bg-white/70 px-3 py-2.5 ring-1 ring-[#d8c9a3]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-[#1e3a5f]">{row.name}</p>
                          <p className="text-[11px] text-[#6b5d43]">
                            {THEME_LABEL[row.theme]}・幅{row.widthTiles}マス・敵{enemies}体
                            {row.clearCount > 0 && (
                              <>　ベスト {row.bestTimeMs !== null ? fmtTime(row.bestTimeMs) : "—"}
                                ・クリア{row.clearCount}回</>
                            )}
                          </p>
                        </div>
                        {confirmDeleteId === row.id ? (
                          <>
                            <span className="text-xs font-bold text-[#a93226]">削除しますか?</span>
                            <button type="button" onClick={() => deleteCustom.mutate(row.id)}
                              className="rounded-lg bg-[#c0392b] px-3 py-2 text-xs font-bold text-white active:scale-95">
                              削除する
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg bg-white px-3 py-2 text-xs font-bold ring-1 ring-[#d8c9a3] active:scale-95">
                              やめる
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => startCustom(row)}
                              onPointerDown={() => bgmRef.current?.warm(BGM_FOR_THEME[row.theme])}
                              onMouseEnter={() => bgmRef.current?.warm(BGM_FOR_THEME[row.theme])}
                              onFocus={() => bgmRef.current?.warm(BGM_FOR_THEME[row.theme])}
                              aria-label={`${row.name}をプレイ`}
                              className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
                              遊ぶ
                            </button>
                            <button type="button"
                              onClick={() => openEditor({
                                id: row.id, name: row.name, theme: row.theme,
                                widthTiles: row.widthTiles, cells: row.cells,
                              })}
                              aria-label={`${row.name}を編集`}
                              className="rounded-lg bg-white px-3 py-2 text-sm font-bold text-[#1e3a5f] ring-1 ring-[#d8c9a3] active:scale-95">
                              編集
                            </button>
                            <button type="button" onClick={() => setConfirmDeleteId(row.id)}
                              aria-label={`${row.name}を削除`}
                              className="rounded-lg bg-white px-3 py-2 text-sm font-bold text-[#a93226] ring-1 ring-[#d8c9a3] active:scale-95">
                              削除
                            </button>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-xs leading-relaxed sm:text-sm">
                <p><b>移動</b> ←→ / A・D（画面ボタン）</p>
                <p><b>ジャンプ</b> Space / Z（長押しで高く）</p>
                <p><b>攻撃</b> X / J（武器ごとに変化）</p>
                <p><b>武器切替</b> C / Tab（1〜4で直接選択、スマホはコントローラ上の武器アイコン）</p>
                <p><b>一時停止</b> P / Esc</p>
              </div>
              <details className="mt-3 text-xs text-[#6b5d43] sm:text-sm" open>
                <summary className="cursor-pointer font-semibold text-[#1e3a5f]">武器の使い分け</summary>
                <div className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 leading-relaxed min-[480px]:grid-cols-2">
                  <p><b className="text-[#24406b]">刀</b> 連打で3段コンボ。矢と手裏剣を斬り落とせる</p>
                  <p><b className="text-[#2f5d3a]">槍</b> 突き→薙ぎ払いの2段。リーチが長く威力2、斬り落としも可</p>
                  <p><b className="text-[#7a3324]">鉄砲</b> 威力4の高速弾。発砲後は装填1.6秒（移動・切替は可）</p>
                  <p><b className="text-[#6d4a26]">爆弾</b> 放物線で投げて範囲威力5。クールダウン2.2秒、自分は無傷</p>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  弾薬は無限。切替は空中でも即時で、カスタムステージでも全武器が使えます。
                  ステージ5の大名は、槍で間合いを取り、鉄砲と爆弾で削り、刀で斬り込むのが有効です。
                  ステージ3のからくり屋敷は、全ての敵を倒すまでゴール門が開きません。倒し残したら引き返して探しましょう。
                  他のステージのゴールも同じ黄色く光る門で、入ればクリアです。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#8a5f30]">木箱</b>は刀・槍・鉄砲・爆弾のどれでも壊せます（壊したら復活しません。ステージをやり直すと元に戻ります。足場の箱を壊しても、地面ルートやジャンプで進めるので詰みません）。
                  壊すと<b className="text-[#c25e86]">だんご（HP+1）</b>や<b className="text-[#2e4d38]">おにぎり（HP+2）</b>、<b className="text-[#b8860b]">小判</b>が出ることがあり、敵を倒しても一定確率で落とします。回復アイテムはHPが満タンのときでも回収できます（回復量は上限で頭打ちです）。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#b8860b]">小判</b>を集めると全武器が強化されます（8枚でLv1、18枚でLv2、30枚でLv3）。
                  刀はコンボが4→5→6段に、槍はリーチが伸び、鉄砲は装填が速くなって散弾に、爆弾は一度に投げる数が増えます。
                  所持小判はステージを跨いで持ち越され、アプリを閉じても残ります。ダメージを受けても減りませんが、ゲームオーバーになると半分（切り捨て）になります。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#2f5d3a]">坂</b>は緩坂（約26.6°）・45坂・急坂（約63.4°）の3勾配。登りは遅く、下りは速くなります。緩坂と45坂は途中で止まれますが、急坂は止まると滑り落ちるので登り切ってください。敵も坂を移動します。ステージ1の石段手前（緩坂）、ステージ2の足場手前（急坂）、ステージ4の屋根手前（石垣の45坂）で試せます。マップエディタでも土・石垣の坂を左右両向きに置けます。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  赤い×印の<b className="text-[#c0392b]">罠木箱</b>は攻撃が当たると導火線に火がつき、約0.9秒後に爆発します（自分も敵も巻き込み、近くの罠木箱にも誘爆。爆発した罠木箱も復活しません）。
                  天井から吊られた<b className="text-[#5a6068]">落下とげ</b>は真下に来ると震えて落ちてきます。刺さった後は鎖でゆっくり引き上げられ、また落ちてきます（引き上げ中は当たってもダメージなし）。地面・壁・天井の<b className="text-[#5a6068]">出現棘</b>は一定間隔で飛び出すので、予兆を見てタイミングを計りましょう。
                </p>
              </details>
              <details className="mt-3 text-xs text-[#6b5d43] sm:text-sm">
                <summary className="cursor-pointer font-semibold text-[#1e3a5f]">敵の攻略メモ</summary>
                <div className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 leading-relaxed min-[480px]:grid-cols-2">
                  <p><b className="text-[#24406b]">槍足軽</b> 長い突き。懐に飛び込んで斬る</p>
                  <p><b className="text-[#2f5d3a]">弓足軽</b> 放物線の矢。刀で斬り落とせる</p>
                  <p><b className="text-[#7a3324]">鉄砲足軽</b> 赤い照準線が出たら跳ぶ・隠れる</p>
                  <p><b className="text-[#232946]">忍者</b> 手裏剣＋後方跳躍。追い詰めて斬る</p>
                  <p><b className="text-[#5b2a6e]">大名（ボス）</b> 連続斬り・突進斬り・矢の雨・足軽召喚。HP半分で凶暴化</p>
                  <p><b className="text-[#232946]">凧忍者</b> 凧で飛び、炎を落とす。床の炎は横に広がるので離れる。鉄砲・爆弾・ジャンプ斬りで撃墜</p>
                  <p><b className="text-[#7a3324]">半蔵（ボス）</b> 火遁の術（火球の雨）・鎖鎌（赤い線が予兆）・跳躍クナイ散布。HP半分で高速化</p>
                  <p><b className="text-[#6d4a26]">からくり仕掛け</b> ひび割れた床は乗ると震えて落ちる（しばらくで復活）。歯車付きの床は往復して運んでくれる</p>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  「!」が攻撃の合図。矢と手裏剣は刀と槍で斬り落とせますが、鉄砲の弾は斬れません。大名の突進は赤い線、矢の雨は赤い落下マーカーが予兆です。
                  水（堀）と穴に落ちると即死です。敵も水や穴に落とせば倒せますが、敵は自分から落ちないので、崖際や堀の岸で攻撃して押し出しましょう。逆茂木（とげ）はダメージのみで、跳ね返されて脱出できます。3段目の大斬りは威力2倍です。
                </p>
              </details>
              <div className="mx-auto mt-4 flex max-w-xs items-center gap-3">
                {/* The HUD mute button sits under this overlay, so the
                    title screen needs its own toggle; unmuting is a
                    gesture, so BGM starts right away. */}
                <button type="button" aria-label={muted ? "音を出す" : "ミュート"}
                  onClick={() => { setMuted(!muted); applySound(volume, !muted, bgmVolume); }}
                  className="shrink-0 rounded-lg bg-white/70 px-2.5 py-1.5 text-sm ring-1 ring-[#d8c9a3] active:scale-95">
                  {muted ? "🔇" : "🔊"}
                </button>
                <label className="flex min-w-0 flex-1 items-center gap-3 text-xs font-bold text-[#6b5d43]">
                <span className="shrink-0">BGM音量</span>
                <input
                  type="range" min={0} max={100} value={Math.round(bgmVolume * 100)}
                  aria-label="BGM音量"
                  className="min-w-0 flex-1 accent-[#c0392b]"
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setBgmVolume(v);
                    bgmRef.current?.setLevels(volume, muted, v);
                  }}
                  onPointerUp={() => applySound(volume, muted, bgmVolume)}
                  onKeyUp={() => applySound(volume, muted, bgmVolume)}
                />
                <span className="w-10 shrink-0 text-right tabular-nums">{Math.round(bgmVolume * 100)}%</span>
                </label>
              </div>
              <p className="mt-2 text-center text-[11px] text-[#6b5d43]">
                BGM: ayato sound create
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Clear overlay (responsive card, never clipped on phones) */}
      {phase === "clear" && result && (
        <div className="fixed inset-0 z-10 flex items-center justify-center overflow-y-auto bg-black/50 p-3">
          <div className="w-full max-w-md rounded-2xl bg-[#f5efe0]/97 p-5 text-center text-[#2b2b2b] shadow-2xl sm:p-7">
            <p className="font-serif text-4xl font-bold tracking-[0.2em] text-[#c0392b]">制圧</p>
            <p className="mt-1 break-words text-sm text-[#6b5d43]">
              {currentLabel} クリア!
              {current.kind === "custom" && current.testPlay && "（テストプレイのため記録は保存されません）"}
            </p>
            <div className="mx-auto mt-4 grid max-w-xs grid-cols-2 gap-3">
              <div className="rounded-xl bg-white/70 p-3 ring-1 ring-[#d8c9a3]">
                <p className="text-xs text-[#6b5d43]">タイム</p>
                <p className="text-2xl font-bold tabular-nums text-[#1e3a5f]">{fmtTime(result.timeMs)}</p>
                {result.isBest && <p className="text-xs font-bold text-[#c0392b]">ベスト更新!</p>}
              </div>
              <div className="rounded-xl bg-white/70 p-3 ring-1 ring-[#d8c9a3]">
                <p className="text-xs text-[#6b5d43]">撃破した敵</p>
                <p className="text-2xl font-bold tabular-nums text-[#1e3a5f]">{result.kills}体</p>
              </div>
            </div>
            {current.kind === "preset" && records?.stages[current.stageId].bestTimeMs != null && (
              <p className="mt-3 text-sm text-[#6b5d43]">
                ベストタイム {fmtTime(records.stages[current.stageId].bestTimeMs ?? 0)}
                （クリア {records.stages[current.stageId].clearCount}回）
              </p>
            )}
            {nextStageId && (
              <p className="mt-2 text-sm font-bold text-[#2e6b46]">
                {presetStage(nextStageId).name} が開放されました!
              </p>
            )}
            <p className="mt-2 text-sm font-bold tabular-nums text-[#b8860b]">
              所持小判 {hud.koban}枚（武器強化 Lv{hud.powerLevel}）— 次のステージへ持ち越し
            </p>
            {notice && <p className="mt-2 text-xs font-bold text-[#a93226]">{notice}</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              {nextStageId && (
                <button type="button" onClick={() => startPreset(nextStageId)}
                  onPointerDown={() => bgmRef.current?.warm(nextStageId)}
                  onMouseEnter={() => bgmRef.current?.warm(nextStageId)}
                  onFocus={() => bgmRef.current?.warm(nextStageId)}
                  className="rounded-xl bg-[#2e6b46] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                  次のステージへ
                </button>
              )}
              <button type="button" onClick={beginCurrent}
                className="rounded-xl bg-[#c0392b] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                もう一度
              </button>
              {current.kind === "custom" && current.testPlay && (
                <button type="button" onClick={backToEditor}
                  className="rounded-xl bg-[#2e6b46] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                  編集に戻る
                </button>
              )}
              <button type="button" onClick={toTitle}
                className="rounded-xl bg-white/70 px-6 py-3 font-bold text-[#1e3a5f] ring-1 ring-[#d8c9a3] active:scale-95">
                ステージ選択へ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game over overlay */}
      {phase === "gameover" && (
        <div className="fixed inset-0 z-10 flex items-center justify-center overflow-y-auto bg-black/60 p-3">
          <div className="w-full max-w-md rounded-2xl bg-[#f5efe0]/97 p-5 text-center text-[#2b2b2b] shadow-2xl sm:p-7">
            <p className="font-serif text-4xl font-bold tracking-[0.2em] text-[#1e3a5f]">討死</p>
            <p className="mt-2 break-words text-sm text-[#6b5d43]">
              {currentLabel} で敵を{result?.kills ?? 0}体倒して力尽きました…。
            </p>
            {result?.kobanBefore !== undefined && result?.kobanAfter !== undefined && (
              <p className="mt-2 text-sm font-bold tabular-nums text-[#b8860b]">
                {current.kind === "custom" && current.testPlay
                  ? `所持小判 ${result.kobanAfter}枚（テストプレイのため減りません）`
                  : result.kobanBefore !== result.kobanAfter
                    ? `小判 ${result.kobanBefore}枚 → ${result.kobanAfter}枚（ゲームオーバーで半分）`
                    : `所持小判 ${result.kobanAfter}枚`}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <button type="button" onClick={beginCurrent}
                className="rounded-xl bg-[#c0392b] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                リトライ
              </button>
              {current.kind === "custom" && current.testPlay && (
                <button type="button" onClick={backToEditor}
                  className="rounded-xl bg-[#2e6b46] px-6 py-3 font-bold text-white shadow-lg active:scale-95">
                  編集に戻る
                </button>
              )}
              <button type="button" onClick={toTitle}
                className="rounded-xl bg-white/70 px-6 py-3 font-bold text-[#1e3a5f] ring-1 ring-[#d8c9a3] active:scale-95">
                ステージ選択へ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading overlay: translucent black over the whole screen
          until the saved data, custom stages and BGM are all ready
          (see initialBlocking above), then it disappears; past the
          60s safety timeout it shrinks to the non-blocking pill
          below. Gameplay is never blocked (the HUD carries a small
          ♪ BGM読み込み中 pill instead). */}
      {loadingBlocking && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-4"
          role="status" aria-live="polite" aria-label="読み込み中">
          <div className="w-full max-w-xs rounded-2xl bg-[#1a2440]/95 p-5 shadow-2xl ring-1 ring-white/20">
            <div className="flex items-center gap-3">
              <span aria-hidden
                className="h-7 w-7 shrink-0 animate-spin rounded-full border-[3px] border-white/20 border-t-[#ffd75e] motion-reduce:animate-none" />
              <p className="font-serif text-lg font-bold tracking-widest">読み込み中…</p>
            </div>
            <ul className="mt-4 space-y-2 text-sm">
              {[
                {
                  label: "記録・ステージ解放・所持小判",
                  state: state.isLoading ? "loading" : "done",
                },
                {
                  label: "カスタムステージ",
                  state: customStages.isLoading ? "loading" : "done",
                },
                {
                  label: "BGM",
                  state: bgmReady ? "done" : "loading",
                  note: bgmStatus === "playing" ? "再生中"
                    : muted || volume === 0 || bgmVolume === 0 ? "ミュート中"
                      : bgmStatus === "blocked" ? "タップで再生"
                        : bgmReady ? "開始で再生"
                          : "読み込み中…",
                },
              ].map((line) => (
                <li key={line.label} className="flex items-center gap-2.5">
                  {line.state === "loading" ? (
                    <span aria-hidden
                      className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-[#ffd75e] motion-reduce:animate-none" />
                  ) : line.state === "done" ? (
                    <span aria-hidden className="w-4 shrink-0 text-center font-bold text-[#7fc97f]">✓</span>
                  ) : (
                    <span aria-hidden className="w-4 shrink-0 text-center text-white/40">・</span>
                  )}
                  <span className={line.state === "loading" ? "font-bold text-white" : "text-white/70"}>
                    {line.label}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-white/55">
                    {line.note ?? (line.state === "loading" ? "読み込み中…" : "完了")}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[11px] leading-relaxed text-white/55">
              通信が遅い場合は少し時間がかかります。長引くときは自動で小さな表示に切り替わり、そのまま操作できます。
            </p>
          </div>
        </div>
      )}
      {loadingPill && (
        <div className="pointer-events-none fixed bottom-safe-offset-6 left-1/2 z-30 -translate-x-1/2"
          role="status" aria-live="polite">
          <p className="flex items-center gap-2 whitespace-nowrap rounded-full bg-[#1a2440]/92 px-4 py-2 text-xs font-bold text-white shadow-2xl ring-1 ring-white/25">
            <span aria-hidden
              className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-white/25 border-t-[#ffd75e] motion-reduce:animate-none" />
            {dataLoading
              ? "記録・解放状態を読み込み中… そのまま操作できます"
              : "♪ BGM読み込み中… そのまま遊べます"}
          </p>
        </div>
      )}

      {/* Stage-BGM loading gate: translucent black over the whole
          screen from stage start until that stage's BGM is actually
          sounding (see beginCurrent). The blocker is present from
          the first frame; the card appears after 250ms so buffered
          tracks start without a flicker. Gameplay and the timer do
          not advance while this is up; muted / volume 0 never waits,
          and the 60s safety timeout releases it on a failed load.
          Tapping retries playback (autoplay-blocked recovery). */}
      {stageBgmWait && (
        <div
          className={`fixed inset-0 z-40 flex items-center justify-center p-4 ${stageBgmWait.shown ? "bg-black/60" : "bg-transparent"}`}
          role="status" aria-live="polite" aria-label="ステージBGM読み込み中"
          onPointerDown={() => {
            sfxRef.current?.unlock();
            bgmRef.current?.retry();
          }}
        >
          {stageBgmWait.shown && (
            <div className="w-full max-w-xs rounded-2xl bg-[#1a2440]/95 p-5 text-center shadow-2xl ring-1 ring-white/20">
              <div className="flex items-center justify-center gap-3">
                <span aria-hidden
                  className="h-7 w-7 shrink-0 animate-spin rounded-full border-[3px] border-white/20 border-t-[#ffd75e] motion-reduce:animate-none" />
                <p className="font-serif text-lg font-bold tracking-widest">♪ BGM読み込み中…</p>
              </div>
              <p className="mt-3 break-words text-sm font-bold text-[#ffd75e]">{currentLabel}</p>
              <p className="mt-2 text-xs leading-relaxed text-white/70">
                {bgmStatus === "blocked"
                  ? "画面をタップするとBGMが流れ、ステージが始まります。"
                  : "ステージのBGMが再生されると、自動で出陣します。"}
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-white/50">
                読み込み中はゲームもタイマーも進みません。長引く場合は1分で自動的に開始します。
              </p>
            </div>
          )}
        </div>
      )}

      {/* Map editor (kept mounted while test-playing so edits survive) */}
      {editorOpen && (
        <div className={editorVisible ? "fixed inset-0 z-20" : "hidden"}>
          <Editor
            key={editorKey}
            initial={editorInitial}
            onBack={() => {
              setEditorOpen(false);
              setEditorVisible(false);
              toTitle();
            }}
            onTestPlay={testPlay}
          />
        </div>
      )}
    </div>
  );
}
