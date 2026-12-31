// Boss numeric parameters for the preset-stage admin editor.
// Defaults mirror the hardcoded values that used to live in game.ts
// and ARE the shipped behaviour when no boss draft is saved. A saved
// boss draft (or a draft test play) passes edited values via
// StageDef.bossParams and game.ts reads them through its bp() helper.
import { TILE, type PresetStageId } from "./stages";

export type BossKind = "hanzo" | "daimyo";
export type BossParams = Record<string, number>;

export interface BossField {
  key: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  hint?: string;
}

const common = (): BossField[] => [
  { key: "hp", label: "HP", group: "基本", min: 1, max: 300, step: 1, unit: "" },
  { key: "poiseLimit", label: "体勢閾値（蓄積ダメージ）", group: "基本", min: 1, max: 80, step: 1, unit: "", hint: "この蓄積ダメージで体勢を崩して怯みます" },
  { key: "stunSeconds", label: "体勢崩れの怯み時間", group: "基本", min: 0, max: 4, step: 0.05, unit: "秒" },
  { key: "phase2HpPercent", label: "本気（第2形態）になるHP割合", group: "基本", min: 1, max: 99, step: 1, unit: "%" },
  { key: "phase2SpeedMultiplier", label: "本気時の速度倍率", group: "基本", min: 0.5, max: 3, step: 0.05, unit: "倍" },
  { key: "introSeconds", label: "登場演出の時間", group: "基本", min: 0, max: 5, step: 0.1, unit: "秒" },
  { key: "chaseSpeed", label: "追跡速度", group: "基本", min: 0, max: 600, step: 1, unit: "px/秒" },
  { key: "spawnTileX", label: "出現位置（横マス）", group: "配置", min: 0, max: 200, step: 0.1, unit: "マス", hint: "アリーナの範囲内に置いてください" },
  { key: "arenaLeftTile", label: "アリーナ左端（横マス）", group: "配置", min: 0, max: 200, step: 0.1, unit: "マス", hint: "入ると門が閉まる範囲の左端" },
  { key: "arenaRightTile", label: "アリーナ右端（横マス）", group: "配置", min: 0, max: 200, step: 0.1, unit: "マス", hint: "ゴール門より左に置いてください" },
];

