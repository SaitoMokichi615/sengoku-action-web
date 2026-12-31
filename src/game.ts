// Sengoku 2D side-scrolling action — prototype stage engine.
// Fixed-timestep physics, tile/AABB collision, levelled weapon forms,
// ashigaru AI. Enemy kinds and weapons are registries so future additions
// slot in without restructuring.
import { PIXEL_SPRITES, type PixelRect } from "./sprites";
// Standalone edition: the pixel atlas is a plain file under
// assets/media/ next to index.html (not bundled). Canvas mode is
// always used (the sprite-mode toggle is shelved), so it is only
// fetched if sprite mode is ever re-enabled.
const pixelAtlasUrl = "assets/media/pixel-atlas.png";
import {
  ARROW_HEAD_BASE, drawArrowCanvas,
  drawBarrelCanvas, drawBossCanvas, drawCanvasBackground, drawCastle,
  drawCrateCanvas, drawDecorCanvas, drawDynPlatformCanvas, drawEnemyCanvas,
  drawDropSpikeCanvas, drawGoalGateCanvas, drawGoalGlowCanvas,
  drawGroundCanvas, drawHanzoCanvas,
  drawItemCanvas, drawPopSpikeCanvas, drawTrapCrateOverlay,
  drawKiteNinjaCanvas,
  drawPlatformCanvas, drawPlayerCanvas, drawRoofCanvas, drawShurikenCanvas,
  drawSpikesCanvas,
  drawTatamiCanvas, drawWallCanvas, drawWaterCanvas, drawWoodFloorCanvas,
} from "./canvasArt";
import {
  GROUND_Y, POP_SPIKE_DEFAULT_LENGTH_TILES, POP_SPIKE_DEFAULT_PERIOD_SEC,
  TILE, VIEW_H, VIEW_W, presetStage, slopeGradient, slopeSurfaceY,
  type DropSpikeDef, type DynPlatformDef, type EnemyKind, type ItemKind,
  type PopSpikeDef, type Solid, type StageDef,
} from "./stages";

export { VIEW_H, VIEW_W };
export type { EnemyKind, StageDef };

// Graphics modes share all logic; only the drawing layer differs.
// "sprite" （素材版） draws the generated pixel-art atlas (hero, enemies,
// bosses, terrain and props); elements with no pixel equivalent (falling /
// moving floors, flames, interior decor, the castle backdrop...) fall back
// to the canvas drawing in both modes.
export type GraphicsMode = "sprite" | "canvas";
import type { Sfx } from "./audio";

const GRAVITY = 1850;
const OUTLINE_DARK = "#26303f";
const STEP = 1 / 60;

export type GamePhase = "title" | "playing" | "clear" | "gameover";

export type WeaponKind = "katana" | "spear" | "gun" | "bomb";
export const WEAPON_ORDER: WeaponKind[] = ["katana", "spear", "gun", "bomb"];
export const WEAPON_LABEL: Record<WeaponKind, string> = {
  katana: "刀", spear: "槍", gun: "鉄砲", bomb: "爆弾",
};

export interface HudState {
  hp: number;
  maxHp: number;
  kills: number;
  totalEnemies: number;
  timeMs: number;
  combo: number;
  weapon: WeaponKind;
  /** 0..1 readiness per weapon (gun reload / bomb cooldown; others 1).
   *  Cooldowns tick even while another weapon is equipped. */
  cooldownReady: Record<WeaponKind, number>;
  /** Koban （小判） wallet carried across stages, and its power level. */
  koban: number;
  powerLevel: number;
  /** Koban needed for the next power level, or null at max level. */
  powerNext: number | null;
  boss: { name: string; hp: number; maxHp: number } | null;
  /** Gate goal (karakuri): true while the gate is still barred shut. */
  gateLocked: boolean;
  /** Enemies still alive (including the boss); the gate opens at 0. */
  remainingEnemies: number;
}

// --- Weapon registry -------------------------------------------------------
// Katana form grows by koban power level (weaponCombo slices this Lv3
// form to the level's prefix):
//   Lv0 振り下ろし -> 振り上げ -> 突き
//   Lv1 ... -> 切り上げ (small leap)
//   Lv2 ... -> 切りおろし (dive + forward sword wave), reflect unlocks
//   Lv3 ... -> 居合 (forward dash slash)
// Spear form also grows by level (weaponCombo builds it):
//   Lv0-1 突き -> 薙ぎ払い
//   Lv2   三連突き (three quick thrusts) -> 薙ぎ払い
//   Lv3   三連突き -> 薙ぎ払い -> 突進 (spinning rush, hits behind too)
// Gun: aim -> fire ->
// recoil, 1.6s reload, dmg 4. Bomb: lobbed AoE, dmg 5, 2.2s cooldown,
// no self-damage. Ammo is unlimited; reload/cooldown balance. Holding
// the attack button repeats every weapon's form (gun / bomb wait out
// their reload / cooldown silently between shots).
export type KatanaMoveKind = "down" | "up" | "thrust" | "rising" | "slam" | "iai";
export type SpearMoveKind = "spearThrust" | "spearSweep" | "spearRush";
export interface WeaponStage {
  dur: number; hitAt: number; range: number; dmg: number; knock: number; lunge: number;
  /** Katana move flavour: drives the drawn arc, the vertical hit band
   *  and the scripted body movement （切り上げ leap / 切りおろし dive /
   *  居合 dash). */
  kind?: KatanaMoveKind;
  /** Spear move flavour: thrust / sweep / spinning rush. Stage
   *  indices shift as the form grows, so spear logic keys off this,
   *  never off the stage number. */
  spearKind?: SpearMoveKind;
  /** Move name for the HUD combo label. */
  name?: string;
}
export const WEAPONS: Record<WeaponKind, { name: string; combo: WeaponStage[] }> = {
  katana: {
    name: "刀",
    combo: [
      { dur: 0.28, hitAt: 0.075, range: 84, dmg: 1, knock: 190, lunge: 60, kind: "down", name: "振り下ろし" },
      { dur: 0.28, hitAt: 0.075, range: 88, dmg: 1, knock: 230, lunge: 75, kind: "up", name: "振り上げ" },
      // 突き is the Lv0 finisher and stays third as later moves append;
      // reach / knock / lunge scale by level (KATANA_THRUST).
      { dur: 0.34, hitAt: 0.09, range: 138, dmg: 2, knock: 380, lunge: 215, kind: "thrust", name: "突き" },
      { dur: 0.38, hitAt: 0.11, range: 98, dmg: 1, knock: 320, lunge: 95, kind: "rising", name: "切り上げ" },
      // hitAt is the dive-start / earliest landing hit; the blow (and
      // the sword wave) actually lands when the dive reaches the floor.
      { dur: 0.46, hitAt: 0.24, range: 104, dmg: 2, knock: 480, lunge: 120, kind: "slam", name: "切りおろし" },
      // 居合: the hit is continuous through the dash (each enemy / the
      // boss once), so hitAt only marks where the blade comes out.
      { dur: 0.42, hitAt: 0.05, range: 92, dmg: 3, knock: 560, lunge: 920, kind: "iai", name: "居合" },
    ],
  },
  spear: {
    name: "槍",
    // Base (Lv0) form: 突き（リーチ152）→ 薙ぎ払い（リーチ146・上下に
    // 広い判定）. Lv2+ forms are built in weaponCombo （三連突き /
    // 突進）; this stays the Lv0-1 reference.
    combo: [
      { dur: 0.42, hitAt: 0.15, range: 152, dmg: 2, knock: 270, lunge: 95, spearKind: "spearThrust", name: "突き" },
      { dur: 0.5, hitAt: 0.17, range: 146, dmg: 2, knock: 440, lunge: 70, spearKind: "spearSweep", name: "薙ぎ払い" },
    ],
  },
  gun: {
    name: "鉄砲",
    combo: [{ dur: 0.48, hitAt: 0.17, range: 0, dmg: 4, knock: 320, lunge: 0 }],
  },
  bomb: {
    name: "爆弾",
    combo: [{ dur: 0.45, hitAt: 0.2, range: 118, dmg: 5, knock: 520, lunge: 0 }],
  },
};
/**
 * Koban weapon power: collecting 小判 raises every weapon at once.
 * Lv1 at 8, Lv2 at 18, Lv3 at 30 (max). The wallet is carried across
 * stages and app restarts (saved like the stage-unlock state), so a
 * stage starts at the level the carried koban grant. Taking damage
 * never reduces it; game over halves it (floor: 7 -> 3), which can
 * drop the level back down. (Old rule, removed 2026-12-30: a hit
 * scattered 3 koban — with 3 or fewer held that zeroed the count, and
 * reset() zeroed it again at every stage start.)
 * - 刀 (reworked 2026-12-30): the form itself grows by level —
 *   Lv0 振り下ろし -> 振り上げ -> 突き (3 stages), Lv1 appends
 *   切り上げ (small leap), Lv2 appends 切りおろし (dive + forward
 *   sword wave) and unlocks batting arrows / shuriken back
 *   （はじき返し, dmg 2; at Lv0-1 the katana only cuts them down),
 *   Lv3 appends 居合 (forward dash slash, KATANA_IAI). Every stage
 *   also gets faster (dur/hitAt x0.94 / x0.86 / x0.78 / x0.70) and
 *   the thrust reach grows 138 -> 150 -> 162 -> 174px. Full-form
 *   melee damage is 4 -> 5 -> 7 -> 10 (plus the wave's 2 from Lv2)
 *   over about 0.85 -> 1.10 -> 1.36 -> 1.51s.
 * - 槍 (reworked 2026-12-31): reach +22px per level (thrust
 *   152->218, sweep 146->212) at every level, and the form grows —
 *   Lv0-1 突き (dmg 2) -> 薙ぎ払い (dmg 2), 0.92s, total dmg 4.
 *   Lv2 replaces the single thrust with 三連突き: three quick
 *   thrusts (0.24/0.24/0.30s, dmg 1/1/2, the third drives in
 *   harder) -> 薙ぎ払い, 1.28s, total dmg 6. Lv3 appends 突進
 *   (SPEAR_RUSH): a spinning rush that hits in front AND behind,
 *   1.90s for the full form, total dmg 9. The spear never bats
 *   arrows / shuriken back （はじき返しなし): every form, the rush's
 *   rear hit box included, only cuts them down （斬り落とし）.
 * - 鉄砲: Lv1 reload 1.6s->1.15s, Lv2 3-pellet scatter, Lv3 reload
 *   0.8s + 5-pellet scatter
 * - 爆弾 (reworked 2026-12-30): Lv0 standard (1 bomb, radius 118,
 *   one blast of 5). Lv1 widens the blast (radius 150, still 1 bomb
 *   / 1 blast). Lv2 doubles the blasts (the same bomb bursts again
 *   0.4s later for 3, radius stays 150). Lv3 throws 2 bombs at once,
 *   each keeping the Lv1 radius and Lv2 double blast. Cooldown 2.2s
 *   and no self-damage at every level; the drawn bomb size still
 *   grows per level (see bombVisualScaleFor).
 */
export const POWER_THRESHOLDS = [8, 18, 30] as const;
export const POWER_MAX_LEVEL = POWER_THRESHOLDS.length;
export function powerLevelFor(koban: number): number {
  let lv = 0;
  for (const t of POWER_THRESHOLDS) if (koban >= t) lv++;
  return lv;
}
/** Power level at which the katana starts batting arrows / shuriken
 *  back （はじき返し） instead of merely cutting them down. The spear
 *  only ever cuts them down, at every level. */
export const KATANA_REFLECT_LEVEL = 2;
/** 居合 (Lv3 katana finisher): a forward dash slash. The dash runs at
 *  dashSpeed for the first dashFraction of the (speed-scaled) stage —
 *  0.42s x0.70 x0.72 = 0.21s, about 195px — then the recovery slide
 *  adds roughly 15px, for about 205px of travel in total. Damage 3,
 *  each enemy / the boss hit once as the blade passes. The player is
 *  invincible only while the dash itself is running (not in recovery,
 *  and falling into water / a hole still kills). */
export const KATANA_IAI = {
  dashSpeed: 920, dashFraction: 0.72, dmg: 3, range: 92, knock: 560,
} as const;
/** 突進 (Lv3 spear finisher): the player rushes forward while
 *  spinning the spear three full turns around the body, so the hit
 *  box covers BOTH sides (centre +/- range, head-88px to feet+18px)
 *  for the whole dash — enemies behind are hit and knocked away
 *  from the player, just like those in front. The dash runs at
 *  dashSpeed for dashDur (600 x 0.40s = 240px, ~250px with frame
 *  quantisation) and the recovery slide adds roughly 18px, about
 *  270px of travel in total; the
 *  remaining ~0.22s of the stage is recovery. Damage 3, each enemy
 *  / the boss hit once as the spin passes. Invincible only while
 *  the dash itself is running (not in recovery, and falling into
 *  water / a hole still kills), like 居合. The spin radius is fixed
 *  at 124px (the drawn spear tip orbits at that radius); the +22px
 *  per level reach growth applies to the thrusts and the sweep. */
export const SPEAR_RUSH = {
  dashSpeed: 600, dashDur: 0.4, spins: 3, dmg: 3, range: 124, knock: 520,
} as const;
/** Katana stage-duration multiplier per power level (attack speed):
 *  x0.94 / x0.86 / x0.78 / x0.70, i.e. the base combo is 6% quicker
 *  than the original and Lv3 stages take 30% less time. */
export function katanaSpeedScaleFor(level: number): number {
  return [0.94, 0.86, 0.78, 0.7][Math.min(Math.max(level, 0), 3)] ?? 0.94;
}
/** Katana thrust （突き, third move) per power level: reach / knockback /
 *  lunge. Damage stays 2; the thrust trades the slashes' wide arcs
 *  for reach and forward drive. */
export const KATANA_THRUST = [
  { range: 138, knock: 380, lunge: 215 },
  { range: 150, knock: 420, lunge: 235 },
  { range: 162, knock: 460, lunge: 255 },
  { range: 174, knock: 520, lunge: 275 },
] as const;
/** Combo stages for a weapon at a koban power level. */
export function weaponCombo(weapon: WeaponKind, level: number): WeaponStage[] {
  const base = WEAPONS[weapon].combo;
  if (weapon === "katana") {
    const lv = Math.min(Math.max(level, 0), 3);
    const scale = katanaSpeedScaleFor(lv);
    // The Lv3 form sliced to this level's prefix: Lv0 ends at the
    // thrust, Lv1 at 切り上げ, Lv2 at 切りおろし, Lv3 adds 居合.
    // Prefix slicing keeps stage indices stable if a koban pickup
    // levels the player up mid-combo (the new move simply appends).
    const stages = base.slice(0, 3 + lv);
    const thrust = KATANA_THRUST[lv] ?? KATANA_THRUST[0];
    return stages.map((st) => {
      const scaled = { ...st, dur: st.dur * scale, hitAt: st.hitAt * scale };
      if (st.kind !== "thrust") return scaled;
      return {
        ...scaled, dmg: 2,
        range: thrust.range, knock: thrust.knock, lunge: thrust.lunge,
        hitAt: scaled.hitAt * 0.85,
      };
    });
  }
  if (weapon === "spear") {
    const lv = Math.min(Math.max(level, 0), 3);
    const reach = lv * 22;
    const sweep: WeaponStage = {
      dur: 0.5, hitAt: 0.17, range: 146 + reach, dmg: 2, knock: 440,
      lunge: 70, spearKind: "spearSweep", name: "薙ぎ払い",
    };
    if (lv < 2) {
      return [
        { dur: 0.42, hitAt: 0.15, range: 152 + reach, dmg: 2, knock: 270, lunge: 95, spearKind: "spearThrust", name: "突き" },
        sweep,
      ];
    }
    // 三連突き: two quick pokes (dmg 1) and a driving third thrust
    // (dmg 2, deeper lunge / knockback), each at full thrust reach.
    const form: WeaponStage[] = [
      { dur: 0.24, hitAt: 0.08, range: 152 + reach, dmg: 1, knock: 180, lunge: 70, spearKind: "spearThrust", name: "三連突き・一" },
      { dur: 0.24, hitAt: 0.08, range: 152 + reach, dmg: 1, knock: 200, lunge: 70, spearKind: "spearThrust", name: "三連突き・二" },
      { dur: 0.3, hitAt: 0.1, range: 152 + reach, dmg: 2, knock: 380, lunge: 110, spearKind: "spearThrust", name: "三連突き・三" },
      sweep,
    ];
    if (lv >= 3) {
      form.push({
        dur: 0.62, hitAt: 0.04, range: SPEAR_RUSH.range, dmg: SPEAR_RUSH.dmg,
        knock: SPEAR_RUSH.knock, lunge: SPEAR_RUSH.dashSpeed,
        spearKind: "spearRush", name: "突進",
      });
    }
    return form;
  }
  if (weapon === "bomb")
    return base.map((st) => ({ ...st, range: bombRadiusFor(level) }));
  return base;
}
/** Katana move names at a power level, in form order (HUD / help). */
export function katanaFormNames(level: number): string[] {
  return weaponCombo("katana", level).map((st) => st.name ?? "");
}
/** Spear form names at a power level (HUD / help), with the three
 *  thrusts of 三連突き collapsed into one entry. */
export function spearFormNames(level: number): string[] {
  const names: string[] = [];
  for (const st of weaponCombo("spear", level)) {
    const name = st.spearKind === "spearThrust" && level >= 2
      ? "三連突き" : (st.name ?? "");
    if (names[names.length - 1] !== name) names.push(name);
  }
  return names;
}
/** Matchlock reload seconds at a power level. */
export function gunReloadFor(level: number): number {
  return [1.6, 1.15, 1.15, 0.8][Math.min(level, 3)] ?? 1.6;
}
/** Scatter pellets (angle rad, damage) at a power level. */
export function gunPelletsFor(level: number): { angle: number; dmg: number }[] {
  if (level >= 3)
    return [
      { angle: -0.13, dmg: 1 }, { angle: -0.065, dmg: 2 }, { angle: 0, dmg: 4 },
      { angle: 0.065, dmg: 2 }, { angle: 0.13, dmg: 1 },
    ];
  if (level >= 2)
    return [{ angle: -0.075, dmg: 2 }, { angle: 0, dmg: 4 }, { angle: 0.075, dmg: 2 }];
  return [{ angle: 0, dmg: 4 }];
}
/** Blast radius (px) per power level: Lv1 widens 118 -> 150 and the
 *  wider blast is inherited by Lv2 / Lv3. Bosses get +26px of grace. */
export const BOMB_RADII = [118, 150, 150, 150] as const;
/** Bombs thrown simultaneously per power level: only Lv3 throws 2. */
export function bombCountFor(level: number): number {
  return level >= 3 ? 2 : 1;
}
export function bombRadiusFor(level: number): number {
  return BOMB_RADII[Math.min(Math.max(level, 0), 3)] ?? BOMB_RADII[0];
}
/** Blasts per bomb: Lv2+ bursts twice (5 dmg, then 3 dmg 0.4s later
 *  from the same spot); Lv3's two bombs each keep the double blast. */
export function bombBurstsFor(level: number): number {
  return level >= 2 ? 2 : 1;
}
export const BOMB_SECOND_BLAST_DMG = 3;
export const BOMB_SECOND_BLAST_DELAY = 0.4;
/**
 * 切りおろし sword wave: runs along the floor ahead of the player,
 * piercing each enemy / the boss once. It does NOT pass through
 * walls (2026-12-30): a terrain face, crate, trap crate, barrel or
 * gate taller than a small step extinguishes it on contact — a crate
 * is smashed (a trap crate lit) as the wave dies there. Slopes are
 * floor: it climbs and descends them, but the vertical face at a
 * slope's high end is a wall. Roofs and one-way platforms never
 * block it horizontally: it rides along their top when running on
 * them and passes underneath otherwise (the plaster wall under a
 * roof is background, so it passes in front of buildings). Water
 * extinguishes it. See updateSwordWave.
 */
export const SWORD_WAVE = { speed: 620, range: 360, dmg: 2 } as const;

/**
 * Projectile sizes (enlarged 2026-12-30, visual and hit radius
 * together, hit radius kept a little forgiving vs the drawing):
 * - bullet （銃弾, both sides): drawn radius 3.6/3.8 -> 5.2px
 *   (diameter 10.4), trail 3.4/3.6 -> 5px thick, 34/40 -> 44/48px
 *   long; hit radius 5px.
 * - arrow （矢, incl. batted back): drawn length ~47 -> ~62px
 *   (tip +26, fletching -35), shaft 3 -> 4px, head half-width
 *   3.6 -> 5px; hit radius 6px plus a tip probe against terrain.
 * - shuriken （手裏剣, incl. batted back): drawn radius 13 -> 17.5px;
 *   hit radius 10px.
 * Kunai and fire are unchanged (not part of the request).
 */
export const PROJECTILE_SIZE = {
  bulletRadius: 5.2, bulletHitRadius: 5,
  arrowTip: 26, arrowTail: 35, arrowHitRadius: 6,
  shurikenRadius: 17.5, shurikenHitRadius: 10,
} as const;
/**
 * Stuck arrows: an arrow that hits terrain / a crate / a roof sticks
 * where it landed — flight angle kept, head buried, shaft + fletching
 * showing, a short quiver wobble and an entry crack — for
 * STUCK_ARROW_SEC, fading out over the last STUCK_ARROW_FADE_SEC.
 * No hitbox while stuck. At most MAX_STUCK_ARROWS stay in the world;
 * sticking one more removes the oldest.
 */
export const STUCK_ARROW_SEC = 3.0;
export const STUCK_ARROW_FADE_SEC = 0.7;
export const MAX_STUCK_ARROWS = 16;
/** Hit radius per enemy projectile kind (0 = point, kunai / fire). */
function projectileHitRadius(kind: Projectile["kind"]): number {
  if (kind === "bullet") return PROJECTILE_SIZE.bulletHitRadius;
  if (kind === "arrow") return PROJECTILE_SIZE.arrowHitRadius;
  if (kind === "shuriken") return PROJECTILE_SIZE.shurikenHitRadius;
  return 0;
}
/** Drawn bomb size multiplier per power level (held / thrown / icon),
 *  so the level-up reads at a glance: x1.00 / x1.14 / x1.28 / x1.42. */
export function bombVisualScaleFor(level: number): number {
  return 1 + 0.14 * Math.min(Math.max(level, 0), 3);
}

/** Healing items: だんご restores 1 HP, おにぎり restores 2 HP. */
export const HEAL_ITEMS: Record<"dango" | "onigiri", { label: string; heal: number }> = {
  dango: { label: "だんご", heal: 1 },
  onigiri: { label: "おにぎり", heal: 2 },
};
/** Drop chances when a crate is smashed (first break only): 75% total. */
export const CRATE_DROP = { dango: 0.35, onigiri: 0.12, koban: 0.28 } as const;
/** Drop chances when an enemy is defeated: 41% total. */
export const ENEMY_DROP = { dango: 0.14, onigiri: 0.05, koban: 0.22 } as const;

/** Trap crate: fuse seconds after a weapon hit, blast radius, and the
 *  shorter fuse a neighbouring blast gives it (chain explosion). The
 *  blast hurts the player (1 HP), enemies and bosses (5), smashes
 *  normal crates and lights other trap crates. */
export const TRAP_FUSE_SEC = 0.9;
export const TRAP_CHAIN_FUSE_SEC = 0.25;
export const TRAP_RADIUS = 112;
export const TRAP_DAMAGE = 5;
/** Falling spike: telegraph shake, then it drops; 1 HP on contact
 *  while falling. After embedding it is winched back up on its chain
 *  (no contact damage while rising) and the cycle repeats — it never
 *  vanishes and reappears. */
export const DROP_SPIKE_SHAKE_SEC = 0.38;
/** Seconds the spike stays embedded in the floor before winching up. */
export const DROP_SPIKE_STUCK_SEC = 0.55;
/** Winch speed (px/s) pulling the spike back to its hanging spot. */
export const DROP_SPIKE_RAISE_SPEED = 165;
/** Chain length limit: over a pit the spike stops this far below its
 *  hanging spot and winches back instead of falling forever. */
export const DROP_SPIKE_MAX_DROP = 470;
/** Pop-up stakes default cycle: hidden 0.9s, warning peek 0.3s,
 *  thrust+hold 0.85s, retract 0.35s (2.4s total); 1 HP while
 *  extended. Per-spike length / period come from the stage def
 *  (editor settings); the phase fractions scale with the period. */
export const POP_SPIKE_PERIOD = POP_SPIKE_DEFAULT_PERIOD_SEC;
/** Smashed crates (and detonated trap crates) never respawn during a
 *  run — they only come back when the stage restarts (reset()). The
 *  preset layouts keep every crate on an optional high road: the ground
 *  route always reaches the goal, and every platform / roof a crate
 *  stack leads to (<=150px up) is also reachable with a plain jump
 *  (apex ~173px), so breaking a staircase cannot soft-lock a stage. */
/** Seconds a dropped (not placed) item stays before despawning. */
export const ITEM_DESPAWN_SEC = 14;

export const GUN_RELOAD = 1.6;
export const BOMB_COOLDOWN = 2.2;

interface EnemySpec {
  name: string; hp: number; speed: number; chaseSpeed: number; sight: number;
  /** Distance at which the enemy starts its attack windup. */
  attackRange: number;
  /** Ranged kinds retreat when the player gets closer than this. */
  minRange: number;
  windup: number; recover: number; dmg: number; h: number;
  behavior: "melee" | "spear" | "bow" | "gun" | "ninja" | "kite";
  /** Elite （上位兵）: plain iron helmet + fuller armour in the art, a
   *  two-part attack (comboWindup = the short second windup), and a
   *  guaranteed koban on defeat. Damage stays 1 like the base kind;
   *  the threat is HP, speed, shorter telegraphs and the combo. */
  elite?: boolean;
  comboWindup?: number;
}

export const ENEMY_TYPES: Record<EnemyKind, EnemySpec> = {
  ashigaru: {
    name: "足軽", hp: 3, speed: 62, chaseSpeed: 108, sight: 300,
    attackRange: 64, minRange: 0, windup: 0.45, recover: 0.75, dmg: 1, h: 78,
    behavior: "melee",
  },
  spear: {
    // Long-reach thrust; slow recovery, so slipping inside the point wins.
    name: "槍足軽", hp: 4, speed: 56, chaseSpeed: 96, sight: 350,
    attackRange: 152, minRange: 0, windup: 0.55, recover: 1.05, dmg: 1, h: 78,
    behavior: "spear",
  },
  bow: {
    // Keeps its distance and looses arcing arrows (cuttable mid-flight).
    name: "弓足軽", hp: 3, speed: 58, chaseSpeed: 92, sight: 460,
    attackRange: 440, minRange: 205, windup: 0.65, recover: 1.35, dmg: 1, h: 78,
    behavior: "bow",
  },
  gun: {
    // Long aim telegraph, then a fast straight ball. Slow reload.
    name: "鉄砲足軽", hp: 3, speed: 50, chaseSpeed: 80, sight: 450,
    attackRange: 430, minRange: 150, windup: 0.9, recover: 2.3, dmg: 1, h: 78,
    behavior: "gun",
  },
  ninja: {
    // Fast, fragile; throws shuriken and backflips away when cornered.
    name: "忍者", hp: 2, speed: 92, chaseSpeed: 172, sight: 420,
    attackRange: 390, minRange: 235, windup: 0.38, recover: 0.95, dmg: 1, h: 74,
    behavior: "ninja",
  },
  // --- Elites （上位兵, 2026-12-30): HP +2 over the base kind,
  // faster feet, shorter telegraphs, and a second attack chained
  // straight after the first. Placed only in the later half of each
  // stage (stage 5's corridor guards), replacing base spawns so the
  // enemy count barely moves.
  katanaElite: {
    // 上位刀足軽: 2連斬り — a second slash after a 0.22s windup if
    // the player is still in reach. Lunge 175 (base 150), reach 100.
    name: "上位刀足軽", hp: 5, speed: 74, chaseSpeed: 132, sight: 340,
    attackRange: 70, minRange: 0, windup: 0.34, recover: 0.55, dmg: 1, h: 80,
    behavior: "melee", elite: true, comboWindup: 0.22,
  },
  spearElite: {
    // 上位槍足軽: thrust, then a sweeping 薙ぎ (reach 150, hits in
    // front and behind, taller band) after a 0.3s windup.
    name: "上位槍足軽", hp: 6, speed: 66, chaseSpeed: 116, sight: 390,
    attackRange: 168, minRange: 0, windup: 0.44, recover: 0.8, dmg: 1, h: 80,
    behavior: "spear", elite: true, comboWindup: 0.3,
  },
  bowElite: {
    // 上位弓足軽: 2連射 — a second arrow 0.32s of windup after the
    // first, re-aimed at the player's then-current position.
    name: "上位弓足軽", hp: 5, speed: 68, chaseSpeed: 110, sight: 500,
    attackRange: 470, minRange: 190, windup: 0.5, recover: 1.0, dmg: 1, h: 80,
    behavior: "bow", elite: true, comboWindup: 0.32,
  },
  kite: {
    // Kite-riding ninja: flies overhead tracking the player and drops
    // fire that spreads along the floor. Fragile; gun / bomb / jump
    // slash all reach it. h is the hanging body, kite drawn above.
    name: "凧忍者", hp: 3, speed: 120, chaseSpeed: 168, sight: 560,
    attackRange: 430, minRange: 0, windup: 0.5, recover: 2.3, dmg: 1, h: 64,
    behavior: "kite",
  },
  // Bosses are separate entities (see Boss below), not spawn kinds.
};

/**
 * Facing with a horizontal deadzone: when the player is almost directly
 * above/below (or overlapping) an enemy, the sign of dx flips every frame
 * as the enemy overshoots the player's centre, which used to make enemies
 * vibrate in place turning left-right forever. Inside the deadzone the
 * current facing is kept; the enemy only turns once the player is clearly
 * to one side.
 */
function faceToward(current: 1 | -1, dx: number, deadzone = 28): 1 | -1 {
  if (dx > deadzone) return 1;
  if (dx < -deadzone) return -1;
  return current;
}

interface Enemy {
  kind: EnemyKind;
  x: number; y: number; vx: number; vy: number;
  w: number; h: number;
  hp: number; maxHp: number;
  dir: 1 | -1;
  homeX: number;
  state: "patrol" | "chase" | "windup" | "strike" | "recover" | "stun" | "leap" | "dead";
  t: number;
  flash: number;
  animT: number;
  struck: boolean;
  grounded: boolean;
  /** Gradient of the slope underfoot (0 on flat / airborne). */
  slopeGrad: number;
  /** Seconds until the next ranged attack may start. */
  cooldown: number;
  leapCd: number;
  /** Locked aim direction (radians, world space) for gun / ninja. */
  aimAngle: number;
  retreating: boolean;
  /** Cooldown after a patrol turn (ledge / wall) so turns can't chain. */
  turnCd: number;
  /** Summoned by the daimyo (counts toward the summon cap). */
  summoned?: boolean;
  /** Kite ninja: hover height (body top) and fire-drop charge timer. */
  homeY: number;
  chargeT: number;
  /** Elite combo: chained second attacks still to come (0 or 1), and
   *  whether the current windup / strike is that second attack
   *  (spear elite's sweep, drawn and judged differently). */
  comboLeft: number;
  comboSecond: boolean;
}

interface Projectile {
  kind: "arrow" | "bullet" | "shuriken" | "kunai" | "fire";
  x: number; y: number; vx: number; vy: number;
  life: number;
  rot: number;
  /** >0 once stuck in terrain; counts down to despawn. */
  stuckT: number;
  /** Stuck arrow only: seconds since it stuck (quiver wobble), the
   *  flight angle it froze at, and the surface entry point + tangent
   *  the crack is drawn along. The arrow is anchored to the solid it
   *  stuck into (offset from its top-left), so one stuck in a moving
   *  platform or a falling crate rides along; if that crate breaks or
   *  the platform vanishes, the arrow goes with it. */
  stuckAge?: number;
  stuckAngle?: number;
  entryX?: number;
  entryY?: number;
  entryTangent?: number;
  entryColor?: string;
  stuckSolid?: Solid;
  stuckDx?: number;
  stuckDy?: number;
  entryDx?: number;
  entryDy?: number;
  /** Stuck in a gate that later opens: the arrow goes with the gate. */
  stuckGate?: boolean;
  /** Arrow / shuriken batted back by a katana swing (Lv2+): now
   *  player-owned, flies in the player's facing direction and deals
   *  `dmg` to the first enemy (or boss) it hits. Never hurts the
   *  player and cannot be reflected twice. */
  reflected?: boolean;
  dmg?: number;
}

interface PProjectile {
  kind: "bullet" | "bomb" | "wave";
  x: number; y: number; vx: number; vy: number;
  life: number; fuse: number; dir: 1 | -1;
  /** Damage on hit (scatter pellets deal less than the centre ball). */
  dmg: number;
  /** Bomb only: blast radius + drawn-size multiplier, fixed at throw
   *  time from the power level so a mid-flight level change (koban
   *  pickup / game-over halving) never resizes a bomb already thrown. */
  blastRadius?: number;
  visualScale?: number;
  /** Bomb only: blasts still to come (Lv2+ double blast). After the
   *  first blast the cracked core drops / rests where it burst and
   *  `fuse` counts down to the second blast (`lingering`). */
  burstsLeft?: number;
  lingering?: boolean;
  /** Sword wave only: distance travelled so far (range cap), and who
   *  it has already cut (it pierces, once per target). */
  travelled?: number;
  hitEnemies?: Set<Enemy>;
  hitBoss?: boolean;
}

type BossState =
  | "idle" | "intro" | "chase" | "windup" | "strike" | "dashWindup" | "dash"
  | "rainWindup" | "summon" | "recover" | "stun" | "dead"
  // Hanzo patterns: chain sickle, fire rain （火遁）, leaping kunai scatter.
  | "chainWindup" | "chain" | "fireWindup" | "leapWindup" | "leap";

interface Boss {
  kind: "daimyo" | "hanzo";
  name: string;
  x: number; y: number; vx: number; vy: number;
  w: number; h: number;
  hp: number; maxHp: number;
  dir: 1 | -1;
  slopeGrad: number;
  state: BossState;
  t: number;
  flash: number;
  animT: number;
  grounded: boolean;
  attackStep: number;
  comboLeft: number;
  struck: boolean;
  poise: number;
  phase2: boolean;
  summonsDone: number;
  pattern: number;
  dashFromX: number;
  introT: number;
  /** Hanzo: locked chain-sickle aim angle; kunai thrown this leap. */
  aimAngle: number;
  leapThrown: boolean;
}

/** Runtime state of a falling / moving platform. */
interface DynPlatform {
  def: DynPlatformDef;
  x: number; y: number; // current top-left
  dx: number; dy: number; // movement applied this step (for carrying)
  t: number; // moving: phase time; falling: shake timer
  // A fallen floor stays "gone" for the rest of the run (no respawn);
  // reset() rebuilds every platform idle on stage restart / retry.
  state: "idle" | "shaking" | "falling" | "gone";
  vy: number;
  solid: Solid;
}

/** Ground flame patch left by dropped fire: spreads sideways along the
 *  floor it landed on, then dies. left/right bound the contiguous floor
 *  span at this height, so flames stop at floor edges, pits and steps
 *  instead of burning over thin air. */
interface FlamePatch {
  x: number; y: number; // centre x, floor top y
  halfW: number; maxHalf: number;
  /** Current burn extent each side of x (clamped to left/right). */
  spreadL: number; spreadR: number;
  left: number; right: number;
  /** Set when the fire landed on a falling/moving platform: the patch
   *  rides it, and dies with it if the platform drops away. */
  plat: DynPlatform | null;
  /** Set when ignited on a slope: the patch stays within the slope
   *  footprint and its tongues follow the surface line. */
  slopeSolid: Solid | null;
  t: number; life: number;
}

