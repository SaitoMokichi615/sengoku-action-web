// Admin-editor draft storage for the standalone edition.
//
// This module (and AdminEditor.tsx) is part of the repository source,
// but the default build -- the one committed for GitHub Pages --
// defines __SENGOKU_ADMIN__ as false, and App gates every reference
// to the admin editor behind that flag, so the bundler eliminates
// this module from assets/game.js entirely: the Pages build contains
// no admin code, no draft storage and no entry UI. Preset-stage
// editing happens in the Muse Space, where a saved draft becomes
// the played stage immediately (server-side, owner-only writes).
//
// `bun run build:admin` produces a local admin-enabled build; only
// then does this code run, keeping drafts in localStorage under a
// separate key so the game save (sengoku-action-web-state-v1) is
// untouched. A saved draft here also becomes the played stage
// immediately, mirroring the Space behaviour; discarding it restores
// the shipped layout / boss numbers.

import {
  KNOWN_THEMES, MAX_CELL_COUNT, cellCount, sanitizeCells,
  type StageId,
} from "./api";
import {
  MAX_MAP_WIDTH_TILES, MIN_MAP_WIDTH_TILES,
  type LayerCells, type Theme,
} from "./stages";
import type { BossKind } from "./bossParams";

export interface PresetDraftRow {
  stageId: StageId;
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: LayerCells;
  updatedAt: number;
}

export interface BossDraftRow {
  kind: BossKind;
  params: Record<string, number>;
  updatedAt: number;
}

export interface DraftsResponse {
  stages: PresetDraftRow[];
  bosses: BossDraftRow[];
  /** Standalone admin build: the local user may save/discard. */
  isOwner: boolean;
}

interface StoredDrafts {
  stages: PresetDraftRow[];
  bosses: BossDraftRow[];
}

const STORAGE_KEY = "sengoku-action-web-admin-drafts-v1";
const STAGE_IDS: StageId[] = ["stage1", "stage2", "stage3", "stage4", "stage5"];
const BOSS_KINDS: BossKind[] = ["hanzo", "daimyo"];
const PARAM_KEY_RE = /^[a-zA-Z][a-zA-Z0-9]{0,40}$/;

function sanitizeParams(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (PARAM_KEY_RE.test(k) && typeof v === "number" && Number.isFinite(v)
      && v >= -10000 && v <= 10000 && Object.keys(out).length < 80) {
      out[k] = v;
    }
  }
  return out;
}

function sanitizeStageDraft(raw: unknown): PresetDraftRow | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.stageId !== "string"
    || !(STAGE_IDS as string[]).includes(r.stageId)) return null;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 60) : "";
  if (!name) return null;
  return {
    stageId: r.stageId as StageId,
    name,
    theme: (typeof r.theme === "string" && KNOWN_THEMES.includes(r.theme)
      ? r.theme
      : "town") as Theme,
    widthTiles: Math.min(
      MAX_MAP_WIDTH_TILES,
      Math.max(MIN_MAP_WIDTH_TILES,
        typeof r.widthTiles === "number" && Number.isFinite(r.widthTiles)
          ? Math.trunc(r.widthTiles)
          : 72),
    ),
    cells: sanitizeCells(r.cells),
    updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt)
      ? Math.max(0, Math.trunc(r.updatedAt))
      : 0,
  };
}

function sanitizeBossDraft(raw: unknown): BossDraftRow | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== "string"
    || !(BOSS_KINDS as string[]).includes(r.kind)) return null;
  return {
    kind: r.kind as BossKind,
    params: sanitizeParams(r.params),
    updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt)
      ? Math.max(0, Math.trunc(r.updatedAt))
      : 0,
  };
}

let cache: StoredDrafts | null = null;

function load(): StoredDrafts {
  if (cache) return cache;
  cache = { stages: [], bosses: [] };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (Array.isArray(parsed.stages)) {
        const seen = new Set<string>();
        for (const item of parsed.stages) {
          const row = sanitizeStageDraft(item);
          if (row && !seen.has(row.stageId)) {
            seen.add(row.stageId);
            cache.stages.push(row);
          }
        }
      }
      if (Array.isArray(parsed.bosses)) {
        const seen = new Set<string>();
        for (const item of parsed.bosses) {
          const row = sanitizeBossDraft(item);
          if (row && !seen.has(row.kind)) {
            seen.add(row.kind);
            cache.bosses.push(row);
          }
        }
      }
    }
  } catch {
    // Corrupted entry: start from no drafts (shipped presets).
  }
  return cache;
}

function persist() {
  if (!cache) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Storage refused: keep the in-memory drafts for the session.
  }
}

function toResponse(data: StoredDrafts): DraftsResponse {
  return { stages: data.stages, bosses: data.bosses, isOwner: true };
}

interface StageDraftInput {
  stageId: StageId;
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: LayerCells;
}

function checkStageInput(input: StageDraftInput): StageDraftInput {
  const name = input.name.trim();
  if (!name) throw new Error("ステージ名を入力してください");
  if (name.length > 60) throw new Error("ステージ名は60文字以内にしてください");
  if (!KNOWN_THEMES.includes(input.theme)) throw new Error("背景テーマが不正です");
  if (!Number.isInteger(input.widthTiles)
    || input.widthTiles < MIN_MAP_WIDTH_TILES
    || input.widthTiles > MAX_MAP_WIDTH_TILES) {
    throw new Error("マップ幅が不正です");
  }
  if (cellCount(input.cells) > MAX_CELL_COUNT) {
    throw new Error("配置できるマスの上限を超えています");
  }
  return { ...input, name, cells: sanitizeCells(input.cells) };
}

export const adminApi = {
  async getPresetDrafts(
    _args: Record<string, never>,
  ): Promise<DraftsResponse> {
    return toResponse(load());
  },

  async savePresetDraft(input: StageDraftInput): Promise<DraftsResponse> {
    const checked = checkStageInput(input);
    const data = load();
    const row: PresetDraftRow = { ...checked, updatedAt: Date.now() };
    data.stages = [
      ...data.stages.filter((s) => s.stageId !== row.stageId),
      row,
    ];
    persist();
    return toResponse(data);
  },

  async deletePresetDraft(args: { stageId: StageId }): Promise<DraftsResponse> {
    const data = load();
    data.stages = data.stages.filter((s) => s.stageId !== args.stageId);
    persist();
    return toResponse(data);
  },

  async saveBossDraft(args: {
    kind: BossKind; params: Record<string, number>;
  }): Promise<DraftsResponse> {
    const data = load();
    const row: BossDraftRow = {
      kind: args.kind,
      params: sanitizeParams(args.params),
      updatedAt: Date.now(),
    };
    data.bosses = [...data.bosses.filter((b) => b.kind !== row.kind), row];
    persist();
    return toResponse(data);
  },

  async deleteBossDraft(args: { kind: BossKind }): Promise<DraftsResponse> {
    const data = load();
    data.bosses = data.bosses.filter((b) => b.kind !== args.kind);
    persist();
    return toResponse(data);
  },

  async replacePresetDrafts(args: {
    stages: StageDraftInput[];
    bosses: { kind: BossKind; params: Record<string, number> }[];
  }): Promise<DraftsResponse> {
    const now = Date.now();
    const data: StoredDrafts = {
      stages: args.stages.slice(0, 5).map((s) => ({
        ...checkStageInput(s), updatedAt: now,
      })),
      bosses: args.bosses.slice(0, 2).map((b) => ({
        kind: b.kind, params: sanitizeParams(b.params), updatedAt: now,
      })),
    };
    cache = data;
    persist();
    return toResponse(data);
  },
};