export const BOSS_FIELDS: Record<BossKind, BossField[]> = {
  hanzo: [
    ...common(),
    { key: "comboCount", label: "近接コンボ回数", group: "近接（鎌）", min: 1, max: 8, step: 1, unit: "回" },
    { key: "comboCountPhase2", label: "近接コンボ回数（本気時）", group: "近接（鎌）", min: 1, max: 8, step: 1, unit: "回" },
    { key: "comboWindup", label: "近接の予兆", group: "近接（鎌）", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupPhase2", label: "近接の予兆（本気時）", group: "近接（鎌）", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupNext", label: "2段目以降の予兆", group: "近接（鎌）", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupNextPhase2", label: "2段目以降の予兆（本気時）", group: "近接（鎌）", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboRecover", label: "近接後の硬直", group: "近接（鎌）", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "comboRecoverPhase2", label: "近接後の硬直（本気時）", group: "近接（鎌）", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "chainWindup", label: "鎖鎌の予兆", group: "鎖鎌", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "chainWindupPhase2", label: "鎖鎌の予兆（本気時）", group: "鎖鎌", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "chainSpeed", label: "鎖鎌の速度", group: "鎖鎌", min: 100, max: 2000, step: 10, unit: "px/秒" },
    { key: "chainRecover", label: "鎖鎌後の硬直", group: "鎖鎌", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "chainRecoverPhase2", label: "鎖鎌後の硬直（本気時）", group: "鎖鎌", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "chainReturnRecover", label: "鎖鎌が戻った後の硬直", group: "鎖鎌", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "chainReturnRecoverPhase2", label: "鎖鎌が戻った後の硬直（本気時）", group: "鎖鎌", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "fireWindup", label: "火遁の予兆", group: "火遁の術", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "fireWindupPhase2", label: "火遁の予兆（本気時）", group: "火遁の術", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "fireCount", label: "火球の数", group: "火遁の術", min: 1, max: 20, step: 1, unit: "個" },
    { key: "fireCountPhase2", label: "火球の数（本気時）", group: "火遁の術", min: 1, max: 20, step: 1, unit: "個" },
    { key: "fireSpacing", label: "火球の間隔", group: "火遁の術", min: 20, max: 300, step: 1, unit: "px" },
    { key: "fireRecover", label: "火遁後の硬直", group: "火遁の術", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "fireRecoverPhase2", label: "火遁後の硬直（本気時）", group: "火遁の術", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "leapWindup", label: "跳躍の予兆", group: "跳躍クナイ散布", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "leapWindupPhase2", label: "跳躍の予兆（本気時）", group: "跳躍クナイ散布", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "leapSpeedX", label: "跳躍の横速度", group: "跳躍クナイ散布", min: 0, max: 900, step: 5, unit: "px/秒" },
    { key: "leapSpeedXPhase2", label: "跳躍の横速度（本気時）", group: "跳躍クナイ散布", min: 0, max: 900, step: 5, unit: "px/秒" },
    { key: "leapSpeedY", label: "跳躍の縦速度（初速）", group: "跳躍クナイ散布", min: 100, max: 1600, step: 5, unit: "px/秒" },
    { key: "kunaiCount", label: "クナイの数", group: "跳躍クナイ散布", min: 1, max: 20, step: 1, unit: "本" },
    { key: "kunaiCountPhase2", label: "クナイの数（本気時）", group: "跳躍クナイ散布", min: 1, max: 20, step: 1, unit: "本" },
    { key: "kunaiSpeed", label: "クナイの速度", group: "跳躍クナイ散布", min: 100, max: 1500, step: 5, unit: "px/秒" },
    { key: "leapRecover", label: "着地後の硬直", group: "跳躍クナイ散布", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "leapRecoverPhase2", label: "着地後の硬直（本気時）", group: "跳躍クナイ散布", min: 0, max: 3, step: 0.01, unit: "秒" },
  ],
  daimyo: [
    ...common(),
    { key: "comboCount", label: "近接コンボ回数（基本）", group: "連続斬り", min: 1, max: 8, step: 1, unit: "回", hint: "実際は基本〜基本+1回で交互になります" },
    { key: "comboCountPhase2", label: "近接コンボ回数（本気時）", group: "連続斬り", min: 1, max: 8, step: 1, unit: "回" },
    { key: "comboWindup", label: "斬撃の予兆", group: "連続斬り", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupPhase2", label: "斬撃の予兆（本気時）", group: "連続斬り", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupNext", label: "2段目以降の予兆", group: "連続斬り", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboWindupNextPhase2", label: "2段目以降の予兆（本気時）", group: "連続斬り", min: 0, max: 2, step: 0.01, unit: "秒" },
    { key: "comboRecover", label: "連続斬り後の硬直", group: "連続斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "comboRecoverPhase2", label: "連続斬り後の硬直（本気時）", group: "連続斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "dashWindup", label: "突進斬りの予兆", group: "突進斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "dashWindupPhase2", label: "突進斬りの予兆（本気時）", group: "突進斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "dashSpeed", label: "突進速度", group: "突進斬り", min: 100, max: 2000, step: 10, unit: "px/秒" },
    { key: "dashDistance", label: "突進距離", group: "突進斬り", min: 50, max: 2000, step: 10, unit: "px" },
    { key: "dashRecover", label: "突進後の硬直", group: "突進斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "dashRecoverPhase2", label: "突進後の硬直（本気時）", group: "突進斬り", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "rainWindup", label: "矢の雨の予兆", group: "矢の雨", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "rainWindupPhase2", label: "矢の雨の予兆（本気時）", group: "矢の雨", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "rainCount", label: "矢の本数", group: "矢の雨", min: 1, max: 25, step: 1, unit: "本" },
    { key: "rainCountPhase2", label: "矢の本数（本気時）", group: "矢の雨", min: 1, max: 25, step: 1, unit: "本" },
    { key: "rainSpacing", label: "矢の間隔", group: "矢の雨", min: 20, max: 300, step: 1, unit: "px" },
    { key: "rainRecover", label: "矢の雨後の硬直", group: "矢の雨", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "rainRecoverPhase2", label: "矢の雨後の硬直（本気時）", group: "矢の雨", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "summon1HpPercent", label: "足軽召喚1回目のHP割合", group: "足軽召喚", min: 1, max: 99, step: 1, unit: "%" },
    { key: "summon2HpPercent", label: "足軽召喚2回目のHP割合", group: "足軽召喚", min: 1, max: 99, step: 1, unit: "%" },
    { key: "summonWindup", label: "召喚の予兆", group: "足軽召喚", min: 0, max: 3, step: 0.01, unit: "秒" },
    { key: "summonRecover", label: "召喚後の硬直", group: "足軽召喚", min: 0, max: 3, step: 0.01, unit: "秒" },
  ],
};

export const BOSS_DEFAULTS: Record<BossKind, BossParams> = {
  hanzo: {
    hp: 52, poiseLimit: 12, stunSeconds: 1.15, phase2HpPercent: 50,
    phase2SpeedMultiplier: 1.3, introSeconds: 1.9, chaseSpeed: 208,
    spawnTileX: 105, arenaLeftTile: 91, arenaRightTile: 112,
    comboCount: 2, comboCountPhase2: 3, comboWindup: 0.38, comboWindupPhase2: 0.3,
    comboWindupNext: 0.34, comboWindupNextPhase2: 0.26,
    comboRecover: 0.68, comboRecoverPhase2: 0.5,
    chainWindup: 0.58, chainWindupPhase2: 0.46, chainSpeed: 830,
    chainRecover: 0.6, chainRecoverPhase2: 0.45,
    chainReturnRecover: 0.68, chainReturnRecoverPhase2: 0.5,
    fireWindup: 0.85, fireWindupPhase2: 0.68, fireCount: 5, fireCountPhase2: 7,
    fireSpacing: 92, fireRecover: 0.95, fireRecoverPhase2: 0.75,
    leapWindup: 0.44, leapWindupPhase2: 0.34, leapSpeedX: 340, leapSpeedXPhase2: 385,
    leapSpeedY: 905, kunaiCount: 5, kunaiCountPhase2: 7, kunaiSpeed: 565,
    leapRecover: 0.64, leapRecoverPhase2: 0.48,
  },
  daimyo: {
    hp: 64, poiseLimit: 14, stunSeconds: 1.25, phase2HpPercent: 50,
    phase2SpeedMultiplier: 1.3, introSeconds: 1.9, chaseSpeed: 168,
    spawnTileX: 52, arenaLeftTile: 33.6, arenaRightTile: 59.4,
    comboCount: 2, comboCountPhase2: 3, comboWindup: 0.44, comboWindupPhase2: 0.34,
    comboWindupNext: 0.4, comboWindupNextPhase2: 0.3,
    comboRecover: 0.85, comboRecoverPhase2: 0.62,
    dashWindup: 0.72, dashWindupPhase2: 0.55, dashSpeed: 800, dashDistance: 660,
    dashRecover: 0.95, dashRecoverPhase2: 0.7,
    rainWindup: 0.95, rainWindupPhase2: 0.75, rainCount: 7, rainCountPhase2: 9,
    rainSpacing: 82, rainRecover: 1.05, rainRecoverPhase2: 0.8,
    summon1HpPercent: 50, summon2HpPercent: 25, summonWindup: 0.95, summonRecover: 0.7,
  },
};

export const BOSS_META: Record<BossKind, { name: string; stageId: PresetStageId; stageLabel: string }> = {
  hanzo: { name: "半蔵", stageId: "stage3", stageLabel: "ステージ3 からくり屋敷" },
  daimyo: { name: "大名・鬼武蔵", stageId: "stage5", stageLabel: "ステージ5 天守閣・大名戦" },
};

/** Merge a saved draft over the defaults, keeping only known fields. */
export function effectiveBossParams(kind: BossKind, draft?: BossParams | null): BossParams {
  const out = { ...BOSS_DEFAULTS[kind] };
  if (draft) {
    for (const f of BOSS_FIELDS[kind]) {
      const v = draft[f.key];
      if (typeof v === "number" && Number.isFinite(v)) out[f.key] = v;
    }
  }
  return out;
}

export function bossChangedKeys(kind: BossKind, params: BossParams): string[] {
  return BOSS_FIELDS[kind]
    .filter((f) => params[f.key] !== BOSS_DEFAULTS[kind][f.key])
    .map((f) => f.key);
}

export function bossPlacementWarnings(kind: BossKind, params: BossParams, widthTiles: number, goalTileX: number): string[] {
  const warnings: string[] = [];
  const left = params.arenaLeftTile ?? 0;
  const right = params.arenaRightTile ?? 0;
  const spawn = params.spawnTileX ?? 0;
  if (left >= right) warnings.push("アリーナ左端が右端より右です。門が閉まると詰む可能性があります");
  if (spawn < left || spawn > right) warnings.push("ボスの出現位置がアリーナの外です");
  if (right >= goalTileX) warnings.push("アリーナ右端がゴール門に重なっています。ボス撃破後も門へ入れない可能性があります");
  if (right > widthTiles) warnings.push("アリーナ右端がマップ幅の外です");
  if (right - left < 8) warnings.push("アリーナが狭すぎます（8マス未満）。突進や跳躍が成立しにくくなります");
  if (kind === "daimyo" && (params.summon2HpPercent ?? 0) >= (params.summon1HpPercent ?? 0))
    warnings.push("足軽召喚2回目のHP割合は1回目より小さくしてください");
  return warnings;
}

export const tileToPx = (tiles: number) => tiles * TILE;
