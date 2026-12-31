import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  ENEMY_CELL_KINDS, GRID_ROWS, MAX_MAP_WIDTH_TILES, MIN_MAP_WIDTH_TILES,
  POP_SPIKE_DEFAULT_LENGTH_TILES, POP_SPIKE_DEFAULT_PERIOD_SEC,
  POP_SPIKE_KINDS, POP_SPIKE_MAX_LENGTH_TILES, POP_SPIKE_MAX_PERIOD_SEC,
  POP_SPIKE_MIN_LENGTH_TILES, POP_SPIKE_MIN_PERIOD_SEC,
  SLOPE_CELLS, TILE, cellKey, emptyLayers, findSlopeCovering, layerOfKind,
  normalizeLayers, normalizeSpikeSetting, slopeConflictCells,
  slopePlacementConflict, validateCustomStage,
  type CellKind, type CustomStageData, type LayerCells, type LayerId,
  type SpikeSetting, type Theme,
} from "./stages";
import {
  drawDropSpikeCanvas, drawItemCanvas, drawPopSpikeCanvas, drawTrapCrateOverlay,
} from "./canvasArt";

export interface EditorInitial extends CustomStageData {
  id?: number;
}

interface EditorProps {
  initial: EditorInitial;
  onBack: () => void;
  onTestPlay: (data: CustomStageData, savedId?: number) => void;
  /** Admin-editor (preset draft) mode: custom title / banner / save. */
  title?: string;
  banner?: string;
  saveLabel?: string;
  savedMessage?: string;
  onSave?: (data: CustomStageData) => Promise<void>;
  extraWarnings?: (data: CustomStageData) => string[];
}

type Tool = CellKind | "erase" | "pan" | "select";
const isSpikeTool = (t: Tool): boolean =>
  (POP_SPIKE_KINDS as readonly string[]).includes(t);

const PALETTE: { group: string; items: { kind: Tool; label: string; color: string; glyph: string }[] }[] = [
  {
    group: "地形",
    items: [
      // Grass-bearing blocks （草地 / 草あり石垣） were retired as
      // elements; only bare dirt / stonework remain. Old saves with
      // the retired kinds convert to these on load (bareCellKind).
      { kind: "groundBare", label: "土", color: "#86613c", glyph: "土" },
      { kind: "stoneBare", label: "石垣", color: "#767d88", glyph: "垣" },
      { kind: "roof", label: "瓦屋根", color: "#3d4c63", glyph: "瓦" },
      { kind: "crate", label: "木箱", color: "#c89a5e", glyph: "箱" },
      { kind: "trapCrate", label: "罠木箱", color: "#c0392b", glyph: "罠" },
      { kind: "barrel", label: "樽", color: "#a97a42", glyph: "樽" },
      { kind: "platform", label: "足場", color: "#d9ab6d", glyph: "板" },
      { kind: "bridge", label: "吊り橋", color: "#b5854c", glyph: "橋" },
      { kind: "spikes", label: "逆茂木", color: "#96693a", glyph: "逆" },
      { kind: "water", label: "堀・水", color: "#4096d2", glyph: "水" },
    ],
  },
  {
    // Slopes: gentle (about 26.6 degrees, 2 tiles wide), 45 degrees
    // (1 tile), steep (about 63.4 degrees, 2 tiles tall), each rising
    // to the right or left, in bare dirt and stone. The placed
    // cell is the top-left of the footprint; see the help text below
    // the grid for how the ends connect to flat ground.
    group: "坂",
    items: [
      { kind: "slopeGroundGentleR", label: "土緩坂↗", color: "#9a7448", glyph: "緩↗" },
      { kind: "slopeGroundGentleL", label: "土緩坂↖", color: "#9a7448", glyph: "緩↖" },
      { kind: "slopeGround45R", label: "土45坂↗", color: "#86613c", glyph: "45↗" },
      { kind: "slopeGround45L", label: "土45坂↖", color: "#86613c", glyph: "45↖" },
      { kind: "slopeGroundSteepR", label: "土急坂↗", color: "#6d4e30", glyph: "急↗" },
      { kind: "slopeGroundSteepL", label: "土急坂↖", color: "#6d4e30", glyph: "急↖" },
      { kind: "slopeStoneGentleR", label: "石緩坂↗", color: "#9aa0a8", glyph: "緩↗" },
      { kind: "slopeStoneGentleL", label: "石緩坂↖", color: "#9aa0a8", glyph: "緩↖" },
      { kind: "slopeStone45R", label: "石45坂↗", color: "#767d88", glyph: "45↗" },
      { kind: "slopeStone45L", label: "石45坂↖", color: "#767d88", glyph: "45↖" },
      { kind: "slopeStoneSteepR", label: "石急坂↗", color: "#5d646e", glyph: "急↗" },
      { kind: "slopeStoneSteepL", label: "石急坂↖", color: "#5d646e", glyph: "急↖" },
    ],
  },
  {
    group: "仕掛け",
    items: [
      { kind: "falling", label: "落ちる床", color: "#b39a6d", glyph: "落" },
      { kind: "movingH", label: "動く床・横", color: "#8a6a42", glyph: "↔" },
      { kind: "movingV", label: "動く床・縦", color: "#8a6a42", glyph: "↕" },
      { kind: "dropSpike", label: "落下とげ", color: "#5a6068", glyph: "▼" },
      { kind: "spikeUp", label: "出現棘・上", color: "#6d747c", glyph: "▲" },
      { kind: "spikeDown", label: "出現棘・下", color: "#6d747c", glyph: "▽" },
      { kind: "spikeLeft", label: "出現棘・左", color: "#6d747c", glyph: "◀" },
      { kind: "spikeRight", label: "出現棘・右", color: "#6d747c", glyph: "▶" },
    ],
  },
  {
    group: "飾り",
    items: [
      { kind: "wall", label: "白壁・背景", color: "#b8ab8a", glyph: "壁" },
      { kind: "fence", label: "柵", color: "#c89a5e", glyph: "柵" },
      { kind: "bamboo", label: "竹", color: "#4c9a52", glyph: "竹" },
      { kind: "pine", label: "松", color: "#2f5d3a", glyph: "松" },
      { kind: "sakura", label: "桜", color: "#f2a9c4", glyph: "桜" },
      { kind: "torch", label: "松明", color: "#e67e22", glyph: "火" },
      { kind: "flag", label: "旗", color: "#c0392b", glyph: "旗" },
      { kind: "andon", label: "行灯", color: "#e8b34c", glyph: "灯" },
      { kind: "kakejiku", label: "掛け軸", color: "#2c4470", glyph: "軸" },
      { kind: "yoroi", label: "甲冑飾り", color: "#8c2f39", glyph: "鎧" },
      { kind: "gear", label: "歯車", color: "#8a6a42", glyph: "歯" },
      { kind: "nobori", label: "のぼり旗", color: "#24406b", glyph: "幟" },
      { kind: "jinmaku", label: "陣幕", color: "#344a6e", glyph: "幕" },
      { kind: "bonfire", label: "焚き火", color: "#d35400", glyph: "焚" },
      { kind: "lantern", label: "石灯籠", color: "#8d9299", glyph: "籠" },
      { kind: "chest", label: "宝箱", color: "#7d4a21", glyph: "宝" },
      { kind: "yagura", label: "櫓", color: "#5d6d8a", glyph: "櫓" },
      { kind: "shokudai", label: "燭台", color: "#b8860b", glyph: "燭" },
      { kind: "katanakake", label: "刀掛け", color: "#4c3319", glyph: "刀" },
      { kind: "byobu", label: "屏風", color: "#c9a227", glyph: "屏" },
      { kind: "bundai", label: "文台", color: "#6d4a26", glyph: "文" },
      { kind: "bonsai", label: "盆栽", color: "#3c7350", glyph: "盆" },
      { kind: "chaki", label: "茶器", color: "#7a8b6f", glyph: "茶" },
      { kind: "hibachi", label: "火鉢", color: "#96402c", glyph: "鉢" },
      { kind: "fusuma", label: "襖", color: "#a8b89a", glyph: "襖" },
    ],
  },
  {
    group: "敵",
    items: [
      { kind: "ashigaru", label: "足軽", color: "#7a6248", glyph: "足" },
      { kind: "spear", label: "槍足軽", color: "#33548a", glyph: "槍" },
      { kind: "bow", label: "弓足軽", color: "#3c7350", glyph: "弓" },
      { kind: "katanaElite", label: "上位刀足軽", color: "#6e3b2a", glyph: "刀上" },
      { kind: "spearElite", label: "上位槍足軽", color: "#1f3a5f", glyph: "槍上" },
      { kind: "bowElite", label: "上位弓足軽", color: "#234d33", glyph: "弓上" },
      { kind: "gun", label: "鉄砲足軽", color: "#96402c", glyph: "鉄" },
      { kind: "ninja", label: "忍者", color: "#232946", glyph: "忍" },
      { kind: "kite", label: "凧忍者", color: "#c0392b", glyph: "凧" },
    ],
  },
  {
    group: "アイテム",
    items: [
      { kind: "dango", label: "だんご", color: "#e88bb0", glyph: "団" },
      { kind: "onigiri", label: "おにぎり", color: "#2e4d38", glyph: "飯" },
      { kind: "koban", label: "小判", color: "#c9930a", glyph: "判" },
    ],
  },
  {
    group: "必須・道具",
    items: [
      { kind: "start", label: "スタート", color: "#24406b", glyph: "始" },
      { kind: "goal", label: "ゴール", color: "#d4a017", glyph: "光" },
      { kind: "select", label: "棘を選択", color: "#5d6d8a", glyph: "選" },
      { kind: "erase", label: "消しゴム", color: "#e8e0c8", glyph: "消" },
      { kind: "pan", label: "スクロール", color: "#5d7f63", glyph: "↔" },
    ],
  },
];