/** Hanzo's chain sickle while it is flying out / being reeled back. */
interface ChainSickle {
  x: number; y: number; vx: number; vy: number;
  state: "extend" | "return";
  dist: number;
  struck: boolean;
}

interface RainZone { x: number; t: number; spawned: boolean; fire?: boolean }

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; color: string; size: number; grav: number;
  /** Round soft puff (smoke) instead of the default square spark. */
  round?: boolean;
}
interface FloatText { x: number; y: number; text: string; color: string; life: number }

/** An item in play （だんご / おにぎり / 小判）. Placed items never despawn;
 *  dropped ones (crate / enemy) pop out, settle, and fade after a while. */
interface FieldItem {
  kind: ItemKind;
  x: number; y: number; vx: number; vy: number;
  w: number; h: number;
  t: number;
  placed: boolean;
  grounded: boolean;
  slopeGrad: number;
}

/**
 * Runtime state of one wooden crate solid. Crates break with any weapon
 * (katana / spear / gun / bomb). A crate left unsupported (the one under
 * it was smashed) falls until it lands. A smashed crate (or a detonated
 * trap crate, or one that fell into a hole) stays gone for the rest of
 * the run; reset() restores every crate to its home spot on retry /
 * stage start. Only the first break can drop a healing item.
 */
interface CrateState {
  solid: Solid;
  homeX: number; homeY: number;
  state: "intact" | "falling" | "broken";
  vy: number;
  looted: boolean;
  /** Trap crate （罠木箱）: explodes instead of dropping an item. */
  trap: boolean;
  /** Fuse seconds remaining once lit; -1 while unlit. */
  fuse: number;
  fuseTotal: number;
}

/** Runtime falling spike （落下とげ）: hanging -> shaking -> falling ->
 *  stuck (embedded) -> raising (winched up on its chain) -> hanging. */
interface DropSpike {
  def: DropSpikeDef;
  x: number; y: number; vy: number;
  state: "hanging" | "shaking" | "falling" | "stuck" | "raising";
  t: number;
  struck: boolean;
}

/** Runtime pop-up stakes （出現棘）; ext01 is the extension 0..1. */
interface PopSpike {
  def: PopSpikeDef;
  t: number;
  ext01: number;
  warning: boolean;
}

// Pixel-art （素材版） draw scales: display px per atlas px, chosen so each
// character's body matches its collision box (hero ~92px tall on a 76px
// box, ashigaru ~84px, daimyo ~130px). One scale per character keeps the
// body the same size across poses whose frames differ (slash arcs, spear
// thrusts, the spearman's banner).
const PIXEL_SCALE = {
  hero: 0.517, ashigaru: 0.535, spear: 0.535, bow: 0.52, gun: 0.525,
  ninja: 0.533, kite: 0.48, hanzo: 0.575, daimyo: 0.506,
  // Elites reuse their base kind's frames in sprite mode (shelved);
  // the helmet / armour distinction is Canvas版 art.
  katanaElite: 0.535, spearElite: 0.535, bowElite: 0.52,
} as const;

// Decor names with a pixel-art frame; everything else (yagura, interior
// furniture, bonfire, rotating gears) keeps the canvas drawing.
const PIXEL_DECOR: Record<string, string> = {
  fence: "fence", flag: "nobori0", nobori: "nobori0", pine: "pine",
  sakura: "sakura", torch: "torch0", lantern: "lantern", gate: "gate",
  chest: "chest", bamboo: "bamboo", andon: "andon",
  kakejiku: "kakejiku", yoroi: "yoroi", byobu: "byobu",
  shokudai: "shokudai", gear: "gear",
};

export class Game {
  phase: GamePhase = "title";
  paused = false;
  graphicsMode: GraphicsMode = "canvas";
  onHud: ((h: HudState) => void) | null = null;
  onClear: ((timeMs: number, kills: number) => void) | null = null;
  /** Game over, with the koban wallet before / after the halving. */
  onGameOver: ((kills: number, kobanBefore: number, kobanAfter: number) => void) | null = null;
  /** Wallet changed by play (pickup / game-over halving): persist it. */
  onKobanChange: ((koban: number) => void) | null = null;

  private ctx: CanvasRenderingContext2D;
  // 素材版 pixel-art atlas (hero / enemies / bosses / terrain / props).
  private pixelAtlas = new Image();
  private pixelReady = false;
  private tintCache = new Map<string, HTMLCanvasElement>();
  private raf = 0;
  private lastTs = 0;
  private acc = 0;
  private destroyed = false;
  private loopErrorLogged = false;
  private sfx: Sfx;

  private level: StageDef = presetStage("stage1");
  private camX = 0;
  private timeMs = 0;
  private kills = 0;
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private shake = 0;
  private hudTimer = 0;

  // input
  private moveDir = 0; // -1 | 0 | 1 from held keys/buttons
  private jumpHeld = false;
  private jumpBuffer = 0;
  private attackBuffer = 0;
  /** Attack button currently held (touch or key): the equipped
   *  weapon's form repeats for as long as it stays down. */
  private attackHeld = false;
  /** Down (D-pad ▼ / ↓ / S) currently held: fast-fall while airborne.
   *  Pressing it while standing on a one-way platform / roof /
   *  falling or moving floor drops through instead (pressDown). */
  private downHeld = false;
  /** Drop-through (▼ on a one-way platform): only the solids the
   *  player was standing on stop catching them, and only until the
   *  feet clear them (dropThroughT is just a safety cap). The old
   *  blanket 0.28s timer also ignored every board below, so one ▼
   *  press fell through a whole staircase of stacked boards. */
  private dropThroughT = 0;
  private dropThroughSolids = new Set<Solid>();

  // player
  private p = {
    x: 120, y: GROUND_Y - 76, vx: 0, vy: 0, w: 34, h: 76,
    dir: 1 as 1 | -1, hp: 5, maxHp: 5,
    grounded: false, coyote: 0, anim: "idle", animT: 0,
    // Walk/run cycle phase in frames; speed-linked, kept across walk<->run.
    stride: 0,
    attackStage: -1, attackT: 0, attackHitDone: false,
    attackKind: null as KatanaMoveKind | SpearMoveKind | null,
    // 切りおろし dive has started (windup over, plunging to the floor);
    // scriptedAir exempts the 切り上げ leap / dive / 居合 dash from the
    // variable jump-height clamp while the move owns the velocity.
    attackDive: false, scriptedAir: false,
    // 居合 / 突進 dash: invincible while this runs (dash only, not
    // recovery); the hit sets keep the continuous dash hit to once
    // per target.
    attackInvincibleT: 0,
    attackHitEnemies: new Set<Enemy>(), attackHitBoss: false,
    attackDashEnded: false,
    weapon: "katana" as WeaponKind, gunCd: 0, bombCd: 0,
    invincible: 0, hurtT: 0, skidT: 0, turnT: 0, landT: 0,
    dead: false, deadT: 0, lastGroundX: 120, lastGroundY: GROUND_Y - 76,
    slopeGrad: 0,
  };
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pProjectiles: PProjectile[] = [];
  private boss: Boss | null = null;
  private rainZones: RainZone[] = [];
  private gateSolids: Solid[] = [];
  private dynPlatforms: DynPlatform[] = [];
  private crates: CrateState[] = [];
  private crateBySolid = new Map<Solid, CrateState>();
  /** Home spot of every crate solid ever seen, recorded the first time
   *  a stage loads (before anything can move it). Preset stage
   *  definitions are shared singletons, so without this a crate that
   *  fell / was smashed in an earlier visit — with no respawn to put
   *  it back — would keep its fallen position as its "home" on the
   *  next visit. Custom-stage solids are rebuilt per load, so their
   *  first-seen position is their home by construction. */
  private crateHomes = new WeakMap<Solid, { x: number; y: number }>();
  private brokenCrates = 0;
  private items: FieldItem[] = [];
  /** Koban wallet: survives reset() / stage changes; seeded from the
   *  saved state via setKoban() and persisted via onKobanChange. */
  private koban = 0;
  /** Editor test play neither earns nor loses koban. */
  private kobanEarning = true;
  private kobanLossApplied = false;
  private gameOverKoban = { before: 0, after: 0 };
  private dropSpikes: DropSpike[] = [];
  private popSpikes: PopSpike[] = [];
  private flames: FlamePatch[] = [];
  private chain: ChainSickle | null = null;
  /** Gate goal opening animation 0 (barred) .. 1 (fully open). */
  private goalOpenT = 0;
  private goalAnnounced = false;
  private gateNoticeT = 0;
  private bossTriggered = false;
  private totalEnemies = 0;
  private noticeT = 0;

  constructor(private canvas: HTMLCanvasElement, sfx: Sfx, stage?: StageDef) {
    this.sfx = sfx;
    if (stage) this.level = stage;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d unavailable");
    this.ctx = ctx;
    // The pixel atlas (~1.2MB) is only loaded if sprite mode is ever
    // selected (setGraphicsMode): Canvas版 is the shipped mode, and
    // downloading + decoding the atlas at boot competed with the title
    // illustration and the BGM stream for bandwidth, delaying the
    // first audible BGM on slow connections.
    this.pixelAtlas.onload = () => { this.pixelReady = true; };
    this.reset();
  }

