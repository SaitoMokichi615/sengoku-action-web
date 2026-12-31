import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
  Game, KATANA_REFLECT_LEVEL, WEAPON_LABEL, WEAPON_ORDER, bombBurstsFor,
  bombCountFor, bombRadiusFor, katanaFormNames, powerLevelFor, spearFormNames,
  weaponCombo,
  type GamePhase, type HudState, type WeaponKind,
} from "./game";
import { Sfx } from "./audio";
import { BgmPlayer, BGM_FOR_THEME, type BgmKey, type BgmStatus } from "./bgm";
import {
  ENEMY_CELL_KINDS, customToStage, defaultCustomStage, presetStage,
  presetStageWithDraft,
  type CustomStageData, type PresetStageId, type StageDef, type Theme,
} from "./stages";
import { Editor, type EditorInitial } from "./Editor";
import { AdminEditor } from "./AdminEditor";
import { adminApi, type DraftsResponse } from "./adminDrafts";
import { effectiveBossParams, type BossKind, type BossParams } from "./bossParams";
import { FullscreenButton, setupPwa } from "./pwa";
// Standalone edition: title illustrations are plain files under
// assets/media/ next to index.html (not bundled). If they have not been
// uploaded yet the <img> hides itself on error and the title screen
// still shows the title and 開始 button over black.
const titleIllustration = "assets/media/title-illustration.webp";
const titleIllustrationPortrait = "assets/media/title-illustration-portrait.webp";

// Build-time flag set by build.mjs (see globals.d.ts). The default
// build -- the one committed for GitHub Pages -- defines it as false,
// and every admin-editor reference below sits behind it, so the
// bundler's dead-code elimination drops AdminEditor.tsx,
// adminDrafts.ts and the entry UI from assets/game.js entirely: the
// Pages build contains no admin code at all. `bun run build:admin`
// defines it as true for a local admin-enabled build. The custom map
// editor (Editor.tsx) is NOT behind this flag and stays in both.
const EMPTY_DRAFTS: DraftsResponse = { stages: [], bosses: [], isOwner: false };

function fmtTime(ms: number) {
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

const COMBO_LABEL: Record<WeaponKind, string[]> = {
  katana: [""],
  spear: [""],
  gun: ["", "鉄砲 発砲!"],
  bomb: ["", "爆弾 投擲!"],
};
/** HUD combo label: katana / spear stages name the move of the form
 *  （振り下ろし / 切り上げ / 居合 / 三連突き・一 / 薙ぎ払い / 突進）; bombs
 *  show what the current level does (wide blast / double / 2 bombs). */
function comboLabel(hud: HudState): string {
  if (hud.weapon === "katana" && hud.combo > 0) {
    const stage = weaponCombo("katana", hud.powerLevel)[hud.combo - 1];
    const bang = stage?.kind === "rising" || stage?.kind === "slam" ||
      stage?.kind === "thrust" || stage?.kind === "iai" ? "!" : "";
    return `刀 ${hud.combo}段目 ${stage?.name ?? ""}${bang}`;
  }
  if (hud.weapon === "spear" && hud.combo > 0) {
    const stage = weaponCombo("spear", hud.powerLevel)[hud.combo - 1];
    const bang = stage?.spearKind === "spearSweep" ||
      stage?.spearKind === "spearRush" ? "!" : "";
    return `槍 ${hud.combo}段目 ${stage?.name ?? ""}${bang}`;
  }
  if (hud.weapon === "bomb" && hud.combo > 0) {
    if (bombCountFor(hud.powerLevel) > 1) return "爆弾 2個同時投擲!";
    if (bombBurstsFor(hud.powerLevel) > 1) return "爆弾 二重爆発!";
    if (hud.powerLevel >= 1) return "爆弾 広範囲投擲!";
    return "爆弾 投擲!";
  }
  return COMBO_LABEL[hud.weapon][hud.combo] ?? "";
}
const ATTACK_GLYPH: Record<WeaponKind, string> = {
  katana: "斬", spear: "突", gun: "撃", bomb: "投",
};
const THEME_LABEL: Record<Theme, string> = { field: "野戦", town: "城下", bamboo: "竹林", castle: "城郭", karakuri: "屋敷", tenshu: "天守閣" };

/** Small hand-drawn SVG icon per weapon (no image assets). The bomb
 *  icon grows with the koban power level, like the in-game bomb. */
function WeaponIcon({ weapon, powerLevel = 0 }: { weapon: WeaponKind; powerLevel?: number }) {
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
    case "bomb": {
      // Radius 12 -> 13.3 -> 14.6 -> 16 in the 48px viewBox (damped
      // vs the in-game x1.14/Lv so the fuse stays inside the icon).
      const r = 12 * (1 + 0.11 * Math.min(Math.max(powerLevel, 0), 3));
      const top = 31 - r;
      const capHalf = 4 * (r / 12);
      return (
        <svg {...common}>
          <circle cx={23} cy={31} r={r} fill="currentColor" stroke="none" />
          <path d={`M${23 - capHalf} ${top + 1} h${capHalf * 2}`} strokeWidth={5} />
          <path d={`M24 ${top - 1} Q26 ${top - 8} 33 ${top - 10}`} strokeWidth={2.5} />
          <path d="M36 4 v6 M33 7 h6 M34 5 l4 4 M38 5 l-4 4" stroke="#ffd75e" strokeWidth={2.5} />
        </svg>
      );
    }
  }
}

/**
 * Radio-style weapon selector: four icon buttons, tap switches instantly.
 * Each button carries its own interval gauge (gun reload / bomb cooldown)
 * along the bottom edge; cooldowns keep ticking while another weapon is out.
 */
