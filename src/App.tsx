import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type CustomStageRow } from "./api";
import {
  Game, WEAPON_LABEL, WEAPON_ORDER,
  type GamePhase, type GraphicsMode, type HudState, type WeaponKind,
} from "./game";
import { Sfx } from "./audio";
import { BgmPlayer, BGM_FOR_THEME, type BgmKey } from "./bgm";
import {
  PRESET_STAGES, customToStage, defaultCustomStage, presetStage,
  type CustomStageData, type PresetStageId, type Theme,
} from "./stages";
import { Editor, type EditorInitial } from "./Editor";

function fmtTime(ms: number) {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

const COMBO_LABEL: Record<WeaponKind, string[]> = {
  katana: ["", "刀 1段目 横斬り", "刀 2段目 切り返し", "刀 3段目 大斬り!"],
  spear: ["", "槍 突き", "槍 薙ぎ払い!"],
  gun: ["", "鉄砲 発砲!"],
  bomb: ["", "爆弾 投擲!"],
};
const ATTACK_GLYPH: Record<WeaponKind, string> = {
  katana: "斬", spear: "突", gun: "撃", bomb: "投",
};
const THEME_LABEL: Record<Theme, string> = { town: "城下", bamboo: "竹林", castle: "城郭", karakuri: "屋敷" };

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
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<HudState>({
    hp: 5, maxHp: 5, kills: 0, totalEnemies: 13, timeMs: 0, combo: 0,
    weapon: "katana",
    cooldownReady: { katana: 1, spear: 1, gun: 1, bomb: 1 },
    boss: null, gateLocked: false, remainingEnemies: 0,
  });
  const [result, setResult] = useState<{ timeMs: number; kills: number; isBest?: boolean } | null>(null);
  const [volume, setVolume] = useState(0.7);
  const [bgmVolume, setBgmVolume] = useState(0.5);
  const [muted, setMuted] = useState(false);
  // Whether BGM is actually sounding yet. Browsers refuse audible
  // autoplay before the first interaction, so until this flips true the
  // title screen shows a small "tap for BGM" hint (never while muted).
  const [bgmPlaying, setBgmPlaying] = useState(false);
  const [graphicsMode, setGraphicsMode] = useState<GraphicsMode>("canvas");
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
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const customStages = useQuery({
    queryKey: ["customStages"],
    queryFn: () => api.listCustomStages({}),
  });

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
  const saveGraphicsMode = useMutation({
    mutationFn: (args: { graphicsMode: GraphicsMode }) => api.saveGraphicsMode(args),
    onError: () => {},
  });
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
      setGraphicsMode(state.data.graphicsMode);
      gameRef.current?.setGraphicsMode(state.data.graphicsMode);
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
      setPhase("clear");
      setResult({ timeMs, kills });
      const cur = currentRef.current;
      if (cur.kind === "preset") {
        saveClearRef.current({ stageId: cur.stageId, timeMs, kills });
      } else if (cur.id !== undefined && !cur.testPlay) {
        saveCustomClearRef.current({ id: cur.id, timeMs, kills });
      }
    };
    game.onGameOver = (kills) => {
      bgmRef.current?.play("title");
      setPhase("gameover");
      setResult({ timeMs: 0, kills });
    };
    game.start();
    // Title / stage-select BGM: attempted immediately on load, so it
    // starts at once where autoplay is allowed. Where the browser
    // refuses (no interaction yet), BgmPlayer silently retries on the
    // first tap/click/key anywhere, and onPlayingChange hides the
    // title screen's "tap for BGM" hint once sound actually starts.
    // Stage tracks are prefetched so stage starts play synchronously
    // inside the tap handler.
    if (bgmRef.current) {
      bgmRef.current.onPlayingChange = setBgmPlaying;
      setBgmPlaying(bgmRef.current.isPlaying());
    }
    bgmRef.current?.play("title");
    bgmRef.current?.prefetchStages();
    return () => {
      game.destroy();
      gameRef.current = null;
      bgmRef.current?.dispose();
    };
  }, []);

  // Freeze BGM while the tab/app is hidden; resume on return.
  useEffect(() => {
    const onVisibility = () => bgmRef.current?.setSuspended(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const beginCurrent = useCallback(() => {
    const sfx = sfxRef.current;
    const game = gameRef.current;
    if (!sfx || !game) return;
    sfx.unlock();
    setResult(null);
    setPaused(false);
    setNotice("");
    // User gesture (tap / Enter): safe to start BGM. Tracks are
    // prefetched as Blob URLs, so play() runs inside this handler and
    // never blocks the stage start.
    bgmRef.current?.play(trackRef.current, true);
    game.beginPlay();
    setPhase("playing");
  }, []);

  const startPreset = useCallback((stageId: PresetStageId) => {
    const game = gameRef.current;
    if (!game) return;
    setCurrent({ kind: "preset", stageId });
    currentRef.current = { kind: "preset", stageId };
    trackRef.current = stageId;
    setEditorOpen(false);
    setEditorVisible(false);
    game.setStage(presetStage(stageId));
    beginCurrent();
  }, [beginCurrent]);

  const startCustom = useCallback((row: CustomStageRow) => {
    const game = gameRef.current;
    if (!game) return;
    const cur: Current = { kind: "custom", id: row.id, name: row.name, testPlay: false };
    setCurrent(cur);
    currentRef.current = cur;
    trackRef.current = BGM_FOR_THEME[row.theme];
    setEditorOpen(false);
    setEditorVisible(false);
    game.setStage(customToStage(
      { name: row.name, theme: row.theme, widthTiles: row.widthTiles, cells: row.cells },
      `custom-${row.id}`,
    ));
    beginCurrent();
  }, [beginCurrent]);

  const testPlay = useCallback((data: CustomStageData, savedId?: number) => {
    const game = gameRef.current;
    if (!game) return;
    const cur: Current = { kind: "custom", id: savedId, name: data.name, testPlay: true };
    setCurrent(cur);
    currentRef.current = cur;
    trackRef.current = BGM_FOR_THEME[data.theme];
    setEditorVisible(false); // editor stays mounted (hidden) so edits survive
    game.setStage(customToStage(data, "custom-test"));
    beginCurrent();
  }, [beginCurrent]);

  const backToEditor = useCallback(() => {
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
    bgmRef.current?.play("title");
    setEditorInitial(initial);
    setEditorKey((k) => k + 1);
    setEditorOpen(true);
    setEditorVisible(true);
  }, []);

  const toTitle = useCallback(() => {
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
    const game = gameRef.current;
    if (!game || game.phase !== "playing") return;
    game.paused = !game.paused;
    setPaused(game.paused);
    bgmRef.current?.setDucked(game.paused);
  }, []);

  const selectWeapon = useCallback((w: WeaponKind) => {
    sfxRef.current?.unlock();
    gameRef.current?.setWeapon(w);
  }, []);

  const chooseGraphicsMode = useCallback((mode: GraphicsMode) => {
    setGraphicsMode(mode);
    gameRef.current?.setGraphicsMode(mode);
    saveGraphicsMode.mutate({ graphicsMode: mode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        if (phase !== "playing") beginCurrent();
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
  }, [phase, beginCurrent, togglePause]);

  // Touch / pointer buttons (multi-touch via pointer capture per button)
  const holdProps = (onDown: () => void, onUp?: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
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

  const modeToggle = (dark: boolean) => (
    <div
      role="group" aria-label="グラフィックモード"
      className={`inline-flex rounded-full p-1 ring-1 ${dark ? "bg-white/10 ring-white/35" : "bg-[#e7dcc0] ring-[#d8c9a3]"}`}
    >
      {([
        ["canvas", "Canvas版"],
        ["sprite", "素材版"],
      ] as [GraphicsMode, string][]).map(([mode, label]) => (
        <button
          key={mode} type="button" aria-pressed={graphicsMode === mode}
          onClick={() => chooseGraphicsMode(mode)}
          className={`rounded-full px-4 py-1.5 text-sm font-bold transition active:scale-95 ${
            graphicsMode === mode
              ? "bg-[#c0392b] text-white shadow"
              : dark ? "text-white/85" : "text-[#6b5d43]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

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
          <span className="hidden min-w-0 truncate text-xs text-white/70 min-[420px]:block sm:text-sm">
            {currentLabel}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
              <span className="shrink-0 rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold tabular-nums ring-1 ring-white/15 sm:px-2.5 sm:text-sm">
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
            <span className="text-xs text-white/50">{graphicsMode === "canvas" ? "Canvas版" : "素材版"}</span>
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
            {modeToggle(true)}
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

      {/* Title / stage select overlay */}
      {phase === "title" && !editorVisible && (
        <div className="fixed inset-0 z-10 overflow-y-auto bg-gradient-to-b from-black/55 via-black/25 to-black/70">
          <div className="mx-auto flex min-h-full w-full max-w-2xl items-center p-3 pb-6 pt-4">
            <div className="w-full rounded-2xl bg-[#f5efe0]/97 p-4 text-[#2b2b2b] shadow-2xl sm:p-6">
              <h1 className="text-center font-serif text-2xl font-bold tracking-wide text-[#1e3a5f] sm:text-3xl">
                戦国横スクロール
              </h1>
              <p className="mt-1 text-center text-xs text-[#6b5d43] sm:text-sm">
                ステージを選んで出陣。クリアすると次のステージが開放されます
              </p>
              {/* Autoplay is refused before the first interaction; any tap
                  anywhere starts the BGM. Hidden while muted / volume 0,
                  and once playback actually begins. */}
              {!bgmPlaying && !muted && volume > 0 && bgmVolume > 0 && !state.isLoading && (
                <p aria-live="polite"
                  className="pointer-events-none mx-auto mt-2 w-fit rounded-full bg-[#1e3a5f]/10 px-3 py-1 text-center text-[11px] font-semibold text-[#1e3a5f] ring-1 ring-[#1e3a5f]/20">
                  ♪ 画面をタップするとBGMが流れます
                </p>
              )}
              <div className="mt-2.5 flex flex-col items-center gap-1">
                {modeToggle(false)}
                <p className="text-[11px] text-[#6b5d43]">
                  {graphicsMode === "canvas"
                    ? "Canvas版: 画像素材なし、全てCanvas描画"
                    : "素材版: ChatGPT作成シートの切り出し素材"}
                </p>
              </div>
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
                    const enemies = Object.values(row.cells).filter((k) =>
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
                  堀と逆茂木（とげ）にも注意。3段目の大斬りは威力2倍です。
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
            {notice && <p className="mt-2 text-xs font-bold text-[#a93226]">{notice}</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              {nextStageId && (
                <button type="button" onClick={() => startPreset(nextStageId)}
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
