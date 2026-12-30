// Stage definitions: three preset stages plus the custom-stage grid format
// shared by the map editor and the game engine. Everything is data — the
// engine in game.ts just plays whatever StageDef it is handed.

export const TILE = 48;
export const VIEW_W = 960;
export const VIEW_H = 540;
export const GROUND_Y = 444; // top surface of the main ground in presets
export const GRID_ROWS = 12; // editor grid height (12 * 48 = 576)

export type Theme = "town" | "bamboo" | "castle" | "karakuri";
export type EnemyKind = "ashigaru" | "spear" | "bow" | "gun" | "ninja" | "kite";
export type PresetStageId = "stage1" | "stage2" | "stage3" | "stage4" | "stage5";

// Note: plaster walls (漆喰壁) are NOT solids — they live in
// StageDef.backdropWalls as pass-through background, with the walkable
// tiled roof slab sitting directly on top of them.
export type SolidKind =
  | "ground" | "stone" | "roof" | "crate" | "barrel" | "platform";

export interface Solid {
  x: number; y: number; w: number; h: number;
  kind: SolidKind;
  oneWay?: boolean;
  /** Platform flavour: plain planks or a rope suspension bridge. */
  style?: "wood" | "bridge";
  /** Grass cap on top (default true for ground/stone). */
  cap?: boolean;
}
export interface Decor { name: string; x: number; y: number; h: number; flip?: boolean; flicker?: boolean }
/** Plaster wall with loopholes (狭間), drawn in the background layer.
 *  No collision: player, enemies and projectiles pass in front of it. */
