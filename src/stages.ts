// Stage definitions: three preset stages plus the custom-stage grid format
// shared by the map editor and the game engine. Everything is data — the
// engine in game.ts just plays whatever StageDef it is handed.

export const TILE = 48;
export const VIEW_W = 960;
export const VIEW_H = 540;
export const GROUND_Y = 444; // top surface of the main ground in presets
export const GRID_ROWS = 12; // editor grid height (12 * 48 = 576)

export type Theme = "town" | "bamboo" | "castle" | "karakuri" | "tenshu";
export type EnemyKind = "ashigaru" | "spear" | "bow" | "gun" | "ninja" | "kite";
export type PresetStageId = "stage1" | "stage2" | "stage3" | "stage4" | "stage5";

// Note: plaster walls (漆喰壁) are NOT solids — they live in
// StageDef.backdropWalls as pass-through background, with the walkable
// tiled roof slab sitting directly on top of them.
export type SolidKind =
  | "ground" | "stone" | "roof" | "crate" | "trapCrate" | "barrel" | "platform";

export interface Solid {
  x: number; y: number; w: number; h: number;
  kind: SolidKind;
  oneWay?: boolean;
  /** Platform flavour: plain planks or a rope suspension bridge. */
  style?: "wood" | "bridge";
  /** Grass cap on top (default true for ground/stone). */
  cap?: boolean;
  /**
   * Slope （坂）: the walkable surface is the straight line from
   * (x, y + slope.left) to (x + w, y + slope.right); the solid body is
   * everything below that line down to y + h. Offsets are px from y.
   * Gradient (rise toward the right, per px run) is
   * (left - right) / w: gentle ±0.5 (about 26.6 degrees), 45 degrees
   * ±1, steep ±2 (about 63.4 degrees). The high end has a vertical
   * face of height h; the low end feathers into the ground.
   */
  slope?: { left: number; right: number };
}

/** Surface y of a slope solid at world x (raw line, unclamped). */
export function slopeSurfaceY(s: Solid, x: number): number {
  if (!s.slope) return s.y;
  const t = s.w > 0 ? (x - s.x) / s.w : 0;
  return s.y + s.slope.left + (s.slope.right - s.slope.left) * t;
}

/** Signed gradient of a slope solid (rise to the right per px run). */
export function slopeGradient(s: Solid): number {
  if (!s.slope || s.w <= 0) return 0;
  return (s.slope.left - s.slope.right) / s.w;
}
export interface Decor { name: string; x: number; y: number; h: number; flip?: boolean; flicker?: boolean }
/** Plaster wall with loopholes (狭間), drawn in the background layer.
 *  No collision: player, enemies and projectiles pass in front of it. */
export interface BackdropWall { x: number; y: number; w: number; h: number }
export interface Hazard { x: number; y: number; w: number; h: number; kind: "spikes" | "water" }
export interface EnemySpawn { kind: EnemyKind; x: number; top: number }

/** Items: だんご / おにぎり (healing) and 小判 (weapon-power currency). */
export type ItemKind = "dango" | "onigiri" | "koban";
/** Placed item: x is the centre, y is the bottom it rests on. */
export interface ItemSpawn { kind: ItemKind; x: number; y: number }

/** Falling spike （落下とげ）: hangs at (x centre, y top); when the player
 *  passes underneath it shakes (telegraph + shadow), then drops,
 *  embeds, and is winched back up on its chain to repeat. */
export interface DropSpikeDef { x: number; y: number }

/** Pop-up spike （出現棘）: a 48x48 anchor cell at (x, y) top-left; iron
 *  stakes periodically thrust out in `dir` (up from a floor, down from a
 *  ceiling, left/right from a wall), then retract. phase staggers them. */
export type PopSpikeDir = "up" | "down" | "left" | "right";
export interface PopSpikeDef { x: number; y: number; dir: PopSpikeDir; phase?: number }

/**
 * Dynamic platform (karakuri gimmicks). "falling": shakes when stood on,
 * then drops away and respawns after a few seconds. "moving": ping-pongs
 * along one axis from its start position, carrying whoever stands on it.
 * Coordinates are the platform's top-left at rest; range is in px.
 */
export interface DynPlatformDef {
  x: number; y: number; w: number;
  kind: "falling" | "moving";
  axis?: "x" | "y";
  range?: number;
  speed?: number;
  phase?: number;
}

export interface StageDef {
  id: string;
  name: string;
  subtitle: string;
  theme: Theme;
  widthTiles: number;
  worldW: number;
  solids: Solid[];
  backdropWalls: BackdropWall[];
  decor: Decor[];
  hazards: Hazard[];
  spawns: EnemySpawn[];
  /** Placed items （だんご / おにぎり / 小判）; they never despawn. */
  items?: ItemSpawn[];
  /** Falling / moving platforms (karakuri stage, custom stages). */
  platforms?: DynPlatformDef[];
  /** Falling spikes that drop when the player passes underneath. */
  dropSpikes?: DropSpikeDef[];
  /** Periodic pop-up stakes (floor / wall / ceiling). */
  popSpikes?: PopSpikeDef[];
  goalX: number;
  goalY: number; // ground top at the goal
  /**
   * Goal style. Every goal is the same wooden gate with a blinking
   * golden doorway. "open" (default): the doorway glows from the start
   * and stepping into it clears the stage. "gate" (karakuri): the gate
   * stays barred shut and only opens (and only clears) once every
   * enemy including the boss is defeated.
   */
  goalKind?: "open" | "gate";
  /** Boss arena: gates close at arenaLeft/arenaRight on trigger. */
  boss?: {
    x: number; top: number; name: string;
    arenaLeft: number; arenaRight: number;
    kind?: "daimyo" | "hanzo";
    /** Intro banner subtitle, e.g. 天守閣 最上階 / からくり屋敷 奥の間. */
    intro?: string;
  };
  /** Darken only the parallax background a touch (stages 3/4/5) so
   *  terrain, actors and background-layer decor stand out. Custom stages
   *  never set this. */
  dimBackground?: boolean;
  /** Veil alpha for dimBackground (default 0.17). Stage 5 uses a
   *  stronger veil so the tenshu backdrop sits darker still. */
  dimBackgroundAlpha?: number;
  startX: number;
  startBottom: number;
}

// ---------------------------------------------------------------------------
// Builder helpers (tile coordinates unless noted)
// ---------------------------------------------------------------------------
class Builder {
  solids: Solid[] = [];
  backdropWalls: BackdropWall[] = [];
  decor: Decor[] = [];
  hazards: Hazard[] = [];
  spawns: EnemySpawn[] = [];
  items: ItemSpawn[] = [];
  platforms: DynPlatformDef[] = [];
  dropSpikes: DropSpikeDef[] = [];
  popSpikes: PopSpikeDef[] = [];

