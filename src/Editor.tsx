import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  GRID_ROWS, SLOPE_CELLS, TILE, cellKey, emptyLayers, layerOfKind, normalizeLayers,
  validateCustomStage,
  type CellKind, type CustomStageData, type LayerCells, type LayerId,
  type Theme,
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
}

type Tool = CellKind | "erase" | "pan";

const PALETTE: { group: string; items: { kind: Tool; label: string; color: string; glyph: string }[] }[] = [
  {
    group: "地形",
    items: [
      { kind: "ground", label: "草地", color: "#69b455", glyph: "草" },
      { kind: "groundBare", label: "無草土", color: "#86613c", glyph: "土" },
      { kind: "stone", label: "石垣", color: "#9aa0a8", glyph: "石" },
      { kind: "stoneBare", label: "無草石垣", color: "#767d88", glyph: "垣" },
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
    // to the right or left, in ground (grass) and stone. The placed
    // cell is the top-left of the footprint; see the help text below
    // the grid for how the ends connect to flat ground.
    group: "坂",
    items: [
      { kind: "slopeGroundGentleR", label: "土緩坂↗", color: "#69b455", glyph: "緩↗" },
      { kind: "slopeGroundGentleL", label: "土緩坂↖", color: "#69b455", glyph: "緩↖" },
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
      { kind: "goal", label: "ゴール門", color: "#d4a017", glyph: "門" },
      { kind: "erase", label: "消しゴム", color: "#e8e0c8", glyph: "消" },
      { kind: "pan", label: "スクロール", color: "#5d7f63", glyph: "↔" },
    ],
  },
];

const ENEMY_GLYPH: Record<string, string> = {
  ashigaru: "足", spear: "槍", bow: "弓", gun: "鉄", ninja: "忍", kite: "凧",
};
const ENEMY_COLOR: Record<string, string> = {
  ashigaru: "#7a6248", spear: "#33548a", bow: "#3c7350", gun: "#96402c",
  ninja: "#232946", kite: "#c0392b",
};

function drawCell(
  ctx: CanvasRenderingContext2D, kind: CellKind, x: number, y: number, s: number,
  topExposed = true,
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
      ctx.fillStyle = "#69b455";
      ctx.beginPath();
      ctx.moveTo(0, yL); ctx.lineTo(w, yR); ctx.lineTo(w, yR + 12); ctx.lineTo(0, yL + 12);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#7cc465"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, yL + 1); ctx.lineTo(w, yR + 1); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(38,48,63,0.85)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, yL); ctx.lineTo(w, yR); ctx.stroke();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "rgba(192,57,43,0.8)";
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(38,48,63,0.9)";
    ctx.strokeRect(1, 1, 46, 46);
    ctx.restore();
    return;
  }
  switch (kind) {
    case "ground":
    case "groundBare":
      ctx.fillStyle = "#86613c"; ctx.fillRect(0, 0, 48, 48);
      ctx.fillStyle = "rgba(70,48,26,0.35)"; ctx.fillRect(0, 30, 48, 5);
      if (topExposed) {
        ctx.fillStyle = "#69b455"; ctx.fillRect(0, 0, 48, 13);
        ctx.fillStyle = "#7cc465"; ctx.fillRect(0, 0, 48, 4);
      }
      break;
    case "stone":
    case "stoneBare":
      ctx.fillStyle = "#9aa0a8"; ctx.fillRect(0, 0, 48, 48);
      ctx.strokeStyle = "rgba(58,66,78,0.8)"; ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 46, 22); ctx.strokeRect(1, 24, 22, 23); ctx.strokeRect(24, 24, 23, 23);
      if (topExposed) {
        ctx.fillStyle = "#69b455"; ctx.fillRect(0, 0, 48, 11);
        ctx.fillStyle = "#7cc465"; ctx.fillRect(0, 0, 48, 4);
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
      // Fully extended preview so the thrust direction reads at a glance
      drawPopSpikeCanvas(ctx, 0, 0, dir, 1, false);
      break;
    }
    case "barrel":
      ctx.fillStyle = "#b5854c";
      ctx.beginPath(); ctx.ellipse(24, 26, 16, 21, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4c4f55"; ctx.fillRect(8, 15, 32, 5); ctx.fillRect(8, 33, 32, 5);
      break;
    case "platform":
    case "bridge": {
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
    case "nobori": case "bonfire": case "lantern": case "chest":
    case "yagura": case "shokudai": case "katanakake": case "byobu":
    case "bundai": case "bonsai": case "chaki": case "hibachi":
    case "fusuma": {
      const glyphs: Record<string, [string, string]> = {
        nobori: ["幟", "#24406b"], bonfire: ["焚", "#d35400"],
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
      // Miniature of the in-game goal: gate frame + glowing yellow doorway
      const glow = ctx.createLinearGradient(0, -34, 0, 48);
      glow.addColorStop(0, "#ffe08c");
      glow.addColorStop(1, "#ffb450");
      ctx.fillStyle = glow;
      ctx.fillRect(11, -30, 26, 78);
      ctx.fillStyle = "#5d4023";
      ctx.fillRect(5, -34, 7, 82);
      ctx.fillRect(36, -34, 7, 82);
      ctx.fillRect(2, -40, 44, 8);
      ctx.fillStyle = "#3d4c63";
      ctx.beginPath();
      ctx.moveTo(-2, -40); ctx.lineTo(24, -50); ctx.lineTo(50, -40);
      ctx.lineTo(44, -36); ctx.lineTo(4, -36);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(38,48,63,0.9)"; ctx.lineWidth = 2;
      ctx.strokeRect(5, -34, 7, 82);
      ctx.strokeRect(36, -34, 7, 82);
      ctx.fillStyle = "#1e3a5f";
      ctx.fillRect(13, -27, 22, 13);
      ctx.strokeStyle = "#c9a227"; ctx.lineWidth = 1.6;
      ctx.strokeRect(13, -27, 22, 13);
      ctx.fillStyle = "#f5efe0";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("ゴール", 24, -20);
      break;
    }
    default: {
      // Enemies: colored disc + kanji + little feet line
      ctx.fillStyle = ENEMY_COLOR[kind] ?? "#666";
      ctx.beginPath(); ctx.arc(24, 21, 18, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 19px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(ENEMY_GLYPH[kind] ?? "敵", 24, 22);
      ctx.strokeStyle = "#26303f"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(18, 40); ctx.lineTo(15, 47); ctx.moveTo(30, 40); ctx.lineTo(33, 47);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

export function Editor({ initial, onBack, onTestPlay }: EditorProps) {
  const [savedId, setSavedId] = useState<number | undefined>(initial.id);
  const [name, setName] = useState(initial.name);
  const [theme, setTheme] = useState<Theme>(initial.theme);
  const [widthTiles, setWidthTiles] = useState(initial.widthTiles);
  const [cells, setCells] = useState<LayerCells>(() => normalizeLayers(initial.cells));
  const [activeLayer, setActiveLayer] = useState<LayerId>("terrain");
  const [tool, setTool] = useState<Tool>("ground");
  const [offsetX, setOffsetX] = useState(0); // world px
  const [message, setMessage] = useState<string>("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [dirty, setDirty] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [viewSize, setViewSize] = useState({ w: 800, h: 420 });
  const painting = useRef(false);
  const panning = useRef<{ startClientX: number; startOffset: number } | null>(null);
  const lastCell = useRef<string>("");

  const queryClient = useQueryClient();
  const data: CustomStageData = useMemo(
    () => ({ name: name.trim() || "マイステージ", theme, widthTiles, cells }),
    [name, theme, widthTiles, cells],
  );
  const validation = useMemo(() => validateCustomStage(data), [data]);
  const enemyCount = useMemo(
    () => Object.values(cells.enemy).filter((k) =>
      ["ashigaru", "spear", "bow", "gun", "ninja", "kite"].includes(k)).length,
    [cells],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (savedId !== undefined) {
        return api.updateCustomStage({ id: savedId, ...data });
      }
      return api.createCustomStage(data);
    },
    onSuccess: (res) => {
      setSavedId(res.stage.id);
      setDirty(false);
      setMessage(`「${res.stage.name}」を保存しました`);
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

  const scale = viewSize.h / (GRID_ROWS * TILE);
  const viewWorldW = viewSize.w / Math.max(0.05, scale);
  const maxOffset = Math.max(0, widthTiles * TILE - viewWorldW);
  const clampedOffset = Math.min(offsetX, maxOffset);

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
    if (theme === "bamboo") { sky.addColorStop(0, "#b8e0cc"); sky.addColorStop(1, "#eef0d0"); }
    else if (theme === "castle") { sky.addColorStop(0, "#9db2d2"); sky.addColorStop(1, "#f2dcc0"); }
    else if (theme === "karakuri") { sky.addColorStop(0, "#cbb894"); sky.addColorStop(1, "#e8dcc0"); }
    else if (theme === "tenshu") { sky.addColorStop(0, "#d8c9a8"); sky.addColorStop(1, "#f2e6cc"); }
    else { sky.addColorStop(0, "#a5d2ee"); sky.addColorStop(1, "#f7eccd"); }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewSize.w, viewSize.h);

    const cellPx = TILE * scale;
    const firstCol = Math.floor(clampedOffset / TILE);
    const lastCol = Math.min(widthTiles - 1, Math.ceil((clampedOffset + viewWorldW) / TILE));
    // Cells, back to front: background, terrain, enemy. Non-active
    // layers are dimmed so the layer being edited stands out.
    for (const layer of ["background", "terrain", "enemy", "item"] as LayerId[]) {
      ctx.globalAlpha = layer === activeLayer ? 1 : 0.45;
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = firstCol; x <= lastCol; x++) {
          const kind = cells[layer][cellKey(x, y)];
          if (!kind) continue;
          // Grass only on the exposed top: nothing in the terrain layer
          // directly above, and (for stone) an outdoor theme. The 草なし
          // variants never show grass, even fully exposed.
          const above = cells.terrain[cellKey(x, y - 1)];
          const slopeInfo = SLOPE_CELLS[kind];
          const topExposed = slopeInfo
            ? slopeInfo.material === "ground"
              || theme === "town" || theme === "bamboo"
            : !above
              && (kind === "ground"
                || (kind === "stone" && (theme === "town" || theme === "bamboo")));
          drawCell(ctx, kind, x * TILE * scale - clampedOffset * scale, y * cellPx, cellPx,
            topExposed);
        }
      }
    }
    ctx.globalAlpha = 1;
    // Grid lines
    ctx.strokeStyle = "rgba(38,48,63,0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = firstCol; x <= lastCol + 1; x++) {
      const px = x * TILE * scale - clampedOffset * scale;
      ctx.moveTo(px, 0); ctx.lineTo(px, viewSize.h);
    }
    for (let y = 0; y <= GRID_ROWS; y++) {
      ctx.moveTo(0, y * cellPx); ctx.lineTo(viewSize.w, y * cellPx);
    }
    ctx.stroke();
    // Column numbers every 10
    ctx.fillStyle = "rgba(38,48,63,0.75)";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "left";
    for (let x = firstCol; x <= lastCol; x++) {
      if (x % 10 !== 0) continue;
      ctx.fillText(String(x), x * TILE * scale - clampedOffset * scale + 3, 13);
    }
    // Ground guide line (row 9 top = preset ground level)
    ctx.strokeStyle = "rgba(192,57,43,0.45)";
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(0, 9 * cellPx); ctx.lineTo(viewSize.w, 9 * cellPx);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [cells, theme, viewSize, scale, clampedOffset, viewWorldW, widthTiles, activeLayer]);

  const applyTool = useCallback((cx: number, cy: number) => {
    if (cx < 0 || cx >= widthTiles || cy < 0 || cy >= GRID_ROWS) return;
    const key = cellKey(cx, cy);
    if (tool === "pan") return;
    setCells((prev) => {
      if (tool === "erase") {
        // Eraser only clears the active layer, leaving the other
        // layers stacked on the same square untouched.
        if (!prev[activeLayer][key]) return prev;
        const layer = { ...prev[activeLayer] };
        delete layer[key];
        return { ...prev, [activeLayer]: layer };
      }
      const layerId = layerOfKind(tool);
      if (prev[layerId][key] === tool) return prev;
      const layer = { ...prev[layerId] };
      if (tool === "start" || tool === "goal") {
        for (const [k, v] of Object.entries(layer)) if (v === tool) delete layer[k];
      }
      layer[key] = tool;
      return { ...prev, [layerId]: layer };
    });
    setDirty(true);
  }, [tool, widthTiles, activeLayer]);

  const pointerCell = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const worldX = (e.clientX - rect.left) / scale + clampedOffset;
    const worldY = (e.clientY - rect.top) / scale;
    return { cx: Math.floor(worldX / TILE), cy: Math.floor(worldY / TILE) };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "pan") {
      panning.current = { startClientX: e.clientX, startOffset: clampedOffset };
      return;
    }
    painting.current = true;
    const { cx, cy } = pointerCell(e);
    lastCell.current = cellKey(cx, cy);
    applyTool(cx, cy);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panning.current) {
      const dx = (e.clientX - panning.current.startClientX) / scale;
      setOffsetX(Math.max(0, Math.min(maxOffset, panning.current.startOffset - dx)));
      return;
    }
    if (!painting.current) return;
    // Start/goal are single placements; terrain paints by dragging.
    // Slopes are single placements too: dragging would stamp
    // overlapping footprints (gentle 2 wide / steep 2 tall).
    if (tool === "start" || tool === "goal" || SLOPE_CELLS[tool as CellKind]) return;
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
    const next = Math.max(36, Math.min(140, widthTiles + delta));
    if (next === widthTiles) return;
    setWidthTiles(next);
    setCells((prev) => {
      const out = emptyLayers();
      for (const layerId of ["background", "terrain", "enemy", "item"] as LayerId[])
        for (const [k, v] of Object.entries(prev[layerId])) {
          const x = Number(k.split(",")[0]);
          if (x < next) out[layerId][k] = v;
        }
      return out;
    });
    setDirty(true);
    setMessage(`マップ幅を${next}マスにしました`);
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
        <h2 className="font-serif text-lg font-bold">マップエディタ</h2>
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
          {saveMutation.isPending ? "保存中…" : savedId !== undefined ? "上書き保存" : "保存する"}
        </button>
        <button type="button" onClick={testPlay}
          className="rounded-lg bg-[#c0392b] px-4 py-2 text-sm font-bold text-white shadow active:scale-95">
          ▶ テストプレイ
        </button>
      </div>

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
            onClick={() => setActiveLayer(layerId)}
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
          同じマスに背景・地形・敵・アイテムを重ねて置けます。消しゴムは選択中レイヤーだけ消します
        </span>
      </div>

      {/* Palette */}
      <div className="shrink-0 overflow-x-auto px-3 pb-2" aria-label="配置パレット">
        <div className="flex min-w-max items-stretch gap-3">
          {PALETTE.map((group) => (
            <div key={group.group} className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-white/50">{group.group}</span>
              {group.items.map((item) => (
                <button
                  key={item.kind} type="button" aria-pressed={tool === item.kind}
                  aria-label={`${item.label}を配置`}
                  onClick={() => {
                    setTool(item.kind);
                    if (item.kind !== "erase" && item.kind !== "pan")
                      setActiveLayer(layerOfKind(item.kind));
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
            setOffsetX(Math.max(0, Math.min(maxOffset, clampedOffset + e.deltaY * 1.6)));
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
              value={Math.round(clampedOffset)} aria-label="編集位置の横スクロール"
              className="min-w-0 flex-1 accent-[#c0392b]"
              onChange={(e) => setOffsetX(Number(e.target.value))}
            />
          </label>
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
              <button type="button" onClick={() => { setCells(emptyLayers()); setDirty(true); setConfirmClear(false); }}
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
              罠木箱は攻撃が当たると約0.9秒後に爆発し、近くの罠木箱に誘爆します。落下とげは置いたマスに吊られ、自機が真下に来ると震えて落ちます。刺さった後は鎖で引き上げられ、繰り返し落ちます（引き上げ中は当たってもダメージなし）。出現棘は向き（上=地面から、下=天井から、左/右=壁から）を選んで置け、2.4秒周期で飛び出します。
              ゴールは黄色く光る門で、入るとクリアです。
              「無草土」「無草石垣」は露出面でも草が出ません（通常の草地・石垣は露出面のみ草）。
              水や穴に落ちると自機も敵も倒れます。敵は自分から水・穴・崖に落ちず、ノックバックで落とせます。逆茂木はダメージのみです。
              白壁は背景で通り抜け可能。瓦屋根の真下に並べると建物になります。
              瓦屋根は下からジャンプですり抜け、上から着地できます。
              落ちる床は乗ると震えて落下し、しばらくで復活。動く床・横は右へ4マス、動く床・縦は上へ3マス往復します。
              凧忍者は配置したマスの高さを飛び、炎を落とします。
              坂は緩坂（約26.6°・横2マスで1マス上がる）・45坂（45°・1マス）・急坂（約63.4°・縦2マスで2マス上がる）の3勾配×左右×土/石垣。置いたマスが坂の左上（高い側の段）で、緩坂は右へ1マス、急坂は下へ1マスはみ出します。坂の下端の高さに平地、上端の高さに平地や足場をつなげてください（つながっていない端は段差・落下になり、警告が出ます）。坂を2つ並べるとそのまま登り続けられます。急坂も登れますが遅く、止まると滑り落ちます（緩坂と45坂は止まれます）。敵も坂を登り下りします。土の坂は常に草、石垣の坂は城郭・屋敷・天守閣テーマでは草なしです。
              {dirty ? "（未保存の変更があります）" : ""}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
