// Standalone-edition persistence: the same async API the UI used against
// the Muse Space server actions, backed by localStorage instead, so the
// game runs from any static host (GitHub Pages) or a local file with no
// server. Records, stage unlocks, the koban wallet, custom stages,
// volume / BGM volume / mute and the graphics mode all live under one
// storage key.
//
// Validation mirrors the server actions (name length, map width, cell
// kinds, time/kill ranges, locked stages refuse clear records), and
// stored data is sanitized on load so a hand-edited or corrupted entry
// can never break the game. If localStorage itself is unavailable
// (private browsing, quota), state is kept in memory for the session.

import {
  MAX_MAP_WIDTH_TILES, MIN_MAP_WIDTH_TILES,
  bareCellKind, emptyLayers, layerOfKind, normalizeSpikeSetting,
  type CellKind, type LayerCells, type LayerId, type Theme,
} from "./stages";

export type StageId = "stage1" | "stage2" | "stage3" | "stage4" | "stage5";
const STAGE_IDS: StageId[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];

/** Mirrors the Space client's ApiResponse helper (typed action result). */
export type ApiResponse<T, K extends keyof T> = T[K] extends (
  ...args: never[]
) => Promise<infer R>
  ? R
  : never;

export interface StageRecord {
  bestTimeMs: number | null;
  bestKills: number;
  clearCount: number;
}

export interface GameState {
  // Legacy stage-1 fields (mirror of stages.stage1).
  bestTimeMs: number | null;
  bestKills: number;
  clearCount: number;
  volume: number;
  bgmVolume: number;
  /** Koban wallet carried across stages / restarts (weapon power). */
  koban: number;
  muted: boolean;
  graphicsMode: "sprite" | "canvas";
  stages: Record<StageId, StageRecord>;
  /** Highest unlocked preset stage number (1-5). */
  unlockedStage: number;
  /** Playable preset stage ids (not always a prefix: see unlockedSet). */
  unlockedStages: StageId[];
}

export interface CustomStageRow {
  id: number;
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: LayerCells;
  bestTimeMs: number | null;
  bestKills: number;
  clearCount: number;
  updatedAt: number;
}

interface CustomInput {
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: LayerCells;
}

interface StoredData {
  /** 2 = five-stage layout (karakuri mansion inserted as stage3). */
  dataVersion: number;
  /**
   * Set when migrating four-stage data in which the castle stage (old
   * stage3, now stage4) was already unlocked, so inserting the karakuri
   * stage never re-locks it. Mirrors the Space server's flag.
   */
  castleGrandfathered: boolean;
  volume: number;
  bgmVolume: number;
  /** Koban wallet; added after dataVersion 2, defaults to 0 when absent. */
  koban: number;
  muted: boolean;
  graphicsMode: "sprite" | "canvas";
  stages: Record<StageId, StageRecord>;
  customStages: CustomStageRow[];
  nextCustomId: number;
}

const STORAGE_KEY = "sengoku-action-web-state-v1";

const CELL_KINDS: readonly string[] = [
  "ground", "groundBare", "stone", "stoneBare", "roof", "wall", "crate",
  "trapCrate", "barrel", "platform", "bridge",
  "spikes", "water", "fence", "bamboo", "pine", "sakura", "torch", "flag",
  "ashigaru", "spear", "bow", "gun", "ninja", "kite",
  "katanaElite", "spearElite", "bowElite", "start", "goal",
  "dango", "onigiri", "koban",
  "andon", "kakejiku", "yoroi", "gear", "falling", "movingH", "movingV",
  "nobori", "bonfire", "lantern", "chest", "yagura", "shokudai", "jinmaku",
  "katanakake", "byobu", "bundai", "bonsai", "chaki", "hibachi", "fusuma",
  "dropSpike", "spikeUp", "spikeDown", "spikeLeft", "spikeRight",
  "slopeGroundGentleR", "slopeGroundGentleL", "slopeGround45R", "slopeGround45L",
  "slopeGroundSteepR", "slopeGroundSteepL", "slopeStoneGentleR", "slopeStoneGentleL",
  "slopeStone45R", "slopeStone45L", "slopeStoneSteepR", "slopeStoneSteepL",
];
const THEMES: readonly string[] = ["field", "town", "bamboo", "castle", "karakuri", "tenshu"];
const CELL_KEY_RE = /^\d{1,3},\d{1,2}$/;
const LAYERS: LayerId[] = ["background", "terrain", "enemy", "item"];
const MAX_CELLS = 9000;

function emptyRecord(): StageRecord {
  return { bestTimeMs: null, bestKills: 0, clearCount: 0 };
}