  ground(t0: number, t1: number, top = GROUND_Y, kind: SolidKind = "ground", cap = true) {
    this.solids.push({ x: t0 * TILE, y: top, w: (t1 - t0) * TILE, h: VIEW_H - top + 60, kind, cap });
    return this;
  }
  block(tx: number, ty: number, tw: number, th: number, kind: SolidKind = "stone", cap = true) {
    this.solids.push({ x: tx * TILE, y: ty * TILE, w: tw * TILE, h: th * TILE, kind, cap });
    return this;
  }
  slab(tx: number, top: number, tw: number, kind: SolidKind = "roof") {
    // Tiled roofs are one-way: jump up through them from below, land on top.
    this.solids.push({
      x: tx * TILE, y: top, w: tw * TILE, h: 26, kind, cap: false,
      oneWay: kind === "roof",
    });
    return this;
  }
  /**
   * Castle building: a walkable tiled roof whose underside rests exactly
   * on top of a plaster backdrop wall (same span, 6px eave overhang), so
   * the roof never floats. The wall is background only — everything passes
   * in front of it. The roof is a one-way platform: jump up through it
   * from the ground in front of the wall, land and run on top.
   */
  building(tx: number, roofTop: number, tw: number, groundTop = GROUND_Y) {
    const roofH = 26;
    this.solids.push({
      x: tx * TILE - 6, y: roofTop, w: tw * TILE + 12, h: roofH, kind: "roof",
      cap: false, oneWay: true,
    });
    this.backdropWalls.push({
      x: tx * TILE, y: roofTop + roofH, w: tw * TILE,
      h: groundTop - (roofTop + roofH),
    });
    return this;
  }
  crate(tx: number, groundTop: number, stack = 1) {
    // Full-tile crates (48x48 = TILE): side-by-side crates share an edge
    // with no gap, and stacked crates sit flush.
    for (let i = 0; i < stack; i++)
      this.solids.push({ x: tx * TILE, y: groundTop - TILE * (i + 1), w: TILE, h: TILE, kind: "crate" });
    return this;
  }
  /** Trap crate: same 48x48 footprint as a crate, but a weapon hit
   *  lights its fuse and it explodes a moment later (see game.ts). */
  trapCrate(tx: number, groundTop: number) {
    this.solids.push({ x: tx * TILE, y: groundTop - TILE, w: TILE, h: TILE, kind: "trapCrate" });
    return this;
  }
  barrel(tx: number, groundTop = GROUND_Y) {
    this.solids.push({ x: tx * TILE, y: groundTop - 62, w: 40, h: 62, kind: "barrel" });
    return this;
  }
  platform(tx: number, top: number, tw: number, style: "wood" | "bridge" = "wood") {
    this.solids.push({ x: tx * TILE, y: top, w: tw * TILE, h: 18, kind: "platform", oneWay: true, style });
    return this;
  }
  /**
   * Slope （坂）: rises `rise` px over `wTiles` tiles toward `dir`
   * (1 = up to the right, -1 = up to the left). `highTop` is the
   * surface y at the high end; the body fills down to `bottom`
   * (default: the low end surface, i.e. no fill below it).
   */
  slope(tx: number, highTop: number, wTiles: number, rise: number,
        kind: SolidKind = "ground", dir: 1 | -1 = 1, cap = true,
        bottom = highTop + rise) {
    const w = wTiles * TILE;
    this.solids.push({
      x: tx * TILE, y: highTop, w, h: bottom - highTop, kind, cap,
      slope: dir > 0 ? { left: rise, right: 0 } : { left: 0, right: rise },
    });
    return this;
  }
  /** Moat: stone floor + water surface between two ground segments. */
  moat(t0: number, t1: number) {
    this.solids.push({ x: t0 * TILE, y: 516, w: (t1 - t0) * TILE, h: 84, kind: "stone", cap: false });
    this.hazards.push({ x: t0 * TILE, y: 500, w: (t1 - t0) * TILE, h: 40, kind: "water" });
    return this;
  }
  spikePit(t0: number, t1: number) {
    this.solids.push({ x: t0 * TILE, y: 516, w: (t1 - t0) * TILE, h: 84, kind: "stone", cap: false });
    this.hazards.push({ x: t0 * TILE, y: 488, w: (t1 - t0) * TILE, h: 28, kind: "spikes" });
    return this;
  }
  spikes(tx: number, tw: number, groundTop = GROUND_Y) {
    this.hazards.push({ x: tx * TILE, y: groundTop - 26, w: tw * TILE, h: 26, kind: "spikes" });
    return this;
  }
  deco(name: string, tx: number, groundTop: number, h: number, flip = false) {
    this.decor.push({ name, x: tx * TILE, y: groundTop, h, flip, flicker: name === "torch" || name === "bonfire" });
    return this;
  }
  enemy(kind: EnemyKind, tx: number, top = GROUND_Y) {
    this.spawns.push({ kind, x: tx * TILE, top });
    return this;
  }
  /** Placed item resting on the surface at `top`. */
  item(kind: ItemKind, tx: number, top = GROUND_Y) {
    this.items.push({ kind, x: tx * TILE, y: top });
    return this;
  }
  /** Falling spike hanging with its top at `top` px, centred on tx. */
  dropSpike(tx: number, top: number) {
    this.dropSpikes.push({ x: tx * TILE, y: top });
    return this;
  }
  /** Pop-up stakes anchored in the cell at (tx, ty tiles), thrusting dir. */
  popSpike(tx: number, ty: number, dir: PopSpikeDir, phase = 0) {
    this.popSpikes.push({ x: tx * TILE, y: ty * TILE, dir, phase });
    return this;
  }
  /** Falling floor: shakes underfoot, drops, respawns a few seconds later. */
  falling(tx: number, top: number, tw: number) {
    this.platforms.push({ x: tx * TILE, y: top, w: tw * TILE, kind: "falling" });
    return this;
  }
  /** Moving floor ping-ponging horizontally from tx, rangeTiles to the right. */
  movingH(tx: number, top: number, tw: number, rangeTiles: number, speed = 95) {
    this.platforms.push({
      x: tx * TILE, y: top, w: tw * TILE, kind: "moving",
      axis: "x", range: rangeTiles * TILE, speed,
    });
    return this;
  }
  /** Moving floor ping-ponging vertically upward from top, rangeTiles up. */
  movingV(tx: number, top: number, tw: number, rangeTiles: number, speed = 80) {
    this.platforms.push({
      x: tx * TILE, y: top, w: tw * TILE, kind: "moving",
      axis: "y", range: rangeTiles * TILE, speed,
    });
    return this;
  }
}

// ---------------------------------------------------------------------------
// Stage 1: 城下の道 (the original prototype stage, unchanged layout)
// ---------------------------------------------------------------------------
function stage1(): StageDef {
  const b = new Builder();
  const widthTiles = 106;
  b.ground(0, 19).ground(23, 66).ground(69, widthTiles);
  b.moat(19, 23).moat(66, 69);
  b.platform(19.4, GROUND_Y - 64, 3.2).platform(66.2, GROUND_Y - 64, 2.6);
  b.crate(7.2, GROUND_Y, 1).crate(10.4, GROUND_Y, 2).crate(11.4, GROUND_Y, 1);
  b.barrel(14.6);
  b.block(30, 8, 1, 2).block(31, 7, 1, 3).block(32, 6, 5, 4);
  // Gentle ground slope (rise 48 over 2 tiles, about 26.6 degrees)
  // running up to the first stone block: walk up instead of jumping.
  b.slope(28, 8 * TILE, 2, TILE, "ground", 1, true, GROUND_Y);
  b.crate(35.2, 6 * TILE, 1);
  b.spikes(41, 2.4);
  b.crate(50, GROUND_Y, 1).crate(51.1, GROUND_Y, 2);
  b.platform(52.4, GROUND_Y - 150, 6);
  b.deco("chest", 56.6, GROUND_Y - 150, 46);
  b.crate(76.4, GROUND_Y, 2);
  b.block(78, 6, 2, 4);
  b.crate(81.2, GROUND_Y, 1);
  for (const tx of [3.5, 15.8, 25.5, 44.5, 61.5, 72.5, 84.5]) b.deco("fence", tx, GROUND_Y, 62);
  b.deco("flag", 1.6, GROUND_Y, 118).deco("nobori", 27.5, GROUND_Y, 112).deco("nobori", 88.5, GROUND_Y, 112);
  b.deco("pine", 5.2, GROUND_Y, 104).deco("sakura", 17.4, GROUND_Y, 108)
    .deco("sakura", 47.6, GROUND_Y, 108).deco("pine", 63.8, GROUND_Y, 104)
    .deco("pine", 74.2, GROUND_Y, 104).deco("sakura", 92.5, GROUND_Y, 108);
  b.deco("torch", 24.2, GROUND_Y, 92).deco("bonfire", 59.5, GROUND_Y, 78)
    .deco("lantern", 86.8, GROUND_Y, 84);
  b.item("dango", 46.2).item("onigiri", 54.2, GROUND_Y - 150);
  // 小判 (weapon power) + new traps: trap crates, a falling spike over
  // the approach to the spike bed, pop-up stakes on the open ground.
  b.item("koban", 29, 8 * TILE + TILE / 2)
    .item("koban", 33.5, 6 * TILE).item("koban", 34.5, 6 * TILE)
    .item("koban", 73.5).item("koban", 74.5).item("koban", 75.5);
  b.trapCrate(58.2, GROUND_Y).trapCrate(85.2, GROUND_Y);
  b.dropSpike(39.6, 168);
  b.popSpike(62.5, 8.25, "up", 0.4);
  b.enemy("ashigaru", 16.5).enemy("spear", 25.5).enemy("ashigaru", 34, 6 * TILE)
    .enemy("ashigaru", 44.5).enemy("bow", 48.5).enemy("ashigaru", 55, GROUND_Y - 150)
    .enemy("ninja", 60.5).enemy("spear", 64).enemy("gun", 72.5)
    .enemy("spear", 83.5).enemy("bow", 87.5).enemy("ninja", 90.5).enemy("gun", 93.5);
  return {
    id: "stage1", name: "ステージ1 城下の道", subtitle: "木箱を跳び越え、足軽を斬って門へ",
    theme: "town", widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns, items: b.items,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX: 97.5 * TILE, goalY: GROUND_Y, startX: 120, startBottom: GROUND_Y,
  };
}