/**
 * Which layer a palette tool belongs to, for filtering the palette to
 * the active layer: background decor, terrain + slopes + gimmicks,
 * enemies + start/goal, items. Erase / pan are layer-common (null,
 * always shown); the spike-select tool only makes sense on terrain.
 */
function toolLayer(tool: Tool): LayerId | null {
  if (tool === "erase" || tool === "pan") return null;
  if (tool === "select") return "terrain";
  return layerOfKind(tool);
}

/** First palette item of a layer (fallback tool after a layer switch). */
function firstToolForLayer(layer: LayerId): Tool {
  for (const group of PALETTE)
    for (const item of group.items)
      if (toolLayer(item.kind) === layer) return item.kind;
  return "erase";
}

const ENEMY_GLYPH: Record<string, string> = {
  ashigaru: "足", spear: "槍", bow: "弓", gun: "鉄", ninja: "忍", kite: "凧",
  katanaElite: "刀上", spearElite: "槍上", bowElite: "弓上",
};
const ENEMY_COLOR: Record<string, string> = {
  ashigaru: "#7a6248", spear: "#33548a", bow: "#3c7350", gun: "#96402c",
  ninja: "#232946", kite: "#c0392b",
  katanaElite: "#6e3b2a", spearElite: "#1f3a5f", bowElite: "#234d33",
};