function defaultData(): StoredData {
  return {
    dataVersion: 2,
    castleGrandfathered: false,
    volume: 0.7,
    bgmVolume: 0.5,
    koban: 0,
    muted: false,
    graphicsMode: "canvas",
    stages: {
      stage1: emptyRecord(), stage2: emptyRecord(), stage3: emptyRecord(),
      stage4: emptyRecord(), stage5: emptyRecord(),
    },
    customStages: [],
    nextCustomId: 1,
  };
}

function clamp01(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v)
    ? Math.min(1, Math.max(0, v))
    : fallback;
}

function nonNegInt(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v)
    ? Math.max(0, Math.trunc(v))
    : fallback;
}

function sanitizeRecord(raw: unknown): StageRecord {
  if (typeof raw !== "object" || raw === null) return emptyRecord();
  const r = raw as Record<string, unknown>;
  return {
    bestTimeMs:
      typeof r.bestTimeMs === "number" && Number.isFinite(r.bestTimeMs) && r.bestTimeMs > 0
        ? Math.trunc(r.bestTimeMs)
        : null,
    bestKills: nonNegInt(r.bestKills),
    clearCount: nonNegInt(r.clearCount),
  };
}

/**
 * Editor layers: background / terrain / enemy / item, one item per layer
 * per square. Legacy saves stored a flat { "x,y": kind } map; those are
 * distributed into layers by kind on load, so custom stages saved by
 * older versions of this standalone edition keep loading. Unknown kinds
 * and malformed keys are dropped.
 */
export function sanitizeCells(raw: unknown): LayerCells {
  const out = emptyLayers();
  if (typeof raw !== "object" || raw === null) return out;
  const obj = raw as Record<string, unknown>;
  let count = 0;
  const put = (layer: LayerId, key: string, kind: unknown) => {
    if (count >= MAX_CELLS) return;
    if (CELL_KEY_RE.test(key) && typeof kind === "string"
      && CELL_KINDS.includes(kind)) {
      // Retired grass kinds convert one-way to the bare kinds.
      out[layer][key] = bareCellKind(kind as CellKind);
      count += 1;
    }
  };
  const layered = LAYERS.some(
    (k) => obj[k] && typeof obj[k] === "object",
  );
  if (!layered) {
    for (const [key, kind] of Object.entries(obj)) {
      if (typeof kind === "string" && CELL_KINDS.includes(kind)) {
        put(layerOfKind(kind as CellKind), key, kind);
      }
    }
    return out;
  }
  for (const layer of LAYERS) {
    const cells = obj[layer];
    if (!cells || typeof cells !== "object") continue;
    for (const [key, kind] of Object.entries(cells as Record<string, unknown>)) {
      put(layer, key, kind);
    }
  }
  // Per-cell pop-up spike settings ride inside the cells object;
  // absent (older saves) means defaults on the game side.
  const settings = obj.spikeSettings;
  if (settings && typeof settings === "object") {
    for (const [key, value] of Object.entries(settings as Record<string, unknown>)) {
      if (CELL_KEY_RE.test(key) && count < MAX_CELLS) {
        out.spikeSettings![key] = normalizeSpikeSetting(value);
        count += 1;
      }
    }
  }
  return out;
}

export function cellCount(cells: LayerCells): number {
  return LAYERS.reduce((n, layer) => n + Object.keys(cells[layer]).length, 0)
    + Object.keys(cells.spikeSettings ?? {}).length;
}

export const MAX_CELL_COUNT = MAX_CELLS;
export const KNOWN_THEMES = THEMES;

function sanitizeCustomStage(raw: unknown): CustomStageRow | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = nonNegInt(r.id);
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 40) : "";
  if (id <= 0 || !name) return null;
  const rec = sanitizeRecord(r);
  return {
    id,
    name,
    theme: (typeof r.theme === "string" && THEMES.includes(r.theme)
      ? r.theme
      : "town") as Theme,
    widthTiles: Math.min(MAX_MAP_WIDTH_TILES, Math.max(MIN_MAP_WIDTH_TILES, nonNegInt(r.widthTiles, 72))),
    cells: sanitizeCells(r.cells),
    bestTimeMs: rec.bestTimeMs,
    bestKills: rec.bestKills,
    clearCount: rec.clearCount,
    updatedAt: nonNegInt(r.updatedAt),
  };
}