// ---------------------------------------------------------------------------
// Stage 2: 竹林の小径 — bamboo grove, moats, spike pits, suspension bridges,
// elevated wooden platforms. Ninja + bow heavy.
// ---------------------------------------------------------------------------
function stage2(): StageDef {
  const b = new Builder();
  const widthTiles = 114;
  b.ground(0, 16).ground(19, 34).ground(37, 74).ground(78, 94).ground(97, widthTiles);
  b.moat(16, 19).spikePit(34, 37).moat(94, 97);
  // Suspension bridge over the first moat, stepping platforms over the spike pit
  b.platform(16.1, GROUND_Y - 58, 2.8, "bridge");
  b.platform(34.3, GROUND_Y - 62, 1.5).platform(35.9, GROUND_Y - 112, 1.4);
  // Long bridge across the gorge (tiles 74-78), slight sag in the middle
  b.platform(74.1, GROUND_Y - 56, 1.9, "bridge")
    .platform(76.1, GROUND_Y - 44, 1.9, "bridge");
  b.platform(94.1, GROUND_Y - 58, 2.8, "bridge");
  // Opening crates / barrel
  b.crate(5.4, GROUND_Y, 1).crate(6.4, GROUND_Y, 2).barrel(11.6);
  // Raised lookout platform with a bowman (climb via crates)
  b.crate(23.4, GROUND_Y, 1).crate(24.5, GROUND_Y, 2);
  b.platform(25.8, GROUND_Y - 144, 4.6);
  b.deco("chest", 29.6, GROUND_Y - 144, 46);
  b.spikes(30.5, 1.8);
  // Bamboo platforms mid-stage
  b.crate(41.2, GROUND_Y, 2);
  b.platform(42.6, GROUND_Y - 138, 4.2).platform(47.4, GROUND_Y - 188, 3.6);
  b.barrel(52.4);
  // Steep ground slope (rise 96 over 1 tile, about 63.4 degrees) up to
  // the crate stack, then the long platform. Climbable, but slow, and
  // standing still on it slides back down.
  b.slope(58.2, GROUND_Y - 96, 1, 96, "ground", 1, true, GROUND_Y);
  b.crate(59.3, GROUND_Y, 2);
  b.platform(60.6, GROUND_Y - 150, 6);
  b.spikes(68.5, 2.2);
  b.crate(71.6, GROUND_Y, 1);
  // Stone ledge before the final stretch
  b.crate(81.8, GROUND_Y, 2);
  b.block(83, 6, 5, 4);
  b.crate(92.2, GROUND_Y, 1).barrel(90.4);
  // Decor: dense bamboo, lanterns, banners, gate
  for (const tx of [2.8, 4.4, 8.8, 13.8, 20.6, 22.2, 28.8, 33.2, 38.6, 40.2, 45.8,
    50.6, 54.4, 57.2, 64.8, 67.4, 73.2, 79.8, 82.6, 89.2, 93.4, 98.6, 101.4, 105.8, 110.6])
    b.deco("bamboo", tx, GROUND_Y, 150 + ((tx * 7) % 3) * 22);
  for (const tx of [10.2, 44.4, 70.2, 100.2]) b.deco("fence", tx, GROUND_Y, 62);
  b.deco("flag", 1.5, GROUND_Y, 118).deco("nobori", 39.4, GROUND_Y, 112)
    .deco("nobori", 103.8, GROUND_Y, 112).deco("lantern", 19.8, GROUND_Y, 84)
    // Lantern stands on the far bank (ground resumes at 78), not over the gorge.
    .deco("lantern", 78.7, GROUND_Y, 84).deco("torch", 62.4, GROUND_Y, 92)
    .deco("bonfire", 88.7, GROUND_Y, 78).deco("pine", 53.8, GROUND_Y, 104)
    .deco("sakura", 108.4, GROUND_Y, 108);
  b.item("onigiri", 26.8, GROUND_Y - 144).item("dango", 67.2);
  b.item("koban", 44.5, GROUND_Y - 138).item("koban", 45.5, GROUND_Y - 138)
    .item("koban", 88).item("koban", 89);
  b.trapCrate(54.2, GROUND_Y).trapCrate(100.6, GROUND_Y);
  b.dropSpike(66.8, 168);
  b.popSpike(86.5, 8.25, "up", 1.1).popSpike(83, 8.25, "left", 0.2);
  // Enemies: ninja 5, bow 6, ashigaru 5
  b.enemy("ashigaru", 9).enemy("bow", 13.8).enemy("ninja", 21.6)
    .enemy("bow", 27.6, GROUND_Y - 144).enemy("ashigaru", 32.8)
    .enemy("ninja", 39.2).enemy("bow", 48.8, GROUND_Y - 188)
    .enemy("ninja", 56.4).enemy("bow", 63.4, GROUND_Y - 150)
    .enemy("ashigaru", 66.2).enemy("bow", 80.4).enemy("ninja", 85.6, 6 * TILE)
    .enemy("ashigaru", 90.8).enemy("ninja", 99.4).enemy("bow", 102.2)
    .enemy("ashigaru", 104.6);
  return {
    id: "stage2", name: "ステージ2 竹林の小径", subtitle: "吊り橋と足場を渡る。忍者と弓足軽に注意",
    theme: "bamboo", widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns, items: b.items,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX: 107.8 * TILE, goalY: GROUND_Y, startX: 120, startBottom: GROUND_Y,
  };
}