export interface BackdropWall { x: number; y: number; w: number; h: number }
export interface Hazard { x: number; y: number; w: number; h: number; kind: "spikes" | "water" }
export interface EnemySpawn { kind: EnemyKind; x: number; top: number }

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
  theme: Theme | "tenshu";
  widthTiles: number;
  worldW: number;
  solids: Solid[];
  backdropWalls: BackdropWall[];
  decor: Decor[];
  hazards: Hazard[];
  spawns: EnemySpawn[];
  /** Falling / moving platforms (karakuri stage, custom stages). */
  platforms?: DynPlatformDef[];
  goalX: number;
  goalY: number; // ground top at the goal
  /**
   * Goal style. "flag" (default): touch the flag to clear. "gate": a
   * closed wooden gate with a blinking doorway region that only opens
   * (and only clears) once every enemy including the boss is defeated.
   */
  goalKind?: "flag" | "gate";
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
  platforms: DynPlatformDef[] = [];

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
    for (let i = 0; i < stack; i++)
      this.solids.push({ x: tx * TILE, y: groundTop - 46 * (i + 1), w: 46, h: 46, kind: "crate" });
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
    .deco("lantern", 86.8, GROUND_Y, 84).deco("gate", 95.5, GROUND_Y, 168)
    .deco("flag", 99.5, GROUND_Y, 118);
  b.enemy("ashigaru", 16.5).enemy("spear", 25.5).enemy("ashigaru", 34, 6 * TILE)
    .enemy("ashigaru", 44.5).enemy("bow", 48.5).enemy("ashigaru", 55, GROUND_Y - 150)
    .enemy("ninja", 60.5).enemy("spear", 64).enemy("gun", 72.5)
    .enemy("spear", 83.5).enemy("bow", 87.5).enemy("ninja", 90.5).enemy("gun", 93.5);
  return {
    id: "stage1", name: "ステージ1 城下の道", subtitle: "木箱を跳び越え、足軽を斬って門へ",
    theme: "town", widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns,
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
  // Crate stairs to a long platform
  b.crate(58.2, GROUND_Y, 1).crate(59.3, GROUND_Y, 2);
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
    .deco("sakura", 108.4, GROUND_Y, 108).deco("gate", 106.2, GROUND_Y, 168);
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
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns,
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
    hazards: b.hazards, spawns: b.spawns, platforms: b.platforms,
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
  b.crate(25.2, GROUND_Y, 1).crate(26.3, GROUND_Y, 2);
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
    .deco("gate", 111.2, GROUND_Y, 178).deco("flag", 113.8, GROUND_Y, 118);
  for (const tx of [16.8, 40.4, 66.8, 90.8]) b.deco("fence", tx, GROUND_Y, 62);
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
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns,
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
  b.enemy("ashigaru", 10.2).enemy("spear", 20.4).enemy("ashigaru", 27.2);
  return {
    id: "stage5", name: "ステージ5 天守閣・大名戦",
    subtitle: "天守閣の奥で大名と決戦。武器を使い分けて挑め",
    theme: "tenshu", dimBackground: true, widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards, spawns: b.spawns,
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
  | "ground" | "stone" | "roof" | "wall" | "crate" | "barrel" | "platform" | "bridge"
  | "spikes" | "water" | "fence" | "bamboo" | "pine" | "sakura" | "torch" | "flag"
  | "andon" | "kakejiku" | "yoroi" | "gear"
  | "falling" | "movingH" | "movingV"
  | EnemyKind | "start" | "goal";

export interface CustomStageData {
  name: string;
  theme: Theme;
  widthTiles: number;
  cells: Record<string, CellKind>;
}

export const ENEMY_CELL_KINDS: EnemyKind[] = ["ashigaru", "spear", "bow", "gun", "ninja", "kite"];

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

/** Starter map for a new custom stage: flat ground, start and goal placed. */
export function defaultCustomStage(): CustomStageData {
  const widthTiles = 72;
  const cells: Record<string, CellKind> = {};
  for (let x = 0; x < widthTiles; x++) {
    cells[cellKey(x, 9)] = "ground";
    cells[cellKey(x, 10)] = "ground";
    cells[cellKey(x, 11)] = "ground";
  }
  cells[cellKey(2, 8)] = "start";
  cells[cellKey(widthTiles - 4, 8)] = "goal";
  cells[cellKey(8, 8)] = "crate";
  cells[cellKey(14, 8)] = "ashigaru";
  cells[cellKey(20, 8)] = "pine";
  return { name: "マイステージ", theme: "town", widthTiles, cells };
}

export interface CustomValidation { errors: string[]; warnings: string[] }

export function validateCustomStage(data: CustomStageData): CustomValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const entries = Object.entries(data.cells);
  const starts = entries.filter(([, k]) => k === "start");
  const goals = entries.filter(([, k]) => k === "goal");
  const enemies = entries.filter(([, k]) => (ENEMY_CELL_KINDS as string[]).includes(k));
  const solids = entries.filter(([, k]) =>
    ["ground", "stone", "roof", "crate", "barrel", "platform", "bridge",
     "falling", "movingH", "movingV"].includes(k));
  if (starts.length === 0) errors.push("スタート地点がありません。パレットの「スタート」を配置してください");
  if (starts.length > 1) errors.push("スタート地点は1つだけにしてください");
  if (goals.length === 0) errors.push("ゴール（門）がありません。パレットの「ゴール」を配置してください");
  if (goals.length > 1) errors.push("ゴールは1つだけにしてください");
  if (solids.length === 0) errors.push("地面や足場がありません");
  if (enemies.length > 60) errors.push("敵が多すぎます（最大60体）");
  const parse = (key: string) => key.split(",").map(Number) as [number, number];
  if (starts.length === 1 && goals.length === 1) {
    const [sx] = parse(starts[0]![0]);
    const [gx] = parse(goals[0]![0]);
    if (gx <= sx) errors.push("ゴールはスタートより右に配置してください");
  }
  const footing = (key: string) => {
    const [x, y] = parse(key);
    for (let dy = 1; dy <= 4; dy++) {
      const below = data.cells[cellKey(x, y + dy)];
      if (below && ["ground", "stone", "roof", "crate", "barrel", "platform", "bridge",
        "falling", "movingH", "movingV"].includes(below))
        return true;
    }
    return false;
  };
  if (starts.length === 1 && !footing(starts[0]![0]))
    warnings.push("スタートの真下に足場がありません（落下から始まります）");
  if (goals.length === 1 && !footing(goals[0]![0]))
    warnings.push("ゴールの真下に足場がありません");
  return { errors, warnings };
}

const DECOR_HEIGHTS: Record<string, number> = {
  fence: 62, bamboo: 168, pine: 104, sakura: 108, torch: 92, flag: 118,
  andon: 66, kakejiku: 150, yoroi: 124, gear: 132,
};

/** Convert an editor grid into a playable StageDef. */
export function customToStage(data: CustomStageData, id = "custom"): StageDef {
  const b = new Builder();
  const { widthTiles, cells } = data;
  let startX = 120;
  let startBottom = GROUND_Y;
  let goalX = (widthTiles - 3) * TILE;
  let goalY = GROUND_Y;

  // Merge horizontal runs of the same terrain kind per row.
  const mergeable: Partial<Record<CellKind, SolidKind>> = {
    ground: "ground", stone: "stone", roof: "roof",
  };
  const consumed = new Set<string>();

  // Plaster wall cells merge into backdrop rectangles (background only, no
  // collision) so a wall painted under a roof row reads as one building:
  // the roof row's underside is exactly the wall rectangle's top edge.
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < widthTiles; x++) {
      if (cells[cellKey(x, y)] !== "wall" || consumed.has(cellKey(x, y))) continue;
      let endX = x + 1;
      while (endX < widthTiles && cells[cellKey(endX, y)] === "wall"
        && !consumed.has(cellKey(endX, y))) endX++;
      let endY = y + 1;
      outer: while (endY < GRID_ROWS) {
        for (let i = x; i < endX; i++)
          if (cells[cellKey(i, endY)] !== "wall" || consumed.has(cellKey(i, endY)))
            break outer;
        endY++;
      }
      for (let j = y; j < endY; j++)
        for (let i = x; i < endX; i++) consumed.add(cellKey(i, j));
      b.backdropWalls.push({
        x: x * TILE, y: y * TILE, w: (endX - x) * TILE, h: (endY - y) * TILE,
      });
    }
  }

  for (let y = 0; y < GRID_ROWS; y++) {
    let x = 0;
    while (x < widthTiles) {
      const kind = cells[cellKey(x, y)];
      const solidKind = kind ? mergeable[kind] : undefined;
      if (!kind || !solidKind) { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && cells[cellKey(end, y)] === kind) end++;
      const above = cells[cellKey(x, y - 1)];
      b.solids.push({
        x: x * TILE, y: y * TILE, w: (end - x) * TILE, h: TILE,
        kind: solidKind,
        // Editor roofs are one-way too: jump through from below, land on top.
        oneWay: kind === "roof",
        cap: kind !== "roof" && above !== "ground" && above !== "stone" && above !== "roof",
      });
      for (let i = x; i < end; i++) consumed.add(cellKey(i, y));
      x = end;
    }
    // Dynamic platforms merge too. Editor defaults: movingH travels
    // 4 tiles right, movingV travels 3 tiles up, then both come back.
    x = 0;
    while (x < widthTiles) {
      const kind = cells[cellKey(x, y)];
      if (kind !== "falling" && kind !== "movingH" && kind !== "movingV") { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && cells[cellKey(end, y)] === kind) end++;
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
      for (let i = x; i < end; i++) consumed.add(cellKey(i, y));
      x = end;
    }
    // Platforms / bridges merge too (one-way).
    x = 0;
    while (x < widthTiles) {
      const kind = cells[cellKey(x, y)];
      if (kind !== "platform" && kind !== "bridge") { x++; continue; }
      let end = x + 1;
      while (end < widthTiles && cells[cellKey(end, y)] === kind) end++;
      b.solids.push({
        x: x * TILE, y: y * TILE, w: (end - x) * TILE, h: 18,
        kind: "platform", oneWay: true, style: kind === "bridge" ? "bridge" : "wood",
      });
      for (let i = x; i < end; i++) consumed.add(cellKey(i, y));
      x = end;
    }
  }

  for (const [key, kind] of Object.entries(cells)) {
    if (consumed.has(key)) continue;
    const [x = 0, y = 0] = key.split(",").map(Number);
    if (x < 0 || x >= widthTiles || y < 0 || y >= GRID_ROWS) continue;
    const px = x * TILE;
    const bottom = (y + 1) * TILE;
    switch (kind) {
      case "crate":
        b.solids.push({ x: px + 1, y: y * TILE + 2, w: 46, h: 46, kind: "crate" });
        break;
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
        goalX = px + TILE / 2;
        goalY = bottom;
        b.deco("gate", x + 0.5, bottom, 168);
        break;
      default:
        break;
    }
  }

  return {
    id, name: data.name, subtitle: "カスタムステージ", theme: data.theme,
    widthTiles, worldW: widthTiles * TILE,
    solids: b.solids, backdropWalls: b.backdropWalls, decor: b.decor, hazards: b.hazards,
    spawns: b.spawns, platforms: b.platforms,
    goalX, goalY, startX, startBottom,
  };
}