function sanitize(raw: unknown): StoredData {
  const data = defaultData();
  if (typeof raw !== "object" || raw === null) return data;
  const r = raw as Record<string, unknown>;
  data.volume = clamp01(r.volume, data.volume);
  data.bgmVolume = clamp01(r.bgmVolume, data.bgmVolume);
  data.koban = Math.min(99999, nonNegInt(r.koban));
  data.muted = r.muted === true;
  data.graphicsMode = r.graphicsMode === "sprite" ? "sprite" : "canvas";
  if (typeof r.stages === "object" && r.stages !== null) {
    const stages = r.stages as Record<string, unknown>;
    if (r.dataVersion === 2) {
      for (const id of STAGE_IDS) data.stages[id] = sanitizeRecord(stages[id]);
      data.castleGrandfathered = r.castleGrandfathered === true;
    } else {
      // Four-stage data from before the karakuri mansion was inserted
      // between stages 2 and 3: records follow the stage's identity, so
      // old stage3 (castle) becomes stage4 and old stage4 (tenshu)
      // becomes stage5; the new stage3 starts empty. Anyone who had
      // already unlocked the castle keeps it (castleGrandfathered),
      // mirroring the Space server's migration.
      data.stages.stage1 = sanitizeRecord(stages.stage1);
      data.stages.stage2 = sanitizeRecord(stages.stage2);
      data.stages.stage4 = sanitizeRecord(stages.stage3);
      data.stages.stage5 = sanitizeRecord(stages.stage4);
      data.castleGrandfathered =
        data.stages.stage2.clearCount > 0
        || data.stages.stage4.clearCount > 0
        || data.stages.stage5.clearCount > 0;
    }
  }
  if (Array.isArray(r.customStages)) {
    const seen = new Set<number>();
    for (const item of r.customStages) {
      const row = sanitizeCustomStage(item);
      if (row && !seen.has(row.id)) {
        seen.add(row.id);
        data.customStages.push(row);
      }
    }
    data.customStages.sort((a, b) => a.id - b.id);
  }
  const maxId = data.customStages.reduce((m, s) => Math.max(m, s.id), 0);
  data.nextCustomId = Math.max(maxId + 1, nonNegInt(r.nextCustomId, 1));
  return data;
}

let cache: StoredData | null = null;

function load(): StoredData {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cache = raw ? sanitize(JSON.parse(raw) as unknown) : defaultData();
  } catch {
    cache = defaultData();
  }
  return cache;
}

function persist() {
  if (!cache) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Storage refused (private browsing / quota): keep the in-memory
    // state so the session still works; it just won't survive a reload.
  }
}

/**
 * Which preset stages are playable. Normally a stage unlocks when the
 * previous one is cleared, and any stage with its own clear record (or a
 * later stage's) stays unlocked. The castle stage (stage4) is special:
 * it used to be stage3, unlocked by clearing stage2, before the karakuri
 * stage was inserted in front of it, so migrated players keep it via
 * castleGrandfathered even before clearing the new stage3. Same rules
 * as the Space server actions.
 */
function unlockedSet(data: StoredData): Set<StageId> {
  const cleared = (id: StageId) => data.stages[id].clearCount > 0;
  const out = new Set<StageId>(["stage1"]);
  if (cleared("stage1") || cleared("stage2") || cleared("stage3") || cleared("stage4") || cleared("stage5"))
    out.add("stage2");
  if (cleared("stage2") || cleared("stage3") || cleared("stage4") || cleared("stage5"))
    out.add("stage3");
  if (cleared("stage3") || cleared("stage4") || cleared("stage5") || data.castleGrandfathered)
    out.add("stage4");
  if (cleared("stage4") || cleared("stage5")) out.add("stage5");
  return out;
}

/** Highest unlocked stage number (1-5), kept for display compatibility. */
function unlockedFrom(data: StoredData): number {
  const set = unlockedSet(data);
  let highest = 1;
  STAGE_IDS.forEach((id, i) => { if (set.has(id)) highest = i + 1; });
  return highest;
}

function toState(data: StoredData): GameState {
  return {
    bestTimeMs: data.stages.stage1.bestTimeMs,
    bestKills: data.stages.stage1.bestKills,
    clearCount: data.stages.stage1.clearCount,
    volume: data.volume,
    bgmVolume: data.bgmVolume,
    koban: data.koban,
    muted: data.muted,
    graphicsMode: data.graphicsMode,
    stages: data.stages,
    unlockedStage: unlockedFrom(data),
    unlockedStages: STAGE_IDS.filter((id) => unlockedSet(data).has(id)),
  };
}

function checkClearArgs(timeMs: number, kills: number) {
  if (!Number.isInteger(timeMs) || timeMs <= 0 || timeMs > 3600_000) {
    throw new Error("タイムの記録が不正です");
  }
  if (!Number.isInteger(kills) || kills < 0 || kills > 999) {
    throw new Error("撃破数の記録が不正です");
  }
}