// ---------------------------------------------------------------------------
// Stage 3: からくり屋敷 — trick mansion interior inserted between the
// bamboo grove and the castle. Falling floors over a lower storey, moving
// floors, kite-riding ninja dropping fire, and the boss 半蔵 at the end.
// The goal is a gate that only opens once every enemy is defeated, so the
// whole stage is backtrackable: pits have a lower floor you can jump out
// of, falling floors respawn, moving floors keep running both ways.
// ---------------------------------------------------------------------------
function stageKarakuri(): StageDef {
  const b = new Builder();
  const widthTiles = 118;
  const LOWER = 520; // lower-storey floor top under the pits
  const floor = (t0: number, t1: number, top = GROUND_Y) =>
    b.ground(t0, t1, top, "stone", false);
  // Main floor with pit gaps (20-30, 38-48, 72-80) over the lower
  // storey. Spikes line the pit bottoms under the falling / moving
  // floors, so dropping in costs 1 HP — but a safe strip of bare floor
  // is left at each pit edge: land or knock back there, then jump the
  // 76px back up to the main floor (or onto the respawned falling
  // floors), so a fall is never a soft-lock.
  floor(0, 20); floor(30, 38); floor(48, 72); floor(80, widthTiles);
  floor(20, 30, LOWER); floor(38, 48, LOWER); floor(72, 80, LOWER);
  b.spikes(21, 8, LOWER); // under falling floors B (safe: 20-21, 29-30)
  b.spikes(39, 8, LOWER); // under moving floor C (safe: 38-39, 47-48)
  b.spikes(73, 5, LOWER); // under falling floors D (safe: 72-73, 78-80)
  // A: entrance hall
  b.crate(6.2, GROUND_Y, 1).crate(7.3, GROUND_Y, 2).barrel(9.6);
  b.platform(11, GROUND_Y - 142, 4.2);
  b.deco("chest", 14.2, GROUND_Y - 142, 46);
  // B: falling-floor corridor over the first pit + kite ninja overhead
  b.falling(20.5, GROUND_Y, 2.7).falling(23.7, GROUND_Y, 2.7).falling(26.9, GROUND_Y, 2.7);
  // C: moving floor across the great hall pit, then a vertical lift to a
  // high walkway (gunner + chest)
  b.movingH(38.4, GROUND_Y - 4, 3, 6.4, 92);
  b.movingV(50.2, GROUND_Y - 6, 2.6, 3.9, 78);
  b.platform(53.2, GROUND_Y - 194, 4.6);
  b.deco("chest", 56.8, GROUND_Y - 194, 46);
  b.crate(58.6, GROUND_Y, 1).barrel(62.4);
  // D: gear room — falling floors, then a static step, kite ninja overhead
  b.falling(72.5, GROUND_Y, 2.7).falling(75.7, GROUND_Y, 2.7);
  b.platform(78.8, GROUND_Y - 58, 1.6);
  // E: corridor to the boss arena
  b.crate(82.2, GROUND_Y, 1).crate(83.3, GROUND_Y, 2);
  b.platform(84.6, GROUND_Y - 148, 4);
  b.barrel(89.4);
  // F: Hanzo arena — two one-way platforms for dodging fire / chain sickle
  b.platform(95.6, GROUND_Y - 148, 3.6).platform(103.6, GROUND_Y - 148, 3.6);
  // Decor: gears, andon lamps, scrolls, armor, fusuma behind the goal gate.
  // All background (no collision), so backtracking is never blocked.
  b.deco("gear", 4.6, GROUND_Y - 120, 150).deco("andon", 2.4, GROUND_Y, 66)
    .deco("kakejiku", 10.4, GROUND_Y - 64, 150).deco("yoroi", 18.6, GROUND_Y, 124)
    .deco("gear", 33.4, GROUND_Y - 130, 170).deco("andon", 31.2, GROUND_Y, 66)
    .deco("shokudai", 36.4, GROUND_Y, 96)
    .deco("gear", 44.6, GROUND_Y - 110, 140).deco("andon", 49.2, GROUND_Y, 66)
    .deco("kakejiku", 60.8, GROUND_Y - 64, 150).deco("gear", 66.4, GROUND_Y - 130, 170)
    .deco("andon", 69.8, GROUND_Y, 66).deco("yoroi", 81.4, GROUND_Y, 124)
    .deco("gear", 87.6, GROUND_Y - 120, 150).deco("andon", 90.6, GROUND_Y, 66)
    .deco("gear", 98.4, GROUND_Y - 140, 180).deco("andon", 93.2, GROUND_Y, 66)
    .deco("kakejiku", 101.4, GROUND_Y - 64, 150)
    .deco("gear", 108.6, GROUND_Y - 130, 170).deco("andon", 110.8, GROUND_Y, 66)
    .deco("fusuma", 115.6, GROUND_Y, 188);
  b.item("dango", 66.2).item("onigiri", 88.6);
  b.item("koban", 12.2, GROUND_Y - 142).item("koban", 13.2, GROUND_Y - 142)
    .item("koban", 91.4).item("koban", 92.4);
  b.trapCrate(63.8, GROUND_Y).trapCrate(70.4, GROUND_Y);
  b.dropSpike(35.5, 156).dropSpike(68.5, 156);
  b.popSpike(59.7, 8.25, "up", 0.7).popSpike(90.8, 8.25, "left", 1.6)
    .popSpike(55, 3, "down", 0.1);
  // Enemies (13 + boss). Kite ninja body top ~196px: reachable with a jump
  // slash from the floor/platforms below, and easily with gun / bomb.
  b.enemy("ashigaru", 13).enemy("bow", 12.2, GROUND_Y - 142)
    .enemy("spear", 17.6)
    .enemy("kite", 24.6, 196).enemy("ninja", 34.6)
    .enemy("ashigaru", 49.6)
    .enemy("gun", 54.6, GROUND_Y - 194).enemy("spear", 56.4)
    .enemy("ninja", 60.6)
    .enemy("kite", 75.2, 196).enemy("bow", 80.8)
    .enemy("ashigaru", 86.4).enemy("bow", 85.8, GROUND_Y - 148);
  return {
    id: "stage3", name: "ステージ3 からくり屋敷",
    subtitle: "落ちる床・動く床・凧忍者の炎を越え、半蔵を倒して門を開け",
    theme: "karakuri", dimBackground: true, widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor,
    hazards: b.hazards, spawns: b.spawns, items: b.items, platforms: b.platforms,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX: 113.4 * TILE, goalY: GROUND_Y, goalKind: "gate",
    startX: 120, startBottom: GROUND_Y,
    boss: {
      x: 105 * TILE, top: GROUND_Y, name: "半蔵", kind: "hanzo",
      intro: "からくり屋敷 奥の間",
      arenaLeft: 91 * TILE, arenaRight: 112 * TILE,
    },
  };
}