function drawCell(
  ctx: CanvasRenderingContext2D, kind: CellKind, x: number, y: number, s: number,
  topExposed = true, spikeSetting?: SpikeSetting,
) {
  ctx.save();
  ctx.translate(x, y);
  const u = s / TILE;
  ctx.scale(u, u);
  const slope = SLOPE_CELLS[kind];
  if (slope) {
    // Whole footprint from the anchor cell: gentle extends 1 cell
    // right, steep 1 cell down. Dashed outline = footprint, solid
    // outline = the anchor cell that holds the placement.
    const w = slope.wTiles * 48;
    const h = slope.hTiles * 48;
    const yL = slope.dir > 0 ? slope.rise : 0;
    const yR = slope.dir > 0 ? 0 : slope.rise;
    ctx.beginPath();
    ctx.moveTo(0, yL); ctx.lineTo(w, yR); ctx.lineTo(w, h); ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = slope.material === "stone" ? "#9aa0a8" : "#86613c";
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (slope.material === "stone") {
      ctx.strokeStyle = "rgba(58,66,78,0.7)"; ctx.lineWidth = 2;
      for (let ry = 24; ry < h; ry += 24) {
        ctx.beginPath(); ctx.moveTo(0, ry); ctx.lineTo(w, ry); ctx.stroke();
      }
      for (let rx = 24; rx < w; rx += 24) {
        ctx.beginPath(); ctx.moveTo(rx, 0); ctx.lineTo(rx, h); ctx.stroke();
      }
    } else {
      ctx.fillStyle = "rgba(70,48,26,0.35)";
      for (let ry = 30; ry < h; ry += 30) ctx.fillRect(0, ry, w, 5);
    }
    if (topExposed) {
      // Bare surface strip (topsoil / dressed stone), never grass.
      ctx.fillStyle = slope.material === "stone" ? "#aeb4bc" : "#9a7448";
      ctx.beginPath();
      ctx.moveTo(0, yL); ctx.lineTo(w, yR); ctx.lineTo(w, yR + 12); ctx.lineTo(0, yL + 12);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = slope.material === "stone" ? "#d3d8de" : "#c39a63";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, yL + 1); ctx.lineTo(w, yR + 1); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(38,48,63,0.85)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, yL); ctx.lineTo(w, yR); ctx.stroke();
    // Footprint outline, kept light: a heavy dashed box plus a solid
    // anchor box used to cut across the slope surface and, next to a
    // neighbouring slope, read as scissoring triangles. The dashed
    // outline shows the occupied cells (gentle 2 wide / steep 2
    // tall); a small corner tick marks the anchor cell (the eraser
    // removes the slope from any footprint cell, so the anchor only
    // needs a hint).
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "rgba(192,57,43,0.55)";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(38,48,63,0.9)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(1, 13); ctx.lineTo(1, 1); ctx.lineTo(13, 1);
    ctx.stroke();
    ctx.restore();
    return;
  }
  switch (kind) {
    case "ground":
    case "groundBare":
      // "ground" is the retired grass kind; normalizeLayers converts
      // it to groundBare on load, this case is only a safety net.
      ctx.fillStyle = "#86613c"; ctx.fillRect(0, 0, 48, 48);
      if (topExposed) {
        ctx.fillStyle = "#9a7448"; ctx.fillRect(0, 0, 48, 11);
        ctx.fillStyle = "#c39a63"; ctx.fillRect(0, 0, 48, 4);
      }
      break;
    case "stone":
    case "stoneBare":
      ctx.fillStyle = "#9aa0a8"; ctx.fillRect(0, 0, 48, 48);
      ctx.strokeStyle = "rgba(58,66,78,0.8)"; ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 46, 22); ctx.strokeRect(1, 24, 22, 23); ctx.strokeRect(24, 24, 23, 23);
      if (topExposed) {
        ctx.fillStyle = "#aeb4bc"; ctx.fillRect(0, 0, 48, 9);
        ctx.fillStyle = "#d3d8de"; ctx.fillRect(0, 0, 48, 4);
      }
      break;
    case "roof":
      ctx.fillStyle = "#3d4c63"; ctx.fillRect(0, 4, 48, 34);
      ctx.strokeStyle = "rgba(230,238,248,0.5)"; ctx.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(i * 12, 6); ctx.lineTo(i * 12, 36); ctx.stroke();
      }
      ctx.fillStyle = "#d9dee6"; ctx.fillRect(0, 2, 48, 4);
      break;
    case "wall":
      // Plaster backdrop wall: pale, loophole, stone base, dashed outline
      // to signal "background — pass-through, no collision".
      ctx.fillStyle = "#f3ecd9"; ctx.fillRect(0, 0, 48, 48);
      ctx.fillStyle = "#9aa0a8"; ctx.fillRect(0, 36, 48, 12);
      ctx.strokeStyle = "rgba(58,66,78,0.7)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, 36); ctx.lineTo(48, 36); ctx.stroke();
      ctx.fillStyle = "#33415e";
      ctx.beginPath(); ctx.ellipse(24, 16, 5, 6.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(90,80,60,0.65)"; ctx.lineWidth = 1.6;
      ctx.strokeRect(15, 6, 18, 20);
      ctx.strokeStyle = "rgba(84,98,122,0.85)"; ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(1, 1, 46, 46);
      ctx.setLineDash([]);
      break;
    case "crate":
    case "trapCrate":
      // Full-tile crate: adjacent crates share an edge, no gap.
      ctx.fillStyle = "#c89a5e"; ctx.fillRect(0, 0, 48, 48);
      ctx.strokeStyle = "#8a5f30"; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 42, 42);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(4, 44); ctx.lineTo(44, 4); ctx.stroke();
      ctx.strokeStyle = "rgba(38,48,63,0.85)"; ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 46, 46);
      if (kind === "trapCrate") drawTrapCrateOverlay(ctx, 0, 0, 48, 48, null, 0);
      break;
    case "dropSpike":
      // Hanging stake in the placed cell (chain clipped to the cell top)
      ctx.save();
      ctx.beginPath(); ctx.rect(0, -6, 48, 60); ctx.clip();
      drawDropSpikeCanvas(ctx, 24, 4, "hanging", 0);
      ctx.restore();
      break;
    case "spikeUp": case "spikeDown": case "spikeLeft": case "spikeRight": {
      const dir = kind === "spikeUp" ? "up" : kind === "spikeDown" ? "down"
        : kind === "spikeLeft" ? "left" : "right";
      const setting = normalizeSpikeSetting(spikeSetting);
      // Fully extended preview at this spike's own length, so the
      // reach into neighbouring cells reads at a glance.
      drawPopSpikeCanvas(ctx, 0, 0, dir, 1, false, setting.lengthTiles);
      if (setting.lengthTiles !== POP_SPIKE_DEFAULT_LENGTH_TILES ||
          setting.periodSec !== POP_SPIKE_DEFAULT_PERIOD_SEC) {
        ctx.fillStyle = "rgba(20,29,51,0.85)";
        ctx.beginPath();
        ctx.roundRect(2, 34, 44, 12, 3);
        ctx.fill();
        ctx.fillStyle = "#ffd75e";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${setting.lengthTiles}マス・${setting.periodSec.toFixed(1)}秒`, 24, 40.5);
      }
      break;
    }
    case "barrel":
      ctx.fillStyle = "#b5854c";
      ctx.beginPath(); ctx.ellipse(24, 26, 16, 21, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4c4f55"; ctx.fillRect(8, 15, 32, 5); ctx.fillRect(8, 33, 32, 5);
      break;
    case "platform":
    case "bridge": {
      if (kind === "platform") {
        // X cross brace reaching the cell bottom, matching the game
        // drawing (braces end one tile below the board top), so
        // boards stacked in the editor already read as a yagura.
        ctx.strokeStyle = "#6d4a26"; ctx.lineWidth = 4; ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(8, 12); ctx.lineTo(40, 48);
        ctx.moveTo(40, 12); ctx.lineTo(8, 48);
        ctx.stroke();
        ctx.fillStyle = "#4a4238";
        ctx.beginPath(); ctx.arc(24, 30, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#d9ab6d"; ctx.fillRect(0, 2, 48, 10);
      ctx.strokeStyle = "#8a5f30"; ctx.lineWidth = 2; ctx.strokeRect(1, 3, 46, 8);
      if (kind === "bridge") {
        ctx.strokeStyle = "#a98a5c"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.quadraticCurveTo(24, 2, 48, -8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(6, -4); ctx.lineTo(6, 4); ctx.moveTo(42, -4); ctx.lineTo(42, 4); ctx.stroke();
      }
      break;
    }
    case "spikes":
      ctx.fillStyle = "#7d5527"; ctx.fillRect(0, 40, 48, 8);
      ctx.fillStyle = "#a97a42";
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 12 + 1, 42); ctx.lineTo(i * 12 + 5, 12); ctx.lineTo(i * 12 + 11, 42);
        ctx.closePath(); ctx.fill();
      }
      break;
    case "water":
      ctx.fillStyle = "rgba(64,150,210,0.9)"; ctx.fillRect(0, 6, 48, 42);
      ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(4, 14); ctx.quadraticCurveTo(14, 9, 24, 14); ctx.quadraticCurveTo(34, 19, 44, 14);
      ctx.stroke();
      break;
    case "fence":
      ctx.fillStyle = "#c89a5e";
      for (let i = 0; i < 4; i++) ctx.fillRect(3 + i * 12, 12, 8, 36);
      ctx.fillStyle = "#7d5527"; ctx.fillRect(0, 20, 48, 5); ctx.fillRect(0, 36, 48, 5);
      break;
    case "bamboo":
      for (const bx of [10, 24, 38]) {
        ctx.fillStyle = "#69b455"; ctx.fillRect(bx - 3, -14, 6, 62);
        ctx.fillStyle = "#eef6dc";
        for (let ny = -2; ny < 44; ny += 15) ctx.fillRect(bx - 3, ny, 6, 2.4);
        ctx.strokeStyle = "#4c9a52"; ctx.lineWidth = 3; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(bx, -10); ctx.quadraticCurveTo(bx + 12, -16, bx + 17, -6); ctx.stroke();
      }
      break;
    case "pine":
    case "sakura": {
      ctx.strokeStyle = "#5d4023"; ctx.lineWidth = 6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(24, 48); ctx.lineTo(24, 24); ctx.stroke();
      ctx.fillStyle = kind === "pine" ? "#2f5d3a" : "#f2a9c4";
      for (const [cx, cy, r] of [[14, 18, 13], [34, 16, 14], [24, 8, 15]] as const) {
        ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case "torch":
      ctx.strokeStyle = "#6d4a26"; ctx.lineWidth = 5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(24, 48); ctx.lineTo(24, 20); ctx.stroke();
      ctx.fillStyle = "#f5a623";
      ctx.beginPath(); ctx.ellipse(24, 12, 8, 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fde082";
      ctx.beginPath(); ctx.ellipse(24, 15, 4, 7, 0, 0, Math.PI * 2); ctx.fill();
      break;
    case "flag":
      ctx.strokeStyle = "#6d4a26"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(12, 48); ctx.lineTo(12, -6); ctx.stroke();
      ctx.fillStyle = "#c0392b";
      ctx.beginPath();
      ctx.moveTo(13, -4); ctx.lineTo(42, 2); ctx.lineTo(13, 10); ctx.closePath(); ctx.fill();
      break;
    case "jinmaku": {
      // Camp curtain on poles, wider than its cell like the game art.
      // Pole tops reach the sakura icon's canopy top (y≈-3), matching
      // the in-game heights (both ~126px above the base).
      ctx.strokeStyle = "#7a5a36"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
      for (const px of [-4, 24, 52]) {
        ctx.beginPath(); ctx.moveTo(px, 48); ctx.lineTo(px, -3); ctx.stroke();
      }
      ctx.fillStyle = "#e9e2d0"; ctx.fillRect(-6, 3, 60, 40);
      ctx.fillStyle = "#46597a";
      for (const sx of [1, 18, 35]) ctx.fillRect(sx, 3, 9, 40);
      ctx.fillStyle = "#a84a42";
      for (const cx of [-2, 14, 30, 46]) {
        ctx.beginPath(); ctx.ellipse(cx, 23, 3.8, 3.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = "rgba(38,48,63,0.8)"; ctx.lineWidth = 1.8;
      ctx.strokeRect(-6, 3, 60, 40);
      break;
    }
    case "nobori": {
      // Tall vertical banner; pole top matches the sakura / jinmaku
      // height in game (~126px above the base), muted colours.
      ctx.strokeStyle = "#7a5a36"; ctx.lineWidth = 3.6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(14, 48); ctx.lineTo(14, -3); ctx.stroke();
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(14, 1); ctx.lineTo(38, 1); ctx.stroke();
      ctx.fillStyle = "#c9a13c";
      ctx.beginPath(); ctx.ellipse(14, -3, 2.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ece5d3"; ctx.fillRect(16, 1, 21, 41);
      ctx.fillStyle = "#b04a40"; ctx.fillRect(16, 1, 21, 7);
      ctx.beginPath(); ctx.ellipse(26.5, 19, 5.4, 5.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ece5d3";
      ctx.beginPath(); ctx.ellipse(26.5, 19, 2.7, 2.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#33506f";
      ctx.fillRect(19, 31, 15, 3.4); ctx.fillRect(19, 37, 15, 3.4);
      ctx.strokeStyle = "rgba(38,48,63,0.8)"; ctx.lineWidth = 1.8;
      ctx.strokeRect(16, 1, 21, 41);
      break;
    }
    case "andon":
      // Paper lamp: glowing box on legs
      ctx.fillStyle = "#4c3319";
      ctx.fillRect(13, 40, 4, 8); ctx.fillRect(31, 40, 4, 8);
      ctx.fillStyle = "#f7dc9a"; ctx.fillRect(10, 12, 28, 29);
      ctx.strokeStyle = "#5d4023"; ctx.lineWidth = 3; ctx.strokeRect(10, 12, 28, 29);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(24, 12); ctx.lineTo(24, 41);
      ctx.moveTo(10, 26); ctx.lineTo(38, 26); ctx.stroke();
      ctx.fillStyle = "#e8a33c";
      ctx.beginPath(); ctx.ellipse(24, 27, 4, 6, 0, 0, Math.PI * 2); ctx.fill();
      break;
    case "kakejiku":
      // Hanging scroll (drawn upward from the placed cell)
      ctx.fillStyle = "#2c4470"; ctx.fillRect(13, -34, 22, 76);
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2; ctx.strokeRect(13, -34, 22, 76);
      ctx.fillStyle = "#f6efdb"; ctx.fillRect(17, -28, 14, 62);
      ctx.fillStyle = "#e8c96a";
      ctx.beginPath(); ctx.ellipse(27, -18, 4, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(52,92,62,0.92)";
      ctx.beginPath(); ctx.ellipse(23, 6, 8, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#8a5f30"; ctx.fillRect(10, 42, 28, 5);
      break;
    case "yoroi":
      // Displayed armor: crescent helmet, cuirass, skirt, box
      ctx.fillStyle = "#5d4023"; ctx.fillRect(8, 38, 32, 10);
      ctx.fillStyle = "#8c2f39";
      ctx.beginPath();
      ctx.moveTo(14, 20); ctx.lineTo(34, 20); ctx.lineTo(38, 38); ctx.lineTo(10, 38);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#24406b"; ctx.fillRect(12, 28, 24, 5);
      ctx.fillStyle = "#33363c";
      ctx.beginPath(); ctx.arc(24, 16, 10, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#e3b83c"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(24, 2, 8, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      break;
    case "falling":
      // Cracked pale planks + red warning stripe
      ctx.fillStyle = "#d8c49a"; ctx.fillRect(0, 2, 48, 13);
      ctx.strokeStyle = "rgba(90,70,40,0.9)"; ctx.lineWidth = 2;
      ctx.strokeRect(1, 3, 46, 11);
      ctx.strokeStyle = "rgba(60,42,20,0.95)"; ctx.lineWidth = 1.8; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(12, 3); ctx.lineTo(18, 8); ctx.lineTo(14, 14);
      ctx.moveTo(32, 3); ctx.lineTo(27, 9); ctx.lineTo(34, 14);
      ctx.stroke();
      ctx.fillStyle = "#c0392b";
      for (let px = 4; px < 42; px += 16) {
        ctx.beginPath();
        ctx.moveTo(px, 15); ctx.lineTo(px + 8, 15); ctx.lineTo(px + 4, 21); ctx.lineTo(px - 4, 21);
        ctx.closePath(); ctx.fill();
      }
      break;
    case "movingH":
    case "movingV": {
      // Planks on a beam with side gears + travel direction arrow
      ctx.strokeStyle = "rgba(140,110,72,0.9)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(8, 2); ctx.lineTo(8, -14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(40, 2); ctx.lineTo(40, -14); ctx.stroke();
      ctx.fillStyle = "#c89a5e"; ctx.fillRect(0, 2, 48, 11);
      ctx.strokeStyle = "rgba(90,58,28,0.9)"; ctx.lineWidth = 2;
      ctx.strokeRect(1, 3, 46, 9);
      ctx.fillStyle = "#5d4023"; ctx.fillRect(0, 13, 48, 7);
      ctx.fillStyle = "#c9a227"; ctx.fillRect(0, 2, 48, 3);
      ctx.fillStyle = "#8a6a42";
      for (const gx of [8, 40]) {
        ctx.beginPath(); ctx.arc(gx, 26, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#26303f"; ctx.lineWidth = 1.6; ctx.stroke();
      }
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 17px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(kind === "movingH" ? "↔" : "↕", 24, 38);
      break;
    }
    case "gear":
      // Wall gear (background decor)
      ctx.save();
      ctx.translate(24, 20);
      ctx.fillStyle = "#8a6a42";
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r1 = 15, r2 = 19;
        ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a + 0.18) * r2, Math.sin(a + 0.18) * r2);
        ctx.lineTo(Math.cos(a + 0.4) * r2, Math.sin(a + 0.4) * r2);
        ctx.lineTo(Math.cos(a + 0.58) * r1, Math.sin(a + 0.58) * r1);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#4c3319";
      ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    case "bonfire": case "lantern": case "chest":
    case "yagura": case "shokudai": case "katanakake": case "byobu":
    case "bundai": case "bonsai": case "chaki": case "hibachi":
    case "fusuma": {
      const glyphs: Record<string, [string, string]> = {
        bonfire: ["焚", "#d35400"],
        lantern: ["籠", "#8d9299"], chest: ["宝", "#7d4a21"],
        yagura: ["櫓", "#5d6d8a"], shokudai: ["燭", "#b8860b"],
        katanakake: ["刀", "#4c3319"], byobu: ["屏", "#c9a227"],
        bundai: ["文", "#6d4a26"], bonsai: ["盆", "#3c7350"],
        chaki: ["茶", "#7a8b6f"], hibachi: ["鉢", "#96402c"],
        fusuma: ["襖", "#a8b89a"],
      };
      const [glyph, color] = glyphs[kind] ?? ["飾", "#666"];
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(5, 8, 38, 36, 7);
      ctx.fill();
      ctx.strokeStyle = "rgba(38,48,63,0.8)"; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(glyph, 24, 27);
      break;
    }
    case "kite":
      // Diamond kite above the ninja disc
      ctx.fillStyle = "#e8e0c8";
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(24, -26); ctx.lineTo(42, -8); ctx.lineTo(24, 12); ctx.lineTo(6, -8);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#c0392b";
      ctx.beginPath();
      ctx.moveTo(24, -26); ctx.lineTo(42, -8); ctx.lineTo(24, -8);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(90,70,44,0.9)"; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(10, -6); ctx.lineTo(17, 12);
      ctx.moveTo(38, -6); ctx.lineTo(31, 12);
      ctx.stroke();
      ctx.fillStyle = ENEMY_COLOR.kite ?? "#c0392b";
      ctx.beginPath(); ctx.arc(24, 26, 15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("凧", 24, 27);
      break;
    case "dango":
    case "onigiri":
    case "koban":
      // Same drawing as in game (glow + sparkles frozen at t=0.4)
      drawItemCanvas(ctx, kind, 24, 25, 0.4);
      break;
    case "start": {
      ctx.fillStyle = "#24406b";
      ctx.beginPath(); ctx.arc(24, 22, 19, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 21px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("始", 24, 23);
      break;
    }
    case "goal": {
      // Miniature of the glowing-ground goal: light pillar rising
      // from a glowing pool on the ground, with a ゴール label.
      const pillar = ctx.createLinearGradient(0, -44, 0, 48);
      pillar.addColorStop(0, "rgba(255,232,160,0)");
      pillar.addColorStop(1, "rgba(255,205,92,0.75)");
      ctx.fillStyle = pillar;
      ctx.beginPath();
      ctx.moveTo(15, -44); ctx.lineTo(33, -44);
      ctx.lineTo(42, 48); ctx.lineTo(6, 48);
      ctx.closePath(); ctx.fill();
      ctx.save();
      ctx.translate(24, 47);
      ctx.scale(1, 0.26);
      const pool = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
      pool.addColorStop(0, "rgba(255,248,214,0.98)");
      pool.addColorStop(0.55, "rgba(255,222,130,0.85)");
      pool.addColorStop(1, "rgba(255,180,70,0)");
      ctx.fillStyle = pool;
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = "#fff3c4";
      for (const [sx, sy, r] of [[16, 18, 2.4], [31, 2, 2], [22, -18, 1.7]] as const) {
        ctx.beginPath();
        ctx.moveTo(sx, sy - r * 1.9); ctx.lineTo(sx + r * 0.55, sy - r * 0.55);
        ctx.lineTo(sx + r * 1.9, sy); ctx.lineTo(sx + r * 0.55, sy + r * 0.55);
        ctx.lineTo(sx, sy + r * 1.9); ctx.lineTo(sx - r * 0.55, sy + r * 0.55);
        ctx.lineTo(sx - r * 1.9, sy); ctx.lineTo(sx - r * 0.55, sy - r * 0.55);
        ctx.closePath(); ctx.fill();
      }
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = "rgba(90,58,10,0.9)";
      ctx.strokeText("ゴール", 24, -34);
      ctx.fillStyle = "#ffe9a8";
      ctx.fillText("ゴール", 24, -34);
      break;
    }
    default: {
      // Enemies: colored disc + kanji + little feet line
      ctx.fillStyle = ENEMY_COLOR[kind] ?? "#666";
      ctx.beginPath(); ctx.arc(24, 21, 18, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      const glyph = ENEMY_GLYPH[kind] ?? "敵";
      ctx.font = `bold ${glyph.length > 1 ? 14 : 19}px sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(glyph, 24, 22);
      if (kind.endsWith("Elite")) {
        // Plain iron helmet arc over the disc, matching the in-game art
        ctx.strokeStyle = "#3a3f47"; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.arc(24, 21, 18, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      }
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(18, 40); ctx.lineTo(15, 47); ctx.moveTo(30, 40); ctx.lineTo(33, 47);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

export function Editor({ initial, onBack, onTestPlay, title, banner, saveLabel, savedMessage, onSave, extraWarnings }: EditorProps) {
  const [savedId, setSavedId] = useState<number | undefined>(initial.id);
  const [name, setName] = useState(initial.name);
  const [theme, setTheme] = useState<Theme>(initial.theme);
  const [widthTiles, setWidthTiles] = useState(initial.widthTiles);
  const [cells, setCells] = useState<LayerCells>(() => normalizeLayers(initial.cells));
  const [activeLayer, setActiveLayer] = useState<LayerId>("terrain");
  const [tool, setTool] = useState<Tool>("groundBare");
  const [offsetX, setOffsetX] = useState(0); // world px
  const [offsetY, setOffsetY] = useState(0); // world px
  // Display zoom relative to the fit-height scale (1 = whole grid
  // height visible, the original view). "fit" shrinks the whole map
  // into the canvas for an overview. Zooming only changes the view:
  // placement, erasing and scrolling all go through the same
  // scale/offset transform, so they stay exact at any magnification.
  const [zoom, setZoom] = useState<number | "fit">(1);
  const [message, setMessage] = useState<string>("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Pop-up spike settings: the selected placed spike ("x,y") being
  // edited in the settings panel, plus the settings the next placed
  // spike will get. Defaults: 3 tiles reach, 2.4s period.
  const [selectedSpike, setSelectedSpike] = useState<string | null>(null);
  const [pendingSpike, setPendingSpike] = useState<SpikeSetting>({
    lengthTiles: POP_SPIKE_DEFAULT_LENGTH_TILES,
    periodSec: POP_SPIKE_DEFAULT_PERIOD_SEC,
  });

  // Last tool picked per layer, restored when switching back to it.
  const layerToolsRef = useRef<Partial<Record<LayerId, Tool>>>({ terrain: "groundBare" });
  // Palette shows only the active layer's items plus the common
  // tools (erase / pan); groups left empty are dropped.
  const visiblePalette = useMemo(
    () => PALETTE
      .map((group) => ({
        group: group.group,
        items: group.items.filter((item) => {
          const layer = toolLayer(item.kind);
          return layer === null || layer === activeLayer;
        }),
      }))
      .filter((group) => group.items.length > 0),
    [activeLayer],
  );
  const switchLayer = (layerId: LayerId) => {
    if (layerId === activeLayer) return;
    setActiveLayer(layerId);
    // A tool that does not belong to the new layer (common tools
    // excepted) is swapped for that layer's last-used / first item.
    const current = toolLayer(tool);
    if (current !== null && current !== layerId)
      setTool(layerToolsRef.current[layerId] ?? firstToolForLayer(layerId));
  };

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [viewSize, setViewSize] = useState({ w: 800, h: 420 });
  const painting = useRef(false);
  const panning = useRef<{
    startClientX: number; startClientY: number;
    startOffsetX: number; startOffsetY: number;
  } | null>(null);
  const lastCell = useRef<string>("");

  const queryClient = useQueryClient();
  const data: CustomStageData = useMemo(
    () => ({ name: name.trim() || "マイステージ", theme, widthTiles, cells }),
    [name, theme, widthTiles, cells],
  );
  const validation = useMemo(() => {
    const v = validateCustomStage(data);
    if (extraWarnings) v.warnings.push(...extraWarnings(data));
    return v;
  }, [data, extraWarnings]);
  const enemyCount = useMemo(
    () => Object.values(cells.enemy).filter((k) =>
      (ENEMY_CELL_KINDS as string[]).includes(k)).length,
    [cells],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (onSave) {
        await onSave(data);
        return null;
      }
      if (savedId !== undefined) {
        return api.updateCustomStage({ id: savedId, ...data });
      }
      return api.createCustomStage(data);
    },
    onSuccess: (res) => {
      if (res) setSavedId(res.stage.id);
      setDirty(false);
      setMessage(savedMessage ?? `「${res?.stage.name ?? data.name}」を保存しました`);
      queryClient.invalidateQueries({ queryKey: ["customStages"] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "保存に失敗しました"),
  });

  // Track canvas container size
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setViewSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setViewSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const mapWorldW = widthTiles * TILE;
  const mapWorldH = GRID_ROWS * TILE;
  const baseScale = viewSize.h / mapWorldH;
  const fitScale = Math.min(viewSize.w / mapWorldW, viewSize.h / mapWorldH);
  const scale = zoom === "fit" ? fitScale : baseScale * zoom;
  const effectiveZoom = baseScale > 0 ? scale / baseScale : 1;
  const viewWorldW = viewSize.w / Math.max(0.01, scale);
  const viewWorldH = viewSize.h / Math.max(0.01, scale);
  // When the view is wider/taller than the map (zoomed out / fit),
  // the map is centred, so the clamped offset goes negative.
  const clampAxis = (offset: number, viewWorld: number, mapWorld: number) =>
    viewWorld >= mapWorld
      ? (mapWorld - viewWorld) / 2
      : Math.max(0, Math.min(mapWorld - viewWorld, offset));
  const clampedOffset = clampAxis(offsetX, viewWorldW, mapWorldW);
  const clampedOffsetY = clampAxis(offsetY, viewWorldH, mapWorldH);
  const maxOffset = Math.max(0, mapWorldW - viewWorldW);

  const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3];
  /** Change zoom keeping the world point at the canvas centre fixed. */
  const changeZoom = (next: number | "fit") => {
    const nextScale = next === "fit" ? fitScale : baseScale * next;
    if (nextScale <= 0) return;
    const centreX = clampedOffset + viewWorldW / 2;
    const centreY = clampedOffsetY + viewWorldH / 2;
    setZoom(next);
    setOffsetX(centreX - viewSize.w / nextScale / 2);
    setOffsetY(centreY - viewSize.h / nextScale / 2);
  };
  const zoomIn = () => {
    const next = ZOOM_STEPS.find((s) => s > effectiveZoom + 0.01);
    if (next !== undefined) changeZoom(next);
  };
  const zoomOut = () => {
    const prev = [...ZOOM_STEPS].reverse().find((s) => s < effectiveZoom - 0.01);
    if (prev !== undefined) changeZoom(prev);
  };

  // Draw editor grid
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewSize.w * dpr);
    canvas.height = Math.round(viewSize.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, viewSize.h);
    if (theme === "field") { sky.addColorStop(0, "#a9d0ec"); sky.addColorStop(1, "#f3e2b2"); }
    else if (theme === "bamboo") { sky.addColorStop(0, "#b8e0cc"); sky.addColorStop(1, "#eef0d0"); }
    else if (theme === "castle") { sky.addColorStop(0, "#9db2d2"); sky.addColorStop(1, "#f2dcc0"); }
    else if (theme === "karakuri") { sky.addColorStop(0, "#cbb894"); sky.addColorStop(1, "#e8dcc0"); }
    else if (theme === "tenshu") { sky.addColorStop(0, "#d8c9a8"); sky.addColorStop(1, "#f2e6cc"); }
    else { sky.addColorStop(0, "#a5d2ee"); sky.addColorStop(1, "#f7eccd"); }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewSize.w, viewSize.h);

    const cellPx = TILE * scale;
    const toScreenX = (worldX: number) => (worldX - clampedOffset) * scale;
    const toScreenY = (worldY: number) => (worldY - clampedOffsetY) * scale;
    // Visible cell range, widened by 2 cells so decor / slope
    // footprints reaching in from just off-screen still draw.
    const firstCol = Math.max(0, Math.floor(clampedOffset / TILE) - 2);
    const lastCol = Math.min(widthTiles - 1,
      Math.ceil((clampedOffset + viewWorldW) / TILE) + 2);
    const firstRow = Math.max(0, Math.floor(clampedOffsetY / TILE) - 2);
    const lastRow = Math.min(GRID_ROWS - 1,
      Math.ceil((clampedOffsetY + viewWorldH) / TILE) + 2);
    // Map bounds (visible when zoomed out / fit overview).
    ctx.strokeStyle = "rgba(38,48,63,0.55)";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(toScreenX(0), toScreenY(0), mapWorldW * scale, mapWorldH * scale);
    // Cells, back to front: background, terrain, enemy. Non-active
    // layers are dimmed so the layer being edited stands out.
    for (const layer of ["background", "terrain", "enemy", "item"] as LayerId[]) {
      ctx.globalAlpha = layer === activeLayer ? 1 : 0.45;
      for (let y = firstRow; y <= lastRow; y++) {
        for (let x = firstCol; x <= lastCol; x++) {
          const kind = cells[layer][cellKey(x, y)];
          if (!kind) continue;
          // Surface strip only on the exposed top: nothing in the
          // terrain layer directly above. Buried tiles show no strip,
          // so stacked dirt / stonework joins without a seam line.
          // (Grass is never drawn; those blocks were retired.)
          const above = cells.terrain[cellKey(x, y - 1)];
          const slopeInfo = SLOPE_CELLS[kind];
          const topExposed = slopeInfo
            ? true
            : !above
              && (kind === "ground" || kind === "groundBare"
                || kind === "stone" || kind === "stoneBare");
          drawCell(ctx, kind, toScreenX(x * TILE), toScreenY(y * TILE), cellPx,
            topExposed,
            layer === "terrain" ? cells.spikeSettings?.[cellKey(x, y)] : undefined);
        }
      }
    }
    ctx.globalAlpha = 1;
    // Selected pop-up spike: gold outline on its anchor cell.
    if (selectedSpike && cells.terrain[selectedSpike] &&
        isSpikeTool(cells.terrain[selectedSpike]!)) {
      const [sx = 0, sy = 0] = selectedSpike.split(",").map(Number);
      ctx.strokeStyle = "#ffd75e";
      ctx.lineWidth = 3;
      ctx.strokeRect(
        toScreenX(sx * TILE) + 1.5, toScreenY(sy * TILE) + 1.5,
        cellPx - 3, cellPx - 3,
      );
    }
    // Pre-existing slope overlaps (older saves): paint the conflict
    // cells red so they read as a fixable error, not a scissor shape.
    // New placements that would overlap are refused in applyTool.
    for (const key of slopeConflictCells(cells.terrain)) {
      const [cx = 0, cy = 0] = key.split(",").map(Number);
      if (cx < firstCol || cx > lastCol || cy < firstRow || cy > lastRow) continue;
      ctx.fillStyle = "rgba(192,57,43,0.38)";
      ctx.fillRect(toScreenX(cx * TILE), toScreenY(cy * TILE), cellPx, cellPx);
      ctx.strokeStyle = "rgba(192,57,43,0.95)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(
        toScreenX(cx * TILE) + 1, toScreenY(cy * TILE) + 1,
        cellPx - 2, cellPx - 2,
      );
      ctx.setLineDash([]);
    }
    // Grid lines, clipped to the map rectangle
    ctx.strokeStyle = "rgba(38,48,63,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.max(0, firstCol); x <= Math.min(widthTiles, lastCol + 1); x++) {
      const px = toScreenX(x * TILE);
      ctx.moveTo(px, toScreenY(0)); ctx.lineTo(px, toScreenY(mapWorldH));
    }
    for (let y = 0; y <= GRID_ROWS; y++) {
      const py = toScreenY(y * TILE);
      ctx.moveTo(toScreenX(0), py); ctx.lineTo(toScreenX(mapWorldW), py);
    }
    ctx.stroke();
    // Column numbers every 10 (only when cells are big enough to read)
    if (cellPx >= 14) {
      ctx.fillStyle = "rgba(38,48,63,0.75)";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "left";
      for (let x = firstCol; x <= lastCol; x++) {
        if (x % 10 !== 0) continue;
        ctx.fillText(String(x), toScreenX(x * TILE) + 3, 13);
      }
    }
    // Ground guide line (row 9 top = preset ground level)
    ctx.strokeStyle = "rgba(192,57,43,0.45)";
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(9 * TILE));
    ctx.lineTo(toScreenX(mapWorldW), toScreenY(9 * TILE));
    ctx.stroke();
    ctx.setLineDash([]);
  }, [cells, theme, viewSize, scale, clampedOffset, clampedOffsetY,
    viewWorldW, viewWorldH, widthTiles, mapWorldW, mapWorldH,
    activeLayer, selectedSpike]);

  const applyTool = useCallback((cx: number, cy: number) => {
    if (cx < 0 || cx >= widthTiles || cy < 0 || cy >= GRID_ROWS) return;
    const key = cellKey(cx, cy);
    if (tool === "pan") return;
    if (tool === "select") {
      // Pick a placed pop-up spike to edit its length / period.
      const kind = cells.terrain[key];
      setSelectedSpike(kind && isSpikeTool(kind) ? key : null);
      if (kind && isSpikeTool(kind)) setActiveLayer("terrain");
      return;
    }
    // Slope overlap guard: a slope body occupies its whole footprint
    // (gentle 2 wide / steep 2 tall), so placing a slope whose
    // footprint crosses existing terrain or another slope -- or
    // painting terrain into a slope's footprint -- would draw two
    // bodies in one cell, which reads as scissoring triangles.
    // Refuse with the reason instead of silently overlapping.
    // Painting over a slope's anchor cell itself stays allowed
    // (replacing it), as does re-placing a slope on its own anchor.
    let eraseSlopeKey: string | null = null;
    if (tool === "erase" && activeLayer === "terrain") {
      // The eraser removes a slope from any footprint cell, not just
      // its anchor (the non-anchor cells hold no terrain entry).
      const covering = findSlopeCovering(cells.terrain, cx, cy);
      if (covering && covering.key !== key) eraseSlopeKey = covering.key;
    } else if (SLOPE_CELLS[tool as CellKind]) {
      const conflict = slopePlacementConflict(
        cells.terrain, tool as CellKind, cx, cy, widthTiles);
      if (conflict === "outOfBounds") {
        setMessage("坂がマップの外にはみ出すため置けません（緩坂は右へ1マス、急坂は下へ1マス使います）");
        return;
      }
      if (conflict === "overlap") {
        setMessage("坂の範囲（緩坂は横2マス・急坂は縦2マス）が他の地形・坂と重なるため置けません。1マスずらすか、先に重なる地形・坂を消してください");
        return;
      }
    } else if (tool !== "erase" && layerOfKind(tool) === "terrain") {
      const covering = findSlopeCovering(cells.terrain, cx, cy);
      if (covering && covering.key !== key) {
        setMessage("そこは坂の範囲内です。地形を置くと坂と重なってしまうため置けません（坂を消すときは消しゴムで坂をタップしてください）");
        return;
      }
    }
    if (isSpikeTool(tool)) setSelectedSpike(key);
    setCells((prev) => {
      const spikeSettings = { ...(prev.spikeSettings ?? {}) };
      if (tool === "erase") {
        // Eraser only clears the active layer, leaving the other
        // layers stacked on the same square untouched.
        const targetKey = eraseSlopeKey ?? key;
        if (!prev[activeLayer][targetKey]) return prev;
        const layer = { ...prev[activeLayer] };
        delete layer[targetKey];
        if (activeLayer === "terrain") delete spikeSettings[targetKey];
        return { ...prev, [activeLayer]: layer, spikeSettings };
      }
      const layerId = layerOfKind(tool);
      const existing = prev[layerId][key];
      if (existing === tool && !isSpikeTool(tool)) return prev;
      const layer = { ...prev[layerId] };
      if (tool === "start" || tool === "goal") {
        for (const [k, v] of Object.entries(layer)) if (v === tool) delete layer[k];
      }
      layer[key] = tool;
      if (layerId === "terrain") {
        if (isSpikeTool(tool)) {
          // A fresh spike takes the panel's pending settings; turning
          // an existing spike to another direction keeps its own.
          if (!(existing && isSpikeTool(existing)))
            spikeSettings[key] = { ...pendingSpike };
        } else {
          delete spikeSettings[key];
        }
      }
      return { ...prev, [layerId]: layer, spikeSettings };
    });
    setMessage("");
    setDirty(true);
  }, [tool, widthTiles, activeLayer, cells, pendingSpike]);

  const pointerCell = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const worldX = (e.clientX - rect.left) / scale + clampedOffset;
    const worldY = (e.clientY - rect.top) / scale + clampedOffsetY;
    return { cx: Math.floor(worldX / TILE), cy: Math.floor(worldY / TILE) };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "pan") {
      panning.current = {
        startClientX: e.clientX, startClientY: e.clientY,
        startOffsetX: clampedOffset, startOffsetY: clampedOffsetY,
      };
      return;
    }
    painting.current = true;
    const { cx, cy } = pointerCell(e);
    lastCell.current = cellKey(cx, cy);
    applyTool(cx, cy);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panning.current) {
      // Drag pans both axes (vertical matters when zoomed in);
      // clamping happens where the offsets are read.
      const dx = (e.clientX - panning.current.startClientX) / scale;
      const dy = (e.clientY - panning.current.startClientY) / scale;
      setOffsetX(panning.current.startOffsetX - dx);
      setOffsetY(panning.current.startOffsetY - dy);
      return;
    }
    if (!painting.current) return;
    // Start/goal are single placements; terrain paints by dragging.
    // Slopes are single placements too: dragging would stamp
    // overlapping footprints (gentle 2 wide / steep 2 tall).
    if (tool === "start" || tool === "goal" || tool === "select" ||
        SLOPE_CELLS[tool as CellKind]) return;
    const { cx, cy } = pointerCell(e);
    const key = cellKey(cx, cy);
    if (key === lastCell.current) return;
    lastCell.current = key;
    applyTool(cx, cy);
  };
  const endPointer = () => {
    painting.current = false;
    panning.current = null;
  };

  const changeWidth = (delta: number) => {
    const next = Math.max(MIN_MAP_WIDTH_TILES,
      Math.min(MAX_MAP_WIDTH_TILES, widthTiles + delta));
    if (next === widthTiles) {
      setMessage(delta > 0
        ? `マップ幅は最大${MAX_MAP_WIDTH_TILES}マスです`
        : `マップ幅は最小${MIN_MAP_WIDTH_TILES}マスです`);
      return;
    }
    setWidthTiles(next);
    setCells((prev) => {
      const out = emptyLayers();
      for (const layerId of ["background", "terrain", "enemy", "item"] as LayerId[])
        for (const [k, v] of Object.entries(prev[layerId])) {
          const x = Number(k.split(",")[0]);
          if (x < next) out[layerId][k] = v;
        }
      for (const [k, v] of Object.entries(prev.spikeSettings ?? {})) {
        const x = Number(k.split(",")[0]);
        if (x < next) out.spikeSettings![k] = v;
      }
      return out;
    });
    if (selectedSpike && Number(selectedSpike.split(",")[0]) >= next)
      setSelectedSpike(null);
    setDirty(true);
    setMessage(`マップ幅を${next}マスにしました`);
  };

  // Spike settings panel values: the selected placed spike if any,
  // otherwise the pending settings for the next placement.
  const selectedSpikeKind = selectedSpike ? cells.terrain[selectedSpike] : undefined;
  const editingSpike = selectedSpike && selectedSpikeKind && isSpikeTool(selectedSpikeKind)
    ? selectedSpike : null;
  const spikePanel: SpikeSetting = editingSpike
    ? normalizeSpikeSetting(cells.spikeSettings?.[editingSpike])
    : pendingSpike;
  const showSpikePanel = activeLayer === "terrain" &&
    (isSpikeTool(tool) || tool === "select" || editingSpike !== null);
  const updateSpikePanel = (patch: Partial<SpikeSetting>) => {
    const next = normalizeSpikeSetting({ ...spikePanel, ...patch });
    if (editingSpike) {
      setCells((prev) => ({
        ...prev,
        spikeSettings: { ...(prev.spikeSettings ?? {}), [editingSpike]: next },
      }));
      setDirty(true);
    } else {
      setPendingSpike(next);
    }
  };

  const testPlay = () => {
    if (validation.errors.length > 0) {
      setMessage(validation.errors[0] ?? "配置を確認してください");
      return;
    }
    onTestPlay(data, dirty ? undefined : savedId);
  };

  return (
    <div className="flex h-dvh flex-col bg-[#141d33] text-[#f5efe0]">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 px-3 pb-2 pt-3">
        <button type="button" onClick={onBack}
          className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold ring-1 ring-white/25 active:scale-95">
          ← 戻る
        </button>
        <h2 className="font-serif text-lg font-bold">{title ?? "マップエディタ"}</h2>
        <input
          value={name} maxLength={40} aria-label="ステージ名"
          onChange={(e) => { setName(e.target.value); setDirty(true); }}
          placeholder="ステージ名"
          className="min-w-40 flex-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-bold text-white ring-1 ring-white/25 outline-none placeholder:text-white/40 sm:max-w-56"
        />
        <label className="flex items-center gap-1 text-xs text-white/70">
          背景
          <select value={theme} aria-label="背景テーマ"
            onChange={(e) => { setTheme(e.target.value as Theme); setDirty(true); }}
            className="rounded-lg bg-white/10 px-2 py-2 text-sm font-bold text-white ring-1 ring-white/25">
            <option value="field" className="text-black">野戦</option>
            <option value="town" className="text-black">城下</option>
            <option value="bamboo" className="text-black">竹林</option>
            <option value="castle" className="text-black">城郭</option>
            <option value="karakuri" className="text-black">屋敷</option>
            <option value="tenshu" className="text-black">天守閣</option>
          </select>
        </label>
        <button type="button" onClick={() => saveMutation.mutate()}
          disabled={saveMutation.isPending}
          className="rounded-lg bg-[#2e6b46] px-4 py-2 text-sm font-bold text-white shadow active:scale-95 disabled:opacity-50">
          {saveMutation.isPending ? "保存中…" : saveLabel ?? (savedId !== undefined ? "上書き保存" : "保存する")}
        </button>
        <button type="button" onClick={testPlay}
          className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
          ▶ テストプレイ
        </button>
      </div>

      {banner && (
        <p className="mx-3 mb-2 shrink-0 rounded-lg bg-[#4a3808]/80 px-3 py-2 text-[11px] leading-relaxed text-[#ffd75e] ring-1 ring-[#ffd75e]/40">
          {banner}
        </p>
      )}

      {/* Layer tabs: one item per layer per square, so background,
          terrain and enemies can share a square. Picking a palette
          item switches to its layer automatically; the eraser only
          clears the active layer. */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pb-2" role="group" aria-label="編集レイヤー">
        <span className="text-[11px] font-bold text-white/50">レイヤー</span>
        {([
          ["background", "背景"],
          ["terrain", "地形"],
          ["enemy", "敵・開始/ゴール"],
          ["item", "アイテム"],
        ] as [LayerId, string][]).map(([layerId, label]) => (
          <button
            key={layerId} type="button" aria-pressed={activeLayer === layerId}
            aria-label={`${label}レイヤーを編集`}
            onClick={() => switchLayer(layerId)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ring-1 transition active:scale-95 ${
              activeLayer === layerId
                ? "bg-[#c0392b] text-white ring-white"
                : "bg-white/10 text-white/80 ring-white/20"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="text-[11px] text-white/50">
          パレットには選択中レイヤーの項目だけ表示されます。同じマスに背景・地形・敵・アイテムを重ねて置け、消しゴムは選択中レイヤーだけ消します
        </span>
      </div>

      {/* Palette */}
      <div className="shrink-0 overflow-x-auto px-3 pb-2" aria-label="配置パレット">
        <div className="flex min-w-max items-stretch gap-3">
          {visiblePalette.map((group) => (
            <div key={group.group} className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-white/50">{group.group}</span>
              {group.items.map((item) => (
                <button
                  key={item.kind} type="button" aria-pressed={tool === item.kind}
                  aria-label={`${item.label}を配置`}
                  onClick={() => {
                    setTool(item.kind);
                    const layer = toolLayer(item.kind);
                    if (layer !== null) {
                      layerToolsRef.current[layer] = item.kind;
                      setActiveLayer(layer);
                    }
                  }}
                  className={`flex w-14 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 ring-2 transition active:scale-95 ${
                    tool === item.kind
                      ? "bg-[#c0392b] text-white ring-white"
                      : "bg-white/10 text-white/85 ring-white/15"
                  }`}
                >
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-md text-sm font-bold text-white shadow-inner"
                    style={{ backgroundColor: item.color, textShadow: "0 1px 2px rgba(0,0,0,0.55)" }}
                  >
                    {item.glyph}
                  </span>
                  <span className="text-[10px] font-bold leading-none">{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Pop-up spike settings: length + period for the selected
          placed spike, or for the next spike to place. */}
      {showSpikePanel && (
        <div className="mx-3 mb-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-[#1a2440] px-3 py-2 ring-1 ring-[#ffd75e]/40"
          aria-label="出現棘の設定">
          <span className="text-xs font-bold text-[#ffd75e]">
            {editingSpike
              ? `出現棘（${editingSpike}）の設定`
              : "次に置く出現棘の設定"}
          </span>
          <label className="flex items-center gap-2 text-xs text-white/80">
            長さ {spikePanel.lengthTiles}マス
            <input
              type="range" aria-label="出現棘の長さ（マス）"
              min={POP_SPIKE_MIN_LENGTH_TILES} max={POP_SPIKE_MAX_LENGTH_TILES} step={0.5}
              value={spikePanel.lengthTiles}
              className="w-28 accent-[#ffd75e]"
              onChange={(e) => updateSpikePanel({ lengthTiles: Number(e.target.value) })}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-white/80">
            周期 {spikePanel.periodSec.toFixed(1)}秒
            <input
              type="range" aria-label="出現棘の周期（秒）"
              min={POP_SPIKE_MIN_PERIOD_SEC} max={POP_SPIKE_MAX_PERIOD_SEC} step={0.2}
              value={spikePanel.periodSec}
              className="w-28 accent-[#ffd75e]"
              onChange={(e) => updateSpikePanel({ periodSec: Number(e.target.value) })}
            />
          </label>
          <button type="button"
            aria-label="出現棘の設定を既定（長さ3マス・周期2.4秒）に戻す"
            onClick={() => updateSpikePanel({
              lengthTiles: POP_SPIKE_DEFAULT_LENGTH_TILES,
              periodSec: POP_SPIKE_DEFAULT_PERIOD_SEC,
            })}
            className="rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-bold ring-1 ring-white/25 active:scale-95">
            既定に戻す
          </button>
          <span className="text-[11px] text-white/55">
            配置済みの棘は「棘を選択」でタップして個別に変えられます
          </span>
        </div>
      )}

      {/* Canvas */}
      <div ref={wrapRef} className="relative mx-3 min-h-44 flex-1 overflow-hidden rounded-xl ring-1 ring-white/25">
        <canvas
          ref={canvasRef}
          aria-label="マップ編集グリッド。パレットで選んだものをタップやドラッグで配置します"
          className="block h-full w-full touch-none select-none"
          style={{ cursor: tool === "pan" ? "grab" : "crosshair" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={(e) => {
            // Wheel scrolls horizontally; Shift+wheel vertically
            // (for the zoomed-in view). Zoom itself is button-driven
            // so it also works by touch.
            if (e.shiftKey) setOffsetY(clampedOffsetY + e.deltaY * 1.6);
            else setOffsetX(clampedOffset + e.deltaY * 1.6);
          }}
        />
      </div>

      {/* Bottom toolbar */}
      <div className="min-h-0 shrink overflow-y-auto px-3 pb-3 pt-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-w-44 flex-1 items-center gap-2 text-xs text-white/70">
            横スクロール
            <input
              type="range" min={0} max={Math.max(0, Math.round(maxOffset))}
              value={Math.max(0, Math.round(clampedOffset))} aria-label="編集位置の横スクロール"
              className="min-w-0 flex-1 accent-[#c0392b]"
              onChange={(e) => setOffsetX(Number(e.target.value))}
            />
          </label>
          {/* Display zoom: shrink to overview / magnify for precise
              placement. Buttons (touch-friendly) rather than pinch,
              so the magnification is always explicit. */}
          <div className="flex items-center gap-1.5 text-xs text-white/70" role="group" aria-label="マップ表示の拡大・縮小">
            表示
            <button type="button" aria-label="マップ表示を縮小する" onClick={zoomOut}
              disabled={effectiveZoom <= ZOOM_STEPS[0]! + 0.01}
              className="flex h-9 min-w-9 items-center justify-center rounded-md bg-white/10 px-2 text-base font-bold ring-1 ring-white/25 active:scale-95 disabled:opacity-40">−</button>
            <button type="button" aria-label="マップ表示を等倍（100%）に戻す"
              onClick={() => changeZoom(1)}
              className={`flex h-9 min-w-14 items-center justify-center rounded-md px-2 font-bold ring-1 active:scale-95 ${
                zoom === 1 ? "bg-[#c0392b] text-white ring-white" : "bg-white/10 ring-white/25"
              }`}>
              {zoom === "fit" ? "全体" : `${Math.round(effectiveZoom * 100)}%`}
            </button>
            <button type="button" aria-label="マップ表示を拡大する" onClick={zoomIn}
              disabled={effectiveZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]! - 0.01}
              className="flex h-9 min-w-9 items-center justify-center rounded-md bg-white/10 px-2 text-base font-bold ring-1 ring-white/25 active:scale-95 disabled:opacity-40">＋</button>
            <button type="button" aria-label="マップ全体を表示する"
              aria-pressed={zoom === "fit"}
              onClick={() => changeZoom("fit")}
              className={`flex h-9 items-center justify-center rounded-md px-2.5 font-bold ring-1 active:scale-95 ${
                zoom === "fit" ? "bg-[#c0392b] text-white ring-white" : "bg-white/10 ring-white/25"
              }`}>全体</button>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-white/70">
            幅 {widthTiles}マス
            <button type="button" aria-label="マップ幅を狭くする" onClick={() => changeWidth(-4)}
              className="rounded-md bg-white/10 px-2.5 py-1.5 font-bold ring-1 ring-white/25 active:scale-95">−</button>
            <button type="button" aria-label="マップ幅を広くする" onClick={() => changeWidth(4)}
              className="rounded-md bg-white/10 px-2.5 py-1.5 font-bold ring-1 ring-white/25 active:scale-95">＋</button>
          </div>
          <span className="text-xs text-white/70">敵 {enemyCount}体</span>
          {confirmClear ? (
            <span className="flex items-center gap-1.5 text-xs">
              全て消しますか?
              <button type="button" onClick={() => { setCells(emptyLayers()); setSelectedSpike(null); setDirty(true); setConfirmClear(false); }}
                className="rounded-md bg-[#c0392b] px-2.5 py-1.5 font-bold text-white active:scale-95">消す</button>
              <button type="button" onClick={() => setConfirmClear(false)}
                className="rounded-md bg-white/10 px-2.5 py-1.5 font-bold ring-1 ring-white/25 active:scale-95">やめる</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)}
              className="rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-bold ring-1 ring-white/25 active:scale-95">
              全消去
            </button>
          )}
        </div>
        <div className="mt-1.5 min-h-5 text-xs leading-relaxed" aria-live="polite">
          {message && <span className="font-bold text-[#ffd75e]">{message}　</span>}
          {validation.errors.length > 0 ? (
            <span className="text-[#ff9d8a]">{validation.errors.join(" / ")}</span>
          ) : validation.warnings.length > 0 ? (
            <span className="text-[#ffd75e]">{validation.warnings.join(" / ")}</span>
          ) : (
            <span className="text-white/60">
              配置OK。タップ/ドラッグで配置、「スクロール」道具や下のスライダーで横移動できます。
              だんご（HP+1）・おにぎり（HP+2）・小判（武器強化）はアイテムレイヤーに置けます。木箱は全武器で壊せて（壊したら復活せず、ステージ再開始で元に戻ります）、壊すとアイテムが出ることがあります。必須の足場を木箱だけにすると壊したときに詰むので、代替ルートも用意してください。敵も倒すと一定確率で落とします。
              罠木箱は攻撃が当たると約0.9秒後に爆発し、近くの罠木箱に誘爆します。落下とげは置いたマスに吊られ、自機が真下に来ると震えて落ちます。刺さった後は鎖で引き上げられ、繰り返し落ちます（引き上げ中は当たってもダメージなし）。出現棘は向き（上=地面から、下=天井から、左/右=壁から）を選んで置け、既定で長さ3マス・2.4秒周期で飛び出します。配置した棘は「棘を選択」道具でタップすると、長さ（1〜4マス）と周期（1.2〜4.8秒）を1つずつ変えられます（置く前にパネルで変えると次に置く棘に適用されます）。
              ゴールは野戦・竹林テーマでは地面が黄色く光る場所、それ以外では黄色く光る門になり、入るとクリアです。
              土・石垣を上下左右に並べると継ぎ目なくつながります（露出している上面だけ明るい表土・天端が出ます）。
              水や穴に落ちると自機も敵も倒れます。敵は自分から水・穴・崖に落ちず、ノックバックで落とせます。逆茂木はダメージのみです。
              白壁は背景で通り抜け可能。瓦屋根の真下に並べると建物になります。
              瓦屋根は下からジャンプですり抜け、上から着地できます。
              落ちる床は乗ると震えて落下し、一度落ちたら復活しません（ステージ再開始・リトライで元に戻ります）。必須の足場を落ちる床だけにすると落ちたときに詰むので、代替ルートも用意してください。動く床・横は右へ4マス、動く床・縦は上へ3マス往復します。
              凧忍者は配置したマスの高さを飛び、炎を落とします。
              坂は緩坂（約26.6°・横2マスで1マス上がる）・45坂（45°・1マス）・急坂（約63.4°・縦2マスで2マス上がる）の3勾配×左右×土/石垣。置いたマスが坂の左上（高い側の段）で、緩坂は右へ1マス、急坂は下へ1マス分の範囲を使います。その範囲に他の地形や別の坂が重なる配置はできません（理由が表示されます。山型にしたいときは上り坂の隣のマスに下り坂を置いてください）。以前の保存で重なっている坂は赤いマスで表示され、消しゴムで坂のどこをタップしても消せます。坂の下端の高さに平地、上端の高さに平地や足場をつなげてください（つながっていない端は段差・落下になり、警告が出ます）。坂を2つ並べるとそのまま登り続けられます。急坂も登れますが遅く、止まると滑り落ちます（緩坂と45坂は止まれます）。敵も坂を登り下りします。坂の表面も土・石垣そのままです。足場（木の板）の下はX字の筋交いで1マス下まで伸びるので、縦に並べると櫓のように見えます（筋交いに当たり判定はありません）。
              表示の「−／＋」でマップを25%〜300%に拡大・縮小でき、「全体」でマップ全体を見渡せます（倍率の数字を押すと等倍に戻ります）。拡大中は「スクロール」道具のドラッグで上下左右に動かせます。マップ幅は36〜200マスまで変えられます。
              {dirty ? "（未保存の変更があります）" : ""}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