function WeaponSelect({
  hud, onSelect, compact = false,
}: {
  hud: HudState;
  onSelect: (w: WeaponKind) => void;
  /** Smaller icons for the in-play selector rows (under-stage / C's left). */
  compact?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="武器選択" className="weapon-select flex items-center gap-2 sm:gap-2.5">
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
            aria-label={`武器：${WEAPON_LABEL[w]}${w === "katana" ? `（Lv${hud.powerLevel}：${katanaFormNames(hud.powerLevel).join("→")}、${hud.powerLevel >= KATANA_REFLECT_LEVEL ? "弓と手裏剣をはじき返し可" : "弓と手裏剣は斬り落としのみ"}）` : w === "spear" ? `（Lv${hud.powerLevel}：${spearFormNames(hud.powerLevel).join("→")}、弓と手裏剣は斬り落としのみ）` : w === "bomb" ? `（${bombCountFor(hud.powerLevel)}個・爆風範囲${bombRadiusFor(hud.powerLevel)}・爆破${bombBurstsFor(hud.powerLevel)}回）` : ""}（${stateLabel}）`}
            // Pointer-down (not click) so a second finger can switch weapons
            // while the first keeps holding movement. Click covers keyboard.
            onPointerDown={(e) => { e.preventDefault(); onSelect(w); }}
            onClick={() => onSelect(w)}
            onContextMenu={(e) => e.preventDefault()}
            className={`weapon-btn relative flex touch-none select-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-2xl transition active:scale-95 ${compact ? "h-11 w-11 sm:h-12 sm:w-12" : "h-[3.75rem] w-[3.75rem] sm:h-16 sm:w-16"} ${
              selected
                ? "bg-[#c0392b] text-white shadow-lg ring-2 ring-[#ffd75e]"
                : "bg-white/10 text-white/75 ring-1 ring-white/25"
            }`}
          >
            <span className={cooling ? "opacity-45" : ""}>
              <WeaponIcon weapon={w} powerLevel={hud.powerLevel} />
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

/**
 * Preset stages with saved admin drafts applied (stage grid and/or
 * boss numbers). Only called when __SENGOKU_ADMIN__ is true; in the
 * GitHub Pages build this function -- and presetStageWithDraft /
 * bossParams with it -- is eliminated from the bundle.
 */
function effectiveStagesWithDrafts(drafts: DraftsResponse | undefined): StageDef[] {
  const bossKindFor: Partial<Record<PresetStageId, BossKind>> = {
    stage3: "hanzo", stage5: "daimyo",
  };
  return STAGE_IDS.map((stageId) => {
    const draft = drafts?.stages.find((s) => s.stageId === stageId);
    const kind = bossKindFor[stageId];
    const bossDraft = kind
      ? drafts?.bosses.find((b) => b.kind === kind)
      : undefined;
    return presetStageWithDraft(
      stageId,
      draft
        ? {
            name: draft.name, theme: draft.theme,
            widthTiles: draft.widthTiles, cells: draft.cells,
          }
        : null,
      kind && bossDraft ? effectiveBossParams(kind, bossDraft.params) : null,
    );
  });
}

type CustomStageRow = ApiResponse<typeof api, "listCustomStages">["stages"][number];

type Current =
  | { kind: "preset"; stageId: PresetStageId }
  | { kind: "custom"; id?: number; name: string; testPlay: boolean };

/** One on-screen pad control: D-pad arms (up = jump, down = drop
 *  through / fast-fall) and the Z (jump) / X (attack) buttons. */
type PadSource = "left" | "right" | "up" | "down" | "attack" | "jump";

/**
 * Which D-pad directions a touch point holds, from its position
 * relative to the cross (dx / dy in [-1, 1], 0 = centre pivot,
 * arm boundaries at ±1/3). The math is mirror-symmetric, so all
 * four diagonals (◀▲ ◀▼ ▶▲ ▶▼) engage identically; what used to
 * make the right diagonals feel broken was everything around it:
 * the thumb rolling ▶ -> ▶▲ crosses the pad's right edge (the
 * left diagonals are fenced in by the screen edge), and a thumb
 * bridging two arms centres near the inner corner (±1/3, ±1/3),
 * which the old 0.34 axis threshold left in a dead spot.
 *
 * - Coordinates clamp to the pad, so overshooting an edge reads
 *   as pressing that edge instead of dropping the input; only a
 *   point far past the pad (> 1.5) releases, and sliding back in
 *   re-engages (the caller tracks the finger on window moves).
 * - The axis threshold (0.25) sits inside the inner corner, so
 *   bridging two arms registers the diagonal, while the ratio
 *   test keeps a press centred on one arm single-direction even
 *   when the thumb sits a little toward a corner.
 * - `prev` (what this finger held a moment ago) adds hysteresis:
 *   rolling from one arm into a diagonal needs a gentler ratio
 *   than a fresh tap, and an engaged diagonal holds until the
 *   thumb is clearly back on one arm, so ▶▲ doesn't flicker
 *   between ▶ and ▲ mid-roll. Same numbers on every side.
 */
function dpadSourcesForPoint(
  rect: DOMRect, clientX: number, clientY: number,
  prev: ReadonlySet<PadSource>,
): Set<PadSource> {
  const rawDx = ((clientX - rect.left) / rect.width) * 2 - 1;
  const rawDy = ((clientY - rect.top) / rect.height) * 2 - 1;
  const out = new Set<PadSource>();
  if (Math.abs(rawDx) > 1.5 || Math.abs(rawDy) > 1.5) return out;
  const dx = Math.max(-1, Math.min(1, rawDx));
  const dy = Math.max(-1, Math.min(1, rawDy));
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < 0.18) return out; // centre pivot dead zone
  const horizontal: PadSource = dx < 0 ? "left" : "right";
  const vertical: PadSource = dy < 0 ? "up" : "down";
  // Fresh tap: strict ratio. Roll-in from the other axis or
  // holding an engaged diagonal: gentler, so the diagonal is
  // easy to enter by sliding and doesn't drop out mid-roll.
  const axisFor = (held: boolean, otherHeld: boolean) =>
    held ? 0.16 : otherHeld ? 0.22 : 0.25;
  const ratioFor = (held: boolean, otherHeld: boolean) =>
    held ? 0.4 : otherHeld ? 0.42 : 0.52;
  const prevH = prev.has("left") || prev.has("right");
  const prevV = prev.has("up") || prev.has("down");
  if (ax > axisFor(prev.has(horizontal), prevV)
    && ax > ay * ratioFor(prev.has(horizontal), prevV))
    out.add(horizontal);
  if (ay > axisFor(prev.has(vertical), prevH)
    && ay > ax * ratioFor(prev.has(vertical), prevH))
    out.add(vertical);
  return out;
}

export function App() {
  // Standalone (GitHub Pages) build only: manifest / service
  // worker for home-screen standalone launch. No-op inside the
  // space WebView iframe (see pwa.tsx).
  useEffect(() => { setupPwa(); }, []);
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
  // Which small round button (C = weapon cycle / V = pause) is
  // currently held, for the pressed-in visual only; the action
  // fires on pointer-down.
  const [pressedCv, setPressedCv] = useState<"c" | "v" | null>(null);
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
  // Admin editor prototype (preset-stage drafts). Kept mounted while
  // test-playing a draft so edits / unlock state survive, like the
  // map editor. Drafts never affect the shipped stages or records.
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminVisible, setAdminVisible] = useState(false);
  const testPlayReturnRef = useRef<"editor" | "admin">("editor");
  const settingsLoaded = useRef(false);
  const currentRef = useRef(current);
  currentRef.current = current;
  const editorVisibleRef = useRef(editorVisible);
  editorVisibleRef.current = editorVisible;
  const adminVisibleRef = useRef(adminVisible);
  adminVisibleRef.current = adminVisible;

  // --- unified input sources (D-pad / A・B buttons / keyboard) -------
  // Every physical holder (a finger on a D-pad arm, the A button, a
  // keyboard key) registers under its own holder id, so overlaps —
  // ◀ held while ▲ jumps, A held while ▲ is released, X released
  // while B is still down — never cancel each other. The game only
  // sees transitions: a press for each new holder, a release when
  // the last holder of that action lets go.
  const inputRef = useRef({
    left: new Set<string>(), right: new Set<string>(),
    jump: new Set<string>(), attack: new Set<string>(), down: new Set<string>(),
  });
  // Touch pointers -> pad sources they currently hold (thumb-slide /
  // diagonal recomputation, cleanup when a finger lifts anywhere).
  const pointerSourcesRef = useRef(new Map<number, Set<PadSource>>());
  // Fingers currently steering on the D-pad. They are followed on
  // window pointermove (not the pad's own boundary events), so
  // rolling past the pad's edge — easy on the right, where no
  // screen edge fences the thumb in — keeps the direction held
  // instead of cutting it the moment the point leaves the cross.
  const dpadPointersRef = useRef(new Set<number>());
  const dpadRef = useRef<HTMLDivElement>(null);
  const [pressedPad, setPressedPad] = useState<ReadonlySet<PadSource>>(new Set());

  const syncMove = useCallback(() => {
    const { left, right } = inputRef.current;
    gameRef.current?.setMove(
      left.size > 0 && right.size === 0 ? -1
        : right.size > 0 && left.size === 0 ? 1 : 0);
  }, []);

  const pressSource = useCallback((source: PadSource, holder: string) => {
    const input = inputRef.current;
    const game = gameRef.current;
    switch (source) {
      case "left": input.left.add(holder); syncMove(); break;
      case "right": input.right.add(holder); syncMove(); break;
      case "up":
      case "jump":
        // D-pad ▲ and A are the same jump (buffer / coyote / variable
        // height included); each holder re-buffers on its own press.
        if (!input.jump.has(holder)) { input.jump.add(holder); game?.pressJump(); }
        break;
      case "down":
        if (!input.down.has(holder)) {
          input.down.add(holder);
          game?.setDown(true);
          game?.pressDown();
        }
        break;
      case "attack":
        if (!input.attack.has(holder)) { input.attack.add(holder); game?.pressAttack(); }
        break;
    }
  }, [syncMove]);

  const releaseSource = useCallback((source: PadSource, holder: string) => {
    const input = inputRef.current;
    const game = gameRef.current;
    switch (source) {
      case "left": input.left.delete(holder); syncMove(); break;
      case "right": input.right.delete(holder); syncMove(); break;
      case "up":
      case "jump":
        input.jump.delete(holder);
        if (input.jump.size === 0) game?.releaseJump();
        break;
      case "down":
        input.down.delete(holder);
        if (input.down.size === 0) game?.setDown(false);
        break;
      case "attack":
        input.attack.delete(holder);
        if (input.attack.size === 0) game?.releaseAttack();
        break;
    }
  }, [syncMove]);

  const refreshPressedPad = useCallback(() => {
    const union = new Set<PadSource>();
    for (const sources of pointerSourcesRef.current.values())
      for (const s of sources) union.add(s);
    setPressedPad(union);
  }, []);

  /** Set the pad sources one touch pointer holds, diffing against
   *  what it held a moment ago (thumb sliding across the D-pad,
   *  diagonal sectors, finger lifting off the pad). */
  const setPointerSources = useCallback((pointerId: number, next: Set<PadSource>) => {
    const prev = pointerSourcesRef.current.get(pointerId) ?? new Set<PadSource>();
    for (const s of prev) if (!next.has(s)) releaseSource(s, `ptr:${pointerId}:${s}`);
    for (const s of next) if (!prev.has(s)) pressSource(s, `ptr:${pointerId}:${s}`);
    if (next.size === 0) pointerSourcesRef.current.delete(pointerId);
    else pointerSourcesRef.current.set(pointerId, next);
    refreshPressedPad();
  }, [pressSource, releaseSource, refreshPressedPad]);

  const clearAllInput = useCallback(() => {
    const input = inputRef.current;
    input.left.clear(); input.right.clear(); input.jump.clear();
    input.attack.clear(); input.down.clear();
    pointerSourcesRef.current.clear();
    dpadPointersRef.current.clear();
    setPressedPad(new Set());
    gameRef.current?.clearInput();
  }, []);

  // A finger lifting anywhere (even off the pad) releases its sources.
  useEffect(() => {
    const release = (e: PointerEvent) => {
      dpadPointersRef.current.delete(e.pointerId);
      if (pointerSourcesRef.current.has(e.pointerId))
        setPointerSources(e.pointerId, new Set());
    };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [setPointerSources]);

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
  // Admin-editor drafts ARE the main game now: a saved stage / boss
  // draft replaces the shipped preset at stage select and on start,
  // with no chat report needed; discarding it restores the shipped
  // layout. Same query key the admin editor writes through
  // setQueryData, so a save reflects immediately without a reload.
  // Reading drafts is open to every viewer (a saved draft is the
  // stage everyone plays); only saving/discarding is owner-only.
  const presetDrafts = useQuery({
    // The key itself is gated so no draft identifier reaches the
    // Pages bundle; the admin editor writes through ["presetDrafts"].
    queryKey: __SENGOKU_ADMIN__ ? ["presetDrafts"] : ["shippedPresets"],
    // Pages build: __SENGOKU_ADMIN__ is false, this branch is eliminated
    // and no draft storage is read -- the shipped presets are played.
    queryFn: __SENGOKU_ADMIN__
      ? () => adminApi.getPresetDrafts({})
      : async () => EMPTY_DRAFTS,
    staleTime: 30_000, refetchOnWindowFocus: false, retry: false,
  });
  const effectiveStages = useMemo<StageDef[]>(
    // Pages build: no drafts exist, play the shipped presets as-is.
    () => __SENGOKU_ADMIN__
      ? effectiveStagesWithDrafts(presetDrafts.data)
      : STAGE_IDS.map((id) => presetStage(id)),
    [presetDrafts.data],
  );
  const effectiveStagesRef = useRef(effectiveStages);
  effectiveStagesRef.current = effectiveStages;
  const effectiveStage = useCallback(
    (stageId: PresetStageId): StageDef =>
      effectiveStagesRef.current[STAGE_IDS.indexOf(stageId)] ?? presetStage(stageId),
    [],
  );
  const draftStageIds = useMemo(
    () => new Set((presetDrafts.data?.stages ?? []).map((s) => s.stageId)),
    [presetDrafts.data],
  );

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
  // Drafts count as data: starting before they load would play the
  // shipped layout instead of the saved edit. A failed draft load
  // still completes — isLoading goes false on error.
  const dataLoading = state.isLoading || customStages.isLoading
    || presetDrafts.isLoading;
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
  const loadingBlocking = loadingShown && phase === "title" && !editorVisible && !adminVisible
    && initialBlocking;
  const loadingPill = loadingShown && phase === "title" && !editorVisible && !adminVisible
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
    if (phase === "title" && !titleScreen && !editorVisible && !adminVisible)
      bgmRef.current?.warm(trackRef.current);
  }, [phase, titleScreen, editorVisible, adminVisible]);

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
    clearAllInput();
    setResult(null);
    setPaused(false);
    setNotice("");
    game.beginPlay();
    setPhase("playing");
  }, [clearAllInput]);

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
    clearAllInput();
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
  }, [bgmAudible, finishStageBgmWait, clearAllInput]);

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
    setAdminVisible(false);
    // Saved admin-editor draft if there is one, shipped preset else.
    game.setStage(effectiveStage(stageId));
    beginCurrent();
  }, [beginCurrent, effectiveStage]);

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
    setAdminVisible(false);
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
    testPlayReturnRef.current = "editor";
    setEditorVisible(false); // editor stays mounted (hidden) so edits survive
    game.setStage(customToStage(data, "custom-test"));
    beginCurrent();
  }, [beginCurrent]);

  // Admin-editor draft test play: exactly the stage the main game
  // would play with this draft saved (presetStageWithDraft), but
  // records and koban are untouched (testPlay, no saved id, koban
  // earning off) so trying an unsaved edit costs nothing. A plain
  // gated function (not useCallback) so the whole body -- and
  // presetStageWithDraft with it -- is eliminated from the Pages
  // build; recreating it per render is fine for an admin prop.
  const testPlayPresetDraft = __SENGOKU_ADMIN__ ? (
    stageId: PresetStageId, data: CustomStageData, bossParams: BossParams | null,
  ) => {
    if (stageBgmWaitRef.current) return;
    const game = gameRef.current;
    if (!game) return;
    const original = presetStage(stageId);
    const stage = presetStageWithDraft(stageId, data, bossParams);
    stage.id = `preset-draft-${stageId}`;
    const cur: Current = {
      kind: "custom", name: `${original.name} 下書きテスト`, testPlay: true,
    };
    setCurrent(cur);
    currentRef.current = cur;
    trackRef.current = stageId;
    game.setKobanEarning(false);
    testPlayReturnRef.current = "admin";
    setAdminVisible(false); // admin stays mounted (hidden) so edits survive
    setEditorVisible(false);
    game.setStage(stage);
    beginCurrent();
  } : () => {};

  const openAdmin = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    bgmRef.current?.play("title");
    setAdminOpen(true);
    setAdminVisible(true);
  }, []);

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
    if (testPlayReturnRef.current === "admin") setAdminVisible(true);
    else setEditorVisible(true);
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
    setAdminVisible(false);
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
    // Pausing drops held input (the touch buttons unmount anyway):
    // a held attack must not resume by itself after unpausing.
    if (game.paused) clearAllInput();
    setPaused(game.paused);
    bgmRef.current?.setDucked(game.paused);
  }, [clearAllInput]);

  const selectWeapon = useCallback((w: WeaponKind) => {
    if (stageBgmWaitRef.current) return;
    sfxRef.current?.unlock();
    gameRef.current?.setWeapon(w);
  }, []);

  // C button: cycle 刀 -> 槍 -> 鉄砲 -> 爆弾. The weapon icon row
  // follows via the HUD state setWeapon emits.
  const cycleWeaponSelect = useCallback(() => {
    if (stageBgmWaitRef.current) return;
    sfxRef.current?.unlock();
    gameRef.current?.cycleWeapon();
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

  // Keyboard controls, mirroring the on-screen pad: arrow keys =
  // D-pad (↑ jump, ↓ drop through one-way floors / fast-fall),
  // Z = jump, X = attack, C = cycle weapon, V = pause / resume.
  // Legacy keys (WASD, Space, J/K, Shift/Tab, 1-4, Enter/P/Esc)
  // keep working. Keys register as holders in the same input pool
  // as the pad, so a key and a finger holding the same action
  // don't cancel each other.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (editorVisibleRef.current || adminVisibleRef.current) return;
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
      const holder = `key:${k}`;
      if (k === "arrowleft" || k === "a") pressSource("left", holder);
      else if (k === "arrowright" || k === "d") pressSource("right", holder);
      else if (k === " " || k === "z" || k === "arrowup" || k === "w") {
        sfxRef.current?.unlock();
        pressSource("jump", holder);
      } else if (k === "arrowdown" || k === "s") {
        sfxRef.current?.unlock();
        pressSource("down", holder);
      } else if (k === "x" || k === "j" || k === "k") {
        sfxRef.current?.unlock();
        pressSource("attack", holder);
      } else if (k === "c" || k === "tab" || k === "shift") {
        // C = weapon-cycle button; Shift / Tab kept from before.
        e.preventDefault();
        sfxRef.current?.unlock();
        game.cycleWeapon();
      } else if (k === "1" || k === "2" || k === "3" || k === "4") {
        sfxRef.current?.unlock();
        game.setWeapon(WEAPON_ORDER[Number(k) - 1] ?? "katana");
      } else if (k === "v" || k === "p" || k === "escape") togglePause();
      else if (k === "enter") {
        // Enter = pause / resume while playing (same as V); on the
        // title and result screens it keeps its start / retry role.
        if (titleScreen && phase === "title") startFromTitle();
        else if (phase === "playing") togglePause();
        else beginCurrent();
      }
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const holder = `key:${k}`;
      if (k === "arrowleft" || k === "a") releaseSource("left", holder);
      else if (k === "arrowright" || k === "d") releaseSource("right", holder);
      else if (k === " " || k === "z" || k === "arrowup" || k === "w")
        releaseSource("jump", holder);
      else if (k === "arrowdown" || k === "s") releaseSource("down", holder);
      else if (k === "x" || k === "j" || k === "k") releaseSource("attack", holder);
    };
    // Losing focus mid-hold must not leave attack / movement stuck on.
    const blur = () => clearAllInput();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [phase, titleScreen, startFromTitle, beginCurrent, togglePause,
    pressSource, releaseSource, clearAllInput]);

  // --- Pad: D-pad (left) + X (attack) / Z (jump) buttons (right) --
  // The D-pad is one pointer surface: the thumb's position picks an
  // 8-way sector, so sliding ◀ -> ◀▲ runs and jumps without lifting,
  // and each finger is tracked separately (D-pad + Z/X multi-touch).
  // Implicit pointer capture is released so boundary / move events
  // follow the finger across arms and buttons.
  const releaseCapture = (e: React.PointerEvent) => {
    try { (e.target as Element).releasePointerCapture(e.pointerId); }
    catch { /* mouse pointers hold no implicit capture */ }
  };
  const dpadSourcesAt = (
    clientX: number, clientY: number, prev: ReadonlySet<PadSource>,
  ): Set<PadSource> => {
    const rect = dpadRef.current?.getBoundingClientRect();
    if (!rect) return new Set();
    return dpadSourcesForPoint(rect, clientX, clientY, prev);
  };
  // A steering finger is followed wherever it slides (window
  // move), with the position clamped to the pad in
  // dpadSourcesForPoint: rolling ▶ -> ▶▲ across the pad's right
  // edge keeps both directions, exactly like the left diagonals
  // that the screen edge keeps inside. No pointer-leave release:
  // leaving the cross is part of a roll, not a release. The
  // window pointerup / cancel handler above ends the steer.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.buttons === 0 || !dpadPointersRef.current.has(e.pointerId)) return;
      const prev = pointerSourcesRef.current.get(e.pointerId) ?? new Set<PadSource>();
      setPointerSources(e.pointerId, dpadSourcesAt(e.clientX, e.clientY, prev));
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
    // dpadSourcesAt reads only refs, so the first render's copy
    // stays valid for the life of the listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setPointerSources]);
  const dpadProps = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (stageBgmWaitRef.current) return;
      releaseCapture(e);
      sfxRef.current?.unlock();
      dpadPointersRef.current.add(e.pointerId);
      setPointerSources(e.pointerId, dpadSourcesAt(e.clientX, e.clientY, new Set()));
    },
    onPointerEnter: (e: React.PointerEvent<HTMLDivElement>) => {
      // A finger that touched down just off the pad and slides
      // in starts steering; one already steering is followed by
      // the window move handler and must not reset its prev set
      // (that would lose the diagonal hysteresis mid-roll).
      if (e.buttons === 0 || stageBgmWaitRef.current) return;
      if (dpadPointersRef.current.has(e.pointerId)) return;
      sfxRef.current?.unlock();
      dpadPointersRef.current.add(e.pointerId);
      setPointerSources(e.pointerId, dpadSourcesAt(e.clientX, e.clientY, new Set()));
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      dpadPointersRef.current.delete(e.pointerId);
      setPointerSources(e.pointerId, new Set());
    },
    onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => {
      dpadPointersRef.current.delete(e.pointerId);
      setPointerSources(e.pointerId, new Set());
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
  // Z / X buttons: the circles sit ~2px apart so one thumb can
  // bridge both — jump (Z) while holding attack (X) for airborne
  // combos, with the other thumb on the D-pad. A single touch
  // point only ever targets one element, so which of jump / attack
  // it holds is decided geometrically: the point counts for a
  // button while it is within that circle plus a small tolerance.
  // Centred in the gap (or rolled partway from one button toward
  // the other) it is inside both tolerances and holds both;
  // centred on one button it is far outside the other's, so plain
  // single presses stay single. The invisible halo in theme.css
  // (.zx-btn-jump::after) makes gap / roll touches land on a button
  // at all, and move events re-decide as the thumb rolls.
  const zxPointersRef = useRef(new Set<number>());
  const zxSourcesAt = (e: React.PointerEvent<HTMLButtonElement>): Set<PadSource> => {
    const cluster = e.currentTarget.closest(".zx-cluster");
    const out = new Set<PadSource>();
    if (!cluster) return out;
    const hit = (selector: string, source: PadSource) => {
      const el = cluster.querySelector(selector);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const radius = rect.width / 2;
      const tolerance = Math.min(12, Math.max(8, radius * 0.3));
      const dist = Math.hypot(
        e.clientX - (rect.left + radius),
        e.clientY - (rect.top + rect.height / 2),
      );
      if (dist <= radius + tolerance) out.add(source);
    };
    hit(".zx-btn-jump", "jump");
    hit(".zx-btn-attack", "attack");
    return out;
  };
  const zxButtonProps = () => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (stageBgmWaitRef.current) return;
      releaseCapture(e);
      sfxRef.current?.unlock();
      zxPointersRef.current.add(e.pointerId);
      setPointerSources(e.pointerId, zxSourcesAt(e));
    },
    onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.buttons === 0 || stageBgmWaitRef.current) return;
      sfxRef.current?.unlock();
      zxPointersRef.current.add(e.pointerId);
      setPointerSources(e.pointerId, zxSourcesAt(e));
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.buttons === 0 || !zxPointersRef.current.has(e.pointerId)) return;
      setPointerSources(e.pointerId, zxSourcesAt(e));
    },
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.buttons === 0) return;
      // Rolling onto the sibling button (or its halo): its
      // enter / move re-decides the sources, so don't release
      // jump / attack in between and cut the jump or combo.
      const next = e.relatedTarget as Element | null;
      if (next?.closest?.(".zx-cluster")) return;
      zxPointersRef.current.delete(e.pointerId);
      setPointerSources(e.pointerId, new Set());
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      zxPointersRef.current.delete(e.pointerId);
      setPointerSources(e.pointerId, new Set());
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      zxPointersRef.current.delete(e.pointerId);
      setPointerSources(e.pointerId, new Set());
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  // Keyboard activation of a pad arm / button (Enter / Space while
  // focused): a short pulse, since there is no hold to track.
  const padKeyPulse = (source: PadSource) => (e: React.MouseEvent) => {
    if (e.detail !== 0) return; // real pointer taps already handled
    sfxRef.current?.unlock();
    pressSource(source, "pad-key");
    window.setTimeout(() => releaseSource(source, "pad-key"), 180);
  };
  // C / V round buttons fire on pointer-down (a second finger can
  // hit them while the first holds movement / attack); the click
  // handler only covers keyboard activation (detail 0), so a tap
  // never cycles / toggles twice.
  const cvProps = (kind: "c" | "v", action: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setPressedCv(kind);
      action();
    },
    onPointerUp: () => setPressedCv(null),
    onPointerLeave: () => setPressedCv(null),
    onPointerCancel: () => setPressedCv(null),
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) action(); },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const records = state.data;
  const walletKoban = kobanSynced ? hud.koban : (records?.koban ?? hud.koban);
  // Playable stages are not always a prefix: the castle stage stays open
  // for players who unlocked it before the karakuri stage was inserted.
  const unlockedStages = new Set<PresetStageId>(records?.unlockedStages ?? ["stage1"]);
  const playing = phase === "playing";
  const currentLabel = current.kind === "preset"
    ? effectiveStage(current.stageId).name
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
      <div className="game-hud flex shrink-0 items-center justify-between gap-1.5 bg-black px-2 pb-1.5 pt-2 sm:gap-2 sm:px-3">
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
              aria-label={`小判 ${hud.koban}枚、武器強化レベル${hud.powerLevel}、刀の型は${katanaFormNames(hud.powerLevel).join("、")}、槍の型は${spearFormNames(hud.powerLevel).join("、")}${hud.powerNext !== null ? `、次の強化まであと${hud.powerNext - hud.koban}枚` : "、最大レベル"}`}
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
              {comboLabel(hud)}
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

      {/* Weapon selector, portrait phones only: its own row directly
          under the stage, above the controller (its pre-top-band
          home), so it never sits over the boss HP bar drawn at the
          canvas top. On wide screens (>=640px) and in short
          landscape this row hides and the copy inside the C / V bar
          shows instead, left of the C button (see theme.css) —
          exactly one of the two is ever visible. Interval gauges
          live on the gun / bomb icons themselves. */}
      {playing && (
        <div className="weapon-under-bar">
          <WeaponSelect hud={hud} onSelect={selectWeapon} compact />
          <span aria-live="polite"
            className="hidden w-24 text-xs font-bold text-[#ffd75e] min-[520px]:block">
            {hud.cooldownReady[hud.weapon] < 1
              ? hud.weapon === "gun" ? "鉄砲 装填中…" : "爆弾 準備中…"
              : ""}
          </span>
        </div>
      )}

      {/* Touch controls directly under the stage (side margins in
          short landscape). The stage + controls form one
          block centred in the black letterbox, so the buttons sit well
          above the phone's bottom system bar; see theme.css. */}
      <div className="game-controls">
        {playing && !paused ? (
          <>
            {/* D-pad: one pointer surface with 8-way sectors, so
                sliding left -> left-up runs and jumps without
                lifting the thumb. Up jumps (same as Z / ↑ key);
                Down drops through one-way floors / fast-falls. */}
            <div
              ref={dpadRef}
              role="group"
              aria-label="十字キー（上はジャンプ、下は足場から降りる・空中で速く落ちる）"
              className="dpad grid shrink-0 touch-none select-none"
              {...dpadProps}
            >
              <span aria-hidden="true" />
              <button type="button" aria-label="十字キー 上（ジャンプ）"
                onClick={padKeyPulse("up")}
                className={`dpad-btn flex items-center justify-center rounded-t-xl text-xl ring-1 ring-white/25 ${pressedPad.has("up") ? "bg-[#3d5a80] text-white" : "bg-[#23232e] text-white/75"}`}
              >▲</button>
              <span aria-hidden="true" />
              <button type="button" aria-label="十字キー 左（左へ移動）"
                onClick={padKeyPulse("left")}
                className={`dpad-btn flex items-center justify-center rounded-l-xl text-xl ring-1 ring-white/25 ${pressedPad.has("left") ? "bg-[#3d5a80] text-white" : "bg-[#23232e] text-white/75"}`}
              >◀</button>
              <span aria-hidden="true"
                className="dpad-btn flex items-center justify-center bg-[#23232e] ring-1 ring-white/25">
                <span className="block h-3.5 w-3.5 rounded-full bg-black/50 ring-1 ring-white/15" />
              </span>
              <button type="button" aria-label="十字キー 右（右へ移動）"
                onClick={padKeyPulse("right")}
                className={`dpad-btn flex items-center justify-center rounded-r-xl text-xl ring-1 ring-white/25 ${pressedPad.has("right") ? "bg-[#3d5a80] text-white" : "bg-[#23232e] text-white/75"}`}
              >▶</button>
              <span aria-hidden="true" />
              <button type="button" aria-label="十字キー 下（足場から降りる・空中で速く落ちる）"
                onClick={padKeyPulse("down")}
                className={`dpad-btn flex items-center justify-center rounded-b-xl text-xl ring-1 ring-white/25 ${pressedPad.has("down") ? "bg-[#3d5a80] text-white" : "bg-[#23232e] text-white/75"}`}
              >▼</button>
              <span aria-hidden="true" />
            </div>
            <div className="controls-center controls-mid hidden flex-col items-center gap-1.5 min-[620px]:flex">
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
                ←→ 移動 ・ ↑ ジャンプ ・ ↓ 足場降下/速落下 ・ X 攻撃（長押しで連続） ・ Z ジャンプ ・ C 武器切替 ・ V 一時停止
              </span>
            </div>
            {/* Z (jump, larger) on the right with X (attack) at
                its upper-left, near-touching so one thumb can
                bridge both (jump + held attack = airborne combo
                while the other thumb steers); the midpoint
                between their centres is level with the D-pad
                right arm's centre. Both named after the keyboard
                keys that do the same thing; placement is in
                theme.css (.zx-cluster), the bridging input in
                zxSourcesAt above. C / V sit below, C's left edge
                aligned with the D-pad's right edge. */}
            <div className="zx-cluster">
              <button
                type="button" aria-label="Zボタン ジャンプ（キーボードのZキーでも可）"
                className={`zx-btn-jump flex touch-none select-none flex-col items-center justify-center rounded-full text-white ring-2 ring-white/40 ${pressedPad.has("jump") ? "bg-[#3f9e63]" : "bg-[#2e6b46]"}`}
                {...zxButtonProps()}
                onClick={padKeyPulse("jump")}
              >
                <span className="text-2xl font-black leading-none">Z</span>
                <span className="text-[10px] leading-tight">跳・ジャンプ</span>
              </button>
              <button
                type="button"
                aria-label={`Xボタン ${WEAPON_LABEL[hud.weapon]}で攻撃（長押しで連続攻撃、キーボードのXキーでも可）`}
                className={`zx-btn-attack flex touch-none select-none flex-col items-center justify-center rounded-full text-white ring-2 ring-white/40 ${pressedPad.has("attack") ? "bg-[#e05244]" : "bg-[#c0392b]"}`}
                {...zxButtonProps()}
                onClick={padKeyPulse("attack")}
              >
                <span className="text-2xl font-black leading-none">X</span>
                <span className="text-[10px] leading-tight">{ATTACK_GLYPH[hud.weapon]}・{WEAPON_LABEL[hud.weapon]}</span>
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
              ←→ 移動 ・ ↑ ジャンプ ・ ↓ 足場降下/速落下 ・ X 攻撃（長押しで連続） ・ Z ジャンプ ・ C 武器切替（刀・槍・鉄砲・爆弾） ・ V 一時停止
            </span>
          </>
        )}
      </div>

      {/* Small round C / V buttons at the bottom of the
          controller block, clear of the phone's bottom system
          bar: C cycles weapons （刀->槍->鉄砲->爆弾）, V pauses /
          resumes, matching the keyboard C / V keys. On portrait
          phones C's left edge aligns with the D-pad's right edge
          and the weapon selector sits under the stage instead;
          on wide screens (>=640px) and in short landscape the
          weapon selector moves into this band, left of C, with
          C / V shifted right to make room — clear of the D-pad,
          Z / X and the boss HP bar at the canvas top. The band
          stays above the pause overlay so V can resume from it. */}
      {playing && (
        <div className="cv-bar">
          <div className="cv-weapon">
            <WeaponSelect hud={hud} onSelect={selectWeapon} compact />
          </div>
          <button
            type="button"
            aria-label={`Cボタン 武器切替（現在：${WEAPON_LABEL[hud.weapon]}、押すたびに刀・槍・鉄砲・爆弾の順に切り替え、キーボードのCキーでも可）`}
            data-pressed={pressedCv === "c"}
            className="cv-btn"
            {...cvProps("c", cycleWeaponSelect)}
          >
            <span aria-hidden="true" className="cv-letter">C</span>
            <span aria-hidden="true" className="cv-caption">武器</span>
          </button>
          <button
            type="button"
            aria-label={paused ? "Vボタン 再開（キーボードのVキーでも可）" : "Vボタン 一時停止（キーボードのVキーでも可）"}
            data-pressed={pressedCv === "v"}
            className="cv-btn"
            {...cvProps("v", togglePause)}
          >
            <span aria-hidden="true" className="cv-letter">V</span>
            <span aria-hidden="true" className="cv-caption">{paused ? "再開" : "停止"}</span>
          </button>
        </div>
      )}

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
              {/* Standalone build only: enter/leave trial fullscreen
                  (hides the address bar) without leaving the stage. */}
              <FullscreenButton className="rounded-lg bg-white/15 px-6 py-3 font-bold text-white ring-1 ring-white/40 active:scale-95" />
            </div>
          </div>
        </div>
      )}

      {/* Title screen: illustration + 「開始」 only. Pressing 開始 starts
          the BGM and reveals stage select below. */}
      {phase === "title" && titleScreen && !editorVisible && !adminVisible && (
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
                刀・槍・鉄砲・爆弾を使い分け、野戦から天守閣へ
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
              {/* Standalone build only (hidden in the space WebView):
                  trial fullscreen to hide the browser address bar.
                  Exit via the pause menu's button, Esc, or the
                  browser's back gesture. */}
              <FullscreenButton className="rounded-xl bg-black/55 px-5 py-2 text-sm font-bold text-white ring-1 ring-white/50 transition active:scale-95" />
            </div>
          </div>
        </div>
      )}

      {/* Stage select overlay */}
      {phase === "title" && !titleScreen && !editorVisible && !adminVisible && (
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
                aria-label={`所持小判 ${walletKoban}枚、武器強化レベル${powerLevelFor(walletKoban)}、刀の型は${katanaFormNames(powerLevelFor(walletKoban)).join("、")}、槍の型は${spearFormNames(powerLevelFor(walletKoban)).join("、")}`}>
                所持小判 {walletKoban}枚 ・ 武器強化 Lv{powerLevelFor(walletKoban)}
                <span className="ml-1.5 font-semibold text-white/70">ステージを跨いで持ち越し</span>
              </p>
              <p className="mt-1.5 text-center text-[11px] font-semibold text-[#6b5d43] sm:text-xs">
                刀 Lv{powerLevelFor(walletKoban)}：{katanaFormNames(powerLevelFor(walletKoban)).join("→")}
                {powerLevelFor(walletKoban) >= KATANA_REFLECT_LEVEL
                  ? "（弓・手裏剣をはじき返し可）"
                  : "（弓・手裏剣は斬り落としのみ、Lv2ではじき返し解禁）"}
                <br />
                槍 Lv{powerLevelFor(walletKoban)}：{spearFormNames(powerLevelFor(walletKoban)).join("→")}
                （弓・手裏剣は斬り落としのみ）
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
                {effectiveStages.map((stage, i) => {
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
                        種別：{stage.kindLabel ?? THEME_LABEL[stage.theme]}・敵{stage.spawns.length}体{stage.boss ? `＋${stage.boss.name}` : ""}
                        {stage.goalKind === "gate" ? "・全敵撃破で門が開く" : ""}
                        {__SENGOKU_ADMIN__ && draftStageIds.has(stageId) ? "・編集反映中" : ""}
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
                      (ENEMY_CELL_KINDS as string[]).includes(k)).length;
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

              {/* Admin editor: edit preset stages / boss numbers.
                  Saving reflects into the main game immediately
                  (the saved draft becomes the played stage);
                  discarding a draft restores the shipped layout.
                  __SENGOKU_ADMIN__ is false in the GitHub Pages build, so
                  this entry (and the admin code) is eliminated there;
                  preset-stage editing is a Space / local-admin-build
                  feature. The custom map editor above stays. */}
              {__SENGOKU_ADMIN__ && (
              <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl bg-[#1e3a5f]/8 px-3.5 py-3 ring-1 ring-[#1e3a5f]/20">
                <div className="min-w-0 flex-1">
                  <h2 className="font-serif text-base font-bold text-[#1e3a5f]">
                    既存ステージ編集
                  </h2>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#6b5d43]">
                    ステージ1〜5の配置とボス（半蔵・大名）の数値を編集できます。
                    保存するとそのまま本編に反映されます。下書きを破棄すると元の本編配置に戻ります。
                  </p>
                </div>
                <button type="button" onClick={openAdmin}
                  aria-label="既存ステージ編集を開く"
                  className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
                  管理画面を開く
                </button>
              </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-xs leading-relaxed sm:text-sm">
                <p><b>移動</b> ←→（スマホは十字キー左右。斜め入力・スライド入力可。A・Dキーも可）</p>
                <p><b>ジャンプ</b> Z / ↑（スマホはZボタンか十字キー上。長押しで高く。Space・Wキーも可）</p>
                <p><b>下</b> ↓（スマホは十字キー下。足場・屋根・動く床の上で押すと降り、空中で押さえると速く落ちます。Sキーも可）</p>
                <p><b>攻撃</b> X（長押しで連続攻撃、スマホはXボタン長押し。Jキーも可）</p>
                <p><b>武器切替</b> C（押すたび刀→槍→鉄砲→爆弾と順に切替。スマホはCボタン、武器アイコンでも直接選択可。1〜4・Shift・Tabキーも可）</p>
                <p><b>一時停止</b> V（スマホはVボタン。再開もVボタンで可。Enter・P・Escキーも可）</p>
              </div>
              <details className="mt-3 text-xs text-[#6b5d43] sm:text-sm" open>
                <summary className="cursor-pointer font-semibold text-[#1e3a5f]">武器の使い分け</summary>
                <div className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 leading-relaxed min-[480px]:grid-cols-2">
                  <p><b className="text-[#24406b]">刀</b> 型は強化で伸びます。Lv0：振り下ろし→振り上げ→突き。Lv1：＋切り上げ（小ジャンプ）。Lv2：＋切りおろし（急降下して前方に剣撃波）、弓と手裏剣のはじき返し解禁（威力2、ボスにも命中。Lv0〜1は斬り落としのみ）。Lv3：＋居合（前方へ約205pxダッシュしながら威力3、ダッシュ中のみ無敵）。攻撃ボタンを押し続けると型を最初から繰り返します</p>
                  <p><b className="text-[#2f5d3a]">槍</b> 型は強化で伸びます。Lv0〜1：突き→薙ぎ払い（各威力2）。Lv2：三連突き（威力1・1・2の速い3連突き）→薙ぎ払い。Lv3：＋突進（槍を3回振り回しながら前方へ約270px突進し、前後両方向に威力3、突進中のみ無敵）。リーチが長く、弓と手裏剣は全Lvで斬り落としのみ（はじき返しはなし。突進中は後ろから来た矢・手裏剣も斬り落とせます）。薙ぎ払いは頭上高くまで届くので、足場や坂の上の敵にも当たります。長押しで型を最初から繰り返します</p>
                  <p><b className="text-[#7a3324]">鉄砲</b> 威力4の高速弾。発砲後は装填1.6秒（移動・切替は可）。長押しで装填が終わるたびに撃ち続けます</p>
                  <p><b className="text-[#6d4a26]">爆弾</b> 放物線で投げて範囲威力5。クールダウン2.2秒、自分は無傷。長押しで準備が終わるたびに投げ続けます。強化はLv1で爆風範囲が広がり、Lv2で同じ爆弾が二度爆発し、Lv3で2個同時投擲になる（爆弾自体も大きくなる）</p>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  攻撃の長押し中も方向キーは有効です。斬撃中は向きが固定されますが、次の技（型の繰り返しの最初も含む）で押している方向を向き直します。方向を押さなければ今の向きのまま繰り返します。地上では斬撃の踏み込みで少しずつ前進し、空中では方向で軌道を調整できます。武器を切り替えると、押し続けていれば新しい武器の攻撃がそのまま始まります。
                  弾薬は無限。切替は空中でも即時で、カスタムステージでも全武器が使えます。
                  ステージ5の大名は、槍で間合いを取り、鉄砲と爆弾で削り、刀で斬り込むのが有効です。
                  ステージ3のからくり屋敷は、全ての敵を倒すまでゴール門が開きません。倒し残したら引き返して探しましょう。
                  野戦と竹林のゴールは地面が黄色く光る場所で、踏み込めばクリアです。他のステージは黄色く光る門で、入ればクリアです。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#8a5f30]">木箱</b>は刀・槍・鉄砲・爆弾のどれでも壊せます（壊したら復活しません。ステージをやり直すと元に戻ります。足場の箱を壊しても、地面ルートやジャンプで進めるので詰みません）。
                  壊すと<b className="text-[#c25e86]">だんご（HP+1）</b>や<b className="text-[#2e4d38]">おにぎり（HP+2）</b>、<b className="text-[#b8860b]">小判</b>が出ることがあり、敵を倒しても一定確率で落とします。回復アイテムはHPが満タンのときでも回収できます（回復量は上限で頭打ちです）。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#b8860b]">小判</b>を集めると全武器が強化されます（8枚でLv1、18枚でLv2、30枚でLv3）。
                  刀は型が3段→4段→5段→6段に伸び（Lv1で切り上げ、Lv2で切りおろし＋はじき返し、Lv3で居合）、斬撃も速くなり（各段の動作時間がLv0で6%・Lv1で14%・Lv2で22%・Lv3で30%短縮、3段目の突きはリーチ138→150→162→174に伸びます）、槍はリーチが1段ごとに22px伸び（突き152→218、薙ぎ払い146→212）、型も2段→4段→5段に伸びます（Lv2で三連突き、Lv3で前後両方向に当たる回転突進）。鉄砲は装填が速くなって散弾に、爆弾はLv1で爆風範囲118→150、Lv2で二重爆発（威力5の0.4秒後に威力3）、Lv3で2個同時投擲（範囲と二重爆発を引き継ぎ）になり、見た目も大きくなります。
                  所持小判はステージを跨いで持ち越され、アプリを閉じても残ります。ダメージを受けても減りませんが、ゲームオーバーになると半分（切り捨て）になります。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  <b className="text-[#2f5d3a]">坂</b>は緩坂（約26.6°）・45坂・急坂（約63.4°）の3勾配。登りは遅く、下りは速くなります。緩坂と45坂は途中で止まれますが、急坂は止まると滑り落ちるので登り切ってください。敵も坂を移動します。ステージ1の石段手前（緩坂）、ステージ2の足場手前（急坂）、ステージ4の屋根手前（石垣の45坂）で試せます。マップエディタでも土・石垣の坂を左右両向きに置けます。
                </p>
                <p className="mt-1.5 leading-relaxed">
                  赤い×印の<b className="text-[#c0392b]">罠木箱</b>は攻撃が当たると導火線に火がつき、約0.9秒後に爆発します（自分も敵も巻き込み、近くの罠木箱にも誘爆。爆発した罠木箱も復活しません）。
                  天井から吊られた<b className="text-[#5a6068]">落下とげ</b>は真下に来ると震えて落ちてきます（床の影はありません。鎖は落ちる間も表示されます）。刺さった後は鎖でゆっくり引き上げられ、また落ちてきます（引き上げ中は当たってもダメージなし）。地面・壁・天井の<b className="text-[#5a6068]">出現棘</b>は長さ3マス分も飛び出すので、予兆（赤く光る台座）を見てタイミングを計りましょう。マップエディタでは棘ごとに長さと周期を変えられます。
                </p>
              </details>
              <details className="mt-3 text-xs text-[#6b5d43] sm:text-sm">
                <summary className="cursor-pointer font-semibold text-[#1e3a5f]">敵の攻略メモ</summary>
                <div className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 leading-relaxed min-[480px]:grid-cols-2">
                  <p><b className="text-[#24406b]">槍足軽</b> 長い突き。懐に飛び込んで斬る</p>
                  <p><b className="text-[#6e3b2a]">上位刀足軽</b> 地味な鉄兜と鎧の上位兵。斬撃のあと間髪入れず二連斬りが来るので、1回目をかわしても油断しない。攻撃を当てれば連撃は止まる</p>
                  <p><b className="text-[#1f3a5f]">上位槍足軽</b> 鉄兜と鎧、背中の大きな差物（旗）が目印の上位兵。突きのあと前後どちらにも届く薙ぎが来る。懐に飛び込んだだけでは安全ではない</p>
                  <p><b className="text-[#234d33]">上位弓足軽</b> 鉄兜と鎧の上位兵。矢を2連射し、2本目は動き直した位置を狙ってくる</p>
                  <p><b className="text-[#6d4a26]">上位兵共通</b> 通常兵より体力が高く予兆が短い（威力は同じ1）。各ステージ後半に登場し、倒すと小判を必ず落とす</p>
                  <p><b className="text-[#2f5d3a]">弓足軽</b> 放物線の矢。刀Lv2以降ではじき返して当て返せる（刀Lv0〜1と槍は斬り落としのみ）</p>
                  <p><b className="text-[#7a3324]">鉄砲足軽</b> 赤い照準線が出たら跳ぶ・隠れる</p>
                  <p><b className="text-[#232946]">忍者</b> 手裏剣＋後方跳躍。追い詰めて斬る（手裏剣は刀Lv2以降ではじき返し可、槍では斬り落としのみ）</p>
                  <p><b className="text-[#5b2a6e]">大名（ボス）</b> 連続斬り・突進斬り・矢の雨・足軽召喚。HP半分で凶暴化</p>
                  <p><b className="text-[#232946]">凧忍者</b> 凧で飛び、炎を落とす。床の炎は横に広がるので離れる。鉄砲・爆弾・ジャンプ斬りで撃墜</p>
                  <p><b className="text-[#7a3324]">半蔵（ボス）</b> 火遁の術（火球の雨）・鎖鎌（赤い線が予兆）・跳躍クナイ散布。HP半分で高速化</p>
                  <p><b className="text-[#6d4a26]">からくり仕掛け</b> ひび割れた床は乗ると震えて落ちる（一度落ちたら復活しない。ステージをやり直すと元に戻る）。歯車付きの床は往復して運んでくれる</p>
                </div>
                <p className="mt-1.5 leading-relaxed">
                  「!」が攻撃の合図。矢と手裏剣は刀Lv2以降ではじき返せます（向いている方向へ飛び、威力2で敵・ボスに命中。刀Lv0〜1と槍では斬り落とすだけです）。クナイは斬り落としのみ、鉄砲の弾ははじけません。大名の突進は赤い線、矢の雨は赤い落下マーカーが予兆です。
                  水（堀）と穴に落ちると即死です。敵も水や穴に落とせば倒せますが、敵は自分から落ちないので、崖際や堀の岸で攻撃して押し出しましょう。逆茂木（とげ）はダメージのみで、跳ね返されて脱出できます。刀Lv2以降の切りおろしは着地と同時に前方へ剣撃波（威力2・射程360px）を放ちます。剣撃波は坂を登り下りしますが、壁・段差・樽・門に当たると消えます（木箱は壊して消え、罠木箱は点火して消えます）。屋根や一方通行足場の上ではその上を走り、下ではくぐって進み、水に触れると消えます。3段目の突きは威力2でリーチが長く、Lv3の居合は前方ダッシュで威力3（ダッシュ中のみ無敵、終わり際は無防備）です。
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
                {effectiveStage(nextStageId).name} が開放されました!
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

      {/* Admin editor (kept mounted while test-playing a draft so
          edits survive). Eliminated from the GitHub Pages build. */}
      {__SENGOKU_ADMIN__ && adminOpen && (
        <div className={adminVisible ? "fixed inset-0 z-20" : "hidden"}>
          <AdminEditor
            onBack={() => {
              setAdminVisible(false);
              toTitle();
            }}
            onTestPlay={testPlayPresetDraft}
          />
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