// ---------------------------------------------------------------------------
// Stage 4: 城郭・石垣 — stone ground, plaster backdrop walls with tiled
// roofs resting on them to run on, turrets (櫓) and the castle gate.
// Spear + gun heavy.
// ---------------------------------------------------------------------------
function stageCastle(): StageDef {
  const b = new Builder();
  const widthTiles = 120;
  const stoneGround = (t0: number, t1: number) => b.ground(t0, t1, GROUND_Y, "stone", false);
  stoneGround(0, 20); stoneGround(23, 44); stoneGround(47, 68);
  stoneGround(71, 92); stoneGround(95, widthTiles);
  b.moat(20, 23).spikePit(44, 47).moat(68, 71).moat(92, 95);
  b.platform(20.1, GROUND_Y - 58, 2.8, "bridge");
  b.platform(68.1, GROUND_Y - 58, 2.8, "bridge");
  b.platform(92.1, GROUND_Y - 58, 2.8, "bridge");
  // Courtyard crates, then a plaster-walled building: the white wall is
  // background (walk in front of it on the ground), its tiled roof rests
  // directly on the wall top and is the high road (climb the crate stack).
  b.crate(5.6, GROUND_Y, 1).barrel(9.8).crate(11.4, GROUND_Y, 2);
  b.building(12.5, 6 * TILE, 6);
  b.crate(18.6, GROUND_Y, 1);
  // Roof run: climb crates onto the roofs of two more buildings, hop the
  // gap between them, drop past the spike pit. Ground route passes in
  // front of both white walls.
  // 45-degree stone slope (rise 96 over 2 tiles, no grass in the
  // castle) up toward the roof run; jump the last gap onto the roof.
  b.slope(24.6, GROUND_Y - 96, 2, 96, "stone", 1, false, GROUND_Y);
  b.building(27.6, GROUND_Y - 144, 7.4);
  b.building(36.2, GROUND_Y - 168, 7.8);
  // Second roof section: platform hop onto a building roof
  b.platform(49.4, GROUND_Y - 96, 2.6);
  b.building(52.4, 6 * TILE - 24, 6);
  b.spikes(62.5, 2.2);
  b.crate(65.6, GROUND_Y, 2);
  // Turret (櫓) platform route — optional high road with a chest
  b.platform(79.4, GROUND_Y - 96, 2.4).platform(82.2, GROUND_Y - 168, 2.4)
    .platform(84.8, GROUND_Y - 240, 3.4);
  b.deco("chest", 86.8, GROUND_Y - 240, 46);
  b.crate(89.6, GROUND_Y, 1).barrel(87.8);
  // Final building before the gate (roof = high road, wall = background)
  b.crate(96.2, GROUND_Y, 2);
  b.building(97.4, 6 * TILE - 26, 3.6);
  b.crate(101.8, GROUND_Y, 1);
  // Decor: turrets, banners, lanterns, gate
  b.deco("yagura", 4.2, GROUND_Y, 196).deco("yagura", 85.8, GROUND_Y, 252)
    .deco("yagura", 115.4, GROUND_Y, 216);
  b.deco("flag", 1.5, GROUND_Y, 118).deco("nobori", 24.2, GROUND_Y, 112)
    .deco("nobori", 60.4, GROUND_Y, 112).deco("nobori", 109.6, GROUND_Y, 112)
    // Lanterns stand on the stone banks beside each moat / spike pit
    // (pits at 20-23, 44-47, 68-71, 92-95), never floating over the water.
    .deco("lantern", 19.2, GROUND_Y, 84).deco("lantern", 47.7, GROUND_Y, 84)
    .deco("lantern", 71.7, GROUND_Y, 84).deco("lantern", 95.55, GROUND_Y, 84)
    .deco("torch", 33.4, GROUND_Y, 92).deco("torch", 75.4, GROUND_Y, 92)
    .deco("pine", 7.4, GROUND_Y, 104).deco("sakura", 57.4, GROUND_Y, 108)
    .deco("sakura", 114.6, GROUND_Y, 108);
  for (const tx of [16.8, 40.4, 66.8, 90.8]) b.deco("fence", tx, GROUND_Y, 62);
  b.item("dango", 59.2).item("onigiri", 104.6);
  b.item("koban", 29.5, GROUND_Y - 144).item("koban", 30.5, GROUND_Y - 144)
    .item("koban", 85.2, GROUND_Y - 240);
  b.trapCrate(58.8, GROUND_Y).trapCrate(107.8, GROUND_Y);
  b.dropSpike(60.5, 168).dropSpike(100.6, 168);
  b.popSpike(74.6, 8.25, "up", 0.9).popSpike(71.2, 8.25, "left", 0.3);
  // Enemies: spear 6, gun 5, ninja 2, ashigaru 4
  b.enemy("ashigaru", 8.2).enemy("spear", 16, 6 * TILE).enemy("gun", 24.6)
    .enemy("spear", 31.4, GROUND_Y - 144).enemy("spear", 38.6)
    .enemy("gun", 41.6, GROUND_Y - 168).enemy("ashigaru", 50.4)
    .enemy("spear", 55.4, 6 * TILE - 24).enemy("gun", 61.2)
    .enemy("gun", 73.2).enemy("spear", 76.6).enemy("ninja", 86.2, GROUND_Y - 240)
    .enemy("ashigaru", 88.8).enemy("spear", 99, 6 * TILE - 26).enemy("gun", 103.4)
    .enemy("ninja", 106.2).enemy("spear", 108.8);
  return {
    id: "stage4", name: "ステージ4 城郭・石垣", subtitle: "瓦屋根を駆け、槍と鉄砲をかいくぐって城門へ",
    theme: "castle", dimBackground: true, widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns, items: b.items,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX: 112.8 * TILE, goalY: GROUND_Y, startX: 120, startBottom: GROUND_Y,
  };
}


// ---------------------------------------------------------------------------
// Stage 5: 天守閣・大名戦 — short indoor corridor, then the daimyo boss
// arena. Indoor theme ("tenshu"): plaster walls, pillars, byobu screens,
// crest banners, tatami floor (drawn in canvasArt).
// ---------------------------------------------------------------------------
function stageTenshu(): StageDef {
  const b = new Builder();
  const widthTiles = 66;
  // Tatami / board floor the whole way (stone kind, no grass cap).
  b.ground(0, widthTiles, GROUND_Y, "stone", false);
  // Corridor: crates to hop, a raised platform, a few guards.
  b.crate(6.4, GROUND_Y, 1).crate(7.5, GROUND_Y, 2).barrel(12.6);
  b.platform(15.4, GROUND_Y - 142, 4.6);
  b.deco("chest", 18.6, GROUND_Y - 142, 46);
  b.crate(24.4, GROUND_Y, 1).barrel(28.6);
  // Indoor dressing only — no flags / stone lanterns / torches inside the
  // castle. Andon lamps, candle stands, hanging scrolls, a sword stand,
  // displayed armor, a writing desk, bonsai, tea set, brazier and a byobu
  // screen. All background decor (no collision), so neither the player nor
  // the daimyo is ever blocked by them. Scrolls hang above the floor.
  b.deco("andon", 2.3, GROUND_Y, 66)
    .deco("kakejiku", 4.7, GROUND_Y - 64, 150)
    .deco("katanakake", 10.9, GROUND_Y, 58)
    .deco("shokudai", 14.1, GROUND_Y, 96)
    .deco("bundai", 22.5, GROUND_Y, 52)
    .deco("yoroi", 26.3, GROUND_Y, 124)
    .deco("andon", 31.1, GROUND_Y, 66)
    // Arena: dressing kept toward the walls / edges so the centre stays
    // visually clear for the daimyo's movement and dash.
    .deco("andon", 34.7, GROUND_Y, 66)
    .deco("byobu", 37.8, GROUND_Y, 112)
    .deco("bonsai", 44.7, GROUND_Y, 58)
    .deco("kakejiku", 47.4, GROUND_Y - 64, 150)
    .deco("hibachi", 49.7, GROUND_Y, 46)
    .deco("yoroi", 56.9, GROUND_Y, 124)
    .deco("andon", 58.7, GROUND_Y, 66)
    .deco("chaki", 60.6, GROUND_Y, 48)
    .deco("fusuma", 63.4, GROUND_Y, 168);
  // Wooden platforms in the arena for dodging the dash / arrow rain, raised
  // clear of head height (one-way: jump up through them from below). No
  // crates in the arena — the centre stays open so the daimyo can chase
  // and dash across the whole floor unobstructed.
  b.platform(40.4, GROUND_Y - 148, 3.6).platform(50.4, GROUND_Y - 148, 3.6);
  b.item("dango", 21.8).item("onigiri", 30.6);
  b.item("koban", 16.4, GROUND_Y - 142).item("koban", 17.4, GROUND_Y - 142)
    .item("koban", 31.9);
  b.trapCrate(29.8, GROUND_Y);
  b.dropSpike(19.5, 156);
  b.popSpike(23.2, 8.25, "up", 0.5).popSpike(32.8, 8.25, "left", 1.3);
  b.enemy("ashigaru", 10.2).enemy("spear", 20.4).enemy("ashigaru", 27.2);
  return {
    id: "stage5", name: "ステージ5 天守閣・大名戦",
    subtitle: "天守閣の奥で大名と決戦。武器を使い分けて挑め",
    theme: "tenshu", dimBackground: true, dimBackgroundAlpha: 0.32, widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns, items: b.items,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX: 61.6 * TILE, goalY: GROUND_Y, startX: 120, startBottom: GROUND_Y,
    boss: {
      x: 52 * TILE, top: GROUND_Y, name: "大名・鬼武蔵", kind: "daimyo",
      intro: "天守閣 最上階",
      arenaLeft: 33.6 * TILE, arenaRight: 59.4 * TILE,
    },
  };
}