function applyClear(rec: StageRecord, timeMs: number, kills: number): boolean {
  const isBestTime = rec.bestTimeMs === null || timeMs < rec.bestTimeMs;
  if (isBestTime) rec.bestTimeMs = timeMs;
  rec.bestKills = Math.max(rec.bestKills, kills);
  rec.clearCount += 1;
  return isBestTime;
}

function checkCustomInput(input: CustomInput): CustomInput {
  const name = input.name.trim();
  if (!name) throw new Error("ステージ名を入力してください");
  if (name.length > 40) throw new Error("ステージ名は40文字以内にしてください");
  if (!THEMES.includes(input.theme)) throw new Error("背景テーマが不正です");
  if (!Number.isInteger(input.widthTiles)
    || input.widthTiles < MIN_MAP_WIDTH_TILES
    || input.widthTiles > MAX_MAP_WIDTH_TILES) {
    throw new Error("マップ幅が不正です");
  }
  if (cellCount(input.cells) > MAX_CELLS) {
    throw new Error("配置できるマスの上限を超えています");
  }
  return { ...input, name, cells: sanitizeCells(input.cells) };
}

export const api = {
  async getState(_args: Record<string, never>): Promise<GameState> {
    return toState(load());
  },

  async saveClear(args: {
    stageId: StageId; timeMs: number; kills: number;
  }): Promise<GameState & { isBestTime: boolean }> {
    checkClearArgs(args.timeMs, args.kills);
    const data = load();
    if (!unlockedSet(data).has(args.stageId)) {
      throw new Error("このステージはまだ開放されていません");
    }
    const isBestTime = applyClear(data.stages[args.stageId], args.timeMs, args.kills);
    persist();
    return { ...toState(data), isBestTime };
  },

  async saveKoban(args: { koban: number }): Promise<{ koban: number }> {
    if (!Number.isInteger(args.koban) || args.koban < 0 || args.koban > 99999) {
      throw new Error("小判の数が不正です");
    }
    const data = load();
    data.koban = args.koban;
    persist();
    return { koban: args.koban };
  },

  async saveGraphicsMode(args: {
    graphicsMode: "sprite" | "canvas";
  }): Promise<GameState> {
    const data = load();
    data.graphicsMode = args.graphicsMode;
    persist();
    return toState(data);
  },

  async saveSettings(args: {
    volume: number; bgmVolume?: number; muted: boolean;
  }): Promise<GameState> {
    const data = load();
    data.volume = clamp01(args.volume, data.volume);
    if (args.bgmVolume !== undefined) {
      data.bgmVolume = clamp01(args.bgmVolume, data.bgmVolume);
    }
    data.muted = args.muted;
    persist();
    return toState(data);
  },

  async listCustomStages(
    _args: Record<string, never>,
  ): Promise<{ stages: CustomStageRow[] }> {
    return { stages: load().customStages };
  },

  async createCustomStage(input: CustomInput): Promise<{ stage: CustomStageRow }> {
    const data = load();
    const checked = checkCustomInput(input);
    const stage: CustomStageRow = {
      id: data.nextCustomId,
      ...checked,
      bestTimeMs: null,
      bestKills: 0,
      clearCount: 0,
      updatedAt: Date.now(),
    };
    data.nextCustomId += 1;
    data.customStages.push(stage);
    persist();
    return { stage };
  },

  async updateCustomStage(
    args: { id: number } & CustomInput,
  ): Promise<{ stage: CustomStageRow }> {
    const data = load();
    const checked = checkCustomInput(args);
    const stage = data.customStages.find((s) => s.id === args.id);
    if (!stage) throw new Error("対象のカスタムステージが見つかりません");
    stage.name = checked.name;
    stage.theme = checked.theme;
    stage.widthTiles = checked.widthTiles;
    stage.cells = checked.cells;
    stage.updatedAt = Date.now();
    persist();
    return { stage };
  },

  async deleteCustomStage(args: { id: number }): Promise<{ ok: boolean }> {
    const data = load();
    data.customStages = data.customStages.filter((s) => s.id !== args.id);
    persist();
    return { ok: true };
  },

  async saveCustomClear(args: {
    id: number; timeMs: number; kills: number;
  }): Promise<{ stage: CustomStageRow; isBestTime: boolean }> {
    checkClearArgs(args.timeMs, args.kills);
    const data = load();
    const stage = data.customStages.find((s) => s.id === args.id);
    if (!stage) throw new Error("対象のカスタムステージが見つかりません");
    const isBestTime = applyClear(stage, args.timeMs, args.kills);
    stage.updatedAt = Date.now();
    persist();
    return { stage, isBestTime };
  },
};