  start() {
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      if (this.destroyed) return;
      // Schedule the next frame first: a throw in update/render (e.g. a
      // canvas call with an invalid value) must never freeze the game on a
      // half-drawn frame with no way to recover.
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      try {
        if (!this.paused && this.phase === "playing") {
          this.acc += dt;
          while (this.acc >= STEP) {
            this.update(STEP);
            this.acc -= STEP;
          }
        } else if (this.phase !== "playing") {
          // idle animation behind title / result overlays
          this.p.animT += dt;
          for (const e of this.enemies) e.animT += dt;
        }
        this.render();
      } catch (err) {
        // Drop any accumulated time so recovery doesn't fast-forward, and
        // keep playing; the next frame redraws from a clean transform.
        this.acc = 0;
        if (!this.loopErrorLogged) {
          this.loopErrorLogged = true;
          console.error("game loop frame error (recovered)", err);
        }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
  }

  /** Load a stage definition and reset to its start (title / preview). */
  setStage(stage: StageDef) {
    this.level = stage;
    this.reset();
  }

  get stage(): StageDef { return this.level; }

  /**
   * Boss numeric parameter: a saved admin-editor boss draft sets
   * level.bossParams and overrides the fallback (the current tuned
   * value) at each call site; with no draft the fallback is used.
   */
  private bp(key: string, fallback: number): number {
    const v = this.level.bossParams?.[key];
    return typeof v === "number" && Number.isFinite(v) ? v : fallback;
  }

  reset() {
    this.camX = Math.max(0, Math.min(
      Math.max(0, this.level.worldW - VIEW_W), this.level.startX - VIEW_W / 2 + 70,
    ));
    this.timeMs = 0;
    this.kills = 0;
    this.particles = [];
    this.texts = [];
    this.projectiles = [];
    this.pProjectiles = [];
    this.rainZones = [];
    this.gateSolids = [];
    this.flames = [];
    this.chain = null;
    this.goalOpenT = 0;
    this.dropThroughT = 0;
    this.dropThroughSolids.clear();
    this.goalAnnounced = false;
    this.gateNoticeT = 0;
    this.dynPlatforms = (this.level.platforms ?? []).map((def) => ({
      def, x: def.x, y: def.y, dx: 0, dy: 0,
      t: def.phase ?? 0, state: "idle" as const, vy: 0,
      solid: {
        x: def.x, y: def.y, w: def.w, h: 16, kind: "platform" as const,
        oneWay: true, style: "wood" as const,
      },
    }));
    // Crates: restore every crate solid to its home spot and rebuild
    // runtime state intact — this is the only way a smashed crate
    // comes back (stage start / retry). Preset stage definitions are
    // shared singletons and a previous run may have left a crate
    // fallen into a hole or smashed, so homes come from crateHomes
    // (recorded on first sight), not from the solid's current spot.
    this.crates = this.level.solids
      .filter((sol) => sol.kind === "crate" || sol.kind === "trapCrate")
      .map((sol) => {
        let home = this.crateHomes.get(sol);
        if (!home) {
          home = { x: sol.x, y: sol.y };
          this.crateHomes.set(sol, home);
        }
        sol.x = home.x;
        sol.y = home.y;
        return {
          solid: sol, homeX: home.x, homeY: home.y,
          state: "intact" as const, vy: 0, looted: false,
          trap: sol.kind === "trapCrate", fuse: -1, fuseTotal: TRAP_FUSE_SEC,
        };
      });
    this.crateBySolid = new Map(this.crates.map((c) => [c.solid, c]));
    this.brokenCrates = 0;
    this.items = (this.level.items ?? []).map((spawn) => ({
      kind: spawn.kind,
      x: spawn.x - 16, y: spawn.y - 32, vx: 0, vy: 0,
      w: 32, h: 32, t: 0, placed: true, grounded: false, slopeGrad: 0,
    }));
    // The koban wallet is NOT reset: it carries across stages, retries
    // and returns to stage select, like the stage-unlock state.
    this.kobanLossApplied = false;
    this.dropSpikes = (this.level.dropSpikes ?? []).map((def) => ({
      def, x: def.x, y: def.y, vy: 0,
      state: "hanging" as const, t: 0.4, struck: false,
    }));
    this.popSpikes = (this.level.popSpikes ?? []).map((def) => ({
      def, t: def.phase ?? 0, ext01: 0, warning: false,
    }));
    this.bossTriggered = false;
    this.shake = 0;
    this.p.gunCd = 0;
    this.p.bombCd = 0;
    this.p.attackStage = -1;
    // A held attack button never carries into a fresh stage / retry.
    this.attackHeld = false;
    this.attackBuffer = 0;
    Object.assign(this.p, {
      x: this.level.startX, y: this.level.startBottom - 76, vx: 0, vy: 0,
      dir: 1, hp: this.p.maxHp,
      grounded: false, coyote: 0, anim: "idle", animT: 0, stride: 0,
      attackStage: -1, attackT: 0, attackKind: null,
      attackDive: false, scriptedAir: false, attackInvincibleT: 0,
      attackHitBoss: false, attackDashEnded: false,
      invincible: 0, hurtT: 0, skidT: 0,
      turnT: 0, landT: 0, dead: false, deadT: 0, slopeGrad: 0,
      lastGroundX: this.level.startX, lastGroundY: this.level.startBottom - 76,
    });
    this.p.attackHitEnemies.clear();
    this.enemies = this.level.spawns.map((s) => {
      const spec = ENEMY_TYPES[s.kind];
      const kite = s.kind === "kite";
      return {
        kind: s.kind,
        // Kite ninja spawn top is the hanging body's top, not the floor.
        x: s.x, y: kite ? s.top : s.top - spec.h, vx: 0, vy: 0,
        w: kite ? 36 : 32, h: spec.h, hp: spec.hp, maxHp: spec.hp,
        dir: -1 as const, homeX: s.x + (kite ? 18 : 16),
        state: "patrol" as const, t: Math.random() * 2, flash: 0, slopeGrad: 0,
        animT: Math.random() * 2, struck: false, grounded: false,
        cooldown: 1.1 + Math.random() * 0.9, leapCd: 0, aimAngle: Math.PI,
        retreating: false, turnCd: 0,
        homeY: s.top, chargeT: 0, comboLeft: 0, comboSecond: false,
      };
    });
    const bs = this.level.boss;
    const hanzo = bs?.kind === "hanzo";
    this.boss = bs ? {
      kind: hanzo ? "hanzo" : "daimyo",
      name: bs.name,
      x: bs.x, y: bs.top - (hanzo ? 92 : 116), vx: 0, vy: 0,
      w: hanzo ? 40 : 46, h: hanzo ? 92 : 116,
      hp: this.bp("hp", hanzo ? 52 : 64), maxHp: this.bp("hp", hanzo ? 52 : 64), dir: -1, slopeGrad: 0,
      state: "idle", t: 0, flash: 0, animT: 0, grounded: false,
      attackStep: 0, comboLeft: 0, struck: false, poise: 0,
      phase2: false, summonsDone: 0, pattern: 0, dashFromX: bs.x, introT: 0,
      aimAngle: Math.PI, leapThrown: false,
    } : null;
    this.totalEnemies = this.enemies.length + (this.boss ? 1 : 0);
    this.emitHud();
  }

  setGraphicsMode(mode: GraphicsMode) {
    this.graphicsMode = mode;
    if (mode === "sprite" && !this.pixelAtlas.src)
      this.pixelAtlas.src = pixelAtlasUrl;
  }

  beginPlay() {
    this.reset();
    this.phase = "playing";
    this.paused = false;
  }

  // --- input from keyboard / touch ---------------------------------------
  setMove(dir: number) { this.moveDir = dir; }
  /** Drop held/buffered input (stage-BGM loading gate: inputs pressed
   *  while waiting must not fire the moment the stage starts). */
  clearInput() {
    this.moveDir = 0;
    this.jumpBuffer = 0;
    this.attackBuffer = 0;
    this.jumpHeld = false;
    this.attackHeld = false;
    this.downHeld = false;
    this.dropThroughT = 0;
    this.dropThroughSolids.clear();
  }
  pressJump() { this.jumpBuffer = 0.12; this.jumpHeld = true; }
  releaseJump() { this.jumpHeld = false; }
  /** Attack button down: buffer one swing and mark held, so the form
   *  keeps repeating until releaseAttack (touch / keyboard alike). */
  pressAttack() { this.attackBuffer = 0.18; this.attackHeld = true; }
  releaseAttack() { this.attackHeld = false; }
  /** Down held / released (fast-fall while airborne). */
  setDown(held: boolean) { this.downHeld = held; }
  /** Down pressed: standing on a one-way platform / roof / falling
   *  or moving floor, drop through it. On solid ground (or airborne)
   *  this does nothing by itself; the held state still fast-falls.
   *  Only the press drops — holding ▼ through a landing stays on
   *  the platform, so a fast-fall onto one never falls through. */
  pressDown() {
    const p = this.p;
    if (p.dead || !p.grounded || this.phase !== "playing") return;
    const feet = p.y + p.h;
    const stoodOn = this.solids().filter((s) =>
      s.oneWay && p.x + p.w > s.x + 2 && p.x < s.x + s.w - 2 &&
      Math.abs(feet - s.y) <= 6);
    if (!stoodOn.length) return;
    for (const s of stoodOn) this.dropThroughSolids.add(s);
    this.dropThroughT = 0.6;
    p.grounded = false;
    p.coyote = 0;
    p.vy = Math.max(p.vy, 80);
    p.y += 2;
  }

  /** Instant weapon switch (ground or air); cancels any swing in progress. */
  setWeapon(weapon: WeaponKind) {
    if (this.p.weapon === weapon || this.p.dead) return;
    this.p.weapon = weapon;
    this.p.attackStage = -1;
    this.p.attackT = 0;
    this.p.attackKind = null;
    this.p.attackDive = false;
    this.p.scriptedAir = false;
    this.p.attackInvincibleT = 0;
    this.p.attackDashEnded = false;
    // A still-held attack button carries over: the new weapon starts
    // its form on the next update (subject to its cooldown).
    this.sfx.unlock();
    this.sfx.weaponSwitch();
    this.burst(this.p.x + this.p.w / 2, this.p.y + 24, "#ffe9a8", 7, 130);
    this.texts.push({
      x: this.p.x + this.p.w / 2, y: this.p.y - 16,
      text: WEAPON_LABEL[weapon], color: "#ffe9a8", life: 0,
    });
    this.emitHud();
  }

  cycleWeapon() {
    const i = WEAPON_ORDER.indexOf(this.p.weapon);
    this.setWeapon(WEAPON_ORDER[(i + 1) % WEAPON_ORDER.length] ?? "katana");
  }

  get weapon(): WeaponKind { return this.p.weapon; }

  /** Current koban wallet count. */
  get kobanCount(): number { return this.koban; }

  /** Seed the wallet from the saved state (does not fire onKobanChange). */
  setKoban(n: number) {
    this.koban = Math.max(0, Math.floor(n));
    this.emitHud();
  }

  /** Editor test play: pickups and game over leave the wallet alone. */
  setKobanEarning(earning: boolean) { this.kobanEarning = earning; }

  /** Current koban weapon-power level (0-3). */
  private get powerLevel(): number { return powerLevelFor(this.koban); }

  /** Combo stages of the equipped weapon at the current power level. */
  private combo(): WeaponStage[] {
    return weaponCombo(this.p.weapon, this.powerLevel);
  }

  private emitHud() {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    this.onHud?.({
      hp: Math.max(0, this.p.hp), maxHp: this.p.maxHp,
      kills: this.kills, totalEnemies: this.totalEnemies,
      timeMs: this.timeMs,
      combo: this.p.attackStage >= 0 ? this.p.attackStage + 1 : 0,
      weapon: this.p.weapon,
      koban: this.koban,
      powerLevel: this.powerLevel,
      powerNext: this.powerLevel < POWER_MAX_LEVEL
        ? (POWER_THRESHOLDS[this.powerLevel] ?? null) : null,
      cooldownReady: {
        katana: 1,
        spear: 1,
        gun: clamp01(1 - Math.max(0, this.p.gunCd) / gunReloadFor(this.powerLevel)),
        bomb: clamp01(1 - Math.max(0, this.p.bombCd) / BOMB_COOLDOWN),
      },
      boss: this.boss && this.bossTriggered && this.boss.state !== "dead"
        ? { name: this.boss.name, hp: Math.max(0, this.boss.hp), maxHp: this.boss.maxHp }
        : null,
      gateLocked: this.level.goalKind === "gate" && this.remainingEnemies() > 0,
      remainingEnemies: this.remainingEnemies(),
    });
  }

  private remainingEnemies(): number {
    return Math.max(0, this.totalEnemies - this.kills);
  }

  // --- physics helpers ----------------------------------------------------
  private solids(): Solid[] {
    // A falling floor stays solid (and keeps carrying its rider, see
    // updatePlatforms) until it is gone. Excluding it the moment it
    // started falling was the pass-through / no-jump bug: the rider
    // lost grounded + coyote within ~0.09s while still visually
    // standing on the plank, then fell through it under their own
    // (stronger) gravity.
    const dyn = this.dynPlatforms
      .filter((d) => d.state !== "gone")
      .map((d) => d.solid);
    const gate: Solid[] = this.level.goalKind === "gate" && this.goalOpenT < 0.6
      ? [{
          x: this.level.goalX - 12, y: this.level.goalY - 196, w: 24, h: 196,
          kind: "stone", cap: false,
        }]
      : [];
    // Smashed crates have no collision for the rest of the run.
    const base = this.brokenCrates > 0
      ? this.level.solids.filter((sol) => {
          const c = this.crateBySolid.get(sol);
          return !c || c.state === "intact" || c.state === "falling";
        })
      : this.level.solids;
    if (!dyn.length && !gate.length && !this.gateSolids.length) return base;
    return base.concat(this.gateSolids, dyn, gate);
  }

  /**
   * Axis-separated AABB collision, extended for slopes （坂）.
   * A slope solid's walkable surface is the line from
   * (x, y + slope.left) to (x + w, y + slope.right); the body fills
   * below it. Walking into the low end steps up onto the surface
   * (sampled at the feet centre); walking down, a grounded entity
   * snaps to the surface so it does not bounce airborne every step;
   * the high end is a vertical face that blocks approach from that
   * side below the top. Jumping up through a slope from underneath
   * is allowed (like a one-way platform) so a jump into a hillside
   * lands on it instead of sticking to its face; a floating slope
   * still head-bumps from directly below. Sets e.slopeGrad to the
   * gradient underfoot (gentle ±0.5 / 45° ±1 / steep ±2, 0 on flat
   * or airborne), which the player / enemy movement code uses for
   * uphill slowdown, downhill speedup and steep-slope sliding.
   *
   * Steep-slope pass-through fix (2026-12-30, stage 2 video): a short
   * hop into a 63.4° slope used to sink through the body to the
   * ground inside it and walk out the other side. Three causes:
   * (1) the surface was sampled at a point biased toward the leading
   * foot, where a steep surface sits ~24px higher than at the body
   * centre, so the landing tolerance rejected feet that were only
   * just below the centre surface — and standing on the slope sank
   * the body centre ~24px into it; (2) the airborne landing
   * tolerance ignored horizontal closing speed, although moving
   * into a steep face raises the surface underfoot by up to
   * |vx|*dt*2 per step on top of the fall; (3) once the feet were
   * more than the tolerance below the surface, no later step ever
   * landed on the slope again. Now the surface is sampled at the
   * centre, the tolerance always includes the horizontal term, a
   * falling / grounded entity embedded in the body (but not passing
   * underneath a floating slope) is pushed back up onto the surface,
   * a grounded entity deep inside the body cannot walk further into
   * the rising side, and fast movement is substepped so no single
   * step moves more than ~8px (fall 980px/s, boss dash 800px/s,
   * knockback 640px/s).
   */
  private collide(
    e: { x: number; y: number; w: number; h: number; vx: number; vy: number; slopeGrad: number },
    dt: number, wasGrounded = false,
  ) {
    const travel = Math.max(Math.abs(e.vx), Math.abs(e.vy)) * dt;
    const steps = Math.max(1, Math.min(8, Math.ceil(travel / 8)));
    let grounded = false;
    for (let i = 0; i < steps; i++)
      grounded = this.collideStep(e, dt / steps, wasGrounded || grounded);
    return grounded;
  }

  private collideStep(
    e: { x: number; y: number; w: number; h: number; vx: number; vy: number; slopeGrad: number },
    dt: number, wasGrounded = false,
  ) {
    // X axis. Only resolve as a side hit when the entity was actually
    // outside the solid on that side before this step. A pre-existing
    // overlap (e.g. feet sunk a few px into the floor while a moving
    // platform carries the rider down/up at floor level) must never be
    // ejected to the solid's far edge — floor segments are hundreds of
    // px wide, so that ejection read as a teleport across the stage
    // the moment a direction key was pressed. Shallow vertical overlap
    // is left for the Y pass below to lift the entity back on top.
    const prevX = e.x;
    e.x += e.vx * dt;
    for (const s of this.solids()) {
      if (s.oneWay) continue;
      if (s.slope) {
        // The high-end vertical face blocks, and only when the feet
        // are well below the top (walking on the slope itself keeps
        // the feet within a step of the surface).
        const grad = slopeGradient(s);
        const feet = e.y + e.h;
        if (grad > 0 && e.vx < 0 && prevX >= s.x + s.w - 1 &&
            e.x < s.x + s.w && feet > s.y + 18 && e.y < s.y + s.h) {
          e.x = s.x + s.w; e.vx = 0;
        } else if (grad < 0 && e.vx > 0 && prevX + e.w <= s.x + 1 &&
            e.x + e.w > s.x && feet > s.y + 18 && e.y < s.y + s.h) {
          e.x = s.x - e.w; e.vx = 0;
        } else if (e.vx !== 0 &&
            Math.sign(e.vx) === Math.sign(grad) &&
            feet <= s.y + s.h + 2 &&
            Math.min(e.x + e.w, s.x + s.w) - Math.max(e.x, s.x) > 3) {
          // Inside the slope body (feet below the surface at the body
          // centre, but not underneath a floating slope): never move
          // further into the rising side. Grounded deep inside, that
          // was the pass-through exit; airborne on a short hop into
          // the face, it caps the visual sink at ~16px before the
          // Y-pass push-up lands the entity on the surface. Walking /
          // falling back out downhill and rising vertically through
          // (jump from a pit onto the slope) stay available. On the
          // surface itself feet == surf, so normal climbing and
          // jumping off the slope are unaffected.
          const cx = Math.max(s.x, Math.min(s.x + s.w, e.x + e.w / 2));
          const limit = wasGrounded ? 48 : 16;
          if (feet > slopeSurfaceY(s, cx) + limit) { e.x = prevX; e.vx = 0; }
        }
        continue;
      }
      if (e.x < s.x + s.w && e.x + e.w > s.x && e.y < s.y + s.h && e.y + e.h > s.y) {
        // Step-up assist: feet within a shallow step below the top
        // enter the overlap and the Y pass lifts the entity onto the
        // top instead of walling it off. Walking up a slope into the
        // ledge it connects to needs a taller step: the ledge wall
        // stops the body centre half a body-width before the slope
        // top, where the centre-sampled surface is still
        // |grad|*w/2 below the ledge (34px on a steep slope).
        const stepUp = wasGrounded && e.slopeGrad !== 0 &&
            Math.sign(e.vx) === Math.sign(e.slopeGrad)
          ? Math.abs(e.slopeGrad) * e.w / 2 + 8 : 18;
        if (e.y + e.h <= s.y + stepUp) continue;
        if (e.vx > 0 && prevX + e.w <= s.x + 1) { e.x = s.x - e.w; e.vx = 0; }
        else if (e.vx < 0 && prevX >= s.x + s.w - 1) { e.x = s.x + s.w; e.vx = 0; }
      }
    }
    // Y axis: collect the highest landing surface crossed / rested on
    // this step (flat tops, one-way platforms and slope surfaces can
    // overlap near a slope foot, so picking the highest is what keeps
    // the feet on the slope instead of the ground under it).
    const prevBottom = e.y + e.h;
    const prevTop = e.y;
    e.y += e.vy * dt;
    const newBottom = e.y + e.h;
    let landY = Infinity;
    let landGrad = 0;
    let headY: number | null = null;
    // Feet sample point for slopes: the body centre. (A leading-foot
    // bias put the sample ~24px up a steep surface from the centre,
    // which both sank the standing body into the slope and made the
    // landing tolerance reject a hop into the face.)
    const sampleX = e.x + e.w / 2;
    for (const s of this.solids()) {
      if (s.slope) {
        const overlap = Math.min(e.x + e.w, s.x + s.w) - Math.max(e.x, s.x);
        if (overlap <= 3) continue;
        const sx = Math.max(s.x, Math.min(s.x + s.w, sampleX));
        const surf = slopeSurfaceY(s, sx);
        // Land / stand: falling or grounded, feet were at (or a step
        // below, walking uphill) the surface and have reached it —
        // or, when already grounded, within snap range above it
        // (walking downhill faster than gravity pulls the feet down).
        // The tolerance always includes the horizontal closing term:
        // moving into a steep face raises the surface underfoot by
        // |vx|*dt*|grad| in the same step, airborne or not.
        const stepTol = 18 + Math.abs(e.vx * dt * slopeGradient(s));
        if (e.vy >= 0 && prevBottom <= surf + stepTol &&
            newBottom >= surf - (wasGrounded ? stepTol + 2 : 2)) {
          if (surf < landY) { landY = surf; landGrad = slopeGradient(s); }
        } else if (e.vy >= 0 && newBottom > surf &&
            prevBottom <= s.y + s.h + 2 && newBottom - surf <= 72) {
          // Embedded in the slope body: a short hop / knockback into
          // the face, or a fall that crossed the surface between
          // steps. Push back up onto the surface instead of sinking
          // to the ground inside the slope. prevBottom above the
          // body's bottom excludes passing underneath a floating
          // slope; the 72px cap keeps a body that is mostly below
          // the surface from teleporting up a tall face (the X pass
          // stops it walking further in, and moving back downhill
          // brings it within recovery range).
          if (surf < landY) { landY = surf; landGrad = slopeGradient(s); }
        } else if (e.vy < 0 && prevTop >= s.y + s.h - Math.max(10, -e.vy * dt + 2) &&
            e.y < s.y + s.h && prevBottom > s.y + s.h) {
          // Head bump on the underside of a floating slope.
          headY = s.y + s.h;
        }
        continue;
      }
      if (s.oneWay) {
        // ▼ drop-through: only the board(s) the player pressed ▼ on
        // stop catching them (enemies are unaffected); boards below
        // still land normally.
        if (e === this.p && this.dropThroughSolids.has(s)) continue;
        // Swept landing: feet crossed (or rested on) the top plane
        // this substep, whatever the overlap after the move -- a
        // fast fall can no longer tunnel past a thin board.
        // Corner assist: airborne feet that entered the board's
        // thickness from the side (diagonal fall onto the edge, or a
        // jump apex a few px short of clearing the top) snap up onto
        // it instead of sinking through the plank; the tolerance is
        // the plank thickness, capped so editor roofs (48px) do not
        // teleport the entity up a full tile. Grounded entities keep
        // the tight 8px tolerance, so walking under a low board on
        // the floor below never snaps up onto it (slope step-ups
        // keep the assist: feet legitimately below the board top).
        const tol = wasGrounded && e.slopeGrad === 0
          ? 8 : Math.min(20, Math.max(10, s.h));
        if (e.vy >= 0 && e.x < s.x + s.w && e.x + e.w > s.x &&
            prevBottom <= s.y + tol && newBottom >= s.y && s.y < landY) {
          landY = s.y; landGrad = 0;
        }
        continue;
      }
      if (!(e.x < s.x + s.w && e.x + e.w > s.x && e.y < s.y + s.h && e.y + e.h > s.y)) continue;
      if (e.vy >= 0 && prevBottom <= s.y + Math.max(10, e.vy * dt + 2)) {
        if (s.y < landY) { landY = s.y; landGrad = 0; }
      } else if (e.vy < 0 && prevTop >= s.y + s.h - Math.max(10, -e.vy * dt + 2)) {
        // Genuine underside hit (head was below the solid last step).
        // Without the prevTop guard, jumping while embedded in a tall
        // floor segment would drop the entity to the segment's bottom.
        headY = s.y + s.h;
      } else if (prevBottom <= s.y + 14 ||
          (wasGrounded && e.slopeGrad !== 0 && e.vy >= 0 &&
            prevBottom <= s.y + Math.abs(e.slopeGrad) * e.w / 2 + 8)) {
        // Shallow embed in the top surface (platform carry / step-up,
        // including the taller slope-to-ledge step above): rest back
        // on top instead of sinking or being ejected.
        if (s.y < landY) { landY = s.y; landGrad = 0; }
      }
    }
    let grounded = false;
    if (landY !== Infinity) {
      e.y = landY - e.h;
      if (e.vy > 0) e.vy = 0;
      grounded = true;
      e.slopeGrad = landGrad;
    } else {
      e.slopeGrad = 0;
      if (headY !== null) { e.y = headY; e.vy = 0; }
    }
    e.x = Math.max(8, Math.min(this.level.worldW - e.w - 8, e.x));
    return grounded;
  }

  private burst(x: number, y: number, color: string, n: number, speed = 220) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90,
        life: 0, maxLife: 0.35 + Math.random() * 0.4,
        color, size: 2 + Math.random() * 4, grav: 620,
      });
    }
  }

  /**
   * Vanish smoke: soft round puffs billowing up over a wide area.
   * Used when a kite ninja is defeated — body and kite disappear in
   * the puff instead of falling and lingering as a corpse.
   */
  private smokePuff(cx: number, top: number, bottom: number) {
    const colors = [
      "rgba(216,218,224,0.55)", "rgba(178,182,196,0.5)",
      "rgba(120,126,148,0.45)", "rgba(240,236,224,0.5)",
    ];
    for (let i = 0; i < 26; i++) {
      const x = cx + (Math.random() - 0.5) * 104;
      const y = top + Math.random() * (bottom - top);
      this.particles.push({
        x, y,
        vx: (x - cx) * 0.9 + (Math.random() - 0.5) * 36,
        vy: -26 - Math.random() * 58,
        life: 0, maxLife: 0.45 + Math.random() * 0.4,
        color: colors[i % colors.length] ?? "rgba(216,218,224,0.55)",
        size: 11 + Math.random() * 15, grav: 42, round: true,
      });
    }
  }

  // --- update -------------------------------------------------------------
  private update(dt: number) {
    const p = this.p;
    this.timeMs += dt * 1000;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.attackBuffer = Math.max(0, this.attackBuffer - dt);
    this.dropThroughT = Math.max(0, this.dropThroughT - dt);
    if (this.dropThroughSolids.size) {
      // A dropped-through board catches the player again once the
      // feet have cleared it (below its underside, or back above
      // its top after it fell away); the timer caps the rest.
      const feet = p.y + p.h;
      for (const s of this.dropThroughSolids)
        if (feet > s.y + s.h + 8 || feet < s.y - 8)
          this.dropThroughSolids.delete(s);
      if (this.dropThroughT <= 0) this.dropThroughSolids.clear();
    }
    p.gunCd = Math.max(0, p.gunCd - dt);
    p.bombCd = Math.max(0, p.bombCd - dt);
    this.noticeT = Math.max(0, this.noticeT - dt);
    p.invincible = Math.max(0, p.invincible - dt);
    p.attackInvincibleT = Math.max(0, p.attackInvincibleT - dt);
    this.gateNoticeT = Math.max(0, this.gateNoticeT - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.landT = Math.max(0, p.landT - dt);
    this.shake = Math.max(0, this.shake - dt * 26);

    if (p.dead) {
      p.deadT += dt;
      p.vy = Math.min(950, p.vy + GRAVITY * dt);
      p.vx *= 0.9;
      p.grounded = this.collide(p, dt, p.grounded);
      if (p.deadT > 1.5 && this.phase === "playing") {
        this.phase = "gameover";
        this.onGameOver?.(
          this.kills, this.gameOverKoban.before, this.gameOverKoban.after,
        );
      }
      this.updateFx(dt);
      return;
    }

    // Dynamic platforms move first and carry whoever stands on them.
    this.updatePlatforms(dt);
    this.updateCrates(dt);

    const attacking = p.attackStage >= 0;
    // Slope speed: uphill slower, downhill faster. Gentle (gradient
    // 0.5, about 26.6 degrees) barely matters, 45 degrees is a clear
    // climb, steep (gradient 2, about 63.4 degrees) is a slow scramble
    // up and a fast slide down. All three are climbable on foot.
    const slopeAbs = Math.abs(p.slopeGrad);
    const uphill = p.grounded && slopeAbs > 0 &&
      this.moveDir !== 0 && Math.sign(this.moveDir) === Math.sign(p.slopeGrad);
    const downhill = p.grounded && slopeAbs > 0 &&
      this.moveDir !== 0 && Math.sign(this.moveDir) !== Math.sign(p.slopeGrad);
    const slopeFactor = uphill
      ? (slopeAbs >= 1.5 ? 0.55 : slopeAbs >= 0.75 ? 0.8 : 0.92)
      : downhill
        ? (slopeAbs >= 1.5 ? 1.28 : slopeAbs >= 0.75 ? 1.16 : 1.08)
        : 1;
    const maxSpeed = 345 * slopeFactor;
    const accel = p.grounded ? 2600 : 1700;

    // Turning / skid detection
    if (this.moveDir !== 0 && !attacking) {
      if (this.moveDir !== p.dir) {
        if (p.grounded && Math.abs(p.vx) > 215) {
          p.skidT = 0.22;
          this.burst(p.x + p.w / 2, p.y + p.h - 4, "#d8c9a3", 6, 120);
        } else if (p.grounded && Math.abs(p.vx) <= 60) {
          p.turnT = 0.16;
        }
        p.dir = this.moveDir as 1 | -1;
      }
    }
    p.skidT = Math.max(0, p.skidT - dt);
    p.turnT = Math.max(0, p.turnT - dt);

    // Horizontal movement. While slashing on the ground the feet plant
    // (only each move's lunge carries the body); the 居合 / 突進 dash
    // owns vx outright until its recovery, so neither the plant-feet
    // decay nor the direction input can slow or steer it mid-dash.
    const dashing = attacking && !p.attackDashEnded &&
      (p.attackKind === "iai" || p.attackKind === "spearRush");
    if (dashing) {
      p.vx = p.dir * (p.attackKind === "iai"
        ? KATANA_IAI.dashSpeed : SPEAR_RUSH.dashSpeed);
    } else if (attacking && p.grounded) {
      p.vx *= Math.pow(0.0015, dt); // plant feet while slashing
    } else if (this.moveDir !== 0) {
      p.vx += this.moveDir * accel * dt;
      p.vx = Math.max(-maxSpeed, Math.min(maxSpeed, p.vx));
    } else if (p.grounded && slopeAbs >= 1.5) {
      // Standing still on a steep slope slides back down (gentle and
      // 45-degree slopes can be stood on; attacking plants the feet
      // even here, handled by the branch above).
      p.vx += -Math.sign(p.slopeGrad) * 760 * dt;
      p.vx = Math.max(-285, Math.min(285, p.vx));
    } else if (p.grounded) {
      const dec = 2400 * dt;
      p.vx = Math.abs(p.vx) <= dec ? 0 : p.vx - Math.sign(p.vx) * dec;
    } else {
      p.vx *= Math.pow(0.35, dt);
    }

    // Jump (coyote + buffer + variable height)
    p.coyote = p.grounded ? 0.09 : Math.max(0, p.coyote - dt);
    if (this.jumpBuffer > 0 && (p.grounded || p.coyote > 0) && p.hurtT <= 0 && !p.scriptedAir) {
      p.vy = -800;
      p.grounded = false;
      p.coyote = 0;
      this.jumpBuffer = 0;
      this.sfx.jump();
      this.burst(p.x + p.w / 2, p.y + p.h, "#e8e0c8", 5, 90);
    }
    // Variable jump height — but never clamp the katana's scripted
    // 切り上げ leap / 切りおろし windup rise / 居合 dash.
    if (!this.jumpHeld && !p.scriptedAir && p.vy < -300) p.vy = -300;
    // ▼ held in the air: fast-fall (heavier gravity, higher terminal
    // speed; while rising it also cuts the jump short). Scripted
    // moves （切り上げ / 切りおろし / 居合） keep their own velocity.
    const fastFall = this.downHeld && !p.grounded && !p.scriptedAir;
    p.vy = Math.min(
      fastFall ? 1320 : 980,
      p.vy + GRAVITY * dt * (p.vy > 0 ? 1.18 : 1) * (fastFall ? 1.9 : 1),
    );

    const wasGrounded = p.grounded;
    const fallSpeed = p.vy;
    p.grounded = this.collide(p, dt, p.grounded);
    if (p.grounded && !wasGrounded) {
      p.landT = 0.14;
      if (fallSpeed > 420) {
        this.sfx.land();
        this.burst(p.x + p.w / 2, p.y + p.h - 2, "#d8c9a3", 7, 110);
      }
    }
    if (p.grounded && !this.overHazard()) {
      p.lastGroundX = p.x; p.lastGroundY = p.y;
    }

    // Attack / combo
    this.updateAttack(dt);
    // Hazards
    this.checkHazards();
    // Enemies + boss
    for (const e of this.enemies) this.updateEnemy(e, dt);
    this.updateBoss(dt);
    this.updateChain(dt);
    this.updateFlames(dt);
    this.updateProjectiles(dt);
    this.updatePProjectiles(dt);
    this.updateItems(dt);
    this.updateTraps(dt);
    this.updateRain(dt);
    this.updateFx(dt);

    // Camera with lookahead
    const target = p.x + p.w / 2 - VIEW_W / 2 + p.dir * 70;
    this.camX += (target - this.camX) * Math.min(1, dt * 7);
    this.camX = Math.max(0, Math.min(Math.max(0, this.level.worldW - VIEW_W), this.camX));

    // Goal: the karakuri gate stays barred until all enemies fall;
    // everywhere else (gate doorway or glowing ground) stepping into
    // the goal zone clears. The zone is the same for both appearances.
    if (this.level.goalKind === "gate") {
      this.updateGateGoal(dt);
    } else if (!p.dead && this.phase === "playing" &&
        (!this.boss || this.boss.state === "dead") &&
        p.x + p.w > this.level.goalX - 45 && p.x < this.level.goalX + 45 &&
        p.y + p.h > this.level.goalY - 186 && p.y < this.level.goalY + 24) {
      this.phase = "clear";
      this.sfx.clear();
      this.burst(p.x + p.w / 2, p.y, "#d4a017", 40, 320);
      this.burst(p.x + p.w / 2, p.y, "#e88bb0", 30, 260);
      this.onClear?.(Math.round(this.timeMs), this.kills);
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.08) { this.hudTimer = 0; this.emitHud(); }
    this.pickAnim(dt);
  }

  private overHazard() {
    const p = this.p;
    return this.level.hazards.some(
      (h) => p.x + p.w > h.x && p.x < h.x + h.w && p.y + p.h > h.y - 30,
    );
  }


  // --- dynamic platforms （落ちる床 / 動く床） ------------------------------
  /** Platform the entity is standing on (feet at its top surface).
   *  The feet must be at (or a hair above) the platform top: someone
   *  standing on the static floor a few px below a lift's top surface
   *  is standing on the floor, not riding the lift. The loose +10px
   *  tolerance used before made the lift "carry" floor-standing
   *  players, sinking them into the floor on descent — and the next
   *  direction input then ejected them sideways (see collide). */
  private standingPlatform(e: { x: number; y: number; w: number; h: number }): DynPlatform | null {
    const bottom = e.y + e.h;
    for (const d of this.dynPlatforms) {
      // Falling floors carry their rider down (jump stays available
      // the whole way); only a gone floor carries nobody.
      if (d.state === "gone") continue;
      if (e.x + e.w > d.x + 2 && e.x < d.x + d.def.w - 2 &&
          bottom >= d.y - 6 && bottom <= d.y + 2) return d;
    }
    return null;
  }

  private updatePlatforms(dt: number) {
    const p = this.p;
    // Who is standing where, before anything moves (for carrying).
    const pPlat = !p.dead && p.grounded ? this.standingPlatform(p) : null;
    const ePlat = new Map<Enemy, DynPlatform>();
    for (const e of this.enemies) {
      if (e.state === "dead" || e.kind === "kite" || !e.grounded) continue;
      const d = this.standingPlatform(e);
      if (d) ePlat.set(e, d);
    }
    for (const d of this.dynPlatforms) {
      const prevX = d.x;
      const prevY = d.y;
      if (d.def.kind === "moving") {
        d.t += dt;
        const range = d.def.range ?? 192;
        const speed = d.def.speed ?? 90;
        // Sinusoidal ping-pong: eases at both ends, peak speed ~1.3x.
        const period = Math.max(0.8, (2 * range) / speed) * 1.2;
        const off = range * (0.5 - 0.5 * Math.cos((d.t / period) * Math.PI * 2));
        if (d.def.axis === "y") d.y = d.def.y - off;
        else d.x = d.def.x + off;
      } else {
        // Falling floor state machine: idle -> shaking (stood on) ->
        // falling -> gone. Once it has fallen it never respawns during
        // the run; only a stage restart / retry (reset()) restores it.
        switch (d.state) {
          case "idle":
            if (pPlat === d && !p.dead) {
              d.state = "shaking";
              d.t = 0.55;
              this.sfx.creak();
            }
            break;
          case "shaking":
            d.t -= dt;
            if (d.t <= 0) {
              d.state = "falling";
              d.vy = 30;
              this.sfx.platformFall();
              this.burst(d.x + d.def.w / 2, d.y + 8, "#c9b083", 10, 140);
            }
            break;
          case "falling":
            d.vy = Math.min(900, d.vy + GRAVITY * 0.85 * dt);
            d.y += d.vy * dt;
            if (d.y > VIEW_H + 70) d.state = "gone";
            break;
          case "gone":
            // Terminal for this run: no respawn (see above).
            break;
        }
      }
      d.dx = d.x - prevX;
      d.dy = d.y - prevY;
      d.solid.x = d.x;
      d.solid.y = d.y;
    }
    // Carry riders by their platform's movement this step.
    const carry = (e: { x: number; y: number; w: number; h: number }, d: DynPlatform) => {
      if (d.dx === 0 && d.dy === 0) return;
      const oldX = e.x;
      e.x += d.dx;
      // Wall guard: horizontal carry must not shove the rider into a
      // static solid they were outside of; leave them at the wall face
      // (the platform slides on without them) instead of embedding.
      if (d.dx !== 0 && this.solids().some((sol) => !sol.oneWay &&
          e.x < sol.x + sol.w && e.x + e.w > sol.x &&
          e.y < sol.y + sol.h && e.y + e.h > sol.y &&
          !(oldX < sol.x + sol.w && oldX + e.w > sol.x &&
            e.y < sol.y + sol.h && e.y + e.h > sol.y))) {
        e.x = oldX;
      }
      if (d.dy !== 0) {
        const oldY = e.y;
        const oldBottom = e.y + e.h;
        e.y += d.dy;
        // Crush guard: if carrying up would embed the rider in a solid
        // ceiling, leave them behind (the one-way floor slides past).
        if (d.dy < 0 && this.solids().some((sol) => !sol.oneWay &&
            e.x < sol.x + sol.w && e.x + e.w > sol.x &&
            e.y < sol.y + sol.h && e.y + e.h > sol.y)) {
          e.y = oldY;
        }
        // Floor guard: carrying down must never sink the rider into a
        // static floor the platform descends into (custom-stage lifts
        // can dip below floor level). Rest the rider on that floor and
        // let the platform continue down without them.
        if (d.dy > 0) {
          for (const sol of this.solids()) {
            if (sol.oneWay) continue;
            if (e.x < sol.x + sol.w && e.x + e.w > sol.x &&
                oldBottom <= sol.y + 2 && e.y + e.h > sol.y) {
              e.y = sol.y - e.h;
            }
          }
        }
      }
      e.x = Math.max(8, Math.min(this.level.worldW - e.w - 8, e.x));
    };
    if (pPlat) carry(p, pPlat);
    for (const [e, d] of ePlat) carry(e, d);
  }

  // --- wooden crates （武器で破壊・落下、復活なし） ------------------------------
  /** Roll an item drop （だんご / おにぎり / 小判）; kind or null. */
  private rollDrop(
    rates: { dango: number; onigiri: number; koban: number },
  ): ItemKind | null {
    const r = Math.random();
    if (r < rates.onigiri) return "onigiri";
    if (r < rates.onigiri + rates.dango) return "dango";
    if (r < rates.onigiri + rates.dango + rates.koban) return "koban";
    return null;
  }

  private spawnItem(kind: ItemKind, cx: number, cy: number) {
    this.items.push({
      kind, x: cx - 16, y: cy - 16,
      vx: (Math.random() - 0.5) * 130, vy: -300,
      w: 32, h: 32, t: 0, placed: false, grounded: false, slopeGrad: 0,
    });
    this.sfx.itemPop();
    this.burst(cx, cy, "#ffe9a8", 10, 170);
  }

  /** Smash a crate: splinters, sound, first-break item drop. Gone for
   *  the rest of the run (reset() restores it). Trap crates never
   *  smash — a hit lights their fuse instead. */
  private breakCrate(c: CrateState) {
    if (c.trap) { this.igniteTrap(c, TRAP_CHAIN_FUSE_SEC); return; }
    if (c.state === "broken") return;
    c.state = "broken";
    c.vy = 0;
    this.brokenCrates++;
    const cx = c.solid.x + c.solid.w / 2;
    const cy = c.solid.y + c.solid.h / 2;
    this.sfx.crateBreak();
    this.shake = Math.max(this.shake, 2.5);
    for (const color of ["#c89a5e", "#a97a42", "#8a5f30", "#e3c491"])
      this.burst(cx, cy, color, 9, 300);
    if (!c.looted) {
      c.looted = true;
      const drop = this.rollDrop(CRATE_DROP);
      if (drop) this.spawnItem(drop, cx, cy - 6);
    }
  }

  /** Weapon hit on crates in a box: normal crates smash, trap crates
   *  light their fuse. Returns true if anything was hit. */
  private hitCratesInBox(x0: number, x1: number, y0: number, y1: number): boolean {
    let hit = false;
    for (const c of this.crates) {
      if (c.state !== "intact" && c.state !== "falling") continue;
      const s = c.solid;
      if (s.x + s.w < x0 || s.x > x1 || s.y + s.h < y0 || s.y > y1) continue;
      if (c.trap) this.igniteTrap(c);
      else this.breakCrate(c);
      hit = true;
    }
    return hit;
  }

  /** Light a trap crate's fuse (weapon hit, or a neighbouring blast
   *  with the shorter chain fuse). Already-lit crates keep the
   *  shorter of the two fuses. */
  private igniteTrap(c: CrateState, fuse = TRAP_FUSE_SEC) {
    if (!c.trap || c.state === "broken") return;
    if (c.fuse >= 0 && c.fuse <= fuse) return;
    const firstLight = c.fuse < 0;
    c.fuse = fuse;
    c.fuseTotal = Math.max(fuse, 0.01);
    if (firstLight) {
      this.sfx.fuse();
      this.texts.push({
        x: c.solid.x + c.solid.w / 2, y: c.solid.y - 14,
        text: "罠木箱!", color: "#ff9d5c", life: 0,
      });
      this.burst(c.solid.x + c.solid.w / 2 + 16, c.solid.y - 5, "#ffd75e", 8, 160);
    }
  }

  /**
   * Trap crate detonation: radius TRAP_RADIUS. Hurts the player
   * (1 HP, knockback away from the crate), enemies and the boss
   * (TRAP_DAMAGE), smashes normal crates and chain-lights other trap
   * crates with the short fuse. Gone for the rest of the run.
   */
  private explodeTrapCrate(c: CrateState) {
    if (c.state === "broken") return;
    const cx = c.solid.x + c.solid.w / 2;
    const cy = c.solid.y + c.solid.h / 2;
    c.state = "broken";
    c.vy = 0;
    c.fuse = -1;
    this.brokenCrates++;
    this.sfx.explosion();
    this.shake = Math.max(this.shake, 8);
    this.burst(cx, cy, "#f5a623", 34, 430);
    this.burst(cx, cy, "#e67e22", 24, 310);
    this.burst(cx, cy, "#c89a5e", 16, 360);
    this.burst(cx, cy - 8, "rgba(90,84,78,0.9)", 16, 180);
    this.texts.push({ x: cx, y: cy - 40, text: "罠爆発!", color: "#ff9d5c", life: 0 });
    const p = this.p;
    const pdx = p.x + p.w / 2 - cx;
    const pdy = p.y + p.h / 2 - cy;
    if (!p.dead && pdx * pdx + pdy * pdy <= TRAP_RADIUS * TRAP_RADIUS)
      this.damagePlayer(cx, 1);
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      const dx = e.x + e.w / 2 - cx;
      const dy = e.y + e.h / 2 - cy;
      if (dx * dx + dy * dy <= TRAP_RADIUS * TRAP_RADIUS)
        this.damageEnemy(e, TRAP_DAMAGE, dx >= 0 ? 1 : -1, 520, -330, `罠爆発 ${TRAP_DAMAGE}`);
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle") {
      const dx = b.x + b.w / 2 - cx;
      const dy = b.y + b.h / 2 - cy;
      if (dx * dx + dy * dy <= (TRAP_RADIUS + 26) * (TRAP_RADIUS + 26))
        this.damageBoss(TRAP_DAMAGE, dx >= 0 ? 1 : -1, `罠爆発 ${TRAP_DAMAGE}`);
    }
    for (const o of this.crates) {
      if (o === c || (o.state !== "intact" && o.state !== "falling")) continue;
      const os = o.solid;
      const nearX = Math.max(os.x, Math.min(cx, os.x + os.w));
      const nearY = Math.max(os.y, Math.min(cy, os.y + os.h));
      const dx = nearX - cx;
      const dy = nearY - cy;
      if (dx * dx + dy * dy > TRAP_RADIUS * TRAP_RADIUS) continue;
      if (o.trap) this.igniteTrap(o, TRAP_CHAIN_FUSE_SEC);
      else this.breakCrate(o);
    }
  }

  /**
   * Highest support top under a crate within [fromBottom, toBottom]:
   * static solids, intact crates, dynamic platforms, and the heads of
   * the player / enemies / boss (a crate rests on a head rather than
   * crushing whoever stands under it). Infinity when unsupported.
   */
  private crateSupportTop(c: CrateState, fromBottom: number, toBottom: number): number {
    const s = c.solid;
    let top = Infinity;
    const consider = (x: number, w: number, y: number) => {
      if (y < fromBottom - 2 || y > toBottom) return;
      if (Math.min(s.x + s.w, x + w) - Math.max(s.x, x) <= 4) return;
      top = Math.min(top, y);
    };
    for (const sol of this.solids()) {
      if (sol === s) continue;
      const other = this.crateBySolid.get(sol);
      if (other && other.state === "falling") continue;
      // A crate rests on a slope at the surface height under its
      // centre (it does not slide; slopes are terrain, crates wedge).
      if (sol.slope) {
        const cx = Math.max(sol.x, Math.min(sol.x + sol.w, s.x + s.w / 2));
        consider(sol.x, sol.w, slopeSurfaceY(sol, cx));
      } else {
        consider(sol.x, sol.w, sol.y);
      }
    }
    const p = this.p;
    if (!p.dead) consider(p.x, p.w, p.y);
    for (const e of this.enemies)
      if (e.state !== "dead" && e.kind !== "kite") consider(e.x, e.w, e.y);
    if (this.boss && this.boss.state !== "dead" && this.boss.state !== "idle")
      consider(this.boss.x, this.boss.w, this.boss.y);
    return top;
  }

  private updateCrates(dt: number) {
    for (const c of this.crates) {
      const s = c.solid;
      // Lit trap crate: fuse burns down wherever the crate is
      // (standing, falling), sparks flying, then it detonates.
      if (c.trap && c.fuse >= 0 && (c.state === "intact" || c.state === "falling")) {
        c.fuse -= dt;
        if (Math.random() < 0.75)
          this.burst(s.x + s.w / 2 + 16, s.y - 5, "#ffd75e", 2, 130);
        if (c.fuse <= 0) { this.explodeTrapCrate(c); continue; }
      }
      switch (c.state) {
        case "intact": {
          // Support smashed away (or a platform slid out): start falling.
          const bottom = s.y + s.h;
          if (this.crateSupportTop(c, bottom, bottom + 2) === Infinity) {
            c.state = "falling";
            c.vy = 0;
          }
          break;
        }
        case "falling": {
          const prevBottom = s.y + s.h;
          c.vy = Math.min(900, c.vy + GRAVITY * dt);
          s.y += c.vy * dt;
          const top = this.crateSupportTop(c, prevBottom, s.y + s.h);
          if (top !== Infinity) {
            s.y = top - s.h;
            c.state = "intact";
            c.vy = 0;
            this.sfx.land();
            this.burst(s.x + s.w / 2, top - 2, "#d8c9a3", 6, 110);
          } else if (s.y > VIEW_H + 80) {
            // Fell into a hole / moat: gone for the rest of the run.
            c.state = "broken";
            c.vy = 0;
            c.fuse = -1;
            this.brokenCrates++;
          }
          break;
        }
        case "broken":
          // Smashed / detonated / lost in a hole: stays gone until
          // the stage restarts (reset() restores it).
          break;
      }
    }
  }

  // --- items （だんご / おにぎり / 小判） -----------------------------------
  private updateItems(dt: number) {
    const p = this.p;
    for (const item of this.items) {
      item.t += dt;
      const prevVy = item.vy;
      const prevBottom = item.y + item.h;
      item.vy = Math.min(760, item.vy + 1400 * dt);
      if (item.grounded && Math.abs(item.slopeGrad) >= 1.5) {
        // Items rest on gentle / 45-degree slopes but roll / slide
        // down a steep one.
        item.vx += -Math.sign(item.slopeGrad) * 620 * dt;
        item.vx = Math.max(-240, Math.min(240, item.vx));
      } else if (item.grounded) item.vx *= Math.pow(0.001, dt);
      item.grounded = this.collide(item, dt, item.grounded);
      if (item.grounded && prevVy > 320) {
        // Small bounce on landing, then settle.
        item.vy = -prevVy * 0.32;
        item.y -= 1;
        item.grounded = false;
      }
      // Rest on spike tips instead of sinking into the bed.
      for (const h of this.level.hazards) {
        if (h.kind !== "spikes") continue;
        if (item.x + item.w > h.x && item.x < h.x + h.w &&
            prevBottom <= h.y + 8 && item.y + item.h > h.y && item.vy >= 0) {
          item.y = h.y - item.h;
          item.vy = 0;
          item.grounded = true;
        }
      }
      // Pickup: healing items are collected even at full HP (the heal
      // simply clamps at maxHp), so touching one always consumes it.
      // Dropped items need a beat to pop out before they can be taken.
      if (!p.dead && this.phase === "playing" &&
          (item.placed || item.t > 0.3) &&
          item.x + item.w > p.x - 4 && item.x < p.x + p.w + 4 &&
          item.y + item.h > p.y - 4 && item.y < p.y + p.h + 4) {
        if (item.kind === "koban") {
          const before = this.powerLevel;
          if (this.kobanEarning) {
            this.koban++;
            this.onKobanChange?.(this.koban);
          }
          item.t = 9999; // consumed (filtered below)
          this.sfx.coin();
          this.burst(p.x + p.w / 2, p.y + 16, "#ffd75e", 10, 190);
          this.texts.push({
            x: p.x + p.w / 2, y: p.y - 22,
            text: this.kobanEarning
              ? `小判 ${this.koban}` : "小判（テストプレイは加算なし）",
            color: "#ffd75e", life: 0,
          });
          if (this.powerLevel > before) {
            this.sfx.powerUp();
            this.shake = Math.max(this.shake, 3);
            this.burst(p.x + p.w / 2, p.y + 30, "#ffe9a8", 26, 300);
            this.texts.push({
              x: p.x + p.w / 2, y: p.y - 48,
              text: `武器強化 Lv${this.powerLevel}!`, color: "#ffe9a8", life: 0,
            });
          }
          this.emitHud();
          continue;
        }
        const spec = HEAL_ITEMS[item.kind];
        const healed = Math.min(spec.heal, p.maxHp - p.hp);
        p.hp += healed;
        item.t = 9999; // consumed (filtered below)
        this.sfx.heal(item.kind === "onigiri");
        this.burst(p.x + p.w / 2, p.y + 18, "#8fe388", 14, 200);
        this.burst(p.x + p.w / 2, p.y + 18, "#ffe9a8", 8, 150);
        this.texts.push({
          x: p.x + p.w / 2, y: p.y - 22,
          text: healed > 0 ? `${spec.label} HP+${healed}` : `${spec.label} 回収`,
          color: "#8fe388", life: 0,
        });
        this.emitHud();
      }
    }
    this.items = this.items.filter((item) => {
      if (item.t > 9000) return false;
      if (!item.placed && item.t > ITEM_DESPAWN_SEC) return false;
      if (item.y > VIEW_H + 70) return false;
      // Fell in the moat: splash and gone.
      for (const h of this.level.hazards) {
        if (h.kind !== "water") continue;
        const cx = item.x + item.w / 2;
        if (cx > h.x && cx < h.x + h.w && item.y + item.h > h.y + 10) {
          this.burst(cx, h.y + 4, "#7ec8f2", 10, 170);
          return false;
        }
      }
      return true;
    });
  }

  // --- spike traps （落下とげ / 出現棘） ------------------------------------
  /**
   * Falling spikes hang until the player passes underneath, shake as a
   * telegraph (no floor shadow), then drop: 1 HP on contact
   * while falling. The spike embeds in the floor, then its chain
   * winches it slowly back up to the hanging spot (no contact damage
   * while rising, so the player can pass under it) and the cycle
   * repeats — it never vanishes and reappears. Over a pit the chain
   * stops it at DROP_SPIKE_MAX_DROP and winches it back the same way.
   * Pop-up stakes cycle on a fixed period (hidden -> warning peek ->
   * thrust -> hold -> retract) and deal 1 HP while extended. Both
   * hurt only the player.
   */
  private updateTraps(dt: number) {
    const p = this.p;
    const pcx = p.x + p.w / 2;
    for (const d of this.dropSpikes) {
      switch (d.state) {
        case "hanging": {
          d.t = Math.max(0, d.t - dt); // re-hang grace
          if (!p.dead && this.phase === "playing" && d.t <= 0 &&
              Math.abs(pcx - d.x) < 36 &&
              p.y > d.y + 46 && p.y - d.y < 360) {
            d.state = "shaking";
            d.t = DROP_SPIKE_SHAKE_SEC;
            this.sfx.creak();
          }
          break;
        }
        case "shaking":
          d.t -= dt;
          if (d.t <= 0) {
            d.state = "falling";
            d.vy = 60;
            d.struck = false;
            this.sfx.spikeDrop();
          }
          break;
        case "falling": {
          const prevBottom = d.y + 61;
          d.vy = Math.min(1050, d.vy + 2400 * dt);
          d.y += d.vy * dt;
          // Contact: the stake body (centre column) vs the player.
          if (!d.struck && !p.dead &&
              pcx > d.x - 26 && pcx < d.x + 26 &&
              p.y + p.h > d.y + 14 && p.y < d.y + 61) {
            d.struck = true;
            this.damagePlayer(d.x, 1);
          }
          // Land on the highest solid top the tip crosses.
          let top = Infinity;
          for (const sol of this.solids()) {
            if (d.x < sol.x - 4 || d.x > sol.x + sol.w + 4) continue;
            const surf = sol.slope
              ? slopeSurfaceY(sol, Math.max(sol.x, Math.min(sol.x + sol.w, d.x)))
              : sol.y;
            if (surf >= prevBottom - 2 && surf <= d.y + 61)
              top = Math.min(top, surf);
          }
          if (top !== Infinity) {
            d.y = top - 61;
            d.state = "stuck";
            d.t = DROP_SPIKE_STUCK_SEC;
            this.sfx.spikeStick();
            this.shake = Math.max(this.shake, 2.5);
            this.burst(d.x, top - 2, "#d8c9a3", 8, 130);
          } else if (d.y >= d.def.y + DROP_SPIKE_MAX_DROP) {
            // No floor below (pit): the chain runs out and the winch
            // pulls it straight back up.
            d.y = d.def.y + DROP_SPIKE_MAX_DROP;
            d.state = "raising";
            d.vy = 0;
            if (Math.abs(pcx - d.x) < 540) this.sfx.creak();
          }
          break;
        }
        case "stuck":
          d.t -= dt;
          if (d.t <= 0) {
            d.state = "raising";
            d.vy = 0;
            if (Math.abs(pcx - d.x) < 540) this.sfx.creak();
          }
          break;
        case "raising":
          // Winched up on the chain; no contact damage while rising.
          d.y -= DROP_SPIKE_RAISE_SPEED * dt;
          if (d.y <= d.def.y) {
            d.y = d.def.y;
            d.vy = 0;
            d.state = "hanging";
            d.t = 0.45; // grace before it can drop again
          }
          break;
      }
    }
    for (const s of this.popSpikes) {
      // Per-spike period (editor setting, default 2.4s); the phase
      // fractions are the old fixed timings scaled to the period:
      // hidden 0-37.5% / warning peek 37.5-50% / thrust 50-56.25% /
      // hold 56.25-85.4% / retract 85.4-100%.
      const period = s.def.periodSec ?? POP_SPIKE_PERIOD;
      const prev = s.t % period;
      s.t += dt;
      const cycle = s.t % period;
      const f = cycle / period;
      if (f < 0.375) s.ext01 = 0;
      else if (f < 0.5) s.ext01 = ((f - 0.375) / 0.125) * 0.18;
      else if (f < 0.5625) s.ext01 = 0.18 + ((f - 0.5) / 0.0625) * 0.82;
      else if (f < 0.854) s.ext01 = 1;
      else s.ext01 = Math.max(0, 1 - (f - 0.854) / 0.146);
      s.warning = f >= 0.375 && f < 0.5625;
      if (prev < period * 0.5 && cycle >= period * 0.5 &&
          Math.abs(pcx - (s.def.x + 24)) < 540) this.sfx.spikePop();
      if (s.ext01 <= 0.55 || p.dead || this.phase !== "playing") continue;
      // Reach: lengthTiles blocks minus the plate inset (3 tiles
      // default = 136px of stake; 1 tile = the old 40px).
      const lengthTiles = s.def.lengthTiles ?? POP_SPIKE_DEFAULT_LENGTH_TILES;
      const ext = s.ext01 * (lengthTiles * TILE - 8);
      const { x, y, dir } = s.def;
      let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
      if (dir === "up") { x0 = x + 7; x1 = x + 41; y0 = y + 42 - ext; y1 = y + 44; }
      else if (dir === "down") { x0 = x + 7; x1 = x + 41; y0 = y + 4; y1 = y + 6 + ext; }
      else if (dir === "right") { x0 = x + 40; x1 = x + 42 + ext; y0 = y + 7; y1 = y + 41; }
      else { x0 = x + 6 - ext; x1 = x + 8; y0 = y + 7; y1 = y + 41; }
      if (p.x + p.w - 6 > x0 && p.x + 6 < x1 &&
          p.y + p.h - 4 > y0 && p.y + 6 < y1)
        this.damagePlayer(x + 24, 1);
    }
  }

  // --- gate goal （全敵撃破で門が開く） -------------------------------------
  private updateGateGoal(dt: number) {
    const p = this.p;
    const remaining = this.remainingEnemies();
    if (remaining <= 0 && this.goalOpenT < 1) {
      if (!this.goalAnnounced) {
        this.goalAnnounced = true;
        this.sfx.gateOpen();
        this.sfx.drum();
        this.shake = Math.max(this.shake, 5);
        this.texts.push({
          x: this.level.goalX, y: this.level.goalY - 220,
          text: "門が開いた!", color: "#ffd75e", life: 0,
        });
        this.burst(this.level.goalX, this.level.goalY - 90, "#ffd75e", 34, 300);
        this.emitHud();
      }
      this.goalOpenT = Math.min(1, this.goalOpenT + dt / 0.9);
    }
    if (this.phase !== "playing" || p.dead) return;
    const pcx = p.x + p.w / 2;
    const atGateHeight = p.y + p.h > this.level.goalY - 170 && p.y < this.level.goalY + 24;
    if (this.goalOpenT > 0.55 && Math.abs(pcx - this.level.goalX) < 46 && atGateHeight) {
      this.phase = "clear";
      this.sfx.clear();
      this.burst(pcx, p.y, "#d4a017", 40, 320);
      this.burst(pcx, p.y, "#e88bb0", 30, 260);
      this.onClear?.(Math.round(this.timeMs), this.kills);
    } else if (remaining > 0 && Math.abs(pcx - this.level.goalX) < 96 && atGateHeight &&
        this.gateNoticeT <= 0) {
      this.gateNoticeT = 1.6;
      this.texts.push({
        x: pcx, y: p.y - 20,
        text: `門は閉まっている… 残り敵${remaining}体`, color: "#ffb3a0", life: 0,
      });
    }
  }

  // --- ground flames （床を伝う炎） ------------------------------------------
  private igniteFlame(x: number, floorY: number, hitSolid?: Solid, maxHalf = 82) {
    // Bound the burn to the contiguous floor span at this exact height:
    // walk outward across solids whose top matches floorY and that touch
    // or overlap the span so far. A pit, a floor edge or a step up/down
    // (different top) stops the spread there.
    let left = hitSolid ? hitSolid.x : x - maxHalf;
    let right = hitSolid ? hitSolid.x + hitSolid.w : x + maxHalf;
    const plat = hitSolid
      ? this.dynPlatforms.find((d) => d.solid === hitSolid) ?? null
      : null;
    // Dynamic platforms never join the span: fire on one stays on that
    // platform alone, and fire on static floor doesn't creep onto a
    // platform that may drop/move away and leave it burning over a pit.
    const slopeSolid = hitSolid?.slope ? hitSolid : null;
    if (slopeSolid) { left = slopeSolid.x; right = slopeSolid.x + slopeSolid.w; }
    let expanded = !plat && !slopeSolid;
    while (expanded) {
      expanded = false;
      for (const s of this.solids()) {
        if (s.slope) continue;
        if (Math.abs(s.y - floorY) > 1) continue;
        if (this.dynPlatforms.some((d) => d.solid === s)) continue;
        if (s.x <= right + 2 && s.x + s.w >= left - 2) {
          if (s.x < left) { left = s.x; expanded = true; }
          if (s.x + s.w > right) { right = s.x + s.w; expanded = true; }
        }
      }
    }
    this.flames.push({
      x, y: floorY, halfW: 12, maxHalf, spreadL: 0, spreadR: 0,
      left, right, plat, slopeSolid, t: 0, life: 2.8,
    });
    this.sfx.flameIgnite();
    this.burst(x, floorY - 6, "#f5a623", 14, 210);
    this.burst(x, floorY - 4, "#e67e22", 10, 150);
  }

  private updateFlames(dt: number) {
    const p = this.p;
    for (const f of this.flames) {
      f.t += dt;
      // Fire on a dynamic platform rides it; if the platform drops or
      // vanishes, the patch goes with it rather than floating in air.
      if (f.plat) {
        if (f.plat.state === "falling" || f.plat.state === "gone") {
          f.t = f.life;
          continue;
        }
        f.x += f.plat.dx;
        f.left += f.plat.dx;
        f.right += f.plat.dx;
        f.y = f.plat.y;
      }
      // Spread sideways fast, burn, then shrink away — but never past
      // the floor span it ignited on.
      const grow = Math.min(1, f.t / 0.55);
      const shrink = f.t > f.life - 0.5 ? Math.max(0, (f.life - f.t) / 0.5) : 1;
      f.halfW = f.maxHalf * grow * shrink;
      f.spreadL = Math.min(f.halfW, Math.max(0, f.x - f.left));
      f.spreadR = Math.min(f.halfW, Math.max(0, f.right - f.x));
      if (Math.random() < 0.5 && f.spreadL + f.spreadR > 0) {
        this.particles.push({
          x: f.x - f.spreadL + Math.random() * (f.spreadL + f.spreadR), y: f.y - 4,
          vx: (Math.random() - 0.5) * 36, vy: -70 - Math.random() * 80,
          life: 0, maxLife: 0.4 + Math.random() * 0.3,
          color: Math.random() < 0.5 ? "#f5a623" : "#e67e22",
          size: 3 + Math.random() * 4, grav: -160,
        });
      }
      const flameY = f.slopeSolid
        ? slopeSurfaceY(f.slopeSolid,
            Math.max(f.slopeSolid.x, Math.min(f.slopeSolid.x + f.slopeSolid.w, p.x + p.w / 2)))
        : f.y;
      if (!p.dead && p.x + p.w > f.x - f.spreadL && p.x < f.x + f.spreadR &&
          p.y + p.h > flameY - 36 && p.y < flameY + 8) {
        this.damagePlayer(f.x, 1);
      }
    }
    this.flames = this.flames.filter((f) => f.t < f.life);
  }

  // --- Hanzo's chain sickle -------------------------------------------------
  private updateChain(dt: number) {
    const ch = this.chain;
    const b = this.boss;
    if (!ch || !b) return;
    const p = this.p;
    if (b.state === "dead" || b.state === "stun") ch.state = "return";
    if (ch.state === "extend") {
      const stepX = ch.vx * dt;
      const stepY = ch.vy * dt;
      ch.x += stepX;
      ch.y += stepY;
      ch.dist += Math.hypot(stepX, stepY);
      if (!ch.struck && !p.dead &&
          ch.x > p.x - 6 && ch.x < p.x + p.w + 6 &&
          ch.y > p.y - 4 && ch.y < p.y + p.h + 4) {
        ch.struck = true;
        this.damagePlayer(b.x + b.w / 2, 1);
        ch.state = "return";
      } else if (ch.dist > 480 || this.pointInSolid(ch.x, ch.y)) {
        if (this.pointInSolid(ch.x, ch.y)) this.burst(ch.x, ch.y, "#cfd8e2", 8, 180);
        ch.state = "return";
      }
    } else {
      const hx = b.x + b.w / 2 + b.dir * 26;
      const hy = b.y + 30;
      const dx = hx - ch.x;
      const dy = hy - ch.y;
      const dist = Math.hypot(dx, dy);
      const speed = 1020;
      if (dist < speed * dt + 14) {
        this.chain = null;
        if (b.state === "chain") {
          b.state = "recover";
          b.t = b.phase2 ? this.bp("chainReturnRecoverPhase2", 0.5) : this.bp("chainReturnRecover", 0.68);
        }
        return;
      }
      ch.x += (dx / dist) * speed * dt;
      ch.y += (dy / dist) * speed * dt;
    }
  }

  private updateAttack(dt: number) {
    const p = this.p;
    const combo = this.combo();
    if (p.attackStage < 0) {
      // A buffered tap or a held button both start the form. Holding
      // through hurt / reload / cooldown simply waits (the form
      // resumes when the gate opens); a tap during reload only gets
      // the notice, because its buffer is spent here.
      if ((this.attackBuffer > 0 || this.attackHeld) && p.hurtT <= 0) {
        // Gun reload / bomb cooldown gate (movement & switching stay free).
        if (p.weapon === "gun" && p.gunCd > 0) {
          if (this.attackBuffer > 0) {
            this.attackBuffer = 0;
            this.notice("装填中…");
          }
          return;
        }
        if (p.weapon === "bomb" && p.bombCd > 0) {
          if (this.attackBuffer > 0) {
            this.attackBuffer = 0;
            this.notice("爆弾クールダウン中…");
          }
          return;
        }
        this.attackBuffer = 0;
        this.startSwing(0);
      }
      return;
    }
    const stage = combo[p.attackStage];
    if (!stage) {
      p.attackStage = -1; p.attackKind = null; p.scriptedAir = false;
      p.attackInvincibleT = 0; p.attackDashEnded = false;
      return;
    }
    p.attackT += dt;
    const slam = p.weapon === "katana" && stage.kind === "slam";
    const iai = p.weapon === "katana" && stage.kind === "iai";
    const rush = p.weapon === "spear" && stage.spearKind === "spearRush";
    if (slam && !p.attackHitDone) {
      // 切りおろし: wind up overhead (still rising / hovering), then
      // plunge. The blow lands on touchdown, not on a fixed timer;
      // over a pit it times out in mid-air so the combo never hangs.
      if (!p.attackDive && p.attackT >= stage.hitAt * 0.55) {
        p.attackDive = true;
        p.vy = 920;
        p.vx = p.dir * 270;
        this.sfx.katanaThrust();
      } else if (!p.attackDive) {
        p.vy = Math.min(p.vy, -140);
      }
      if (p.attackDive && (p.grounded || p.attackT >= stage.dur + 0.38)) {
        p.attackHitDone = true;
        this.applySlashHit(p.attackStage);
        this.spawnSwordWave();
        this.sfx.swordWave();
        this.shake = Math.max(this.shake, 6);
        this.burst(p.x + p.w / 2 + p.dir * 30, p.y + p.h - 4, "#bfe3ff", 14, 240);
        this.burst(p.x + p.w / 2, p.y + p.h - 2, "#d8c9a3", 9, 150);
      }
    }
    if (iai) {
      // 居合: dash forward at fixed speed with the blade out — the
      // hit is continuous (once per target, see applySlashHit) and
      // the dash itself is invincible. Recovery drops to a short
      // slide with no invincibility. vy is capped so the dash stays
      // level off a ledge / in the air instead of arcing down.
      const dashDur = stage.dur * KATANA_IAI.dashFraction;
      if (p.attackT <= dashDur) {
        p.vx = p.dir * KATANA_IAI.dashSpeed;
        p.vy = Math.min(p.vy, 60);
        this.particles.push({
          x: p.x + p.w / 2 - p.dir * 16, y: p.y + 18 + Math.random() * 44,
          vx: -p.dir * 160, vy: 0,
          life: 0, maxLife: 0.22, color: "rgba(160,220,255,0.75)",
          size: 3.5, grav: 0,
        });
      } else if (!p.attackDashEnded) {
        p.attackDashEnded = true;
        p.attackInvincibleT = 0;
        p.vx = p.dir * 80;
      }
      if (p.attackT >= stage.hitAt) this.applySlashHit(p.attackStage);
    }
    if (rush) {
      // 突進: rush forward at fixed speed while spinning the spear
      // three turns — the hit is continuous through the dash and
      // covers both sides (once per target, see applySlashHit), and
      // the dash itself is invincible. Recovery drops to a short
      // slide with no invincibility and no hit. vy is capped so the
      // rush stays level off a ledge / in the air.
      if (p.attackT <= SPEAR_RUSH.dashDur) {
        p.vx = p.dir * SPEAR_RUSH.dashSpeed;
        p.vy = Math.min(p.vy, 60);
        // Dust kicked up at the feet + a green-white spin streak.
        this.particles.push({
          x: p.x + p.w / 2 - p.dir * 14, y: p.y + p.h - 4,
          vx: -p.dir * 190, vy: -30,
          life: 0, maxLife: 0.26, color: "rgba(216,201,163,0.8)",
          size: 3.5, grav: 0,
        });
        const spinA = (p.attackT / SPEAR_RUSH.dashDur) *
          SPEAR_RUSH.spins * Math.PI * 2 - 1.2;
        this.particles.push({
          x: p.x + p.w / 2 + Math.cos(spinA) * SPEAR_RUSH.range * p.dir,
          y: p.y + 13 + Math.sin(spinA) * SPEAR_RUSH.range * 0.72,
          vx: -p.dir * 120, vy: 0,
          life: 0, maxLife: 0.16, color: "rgba(170,225,190,0.8)",
          size: 3, grav: 0,
        });
      } else if (!p.attackDashEnded) {
        p.attackDashEnded = true;
        p.attackInvincibleT = 0;
        p.vx = p.dir * 110;
      }
      if (p.attackT >= stage.hitAt && p.attackT <= SPEAR_RUSH.dashDur)
        this.applySlashHit(p.attackStage);
    }
    // Blade weapons deal with arrows / shuriken through the whole
    // active part of the swing (katana Lv2+ はじき返し, otherwise
    // 斬り落とし; see reflectProjectiles); gun and bomb cannot. The
    // rush spin only cuts them down while the dash is running.
    if ((p.weapon === "katana" || p.weapon === "spear") &&
        p.attackT >= 0.03 &&
        (rush ? p.attackT <= SPEAR_RUSH.dashDur
          : p.attackT <= stage.dur * 0.9 ||
            (slam && p.attackDive && !p.attackHitDone)))
      this.reflectProjectiles();
    if (!slam && !iai && !rush && !p.attackHitDone && p.attackT >= stage.hitAt) {
      p.attackHitDone = true;
      if (p.weapon === "gun") this.firePlayerGun();
      else if (p.weapon === "bomb") this.throwPlayerBomb();
      else this.applySlashHit(p.attackStage);
    }
    // A slam still falling at its nominal end holds the stage until
    // it lands (bounded by the mid-air timeout above).
    const slamHolding = slam && !p.attackHitDone && p.attackT < stage.dur + 0.42;
    if (p.attackT >= stage.dur && !slamHolding) {
      const next = p.attackStage + 1;
      const wantsMore = this.attackBuffer > 0 || this.attackHeld;
      if (wantsMore && next < combo.length) {
        this.attackBuffer = 0;
        this.startSwing(next);
      } else if (this.attackHeld && next >= combo.length &&
          !(p.weapon === "gun" && p.gunCd > 0) &&
          !(p.weapon === "bomb" && p.bombCd > 0)) {
        // Held button: the form loops straight back to its first
        // move. Gun / bomb end the swing instead and let the idle
        // gate above wait out the reload / cooldown silently.
        this.attackBuffer = 0;
        this.startSwing(0);
      } else {
        p.attackStage = -1;
        p.attackT = 0;
        p.attackKind = null;
        p.attackDive = false;
        p.scriptedAir = false;
        p.attackInvincibleT = 0;
        p.attackDashEnded = false;
      }
      this.emitHud();
    }
  }

  private notice(text: string) {
    if (this.noticeT > 0) return;
    this.noticeT = 0.7;
    this.texts.push({
      x: this.p.x + this.p.w / 2, y: this.p.y - 18,
      text, color: "#ffd75e", life: 0,
    });
  }

  private startSwing(stage: number) {
    const p = this.p;
    const spec = this.combo()[stage];
    if (!spec) return;
    // Facing is locked during a swing, but each new move (including
    // the held-button loop back to move 1) turns toward the held
    // direction first — so holding attack + ◀/▶ keeps attacking that
    // way, and flipping direction mid-combo turns at the next move.
    // With no direction held, the current facing is kept.
    if (this.moveDir !== 0) p.dir = this.moveDir as 1 | -1;
    p.attackStage = stage;
    p.attackT = 0;
    p.attackHitDone = false;
    p.attackKind = spec.kind ?? spec.spearKind ?? null;
    p.attackDive = false;
    p.attackDashEnded = false;
    p.attackHitBoss = false;
    p.attackHitEnemies.clear();
    if (p.grounded) p.vx = p.dir * spec.lunge;
    else p.vx += p.dir * spec.lunge * 0.35;
    if (p.weapon === "katana" && spec.kind === "rising") {
      // 切り上げ: a small leap (~60px apex) carrying the slash up.
      p.scriptedAir = true;
      p.vy = Math.min(p.vy, -470);
      p.grounded = false;
      this.burst(p.x + p.w / 2, p.y + p.h, "#e8e0c8", 6, 100);
    } else if (p.weapon === "katana" && spec.kind === "slam") {
      // 切りおろし windup: rise a little more while raising the blade
      // overhead; updateAttack plunges once the windup is done.
      p.scriptedAir = true;
      p.vy = Math.min(p.vy, -300);
      p.vx = p.dir * 150;
      p.grounded = false;
    } else if (p.weapon === "katana" && spec.kind === "iai") {
      // 居合: full dash speed from the first frame (ground or air),
      // invincible for the dash portion only.
      p.scriptedAir = true;
      p.vx = p.dir * KATANA_IAI.dashSpeed;
      p.vy = Math.min(p.vy, 60);
      p.attackInvincibleT = spec.dur * KATANA_IAI.dashFraction;
      this.burst(p.x + p.w / 2 - p.dir * 18, p.y + p.h - 6, "#d8c9a3", 8, 140);
    } else if (p.weapon === "spear" && spec.spearKind === "spearRush") {
      // 突進: full rush speed from the first frame (ground or air),
      // spear already spinning; invincible for the dash portion only.
      p.scriptedAir = true;
      p.vx = p.dir * SPEAR_RUSH.dashSpeed;
      p.vy = Math.min(p.vy, 60);
      p.attackInvincibleT = SPEAR_RUSH.dashDur;
      this.burst(p.x + p.w / 2 - p.dir * 18, p.y + p.h - 6, "#d8c9a3", 10, 160);
      this.texts.push({
        x: p.x + p.w / 2 + p.dir * 40, y: p.y - 20,
        text: "突進!", color: "#aee2be", life: 0,
      });
    } else {
      p.scriptedAir = false;
    }
    if (p.weapon === "katana" && spec.kind === "iai") this.sfx.iai();
    else if (p.weapon === "katana" && spec.kind === "thrust") this.sfx.katanaThrust();
    else if (p.weapon === "katana") this.sfx.slash(stage);
    else if (p.weapon === "spear" && spec.spearKind === "spearRush") this.sfx.spearRush();
    else if (p.weapon === "spear") this.sfx.spearThrust();
    this.emitHud();
  }

  /** Unified enemy damage: flash, knockback, stun, death + kill count. */
  private damageEnemy(
    e: Enemy, dmg: number, dir: 1 | -1, knock: number, vy: number, label?: string,
  ) {
    if (e.state === "dead") return;
    e.hp -= dmg;
    e.flash = 0.16;
    e.vx = dir * knock;
    e.vy = vy;
    this.burst(e.x + e.w / 2, e.y + e.h * 0.4, "#bfe3ff", 9, 260);
    this.texts.push({
      x: e.x + e.w / 2, y: e.y - 8,
      text: label ?? `${dmg}`, color: "#ffffff", life: 0,
    });
    if (e.hp <= 0) {
      e.state = "dead";
      e.t = 0;
      this.kills++;
      this.sfx.enemyDown();
      this.burst(e.x + e.w / 2, e.y + e.h / 2, "#c0392b", 18, 280);
      if (e.kind === "kite") {
        // Vanish on the spot: no falling corpse, no lingering kite.
        // Smoke covers the hanging body and the kite above it (kite
        // centre sits ~60px above the body's top), with a few kite
        // fragments. Fire already dropped stays in play as-is.
        e.vx = 0; e.vy = 0; e.chargeT = 0;
        this.smokePuff(e.x + e.w / 2, e.y - 104, e.y + e.h);
        this.burst(e.x + e.w / 2, e.y - 58, "#e8e0c8", 12, 240);
        this.burst(e.x + e.w / 2, e.y - 58, "#24406b", 8, 200);
      }
      this.texts.push({ x: e.x + e.w / 2, y: e.y - 30, text: "撃破!", color: "#ffb3a0", life: 0 });
      const drop = this.rollDrop(ENEMY_DROP);
      if (drop) this.spawnItem(drop, e.x + e.w / 2, e.y + e.h * 0.4);
      // Elites always drop a koban on top of the normal roll.
      if (ENEMY_TYPES[e.kind].elite)
        this.spawnItem("koban", e.x + e.w / 2, e.y + e.h * 0.32);
    } else if (e.kind === "kite") {
      // Kite ninja is knocked sideways but stays airborne (no stun fall).
      e.vx = dir * Math.min(knock, 200);
      e.vy = 0;
      e.chargeT = 0;
      e.cooldown = Math.max(e.cooldown, 0.9);
    } else {
      e.state = "stun";
      e.t = 0.28;
      e.comboLeft = 0; // a hit interrupts the elite combo chain
      e.comboSecond = false;
    }
    this.emitHud();
  }

  /** Boss damage: poise resists stun; phase 2 at half HP; death opens gates. */
  private damageBoss(dmg: number, dir: 1 | -1, label?: string) {
    const b = this.boss;
    if (!b || b.state === "dead" || b.state === "idle") return;
    const wasPhase2 = b.phase2;
    b.hp -= dmg;
    b.flash = 0.14;
    b.poise += dmg;
    this.burst(b.x + b.w / 2, b.y + b.h * 0.42, "#ffd75e", 12, 300);
    this.texts.push({
      x: b.x + b.w / 2, y: b.y - 12,
      text: label ?? `${dmg}`, color: "#ffd75e", life: 0,
    });
    if (b.hp <= 0) {
      b.state = "dead";
      b.t = 0;
      b.vx = dir * 160;
      b.vy = -240;
      this.kills++;
      this.gateSolids = [];
      this.rainZones = [];
      this.chain = null;
      this.shake = Math.max(this.shake, 9);
      this.sfx.roar();
      this.sfx.enemyDown();
      this.burst(b.x + b.w / 2, b.y + b.h / 2, "#c0392b", 42, 380);
      this.burst(b.x + b.w / 2, b.y + b.h / 3, "#ffd75e", 30, 300);
      this.texts.push({
        x: b.x + b.w / 2, y: b.y - 44,
        text: b.kind === "hanzo" ? "半蔵撃破!" : "大名撃破!",
        color: "#ffd75e", life: 0,
      });
      // Bosses always drop an onigiri and three koban.
      this.spawnItem("onigiri", b.x + b.w / 2, b.y + b.h * 0.4);
      for (const off of [-34, 0, 34])
        this.spawnItem("koban", b.x + b.w / 2 + off, b.y + b.h * 0.32);
      this.emitHud();
      return;
    }
    if (!wasPhase2 && b.hp <= b.maxHp * this.bp("phase2HpPercent", 50) / 100) {
      b.phase2 = true;
      this.sfx.roar();
      this.sfx.drum();
      this.shake = Math.max(this.shake, 6);
      this.burst(b.x + b.w / 2, b.y + b.h / 2, "#e67e22", 30, 340);
      this.texts.push({
        x: b.x + b.w / 2, y: b.y - 44,
        text: b.kind === "hanzo" ? "半蔵が本気を出した!" : "大名が怒り狂った!",
        color: "#ff9a66", life: 0,
      });
    }
    // Poise break: only heavy accumulated damage staggers a boss, and
    // never mid-dash / mid-leap. Hanzo is lighter: poise 12, stun 1.15s.
    const poiseLimit = this.bp("poiseLimit", b.kind === "hanzo" ? 12 : 14);
    if (b.poise >= poiseLimit && b.state !== "dash" && b.state !== "leap" &&
        b.state !== "intro") {
      b.poise = 0;
      b.state = "stun";
      b.t = this.bp("stunSeconds", b.kind === "hanzo" ? 1.15 : 1.25);
      this.chain = null;
      b.vx = dir * 120;
      this.texts.push({
        x: b.x + b.w / 2, y: b.y - 30,
        text: "体勢を崩した!", color: "#bfe3ff", life: 0,
      });
    }
    this.emitHud();
  }

  private applySlashHit(stage: number) {
    const p = this.p;
    const spec = this.combo()[stage];
    if (!spec) return;
    const kind = p.weapon === "katana" ? spec.kind : undefined;
    const thrust = kind === "thrust";
    const iai = kind === "iai";
    const sweep = p.weapon === "spear" && spec.spearKind === "spearSweep";
    const rush = p.weapon === "spear" && spec.spearKind === "spearRush";
    // Heavy moves: the leap slash, the dive slam, the thrust, the
    // 居合 dash and the 突進 rush get the launch / shake / label
    // treatment; plain slashes don't.
    const finisher = kind === "rising" || kind === "slam" || thrust || iai || rush;
    const cx = p.x + p.w / 2;
    // The rush spin covers both sides of the player; every other
    // melee move only reaches in the facing direction.
    const hitX0 = rush ? cx - spec.range
      : p.dir > 0 ? cx - 6 : cx - spec.range;
    const hitX1 = rush ? cx + spec.range
      : p.dir > 0 ? cx + spec.range : cx + 6;
    // Vertical band (px above the player's head / below the feet),
    // matched to each drawn arc. The spear sweep used to reach only
    // 46px above the head while its drawn arc tops out ~104px up, so
    // enemies on a ledge / slope above (or a kite ninja) visually
    // inside the sweep whiffed; it now covers the whole arc. The
    // thrust stays a narrow straight stab.
    const band: Record<KatanaMoveKind, [number, number]> = {
      down: [58, 14], up: [64, 18], rising: [80, 10],
      slam: [44, 22], thrust: [8, 10], iai: [54, 18],
    };
    // The rush spin orbits at range 124 around the shoulder, so its
    // band reaches 88px above the head (the spear tip's drawn top).
    const [yPad, yPadBottom] = sweep ? [104, 14]
      : rush ? [88, 18]
      : kind ? band[kind]
      : [26, 10]; // spear thrust
    const hitLabel = kind === "rising" ? "切り上げ!"
      : kind === "slam" ? "切りおろし!"
      : iai ? `居合 ${spec.dmg}`
      : rush ? `突進 ${spec.dmg}`
      : thrust ? "突き!"
      : sweep ? "薙ぎ払い!" : p.weapon === "spear" ? "突き!" : undefined;
    let hitAny = false;
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      // 居合 / 突進 hit continuously while dashing, once per enemy.
      if ((iai || rush) && p.attackHitEnemies.has(e)) continue;
      if (e.x + e.w < hitX0 || e.x > hitX1) continue;
      if (e.y + e.h < p.y - yPad || e.y > p.y + p.h + yPadBottom) continue;
      hitAny = true;
      if (iai || rush) p.attackHitEnemies.add(e);
      // The rush knocks targets away from the player, so an enemy
      // caught behind is thrown backward, not through the player.
      const knockDir = rush
        ? ((e.x + e.w / 2 >= cx ? 1 : -1) as 1 | -1) : p.dir;
      this.damageEnemy(
        e, spec.dmg, knockDir, spec.knock,
        kind === "rising" ? -360
          : thrust ? -90
          : iai ? -180
          : rush ? -220
          : finisher || sweep ? -260 : -120,
        hitLabel,
      );
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle" &&
        !((iai || rush) && p.attackHitBoss) &&
        b.x + b.w >= hitX0 && b.x <= hitX1 &&
        b.y + b.h >= p.y - yPad && b.y <= p.y + p.h + yPadBottom + 6) {
      hitAny = true;
      if (iai || rush) p.attackHitBoss = true;
      const knockDir = rush
        ? ((b.x + b.w / 2 >= cx ? 1 : -1) as 1 | -1) : p.dir;
      this.damageBoss(spec.dmg, knockDir, hitLabel);
    }
    // Katana / spear also smash crates (and light trap crates) in arc.
    this.hitCratesInBox(hitX0, hitX1, p.y - yPad, p.y + p.h + yPadBottom);
    if (hitAny) {
      this.sfx.hit(finisher || sweep);
      if (finisher || sweep) this.shake = Math.max(this.shake, 5);
    }
  }

  /** 切りおろし landing: a sword wave runs along the floor ahead. */
  private spawnSwordWave() {
    const p = this.p;
    this.pProjectiles.push({
      kind: "wave",
      x: p.x + p.w / 2 + p.dir * 52,
      y: p.y + p.h - 24,
      vx: p.dir * SWORD_WAVE.speed, vy: 0,
      life: 0, fuse: 0, dir: p.dir, dmg: SWORD_WAVE.dmg,
      travelled: 0, hitEnemies: new Set(), hitBoss: false,
    });
    this.texts.push({
      x: p.x + p.w / 2 + p.dir * 64, y: p.y - 14,
      text: "剣撃波!", color: "#bfe3ff", life: 0,
    });
  }

  private firePlayerGun() {
    const p = this.p;
    const sx = p.x + p.w / 2 + p.dir * 62;
    const sy = p.y + 24; // shoulder height: clears a single crate
    // Power Lv2+: scatter shot (centre ball 4, side pellets less).
    for (const pellet of gunPelletsFor(this.powerLevel)) {
      this.pProjectiles.push({
        kind: "bullet", x: sx, y: sy,
        vx: p.dir * 1080 * Math.cos(pellet.angle),
        vy: 1080 * Math.sin(pellet.angle),
        life: 0, fuse: 0, dir: p.dir, dmg: pellet.dmg,
      });
    }
    p.gunCd = gunReloadFor(this.powerLevel);
    // Recoil: shove backward + small screen shake.
    p.vx -= p.dir * 215;
    this.shake = Math.max(this.shake, 3.5);
    this.sfx.gunshot();
    this.sfx.reloadShort();
    this.burst(sx, sy, "#ffd75e", 13, 310);
    this.burst(sx + p.dir * 18, sy - 7, "rgba(230,230,230,0.9)", 11, 95);
    this.emitHud();
  }

  private throwPlayerBomb() {
    const p = this.p;
    const sx = p.x + p.w / 2 + p.dir * 24;
    const sy = p.y + 14;
    // Lv0-2 throw one bomb; Lv3 throws two in a small fan (spread in
    // launch speed / arc so they land apart). Radius / blast count
    // follow the level (Lv1 wider, Lv2 double blast, Lv3 both).
    const count = bombCountFor(this.powerLevel);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i - (count - 1) / 2;
      this.pProjectiles.push({
        kind: "bomb", x: sx, y: sy,
        vx: p.dir * (440 + t * 82) + p.vx * 0.32,
        vy: -500 - Math.abs(t) * 26 - t * 14,
        life: 0, fuse: 1.15, dir: p.dir, dmg: 5,
        blastRadius: bombRadiusFor(this.powerLevel),
        visualScale: bombVisualScaleFor(this.powerLevel),
        burstsLeft: bombBurstsFor(this.powerLevel),
      });
    }
    p.bombCd = BOMB_COOLDOWN;
    this.sfx.bombThrow();
    this.emitHud();
  }

  private explodeBomb(x: number, y: number, radius: number, dmg = 5) {
    this.sfx.explosion();
    // Particle count / speed / shake scale with the blast so a
    // levelled-up explosion also looks bigger, not just hits wider.
    const f = radius / BOMB_RADII[0];
    const sp = Math.sqrt(f);
    this.shake = Math.max(this.shake, 8 + (f - 1) * 4);
    this.burst(x, y, "#f5a623", Math.round(34 * f), 420 * sp);
    this.burst(x, y, "#e67e22", Math.round(24 * f), 300 * sp);
    this.burst(x, y - 8, "rgba(90,84,78,0.9)", Math.round(18 * f), 170 * sp);
    this.burst(x, y, "#ffd75e", Math.round(16 * f), 520 * sp);
    this.texts.push({
      x, y: y - 34, text: dmg < 5 ? "二度目の爆発!" : "爆発!",
      color: "#ffb35e", life: 0,
    });
    // AoE damage to every enemy (and the boss) in radius. No self-damage.
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      const dx = e.x + e.w / 2 - x;
      const dy = e.y + e.h / 2 - y;
      if (dx * dx + dy * dy <= radius * radius) {
        this.damageEnemy(e, dmg, dx >= 0 ? 1 : -1, 520, -330, `爆発 ${dmg}`);
      }
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle") {
      const dx = b.x + b.w / 2 - x;
      const dy = b.y + b.h / 2 - y;
      if (dx * dx + dy * dy <= (radius + 26) * (radius + 26)) {
        this.damageBoss(dmg, dx >= 0 ? 1 : -1, `爆発 ${dmg}`);
      }
    }
    // The blast also smashes wooden crates caught in the radius and
    // chain-lights trap crates with the short fuse.
    for (const c of this.crates) {
      if (c.state !== "intact" && c.state !== "falling") continue;
      const s = c.solid;
      const nearX = Math.max(s.x, Math.min(x, s.x + s.w));
      const nearY = Math.max(s.y, Math.min(y, s.y + s.h));
      const dx = nearX - x;
      const dy = nearY - y;
      if (dx * dx + dy * dy <= radius * radius) {
        if (c.trap) this.igniteTrap(c, TRAP_CHAIN_FUSE_SEC);
        else this.breakCrate(c);
      }
    }
  }

  /**
   * Detonate a bomb projectile at its current spot. Returns true when
   * the projectile is spent. With a blast still in reserve (Lv2+
   * double blast) the cracked core stays in play instead: it drops /
   * rests where it burst, sparks for BOMB_SECOND_BLAST_DELAY, then
   * bursts again for BOMB_SECOND_BLAST_DMG at the same radius.
   */
  private detonateBomb(pr: PProjectile, yOff = 0): boolean {
    this.explodeBomb(pr.x, pr.y + yOff, pr.blastRadius ?? BOMB_RADII[0], pr.dmg);
    pr.burstsLeft = (pr.burstsLeft ?? 1) - 1;
    if (pr.burstsLeft <= 0) return true;
    pr.lingering = true;
    pr.dmg = BOMB_SECOND_BLAST_DMG;
    pr.fuse = BOMB_SECOND_BLAST_DELAY;
    pr.vx = 0;
    pr.vy = Math.min(pr.vy, 60);
    pr.visualScale = (pr.visualScale ?? 1) * 0.82;
    return false;
  }

  private updatePProjectiles(dt: number) {
    for (const pr of this.pProjectiles) {
      pr.life += dt;
      if (pr.kind === "wave") {
        this.updateSwordWave(pr, dt);
        continue;
      }
      if (pr.kind === "bomb") {
        pr.vy += 1150 * dt;
        pr.fuse -= dt;
      }
      const steps = pr.kind === "bullet" ? 5 : 2;
      let done = false;
      for (let i = 0; i < steps && !done; i++) {
        pr.x += (pr.vx * dt) / steps;
        pr.y += (pr.vy * dt) / steps;
        if (pr.kind === "bomb"
          ? this.pointInSolid(pr.x, pr.y, true)
          : this.circleHitsSolid(pr.x, pr.y, PROJECTILE_SIZE.bulletHitRadius)) {
          if (pr.kind === "bomb") {
            // A lingering core resting on the floor just waits out
            // its second-blast fuse; a fresh bomb detonates.
            if (pr.lingering) {
              pr.vy = 0;
              const s = this.solidAt(pr.x, pr.y);
              if (s) pr.y = (s.slope ? slopeSurfaceY(s, pr.x) : s.y) - 10;
            }
            else done = this.detonateBomb(pr, -6);
          } else {
            // A matchlock ball smashes the wooden crate it strikes
            // (or lights a trap crate); other terrain just sparks.
            const hitSolid = this.circleHitsSolid(
              pr.x, pr.y, PROJECTILE_SIZE.bulletHitRadius);
            const crate = hitSolid ? this.crateBySolid.get(hitSolid) : undefined;
            if (crate && (crate.state === "intact" || crate.state === "falling")) {
              if (crate.trap) this.igniteTrap(crate);
              else this.breakCrate(crate);
            }
            else this.burst(pr.x, pr.y, "#ffd75e", 7, 170);
            done = true;
          }
          break;
        }
        if (pr.lingering) break; // core only waits for its fuse now
        for (const e of this.enemies) {
          if (e.state === "dead") continue;
          const hitR = pr.kind === "bullet" ? PROJECTILE_SIZE.bulletHitRadius : 3;
          if (pr.x > e.x - hitR && pr.x < e.x + e.w + hitR &&
              pr.y > e.y - hitR && pr.y < e.y + e.h + hitR) {
            if (pr.kind === "bomb") done = this.detonateBomb(pr);
            else {
              this.damageEnemy(e, pr.dmg, pr.dir, 340, -150, `鉄砲 ${pr.dmg}`);
              this.sfx.hit(true);
              done = true;
            }
            break;
          }
        }
        if (done) break;
        const b = this.boss;
        const bossHitR = pr.kind === "bullet" ? PROJECTILE_SIZE.bulletHitRadius : 3;
        if (b && b.state !== "dead" && b.state !== "idle" &&
            pr.x > b.x - bossHitR && pr.x < b.x + b.w + bossHitR &&
            pr.y > b.y - bossHitR && pr.y < b.y + b.h + bossHitR) {
          if (pr.kind === "bomb") done = this.detonateBomb(pr);
          else {
            this.damageBoss(pr.dmg, pr.dir, `鉄砲 ${pr.dmg}`);
            this.sfx.hit(true);
            done = true;
          }
        }
      }
      if (done) pr.life = 99;
      else if (pr.kind === "bomb" && pr.fuse <= 0) {
        if (this.detonateBomb(pr)) pr.life = 99;
      }
      if (pr.y > VIEW_H + 80 || pr.x < -80 || pr.x > this.level.worldW + 80) pr.life = 99;
    }
    this.pProjectiles = this.pProjectiles.filter((pr) => pr.life < 90 && pr.life < 6);
  }

  /**
   * Sword wave （剣撃波）: runs horizontally hugging the floor,
   * piercing each enemy / the boss once, until it has travelled
   * SWORD_WAVE.range. Walls stop it dead (2026-12-30 — it used to
   * climb 1-tile steps and cut through crates): the leading edge
   * probes ahead in substeps, and any non-one-way solid whose face
   * rises more than a small step (14px) into the wave's ~52px body
   * extinguishes it on contact. A crate in the way is smashed (a
   * trap crate lit) as the wave dies there; barrels and gates just
   * stop it. Slopes are floor — the wave climbs and descends them
   * (the surface under it is exempt from the wall test), but the
   * vertical face at a slope's high end blocks it like any wall.
   * Roofs and one-way platforms (incl. falling / moving floors)
   * never block horizontally: running on top, the wave follows
   * their surface; running underneath, it passes below them (and
   * in front of the background plaster wall under a roof). Over a
   * pit it falls; touching water extinguishes it.
   */
  private updateSwordWave(pr: PProjectile, dt: number) {
    const step = Math.abs(pr.vx) * dt;
    pr.travelled = (pr.travelled ?? 0) + step;
    if ((pr.travelled ?? 0) > SWORD_WAVE.range) { pr.life = 99; return; }
    const STEP_UP = 14; // tallest lip the wave rolls over
    const BODY_H = 52; // wave body height above its feet line
    const sub = 4;
    for (let i = 0; i < sub; i++) {
      const feetY = pr.y + 24;
      const nextX = pr.x + (pr.vx * dt) / sub;
      const probeX = nextX + pr.dir * 12; // leading edge of the crescent
      // Wall test: a solid face entering the wave's body. The floor
      // the wave is standing on (surface at its centre within 20px
      // of the feet — flat ground, a slope being climbed, a roof /
      // platform top) is exempt; everything else that rises more
      // than STEP_UP into the body is a wall. One-way solids never
      // block. Among blockers the lowest face wins, so a crate stack
      // breaks its bottom crate.
      // Standing on a slope, the flat ledge at its top is the slope's
      // continuation, not a wall — even though the probe reaches it
      // while the feet are still climbing (steep slope: 24px below).
      let slopeContinuationTop: number | null = null;
      for (const sol of this.solids()) {
        if (!sol.slope || pr.x < sol.x || pr.x > sol.x + sol.w) continue;
        if (Math.abs(slopeSurfaceY(sol, pr.x) - feetY) > 20) continue;
        slopeContinuationTop = slopeSurfaceY(
          sol, Math.max(sol.x, Math.min(sol.x + sol.w, probeX)));
      }
      let blocker: Solid | null = null;
      let blockerTop = -Infinity;
      for (const sol of this.solids()) {
        if (sol.oneWay) continue;
        if (probeX < sol.x || probeX > sol.x + sol.w) continue;
        const top = sol.slope ? slopeSurfaceY(sol, probeX) : sol.y;
        if (top >= feetY - STEP_UP) continue; // floor / small lip
        if (slopeContinuationTop !== null && top >= slopeContinuationTop - 4)
          continue; // ledge continuing the slope being climbed
        if (sol.y + sol.h <= feetY - BODY_H) continue; // overhead, pass under
        if (pr.x >= sol.x && pr.x <= sol.x + sol.w) {
          const hereTop = sol.slope ? slopeSurfaceY(sol, pr.x) : sol.y;
          if (Math.abs(hereTop - feetY) <= 20) continue; // standing on it
        }
        if (sol.slope) {
          // Entering a slope at its low (feather) end is climbing,
          // even though the surface 12px ahead already rises steeply;
          // only the high end's vertical face is a wall.
          const edgeX = pr.dir > 0 ? sol.x : sol.x + sol.w;
          const edgeTop = slopeSurfaceY(sol, edgeX);
          if (edgeTop >= feetY - STEP_UP && edgeTop <= feetY + 20) continue;
        }
        if (top > blockerTop) { blocker = sol; blockerTop = top; }
      }
      if (blocker) {
        // Die at the face. A crate is smashed (trap crate lit) by
        // the impact; the wave itself goes no further.
        const crate = this.crateBySolid.get(blocker);
        if (crate && (crate.state === "intact" || crate.state === "falling")) {
          if (crate.trap) this.igniteTrap(crate);
          else this.breakCrate(crate);
        }
        this.burst(probeX, pr.y, "#bfe3ff", 12, 220);
        this.burst(probeX, pr.y + 14, "rgba(160,220,255,0.9)", 8, 150);
        pr.life = 99;
        return;
      }
      pr.x = nextX;
      // Water extinguishes the wave once its feet reach the surface
      // (running on a bridge / platform above the water is fine).
      for (const h of this.level.hazards) {
        if (h.kind !== "water") continue;
        if (pr.x > h.x && pr.x < h.x + h.w && feetY >= h.y - 6 && feetY < h.y + h.h) {
          this.burst(pr.x, h.y, "#bfe3ff", 12, 190);
          this.burst(pr.x, h.y - 4, "rgba(255,255,255,0.9)", 8, 130);
          pr.life = 99;
          return;
        }
      }
      // Hug the floor: nearest surface top to the feet line. One-way
      // tops well above the feet are not snapped up to (the wave
      // passes underneath); a slope surface above the feet is the
      // hill being climbed and is followed.
      let bestTop: number | null = null;
      for (const sol of this.solids()) {
        if (pr.x < sol.x - 4 || pr.x > sol.x + sol.w + 4) continue;
        const top = sol.slope
          ? slopeSurfaceY(sol, Math.max(sol.x, Math.min(sol.x + sol.w, pr.x)))
          : sol.y;
        if (top < feetY - 72 || top > feetY + 120) continue;
        if (sol.oneWay && top < feetY - STEP_UP) continue;
        if (!sol.slope && !sol.oneWay && top < feetY - STEP_UP) continue;
        if (bestTop === null || Math.abs(top - feetY) < Math.abs(bestTop - feetY))
          bestTop = top;
      }
      if (bestTop !== null) {
        const targetY = bestTop - 24;
        if (targetY <= pr.y) {
          pr.y = targetY; // level / uphill: snap so steep slopes hold
        } else {
          // Downhill / ledge: follow down fast, but as a fall, so a
          // drop reads as the wave pouring off the edge.
          pr.y = Math.min(targetY, pr.y + 1400 * (dt / sub));
        }
        pr.vy = 0;
      } else {
        pr.vy += 1500 * (dt / sub);
        pr.y += pr.vy * (dt / sub);
        if (pr.y > VIEW_H + 60) { pr.life = 99; return; }
      }
    }
    if (Math.random() < 0.8) {
      this.particles.push({
        x: pr.x - pr.dir * 14, y: pr.y + 16,
        vx: -pr.dir * 60, vy: -70 - Math.random() * 60,
        life: 0, maxLife: 0.3, color: "rgba(160,220,255,0.85)", size: 3, grav: 300,
      });
    }
    // Pierce: cut each enemy / the boss once as it passes through.
    for (const e of this.enemies) {
      if (e.state === "dead" || pr.hitEnemies?.has(e)) continue;
      if (pr.x > e.x - 16 && pr.x < e.x + e.w + 16 &&
          pr.y + 26 > e.y && pr.y - 26 < e.y + e.h) {
        pr.hitEnemies?.add(e);
        this.damageEnemy(e, pr.dmg, pr.dir, 300, -180, `剣撃波 ${pr.dmg}`);
        this.sfx.hit(true);
      }
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle" && !pr.hitBoss &&
        pr.x > b.x - 16 && pr.x < b.x + b.w + 16 &&
        pr.y + 26 > b.y && pr.y - 26 < b.y + b.h) {
      pr.hitBoss = true;
      this.damageBoss(pr.dmg, pr.dir, `剣撃波 ${pr.dmg}`);
      this.sfx.hit(true);
    }
  }

  /**
   * Katana / spear vs projectiles. Arrows and shuriken are batted
   * back （はじき返し） in the player's facing direction — the way the
   * swing points, which is normally back at the shooter — and deal
   * 2 damage to the first enemy or boss they hit, but only once the
   * katana reaches Lv2 (KATANA_REFLECT_LEVEL); at katana Lv0-1 they
   * are merely cut down （斬り落とし）, like kunai at every level.
   * The spear only ever cuts them down, in every form — the 突進
   * spin covers both sides, so it cuts down projectiles arriving
   * from behind too, but never bats any of them back. Bullets and
   * fire cannot be touched.
   */
  private reflectProjectiles() {
    const p = this.p;
    const stage = this.combo()[p.attackStage];
    if (!stage) return;
    const canReflect = p.weapon === "katana" &&
      this.powerLevel >= KATANA_REFLECT_LEVEL;
    const rush = p.weapon === "spear" && stage.spearKind === "spearRush";
    const cx = p.x + p.w / 2;
    const hitX0 = rush ? cx - stage.range - 8
      : p.dir > 0 ? cx - 14 : cx - stage.range - 8;
    const hitX1 = rush ? cx + stage.range + 8
      : p.dir > 0 ? cx + stage.range + 8 : cx + 14;
    // Same vertical reach as the melee band: the spear sweep / rush
    // spin and the rising katana moves reach projectiles well above
    // the head too.
    const yTop = stage.spearKind === "spearSweep" ? 104
      : rush ? 88
      : stage.kind === "rising" ? 80
      : stage.kind === "up" ? 64
      : stage.kind === "down" ? 58
      : stage.kind === "iai" ? 54
      : 40;
    for (const pr of this.projectiles) {
      if (pr.kind === "bullet" || pr.kind === "fire" || pr.stuckT > 0) continue;
      if (pr.reflected) continue;
      const catchR = projectileHitRadius(pr.kind);
      if (pr.x < hitX0 - catchR || pr.x > hitX1 + catchR) continue;
      if (pr.y < p.y - yTop - catchR || pr.y > p.y + p.h + 14 + catchR) continue;
      this.sfx.deflect();
      this.burst(pr.x, pr.y, "#ffe9a8", 12, 260);
      this.burst(pr.x, pr.y, "#bfe3ff", 7, 190);
      if (pr.kind === "kunai" || !canReflect) {
        pr.life = 99;
        this.texts.push({ x: pr.x, y: pr.y - 16, text: "斬り落とし!", color: "#ffe9a8", life: 0 });
        continue;
      }
      // Turn it around: fast, nearly flat, slight upward arc so it
      // carries back across the gap to the shooter. (Katana only —
      // the spear never reaches this branch.)
      const reflectDir = p.dir;
      pr.reflected = true;
      pr.dmg = 2;
      pr.life = 0;
      pr.vx = reflectDir * (pr.kind === "arrow" ? 740 : 700);
      pr.vy = pr.kind === "arrow" ? -150 : -46;
      this.texts.push({ x: pr.x, y: pr.y - 18, text: "はじき返し!", color: "#ffd75e", life: 0 });
    }
    this.projectiles = this.projectiles.filter((pr) => pr.life < 90);
  }

  /** Point inside a solid body; for slopes, below the surface line. */
  private pointInBody(s: Solid, x: number, y: number): boolean {
    if (x < s.x || x > s.x + s.w || y > s.y + s.h) return false;
    return s.slope ? y >= slopeSurfaceY(s, x) : y >= s.y;
  }

  private pointInSolid(x: number, y: number, ignoreOneWay = false): boolean {
    return this.solids().some(
      (s) => !(ignoreOneWay && s.oneWay) && this.pointInBody(s, x, y),
    );
  }

  private solidAt(x: number, y: number): Solid | undefined {
    return this.solids().find((s) => this.pointInBody(s, x, y));
  }

  /**
   * First solid a projectile circle (centre + hit radius) touches,
   * sampled at the centre and 8 points on the rim — enough for the
   * enlarged bullet / arrow / shuriken radii against tile terrain
   * and slope bodies without a full circle-vs-polygon test.
   */
  private circleHitsSolid(x: number, y: number, r: number): Solid | undefined {
    if (r <= 0) return this.solidAt(x, y);
    for (const sol of this.solids()) {
      if (x + r < sol.x || x - r > sol.x + sol.w ||
          y + r < sol.y || y - r > sol.y + sol.h) continue;
      if (this.pointInBody(sol, x, y)) return sol;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        if (this.pointInBody(sol, x + Math.cos(a) * r, y + Math.sin(a) * r))
          return sol;
      }
    }
    return undefined;
  }

  /**
   * Terrain contact for an arrow: probes along the front half of the
   * shaft (tip first), so the head reaches the surface before the
   * arrow stops — a centre-circle test stopped it with the head
   * already buried past the surface or floating short of it.
   */
  private arrowSolidHit(pr: Projectile): Solid | undefined {
    const sp = Math.hypot(pr.vx, pr.vy) || 1;
    const ux = pr.vx / sp, uy = pr.vy / sp;
    for (const s of [PROJECTILE_SIZE.arrowTip, 20, 14, 8, 2]) {
      const sol = this.solidAt(pr.x + ux * s, pr.y + uy * s);
      if (sol) return sol;
    }
    return undefined;
  }

  /**
   * Stick an arrow into the solid it just hit: walk back along the
   * shaft from the tip to the exact surface crossing, park the head's
   * base there (head buried, shaft + fletching out), freeze the flight
   * angle, and remember the entry point / surface tangent for the
   * crack drawing. Anchored to the solid so moving platforms and
   * falling crates carry it. No hitbox while stuck (updateProjectiles
   * skips it, reflectProjectiles too).
   */
  private stickArrow(pr: Projectile, hitSolid: Solid) {
    const sp = Math.hypot(pr.vx, pr.vy) || 1;
    const ux = pr.vx / sp, uy = pr.vy / sp;
    let entryS = PROJECTILE_SIZE.arrowTip;
    let inside = false;
    for (let s = PROJECTILE_SIZE.arrowTip; s >= -2; s -= 1) {
      if (this.pointInBody(hitSolid, pr.x + ux * s, pr.y + uy * s)) {
        inside = true;
        entryS = s;
      } else if (inside) break;
    }
    // The surface crossing lies between the last inside sample
    // (entryS) and the first outside one behind it (entryS - 1).
    const entryDist = entryS - 0.5;
    const entryX = pr.x + ux * entryDist;
    const entryY = pr.y + uy * entryDist;
    // Surface tangent for the entry crack: slope line on a slope,
    // vertical on a side face, horizontal on a top / underside.
    let tangent = 0;
    if (hitSolid.slope &&
        entryY <= slopeSurfaceY(hitSolid,
          Math.max(hitSolid.x, Math.min(hitSolid.x + hitSolid.w, entryX))) + 6) {
      tangent = Math.atan2(hitSolid.slope.right - hitSolid.slope.left, hitSolid.w);
    } else {
      const dl = Math.abs(entryX - hitSolid.x);
      const dr = Math.abs(entryX - (hitSolid.x + hitSolid.w));
      const dtp = Math.abs(entryY - hitSolid.y);
      const db = Math.abs(entryY - (hitSolid.y + hitSolid.h));
      if (Math.min(dl, dr) < Math.min(dtp, db)) tangent = Math.PI / 2;
    }
    pr.entryX = entryX;
    pr.entryY = entryY;
    pr.entryTangent = tangent;
    pr.entryColor = hitSolid.kind === "stone" ? "rgba(40,46,56,0.6)"
      : hitSolid.kind === "ground" ? "rgba(74,56,38,0.6)"
      : "rgba(74,48,24,0.65)";
    pr.x = entryX - ux * ARROW_HEAD_BASE;
    pr.y = entryY - uy * ARROW_HEAD_BASE;
    pr.stuckAngle = Math.atan2(uy, ux);
    pr.stuckAge = 0;
    pr.stuckT = STUCK_ARROW_SEC;
    pr.vx = 0;
    pr.vy = 0;
    pr.stuckSolid = hitSolid;
    pr.stuckDx = pr.x - hitSolid.x;
    pr.stuckDy = pr.y - hitSolid.y;
    pr.entryDx = entryX - hitSolid.x;
    pr.entryDy = entryY - hitSolid.y;
    pr.stuckGate = this.gateSolids.includes(hitSolid) ||
      (this.level.goalKind === "gate" &&
        Math.abs(hitSolid.x - (this.level.goalX - 12)) < 1 &&
        Math.abs(hitSolid.y - (this.level.goalY - 196)) < 1);
    // Impact chips: dirt / stone dust / wood splinters.
    this.burst(entryX, entryY,
      hitSolid.kind === "stone" ? "#9aa5b1"
        : hitSolid.kind === "ground" ? "#a97a42" : "#c9a86a",
      7, 130);
    // Cap: sticking past MAX_STUCK_ARROWS removes the oldest stuck one.
    const stuck = this.projectiles.filter(
      (q) => q.kind === "arrow" && q.stuckT > 0 && q.life < 90);
    while (stuck.length > MAX_STUCK_ARROWS) {
      let oldest: Projectile | undefined;
      for (const q of stuck) {
        if (q !== pr && (!oldest || q.stuckT < oldest.stuckT)) oldest = q;
      }
      if (!oldest) break;
      oldest.life = 99;
      stuck.splice(stuck.indexOf(oldest), 1);
    }
  }

  private updateProjectiles(dt: number) {
    const p = this.p;
    for (const pr of this.projectiles) {
      if (pr.stuckT > 0) {
        pr.stuckT -= dt;
        pr.stuckAge = (pr.stuckAge ?? 0) + dt;
        const sol = pr.stuckSolid;
        if (sol) {
          const crate = this.crateBySolid.get(sol);
          const dyn = this.dynPlatforms.find((d) => d.solid === sol);
          const gateGone = pr.stuckGate &&
            !this.gateSolids.includes(sol) &&
            !(this.level.goalKind === "gate" && this.goalOpenT < 0.6);
          if (crate?.state === "broken" || dyn?.state === "gone" || gateGone) {
            pr.life = 99;
          } else {
            // Ride along with a moving platform / falling crate.
            pr.x = sol.x + (pr.stuckDx ?? 0);
            pr.y = sol.y + (pr.stuckDy ?? 0);
            pr.entryX = sol.x + (pr.entryDx ?? 0);
            pr.entryY = sol.y + (pr.entryDy ?? 0);
          }
        }
        continue;
      }
      pr.life += dt;
      if (pr.kind === "arrow") pr.vy += 880 * dt;
      else if (pr.kind === "shuriken") { pr.vy += 90 * dt; pr.rot += dt * 26; }
      else if (pr.kind === "kunai") { pr.vy += 430 * dt; pr.rot += dt * 18; }
      else if (pr.kind === "fire") {
        pr.vy += 1050 * dt;
        if (Math.random() < 0.85) {
          this.particles.push({
            x: pr.x + (Math.random() - 0.5) * 10, y: pr.y - 6,
            vx: (Math.random() - 0.5) * 40, vy: -60 - Math.random() * 70,
            life: 0, maxLife: 0.32, color: "#f5a623", size: 3.4, grav: -120,
          });
        }
      }
      // Sub-step fast projectiles so bullets can't tunnel through cover.
      const steps = pr.kind === "bullet" ? 4 : 2;
      for (let i = 0; i < steps; i++) {
        pr.x += (pr.vx * dt) / steps;
        pr.y += (pr.vy * dt) / steps;
        // Enlarged projectiles hit terrain with their hit radius;
        // an arrow probes along its shaft instead (arrowSolidHit) so
        // it sticks with the head just buried in the surface.
        const hitSolid = pr.kind === "arrow"
          ? this.arrowSolidHit(pr)
          : this.circleHitsSolid(pr.x, pr.y, projectileHitRadius(pr.kind));
        if (hitSolid) {
          const trapCrate = this.crateBySolid.get(hitSolid);
          if (trapCrate?.trap &&
              (trapCrate.state === "intact" || trapCrate.state === "falling")) {
            // Any attack lights the fuse — even an enemy's shot.
            this.igniteTrap(trapCrate, pr.kind === "fire" ? 0.45 : TRAP_FUSE_SEC);
            pr.life = 99;
          } else if (pr.kind === "fire") {
            // Fire lands: ignite a flame patch that spreads sideways
            // along the floor it fell on.
            pr.life = 99;
            if (pr.vy > 0) this.igniteFlame(
              pr.x,
              hitSolid.slope ? slopeSurfaceY(hitSolid, pr.x) : hitSolid.y,
              hitSolid,
            );
            else this.burst(pr.x, pr.y, "#f5a623", 12, 200);
          } else if (pr.kind === "arrow") {
            this.stickArrow(pr, hitSolid);
          } else {
            pr.life = 99;
            this.burst(pr.x, pr.y, pr.kind === "bullet" ? "#ffd75e" : "#cfd8e2", 6, 150);
          }
          break;
        }
        if (pr.reflected) {
          // Batted-back arrow / shuriken: hits enemies and bosses
          // for 2, never the player.
          const dir = (pr.vx >= 0 ? 1 : -1) as 1 | -1;
          let hit = false;
          const hitR = projectileHitRadius(pr.kind);
          for (const e of this.enemies) {
            if (e.state === "dead") continue;
            if (pr.x > e.x - hitR && pr.x < e.x + e.w + hitR &&
                pr.y > e.y - hitR && pr.y < e.y + e.h + hitR) {
              this.damageEnemy(e, pr.dmg ?? 2, dir, 300, -140,
                pr.kind === "arrow" ? "返し矢 2" : "返し手裏剣 2");
              this.sfx.hit(true);
              hit = true;
              break;
            }
          }
          const b = this.boss;
          if (!hit && b && b.state !== "dead" && b.state !== "idle" &&
              pr.x > b.x - hitR && pr.x < b.x + b.w + hitR &&
              pr.y > b.y - hitR && pr.y < b.y + b.h + hitR) {
            this.damageBoss(pr.dmg ?? 2, dir,
              pr.kind === "arrow" ? "返し矢 2" : "返し手裏剣 2");
            this.sfx.hit(true);
            hit = true;
          }
          if (hit) { pr.life = 99; break; }
          continue;
        }
        // Player hit: the old forgiving inset box, expanded by the
        // projectile's hit radius so the bigger drawing connects
        // where it looks like it should (still forgiving vs the
        // shuriken's 17.5px drawn radius).
        const hitR = projectileHitRadius(pr.kind);
        if (!p.dead && pr.x > p.x + 5 - hitR && pr.x < p.x + p.w - 5 + hitR &&
            pr.y > p.y + 4 - hitR && pr.y < p.y + p.h - 2 + hitR) {
          pr.life = 99;
          this.damagePlayer(pr.x - Math.sign(pr.vx) * 30, 1);
          break;
        }
      }
      if (pr.y > VIEW_H + 60 || pr.x < -60 || pr.x > this.level.worldW + 60) pr.life = 99;
    }
    this.projectiles = this.projectiles.filter(
      (pr) => pr.life < 90 && pr.stuckT >= 0 &&
        (pr.stuckT > 0 || pr.life < 6),
    );
  }

  /** Ballistic arrow: solve the launch velocity to arc onto the player. */
  private fireArrow(e: Enemy) {
    const p = this.p;
    const sx = e.x + e.w / 2 + e.dir * 26;
    const sy = e.y + 26;
    const tx = p.x + p.w / 2 + p.vx * 0.32; // slight lead
    const ty = p.y + p.h * 0.45;
    const dx = tx - sx;
    const flight = Math.max(0.55, Math.min(1.25, Math.abs(dx) / 430));
    const vx = dx / flight;
    const vy = (ty - sy) / flight - 0.5 * 880 * flight;
    this.projectiles.push({ kind: "arrow", x: sx, y: sy, vx, vy, life: 0, rot: 0, stuckT: 0 });
    this.sfx.bowShoot();
  }

  private fireBullet(e: Enemy) {
    const sx = e.x + e.w / 2 + Math.cos(e.aimAngle) * 52;
    const sy = e.y + 30 + Math.sin(e.aimAngle) * 52;
    const speed = 920;
    this.projectiles.push({
      kind: "bullet", x: sx, y: sy,
      vx: Math.cos(e.aimAngle) * speed, vy: Math.sin(e.aimAngle) * speed,
      life: 0, rot: 0, stuckT: 0,
    });
    this.sfx.gunshot();
    this.shake = Math.max(this.shake, 3);
    // Muzzle flash + powder smoke
    this.burst(sx, sy, "#ffd75e", 12, 300);
    this.burst(sx + Math.cos(e.aimAngle) * 16, sy - 6, "rgba(230,230,230,0.9)", 10, 90);
  }

  private throwShuriken(e: Enemy) {
    const p = this.p;
    const sx = e.x + e.w / 2 + e.dir * 22;
    const sy = e.y + 28;
    const tx = p.x + p.w / 2 + p.vx * 0.18;
    const ty = p.y + p.h * 0.42;
    const ang = Math.atan2(ty - sy, tx - sx);
    const speed = 560;
    this.projectiles.push({
      kind: "shuriken", x: sx, y: sy,
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      life: 0, rot: 0, stuckT: 0,
    });
    this.sfx.shuriken();
  }

  private damagePlayer(fromX: number, dmg: number) {
    const p = this.p;
    // attackInvincibleT is the 居合 / 突進 dash window only (recovery
    // is vulnerable); water / hole deaths bypass this entirely.
    if (p.invincible > 0 || p.attackInvincibleT > 0 || p.dead ||
        this.phase !== "playing") return;
    p.hp -= dmg;
    // Taking damage never reduces the koban wallet; only game over
    // halves it (applyGameOverKobanLoss).
    p.invincible = 1.25;
    p.hurtT = 0.38;
    p.attackStage = -1;
    p.attackKind = null;
    p.attackDive = false;
    p.scriptedAir = false;
    p.attackInvincibleT = 0;
    p.attackDashEnded = false;
    // attackHeld deliberately survives: still holding the button
    // resumes the form once hurtT clears.
    p.vx = (p.x + p.w / 2 < fromX ? -1 : 1) * 300;
    p.vy = -330;
    p.grounded = false;
    this.shake = Math.max(this.shake, 6);
    this.sfx.hurt();
    this.burst(p.x + p.w / 2, p.y + p.h * 0.4, "#ff7a66", 12, 240);
    if (p.hp <= 0) {
      p.dead = true;
      p.deadT = 0;
      this.applyGameOverKobanLoss();
      this.sfx.gameOver();
    }
    this.emitHud();
  }

  /**
   * Game over halves the koban wallet (floor: 7 -> 3, 1 -> 0), once
   * per run, and persists it immediately. Editor test play is exempt.
   */
  private applyGameOverKobanLoss() {
    if (this.kobanLossApplied) return;
    this.kobanLossApplied = true;
    const before = this.koban;
    const after = this.kobanEarning ? Math.floor(before / 2) : before;
    this.gameOverKoban = { before, after };
    if (after !== before) {
      this.koban = after;
      this.onKobanChange?.(after);
      this.texts.push({
        x: this.p.x + this.p.w / 2, y: this.p.y - 34,
        text: `小判 半分に… 残り${after}枚`, color: "#ffb3a0", life: 0,
      });
    }
  }

  /**
   * Falling into water or a bottomless hole is instant death: HP goes
   * straight to 0 regardless of invincibility (it is a fall, not a hit).
   * The game-over screen follows after the usual death pause — shorter
   * for a hole, where the body is already off-screen.
   */
  private killPlayerByFall(cause: "water" | "hole", surfaceY?: number) {
    const p = this.p;
    if (p.dead || this.phase !== "playing") return;
    p.hp = 0;
    p.dead = true;
    p.deadT = cause === "hole" ? 0.7 : 0;
    p.attackStage = -1;
    p.attackKind = null;
    p.attackDive = false;
    p.scriptedAir = false;
    p.attackInvincibleT = 0;
    p.attackDashEnded = false;
    p.vx *= 0.3;
    this.shake = Math.max(this.shake, 6);
    this.applyGameOverKobanLoss();
    this.sfx.gameOver();
    if (cause === "water") {
      this.burst(p.x + p.w / 2, (surfaceY ?? p.y + p.h) + 4, "#7ec8f2", 26, 260);
      this.texts.push({
        x: p.x + p.w / 2, y: (surfaceY ?? p.y) - 18,
        text: "堀に落ちた!", color: "#bfe3ff", life: 0,
      });
    }
    this.emitHud();
  }

  private checkHazards() {
    const p = this.p;
    // Water first: falling in is instant death, even if a spike bed
    // overlaps the same spot. The boundary is the feet sinking 8px
    // below the surface (h.y + 8) with the body over the water — merely
    // grazing the surface line while jumping across does not kill.
    for (const h of this.level.hazards) {
      if (h.kind !== "water") continue;
      if (p.x + p.w - 8 > h.x && p.x + 8 < h.x + h.w &&
          p.y + p.h > h.y + 8 && p.y < h.y + h.h) {
        this.killPlayerByFall("water", h.y);
        return;
      }
    }
    for (const h of this.level.hazards) {
      const overlap = p.x + p.w - 8 > h.x && p.x + 8 < h.x + h.w && p.y + p.h > h.y + 6 && p.y < h.y + h.h;
      if (!overlap) continue;
      if (h.kind === "spikes") {
        // Bounce toward the nearest edge of the spike bed, high enough
        // to clear it under the invincibility window. Knocking back by
        // facing alone could chain damage across a wide pit bed (the
        // karakuri pits) with no way out at low HP.
        const pcx = p.x + p.w / 2;
        const dirOut = pcx - h.x < h.x + h.w - pcx ? -1 : 1;
        const wasInvincible = p.invincible > 0;
        this.damagePlayer(pcx - dirOut * 40, 1);
        if (!wasInvincible && !p.dead) p.vy = -540;
      }
      // Water is handled above (instant death); spikes keep the old
      // rule: 1 damage and a bounce toward the nearest edge, so a spike
      // pit (including the karakuri lower storey) stays escapable.
    }
    // Bottomless hole: fell past the bottom of the world. No floor in
    // any preset or custom stage (grid bottom row top is 528) can be
    // landed on from here, so this is death, not a teleport back.
    if (p.y > VIEW_H + 80 && !p.dead) {
      this.killPlayerByFall("hole");
    }
  }

  /**
   * Enemy fall death: knocked (or otherwise ending up) in water or a
   * bottomless hole counts as defeated — kill count and the karakuri
   * gate's remaining-enemy count both move. Spikes do not do this: an
   * enemy in a spike pit stays alive (and shootable) as before.
   */
  private defeatEnemyByFall(e: Enemy, cause: "water" | "hole", surfaceY?: number) {
    if (e.state === "dead") return;
    e.hp = 0;
    e.state = "dead";
    e.t = 0;
    e.chargeT = 0;
    this.kills++;
    this.sfx.enemyDown();
    if (cause === "water") {
      this.burst(e.x + e.w / 2, (surfaceY ?? e.y + e.h) + 4, "#7ec8f2", 22, 240);
      this.texts.push({
        x: e.x + e.w / 2, y: (surfaceY ?? e.y) - 16,
        text: "落下撃破!", color: "#bfe3ff", life: 0,
      });
    }
    this.emitHud();
  }

  /**
   * Would stepping to footX (a world x at the enemy's leading edge) be
   * safe footing? Safe means a solid top at or below the feet within
   * maxDrop px, with no water / spike surface above that landing.
   * A moat (water over a floor 72px down), a spike pit, a bottomless
   * hole (no support at all) and a long drop to a lower storey all read
   * unsafe; a step down onto a crate / bridge end / lower bank (<=68px)
   * reads safe. This is what keeps enemies from walking, chasing or
   * retreating into water and holes of their own accord — knockback
   * (stun state) is deliberately not guarded, so they can still be
   * pushed in.
   */
  private isStepSafe(e: Enemy, footX: number, maxDrop = 68): boolean {
    const bottom = e.y + e.h;
    let supportTop = Infinity;
    for (const sol of this.solids()) {
      if (footX < sol.x || footX > sol.x + sol.w) continue;
      if (sol.slope) {
        // Slope surface at the leading foot: uphill it sits above the
        // feet (a step up onto the slope, up to ~40px for the steep
        // gradient at the probe distance), downhill below them. Both
        // are safe footing, so patrol / chase / retreat follow the
        // slope instead of treating its foot as a cliff edge.
        const surf = slopeSurfaceY(sol, footX);
        const riseAllowance = maxDrop === Infinity ? 170 : 42;
        if (surf >= bottom - riseAllowance)
          supportTop = Math.min(supportTop, Math.max(surf, bottom - riseAllowance));
      } else if (sol.y >= bottom - 4) {
        supportTop = Math.min(supportTop, sol.y);
      }
    }
    if (supportTop === Infinity || supportTop - bottom > maxDrop) return false;
    for (const h of this.level.hazards) {
      if (footX > h.x && footX < h.x + h.w &&
          h.y < supportTop && h.y + h.h > bottom - 30)
        return false;
    }
    return true;
  }

  /** Leading-edge x if the enemy moved with velocity vx for one step. */
  private stepFootX(e: Enemy, vx: number, dt: number): number {
    return vx > 0 ? e.x + e.w + vx * dt + 2 : e.x + vx * dt - 2;
  }

  /**
   * Ballistic landing check for voluntary jumps (ninja backflip, bowman
   * wall hop): where would the centre come down, and is that footing
   * (any drop height, but not water / spikes / a hole)? Without this a
   * ninja cornered at a moat bank would backflip straight into it.
   */
  private jumpLandingSafe(e: Enemy, vx: number, vy: number): boolean {
    const airTime = (2 * Math.abs(vy)) / GRAVITY;
    const startCx = e.x + e.w / 2;
    const landingCx = startCx + vx * airTime;
    // Every column along the trajectory must be safe footing too:
    // leaping clean over a moat / hole / spike bed to the far bank is
    // still voluntarily crossing it, so it is suppressed the same way.
    const steps = Math.max(2, Math.ceil(Math.abs(landingCx - startCx) / 16));
    for (let i = 0; i <= steps; i++) {
      const x = startCx + ((landingCx - startCx) * i) / steps;
      if (!this.isStepSafe(e, x, Infinity)) return false;
    }
    return true;
  }

  private updateEnemy(e: Enemy, dt: number) {
    const p = this.p;
    const spec = ENEMY_TYPES[e.kind];
    e.flash = Math.max(0, e.flash - dt);
    e.animT += dt;
    e.cooldown = Math.max(0, e.cooldown - dt);
    e.leapCd = Math.max(0, e.leapCd - dt);
    e.turnCd = Math.max(0, e.turnCd - dt);
    if (e.state === "dead") {
      e.t += dt;
      if (e.kind === "kite") {
        // Vanished in smoke at the moment of defeat: no gravity,
        // no falling body or kite left behind.
        e.vx = 0; e.vy = 0;
        return;
      }
      e.vy = Math.min(980, e.vy + GRAVITY * dt);
      e.vx *= Math.pow(0.02, dt);
      e.grounded = this.collide(e, dt, e.grounded);
      return;
    }
    if (e.kind !== "kite") {
      // Water: feet sunk 8px below the surface, same boundary as the
      // player. Checked before any AI movement so a knocked-in enemy
      // cannot walk itself back out. The kite ninja flies, so it is
      // exempt; bosses never enter this path at all.
      for (const h of this.level.hazards) {
        if (h.kind !== "water") continue;
        if (e.x + e.w - 6 > h.x && e.x + 6 < h.x + h.w &&
            e.y + e.h > h.y + 8 && e.y < h.y + h.h) {
          this.defeatEnemyByFall(e, "water", h.y);
          return;
        }
      }
    }
    if (e.y > VIEW_H + 40) {
      // Knocked into a bottomless hole (fully below the screen; no
      // floor top exists down there to land on): counts as defeated so
      // the gate goal can never soft-lock on an unreachable enemy.
      this.defeatEnemyByFall(e, "hole");
      return;
    }
    if (e.kind === "kite") {
      this.updateKite(e, dt);
      return;
    }
    const pcx = p.x + p.w / 2;
    const ecx = e.x + e.w / 2;
    const dx = pcx - ecx;
    const dy = Math.abs(p.y - e.y);
    const adx = Math.abs(dx);
    const ranged = spec.behavior === "bow" || spec.behavior === "gun" || spec.behavior === "ninja";
    // Ranged enemies also engage across height differences (sniping down).
    // Melee kinds only notice the player within roughly one storey: a
    // player running on a roof far above (or below) is left to patrol past
    // instead of being chased from directly underneath, where the enemy
    // could never reach them and used to flip direction endlessly.
    const seesPlayer = adx < spec.sight && dy < (ranged ? 260 : 100) && !p.dead;
    const facePlayer = () => { e.dir = faceToward(e.dir, dx); };

    e.t -= dt;
    e.retreating = false;
    switch (e.state) {
      case "patrol": {
        // Home-range turn, suppressed briefly after an edge/wall turn
        // so an enemy whose home lies across a pit does not immediately
        // turn back toward the edge it just avoided.
        if (e.turnCd <= 0 && Math.abs(ecx - e.homeX) > 105)
          e.dir = ecx > e.homeX ? -1 : 1;
        // Airborne (spawn drop, platform fell away, knockback): keep
        // the momentum instead of steering — voluntary movement is a
        // grounded decision, and air-steering would let a knocked-back
        // enemy rescue itself from a pit.
        if (e.grounded) e.vx = e.dir * spec.speed;
        else e.vx *= Math.pow(0.35, dt);
        if (seesPlayer) e.state = "chase";
        break;
      }
      case "chase": {
        facePlayer();
        // Melee kinds give up the chase when the player is a full storey
        // above/below (roof vs ground): patrol instead of milling about
        // directly under/over them. Hysteresis vs the sight range above
        // (engage <100, disengage >=124) keeps jump-overs from toggling.
        if (!ranged && dy >= 124) {
          e.state = "patrol";
          if (e.grounded) e.vx = e.dir * spec.speed;
          break;
        }
        if (!seesPlayer && adx > spec.sight + 90) { e.state = "patrol"; break; }
        if (spec.behavior === "melee" || spec.behavior === "spear") {
          if (adx <= spec.attackRange && dy < 84 && e.grounded) {
            e.state = "windup"; e.t = spec.windup; e.vx = 0;
            e.comboLeft = spec.elite ? 1 : 0; e.comboSecond = false;
          } else if (adx <= 36 && dy >= 84) {
            // Almost directly above/below but out of reach (e.g. player on
            // a low platform overhead): stand guard keeping the current
            // facing rather than pacing back and forth under them. Moving
            // sideways or dropping to this level resumes the fight.
            if (e.grounded) e.vx *= Math.pow(0.001, dt);
          } else if (e.grounded) {
            e.vx = e.dir * spec.chaseSpeed;
          }
        } else if ((adx < 56 && dy >= 64) || adx < 24) {
          // Ranged kinds with the player almost directly above/below (or
          // overlapping): hold position and facing. Retreating, leaping or
          // firing straight up/down here only produced direction flips
          // and wasted shots into the roof/platform between them.
          if (e.grounded) e.vx *= Math.pow(0.001, dt);
        } else {
          // Ranged: keep a firing distance, back away when crowded.
          // The ninja backflip is voluntary: only leap if the landing
          // spot is footing, never backward into water or a hole.
          if (spec.behavior === "ninja" && adx < 165 && e.leapCd <= 0 && e.grounded &&
              this.jumpLandingSafe(e, -e.dir * 335, -640)) {
            e.state = "leap"; e.t = 0.62; e.leapCd = 2.4;
            e.vx = -e.dir * 335; e.vy = -640; e.grounded = false;
            this.sfx.leap();
            this.burst(ecx, e.y + e.h - 2, "#9fb4c8", 7, 120);
            break;
          }
          const retreatSpeed = spec.behavior === "ninja" ? 215
            : spec.behavior === "bow" ? (spec.elite ? 155 : 138) : 78;
          const retreatVx = -e.dir * retreatSpeed;
          if (adx < spec.minRange && e.grounded &&
              this.isStepSafe(e, this.stepFootX(e, retreatVx, dt))) {
            // Back away — but only onto safe footing. At a moat bank /
            // cliff edge the retreat stops here instead of backing in.
            e.retreating = true;
            e.vx = retreatVx;
          } else if (adx > spec.attackRange) {
            if (e.grounded) e.vx = e.dir * spec.chaseSpeed;
          } else {
            // In firing range, or cornered at an edge with nowhere to
            // retreat to: stand and shoot rather than fall.
            if (e.grounded) e.vx *= Math.pow(0.001, dt);
            if (e.cooldown <= 0 && e.grounded) {
              e.state = "windup"; e.t = spec.windup; e.vx = 0;
              e.comboLeft = spec.elite ? 1 : 0; e.comboSecond = false;
              e.aimAngle = Math.atan2(p.y + p.h * 0.45 - (e.y + 30), dx);
            }
          }
        }
        break;
      }
      case "windup": {
        e.vx = 0;
        if (spec.behavior === "gun") {
          // Track early, then lock the aim so the shot can be dodged.
          if (e.t > 0.34) {
            facePlayer();
            e.aimAngle = Math.atan2(p.y + p.h * 0.45 - (e.y + 30), dx);
          }
        } else if (spec.behavior !== "spear" || e.comboSecond) {
          // Base spear locks its facing in windup; the elite's sweep
          // windup tracks the player (the sweep itself covers both
          // sides, so slipping behind does not dodge it either).
          facePlayer();
        }
        if (e.t <= 0) {
          e.state = "strike"; e.struck = false;
          if (spec.behavior === "melee") {
            e.t = 0.22; this.sfx.slash(e.comboSecond ? 1 : 0);
          } else if (spec.behavior === "spear") {
            e.t = e.comboSecond ? 0.34 : 0.3;
            if (e.comboSecond) this.sfx.slash(1); else this.sfx.spearThrust();
          }
          else if (spec.behavior === "bow") { e.t = 0.2; this.fireArrow(e); }
          else if (spec.behavior === "gun") { e.t = 0.24; this.fireBullet(e); }
          else { e.t = 0.2; this.throwShuriken(e); }
        }
        break;
      }
      case "strike": {
        if (spec.behavior === "melee" || spec.behavior === "spear") {
          // Elite reach / lunge: katana 100px at 175px/s, spear thrust
          // 194px at 225px/s, then the sweep: 150px, taller band,
          // both sides. Base kinds keep their original numbers.
          const sweep = spec.behavior === "spear" && e.comboSecond;
          const reach = sweep ? 150
            : spec.behavior === "spear" ? (spec.elite ? 194 : 178)
            : spec.attackRange + (spec.elite ? 30 : 26);
          const lunge = sweep ? 90
            : spec.behavior === "spear" ? (spec.elite ? 225 : 205)
            : spec.elite ? 175 : 150;
          if (e.grounded) e.vx = e.dir * lunge;
          if (!e.struck && adx < reach && adx > (sweep ? 8 : 12) &&
              dy < (sweep ? 112 : 84) &&
              (sweep || Math.sign(dx) === e.dir)) {
            e.struck = true;
            this.damagePlayer(ecx, spec.dmg);
          }
        } else {
          e.vx *= Math.pow(0.001, dt);
        }
        if (e.t <= 0) {
          // Elite combo: chain the second attack straight out of the
          // first if the player is still in range — katana 2連斬り,
          // spear thrust -> sweep, bow 2連射 (re-aimed). Being
          // stunned (damageEnemy) breaks the chain.
          const chainRange = spec.behavior === "melee" ? spec.attackRange + 42
            : spec.behavior === "spear" ? 190 : spec.attackRange + 40;
          const chainDy = spec.behavior === "bow" ? 280
            : spec.behavior === "spear" ? 112 : 96;
          if (spec.elite && e.comboLeft > 0 && !p.dead && e.grounded &&
              adx <= chainRange && dy < chainDy &&
              (spec.behavior !== "bow" || adx >= 24)) {
            e.comboLeft--;
            e.comboSecond = true;
            e.state = "windup";
            e.t = spec.comboWindup ?? 0.3;
            e.vx = 0;
            facePlayer();
            e.aimAngle = Math.atan2(p.y + p.h * 0.45 - (e.y + 30), dx);
            this.texts.push({
              x: ecx, y: e.y - 26,
              text: spec.behavior === "bow" ? "連射!" : spec.behavior === "spear" ? "薙ぎ!" : "二連斬り!",
              color: "#ffb35e", life: 0,
            });
          } else {
            e.comboLeft = 0;
            e.comboSecond = false;
            e.state = "recover"; e.t = spec.recover;
            if (spec.behavior === "gun") this.sfx.reload();
            e.cooldown = spec.recover + (spec.behavior === "bow" ? 0.7 : spec.behavior === "ninja" ? 0.55 : 0);
          }
        }
        break;
      }
      case "recover": {
        e.vx *= Math.pow(0.001, dt);
        if (e.t <= 0) e.state = seesPlayer ? "chase" : "patrol";
        break;
      }
      case "leap": {
        // Ninja backflip: keep airborne velocity, land into a short recover.
        if (e.grounded && e.t < 0.45) { e.state = "recover"; e.t = 0.32; e.vx = 0; }
        else if (e.t <= 0 && e.grounded) { e.state = "chase"; }
        break;
      }
      case "stun": {
        e.vx *= Math.pow(0.005, dt);
        if (e.t <= 0) e.state = "chase";
        break;
      }
    }
    // Slope speed for enemies, mirroring the player: slower uphill,
    // faster downhill (steep gradient 2 is the extreme). Applied to
    // states whose vx is set fresh each step; a recovering enemy on a
    // steep slope slides down a little, windup plants the feet.
    if (e.grounded && e.slopeGrad !== 0) {
      const abs = Math.abs(e.slopeGrad);
      if ((e.state === "patrol" || e.state === "chase" || e.state === "strike") && e.vx !== 0) {
        const up = Math.sign(e.vx) === Math.sign(e.slopeGrad);
        e.vx *= up
          ? (abs >= 1.5 ? 0.6 : abs >= 0.75 ? 0.85 : 0.95)
          : (abs >= 1.5 ? 1.2 : abs >= 0.75 ? 1.12 : 1.05);
      } else if (e.state === "recover" && abs >= 1.5) {
        e.vx += -Math.sign(e.slopeGrad) * 520 * dt;
        e.vx = Math.max(-190, Math.min(190, e.vx));
      }
    }
    // Edge guard for voluntary grounded movement (patrol, chase,
    // retreat, strike lunge, recover slide): if the next step's leading
    // edge would leave safe footing — water, spikes, a hole, a long
    // drop — stop there. Patrol turns around; chase / retreat / strike
    // hold position facing the player. Stun (knockback) and leap are
    // not guarded: being pushed in still works, and the leap's landing
    // was checked before jumping. On a perch narrower than the body
    // both directions read unsafe and the enemy simply stays put.
    if (e.grounded && e.vx !== 0 &&
        (e.state === "patrol" || e.state === "chase" ||
         e.state === "strike" || e.state === "recover") &&
        !this.isStepSafe(e, this.stepFootX(e, e.vx, dt))) {
      if (e.state === "patrol") {
        e.dir = (Math.sign(e.vx) * -1) as 1 | -1;
        e.turnCd = Math.max(e.turnCd, 1.1);
      }
      e.vx = 0;
      e.retreating = false;
    }
    e.vy = Math.min(980, e.vy + GRAVITY * dt);
    const beforeX = e.x;
    const wasGrounded = e.grounded;
    e.grounded = this.collide(e, dt, e.grounded);
    // Turn around at walls while patrolling on the ground
    if (Math.abs(e.x - beforeX) < Math.abs(e.vx * dt) * 0.3 && Math.abs(e.vx) > 10) {
      if (e.state === "patrol" && e.turnCd <= 0) {
        e.dir = (e.dir * -1) as 1 | -1;
        e.turnCd = 0.45;
      }
      // A cornered bowman hops backward over crates / fences — only
      // if the landing spot is footing. If the hop would land in water
      // or a hole, it stands its ground and shoots instead.
      else if (e.retreating && spec.behavior === "bow" && wasGrounded) {
        if (this.jumpLandingSafe(e, -e.dir * 240, -590)) {
          e.vy = -590; e.vx = -e.dir * 240; e.grounded = false;
        } else if (e.cooldown <= 0) {
          e.state = "windup"; e.t = spec.windup; e.vx = 0;
          e.aimAngle = Math.atan2(p.y + p.h * 0.45 - (e.y + 30), dx);
        }
      }
    }
    // Contact damage only from close-combat kinds (ranged kinds back off).
    if ((spec.behavior === "melee" || spec.behavior === "spear") &&
        e.state !== "windup" && e.state !== "strike" && !p.dead &&
        adx < 30 && dy < 70) {
      this.damagePlayer(ecx, 1);
    }
  }


  /** Kite ninja: hovers overhead, tracks the player within its territory,
   *  and periodically charges then drops fire straight down. The dropped
   *  flame spreads along the floor (see igniteFlame). */
  private updateKite(e: Enemy, dt: number) {
    const p = this.p;
    const spec = ENEMY_TYPES.kite;
    const pcx = p.x + p.w / 2;
    const ecx = e.x + e.w / 2;
    const dx = pcx - ecx;
    const charging = e.chargeT > 0;
    // Flight: patrol around home, drift toward the player when in sight,
    // always staying inside the home territory so it can be hunted down.
    let targetX: number;
    if (!p.dead && Math.abs(pcx - e.homeX) < spec.sight) {
      targetX = Math.max(e.homeX - 250, Math.min(e.homeX + 250, pcx));
    } else {
      targetX = e.homeX + Math.sin(e.animT * 0.55) * 170;
    }
    const speed = charging ? 42 : spec.chaseSpeed;
    const move = Math.max(-speed * dt, Math.min(speed * dt, targetX - ecx));
    e.x += move;
    e.vx = dt > 0 ? move / dt : 0;
    if (Math.abs(dx) > 30) e.dir = dx > 0 ? 1 : -1;
    e.y = e.homeY + Math.sin(e.animT * 2.3) * 10;
    e.vy = 0;
    e.grounded = false;
    e.x = Math.max(8, Math.min(this.level.worldW - e.w - 8, e.x));
    // Fire drop: telegraph charge (fireball grows in hand), then drop.
    if (charging) {
      e.chargeT -= dt;
      if (e.chargeT <= 0) {
        const sx = ecx + e.dir * 22;
        const sy = e.y + 34;
        this.projectiles.push({
          kind: "fire", x: sx, y: sy,
          vx: e.vx * 0.3 + Math.max(-55, Math.min(55, dx * 0.22)),
          vy: 70, life: 0, rot: 0, stuckT: 0,
        });
        this.sfx.fireDrop();
        e.cooldown = spec.recover + Math.random() * 0.5;
      }
    } else if (!p.dead && e.cooldown <= 0 &&
        Math.abs(dx) < spec.attackRange && p.y > e.y + 60) {
      e.chargeT = spec.windup;
      this.sfx.fireCharge();
    }
  }

  // --- Bosses （大名 / 半蔵） -------------------------------------------------
  // Patterns: ① katana combo (2-3 slashes) ② dash slash ③ arrow rain
  // ④ ashigaru summon at 50% / 25% HP. Phase 2 (HP<=half): faster & keener.
  private updateBoss(dt: number) {
    const b = this.boss;
    const bs = this.level.boss;
    if (!b || !bs) return;
    const p = this.p;
    b.flash = Math.max(0, b.flash - dt);
    b.animT += dt;
    b.poise = Math.max(0, b.poise - dt * 1.6);

    if (b.state === "dead") {
      b.t += dt;
      b.vy = Math.min(980, b.vy + GRAVITY * dt);
      b.vx *= Math.pow(0.02, dt);
      b.grounded = this.collide(b, dt, b.grounded);
      return;
    }

    const pcx = p.x + p.w / 2;
    const bcx = b.x + b.w / 2;
    const dx = pcx - bcx;
    const adx = Math.abs(dx);
    const dyB = Math.abs(p.y - b.y);
    // Same facing deadzone as regular enemies (wider: the boss is bigger),
    // so a player directly overhead doesn't make him flip left-right.
    const facePlayer = () => { b.dir = faceToward(b.dir, dx, 34); };
    const speedMul = b.phase2 ? this.bp("phase2SpeedMultiplier", 1.3) : 1;

    if (b.state === "idle") {
      // Trigger: player steps into the arena → gates slam, intro roar.
      if (!p.dead && pcx > bs.arenaLeft + 90) {
        this.bossTriggered = true;
        b.state = "intro";
        b.t = this.bp("introSeconds", 1.9);
        b.introT = b.t;
        facePlayer();
        this.gateSolids = [
          { x: bs.arenaLeft, y: 60, w: 22, h: GROUND_Y - 60, kind: "stone", cap: false },
          { x: bs.arenaRight, y: 60, w: 22, h: GROUND_Y - 60, kind: "stone", cap: false },
        ];
        this.sfx.roar();
        this.sfx.drum();
        this.shake = Math.max(this.shake, 7);
        this.burst(bcx, b.y + 30, "#ffd75e", 26, 300);
        this.emitHud();
      }
      b.vy = Math.min(980, b.vy + GRAVITY * dt);
      b.grounded = this.collide(b, dt, b.grounded);
      return;
    }

    b.t -= dt;
    if (b.kind === "hanzo") {
      this.hanzoStates(dt, dx, adx, dyB, pcx, bcx, facePlayer, speedMul);
    } else switch (b.state) {
      case "intro": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) { b.state = "chase"; b.t = 0.7; }
        break;
      }
      case "chase": {
        facePlayer();
        // Summon thresholds first (50% then 25%), capped by living minions.
        const summonAt = b.summonsDone === 0 ? this.bp("summon1HpPercent", 50) / 100 : b.summonsDone === 1 ? this.bp("summon2HpPercent", 25) / 100 : -1;
        const aliveMinions = this.enemies.filter((e) => e.summoned && e.state !== "dead").length;
        if (summonAt > 0 && b.hp <= b.maxHp * summonAt && aliveMinions <= 1) {
          b.state = "summon";
          b.t = this.bp("summonWindup", 0.95);
          b.vx = 0;
          this.sfx.drum();
          break;
        }
        if (adx <= 128 && dyB < 104) {
          // In range: start the katana combo.
          b.comboLeft = b.phase2 ? Math.round(this.bp("comboCountPhase2", 3)) : Math.round(this.bp("comboCount", 2)) + (b.pattern % 2);
          b.attackStep = 0;
          b.state = "windup";
          b.t = b.phase2 ? this.bp("comboWindupPhase2", 0.34) : this.bp("comboWindup", 0.44);
          b.vx = 0;
        } else if (adx <= 160 && dyB >= 104) {
          // Player almost directly overhead (platform / jump apex): don't
          // pace and flip underneath them or whiff combos upward — stand
          // guard briefly, then answer with arrow rain.
          if (b.t <= 0) {
            b.pattern++;
            b.state = "rainWindup";
            b.t = b.phase2 ? this.bp("rainWindupPhase2", 0.75) : this.bp("rainWindup", 0.95);
            b.vx = 0;
            this.sfx.drum();
          } else {
            b.vx *= Math.pow(0.001, dt);
          }
        } else if (b.t <= 0) {
          // Decide a ranged pattern, rotating so all of them appear.
          b.pattern++;
          const wantRain = b.pattern % 3 === 0;
          const wantDash = b.pattern % 3 === 1 && adx > 260;
          if (wantRain) {
            b.state = "rainWindup";
            b.t = b.phase2 ? this.bp("rainWindupPhase2", 0.75) : this.bp("rainWindup", 0.95);
            b.vx = 0;
            this.sfx.drum();
          } else if (wantDash) {
            b.state = "dashWindup";
            b.t = b.phase2 ? this.bp("dashWindupPhase2", 0.55) : this.bp("dashWindup", 0.72);
            b.vx = 0;
          } else {
            b.t = 0.55; // keep approaching a bit longer
            b.vx = b.dir * this.bp("chaseSpeed", 168) * speedMul;
          }
        } else {
          b.vx = b.dir * this.bp("chaseSpeed", 168) * speedMul;
        }
        break;
      }
      case "windup": {
        b.vx = 0;
        if (b.t > 0.16) facePlayer();
        if (b.t <= 0) {
          b.state = "strike";
          b.t = 0.2;
          b.struck = false;
          this.sfx.slash(b.attackStep);
        }
        break;
      }
      case "strike": {
        b.vx = b.dir * 265 * speedMul;
        if (!b.struck && adx < 132 && Math.sign(dx) === b.dir &&
            Math.abs(p.y - b.y) < 110) {
          b.struck = true;
          this.damagePlayer(bcx, 1);
        }
        if (b.t <= 0) {
          b.comboLeft--;
          b.attackStep++;
          if (b.comboLeft > 0 && !p.dead) {
            b.state = "windup";
            b.t = b.phase2 ? this.bp("comboWindupNextPhase2", 0.3) : this.bp("comboWindupNext", 0.4);
            b.vx = 0;
          } else {
            b.state = "recover";
            b.t = b.phase2 ? this.bp("comboRecoverPhase2", 0.62) : this.bp("comboRecover", 0.85);
          }
        }
        break;
      }
      case "dashWindup": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) {
          b.state = "dash";
          b.t = 0.85;
          b.dashFromX = bcx;
          b.struck = false;
          this.sfx.dash();
          this.burst(bcx - b.dir * 24, b.y + b.h - 6, "#d8c9a3", 14, 200);
        }
        break;
      }
      case "dash": {
        b.vx = b.dir * this.bp("dashSpeed", 800) * speedMul;
        if (!b.struck && adx < 52 && Math.abs(p.y - b.y) < 104) {
          b.struck = true;
          this.damagePlayer(bcx, 1);
        }
        const travelled = Math.abs(bcx - b.dashFromX);
        const atEdge = b.x < bs.arenaLeft + 46 || b.x + b.w > bs.arenaRight - 24;
        if (b.t <= 0 || travelled > this.bp("dashDistance", 660) || atEdge) {
          b.state = "recover";
          b.t = b.phase2 ? this.bp("dashRecoverPhase2", 0.7) : this.bp("dashRecover", 0.95);
          this.shake = Math.max(this.shake, 3);
          this.burst(bcx, b.y + b.h - 4, "#d8c9a3", 10, 170);
        }
        break;
      }
      case "rainWindup": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) {
          // Telegraph zones around the player's position, then arrows fall.
          const zones = Math.round(b.phase2 ? this.bp("rainCountPhase2", 9) : this.bp("rainCount", 7));
          const spacing = this.bp("rainSpacing", 82);
          const center = pcx + p.vx * 0.25;
          this.rainZones = [];
          for (let i = 0; i < zones; i++) {
            const zx = center + (i - (zones - 1) / 2) * spacing;
            this.rainZones.push({
              x: Math.max(bs.arenaLeft + 60, Math.min(bs.arenaRight - 40, zx)),
              t: 0.72 + (i % 3) * 0.09,
              spawned: false,
            });
          }
          this.texts.push({
            x: bcx, y: b.y - 34, text: "矢の雨!", color: "#ff9a66", life: 0,
          });
          b.state = "recover";
          b.t = b.phase2 ? this.bp("rainRecoverPhase2", 0.8) : this.bp("rainRecover", 1.05);
        }
        break;
      }
      case "summon": {
        b.vx = 0;
        if (b.t <= 0) {
          b.summonsDone++;
          for (const off of [-210, 210]) {
            const sx = Math.max(
              bs.arenaLeft + 70,
              Math.min(bs.arenaRight - 110, bcx + off),
            );
            const spec = ENEMY_TYPES.ashigaru;
            this.enemies.push({
              kind: "ashigaru", x: sx, y: GROUND_Y - spec.h, vx: 0, vy: 0,
              w: 32, h: spec.h, hp: spec.hp, maxHp: spec.hp,
              dir: sx < pcx ? 1 : -1, homeX: sx,
              state: "chase", t: 0, flash: 0, animT: 0, struck: false,
              grounded: false, cooldown: 0.8, leapCd: 0, aimAngle: Math.PI,
              retreating: false, turnCd: 0, summoned: true, slopeGrad: 0,
              homeY: GROUND_Y, chargeT: 0, comboLeft: 0, comboSecond: false,
            });
            this.totalEnemies++;
            this.burst(sx + 16, GROUND_Y - 40, "#9fb4c8", 16, 220);
          }
          this.texts.push({
            x: bcx, y: b.y - 34, text: "足軽、かかれ!", color: "#ffb3a0", life: 0,
          });
          this.sfx.drum();
          b.state = "recover";
          b.t = this.bp("summonRecover", 0.7);
          this.emitHud();
        }
        break;
      }
      case "recover": {
        b.vx *= Math.pow(0.001, dt);
        if (b.t <= 0) {
          b.state = "chase";
          b.t = b.phase2 ? 0.35 : 0.6;
        }
        break;
      }
      case "stun": {
        b.vx *= Math.pow(0.005, dt);
        if (b.t <= 0) {
          b.state = "chase";
          b.t = 0.3;
        }
        break;
      }
      default:
        break;
    }
    b.vy = Math.min(980, b.vy + GRAVITY * dt);
    b.grounded = this.collide(b, dt, b.grounded);
    // Stay inside the arena.
    b.x = Math.max(bs.arenaLeft + 30, Math.min(bs.arenaRight - b.w - 8, b.x));
    // Contact damage while chasing / recovering (not during intro/stun).
    if ((b.state === "chase" || b.state === "recover") && !p.dead &&
        adx < 44 && Math.abs(p.y - b.y) < 96) {
      this.damagePlayer(bcx, 1);
    }
  }


  /**
   * Hanzo （半蔵） patterns, rotating so all of them appear:
   * ① 鎖鎌 chain sickle thrown from range (telegraph line, reel back)
   * ② 火遁の術 fireballs rain from the ceiling onto telegraphed spots,
   *    igniting flame patches on the floor
   * ③ big leap over/toward the player scattering kunai mid-air
   * Close range: fast sickle slash combo. Phase 2 (HP<=half): faster
   * movement, shorter windups, more fireballs / kunai.
   */
  private hanzoStates(
    dt: number, dx: number, adx: number, dyB: number,
    pcx: number, bcx: number, facePlayer: () => void, speedMul: number,
  ) {
    const b = this.boss;
    const bs = this.level.boss;
    if (!b || !bs) return;
    const p = this.p;
    switch (b.state) {
      case "intro": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) { b.state = "chase"; b.t = 0.55; }
        break;
      }
      case "chase": {
        facePlayer();
        if (adx <= 118 && dyB < 100 && b.grounded) {
          b.comboLeft = Math.round(b.phase2 ? this.bp("comboCountPhase2", 3) : this.bp("comboCount", 2));
          b.attackStep = 0;
          b.state = "windup";
          b.t = b.phase2 ? this.bp("comboWindupPhase2", 0.3) : this.bp("comboWindup", 0.38);
          b.vx = 0;
        } else if (b.t <= 0 && b.grounded) {
          b.pattern++;
          // Rotate chain -> fire -> leap -> chain -> leap -> fire.
          const cycle = ["chain", "fire", "leap", "chain", "leap", "fire"] as const;
          let want = cycle[b.pattern % cycle.length] ?? "leap";
          if (want === "chain" && adx < 175) want = "leap";
          if (want === "chain") {
            b.state = "chainWindup";
            b.t = b.phase2 ? this.bp("chainWindupPhase2", 0.46) : this.bp("chainWindup", 0.58);
            b.vx = 0;
            this.sfx.chainWhirl();
          } else if (want === "fire") {
            b.state = "fireWindup";
            b.t = b.phase2 ? this.bp("fireWindupPhase2", 0.68) : this.bp("fireWindup", 0.85);
            b.vx = 0;
            this.sfx.fireCharge();
            this.sfx.drum();
            // Telegraph zones appear at once; fire falls as the windup ends.
            const zones = Math.round(b.phase2 ? this.bp("fireCountPhase2", 7) : this.bp("fireCount", 5));
            const spacing = this.bp("fireSpacing", 92);
            const center = pcx + p.vx * 0.2;
            this.rainZones = [];
            for (let i = 0; i < zones; i++) {
              const zx = center + (i - (zones - 1) / 2) * spacing;
              this.rainZones.push({
                x: Math.max(bs.arenaLeft + 60, Math.min(bs.arenaRight - 40, zx)),
                t: b.t + 0.12 + (i % 3) * 0.14,
                spawned: false, fire: true,
              });
            }
            this.texts.push({
              x: bcx, y: b.y - 36, text: "火遁の術!", color: "#ff9a66", life: 0,
            });
          } else {
            b.state = "leapWindup";
            b.t = b.phase2 ? this.bp("leapWindupPhase2", 0.34) : this.bp("leapWindup", 0.44);
            b.vx = 0;
          }
        } else if (adx > 130) {
          b.vx = b.dir * this.bp("chaseSpeed", 208) * speedMul;
        } else {
          b.vx *= Math.pow(0.001, dt);
        }
        break;
      }
      case "windup": {
        b.vx = 0;
        if (b.t > 0.13) facePlayer();
        if (b.t <= 0) {
          b.state = "strike";
          b.t = 0.18;
          b.struck = false;
          this.sfx.slash(b.attackStep);
        }
        break;
      }
      case "strike": {
        b.vx = b.dir * 310 * speedMul;
        if (!b.struck && adx < 122 && Math.sign(dx) === b.dir && dyB < 100) {
          b.struck = true;
          this.damagePlayer(bcx, 1);
        }
        if (b.t <= 0) {
          b.comboLeft--;
          b.attackStep++;
          if (b.comboLeft > 0 && !p.dead) {
            b.state = "windup";
            b.t = b.phase2 ? this.bp("comboWindupNextPhase2", 0.26) : this.bp("comboWindupNext", 0.34);
            b.vx = 0;
          } else {
            b.state = "recover";
            b.t = b.phase2 ? this.bp("comboRecoverPhase2", 0.5) : this.bp("comboRecover", 0.68);
          }
        }
        break;
      }
      case "chainWindup": {
        b.vx = 0;
        facePlayer();
        // Track early, lock the aim for the last moment so it can be dodged.
        if (b.t > 0.15) {
          b.aimAngle = Math.atan2(p.y + p.h * 0.45 - (b.y + 30), dx);
        }
        if (b.t <= 0) {
          b.state = "chain";
          b.t = 1.8;
          const speed = this.bp("chainSpeed", 830);
          this.chain = {
            x: bcx + b.dir * 26, y: b.y + 30,
            vx: Math.cos(b.aimAngle) * speed,
            vy: Math.sin(b.aimAngle) * speed,
            state: "extend", dist: 0, struck: false,
          };
          this.sfx.chainThrow();
          this.texts.push({
            x: bcx, y: b.y - 36, text: "鎖鎌!", color: "#ffb3a0", life: 0,
          });
        }
        break;
      }
      case "chain": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0 && this.chain) this.chain.state = "return";
        if (!this.chain) {
          b.state = "recover";
          b.t = b.phase2 ? this.bp("chainRecoverPhase2", 0.45) : this.bp("chainRecover", 0.6);
        }
        break;
      }
      case "fireWindup": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) {
          b.state = "recover";
          b.t = b.phase2 ? this.bp("fireRecoverPhase2", 0.75) : this.bp("fireRecover", 0.95);
        }
        break;
      }
      case "leapWindup": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) {
          // Big leap toward (and over) the player; bounce off the arena
          // edge instead of landing in the gate.
          let leapDir = dx >= 0 ? 1 : -1;
          const landX = bcx + leapDir * 330;
          if (landX < bs.arenaLeft + 90 || landX > bs.arenaRight - 70) {
            leapDir = (leapDir * -1) as 1 | -1;
          }
          b.dir = leapDir as 1 | -1;
          b.state = "leap";
          b.t = 1.4;
          b.leapThrown = false;
          b.vx = leapDir * (b.phase2 ? this.bp("leapSpeedXPhase2", 385) : this.bp("leapSpeedX", 340));
          b.vy = -this.bp("leapSpeedY", 905);
          b.grounded = false;
          this.sfx.leap();
          this.burst(bcx, b.y + b.h - 4, "#9fb4c8", 12, 170);
          this.texts.push({
            x: bcx, y: b.y - 36, text: "クナイ散布!", color: "#ffb3a0", life: 0,
          });
        }
        break;
      }
      case "leap": {
        facePlayer();
        // Scatter kunai in a fan toward the player near the apex.
        if (!b.leapThrown && b.vy > -160) {
          b.leapThrown = true;
          const count = Math.round(b.phase2 ? this.bp("kunaiCountPhase2", 7) : this.bp("kunaiCount", 5));
          const base = Math.atan2(p.y + p.h * 0.45 - (b.y + 34), dx);
          for (let i = 0; i < count; i++) {
            const off = (i - (count - 1) / 2) * 0.21;
            const ang = base + off;
            const speed = this.bp("kunaiSpeed", 565);
            this.projectiles.push({
              kind: "kunai", x: bcx + b.dir * 18, y: b.y + 34,
              vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
              life: 0, rot: ang, stuckT: 0,
            });
          }
          this.sfx.shuriken();
        }
        if ((b.grounded && b.t < 1.15) || b.t <= 0) {
          b.state = "recover";
          b.t = b.phase2 ? this.bp("leapRecoverPhase2", 0.48) : this.bp("leapRecover", 0.64);
          b.vx = 0;
          this.burst(bcx, b.y + b.h - 4, "#d8c9a3", 9, 150);
        }
        break;
      }
      case "recover": {
        b.vx *= Math.pow(0.001, dt);
        if (b.t <= 0) {
          b.state = "chase";
          b.t = b.phase2 ? 0.42 : 0.62;
        }
        break;
      }
      case "stun": {
        b.vx *= Math.pow(0.005, dt);
        if (b.t <= 0) {
          b.state = "chase";
          b.t = 0.3;
        }
        break;
      }
      default:
        break;
    }
  }

  private updateRain(dt: number) {
    for (const z of this.rainZones) {
      if (z.spawned) continue;
      z.t -= dt;
      if (z.t <= 0) {
        z.spawned = true;
        if (z.fire) {
          // Hanzo's 火遁: fireballs rain from the ceiling and ignite the floor.
          this.projectiles.push({
            kind: "fire", x: z.x, y: -26,
            vx: (Math.random() - 0.5) * 30, vy: 540,
            life: 0, rot: 0, stuckT: 0,
          });
          this.sfx.fireDrop();
        } else {
          this.projectiles.push({
            kind: "arrow", x: z.x, y: -26,
            vx: (Math.random() - 0.5) * 36, vy: 690,
            life: 0, rot: 0, stuckT: 0,
          });
          this.sfx.bowShoot();
        }
      }
    }
    this.rainZones = this.rainZones.filter((z) => !z.spawned);
  }

  private updateFx(dt: number) {
    for (const pt of this.particles) {
      pt.life += dt;
      pt.vy += pt.grav * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
    this.particles = this.particles.filter((pt) => pt.life < pt.maxLife);
    for (const t of this.texts) { t.life += dt; t.y -= 42 * dt; }
    this.texts = this.texts.filter((t) => t.life < 0.9);
  }

  private pickAnim(dt: number) {
    const p = this.p;
    let anim = "idle";
    if (p.dead) anim = "down";
    else if (p.hurtT > 0.12) anim = "hurt";
    else if (!p.grounded) anim = p.vy < 40 ? "jump" : "fall";
    else if (p.landT > 0.05 && Math.abs(p.vx) < 60) anim = "fall";
    else if (p.skidT > 0) anim = "skid";
    else if (p.turnT > 0) anim = "turn";
    else if (Math.abs(p.vx) > 215) anim = "run";
    else if (Math.abs(p.vx) > 24) anim = "walk";
    if (anim !== p.anim) { p.anim = anim; p.animT = 0; }
    else p.animT += dt;
    // Distance-linked stride phase for the pixel-art 8-frame walk/run
    // cycles: one frame per ~16px walked / ~19px run, so the feet track
    // the ground speed instead of skating.
    if (anim === "walk") p.stride += (Math.abs(p.vx) * dt) / 16;
    else if (anim === "run") p.stride += (Math.abs(p.vx) * dt) / 19;
  }

  // --- rendering ----------------------------------------------------------
  // --- pixel-art （素材版） drawing ---------------------------------------
  private pixel(name: string): PixelRect | undefined { return PIXEL_SPRITES[name]; }

  /**
   * Draw one pixel-art frame anchored by its body centroid (ax) with the
   * body's bottom edge (feet) planted on `bottom`, at a fixed per-character
   * scale so poses of different frame sizes keep the same body size.
   */
  private drawPixel(
    name: string, cx: number, bottom: number, scale: number,
    flip = false, alpha = 1, tint?: string, rot = 0,
  ) {
    const r = this.pixel(name);
    if (!r || !this.pixelReady) return;
    const ctx = this.ctx;
    // Frames cut at a different native size carry `s` so one per-character
    // scale still gives every pose the same body size.
    const sc = scale * (r.s ?? 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, bottom);
    if (rot) {
      // Rotate about the frame's centre (kite sway, gear oscillation).
      ctx.translate(0, -r.feet * sc * 0.5);
      ctx.rotate(rot);
      ctx.translate(0, r.feet * sc * 0.5);
    }
    if (flip) ctx.scale(-1, 1);
    const dx = -r.ax * sc;
    const dy = -r.feet * sc;
    const w = r.w * sc;
    const h = r.h * sc;
    if (tint) {
      ctx.drawImage(this.tinted(name, r, tint), dx, dy, w, h);
    } else {
      ctx.drawImage(this.pixelAtlas, r.x, r.y, r.w, r.h, dx, dy, w, h);
    }
    ctx.restore();
  }

  /** Pixel frame drawn to an exact height (decor / props), feet on bottom. */
  private drawPixelH(
    name: string, cx: number, bottom: number, targetH: number,
    flip = false, alpha = 1,
  ) {
    const r = this.pixel(name);
    if (!r) return;
    this.drawPixel(name, cx, bottom, targetH / (r.feet * (r.s ?? 1)), flip, alpha);
  }

  /** Pixel frame stretched into an exact rect (crate flush on the ground). */
  private drawPixelRect(name: string, x: number, y: number, w: number, h: number, alpha = 1) {
    const r = this.pixel(name);
    if (!r || !this.pixelReady) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(this.pixelAtlas, r.x, r.y, r.w, r.h, x, y, w, h);
    ctx.restore();
  }

  /**
   * Repeat a terrain tile over a rect. Alternate mirror flips break up the
   * repeat period; `srcFracY` crops the source vertically (roof slabs and
   * wooden platforms are thinner than a full tile).
   */
  private drawPixelTiles(
    name: string, x: number, y: number, w: number, h: number,
    tileW = TILE, tileH = TILE, srcFracY = 1, alpha = 1,
  ) {
    const r = this.pixel(name);
    if (!r || !this.pixelReady) return;
    const ctx = this.ctx;
    const cols = Math.ceil(w / tileW);
    const rows = Math.ceil(h / tileH);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const tx = x + i * tileW;
        const ty = y + j * tileH;
        if (tx + tileW < this.camX - 60 || tx > this.camX + VIEW_W + 60) continue;
        const flipX = (Math.floor(tx / tileW) % 2 + 2) % 2 === 1;
        const flipY = srcFracY >= 1 && j % 2 === 1 && name === "tileDirt";
        ctx.save();
        ctx.translate(tx + tileW / 2, ty + tileH / 2);
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        // +1px overlap hides hairline gaps when the canvas is scaled.
        ctx.drawImage(
          this.pixelAtlas, r.x, r.y, r.w, r.h * srcFracY,
          -tileW / 2 - 0.5, -tileH / 2 - 0.5, tileW + 1, tileH + 1,
        );
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private tinted(name: string, r: PixelRect, color: string): HTMLCanvasElement {
    const key = `${name}:${color}`;
    const cached = this.tintCache.get(key);
    if (cached) return cached;
    const c = document.createElement("canvas");
    c.width = r.w; c.height = r.h;
    const g = c.getContext("2d");
    if (g) {
      g.drawImage(this.pixelAtlas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = color;
      g.fillRect(0, 0, r.w, r.h);
    }
    this.tintCache.set(key, c);
    return c;
  }

  /**
   * Current pixel-art frame for the player state. Frame counts follow the
   * template sheet: idle 4 (breathing cycle), walk/run 8 (distance-linked
   * stride), jump/fall 2, skid 3; turn and hurt keep the previous sheet's
   * single frames (the redrawn turn row became a spear pose and its hurt
   * row a faded ghost).
   */
  private heroFrame(): string {
    const p = this.p;
    switch (p.anim) {
      case "walk": return `heroWalk${Math.floor(p.stride) % 8}`;
      case "run": return `heroRun${Math.floor(p.stride) % 8}`;
      case "skid": return `heroSkid${Math.min(2, Math.floor(p.animT / 0.08))}`;
      case "turn": return "heroTurn";
      case "jump": return p.animT < 0.18 ? "heroJump0" : "heroJump1";
      case "fall":
        if (p.grounded) return "heroFall1"; // landing crouch
        return p.animT < 0.18 ? "heroFall0" : "heroFall1";
      case "hurt": return "heroHurt";
      case "down": return p.deadT < 0.4 ? "heroDead1" : "heroDead2";
      default: return `heroIdle${Math.floor(p.animT / 0.525) % 4}`;
    }
  }

  /** Pixel-art attack frame for the current weapon/stage at progress q. */
  private heroAttackFrame(q: number): string {
    const p = this.p;
    const pick = (seq: string[]) =>
      seq[Math.min(seq.length - 1, Math.floor(q * seq.length))] ?? seq[0] ?? "heroIdle0";
    switch (p.weapon) {
      case "katana": {
        // Frame sequence per move of the form: 振り下ろし / 居合 use
        // the A slash sequence, 振り上げ / 切り上げ the reverse B
        // sequence, 切りおろし / 突き the overhead C pose (arcs / stab
        // blade / dash speed lines are drawn over the top in drawPlayer).
        const kind = this.combo()[p.attackStage]?.kind;
        if (kind === "up" || kind === "rising")
          return pick(["heroKatanaB0", "heroKatanaB1", "heroKatanaB2", "heroKatanaB3"]);
        if (kind === "slam" || kind === "thrust") return "heroKatanaC";
        return pick(["heroKatanaA0", "heroKatanaA1", "heroKatanaA2", "heroKatanaA3"]);
      }
      case "spear":
        if (this.combo()[p.attackStage]?.spearKind !== "spearThrust")
          return pick(["heroSpearS0", "heroSpearS1", "heroSpearS2"]);
        // The redrawn sheet's turn row is an airborne spear thrust.
        if (!p.grounded) return pick(["heroSpearAir0", "heroSpearAir1", "heroSpearAir1"]);
        return pick(["heroSpearT0", "heroSpearT1", "heroSpearT2"]);
      case "gun":
        return pick(["heroGun0", "heroGun1", "heroGun2", "heroGun3"]);
      default:
        return pick(["heroBomb0", "heroBomb1", "heroBomb2"]);
    }
  }

  private render() {
    const ctx = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = this.canvas.clientWidth || VIEW_W;
    const ch = this.canvas.clientHeight || VIEW_H;
    if (this.canvas.width !== Math.round(cw * dpr) || this.canvas.height !== Math.round(ch * dpr)) {
      this.canvas.width = Math.round(cw * dpr);
      this.canvas.height = Math.round(ch * dpr);
    }
    const scale = Math.min(cw / VIEW_W, ch / VIEW_H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; // a previous frame may have died mid-draw
    ctx.fillStyle = "#10182b";
    ctx.fillRect(0, 0, cw, ch);
    ctx.translate((cw - VIEW_W * scale) / 2, (ch - VIEW_H * scale) / 2);
    ctx.scale(scale, scale);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();
    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }
    this.drawBackground();
    ctx.save();
    ctx.translate(-Math.round(this.camX), 0);
    this.drawWorld();
    ctx.restore();
    this.drawBossHud();
    ctx.restore();
  }

  private drawBackground() {
    const ctx = this.ctx;
    if (this.graphicsMode === "canvas") {
      drawCanvasBackground(ctx, this.camX, VIEW_W, VIEW_H, GROUND_Y, performance.now() / 1000, this.level.theme);
      this.dimBackgroundVeil();
      return;
    }
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    if (this.level.theme === "karakuri") {
      // Sprite mode has no mansion backdrop art: dim wooden gradient plus
      // the canvas-drawn gears / lamps decor carry the interior feel.
      sky.addColorStop(0, "#4a3a2c");
      sky.addColorStop(0.55, "#5d4a36");
      sky.addColorStop(1, "#3e3023");
    } else if (this.level.theme === "tenshu") {
      sky.addColorStop(0, "#e9dcc0");
      sky.addColorStop(0.55, "#f2e7cd");
      sky.addColorStop(1, "#e2d0ab");
    } else if (this.level.theme === "bamboo") {
      sky.addColorStop(0, "#a8d8c8");
      sky.addColorStop(0.55, "#d8ecd2");
      sky.addColorStop(1, "#e8e4bc");
    } else if (this.level.theme === "castle") {
      sky.addColorStop(0, "#7d9cc4");
      sky.addColorStop(0.55, "#c8c8dc");
      sky.addColorStop(1, "#f2d4a8");
    } else {
      sky.addColorStop(0, "#8fc7e8");
      sky.addColorStop(0.55, "#cfe8f2");
      sky.addColorStop(1, "#f5e8c8");
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (this.level.theme === "karakuri" || this.level.theme === "tenshu") {
      // Indoor sprite-mode backdrop: pixel wall panels (wood + lattice
      // window for the karakuri mansion, shoji for the tenshu) tiled at
      // parallax, veiled so decor/terrain/actors stay in front.
      const tile = 248;
      const off = -(((this.camX * 0.5) % tile) + tile) % tile;
      this.drawPixelTiles(
        this.level.theme === "karakuri" ? "bgKarakuri" : "bgTenshu",
        off - tile, 0, VIEW_W + tile * 2, GROUND_Y + 40, tile, tile,
      );
      ctx.fillStyle = this.level.theme === "karakuri"
        ? "rgba(46,32,18,0.42)" : "rgba(242,231,205,0.34)";
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      if (this.level.theme === "karakuri") {
        ctx.fillStyle = "rgba(40,28,16,0.85)";
        ctx.fillRect(0, 0, VIEW_W, 40);
        const span = 330;
        const poff = -((this.camX * 0.72) % span);
        for (let x = poff - span; x < VIEW_W + span; x += span) {
          ctx.fillRect(x + 30, 30, 32, GROUND_Y - 30);
        }
      }
      this.dimBackgroundVeil();
      return;
    }
    // Sun (not on the 野戦 field: mountains and clouds only)
    if (this.level.theme !== "field") {
      ctx.fillStyle = "#f6d67c";
      ctx.beginPath(); ctx.arc(828, 82, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(246,214,124,0.35)";
      ctx.beginPath(); ctx.arc(828, 82, 52, 0, Math.PI * 2); ctx.fill();
    }
    // Clouds (slow parallax)
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    const t = performance.now() / 1000;
    for (let i = 0; i < 7; i++) {
      const cx = ((i * 263 + t * 6 - this.camX * 0.08) % (VIEW_W + 240) + VIEW_W + 240) % (VIEW_W + 240) - 120;
      const cy = 44 + (i % 3) * 38;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 52, 15, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 34, cy + 4, 38, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Mountain ridges
    this.ridge(0.16, 330, 120, "#7d9bb8");
    this.ridge(0.34, 386, 92, "#5d7f63");
    // Distant castle layer: pixel-art keep from the terrain sheet
    // (not on the open battlefield — no castle in sight there).
    if (this.level.theme !== "field") {
      const cx = 640 - (this.camX * 0.45) % 1500;
      this.drawPixelH("bgCastle", cx, GROUND_Y - 6, 150, false, 0.88);
      this.drawPixelH("bgCastle", cx + 1500, GROUND_Y - 6, 150, false, 0.88);
    }
    this.dimBackgroundVeil();
  }

  /** Castle stages only: lay a thin deep-indigo veil over the parallax
   *  background (sky, clouds, ridges, distant keep / shoji walls) so it
   *  recedes darker (alpha 0.17 on stages 3/4, 0.32 on stage 5).
   *  Everything drawn afterwards — backdrop walls, decor (andon,
   *  kakejiku, yoroi…), terrain, actors — keeps its exact original
   *  brightness. */
  private dimBackgroundVeil() {
    if (!this.level.dimBackground) return;
    const ctx = this.ctx;
    ctx.fillStyle = `rgba(18,26,48,${this.level.dimBackgroundAlpha ?? 0.17})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private ridge(parallax: number, baseY: number, amp: number, color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, VIEW_H);
    for (let x = 0; x <= VIEW_W; x += 24) {
      const wx = x + this.camX * parallax;
      const y = baseY - Math.abs(Math.sin(wx * 0.0042) * amp) - Math.sin(wx * 0.013) * 18;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(VIEW_W, VIEW_H);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Top-edge segments of a ground/stone solid not covered by another
   * solid resting on it (stacked tile, crate, roof...). Grass is drawn
   * only there, so lower layers of a stack stay bare.
   */
  private exposedTopSegments(s: Solid): [number, number][] {
    let segments: [number, number][] = [[s.x, s.x + s.w]];
    for (const o of this.solids()) {
      if (o === s) continue;
      const bottom = o.y + o.h;
      // One-way platforms / roofs sit on their top surface, not their
      // underside, so they don't cover the ground below them.
      if (o.oneWay) continue;
      if (s.slope) {
        // Grass on a slope is covered only by something resting on
        // the surface (crate / block whose underside meets the
        // surface line over the overlap), not by the ground the
        // slope sits on or a continuing slope beside it.
        if (o.slope) continue;
        const coverL = Math.max(o.x, s.x);
        const coverR = Math.min(o.x + o.w, s.x + s.w);
        if (coverR <= coverL) continue;
        const surfMid = slopeSurfaceY(s, (coverL + coverR) / 2);
        if (Math.abs(bottom - surfMid) > 10) continue;
      } else if (Math.abs(bottom - s.y) > 3) continue;
      const coverL = Math.max(o.x, s.x);
      const coverR = Math.min(o.x + o.w, s.x + s.w);
      if (coverR <= coverL) continue;
      const next: [number, number][] = [];
      for (const [a, b] of segments) {
        if (coverR <= a || coverL >= b) { next.push([a, b]); continue; }
        if (coverL > a) next.push([a, coverL]);
        if (coverR < b) next.push([coverR, b]);
      }
      segments = next;
      if (segments.length === 0) break;
    }
    return segments;
  }

  private drawWorld() {
    const ctx = this.ctx;
    const viewL = this.camX - 80;
    const viewR = this.camX + VIEW_W + 80;

    const canvasMode = this.graphicsMode === "canvas";
    const nowSec = performance.now() / 1000;

    // Goal castle backdrop (not in the bamboo grove, on the open
    // battlefield, indoors, or behind a glowing-ground goal — stage 1
    // 敵陣突破 keeps its 城下 background but the 櫓-like keeps behind
    // its goal were removed at the owner's request, 2026-12-31)
    if (this.level.theme !== "bamboo" && this.level.theme !== "tenshu" &&
        this.level.theme !== "karakuri" && this.level.theme !== "field" &&
        this.level.goalStyle !== "glow") {
      const gx0 = this.level.goalX + 4 * TILE;
      const gy = this.level.goalY;
      if (canvasMode) {
        drawCastle(ctx, gx0, gy, 215);
        drawCastle(ctx, gx0 + 2.6 * TILE, gy, 172);
      } else {
        this.drawPixelH("bgCastle", gx0, gy, 238);
        this.drawPixelH("bgCastle", gx0 + 2.6 * TILE, gy, 190);
      }
    }

    // Plaster backdrop walls (狭間の白壁): background layer, drawn pale and
    // behind decor/terrain/actors — no collision, everything passes in
    // front. The walkable roof slab sits directly on each wall's top edge.
    for (const w of this.level.backdropWalls) {
      if (w.x + w.w < viewL || w.x > viewR) continue;
      if (canvasMode) {
        drawWallCanvas(ctx, w.x, w.y, w.w, w.h, true);
      } else {
        // Pixel white-plaster tile (with its loophole window) repeated at
        // 96px, veiled pale so it stays a backdrop layer.
        this.drawPixelTiles("tileWall", w.x, w.y, w.w, w.h, 96, 96);
        ctx.fillStyle = "rgba(244,238,224,0.28)";
        ctx.fillRect(w.x, w.y, w.w, w.h);
      }
    }

    // Decor behind terrain actors
    for (const d of this.level.decor) {
      if (d.x < viewL || d.x > viewR) continue;
      if (canvasMode) {
        drawDecorCanvas(ctx, d.name, d.x, d.y, d.h, d.flip ?? false, nowSec + d.x * 0.01);
      } else if (PIXEL_DECOR[d.name]) {
        // Phase-animated pixel props: torch flames and nobori banners
        // cycle their 3 redrawn phases; the karakuri gear cluster
        // oscillates slowly on its base.
        let frame = PIXEL_DECOR[d.name] ?? d.name;
        if (d.name === "torch")
          frame = `torch${Math.floor(nowSec * 7 + d.x * 0.13) % 3}`;
        else if (d.name === "flag" || d.name === "nobori")
          frame = `nobori${Math.floor(nowSec * 2.2 + d.x * 0.017) % 3}`;
        else if (d.name === "gear") {
          const r = this.pixel("gear");
          if (r) this.drawPixel("gear", d.x, d.y, d.h / r.feet, d.flip, 1,
            undefined, Math.sin(nowSec * 0.9 + d.x * 0.01) * 0.07);
          continue;
        }
        this.drawPixelH(frame, d.x, d.y, d.h, d.flip);
      } else {
        // Canvas-only props (interior furniture, yagura, bonfire, rotating
        // gears...), drawn the same way in sprite mode.
        drawDecorCanvas(ctx, d.name, d.x, d.y, d.h, d.flip ?? false, nowSec + d.x * 0.01);
      }
    }

    // Solids (smashed crates are simply gone for the rest of the run)
    for (const s of this.level.solids) {
      if (s.x + s.w < viewL || s.x > viewR) continue;
      const crateState = this.crateBySolid.get(s);
      if (crateState?.state === "broken") continue;
      if (canvasMode) {
        if (s.slope)
          // Karakuri slopes (dirt / stone) in the wood-floor palette,
          // matching the mansion terrain around them.
          drawGroundCanvas(ctx, s, this.camX, VIEW_W, nowSec,
            this.exposedTopSegments(s), this.level.theme === "karakuri");
        else if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "tenshu" && s.y >= GROUND_Y - 4)
          drawTatamiCanvas(ctx, s.x, s.y, s.w, s.h);
        else if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "karakuri")
          drawWoodFloorCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "ground" || s.kind === "stone")
          drawGroundCanvas(ctx, s, this.camX, VIEW_W, nowSec, this.exposedTopSegments(s));
        else if (s.kind === "roof") drawRoofCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "crate" || s.kind === "trapCrate") {
          const lit = crateState?.trap && crateState.fuse >= 0;
          const jx = lit ? (Math.random() - 0.5) * 3 : 0;
          drawCrateCanvas(ctx, s.x + jx, s.y, s.w, s.h);
          if (crateState?.trap)
            drawTrapCrateOverlay(ctx, s.x + jx, s.y, s.w, s.h,
              lit ? Math.max(0, crateState.fuse / crateState.fuseTotal) : null, nowSec);
        }
        else if (s.kind === "barrel") drawBarrelCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "platform") drawPlatformCanvas(ctx, s.x, s.y, s.w, s.style);
        ctx.globalAlpha = 1;
        continue;
      }
      if (s.slope) {
        // No pixel-art slope tile: slopes use the canvas drawing in
        // both modes (bare surface strip follows the surface line;
        // karakuri slopes take the wood-floor palette).
        drawGroundCanvas(ctx, s, this.camX, VIEW_W, nowSec,
          this.exposedTopSegments(s), this.level.theme === "karakuri");
      } else if (s.kind === "roof") {
        // Pixel roof tiles, source-cropped to the slab's thin height so
        // the 瓦 rows keep their scale on the white backdrop wall.
        this.drawPixelTiles("tileRoof", s.x, s.y, s.w, s.h, TILE, s.h, Math.min(1, s.h / TILE + 0.25));
      } else if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "karakuri") {
        this.drawPixelTiles("tileWood", s.x, s.y, s.w, s.h);
      } else if ((s.kind === "ground" || s.kind === "stone") &&
          this.level.theme === "tenshu" && s.y >= GROUND_Y - 4) {
        // Tatami mats: 96x48 repeats with their cloth borders.
        this.drawPixelTiles("tileTatami", s.x, s.y, s.w, s.h, 96, TILE);
      } else if (s.kind === "ground" || s.kind === "stone") this.drawTiles(s);
      else if (s.kind === "platform" && s.style === "bridge") drawPlatformCanvas(ctx, s.x, s.y, s.w, s.style);
      // Front-facing crate: drawn exactly at the solid's size so its flat
      // bottom edge sits flush on the ground / crate below.
      else if (s.kind === "crate" || s.kind === "trapCrate") {
        this.drawPixelRect("crate", s.x, s.y, s.w, s.h);
        if (crateState?.trap)
          drawTrapCrateOverlay(ctx, s.x, s.y, s.w, s.h,
            crateState.fuse >= 0
              ? Math.max(0, crateState.fuse / crateState.fuseTotal) : null, nowSec);
      }
      else if (s.kind === "barrel") this.drawPixelH("barrel", s.x + s.w / 2, s.y + s.h, s.h + 4);
      else if (s.kind === "platform") {
        // Wooden platform: top strip of the wood tile plus a dark edge.
        this.drawPixelTiles("tileWood", s.x, s.y, s.w, 26, 96, 26, 0.45);
        ctx.fillStyle = "rgba(70,44,22,0.95)";
        ctx.fillRect(s.x, s.y + 24, s.w, 4);
      }
      ctx.globalAlpha = 1;
    }

    // Hazards
    for (const h of this.level.hazards) {
      if (h.x + h.w < viewL || h.x > viewR) continue;
      if (canvasMode) {
        if (h.kind === "water") drawWaterCanvas(ctx, h.x, h.y, h.w, h.h, nowSec);
        else drawSpikesCanvas(ctx, h.x, h.y, h.w, h.h);
        continue;
      }
      if (h.kind === "water") {
        // Pixel water: 3 phase slices of the redrawn strip cycle the
        // surface sparkle; the source is cropped to its top half so the
        // foam line keeps its scale in the shallow hazard rect.
        const phase = Math.floor(nowSec * 2.4) % 3;
        this.drawPixelTiles(`water${phase}`, h.x, h.y, h.w, h.h, 128, h.h, 0.5);
      } else {
        // Flat pixel spike strip repeated along the hazard.
        const n = Math.ceil(h.w / 56);
        for (let i = 0; i < n; i++)
          this.drawPixelRect("spikes", h.x + i * 56, h.y + h.h - 24, 56, 24);
      }
    }

    // Dynamic platforms （落ちる床 / 動く床）
    for (const d of this.dynPlatforms) {
      if (d.x + d.def.w < viewL || d.x > viewR) continue;
      if (d.state === "gone") continue;
      const shakeX = d.state === "shaking"
        ? (Math.random() - 0.5) * 5 * (1 - Math.max(0, d.t) / 0.55) : 0;
      if (canvasMode || !this.pixelReady) {
        drawDynPlatformCanvas(
          ctx, d.x + shakeX, d.y, d.def.w, d.def.kind, nowSec,
        );
      } else if (d.def.kind === "falling") {
        // Pixel plank: normal / shaking / tilted-while-falling phases.
        const frame = d.state === "falling" ? "platFallTilt"
          : d.state === "shaking" ? "platFallShake" : "platFall";
        const ph = d.state === "falling" ? 26 : 20;
        this.drawPixelRect(frame, d.x + shakeX, d.y - 2, d.def.w, ph, 1);
      } else {
        // Pixel moving platform with its suspension ropes; the frame is
        // scaled to the platform width and anchored by the plank.
        const r = this.pixel("platMove");
        const ph = r ? d.def.w * (r.h / r.w) : 120;
        this.drawPixelRect("platMove", d.x + shakeX, d.y + 16 - ph, d.def.w, ph, 1);
      }
    }

    // Spike traps: pop-up stakes (plate + long stakes) and falling
    // spikes (shake telegraph only — no floor shadow; the chain is
    // drawn in every state, falling included).
    for (const s of this.popSpikes) {
      // Cull with the stake reach in mind: a 4-tile spike can poke
      // into view from well outside its anchor cell.
      if (s.def.x + 48 + 200 < viewL || s.def.x - 200 > viewR) continue;
      drawPopSpikeCanvas(ctx, s.def.x, s.def.y, s.def.dir, s.ext01, s.warning,
        s.def.lengthTiles ?? POP_SPIKE_DEFAULT_LENGTH_TILES);
    }
    for (const d of this.dropSpikes) {
      if (d.x < viewL || d.x > viewR) continue;
      const jx = d.state === "shaking" ? (Math.random() - 0.5) * 4 : 0;
      drawDropSpikeCanvas(ctx, d.x + jx, d.y, d.state, nowSec);
    }

    // Ground flame patches (spread along the floor, then burn out;
    // spreadL/spreadR are clamped to the floor span, so no tongues
    // burn past a floor edge or over a pit)
    for (const f of this.flames) {
      if (f.x + f.spreadR < viewL || f.x - f.spreadL > viewR) continue;
      const fade = Math.min(1, (f.life - f.t) / 0.5);
      const burnW = f.spreadL + f.spreadR;
      ctx.save();
      ctx.globalAlpha = 0.35 * fade;
      ctx.fillStyle = "#e67e22";
      ctx.beginPath();
      ctx.ellipse(f.x - f.spreadL + burnW / 2,
        (f.slopeSolid ? slopeSurfaceY(f.slopeSolid, f.x) : f.y) - 3,
        Math.max(1, burnW / 2), 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = fade;
      const n = Math.max(2, Math.floor(burnW / 26));
      for (let i = 0; i <= n; i++) {
        const fx = f.x - f.spreadL + (burnW * i) / n;
        const baseY = f.slopeSolid ? slopeSurfaceY(f.slopeSolid, fx) : f.y;
        const fh = 0.75 + Math.sin(nowSec * 13 + fx * 0.14) * 0.3;
        // Layered flame tongues
        for (const [color, w, hgt] of [
          ["rgba(230,110,40,0.92)", 11, 34],
          ["rgba(245,166,35,0.95)", 7.5, 24],
          ["rgba(253,224,130,0.98)", 4, 14],
        ] as const) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(fx - w, baseY);
          ctx.quadraticCurveTo(fx - w * 0.6, baseY - hgt * fh * 0.55, fx + Math.sin(nowSec * 9 + fx) * 3, baseY - hgt * fh);
          ctx.quadraticCurveTo(fx + w * 0.6, baseY - hgt * fh * 0.55, fx + w, baseY);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Items (bobbing gently once settled; dropped ones blink
    // before they despawn)
    for (const item of this.items) {
      if (item.x + item.w < viewL || item.x > viewR) continue;
      if (!item.placed && item.t > ITEM_DESPAWN_SEC - 3 &&
          Math.sin(nowSec * 14) > 0.2) continue;
      const bob = item.grounded ? Math.sin(nowSec * 3.2 + item.x * 0.05) * 2.4 : 0;
      drawItemCanvas(ctx, item.kind,
        item.x + item.w / 2, item.y + item.h / 2 + bob, nowSec + item.x * 0.01);
    }

    // Goal marker: 野戦・竹林 stages mark the goal with glowing ground
    // (light pool + pillar, no gate); other stages keep the gate with
    // a blinking golden doorway. Karakuri's gate opens only once all
    // enemies fall; elsewhere the goal is open from the start.
    const gx = this.level.goalX;
    const gy = this.level.goalY;
    if (this.level.goalStyle === "glow") {
      drawGoalGlowCanvas(ctx, gx, gy, nowSec);
    } else if (this.level.goalKind === "gate") {
      drawGoalGateCanvas(ctx, gx, gy, this.goalOpenT, nowSec, this.remainingEnemies());
    } else {
      drawGoalGateCanvas(ctx, gx, gy, 1, nowSec, 0);
    }

    // Arena gates (closed during the boss fight)
    for (const g of this.gateSolids) {
      if (g.x + g.w < viewL || g.x > viewR) continue;
      ctx.fillStyle = "#5d4023";
      ctx.fillRect(g.x - 4, g.y - 14, g.w + 8, 16);
      ctx.fillStyle = "#7d5527";
      ctx.fillRect(g.x, g.y, g.w, g.h);
      ctx.strokeStyle = "rgba(40,26,14,0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      ctx.fillStyle = "#3c3f45";
      for (let yy = g.y + 26; yy < g.y + g.h - 10; yy += 54) {
        ctx.fillRect(g.x - 2, yy, g.w + 4, 7);
      }
      ctx.fillStyle = "#d4a017";
      ctx.beginPath();
      ctx.arc(g.x + g.w / 2, g.y + g.h * 0.42, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = OUTLINE_DARK;
      ctx.stroke();
    }

    // Arrow-rain telegraph markers on the floor
    for (const z of this.rainZones) {
      if (z.x < viewL || z.x > viewR) continue;
      const pulse = 0.55 + Math.sin(performance.now() / 70) * 0.3;
      ctx.save();
      ctx.strokeStyle = z.fire
        ? `rgba(245,130,30,${pulse})` : `rgba(230,40,30,${pulse})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(z.x, 8);
      ctx.lineTo(z.x, GROUND_Y - 6);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.ellipse(z.x, GROUND_Y - 4, 26, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = z.fire
        ? `rgba(245,130,30,${pulse * 0.4})` : `rgba(230,40,30,${pulse * 0.35})`;
      ctx.fill();
      ctx.restore();
    }

    // Enemies
    for (const e of this.enemies) {
      if (e.x < viewL || e.x > viewR) continue;
      this.drawEnemy(e);
    }
    // Boss
    if (this.boss && this.boss.x > viewL - 160 && this.boss.x < viewR) {
      this.drawBoss(this.boss);
    }
    // Player
    this.drawPlayer();
    this.drawProjectiles(viewL, viewR);
    this.drawPProjectiles(viewL, viewR);

    // Particles & texts
    for (const pt of this.particles) {
      ctx.globalAlpha = 1 - pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      if (pt.round) {
        // Smoke puff: grows as it fades.
        const r = (pt.size / 2) * (1 + (pt.life / pt.maxLife) * 0.9);
        ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = "bold 19px 'Hiragino Kaku Gothic ProN', sans-serif";
    ctx.textAlign = "center";
    for (const t of this.texts) {
      ctx.globalAlpha = 1 - t.life / 0.9;
      ctx.strokeStyle = "rgba(20,20,30,0.8)";
      ctx.lineWidth = 4;
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawTiles(s: Solid) {
    // Pixel terrain tiles per row: bare dirt / stone blocks only --
    // grass-bearing blocks were retired, so the grass tile is never
    // used. Alternate mirror flips in drawPixelTiles break up the
    // repeat period.
    const rows = Math.ceil(s.h / TILE);
    for (let j = 0; j < rows; j++) {
      const y = s.y + j * TILE;
      const name = s.kind === "stone" ? "tileStone" : "tileDirt";
      this.drawPixelTiles(name, s.x, y, s.w, Math.min(TILE, s.y + s.h - y));
    }
  }

  private drawProjectiles(viewL: number, viewR: number) {
    const ctx = this.ctx;
    for (const pr of this.projectiles) {
      if (pr.x < viewL || pr.x > viewR) continue;
      const stuck = pr.kind === "arrow" && pr.stuckT > 0;
      if (stuck && pr.entryX !== undefined && pr.entryY !== undefined) {
        // Entry crack + disturbed surface where the head went in,
        // drawn along the surface tangent (ground / slope / wall /
        // crate face) under the shaft.
        ctx.save();
        ctx.globalAlpha = Math.min(1, pr.stuckT / STUCK_ARROW_FADE_SEC);
        ctx.translate(pr.entryX, pr.entryY);
        ctx.rotate(pr.entryTangent ?? 0);
        ctx.fillStyle = pr.entryColor ?? "rgba(74,56,38,0.6)";
        ctx.beginPath();
        ctx.ellipse(0, 0, 10, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pr.entryColor ?? "rgba(74,56,38,0.6)";
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-13, 1);
        ctx.lineTo(-5, -1);
        ctx.lineTo(3, 1.5);
        ctx.lineTo(13, -0.5);
        ctx.moveTo(-5, -1);
        ctx.lineTo(-9, -5);
        ctx.moveTo(3, 1.5);
        ctx.lineTo(7, 5.5);
        ctx.moveTo(-1, 0.5);
        ctx.lineTo(-3, 5);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(pr.x, pr.y);
      if (pr.reflected && !stuck) {
        // Golden halo + speed streak so a batted-back projectile
        // reads as yours at a glance.
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 32);
        glow.addColorStop(0, "rgba(255,215,94,0.75)");
        glow.addColorStop(1, "rgba(255,215,94,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(-32, -32, 64, 64);
        ctx.strokeStyle = "rgba(255,233,168,0.85)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-Math.sign(pr.vx) * 52, 0);
        ctx.lineTo(-Math.sign(pr.vx) * 18, 0);
        ctx.stroke();
      }
      if (pr.kind === "arrow") {
        // One shared design (drawArrowCanvas) for flying, batted-back,
        // arrow-rain and stuck arrows — same as the bowman's nocked
        // arrow. Stuck: frozen flight angle plus a decaying quiver
        // wobble, head buried, fading out at the end of its stay.
        let ang = Math.atan2(pr.vy, pr.vx);
        if (stuck) {
          ang = pr.stuckAngle ?? ang;
          const age = pr.stuckAge ?? 0;
          if (age < 0.55) {
            ang += Math.sin(age * 38) * 0.055 * Math.exp(-age * 7);
          }
          ctx.globalAlpha = Math.min(1, pr.stuckT / STUCK_ARROW_FADE_SEC);
        }
        ctx.rotate(ang);
        drawArrowCanvas(ctx, { buried: stuck });
      } else if (pr.kind === "bullet") {
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.rotate(ang);
        const grad = ctx.createLinearGradient(-44, 0, 5, 0);
        grad.addColorStop(0, "rgba(255,215,94,0)");
        grad.addColorStop(1, "rgba(255,215,94,0.85)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(-44, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = "#3c3f45";
        ctx.beginPath(); ctx.arc(0, 0, PROJECTILE_SIZE.bulletRadius, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.beginPath(); ctx.arc(-1.5, -1.8, 1.9, 0, Math.PI * 2); ctx.fill();
      } else if (pr.kind === "kunai") {
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.rotate(ang);
        ctx.fillStyle = "#dfe7ee";
        ctx.strokeStyle = "#26303f";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(2, -4); ctx.lineTo(-6, 0); ctx.lineTo(2, 4);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = "#3c3f45";
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-14, 0); ctx.stroke();
        ctx.strokeStyle = "#c0392b";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.quadraticCurveTo(-20, -5, -26, -3);
        ctx.stroke();
      } else if (pr.kind === "fire") {
        const r = 13 + Math.sin(performance.now() / 40 + pr.x) * 2.4;
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 2.4);
        glow.addColorStop(0, "rgba(255,210,110,0.95)");
        glow.addColorStop(0.45, "rgba(245,140,40,0.75)");
        glow.addColorStop(1, "rgba(230,90,30,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(-r * 2.4, -r * 2.4, r * 4.8, r * 4.8);
        for (const [color, w, hgt] of [
          ["rgba(230,110,40,0.95)", 11, 30],
          ["rgba(245,166,35,0.98)", 7.5, 21],
          ["rgba(253,224,130,0.98)", 4, 12],
        ] as const) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(-w, 8);
          ctx.quadraticCurveTo(-w * 0.6, -hgt * 0.4, Math.sin(performance.now() / 60 + pr.y) * 3, -hgt);
          ctx.quadraticCurveTo(w * 0.6, -hgt * 0.4, w, 8);
          ctx.quadraticCurveTo(0, 13, -w, 8);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Shuriken: spinning 4-point star, same outlined design as the
        // one in the ninja's hand (drawShurikenCanvas).
        ctx.rotate(pr.rot);
        drawShurikenCanvas(ctx, PROJECTILE_SIZE.shurikenRadius);
      }
      ctx.restore();
    }
  }

  /** Telegraphs: gun aim line, bow trajectory dots. Drawn in both modes. */
  private drawTelegraph(e: Enemy) {
    if (e.state !== "windup") return;
    const ctx = this.ctx;
    const cx = e.x + e.w / 2;
    const now = performance.now() / 1000;
    if (e.kind === "gun") {
      const sx = cx + Math.cos(e.aimAngle) * 54;
      const sy = e.y + 30 + Math.sin(e.aimAngle) * 54;
      const locked = e.t <= 0.34;
      ctx.save();
      ctx.strokeStyle = locked
        ? `rgba(230,40,30,${0.75 + Math.sin(now * 26) * 0.25})`
        : "rgba(230,80,60,0.4)";
      ctx.lineWidth = locked ? 2.4 : 1.6;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(e.aimAngle) * 620, sy + Math.sin(e.aimAngle) * 620);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (ENEMY_TYPES[e.kind].behavior === "bow") {
      // Faint dotted preview (base and elite bowmen alike) of the arrow arc (same ballistic solve).
      const p = this.p;
      const sx = cx + e.dir * 26;
      const sy = e.y + 26;
      const tx = p.x + p.w / 2 + p.vx * 0.32;
      const ty = p.y + p.h * 0.45;
      const flight = Math.max(0.55, Math.min(1.25, Math.abs(tx - sx) / 430));
      const vx = (tx - sx) / flight;
      const vy = (ty - sy) / flight - 0.5 * 880 * flight;
      ctx.save();
      ctx.fillStyle = "rgba(192,57,43,0.45)";
      for (let i = 2; i <= 9; i++) {
        const t = (flight * i) / 10;
        const x = sx + vx * t;
        const y = sy + vy * t + 0.5 * 880 * t * t;
        ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawEnemy(e: Enemy) {
    // A defeated kite ninja vanishes in smoke (see damageEnemy):
    // neither the body nor the kite is drawn ever again.
    if (e.kind === "kite" && e.state === "dead") return;
    const ctx = this.ctx;
    const cx = e.x + e.w / 2;
    const bottom = e.y + e.h;
    const spec = ENEMY_TYPES[e.kind];
    this.drawTelegraph(e);

    if (e.kind === "kite" && this.graphicsMode === "canvas") {
      drawKiteNinjaCanvas(ctx, {
        cx, bottom, dir: e.dir, state: e.state, animT: e.animT,
        vx: e.vx, vy: e.vy, flash: e.flash > 0,
        time: performance.now() / 1000,
        charge: e.chargeT > 0 ? 1 - e.chargeT / ENEMY_TYPES.kite.windup : 0,
      });
    } else if (e.kind === "kite") {
      this.drawKiteSprite(e, cx, bottom);
    } else if (this.graphicsMode === "canvas") {
      drawEnemyCanvas(ctx, {
        cx, bottom, dir: e.dir, state: e.state, stateT: e.t,
        animT: e.animT, vx: e.vx, vy: e.vy, flash: e.flash > 0,
        windup: e.state === "windup", time: performance.now() / 1000,
        kind: e.kind as Exclude<EnemyKind, "kite">,
        sweep: e.comboSecond && spec.behavior === "spear",
        aim: e.dir > 0 ? e.aimAngle : Math.PI - e.aimAngle,
        reload: e.kind === "gun" && e.state === "recover"
          ? 1 - Math.max(0, e.t) / spec.recover : -1,
      });
    } else {
      this.drawEnemySprite(e, cx, bottom);
    }

    if (e.state === "dead") return;
    if (e.hp < e.maxHp) {
      const w = 40;
      ctx.fillStyle = "rgba(20,20,30,0.65)";
      ctx.fillRect(cx - w / 2, e.y - 16, w, 6);
      ctx.fillStyle = "#e74c3c";
      ctx.fillRect(cx - w / 2 + 1, e.y - 15, (w - 2) * (e.hp / e.maxHp), 4);
    }
    if (e.state === "windup") {
      ctx.fillStyle = "#c0392b";
      ctx.font = "bold 24px sans-serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 4;
      ctx.strokeText("!", cx, e.y - 24);
      ctx.fillText("!", cx, e.y - 24);
    }
  }

  /**
   * Pixel-art frame for an enemy kind/state. Frame sets follow the
   * template sheet: ashigaru/spear walk 8, ninja run 8, bow/gun walk 4,
   * plus windup / strike phases / recover / stun per kind. `e.t` counts
   * down inside a state, so strike progress is 1 - t / duration.
   */
  private enemyFrame(e: Enemy): string {
    const moving = Math.abs(e.vx) > 8;
    const cycle = (frames: string[], fps: number) =>
      frames[Math.floor(e.animT * fps) % frames.length] ?? frames[0] ?? "ashWindup";
    const walk8 = (prefix: string) =>
      cycle(Array.from({ length: 8 }, (_, i) => `${prefix}${i}`),
        5 + Math.abs(e.vx) / 16);
    const strikeSeq = (frames: string[], dur: number) =>
      frames[Math.min(frames.length - 1,
        Math.max(0, Math.floor((1 - e.t / dur) * frames.length)))] ?? frames[0] ?? "ashWindup";
    const recoverEarly = e.state === "recover" &&
      e.t > ENEMY_TYPES[e.kind].recover - 0.3;
    switch (e.kind) {
      case "spearElite": // sprite mode: base kind's frames
      case "spear":
        if (e.state === "dead" || e.state === "stun") return "spearStun";
        if (e.state === "strike")
          return strikeSeq(["spearThrust0", "spearThrust1", "spearThrust2"], 0.3);
        if (recoverEarly) return "spearRecover";
        if (e.state === "windup") return "spearWindup";
        return moving ? walk8("spearWalk") : "spearWalk0";
      case "bowElite":
      case "bow":
        if (e.state === "dead" || e.state === "stun") return "bowStun";
        if (e.state === "strike") return "bowLoose";
        if (e.state === "windup")
          return e.t > ENEMY_TYPES.bow.windup / 2 ? "bowAim0" : "bowAim1";
        return moving
          ? cycle(["bowWalk0", "bowWalk1", "bowWalk2", "bowWalk3"], 4 + Math.abs(e.vx) / 22)
          : "bowWalk0";
      case "gun":
        if (e.state === "dead" || e.state === "stun") return "gunReload";
        if (e.state === "strike") return "gunFire";
        if (e.state === "windup")
          return e.t > ENEMY_TYPES.gun.windup / 2 ? "gunAim" : "gunAim1";
        if (e.state === "recover" && e.t > ENEMY_TYPES.gun.recover - 1.3)
          return "gunReload";
        return moving
          ? cycle(["gunWalk0", "gunWalk1", "gunWalk2", "gunWalk3"], 4 + Math.abs(e.vx) / 22)
          : "gunWalk0";
      case "ninja":
        if (e.state === "dead" || e.state === "stun") return "ninjaStun";
        if (e.state === "strike") return "ninjaThrow";
        if (e.state === "windup") return "ninjaWindup";
        if (e.state === "leap" || !e.grounded)
          return e.vy < -60 ? "ninjaLeap0" : "ninjaLeap1";
        return cycle(Array.from({ length: 8 }, (_, i) => `ninjaRun${i}`),
          moving ? 8 + Math.abs(e.vx) / 18 : 4);
      default: // ashigaru
        if (e.state === "dead") return "ashDead";
        if (e.state === "stun") return "ashStun";
        if (e.state === "strike")
          return strikeSeq(["ashSlash0", "ashSlash1", "ashSlash2"], 0.22);
        if (recoverEarly) return "ashRecover";
        if (e.state === "windup") return "ashWindup";
        return moving ? walk8("ashWalk") : "ashWindup";
    }
  }

  /** 素材版 enemy: pixel-art frame per kind, flash/windup tints, fall on death. */
  private drawEnemySprite(e: Enemy, cx: number, bottom: number) {
    const ctx = this.ctx;
    const scale = PIXEL_SCALE[e.kind as keyof typeof PIXEL_SCALE] ?? PIXEL_SCALE.ashigaru;
    if (e.state === "dead") {
      const alpha = Math.max(0, 1 - e.t / 0.9);
      if (alpha <= 0) return;
      if (e.kind === "ashigaru") {
        // The redraw has a lying defeated pose: no rotation needed.
        this.drawPixel("ashDead", cx, bottom, scale, e.dir < 0, alpha,
          "rgba(120,30,30,0.45)");
        return;
      }
      ctx.save();
      ctx.translate(cx, bottom);
      ctx.rotate((e.dir > 0 ? 1 : -1) * Math.min(1, e.t * 3) * 1.35);
      ctx.translate(-cx, -bottom);
      this.drawPixel(this.enemyFrame(e), cx, bottom, scale, e.dir < 0, alpha, "rgba(120,30,30,0.55)");
      ctx.restore();
      return;
    }
    const windupShake = e.state === "windup" ? (Math.random() - 0.5) * 3 : 0;
    const tint = e.flash > 0 ? "rgba(255,255,255,0.85)"
      : e.state === "windup" ? "rgba(255,90,60,0.30)"
      : e.state === "stun" ? "rgba(160,170,200,0.35)" : undefined;
    this.drawPixel(this.enemyFrame(e), cx + windupShake, bottom, scale, e.dir < 0, 1, tint);
  }

  /**
   * 素材版 kite ninja: whole pixel frame (kite + hanging ninja) from the
   * template sheet, 4 flight phases plus 2 fire-charge phases, swaying
   * and tilting with travel like the canvas version. The charge glow
   * stays as the telegraph on top of the frame's own flame.
   */
  private drawKiteSprite(e: Enemy, cx: number, bottom: number) {
    const ctx = this.ctx;
    const time = performance.now() / 1000;
    const charge = e.chargeT > 0 ? 1 - e.chargeT / ENEMY_TYPES.kite.windup : 0;
    const sway = Math.sin(time * 2.1 + cx * 0.01) * 3;
    const tilt = Math.max(-0.16, Math.min(0.16, e.vx * 0.0007)) + Math.sin(time * 1.7) * 0.03;
    const frame = charge > 0
      ? (charge < 0.55 ? "kiteCharge0" : "kiteCharge1")
      : `kiteFly${Math.floor(e.animT * 3) % 4}`;
    this.drawPixel(frame, cx + sway, bottom, PIXEL_SCALE.kite, e.dir < 0, 1,
      e.flash > 0 ? "rgba(255,255,255,0.85)" : undefined,
      e.dir < 0 ? -tilt : tilt);
    // Fireball charging in the front hand (telegraph glow)
    if (charge > 0) {
      const fx = cx + sway + e.dir * 26;
      const fy = bottom - 30;
      const r = 4 + charge * 9;
      const glow = ctx.createRadialGradient(fx, fy, 2, fx, fy, r * 2.6);
      glow.addColorStop(0, "rgba(255,200,100,0.8)");
      glow.addColorStop(1, "rgba(255,120,40,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(fx - r * 2.6, fy - r * 2.6, r * 5.2, r * 5.2);
      ctx.fillStyle = "rgba(253,224,130,0.95)";
      ctx.beginPath();
      ctx.arc(fx, fy, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPlayer() {
    const p = this.p;
    const ctx = this.ctx;
    const cx = p.x + p.w / 2;
    const bottom = p.y + p.h;

    const blink = p.invincible > 0 && !p.dead && Math.floor(performance.now() / 90) % 2 === 0;
    const alpha = blink ? 0.35 : 1;

    if (this.graphicsMode === "canvas") {
      drawPlayerCanvas(ctx, {
        cx, bottom: bottom + 2, dir: p.dir, anim: p.anim, animT: p.animT,
        vx: p.vx, vy: p.vy, attackStage: p.attackStage, attackT: p.attackT,
        attackDur: p.attackStage >= 0 ? (this.combo()[p.attackStage]?.dur ?? 0.3) : 0.3,
        attackKind: p.attackStage >= 0
          ? (this.combo()[p.attackStage]?.kind ??
             this.combo()[p.attackStage]?.spearKind ?? "down") : "down",
        weapon: p.weapon, powerLevel: this.powerLevel,
        hurt: p.hurtT > 0.12, dead: p.dead, deadT: p.deadT,
        alpha, time: performance.now() / 1000,
      });
      return;
    }

    if (p.attackStage >= 0 && !p.dead) {
      // Pixel attack poses already include the weapon (katana slash arcs,
      // spear thrust, gun aim, bomb throw); only the gun muzzle flash is
      // drawn over the top.
      const dur = this.combo()[p.attackStage]?.dur ?? 0.3;
      const q = Math.min(1, p.attackT / Math.max(0.01, dur));
      const frame = this.heroAttackFrame(q);
      // Slight forward punch-in at the strike moment.
      const punch = 1 + Math.sin(Math.min(1, q * 1.6) * Math.PI) * 0.05;
      this.drawPixel(frame, cx + p.dir * 4, bottom + 2, PIXEL_SCALE.hero * punch, p.dir < 0, alpha);
      if (p.weapon === "katana" &&
          (this.combo()[p.attackStage]?.kind === "thrust" ||
            this.combo()[p.attackStage]?.kind === "iai") && q > 0.12 && q < 0.85) {
        // 素材版 has no thrust / 居合 frame: draw the straight blade +
        // speed lines over the pose (the dash particles sell 居合).
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, bottom - 46);
        ctx.scale(p.dir, 1);
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(160,220,255,0.85)";
        ctx.lineWidth = 3;
        for (const off of [-11, 0, 11]) {
          ctx.beginPath();
          ctx.moveTo(18, off);
          ctx.lineTo(88, off * 0.55);
          ctx.stroke();
        }
        ctx.strokeStyle = "#e8eef4";
        ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(104, -2); ctx.stroke();
        ctx.strokeStyle = "rgba(120,150,180,0.9)";
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(20, 2.4); ctx.lineTo(100, 0.4); ctx.stroke();
        ctx.restore();
      }
      // Sweep / leap / dive arcs over the pixel pose, sized to the
      // real hit bands (spear sweep tops out 104px above the head).
      const moveKind = this.combo()[p.attackStage]?.kind;
      const spearKind = this.combo()[p.attackStage]?.spearKind;
      const arcSpec = p.weapon === "spear" && spearKind === "spearSweep"
        ? { a0: -2.0, a1: 0.75, r: 104 + this.powerLevel * 22, color: "170,225,190" }
        : p.weapon === "katana" && moveKind === "rising"
          ? { a0: 0.95, a1: -2.85, r: 92, color: "160,220,255" }
          : p.weapon === "katana" && moveKind === "slam" && p.attackDive
            ? { a0: -2.95, a1: 0.95, r: 96, color: "160,220,255" }
            : null;
      if (arcSpec && q > 0.06 && q < 0.94) {
        const ease = 1 - Math.pow(1 - q, 2.2);
        const ang = arcSpec.a0 + (arcSpec.a1 - arcSpec.a0) * ease;
        const dirSign = Math.sign(arcSpec.a1 - arcSpec.a0);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, bottom - 60);
        ctx.scale(p.dir, 1);
        ctx.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, arcSpec.r + i * 12,
            ang - dirSign * 1.3 * (1 - i * 0.2), ang, dirSign < 0);
          ctx.strokeStyle = i === 0
            ? `rgba(255,255,255,${0.9 * (1 - q * 0.5)})`
            : `rgba(${arcSpec.color},${(0.5 - i * 0.15) * (1 - q * 0.5)})`;
          ctx.lineWidth = 8 - i * 2.4;
          ctx.stroke();
        }
        ctx.restore();
      }
      if (p.weapon === "spear" && spearKind === "spearRush" &&
          p.attackT <= SPEAR_RUSH.dashDur) {
        // 突進 spin over the pixel pose: three turns at the 124px
        // hit radius, same as the Canvas drawing.
        const ang = -1.2 + (p.attackT / SPEAR_RUSH.dashDur) *
          SPEAR_RUSH.spins * Math.PI * 2;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, bottom - 57);
        ctx.scale(p.dir, 1);
        ctx.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, SPEAR_RUSH.range - i * 15,
            ang - 2.4 * (1 - i * 0.22), ang, false);
          ctx.strokeStyle = i === 0
            ? "rgba(255,255,255,0.9)"
            : `rgba(170,225,190,${0.55 - i * 0.16})`;
          ctx.lineWidth = 8 - i * 2.4;
          ctx.stroke();
        }
        const ux = Math.cos(ang), uy = Math.sin(ang);
        ctx.strokeStyle = "#8a5f30";
        ctx.lineWidth = 4.8;
        ctx.beginPath();
        ctx.moveTo(-ux * 68, -uy * 68);
        ctx.lineTo(ux * 98, uy * 98);
        ctx.stroke();
        ctx.fillStyle = "#e8eef4";
        ctx.beginPath();
        ctx.moveTo(ux * SPEAR_RUSH.range, uy * SPEAR_RUSH.range);
        ctx.lineTo(ux * 98 - uy * 4.6, uy * 98 + ux * 4.6);
        ctx.lineTo(ux * 98 + uy * 4.6, uy * 98 - ux * 4.6);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (p.weapon === "gun" && q >= 0.34 && q < 0.62) {
        // Muzzle of the new gun frames: ~52px ahead of the anchor, ~42px
        // above the feet.
        const mx = cx + p.dir * 58;
        const my = bottom - 42;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "rgba(255,214,110,0.95)";
        ctx.beginPath(); ctx.arc(mx, my, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,250,230,0.98)";
        ctx.beginPath(); ctx.arc(mx, my, 7, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      return;
    }

    const tint = p.hurtT > 0.2 ? "rgba(255,80,60,0.45)" : undefined;
    // The 4 idle frames carry the breathing motion; no extra bob.
    this.drawPixel(this.heroFrame(), cx, bottom + 2, PIXEL_SCALE.hero, p.dir < 0, alpha, tint);
    if (p.weapon !== "katana" && !p.dead) this.drawWeaponOverlay(cx, p.y, p.dir, alpha);
  }

  /** Sprite-mode weapon overlay (spear / gun / bomb drawn over the sprite). */
  private drawWeaponOverlay(cx: number, topY: number, dir: 1 | -1, alpha: number) {
    const p = this.p;
    const ctx = this.ctx;
    const attacking = p.attackStage >= 0;
    const q = attacking
      ? Math.min(1, p.attackT / Math.max(0.01, this.combo()[p.attackStage]?.dur ?? 0.4))
      : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, topY + 34);
    ctx.scale(dir, 1);
    ctx.lineCap = "round";
    if (p.weapon === "spear") {
      let ang = -0.5;
      let ext = 0;
      const spearKind = attacking
        ? this.combo()[p.attackStage]?.spearKind : undefined;
      if (attacking && spearKind === "spearThrust") { ang = -0.04; ext = Math.sin(q * Math.PI) * 46; }
      else if (attacking && spearKind === "spearRush")
        ang = -1.2 + Math.min(1, p.attackT / SPEAR_RUSH.dashDur) *
          SPEAR_RUSH.spins * Math.PI * 2;
      else if (attacking) ang = -2.0 + 2.75 * (1 - Math.pow(1 - q, 2.2));
      const butt: [number, number] = [-38 + ext * 0.4, 14];
      const tipBase: [number, number] = [
        16 + Math.cos(ang) * 96 + ext, Math.sin(ang) * 96,
      ];
      ctx.strokeStyle = "#8a5f30";
      ctx.lineWidth = 4.8;
      ctx.beginPath(); ctx.moveTo(butt[0], butt[1]); ctx.lineTo(tipBase[0], tipBase[1]); ctx.stroke();
      ctx.fillStyle = "#e8eef4";
      ctx.beginPath();
      ctx.moveTo(tipBase[0] + Math.cos(ang) * 24, tipBase[1] + Math.sin(ang) * 24);
      ctx.lineTo(tipBase[0] - Math.sin(ang) * 4.6, tipBase[1] + Math.cos(ang) * 4.6);
      ctx.lineTo(tipBase[0] + Math.sin(ang) * 4.6, tipBase[1] - Math.cos(ang) * 4.6);
      ctx.closePath(); ctx.fill();
    } else if (p.weapon === "gun") {
      const recoil = attacking && q > 0.36 ? Math.max(0, 1 - (q - 0.36) * 2.2) * 11 : 0;
      const ang = attacking ? 0 : -0.34;
      const ox = 6 - recoil, oy = 4;
      const along = (d: number, side = 0): [number, number] => [
        ox + Math.cos(ang) * d - Math.sin(ang) * side,
        oy + Math.sin(ang) * d + Math.cos(ang) * side,
      ];
      ctx.strokeStyle = "#7d5527"; ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(along(-19, 4)[0], along(-19, 4)[1]);
      ctx.lineTo(along(15, 2)[0], along(15, 2)[1]);
      ctx.stroke();
      ctx.strokeStyle = "#3c3f45"; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(along(5)[0], along(5)[1]);
      ctx.lineTo(along(58)[0], along(58)[1]);
      ctx.stroke();
      if (attacking && q >= 0.34 && q < 0.62) {
        const m = along(64);
        ctx.fillStyle = "rgba(255,214,110,0.95)";
        ctx.beginPath(); ctx.arc(m[0], m[1], 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,250,230,0.98)";
        ctx.beginPath(); ctx.arc(m[0], m[1], 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (p.weapon === "bomb") {
      if (!attacking || q < 0.45) {
        const ang = attacking ? -2.5 + 2.6 * (1 - Math.pow(1 - q, 2.2)) : 0.5;
        const bx = Math.cos(ang) * 26 + 6;
        const by = Math.sin(ang) * 26;
        // Held bomb grows with the power level (r 10.5 -> 14.9 at Lv3).
        const s = bombVisualScaleFor(this.powerLevel);
        ctx.fillStyle = "#2c2f34";
        ctx.beginPath(); ctx.arc(bx, by, 10.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = OUTLINE_DARK; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.ellipse(bx - 3.4 * s, by - 3.8 * s, 3 * s, 2.2 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c9b083"; ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(bx, by - 10 * s);
        ctx.quadraticCurveTo(bx + 5 * s, by - 16 * s, bx + 9 * s, by - 14 * s);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPProjectiles(viewL: number, viewR: number) {
    const ctx = this.ctx;
    for (const pr of this.pProjectiles) {
      if (pr.x < viewL || pr.x > viewR) continue;
      ctx.save();
      ctx.translate(pr.x, pr.y);
      if (pr.kind === "bullet") {
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.rotate(ang);
        const grad = ctx.createLinearGradient(-48, 0, 5, 0);
        grad.addColorStop(0, "rgba(255,215,94,0)");
        grad.addColorStop(1, "rgba(255,215,94,0.9)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(-48, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = "#3c3f45";
        ctx.beginPath(); ctx.arc(0, 0, PROJECTILE_SIZE.bulletRadius, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.beginPath(); ctx.arc(-1.5, -1.8, 1.9, 0, Math.PI * 2); ctx.fill();
      } else if (pr.kind === "wave") {
        // Sword wave: a bright crescent standing on the floor, leaning
        // into its travel, fading as it nears the end of its range.
        const fade = 1 - (pr.travelled ?? 0) / SWORD_WAVE.range;
        ctx.scale(pr.dir, 1);
        ctx.lineCap = "round";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(-6 - i * 9, 2, 30 - i * 5, -1.25, 1.05, false);
          ctx.strokeStyle = i === 0
            ? `rgba(255,255,255,${0.95 * fade})`
            : `rgba(140,210,255,${(0.65 - i * 0.2) * fade})`;
          ctx.lineWidth = 7 - i * 1.8;
          ctx.stroke();
        }
        ctx.fillStyle = `rgba(220,245,255,${0.5 * fade})`;
        ctx.beginPath();
        ctx.ellipse(2, 20, 20, 5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Lit bomb with a sputtering fuse + spark trail. Drawn radius
        // grows with the power level it was thrown at (11 -> 15.6px).
        // A lingering core (second blast pending) glows through cracks.
        const s = pr.visualScale ?? 1;
        ctx.fillStyle = pr.lingering ? "#4a2c20" : "#2c2f34";
        ctx.beginPath(); ctx.arc(0, 0, 11 * s, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = OUTLINE_DARK; ctx.lineWidth = 2; ctx.stroke();
        if (pr.lingering) {
          const pulse = 0.6 + Math.sin(performance.now() / 45) * 0.4;
          ctx.strokeStyle = `rgba(255,${Math.round(140 + pulse * 80)},50,0.95)`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-7 * s, -5 * s); ctx.lineTo(-2 * s, 0); ctx.lineTo(-6 * s, 6 * s);
          ctx.moveTo(1 * s, -8 * s); ctx.lineTo(3 * s, -1 * s); ctx.lineTo(8 * s, 3 * s);
          ctx.stroke();
        }
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.ellipse(-3.6 * s, -4 * s, 3.2 * s, 2.3 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c9b083"; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -11 * s);
        ctx.quadraticCurveTo(5 * s, -17 * s, 10 * s, -15 * s);
        ctx.stroke();
        const spark = 0.6 + Math.sin(performance.now() / 28) * 0.4;
        ctx.fillStyle = `rgba(255,${Math.round(150 + spark * 70)},60,0.98)`;
        ctx.beginPath(); ctx.arc(11 * s, -15 * s, 3.6, 0, Math.PI * 2); ctx.fill();
        if (Math.random() < 0.7) {
          this.particles.push({
            x: pr.x + 10 * s, y: pr.y - 15 * s,
            vx: (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 50,
            life: 0, maxLife: 0.32, color: "#f5a623", size: 2.6, grav: 120,
          });
        }
      }
      ctx.restore();
    }
  }

  private drawBoss(b: Boss) {
    const ctx = this.ctx;
    const cx = b.x + b.w / 2;
    const bottom = b.y + b.h;
    // Hanzo chain-sickle telegraph: dashed aim line while whirling.
    if (b.kind === "hanzo" && b.state === "chainWindup") {
      const now = performance.now() / 1000;
      const locked = b.t <= 0.15;
      ctx.save();
      ctx.strokeStyle = locked
        ? `rgba(230,40,30,${0.8 + Math.sin(now * 26) * 0.2})`
        : "rgba(230,90,60,0.45)";
      ctx.lineWidth = locked ? 2.6 : 1.8;
      ctx.setLineDash([8, 7]);
      ctx.beginPath();
      ctx.moveTo(cx + b.dir * 26, b.y + 30);
      ctx.lineTo(
        cx + b.dir * 26 + Math.cos(b.aimAngle) * 480,
        b.y + 30 + Math.sin(b.aimAngle) * 480,
      );
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Chain + sickle in flight (world-space entity).
    if (this.chain) {
      const ch = this.chain;
      const hx = cx + b.dir * 26;
      const hy = b.y + 30;
      ctx.save();
      ctx.strokeStyle = "rgba(154,164,178,0.95)";
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      const sag = Math.min(46, Math.hypot(ch.x - hx, ch.y - hy) * 0.12);
      ctx.quadraticCurveTo((hx + ch.x) / 2, (hy + ch.y) / 2 + sag, ch.x, ch.y);
      ctx.stroke();
      ctx.setLineDash([]);
      // Sickle blade at the chain end
      const ang = Math.atan2(ch.vy, ch.vx);
      ctx.translate(ch.x, ch.y);
      ctx.rotate(ch.state === "extend" ? ang : ang + Math.PI);
      ctx.strokeStyle = "#5d4023";
      ctx.lineWidth = 4.4;
      ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-14, 6); ctx.lineTo(2, -2); ctx.stroke();
      ctx.strokeStyle = "#dfe7ee";
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(2, -2);
      ctx.quadraticCurveTo(22, -14, 34, 2);
      ctx.stroke();
      ctx.restore();
    }
    // Dash telegraph: red line along the charge path
    if (b.state === "dashWindup") {
      const now = performance.now() / 1000;
      ctx.save();
      ctx.strokeStyle = `rgba(230,40,30,${0.6 + Math.sin(now * 24) * 0.3})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(cx + b.dir * 40, b.y + 52);
      ctx.lineTo(cx + b.dir * 640, b.y + 52);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    if (this.graphicsMode === "canvas") {
      if (b.kind === "hanzo") {
        drawHanzoCanvas(ctx, {
          cx, bottom, dir: b.dir, state: b.state, stateT: b.t,
          animT: b.animT, vx: b.vx, flash: b.flash > 0,
          phase2: b.phase2, time: performance.now() / 1000,
          attackStep: b.attackStep,
        });
      } else {
        drawBossCanvas(ctx, {
          cx, bottom, dir: b.dir, state: b.state, stateT: b.t,
          animT: b.animT, vx: b.vx, flash: b.flash > 0,
          phase2: b.phase2, time: performance.now() / 1000,
          attackStep: b.attackStep,
        });
      }
    } else {
      this.drawBossSprite(b, cx, bottom);
    }
    if (b.state === "windup" || b.state === "dashWindup" || b.state === "rainWindup" ||
        b.state === "chainWindup" || b.state === "fireWindup" || b.state === "leapWindup") {
      ctx.fillStyle = "#c0392b";
      ctx.font = "bold 30px sans-serif";
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 5;
      ctx.strokeText("!", cx, b.y - 26);
      ctx.fillText("!", cx, b.y - 26);
    }
  }

  /**
   * 素材版 boss: pixel frame per attack pattern from the template sheet.
   * Hanzo chain/fire keep the previous sheet's frames (the redraw turned
   * those rows into an armoured figure); the daimyo's stun likewise keeps
   * the previous recoiling pose. Death: daimyo uses the lying frame,
   * Hanzo topples with the stun frame.
   */
  private drawBossSprite(b: Boss, cx: number, bottom: number) {
    const ctx = this.ctx;
    const hanzo = b.kind === "hanzo";
    const scale = hanzo ? PIXEL_SCALE.hanzo : PIXEL_SCALE.daimyo;
    const cycle = (frames: string[], fps: number) =>
      frames[Math.floor(b.animT * fps) % frames.length] ?? frames[0] ?? "daimyoIdle";
    let frame: string;
    if (hanzo) {
      switch (b.state) {
        case "leap":
          // Rising tucked, then kunai scatter phases while falling.
          frame = b.vy < -80 ? "hanzoLeap1"
            : cycle(["hanzoKunai1", "hanzoKunai2"], 5);
          break;
        case "leapWindup": frame = "hanzoLeapWindup"; break;
        case "chainWindup": case "chain": frame = "hanzoChain"; break;
        case "fireWindup": case "rainWindup": frame = "hanzoFire"; break;
        case "windup": frame = "hanzoLeapWindup"; break;
        case "strike": frame = "hanzoKunai0"; break;
        case "stun": case "dead": frame = "hanzoStun"; break;
        case "chase":
          frame = Math.abs(b.vx) > 24
            ? cycle(["hanzoMove0", "hanzoMove1", "hanzoMove2", "hanzoMove3"], 7)
            : "hanzoIdle";
          break;
        default: frame = !b.grounded ? "hanzoLeap1" : "hanzoIdle";
      }
    } else {
      switch (b.state) {
        case "intro":
          frame = cycle(["daimyoAura0", "daimyoAura1", "daimyoAura2"], 4);
          break;
        case "windup": frame = "daimyoWindup"; break;
        case "strike":
          frame = ["daimyoSlash0", "daimyoSlash1", "daimyoSlash2"][b.attackStep % 3]
            ?? "daimyoSlash0";
          break;
        case "dashWindup": frame = "daimyoDashWindup"; break;
        case "dash": frame = "daimyoDash"; break;
        case "rainWindup":
          frame = cycle(["daimyoAura0", "daimyoAura1", "daimyoAura2"], 5);
          break;
        case "summon": frame = "daimyoSummon"; break;
        case "stun": frame = "daimyoHurt"; break;
        case "dead": frame = "daimyoDead"; break;
        case "chase":
          frame = Math.abs(b.vx) > 130 ? "daimyoDash"
            : Math.abs(b.vx) > 24
              ? cycle(["daimyoMove0", "daimyoMove1", "daimyoMove2", "daimyoMove3"], 6)
              : "daimyoIdle";
          break;
        default: frame = "daimyoIdle";
      }
    }
    const windupShake = b.state.endsWith("Windup") ? (Math.random() - 0.5) * 3.4 : 0;
    const tint = b.flash > 0 ? "rgba(255,255,255,0.85)"
      : b.state.endsWith("Windup") ? "rgba(255,90,60,0.28)"
      : b.phase2 ? "rgba(220,60,40,0.16)" : undefined;
    if (b.state === "dead") {
      const alpha = Math.max(0, 1 - b.t / 1.4);
      if (alpha <= 0) return;
      if (!hanzo) {
        this.drawPixel(frame, cx, bottom, scale, b.dir < 0, alpha,
          "rgba(120,30,30,0.4)");
        return;
      }
      ctx.save();
      ctx.translate(cx, bottom);
      ctx.rotate(1.42 * Math.min(1, b.t * 1.6) ** 2 * (b.dir > 0 ? 1 : -1));
      ctx.translate(-cx, -bottom);
      this.drawPixel(frame, cx, bottom, scale, b.dir < 0, alpha,
        "rgba(120,30,30,0.45)");
      ctx.restore();
      return;
    }
    // Idle/chase breathing bob so the stance frames stay alive.
    const bob = (b.state === "idle" || b.state === "intro" || b.state === "chase") && b.grounded
      ? Math.sin(b.animT * 2.6) * 1.6 : 0;
    this.drawPixel(frame, cx + windupShake, bottom + bob, scale, b.dir < 0, 1, tint);
  }

  /** Boss HP bar + intro name banner (screen space). */
  private drawBossHud() {
    const b = this.boss;
    if (!b || !this.bossTriggered) return;
    const ctx = this.ctx;
    if (b.state === "intro") {
      const k = 1 - Math.max(0, b.t) / 1.9;
      const alpha = Math.min(1, k * 3) * Math.min(1, Math.max(0, b.t) / 0.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "rgba(20,16,28,0.72)";
      ctx.fillRect(0, VIEW_H * 0.3, VIEW_W, 108);
      ctx.fillStyle = "#d4a017";
      ctx.fillRect(0, VIEW_H * 0.3, VIEW_W, 3);
      ctx.fillRect(0, VIEW_H * 0.3 + 105, VIEW_W, 3);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f5efe0";
      ctx.font = "bold 21px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
      ctx.fillText(this.level.boss?.intro ?? "決戦", VIEW_W / 2, VIEW_H * 0.3 + 38);
      ctx.font = "bold 44px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
      ctx.fillStyle = "#ffb3a0";
      ctx.fillText(b.name, VIEW_W / 2, VIEW_H * 0.3 + 86);
      ctx.restore();
    }
    if (b.state === "dead") return;
    const w = Math.min(560, VIEW_W - 120);
    const x = (VIEW_W - w) / 2;
    const y = 16;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 19px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
    ctx.strokeStyle = "rgba(20,16,28,0.85)";
    ctx.lineWidth = 4;
    ctx.strokeText(b.name, VIEW_W / 2, y + 2);
    ctx.fillStyle = "#f5efe0";
    ctx.fillText(b.name, VIEW_W / 2, y + 2);
    ctx.fillStyle = "rgba(20,16,28,0.78)";
    ctx.fillRect(x - 3, y + 9, w + 6, 17);
    ctx.strokeStyle = "#d4a017";
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 3, y + 9, w + 6, 17);
    const frac = Math.max(0, b.hp / b.maxHp);
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, b.phase2 ? "#e67e22" : "#c0392b");
    grad.addColorStop(1, b.phase2 ? "#f5a623" : "#e74c3c");
    ctx.fillStyle = grad;
    ctx.fillRect(x, y + 12, w * frac, 11);
    // Phase-2 threshold tick
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillRect(x + w / 2 - 1, y + 10, 2, 15);
    ctx.restore();
  }
}