export const PRESET_STAGES: StageDef[] = [
  stage1(), stage2(), stageKarakuri(), stageCastle(), stageTenshu(),
];

export function presetStage(id: PresetStageId): StageDef {
  return PRESET_STAGES.find((s) => s.id === id) ?? PRESET_STAGES[0]!;
}

// ---------------------------------------------------------------------------
// Custom stages (map editor grid)
// ---------------------------------------------------------------------------
export type CellKind =
  | "ground" | "groundBare" | "stone" | "stoneBare" | "roof" | "wall"
  | "slopeGroundGentleR" | "slopeGroundGentleL"
  | "slopeGround45R" | "slopeGround45L"
  | "slopeGroundSteepR" | "slopeGroundSteepL"
  | "slopeStoneGentleR" | "slopeStoneGentleL"
  | "slopeStone45R" | "slopeStone45L"
  | "slopeStoneSteepR" | "slopeStoneSteepL"
  | "crate" | "trapCrate" | "barrel" | "platform" | "bridge"
  | "spikes" | "water" | "fence" | "bamboo" | "pine" | "sakura" | "torch" | "flag"
  | "andon" | "kakejiku" | "yoroi" | "gear"
  | "nobori" | "bonfire" | "lantern" | "chest" | "yagura" | "shokudai"
  | "katanakake" | "byobu" | "bundai" | "bonsai" | "chaki" | "hibachi" | "fusuma"
  | "falling" | "movingH" | "movingV"
  | "dropSpike" | "spikeUp" | "spikeDown" | "spikeLeft" | "spikeRight"
  | ItemKind
  | EnemyKind | "start" | "goal";

/**
 * Editor layers. One cell can hold one item per layer, so a background
 * prop, terrain, an enemy and a healing item can share the same square:
 * - background: pass-through decor + plaster walls (drawn first)
 * - terrain: solids, hazards and gimmick platforms
 * - enemy: enemy spawns plus the start / goal markers
 * - item: placed items （だんご / おにぎり / 小判）
 */
export type LayerId = "background" | "terrain" | "enemy" | "item";
export type LayerCells = Record<LayerId, Record<string, CellKind>>;

export const BACKGROUND_KINDS: CellKind[] = [
  "wall", "fence", "bamboo", "pine", "sakura", "torch", "flag", "nobori",
  "bonfire", "lantern", "chest", "yagura", "andon", "kakejiku", "yoroi",
  "gear", "shokudai", "katanakake", "byobu", "bundai", "bonsai", "chaki",
  "hibachi", "fusuma",
];
export const TERRAIN_KINDS: CellKind[] = [
  "ground", "groundBare", "stone", "stoneBare", "roof", "crate", "trapCrate",
  "slopeGroundGentleR", "slopeGroundGentleL", "slopeGround45R", "slopeGround45L",
  "slopeGroundSteepR", "slopeGroundSteepL", "slopeStoneGentleR", "slopeStoneGentleL",
  "slopeStone45R", "slopeStone45L", "slopeStoneSteepR", "slopeStoneSteepL",
  "barrel", "platform", "bridge",
  "spikes", "water", "falling", "movingH", "movingV",
  "dropSpike", "spikeUp", "spikeDown", "spikeLeft", "spikeRight",
];

export const ITEM_KINDS: ItemKind[] = ["dango", "onigiri", "koban"];

/**
 * Slope tiles （坂） for the editor. One placed cell is the anchor
 * (top-left of the footprint); the slope body extends over its
 * footprint from there:
 * - gentle 緩坂: 2 tiles wide x 1 tall, rise 1/2 tile per tile
 *   (gradient 0.5, about 26.6 degrees). Two in a row climb 1 tile.
 * - 45坂: 1 x 1 tile, rise 1 tile (gradient 1, 45 degrees).
 * - steep 急坂: 1 wide x 2 tall, rise 2 tiles (gradient 2, about
 *   63.4 degrees). Climbable but slow; standing still slides down.
 * R rises toward the right, L toward the left. The anchor row is the
 * high end's row: e.g. a gentle R slope anchored at row 8 connects
 * ground whose top is row 9 (low end, left) to a ledge whose top is
 * row 8 (high end, right). Grass: ground slopes always carry grass;
 * stone slopes carry grass only in the town / bamboo themes (the
 * same rule as flat stone), so castle / karakuri / tenshu stone
 * slopes are bare. There is no separate bare-ground slope variant.
 */
export type SlopeSteepness = "gentle" | "45" | "steep";
export interface SlopeCellInfo {
  material: "ground" | "stone";
  steepness: SlopeSteepness;
  /** 1 = rises to the right, -1 = rises to the left. */
  dir: 1 | -1;
  /** Footprint in tiles from the anchor cell. */
  wTiles: number;
  hTiles: number;
  /** Rise in px across the footprint. */
  rise: number;
  gradient: number;
  angleDeg: number;
}
function slopeInfo(
  material: "ground" | "stone", steepness: SlopeSteepness, dir: 1 | -1,
): SlopeCellInfo {
  const dims = steepness === "gentle"
    ? { wTiles: 2, hTiles: 1, rise: TILE }
    : steepness === "45"
      ? { wTiles: 1, hTiles: 1, rise: TILE }
      : { wTiles: 1, hTiles: 2, rise: TILE * 2 };
  const gradient = dims.rise / (dims.wTiles * TILE);
  return {
    material, steepness, dir, ...dims, gradient,
    angleDeg: Math.round(Math.atan(gradient) * 1800 / Math.PI) / 10,
  };
}
export const SLOPE_CELLS: Partial<Record<CellKind, SlopeCellInfo>> = {
  slopeGroundGentleR: slopeInfo("ground", "gentle", 1),
  slopeGroundGentleL: slopeInfo("ground", "gentle", -1),
  slopeGround45R: slopeInfo("ground", "45", 1),
  slopeGround45L: slopeInfo("ground", "45", -1),
  slopeGroundSteepR: slopeInfo("ground", "steep", 1),
  slopeGroundSteepL: slopeInfo("ground", "steep", -1),
  slopeStoneGentleR: slopeInfo("stone", "gentle", 1),
  slopeStoneGentleL: slopeInfo("stone", "gentle", -1),
  slopeStone45R: slopeInfo("stone", "45", 1),
  slopeStone45L: slopeInfo("stone", "45", -1),
  slopeStoneSteepR: slopeInfo("stone", "steep", 1),
  slopeStoneSteepL: slopeInfo("stone", "steep", -1),
};
export const SLOPE_KINDS = Object.keys(SLOPE_CELLS) as CellKind[];

export function layerOfKind(kind: CellKind): LayerId {
  if (BACKGROUND_KINDS.includes(kind)) return "background";
  if (TERRAIN_KINDS.includes(kind)) return "terrain";
  if ((ITEM_KINDS as string[]).includes(kind)) return "item";
  return "enemy";
}

export function emptyLayers(): LayerCells {
  return { background: {}, terrain: {}, enemy: {}, item: {} };
}

/**
 * Accept both the layered format and the legacy flat { "x,y": kind } map
 * (saved before layers existed), distributing legacy cells by kind.
 */
export function normalizeLayers(raw: unknown): LayerCells {
  const out = emptyLayers();
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  const layered = ["background", "terrain", "enemy", "item"].some(
    (k) => obj[k] && typeof obj[k] === "object",
  );
  if (layered) {
    for (const layer of ["background", "terrain", "enemy", "item"] as LayerId[]) {
      const cells = obj[layer];
      if (cells && typeof cells === "object")
        for (const [key, kind] of Object.entries(cells as Record<string, unknown>))
          if (typeof kind === "string") out[layer][key] = kind as CellKind;
    }
  } else {
    for (const [key, kind] of Object.entries(obj))
      if (typeof kind === "string")
        out[layerOfKind(kind as CellKind)][key] = kind as CellKind;
  }
  return out;
}

export interface CustomStageData {
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: LayerCells;
}

export const ENEMY_CELL_KINDS: EnemyKind[] = ["ashigaru", "spear", "bow", "gun", "ninja", "kite"];

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

/** Starter map for a new custom stage: flat ground, start and goal placed. */
export function defaultCustomStage(): CustomStageData {
  const widthTiles = 72;
  const cells = emptyLayers();
  for (let x = 0; x < widthTiles; x++) {
    cells.terrain[cellKey(x, 9)] = "ground";
    cells.terrain[cellKey(x, 10)] = "ground";
    cells.terrain[cellKey(x, 11)] = "ground";
  }
  cells.enemy[cellKey(2, 8)] = "start";
  cells.enemy[cellKey(widthTiles - 4, 8)] = "goal";
  cells.terrain[cellKey(8, 8)] = "crate";
  cells.item[cellKey(11, 8)] = "dango";
  cells.enemy[cellKey(14, 8)] = "ashigaru";
  cells.background[cellKey(20, 8)] = "pine";
  return { name: "マイステージ", theme: "town", widthTiles, cells };
}

export interface CustomValidation { errors: string[]; warnings: string[] }

export function validateCustomStage(data: CustomStageData): CustomValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const entries = (Object.values(data.cells) as Record<string, CellKind>[])
    .flatMap((layer) => Object.entries(layer));
  const starts = entries.filter(([, k]) => k === "start");
  const goals = entries.filter(([, k]) => k === "goal");
  const enemies = entries.filter(([, k]) => (ENEMY_CELL_KINDS as string[]).includes(k));
  const solids = entries.filter(([, k]) =>
    ["ground", "groundBare", "stone", "stoneBare", "roof", "crate", "trapCrate",
     "barrel", "platform", "bridge", "falling", "movingH", "movingV",
     ...SLOPE_KINDS].includes(k));
  if (starts.length === 0) errors.push("スタート地点がありません。パレットの「スタート」を配置してください");
  if (starts.length > 1) errors.push("スタート地点は1つだけにしてください");
  if (goals.length === 0) errors.push("ゴール（門）がありません。パレットの「ゴール」を配置してください");
  if (goals.length > 1) errors.push("ゴールは1つだけにしてください");
  if (solids.length === 0) errors.push("地面や足場がありません");
  if (enemies.length > 60) errors.push("敵が多すぎます（最大60体）");
  const items = entries.filter(([, k]) => (ITEM_KINDS as string[]).includes(k));
  if (items.length > 90) errors.push("アイテムが多すぎます（最大90個）");
  const parse = (key: string) => key.split(",").map(Number) as [number, number];
  if (starts.length === 1 && goals.length === 1) {
    const [sx] = parse(starts[0]![0]);
    const [gx] = parse(goals[0]![0]);
    if (gx <= sx) errors.push("ゴールはスタートより右に配置してください");
  }
  const footing = (key: string) => {
    const [x, y] = parse(key);
    for (let dy = 1; dy <= 4; dy++) {
      const below = data.cells.terrain[cellKey(x, y + dy)];
      if (below && ["ground", "groundBare", "stone", "stoneBare", "roof", "crate",
        "trapCrate", "barrel", "platform", "bridge", "falling", "movingH", "movingV",
        ...SLOPE_KINDS].includes(below))
        return true;
    }
    return false;
  };
  if (starts.length === 1 && !footing(starts[0]![0]))
    warnings.push("スタートの真下に足場がありません（落下から始まります）");
  if (goals.length === 1 && !footing(goals[0]![0]))
    warnings.push("ゴールの真下に足場がありません");
  // Slope placement checks. A slope anchor's footprint can cover
  // neighbouring cells (gentle: 2 wide, steep: 2 tall); terrain painted
  // inside the footprint overlaps the slope body, and a footprint that
  // leaves the grid hangs off the map. Each end of the slope surface
  // should meet flat ground, a ledge, a platform or another slope at
  // the same height, otherwise that end is a step / drop (sometimes
  // intended, e.g. a one-way drop, so this is a warning, not an error).
  const slopeCells = Object.entries(data.cells.terrain)
    .filter(([, k]) => SLOPE_CELLS[k]);
  if (slopeCells.length > 0) {
    let overlap = false;
    let offGrid = false;
    for (const [key, kind] of slopeCells) {
      const info = SLOPE_CELLS[kind]!;
      const [x, y] = parse(key);
      if (x + info.wTiles > data.widthTiles || y + info.hTiles > GRID_ROWS)
        offGrid = true;
      for (let dy = 0; dy < info.hTiles; dy++)
        for (let dx = 0; dx < info.wTiles; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (data.cells.terrain[cellKey(x + dx, y + dy)]) overlap = true;
        }
    }
    if (overlap)
      warnings.push("坂の範囲（緩坂は横2マス・急坂は縦2マス）に他の地形が重なっています");
    if (offGrid)
      warnings.push("坂がマップの外にはみ出しています");
    // Endpoint connection, checked against the converted solids so
    // merged ground runs, platforms and other slopes all count.
    const stage = customToStage(data);
    const surfaceNear = (x: number, y: number, except: Solid): number | null => {
      let best: number | null = null;
      for (const sol of stage.solids) {
        if (sol === except) continue;
        if (x < sol.x || x > sol.x + sol.w) continue;
        const top = sol.slope ? slopeSurfaceY(sol, x) : sol.y;
        if (best === null || Math.abs(top - y) < Math.abs(best - y)) best = top;
      }
      return best;
    };
    let disconnected = 0;
    for (const sol of stage.solids) {
      if (!sol.slope) continue;
      for (const endX of [sol.x, sol.x + sol.w]) {
        const endY = slopeSurfaceY(sol, endX);
        const outward = endX === sol.x ? endX - 3 : endX + 3;
        const near = surfaceNear(outward, endY, sol);
        // Connected when the neighbouring surface is at the same
        // height (flat / ledge / continuing slope), or a little below
        // the high end (a small step down you can walk off). A surface
        // far below, far above, or missing entirely is a drop / wall.
        if (near === null || near < endY - 4 || near > endY + TILE + 4)
          disconnected++;
      }
    }
    if (disconnected > 0)
      warnings.push(
        `坂の端${disconnected}か所が平地や別の坂につながっていません（段差や落下になります。上下端の高さに合わせて平地を置いてください）`,
      );
  }
  return { errors, warnings };
}

const DECOR_HEIGHTS: Record<string, number> = {
  fence: 62, bamboo: 168, pine: 104, sakura: 108, torch: 92, flag: 118,
  andon: 66, kakejiku: 150, yoroi: 124, gear: 132,
  nobori: 112, bonfire: 78, lantern: 84, chest: 46, yagura: 196,
  shokudai: 96, katanakake: 58, byobu: 112, bundai: 52, bonsai: 58,
  chaki: 48, hibachi: 46, fusuma: 188,
};

/** Convert an editor grid into a playable StageDef. */
export function customToStage(data: CustomStageData, id = "custom"): StageDef {
  const b = new Builder();
  const { widthTiles } = data;
  const cells = normalizeLayers(data.cells);
  const terrain = cells.terrain;
  const background = cells.background;
  const enemyLayer = cells.enemy;
  const itemLayer = cells.item;
  let startX = 120;
  let startBottom = GROUND_Y;
  let goalX = (widthTiles - 3) * TILE;
  let goalY = GROUND_Y;

  // Merge horizontal runs of the same terrain kind per row.
  const mergeable: Partial<Record<CellKind, SolidKind>> = {
    ground: "ground", groundBare: "ground",
    stone: "stone", stoneBare: "stone", roof: "roof",
  };
  // Merged cells are tracked per layer: the same square can hold a wall
  // (background) and a crate (terrain) at once.
  const consumedBg = new Set<string>();
  const consumedTerrain = new Set<string>();

  // Plaster wall cells merge into backdrop rectangles (background only, no
  // collision) so a wall painted under a roof row reads as one building:
  // the roof row's underside is exactly the wall rectangle's top edge.
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < widthTiles; x++) {
      if (background[cellKey(x, y)] !== "wall" || consumedBg.has(cellKey(x, y))) continue;
      let endX = x + 1;
      while (endX < widthTiles && background[cellKey(endX, y)] === "wall"
        && !consumedBg.has(cellKey(endX, y))) endX++;
      let endY = y + 1;
      outer: while (endY < GRID_ROWS) {
        for (let i = x; i < endX; i++)
          if (background[cellKey(i, endY)] !== "wall" || consumedBg.has(cellKey(i, endY)))
            break outer;
        endY++;
      }
      for (let j = y; j < endY; j++)
        for (let i = x; i < endX; i++) consumedBg.add(cellKey(i, j));
      b.backdropWalls.push({
        x: x * TILE, y: y * TILE, w: (endX - x) * TILE, h: (endY - y) * TILE,
      });
    }
  }

  for (let y = 0; y < GRID_ROWS; y++) {
    let x = 0;
    while (x < widthTiles) {
      const kind = terrain[cellKey(x, y)];
      const solidKind = kind ? mergeable[kind] : undefined;
      if (!kind || !solidKind) { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && terrain[cellKey(end, y)] === kind) end++;
      b.solids.push({
        x: x * TILE, y: y * TILE, w: (end - x) * TILE, h: TILE,
        kind: solidKind,
        // Editor roofs are one-way too: jump through from below, land on top.
        oneWay: kind === "roof",
        // Grass cap: the renderer only paints it on the exposed top edge
        // (segments not covered by anything sitting on this tile), so
        // lower stacked tiles never show grass. Indoor / castle themes
        // keep stonework bare, and the explicit 草なし variants
        // (groundBare / stoneBare) never grow grass on any theme — the
        // same cap: false the castle stage's stone ground is built with.
        cap: kind === "ground"
          || (kind === "stone" && (data.theme === "town" || data.theme === "bamboo")),
      });
      for (let i = x; i < end; i++) consumedTerrain.add(cellKey(i, y));
      x = end;
    }
    // Dynamic platforms merge too. Editor defaults: movingH travels
    // 4 tiles right, movingV travels 3 tiles up, then both come back.
    x = 0;
    while (x < widthTiles) {
      const kind = terrain[cellKey(x, y)];
      if (kind !== "falling" && kind !== "movingH" && kind !== "movingV") { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && terrain[cellKey(end, y)] === kind) end++;
      if (kind === "falling") {
        b.platforms.push({ x: x * TILE, y: y * TILE, w: (end - x) * TILE, kind: "falling" });
      } else {
        b.platforms.push({
          x: x * TILE, y: y * TILE, w: (end - x) * TILE, kind: "moving",
          axis: kind === "movingH" ? "x" : "y",
          range: (kind === "movingH" ? 4 : 3) * TILE,
          speed: kind === "movingH" ? 92 : 78,
        });
      }
      for (let i = x; i < end; i++) consumedTerrain.add(cellKey(i, y));
      x = end;
    }
    // Platforms / bridges merge too (one-way).
    x = 0;
    while (x < widthTiles) {
      const kind = terrain[cellKey(x, y)];
      if (kind !== "platform" && kind !== "bridge") { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && terrain[cellKey(end, y)] === kind) end++;
      b.solids.push({
        x: x * TILE, y: y * TILE, w: (end - x) * TILE, h: 18,
        kind: "platform", oneWay: true, style: kind === "bridge" ? "bridge" : "wood",
      });
      for (let i = x; i < end; i++) consumedTerrain.add(cellKey(i, y));
      x = end;
    }
  }

  const allEntries: [string, CellKind, Set<string> | null][] = [
    ...Object.entries(background).map(([k, v]) => [k, v, consumedBg] as [string, CellKind, Set<string>]),
    ...Object.entries(terrain).map(([k, v]) => [k, v, consumedTerrain] as [string, CellKind, Set<string>]),
    ...Object.entries(enemyLayer).map(([k, v]) => [k, v, null] as [string, CellKind, null]),
    ...Object.entries(itemLayer).map(([k, v]) => [k, v, null] as [string, CellKind, null]),
  ];
  for (const [key, kind, consumedSet] of allEntries) {
    if (consumedSet?.has(key)) continue;
    const [x = 0, y = 0] = key.split(",").map(Number);
    if (x < 0 || x >= widthTiles || y < 0 || y >= GRID_ROWS) continue;
    const px = x * TILE;
    const bottom = (y + 1) * TILE;
    const slope = SLOPE_CELLS[kind];
    if (slope) {
      // Anchor cell = top-left of the footprint; the high end's surface
      // is the anchor row's top, the low end one rise below it.
      b.solids.push({
        x: px, y: y * TILE,
        w: slope.wTiles * TILE, h: slope.hTiles * TILE,
        kind: slope.material,
        cap: slope.material === "ground"
          || data.theme === "town" || data.theme === "bamboo",
        slope: slope.dir > 0
          ? { left: slope.rise, right: 0 }
          : { left: 0, right: slope.rise },
      });
      continue;
    }
    switch (kind) {
      case "crate":
      case "trapCrate":
        b.solids.push({ x: px, y: y * TILE, w: TILE, h: TILE, kind });
        break;
      case "dropSpike":
        // The placed cell is where the spike hangs; it drops from there.
        b.dropSpikes.push({ x: px + TILE / 2, y: y * TILE });
        break;
      case "spikeUp": case "spikeDown": case "spikeLeft": case "spikeRight": {
        const dir = kind === "spikeUp" ? "up" : kind === "spikeDown" ? "down"
          : kind === "spikeLeft" ? "left" : "right";
        // Stagger neighbouring stakes deterministically by position.
        b.popSpikes.push({ x: px, y: y * TILE, dir, phase: ((x * 7 + y * 13) % 10) / 10 * 2.4 });
        break;
      }
      case "barrel":
        b.solids.push({ x: px + 4, y: bottom - 62, w: 40, h: 62, kind: "barrel" });
        break;
      case "spikes":
        b.hazards.push({ x: px, y: bottom - 26, w: TILE, h: 26, kind: "spikes" });
        break;
      case "water":
        b.hazards.push({ x: px, y: y * TILE + 8, w: TILE, h: TILE, kind: "water" });
        break;
      case "fence": case "bamboo": case "pine": case "sakura": case "torch": case "flag":
      case "andon": case "kakejiku": case "yoroi": case "gear":
      case "nobori": case "bonfire": case "lantern": case "chest": case "yagura":
      case "shokudai": case "katanakake": case "byobu": case "bundai":
      case "bonsai": case "chaki": case "hibachi": case "fusuma":
        b.deco(kind, x + 0.5, bottom, DECOR_HEIGHTS[kind] ?? 80);
        break;
      case "ashigaru": case "spear": case "bow": case "gun": case "ninja":
        b.spawns.push({ kind, x: px + 8, top: bottom });
        break;
      case "kite":
        // Kite ninja: the placed cell is where the ninja's body hangs;
        // the kite itself is drawn above it.
        b.spawns.push({ kind, x: px + 6, top: y * TILE });
        break;
      case "start":
        startX = px + 7;
        startBottom = bottom;
        break;
      case "goal":
        // The engine draws the glowing goal gate itself (same as presets).
        goalX = px + TILE / 2;
        goalY = bottom;
        break;
      case "dango": case "onigiri": case "koban":
        b.items.push({ kind, x: px + TILE / 2, y: bottom });
        break;
      default:
        break;
    }
  }

  return {
    id, name: data.name, subtitle: "カスタムステージ", theme: data.theme,
    widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards,
    spawns: b.spawns, items: b.items, platforms: b.platforms,
    dropSpikes: b.dropSpikes, popSpikes: b.popSpikes,
    goalX, goalY, startX, startBottom,
  };
}
