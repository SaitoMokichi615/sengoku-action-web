// Sengoku 2D side-scrolling action — prototype stage engine.
// Fixed-timestep physics, tile/AABB collision, katana 3-stage combo,
// ashigaru AI. Enemy kinds and weapons are registries so future additions
// (spear/gun/bomb, ninja, boss...) slot in without restructuring.
import { HERO_SPRITES, SPRITES, type SpriteRect } from "./sprites";
// Standalone edition: sprite atlases are plain files under
// assets/media/ next to index.html (not bundled). If atlas.png has not
// been uploaded yet, sprite mode falls back to the Canvas drawing so
// the game is fully playable either way.
const atlasUrl = "assets/media/atlas.png";
const heroAtlasUrl = "assets/media/hero-atlas.png";
import {
  drawBarrelCanvas, drawBossCanvas, drawCanvasBackground, drawCastle,
  drawCrateCanvas, drawDecorCanvas, drawDynPlatformCanvas, drawEnemyCanvas,
  drawGoalGateCanvas, drawGroundCanvas, drawHanzoCanvas, drawKiteNinjaCanvas,
  drawPlatformCanvas, drawPlayerCanvas, drawRoofCanvas, drawSpikesCanvas,
  drawTatamiCanvas, drawWallCanvas, drawWaterCanvas, drawWoodFloorCanvas,
} from "./canvasArt";
import {
  GROUND_Y, TILE, VIEW_H, VIEW_W, presetStage,
  type DynPlatformDef, type EnemyKind, type Solid, type StageDef,
} from "./stages";

export { VIEW_H, VIEW_W };
export type { EnemyKind, StageDef };

// Graphics modes share all logic; only the drawing layer differs.
// A future generated-asset mode can slot in as a third value here.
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
  boss: { name: string; hp: number; maxHp: number } | null;
  /** Gate goal (karakuri): true while the gate is still barred shut. */
  gateLocked: boolean;
  /** Enemies still alive (including the boss); the gate opens at 0. */
  remainingEnemies: number;
}

// --- Weapon registry -------------------------------------------------------
// katana: 3-stage combo. spear: thrust → sweep (long reach, slower).
// gun: aim → fire → recoil, 1.6s reload, dmg 4. bomb: lobbed AoE, dmg 5,
// 2.2s cooldown, no self-damage. Ammo is unlimited; reload/cooldown balance.
export interface WeaponStage {
  dur: number; hitAt: number; range: number; dmg: number; knock: number; lunge: number;
}
export const WEAPONS: Record<WeaponKind, { name: string; combo: WeaponStage[] }> = {
  katana: {
    name: "刀",
    combo: [
      { dur: 0.3, hitAt: 0.08, range: 84, dmg: 1, knock: 190, lunge: 60 },
      { dur: 0.3, hitAt: 0.08, range: 88, dmg: 1, knock: 230, lunge: 80 },
      { dur: 0.44, hitAt: 0.12, range: 98, dmg: 2, knock: 460, lunge: 170 },
    ],
  },
  spear: {
    name: "槍",
    // 1段目 突き（リーチ150）→ 2段目 薙ぎ払い（広範囲・吹き飛ばし）
    combo: [
      { dur: 0.42, hitAt: 0.15, range: 152, dmg: 2, knock: 270, lunge: 95 },
      { dur: 0.5, hitAt: 0.17, range: 132, dmg: 2, knock: 440, lunge: 70 },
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
export const GUN_RELOAD = 1.6;
export const BOMB_COOLDOWN = 2.2;
export const BOMB_RADIUS = 118;

interface EnemySpec {
  name: string; hp: number; speed: number; chaseSpeed: number; sight: number;
  /** Distance at which the enemy starts its attack windup. */
  attackRange: number;
  /** Ranged kinds retreat when the player gets closer than this. */
  minRange: number;
  windup: number; recover: number; dmg: number; h: number;
  behavior: "melee" | "spear" | "bow" | "gun" | "ninja" | "kite";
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
}

interface Projectile {
  kind: "arrow" | "bullet" | "shuriken" | "kunai" | "fire";
  x: number; y: number; vx: number; vy: number;
  life: number;
  rot: number;
  /** >0 once stuck in terrain; counts down to despawn. */
  stuckT: number;
}

interface PProjectile {
  kind: "bullet" | "bomb";
  x: number; y: number; vx: number; vy: number;
  life: number; fuse: number; dir: 1 | -1;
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
  t: number; // moving: phase time; falling: state timer
  state: "idle" | "shaking" | "falling" | "gone" | "ghost";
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

const ANIM: Record<string, { frames: string[]; fps: number }> = {
  idle: { frames: ["idle0", "idle1", "idle2", "idle3", "idle4"], fps: 5 },
  walk: { frames: ["walk0", "walk1", "walk2", "walk3", "walk4"], fps: 9 },
  run: { frames: ["run0", "run1", "run2", "run3", "run4"], fps: 13 },
  skid: { frames: ["skid0", "skid1", "skid2", "skid3", "skid4"], fps: 14 },
  jump: { frames: ["jump0", "jump1", "jump2", "jump3", "jump4"], fps: 10 },
  fall: { frames: ["fall0", "fall1", "fall2", "fall3"], fps: 8 },
  turn: { frames: ["turn0", "turn1", "turn2", "turn3", "turn4"], fps: 16 },
  hurt: { frames: ["hurt0", "hurt1", "hurt2"], fps: 10 },
  down: { frames: ["hurt2", "hurt3", "hurt4"], fps: 6 },
};

export class Game {
  phase: GamePhase = "title";
  paused = false;
  graphicsMode: GraphicsMode = "canvas";
  onHud: ((h: HudState) => void) | null = null;
  onClear: ((timeMs: number, kills: number) => void) | null = null;
  onGameOver: ((kills: number) => void) | null = null;

  private ctx: CanvasRenderingContext2D;
  private atlas = new Image();
  private atlasReady = false;
  // Sprite-mode player frames from the new hero motion sheet.
  private heroAtlas = new Image();
  private heroReady = false;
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

  // player
  private p = {
    x: 120, y: GROUND_Y - 76, vx: 0, vy: 0, w: 34, h: 76,
    dir: 1 as 1 | -1, hp: 5, maxHp: 5,
    grounded: false, coyote: 0, anim: "idle", animT: 0,
    // Walk/run cycle phase in frames; speed-linked, kept across walk<->run.
    stride: 0,
    attackStage: -1, attackT: 0, attackHitDone: false,
    weapon: "katana" as WeaponKind, gunCd: 0, bombCd: 0,
    invincible: 0, hurtT: 0, skidT: 0, turnT: 0, landT: 0,
    dead: false, deadT: 0, lastGroundX: 120, lastGroundY: GROUND_Y - 76,
  };
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pProjectiles: PProjectile[] = [];
  private boss: Boss | null = null;
  private rainZones: RainZone[] = [];
  private gateSolids: Solid[] = [];
  private dynPlatforms: DynPlatform[] = [];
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
    this.atlas.src = atlasUrl;
    this.atlas.onload = () => { this.atlasReady = true; };
    this.heroAtlas.src = heroAtlasUrl;
    this.heroAtlas.onload = () => { this.heroReady = true; };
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
    this.bossTriggered = false;
    this.shake = 0;
    this.p.gunCd = 0;
    this.p.bombCd = 0;
    this.p.attackStage = -1;
    Object.assign(this.p, {
      x: this.level.startX, y: this.level.startBottom - 76, vx: 0, vy: 0,
      dir: 1, hp: this.p.maxHp,
      grounded: false, coyote: 0, anim: "idle", animT: 0, stride: 0,
      attackStage: -1, attackT: 0, invincible: 0, hurtT: 0, skidT: 0,
      turnT: 0, landT: 0, dead: false, deadT: 0,
      lastGroundX: this.level.startX, lastGroundY: this.level.startBottom - 76,
    });
    this.enemies = this.level.spawns.map((s) => {
      const spec = ENEMY_TYPES[s.kind];
      const kite = s.kind === "kite";
      return {
        kind: s.kind,
        // Kite ninja spawn top is the hanging body's top, not the floor.
        x: s.x, y: kite ? s.top : s.top - spec.h, vx: 0, vy: 0,
        w: kite ? 36 : 32, h: spec.h, hp: spec.hp, maxHp: spec.hp,
        dir: -1 as const, homeX: s.x + (kite ? 18 : 16),
        state: "patrol" as const, t: Math.random() * 2, flash: 0,
        animT: Math.random() * 2, struck: false, grounded: false,
        cooldown: 1.1 + Math.random() * 0.9, leapCd: 0, aimAngle: Math.PI,
        retreating: false, turnCd: 0,
        homeY: s.top, chargeT: 0,
      };
    });
    const bs = this.level.boss;
    const hanzo = bs?.kind === "hanzo";
    this.boss = bs ? {
      kind: hanzo ? "hanzo" : "daimyo",
      name: bs.name,
      x: bs.x, y: bs.top - (hanzo ? 92 : 116), vx: 0, vy: 0,
      w: hanzo ? 40 : 46, h: hanzo ? 92 : 116,
      hp: hanzo ? 52 : 64, maxHp: hanzo ? 52 : 64, dir: -1,
      state: "idle", t: 0, flash: 0, animT: 0, grounded: false,
      attackStep: 0, comboLeft: 0, struck: false, poise: 0,
      phase2: false, summonsDone: 0, pattern: 0, dashFromX: bs.x, introT: 0,
      aimAngle: Math.PI, leapThrown: false,
    } : null;
    this.totalEnemies = this.enemies.length + (this.boss ? 1 : 0);
    this.emitHud();
  }

  setGraphicsMode(mode: GraphicsMode) { this.graphicsMode = mode; }

  beginPlay() {
    this.reset();
    this.phase = "playing";
    this.paused = false;
  }

  // --- input from keyboard / touch ---------------------------------------
  setMove(dir: number) { this.moveDir = dir; }
  pressJump() { this.jumpBuffer = 0.12; this.jumpHeld = true; }
  releaseJump() { this.jumpHeld = false; }
  pressAttack() { this.attackBuffer = 0.18; }

  /** Instant weapon switch (ground or air); cancels any swing in progress. */
  setWeapon(weapon: WeaponKind) {
    if (this.p.weapon === weapon || this.p.dead) return;
    this.p.weapon = weapon;
    this.p.attackStage = -1;
    this.p.attackT = 0;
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

  private emitHud() {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    this.onHud?.({
      hp: Math.max(0, this.p.hp), maxHp: this.p.maxHp,
      kills: this.kills, totalEnemies: this.totalEnemies,
      timeMs: this.timeMs,
      combo: this.p.attackStage >= 0 ? this.p.attackStage + 1 : 0,
      weapon: this.p.weapon,
      cooldownReady: {
        katana: 1,
        spear: 1,
        gun: clamp01(1 - Math.max(0, this.p.gunCd) / GUN_RELOAD),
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
    const dyn = this.dynPlatforms
      .filter((d) => d.state === "idle" || d.state === "shaking")
      .map((d) => d.solid);
    const gate: Solid[] = this.level.goalKind === "gate" && this.goalOpenT < 0.6
      ? [{
          x: this.level.goalX - 12, y: this.level.goalY - 196, w: 24, h: 196,
          kind: "stone", cap: false,
        }]
      : [];
    if (!dyn.length && !gate.length && !this.gateSolids.length) return this.level.solids;
    return this.level.solids.concat(this.gateSolids, dyn, gate);
  }

  private collide(e: { x: number; y: number; w: number; h: number; vx: number; vy: number }, dt: number) {
    let grounded = false;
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
      if (e.x < s.x + s.w && e.x + e.w > s.x && e.y < s.y + s.h && e.y + e.h > s.y) {
        if (e.vx > 0 && prevX + e.w <= s.x + 1) { e.x = s.x - e.w; e.vx = 0; }
        else if (e.vx < 0 && prevX >= s.x + s.w - 1) { e.x = s.x + s.w; e.vx = 0; }
      }
    }
    // Y axis
    const prevBottom = e.y + e.h;
    const prevTop = e.y;
    e.y += e.vy * dt;
    for (const s of this.solids()) {
      if (!(e.x < s.x + s.w && e.x + e.w > s.x && e.y < s.y + s.h && e.y + e.h > s.y)) continue;
      if (s.oneWay) {
        if (e.vy >= 0 && prevBottom <= s.y + 8) {
          e.y = s.y - e.h; e.vy = 0; grounded = true;
        }
        continue;
      }
      if (e.vy >= 0 && prevBottom <= s.y + Math.max(10, e.vy * dt + 2)) {
        e.y = s.y - e.h; e.vy = 0; grounded = true;
      } else if (e.vy < 0 && prevTop >= s.y + s.h - Math.max(10, -e.vy * dt + 2)) {
        // Genuine underside hit (head was below the solid last step).
        // Without the prevTop guard, jumping while embedded in a tall
        // floor segment would drop the entity to the segment's bottom.
        e.y = s.y + s.h; e.vy = 0;
      } else if (prevBottom <= s.y + 14) {
        // Shallow embed in the top surface (platform carry / step-up):
        // rest back on top instead of sinking or being ejected.
        e.y = s.y - e.h;
        if (e.vy > 0) e.vy = 0;
        grounded = true;
      }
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
    p.gunCd = Math.max(0, p.gunCd - dt);
    p.bombCd = Math.max(0, p.bombCd - dt);
    this.noticeT = Math.max(0, this.noticeT - dt);
    p.invincible = Math.max(0, p.invincible - dt);
    this.gateNoticeT = Math.max(0, this.gateNoticeT - dt);
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.landT = Math.max(0, p.landT - dt);
    this.shake = Math.max(0, this.shake - dt * 26);

    if (p.dead) {
      p.deadT += dt;
      p.vy = Math.min(950, p.vy + GRAVITY * dt);
      p.vx *= 0.9;
      p.grounded = this.collide(p, dt);
      if (p.deadT > 1.5 && this.phase === "playing") {
        this.phase = "gameover";
        this.onGameOver?.(this.kills);
      }
      this.updateFx(dt);
      return;
    }

    // Dynamic platforms move first and carry whoever stands on them.
    this.updatePlatforms(dt);

    const attacking = p.attackStage >= 0;
    const maxSpeed = 345;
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

    // Horizontal movement
    if (attacking && p.grounded) {
      p.vx *= Math.pow(0.0015, dt); // plant feet while slashing
    } else if (this.moveDir !== 0) {
      p.vx += this.moveDir * accel * dt;
      p.vx = Math.max(-maxSpeed, Math.min(maxSpeed, p.vx));
    } else if (p.grounded) {
      const dec = 2400 * dt;
      p.vx = Math.abs(p.vx) <= dec ? 0 : p.vx - Math.sign(p.vx) * dec;
    } else {
      p.vx *= Math.pow(0.35, dt);
    }

    // Jump (coyote + buffer + variable height)
    p.coyote = p.grounded ? 0.09 : Math.max(0, p.coyote - dt);
    if (this.jumpBuffer > 0 && (p.grounded || p.coyote > 0) && p.hurtT <= 0) {
      p.vy = -800;
      p.grounded = false;
      p.coyote = 0;
      this.jumpBuffer = 0;
      this.sfx.jump();
      this.burst(p.x + p.w / 2, p.y + p.h, "#e8e0c8", 5, 90);
    }
    if (!this.jumpHeld && p.vy < -300) p.vy = -300; // variable jump height
    p.vy = Math.min(980, p.vy + GRAVITY * dt * (p.vy > 0 ? 1.18 : 1));

    const wasGrounded = p.grounded;
    const fallSpeed = p.vy;
    p.grounded = this.collide(p, dt);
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
    this.updateRain(dt);
    this.updateFx(dt);

    // Camera with lookahead
    const target = p.x + p.w / 2 - VIEW_W / 2 + p.dir * 70;
    this.camX += (target - this.camX) * Math.min(1, dt * 7);
    this.camX = Math.max(0, Math.min(Math.max(0, this.level.worldW - VIEW_W), this.camX));

    // Goal
    if (this.level.goalKind === "gate") {
      this.updateGateGoal(dt);
    } else if (p.x + p.w >= this.level.goalX && this.phase === "playing" &&
        (!this.boss || this.boss.state === "dead") &&
        p.y + p.h > this.level.goalY - 150 && p.y < this.level.goalY + 24) {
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
      if (d.state !== "idle" && d.state !== "shaking") continue;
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
        // falling -> gone -> ghost (about to return) -> idle.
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
            if (d.y > VIEW_H + 70) { d.state = "gone"; d.t = 2.4; }
            break;
          case "gone":
            d.t -= dt;
            if (d.t <= 0) { d.state = "ghost"; d.t = 0.55; d.x = d.def.x; d.y = d.def.y; }
            break;
          case "ghost": {
            d.t -= dt;
            // Don't materialise inside the player; wait until clear.
            const blocked = p.x + p.w > d.x && p.x < d.x + d.def.w &&
              p.y + p.h > d.y - 4 && p.y < d.y + 20;
            if (d.t <= 0 && !blocked) {
              d.state = "idle";
              d.vy = 0;
              this.burst(d.x + d.def.w / 2, d.y + 6, "#ffe9a8", 8, 110);
            }
            break;
          }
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
      if (d.dx !== 0 && this.level.solids.some((sol) => !sol.oneWay &&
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
        if (d.dy < 0 && this.level.solids.some((sol) => !sol.oneWay &&
            e.x < sol.x + sol.w && e.x + e.w > sol.x &&
            e.y < sol.y + sol.h && e.y + e.h > sol.y)) {
          e.y = oldY;
        }
        // Floor guard: carrying down must never sink the rider into a
        // static floor the platform descends into (custom-stage lifts
        // can dip below floor level). Rest the rider on that floor and
        // let the platform continue down without them.
        if (d.dy > 0) {
          for (const sol of this.level.solids) {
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
    let expanded = !plat;
    while (expanded) {
      expanded = false;
      for (const s of this.solids()) {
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
      left, right, plat, t: 0, life: 2.8,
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
        if (f.plat.state === "falling" || f.plat.state === "gone" || f.plat.state === "ghost") {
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
      if (!p.dead && p.x + p.w > f.x - f.spreadL && p.x < f.x + f.spreadR &&
          p.y + p.h > f.y - 36 && p.y < f.y + 8) {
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
          b.t = b.phase2 ? 0.5 : 0.68;
        }
        return;
      }
      ch.x += (dx / dist) * speed * dt;
      ch.y += (dy / dist) * speed * dt;
    }
  }

  private updateAttack(dt: number) {
    const p = this.p;
    const combo = WEAPONS[p.weapon].combo;
    if (p.attackStage < 0) {
      if (this.attackBuffer > 0 && p.hurtT <= 0) {
        // Gun reload / bomb cooldown gate (movement & switching stay free).
        if (p.weapon === "gun" && p.gunCd > 0) {
          this.attackBuffer = 0;
          this.notice("装填中…");
          return;
        }
        if (p.weapon === "bomb" && p.bombCd > 0) {
          this.attackBuffer = 0;
          this.notice("爆弾クールダウン中…");
          return;
        }
        this.attackBuffer = 0;
        this.startSwing(0);
      }
      return;
    }
    const stage = combo[p.attackStage];
    if (!stage) { p.attackStage = -1; return; }
    p.attackT += dt;
    // Blade weapons can cut arrows / shuriken out of the air through the
    // whole active part of the swing; gun and bomb cannot.
    if ((p.weapon === "katana" || p.weapon === "spear") &&
        p.attackT >= 0.03 && p.attackT <= stage.dur * 0.9) this.cutProjectiles();
    if (!p.attackHitDone && p.attackT >= stage.hitAt) {
      p.attackHitDone = true;
      if (p.weapon === "gun") this.firePlayerGun();
      else if (p.weapon === "bomb") this.throwPlayerBomb();
      else this.applySlashHit(p.attackStage);
    }
    if (p.attackT >= stage.dur) {
      const next = p.attackStage + 1;
      if (this.attackBuffer > 0 && next < combo.length) {
        this.attackBuffer = 0;
        this.startSwing(next);
      } else {
        p.attackStage = -1;
        p.attackT = 0;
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
    const spec = WEAPONS[p.weapon].combo[stage];
    if (!spec) return;
    p.attackStage = stage;
    p.attackT = 0;
    p.attackHitDone = false;
    if (p.grounded) p.vx = p.dir * spec.lunge;
    else p.vx += p.dir * spec.lunge * 0.35;
    if (p.weapon === "katana") this.sfx.slash(stage);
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
    } else if (e.kind === "kite") {
      // Kite ninja is knocked sideways but stays airborne (no stun fall).
      e.vx = dir * Math.min(knock, 200);
      e.vy = 0;
      e.chargeT = 0;
      e.cooldown = Math.max(e.cooldown, 0.9);
    } else {
      e.state = "stun";
      e.t = 0.28;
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
      this.emitHud();
      return;
    }
    if (!wasPhase2 && b.hp <= b.maxHp / 2) {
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
    const poiseLimit = b.kind === "hanzo" ? 12 : 14;
    if (b.poise >= poiseLimit && b.state !== "dash" && b.state !== "leap" &&
        b.state !== "intro") {
      b.poise = 0;
      b.state = "stun";
      b.t = b.kind === "hanzo" ? 1.15 : 1.25;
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
    const spec = WEAPONS[p.weapon].combo[stage];
    if (!spec) return;
    const finisher = p.weapon === "katana" && stage === 2;
    const sweep = p.weapon === "spear" && stage === 1;
    const cx = p.x + p.w / 2;
    const hitX0 = p.dir > 0 ? cx - 6 : cx - spec.range;
    const hitX1 = p.dir > 0 ? cx + spec.range : cx + 6;
    const yPad = sweep ? 46 : 26;
    let hitAny = false;
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      if (e.x + e.w < hitX0 || e.x > hitX1) continue;
      if (e.y + e.h < p.y - yPad || e.y > p.y + p.h + 10) continue;
      hitAny = true;
      this.damageEnemy(
        e, spec.dmg, p.dir, spec.knock, finisher || sweep ? -260 : -120,
        finisher ? "大斬り!" : sweep ? "薙ぎ払い!" : p.weapon === "spear" ? "突き!" : undefined,
      );
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle" &&
        b.x + b.w >= hitX0 && b.x <= hitX1 &&
        b.y + b.h >= p.y - yPad && b.y <= p.y + p.h + 16) {
      hitAny = true;
      this.damageBoss(spec.dmg, p.dir,
        finisher ? "大斬り!" : sweep ? "薙ぎ払い!" : p.weapon === "spear" ? "突き!" : undefined);
    }
    if (hitAny) {
      this.sfx.hit(finisher || sweep);
      if (finisher || sweep) this.shake = Math.max(this.shake, 5);
    }
  }

  private firePlayerGun() {
    const p = this.p;
    const sx = p.x + p.w / 2 + p.dir * 62;
    const sy = p.y + 24; // shoulder height: clears a single crate
    this.pProjectiles.push({
      kind: "bullet", x: sx, y: sy, vx: p.dir * 1080, vy: 0,
      life: 0, fuse: 0, dir: p.dir,
    });
    p.gunCd = GUN_RELOAD;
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
    this.pProjectiles.push({
      kind: "bomb", x: sx, y: sy,
      vx: p.dir * 440 + p.vx * 0.32, vy: -455,
      life: 0, fuse: 1.15, dir: p.dir,
    });
    p.bombCd = BOMB_COOLDOWN;
    this.sfx.bombThrow();
    this.emitHud();
  }

  private explodeBomb(x: number, y: number) {
    this.sfx.explosion();
    this.shake = Math.max(this.shake, 8);
    this.burst(x, y, "#f5a623", 34, 420);
    this.burst(x, y, "#e67e22", 24, 300);
    this.burst(x, y - 8, "rgba(90,84,78,0.9)", 18, 170);
    this.burst(x, y, "#ffd75e", 16, 520);
    this.texts.push({ x, y: y - 34, text: "爆発!", color: "#ffb35e", life: 0 });
    // AoE damage to every enemy (and the boss) in radius. No self-damage.
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      const dx = e.x + e.w / 2 - x;
      const dy = e.y + e.h / 2 - y;
      if (dx * dx + dy * dy <= BOMB_RADIUS * BOMB_RADIUS) {
        this.damageEnemy(e, 5, dx >= 0 ? 1 : -1, 520, -330, "爆発 5");
      }
    }
    const b = this.boss;
    if (b && b.state !== "dead" && b.state !== "idle") {
      const dx = b.x + b.w / 2 - x;
      const dy = b.y + b.h / 2 - y;
      if (dx * dx + dy * dy <= (BOMB_RADIUS + 26) * (BOMB_RADIUS + 26)) {
        this.damageBoss(5, dx >= 0 ? 1 : -1, "爆発 5");
      }
    }
  }

  private updatePProjectiles(dt: number) {
    for (const pr of this.pProjectiles) {
      pr.life += dt;
      if (pr.kind === "bomb") {
        pr.vy += 1150 * dt;
        pr.fuse -= dt;
      }
      const steps = pr.kind === "bullet" ? 5 : 2;
      let done = false;
      for (let i = 0; i < steps && !done; i++) {
        pr.x += (pr.vx * dt) / steps;
        pr.y += (pr.vy * dt) / steps;
        if (this.pointInSolid(pr.x, pr.y, pr.kind === "bomb")) {
          if (pr.kind === "bomb") this.explodeBomb(pr.x, pr.y - 6);
          else this.burst(pr.x, pr.y, "#ffd75e", 7, 170);
          done = true;
          break;
        }
        for (const e of this.enemies) {
          if (e.state === "dead") continue;
          if (pr.x > e.x - 3 && pr.x < e.x + e.w + 3 &&
              pr.y > e.y - 3 && pr.y < e.y + e.h + 3) {
            if (pr.kind === "bomb") this.explodeBomb(pr.x, pr.y);
            else {
              this.damageEnemy(e, 4, pr.dir, 340, -150, "鉄砲 4");
              this.sfx.hit(true);
            }
            done = true;
            break;
          }
        }
        if (done) break;
        const b = this.boss;
        if (b && b.state !== "dead" && b.state !== "idle" &&
            pr.x > b.x - 3 && pr.x < b.x + b.w + 3 &&
            pr.y > b.y - 3 && pr.y < b.y + b.h + 3) {
          if (pr.kind === "bomb") this.explodeBomb(pr.x, pr.y);
          else {
            this.damageBoss(4, pr.dir, "鉄砲 4");
            this.sfx.hit(true);
          }
          done = true;
        }
      }
      if (done) pr.life = 99;
      else if (pr.kind === "bomb" && pr.fuse <= 0) {
        this.explodeBomb(pr.x, pr.y);
        pr.life = 99;
      }
      if (pr.y > VIEW_H + 80 || pr.x < -80 || pr.x > this.level.worldW + 80) pr.life = 99;
    }
    this.pProjectiles = this.pProjectiles.filter((pr) => pr.life < 90 && pr.life < 6);
  }

  /** Katana / spear vs projectiles: arrows and shuriken cuttable; bullets not. */
  private cutProjectiles() {
    const p = this.p;
    const stage = WEAPONS[p.weapon].combo[p.attackStage];
    if (!stage) return;
    const cx = p.x + p.w / 2;
    const hitX0 = p.dir > 0 ? cx - 14 : cx - stage.range - 8;
    const hitX1 = p.dir > 0 ? cx + stage.range + 8 : cx + 14;
    for (const pr of this.projectiles) {
      if (pr.kind === "bullet" || pr.kind === "fire" || pr.stuckT > 0) continue;
      if (pr.x < hitX0 || pr.x > hitX1) continue;
      if (pr.y < p.y - 40 || pr.y > p.y + p.h + 14) continue;
      pr.life = 99;
      this.sfx.deflect();
      this.burst(pr.x, pr.y, "#ffe9a8", 10, 230);
      this.burst(pr.x, pr.y, "#bfe3ff", 6, 170);
      this.texts.push({ x: pr.x, y: pr.y - 16, text: "斬り落とし!", color: "#ffe9a8", life: 0 });
    }
    this.projectiles = this.projectiles.filter((pr) => pr.life < 90);
  }

  private pointInSolid(x: number, y: number, ignoreOneWay = false): boolean {
    return this.solids().some(
      (s) => !(ignoreOneWay && s.oneWay) &&
        x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h,
    );
  }

  private solidAt(x: number, y: number): Solid | undefined {
    return this.solids().find(
      (s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h,
    );
  }

  private updateProjectiles(dt: number) {
    const p = this.p;
    for (const pr of this.projectiles) {
      if (pr.stuckT > 0) { pr.stuckT -= dt; continue; }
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
        const hitSolid = this.solidAt(pr.x, pr.y);
        if (hitSolid) {
          if (pr.kind === "fire") {
            // Fire lands: ignite a flame patch that spreads sideways
            // along the floor it fell on.
            pr.life = 99;
            if (pr.vy > 0) this.igniteFlame(pr.x, hitSolid.y, hitSolid);
            else this.burst(pr.x, pr.y, "#f5a623", 12, 200);
          } else if (pr.kind === "arrow") {
            pr.stuckT = 1.6; // sticks into wood / earth, then fades
            pr.x -= pr.vx * 0.012;
            pr.y -= pr.vy * 0.012;
          } else {
            pr.life = 99;
            this.burst(pr.x, pr.y, pr.kind === "bullet" ? "#ffd75e" : "#cfd8e2", 6, 150);
          }
          break;
        }
        // Player hit (slightly forgiving box)
        if (!p.dead && pr.x > p.x + 5 && pr.x < p.x + p.w - 5 &&
            pr.y > p.y + 4 && pr.y < p.y + p.h - 2) {
          pr.life = 99;
          this.damagePlayer(pr.x - Math.sign(pr.vx) * 30, 1);
          break;
        }
      }
      if (pr.y > VIEW_H + 60 || pr.x < -60 || pr.x > this.level.worldW + 60) pr.life = 99;
    }
    this.projectiles = this.projectiles.filter(
      (pr) => pr.life < 90 && pr.life < 6 && pr.stuckT >= 0,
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
    if (p.invincible > 0 || p.dead || this.phase !== "playing") return;
    p.hp -= dmg;
    p.invincible = 1.25;
    p.hurtT = 0.38;
    p.attackStage = -1;
    p.vx = (p.x + p.w / 2 < fromX ? -1 : 1) * 300;
    p.vy = -330;
    p.grounded = false;
    this.shake = Math.max(this.shake, 6);
    this.sfx.hurt();
    this.burst(p.x + p.w / 2, p.y + p.h * 0.4, "#ff7a66", 12, 240);
    if (p.hp <= 0) {
      p.dead = true;
      p.deadT = 0;
      this.sfx.gameOver();
    }
    this.emitHud();
  }

  private checkHazards() {
    const p = this.p;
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
      } else if (h.kind === "water" && p.y + p.h > h.y + 8) {
        // Fell in the moat: lose 1 HP and climb back to the last safe ground.
        if (p.invincible <= 0) {
          p.hp -= 1;
          this.sfx.hurt();
          this.burst(p.x + p.w / 2, h.y + 6, "#7ec8f2", 20, 240);
          if (p.hp <= 0) {
            p.dead = true; p.deadT = 0; this.sfx.gameOver();
          } else {
            p.x = p.lastGroundX; p.y = p.lastGroundY - 4;
            p.vx = 0; p.vy = 0; p.invincible = 1.25;
            this.texts.push({ x: p.x + p.w / 2, y: p.y - 14, text: "堀に落ちた!", color: "#bfe3ff", life: 0 });
          }
          this.emitHud();
        }
      }
    }
    if (p.y > VIEW_H + 80 && !p.dead) {
      p.x = p.lastGroundX; p.y = p.lastGroundY - 4; p.vx = 0; p.vy = 0;
    }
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
      e.grounded = this.collide(e, dt);
      return;
    }
    if (e.y > VIEW_H + 140) {
      // Knocked out of the world (pit / off a roof): counts as defeated so
      // the gate goal can never soft-lock on an unreachable enemy.
      e.state = "dead";
      e.t = 0;
      this.kills++;
      this.emitHud();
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
        if (Math.abs(ecx - e.homeX) > 105) e.dir = ecx > e.homeX ? -1 : 1;
        e.vx = e.dir * spec.speed;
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
          e.vx = e.dir * spec.speed;
          break;
        }
        if (!seesPlayer && adx > spec.sight + 90) { e.state = "patrol"; break; }
        if (spec.behavior === "melee" || spec.behavior === "spear") {
          if (adx <= spec.attackRange && dy < 84) {
            e.state = "windup"; e.t = spec.windup; e.vx = 0;
          } else if (adx <= 36 && dy >= 84) {
            // Almost directly above/below but out of reach (e.g. player on
            // a low platform overhead): stand guard keeping the current
            // facing rather than pacing back and forth under them. Moving
            // sideways or dropping to this level resumes the fight.
            e.vx *= Math.pow(0.001, dt);
          } else {
            e.vx = e.dir * spec.chaseSpeed;
          }
        } else if ((adx < 56 && dy >= 64) || adx < 24) {
          // Ranged kinds with the player almost directly above/below (or
          // overlapping): hold position and facing. Retreating, leaping or
          // firing straight up/down here only produced direction flips
          // and wasted shots into the roof/platform between them.
          e.vx *= Math.pow(0.001, dt);
        } else {
          // Ranged: keep a firing distance, back away when crowded.
          if (spec.behavior === "ninja" && adx < 165 && e.leapCd <= 0 && e.grounded) {
            e.state = "leap"; e.t = 0.62; e.leapCd = 2.4;
            e.vx = -e.dir * 335; e.vy = -640; e.grounded = false;
            this.sfx.leap();
            this.burst(ecx, e.y + e.h - 2, "#9fb4c8", 7, 120);
            break;
          }
          if (adx < spec.minRange) {
            e.retreating = true;
            const retreatSpeed = spec.behavior === "ninja" ? 215 : spec.behavior === "bow" ? 138 : 78;
            e.vx = -e.dir * retreatSpeed;
          } else if (adx > spec.attackRange) {
            e.vx = e.dir * spec.chaseSpeed;
          } else {
            e.vx *= Math.pow(0.001, dt);
            if (e.cooldown <= 0 && e.grounded) {
              e.state = "windup"; e.t = spec.windup; e.vx = 0;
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
        } else if (spec.behavior !== "spear") {
          facePlayer();
        }
        if (e.t <= 0) {
          e.state = "strike"; e.struck = false;
          if (spec.behavior === "melee") { e.t = 0.22; this.sfx.slash(0); }
          else if (spec.behavior === "spear") { e.t = 0.3; this.sfx.spearThrust(); }
          else if (spec.behavior === "bow") { e.t = 0.2; this.fireArrow(e); }
          else if (spec.behavior === "gun") { e.t = 0.24; this.fireBullet(e); }
          else { e.t = 0.2; this.throwShuriken(e); }
        }
        break;
      }
      case "strike": {
        if (spec.behavior === "melee" || spec.behavior === "spear") {
          const reach = spec.behavior === "spear" ? 178 : spec.attackRange + 26;
          e.vx = e.dir * (spec.behavior === "spear" ? 205 : 150);
          if (!e.struck && adx < reach && adx > 12 && dy < 84 && Math.sign(dx) === e.dir) {
            e.struck = true;
            this.damagePlayer(ecx, spec.dmg);
          }
        } else {
          e.vx *= Math.pow(0.001, dt);
        }
        if (e.t <= 0) {
          e.state = "recover"; e.t = spec.recover;
          if (spec.behavior === "gun") this.sfx.reload();
          e.cooldown = spec.recover + (spec.behavior === "bow" ? 0.7 : spec.behavior === "ninja" ? 0.55 : 0);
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
    e.vy = Math.min(980, e.vy + GRAVITY * dt);
    const beforeX = e.x;
    const wasGrounded = e.grounded;
    e.grounded = this.collide(e, dt);
    // Turn around at ledges while patrolling (roof edges, moat banks,
    // platform ends) instead of walking off into the pit below. Chasing
    // enemies may still drop down after the player.
    if (e.state === "patrol" && e.grounded && e.turnCd <= 0) {
      const footX = e.x + e.w / 2 + e.dir * (e.w / 2 + 8);
      const bottom = e.y + e.h;
      const supported = this.solids().some((s) =>
        footX >= s.x && footX <= s.x + s.w && s.y >= bottom - 4 && s.y <= bottom + 30);
      // Turn cooldown: on a perch narrower than the probe span (single
      // crate) both sides read unsupported, and without the cooldown the
      // enemy flipped every frame instead of walking off.
      if (!supported) { e.dir = (e.dir * -1) as 1 | -1; e.turnCd = 0.45; }
    }
    // Turn around at walls while patrolling on the ground
    if (Math.abs(e.x - beforeX) < Math.abs(e.vx * dt) * 0.3 && Math.abs(e.vx) > 10) {
      if (e.state === "patrol" && e.turnCd <= 0) {
        e.dir = (e.dir * -1) as 1 | -1;
        e.turnCd = 0.45;
      }
      // A cornered bowman hops backward over crates / fences.
      else if (e.retreating && spec.behavior === "bow" && wasGrounded) {
        e.vy = -590; e.vx = -e.dir * 240; e.grounded = false;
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
      b.grounded = this.collide(b, dt);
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
    const speedMul = b.phase2 ? 1.3 : 1;

    if (b.state === "idle") {
      // Trigger: player steps into the arena → gates slam, intro roar.
      if (!p.dead && pcx > bs.arenaLeft + 90) {
        this.bossTriggered = true;
        b.state = "intro";
        b.t = 1.9;
        b.introT = 1.9;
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
      b.grounded = this.collide(b, dt);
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
        const summonAt = b.summonsDone === 0 ? 0.5 : b.summonsDone === 1 ? 0.25 : -1;
        const aliveMinions = this.enemies.filter((e) => e.summoned && e.state !== "dead").length;
        if (summonAt > 0 && b.hp <= b.maxHp * summonAt && aliveMinions <= 1) {
          b.state = "summon";
          b.t = 0.95;
          b.vx = 0;
          this.sfx.drum();
          break;
        }
        if (adx <= 128 && dyB < 104) {
          // In range: start the katana combo.
          b.comboLeft = b.phase2 ? 3 : 2 + (b.pattern % 2);
          b.attackStep = 0;
          b.state = "windup";
          b.t = (b.phase2 ? 0.34 : 0.44);
          b.vx = 0;
        } else if (adx <= 160 && dyB >= 104) {
          // Player almost directly overhead (platform / jump apex): don't
          // pace and flip underneath them or whiff combos upward — stand
          // guard briefly, then answer with arrow rain.
          if (b.t <= 0) {
            b.pattern++;
            b.state = "rainWindup";
            b.t = b.phase2 ? 0.75 : 0.95;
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
            b.t = b.phase2 ? 0.75 : 0.95;
            b.vx = 0;
            this.sfx.drum();
          } else if (wantDash) {
            b.state = "dashWindup";
            b.t = b.phase2 ? 0.55 : 0.72;
            b.vx = 0;
          } else {
            b.t = 0.55; // keep approaching a bit longer
            b.vx = b.dir * 168 * speedMul;
          }
        } else {
          b.vx = b.dir * 168 * speedMul;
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
            b.t = b.phase2 ? 0.3 : 0.4;
            b.vx = 0;
          } else {
            b.state = "recover";
            b.t = b.phase2 ? 0.62 : 0.85;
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
        b.vx = b.dir * 800 * speedMul;
        if (!b.struck && adx < 52 && Math.abs(p.y - b.y) < 104) {
          b.struck = true;
          this.damagePlayer(bcx, 1);
        }
        const travelled = Math.abs(bcx - b.dashFromX);
        const atEdge = b.x < bs.arenaLeft + 46 || b.x + b.w > bs.arenaRight - 24;
        if (b.t <= 0 || travelled > 660 || atEdge) {
          b.state = "recover";
          b.t = b.phase2 ? 0.7 : 0.95;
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
          const zones = b.phase2 ? 9 : 7;
          const spacing = 82;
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
          b.t = b.phase2 ? 0.8 : 1.05;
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
              retreating: false, turnCd: 0, summoned: true,
              homeY: GROUND_Y, chargeT: 0,
            });
            this.totalEnemies++;
            this.burst(sx + 16, GROUND_Y - 40, "#9fb4c8", 16, 220);
          }
          this.texts.push({
            x: bcx, y: b.y - 34, text: "足軽、かかれ!", color: "#ffb3a0", life: 0,
          });
          this.sfx.drum();
          b.state = "recover";
          b.t = 0.7;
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
    b.grounded = this.collide(b, dt);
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
          b.comboLeft = b.phase2 ? 3 : 2;
          b.attackStep = 0;
          b.state = "windup";
          b.t = b.phase2 ? 0.3 : 0.38;
          b.vx = 0;
        } else if (b.t <= 0 && b.grounded) {
          b.pattern++;
          // Rotate chain -> fire -> leap -> chain -> leap -> fire.
          const cycle = ["chain", "fire", "leap", "chain", "leap", "fire"] as const;
          let want = cycle[b.pattern % cycle.length] ?? "leap";
          if (want === "chain" && adx < 175) want = "leap";
          if (want === "chain") {
            b.state = "chainWindup";
            b.t = b.phase2 ? 0.46 : 0.58;
            b.vx = 0;
            this.sfx.chainWhirl();
          } else if (want === "fire") {
            b.state = "fireWindup";
            b.t = b.phase2 ? 0.68 : 0.85;
            b.vx = 0;
            this.sfx.fireCharge();
            this.sfx.drum();
            // Telegraph zones appear at once; fire falls as the windup ends.
            const zones = b.phase2 ? 7 : 5;
            const spacing = 92;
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
            b.t = b.phase2 ? 0.34 : 0.44;
            b.vx = 0;
          }
        } else if (adx > 130) {
          b.vx = b.dir * 208 * speedMul;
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
            b.t = b.phase2 ? 0.26 : 0.34;
            b.vx = 0;
          } else {
            b.state = "recover";
            b.t = b.phase2 ? 0.5 : 0.68;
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
          const speed = 830;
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
          b.t = b.phase2 ? 0.45 : 0.6;
        }
        break;
      }
      case "fireWindup": {
        b.vx = 0;
        facePlayer();
        if (b.t <= 0) {
          b.state = "recover";
          b.t = b.phase2 ? 0.75 : 0.95;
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
          b.vx = leapDir * (b.phase2 ? 385 : 340);
          b.vy = -905;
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
          const count = b.phase2 ? 7 : 5;
          const base = Math.atan2(p.y + p.h * 0.45 - (b.y + 34), dx);
          for (let i = 0; i < count; i++) {
            const off = (i - (count - 1) / 2) * 0.21;
            const ang = base + off;
            const speed = 565;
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
          b.t = b.phase2 ? 0.48 : 0.64;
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
    // Speed-linked stride phase for the sprite-mode walk/run cycles.
    if (anim === "walk") p.stride += dt * (5 + Math.abs(p.vx) / 18);
    else if (anim === "run") p.stride += dt * Math.min(21, 9 + Math.abs(p.vx) / 26);
  }

  // --- rendering ----------------------------------------------------------
  private sprite(name: string): SpriteRect | undefined { return SPRITES[name]; }

  private drawSprite(
    name: string, cx: number, bottom: number, targetH: number,
    flip = false, alpha = 1, tint?: string,
  ) {
    const r = this.sprite(name);
    if (!r || !this.atlasReady) return;
    const scale = targetH / r.h;
    const w = r.w * scale;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, bottom);
    if (flip) ctx.scale(-1, 1);
    if (tint) {
      const img = this.tinted(name, this.atlas, r, tint);
      ctx.drawImage(img, -w / 2, -targetH, w, targetH);
    } else {
      ctx.drawImage(this.atlas, r.x, r.y, r.w, r.h, -w / 2, -targetH, w, targetH);
    }
    ctx.restore();
  }

  private tinted(name: string, img: HTMLImageElement, r: SpriteRect, color: string): HTMLCanvasElement {
    const key = `${name}:${color}`;
    const cached = this.tintCache.get(key);
    if (cached) return cached;
    const c = document.createElement("canvas");
    c.width = r.w; c.height = r.h;
    const g = c.getContext("2d");
    if (g) {
      g.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = color;
      g.fillRect(0, 0, r.w, r.h);
    }
    this.tintCache.set(key, c);
    return c;
  }

  /**
   * Sprite-mode player from the new hero motion sheet. Frames are drawn at
   * a fixed scale (idle 141px -> ~92px tall, matching the old sprite and
   * the 76px collision box) and bottom-aligned so the feet stay planted
   * whatever the pose height; walk/turn rows are drawn slightly smaller
   * on the sheet, so they get a compensating scale. The horizontal anchor
   * is each frame's alpha centroid (ax), not the bbox centre.
   */
  private drawHeroSprite(
    name: string, cx: number, bottom: number, scaleMul: number,
    flip: boolean, alpha: number, tint?: string,
  ) {
    const r = HERO_SPRITES[name];
    if (!r || !this.heroReady) return;
    const scale = (92 / 141) * scaleMul;
    const w = r.w * scale;
    const h = r.h * scale;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, bottom);
    if (flip) ctx.scale(-1, 1);
    if (tint) {
      const img = this.tinted(`hero:${name}`, this.heroAtlas, r, tint);
      ctx.drawImage(img, -r.ax * scale, -h, w, h);
    } else {
      ctx.drawImage(this.heroAtlas, r.x, r.y, r.w, r.h, -r.ax * scale, -h, w, h);
    }
    ctx.restore();
  }

  /** Current hero-sheet frame for the player state, with its row scale. */
  private heroFrame(): { name: string; scaleMul: number } {
    const p = this.p;
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    switch (p.anim) {
      case "walk":
        return { name: `walk${Math.floor(p.stride) % 11}`, scaleMul: 1.03 };
      case "run":
        return { name: `run${Math.floor(p.stride) % 11}`, scaleMul: 1 };
      case "skid":
        // 0.22s brake window: play the whole skid sequence once.
        return { name: `skid${Math.min(10, Math.floor(clamp01(p.animT / 0.22) * 11))}`, scaleMul: 1 };
      case "turn":
        // 0.16s turn window: sample the full rotation (incl. back view).
        return { name: `turn${Math.min(11, Math.floor(clamp01(p.animT / 0.16) * 12))}`, scaleMul: 1.24 };
      case "jump": {
        // Rising: frame follows vertical speed (crouch -> tucked rise).
        const idx = Math.min(10, Math.floor(clamp01((p.vy + 800) / 840) * 11));
        return { name: `jump${idx}`, scaleMul: 1 };
      }
      case "fall":
        if (p.grounded) {
          // Landing crouch (landT window), ending in the prone frame.
          const idx = 8 + Math.min(2, Math.floor(clamp01(p.animT / 0.09) * 3));
          return { name: `fall${idx}`, scaleMul: 1 };
        }
        return { name: `fall${Math.min(7, Math.floor(p.animT * 14))}`, scaleMul: 1 };
      case "hurt":
        return { name: `hurt${Math.min(4, Math.floor(clamp01(p.animT / 0.26) * 5))}`, scaleMul: 1 };
      case "down":
        // Full damage sequence to lying flat over ~1.1s, then hold.
        return { name: `hurt${Math.min(11, Math.floor(clamp01(p.deadT / 1.1) * 12))}`, scaleMul: 1 };
      default: {
        // Idle: ping-pong so the lean/step at the end eases back.
        const seq = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
        const idx = seq[Math.floor(p.animT * 5) % seq.length] ?? 0;
        return { name: `idle${idx}`, scaleMul: 1 };
      }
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
    if (this.level.theme === "karakuri") {
      // Indoor sprite-mode backdrop: beams + pillars silhouettes.
      ctx.fillStyle = "rgba(40,28,16,0.85)";
      ctx.fillRect(0, 0, VIEW_W, 40);
      const span = 330;
      const off = -((this.camX * 0.72) % span);
      for (let x = off - span; x < VIEW_W + span; x += span) {
        ctx.fillRect(x + 30, 30, 32, GROUND_Y - 30);
      }
      this.dimBackgroundVeil();
      return;
    }
    // Sun
    ctx.fillStyle = "#f6d67c";
    ctx.beginPath(); ctx.arc(828, 82, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(246,214,124,0.35)";
    ctx.beginPath(); ctx.arc(828, 82, 52, 0, Math.PI * 2); ctx.fill();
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
    // Distant castle town silhouette layer
    if (this.atlasReady) {
      const cx = 640 - (this.camX * 0.45) % 1500;
      this.drawSprite("castle", cx, GROUND_Y - 6, 118, false, 0.5);
      this.drawSprite("castle", cx + 1500, GROUND_Y - 6, 118, false, 0.5);
    }
    this.dimBackgroundVeil();
  }

  /** Castle stages only: lay a thin deep-indigo veil over the parallax
   *  background (sky, clouds, ridges, distant keep / shoji walls) so it
   *  recedes ~17% darker. Everything drawn afterwards — backdrop walls,
   *  decor (andon, kakejiku, yoroi…), terrain, actors — keeps its exact
   *  original brightness. */
  private dimBackgroundVeil() {
    if (!this.level.dimBackground) return;
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(18,26,48,0.17)";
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

  private drawWorld() {
    const ctx = this.ctx;
    const viewL = this.camX - 80;
    const viewR = this.camX + VIEW_W + 80;

    const canvasMode = this.graphicsMode === "canvas";
    const nowSec = performance.now() / 1000;

    // Goal castle backdrop (not in the bamboo grove)
    if (this.level.theme !== "bamboo" && this.level.theme !== "tenshu" &&
        this.level.theme !== "karakuri" && this.level.goalKind !== "gate") {
      const gx0 = this.level.goalX + 4 * TILE;
      const gy = this.level.goalY;
      if (canvasMode) {
        drawCastle(ctx, gx0, gy, 215);
        drawCastle(ctx, gx0 + 2.6 * TILE, gy, 172);
      } else {
        this.drawSprite("castle", gx0, gy, 210);
        this.drawSprite("castle", gx0 + 2.3 * TILE, gy, 170);
      }
    }

    // Plaster backdrop walls (狭間の白壁): background layer, drawn pale and
    // behind decor/terrain/actors — no collision, everything passes in
    // front. The walkable roof slab sits directly on each wall's top edge.
    for (const w of this.level.backdropWalls) {
      if (w.x + w.w < viewL || w.x > viewR) continue;
      drawWallCanvas(ctx, w.x, w.y, w.w, w.h, true);
    }

    // Decor behind terrain actors
    for (const d of this.level.decor) {
      if (d.x < viewL || d.x > viewR) continue;
      if (canvasMode) {
        drawDecorCanvas(ctx, d.name, d.x, d.y, d.h, d.flip ?? false, nowSec + d.x * 0.01);
      } else if (["bamboo", "yagura", "andon", "shokudai", "kakejiku", "katanakake",
        "yoroi", "byobu", "bundai", "bonsai", "chaki", "hibachi", "fusuma", "gear"].includes(d.name)) {
        // Canvas-only props, drawn the same way in sprite mode.
        drawDecorCanvas(ctx, d.name, d.x, d.y, d.h, d.flip ?? false, nowSec + d.x * 0.01);
      } else {
        const flick = d.flicker ? 1 + Math.sin(performance.now() / 90 + d.x) * 0.05 : 1;
        this.drawSprite(d.name, d.x, d.y, d.h * flick, d.flip);
      }
    }

    // Solids
    for (const s of this.level.solids) {
      if (s.x + s.w < viewL || s.x > viewR) continue;
      if (canvasMode) {
        if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "tenshu" && s.y >= GROUND_Y - 4)
          drawTatamiCanvas(ctx, s.x, s.y, s.w, s.h);
        else if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "karakuri")
          drawWoodFloorCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "ground" || s.kind === "stone") drawGroundCanvas(ctx, s, this.camX, VIEW_W, nowSec);
        else if (s.kind === "roof") drawRoofCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "crate") drawCrateCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "barrel") drawBarrelCanvas(ctx, s.x, s.y, s.w, s.h);
        else if (s.kind === "platform") drawPlatformCanvas(ctx, s.x, s.y, s.w, s.style);
        continue;
      }
      // Roofs use the canvas tile drawing in both modes (like the yagura),
      // so the roof reads as 瓦 resting on the white backdrop wall.
      if (s.kind === "roof") drawRoofCanvas(ctx, s.x, s.y, s.w, s.h);
      else if ((s.kind === "ground" || s.kind === "stone") && this.level.theme === "karakuri")
        drawWoodFloorCanvas(ctx, s.x, s.y, s.w, s.h);
      else if (s.kind === "ground" || s.kind === "stone") this.drawTiles(s);
      else if (s.kind === "platform" && s.style === "bridge") drawPlatformCanvas(ctx, s.x, s.y, s.w, s.style);
      // Front-facing crate: drawn exactly at the solid's size so its flat
      // bottom edge sits flush on the ground / crate below.
      else if (s.kind === "crate") this.drawSprite("crate", s.x + s.w / 2, s.y + s.h, s.h);
      else if (s.kind === "barrel") this.drawSprite("barrel", s.x + s.w / 2, s.y + s.h, s.h + 4);
      else if (s.kind === "platform") {
        const n = Math.max(1, Math.round(s.w / 92));
        for (let i = 0; i < n; i++)
          this.drawSprite("platform", s.x + (i + 0.5) * (s.w / n), s.y + 26, 30);
        ctx.fillStyle = "rgba(90,58,32,0.9)";
        ctx.fillRect(s.x, s.y, s.w, 5);
      }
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
        const n = Math.ceil(h.w / TILE);
        for (let i = 0; i < n; i++)
          this.drawSprite("water", h.x + (i + 0.5) * TILE, h.y + TILE, TILE + 6);
        ctx.fillStyle = "rgba(64,150,210,0.45)";
        ctx.fillRect(h.x, h.y + 4, h.w, h.h);
      } else {
        const n = Math.ceil(h.w / 56);
        for (let i = 0; i < n; i++)
          this.drawSprite("spikes", h.x + (i + 0.5) * 56, h.y + h.h + 4, 44);
      }
    }

    // Dynamic platforms （落ちる床 / 動く床）
    for (const d of this.dynPlatforms) {
      if (d.x + d.def.w < viewL || d.x > viewR) continue;
      if (d.state === "gone") continue;
      const shakeX = d.state === "shaking"
        ? (Math.random() - 0.5) * 5 * (1 - Math.max(0, d.t) / 0.55) : 0;
      drawDynPlatformCanvas(
        ctx, d.x + shakeX, d.y, d.def.w, d.def.kind,
        d.state === "ghost" ? "ghost" : d.state, nowSec,
      );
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
      ctx.ellipse(f.x - f.spreadL + burnW / 2, f.y - 3, Math.max(1, burnW / 2), 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = fade;
      const n = Math.max(2, Math.floor(burnW / 26));
      for (let i = 0; i <= n; i++) {
        const fx = f.x - f.spreadL + (burnW * i) / n;
        const fh = 0.75 + Math.sin(nowSec * 13 + fx * 0.14) * 0.3;
        // Layered flame tongues
        for (const [color, w, hgt] of [
          ["rgba(230,110,40,0.92)", 11, 34],
          ["rgba(245,166,35,0.95)", 7.5, 24],
          ["rgba(253,224,130,0.98)", 4, 14],
        ] as const) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(fx - w, f.y);
          ctx.quadraticCurveTo(fx - w * 0.6, f.y - hgt * fh * 0.55, fx + Math.sin(nowSec * 9 + fx) * 3, f.y - hgt * fh);
          ctx.quadraticCurveTo(fx + w * 0.6, f.y - hgt * fh * 0.55, fx + w, f.y);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Goal marker: gate with blinking doorway (karakuri) or the flag.
    const gx = this.level.goalX;
    const gy = this.level.goalY;
    if (this.level.goalKind === "gate") {
      drawGoalGateCanvas(ctx, gx, gy, this.goalOpenT, nowSec, this.remainingEnemies());
    } else {
    ctx.fillStyle = "rgba(192,57,43,0.9)";
    ctx.fillRect(gx, gy - 150, 4, 150);
    ctx.beginPath();
    ctx.moveTo(gx + 4, gy - 150);
    ctx.lineTo(gx + 52, gy - 134);
    ctx.lineTo(gx + 4, gy - 118);
    ctx.closePath();
    ctx.fillStyle = "#c0392b";
    ctx.fill();
    ctx.fillStyle = "#1e3a5f";
    ctx.font = "bold 20px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
    ctx.textAlign = "center";
    ctx.fillText("ゴール", gx + 26, gy - 162);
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
    // Tiles are seamless textures (grass cap shares the dirt/stone pattern
    // phase below it). Alternate mirror flips break up the repeat period
    // while keeping every edge continuous with its neighbour.
    const cols = Math.ceil(s.w / TILE);
    const rows = Math.ceil(s.h / TILE);
    const ctx = this.ctx;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = s.x + i * TILE;
        const y = s.y + j * TILE;
        if (x + TILE < this.camX - 60 || x > this.camX + VIEW_W + 60) continue;
        const name = s.kind === "stone"
          ? (j === 0 && s.cap !== false ? "stoneGrass" : "stone")
          : (j === 0 ? "grass" : "dirtPlain");
        const r = this.sprite(name);
        if (!r || !this.atlasReady) continue;
        const flipX = (Math.floor(x / TILE) % 2 + 2) % 2 === 1;
        const flipY = j > 0 && j % 2 === 1;
        ctx.save();
        ctx.translate(x + TILE / 2, y + TILE / 2);
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        // +1px overlap hides hairline gaps when the canvas is scaled.
        ctx.drawImage(this.atlas, r.x, r.y, r.w, r.h, -TILE / 2 - 0.5, -TILE / 2 - 0.5, TILE + 1, TILE + 1);
        ctx.restore();
      }
    }
  }

  private drawProjectiles(viewL: number, viewR: number) {
    const ctx = this.ctx;
    for (const pr of this.projectiles) {
      if (pr.x < viewL || pr.x > viewR) continue;
      ctx.save();
      ctx.translate(pr.x, pr.y);
      if (pr.kind === "arrow") {
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.rotate(ang);
        if (pr.stuckT > 0) ctx.globalAlpha = Math.min(1, pr.stuckT / 0.6);
        // shaft
        ctx.strokeStyle = "#8a5f30";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(12, 0); ctx.stroke();
        // steel head
        ctx.fillStyle = "#dfe7ee";
        ctx.beginPath();
        ctx.moveTo(20, 0); ctx.lineTo(10, -3.6); ctx.lineTo(10, 3.6);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#26303f"; ctx.lineWidth = 1.2; ctx.stroke();
        // fletching
        ctx.fillStyle = "#e88bb0";
        ctx.beginPath();
        ctx.moveTo(-20, 0); ctx.lineTo(-27, -6); ctx.lineTo(-15, -2.4);
        ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-20, 0); ctx.lineTo(-27, 6); ctx.lineTo(-15, 2.4);
        ctx.closePath(); ctx.fill();
      } else if (pr.kind === "bullet") {
        const ang = Math.atan2(pr.vy, pr.vx);
        ctx.rotate(ang);
        const grad = ctx.createLinearGradient(-34, 0, 4, 0);
        grad.addColorStop(0, "rgba(255,215,94,0)");
        grad.addColorStop(1, "rgba(255,215,94,0.85)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 3.4;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = "#3c3f45";
        ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.beginPath(); ctx.arc(-1, -1.2, 1.3, 0, Math.PI * 2); ctx.fill();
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
        // shuriken: spinning 4-point star
        ctx.rotate(pr.rot);
        ctx.fillStyle = "#cfd8e2";
        ctx.strokeStyle = "#26303f";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          const a2 = a + Math.PI / 4;
          const tipX = Math.cos(a) * 13, tipY = Math.sin(a) * 13;
          const midX = Math.cos(a2) * 4.6, midY = Math.sin(a2) * 4.6;
          if (i === 0) ctx.moveTo(tipX, tipY); else ctx.lineTo(tipX, tipY);
          ctx.lineTo(midX, midY);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#26303f";
        ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, Math.PI * 2); ctx.fill();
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
    } else if (e.kind === "bow") {
      // Faint dotted preview of the arrow arc (same ballistic solve).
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

    if (e.kind === "kite") {
      // Canvas-drawn in both modes (no sprite-sheet equivalent).
      drawKiteNinjaCanvas(ctx, {
        cx, bottom, dir: e.dir, state: e.state, animT: e.animT,
        vx: e.vx, vy: e.vy, flash: e.flash > 0,
        time: performance.now() / 1000,
        charge: e.chargeT > 0 ? 1 - e.chargeT / ENEMY_TYPES.kite.windup : 0,
      });
    } else if (this.graphicsMode === "canvas") {
      drawEnemyCanvas(ctx, {
        cx, bottom, dir: e.dir, state: e.state, stateT: e.t,
        animT: e.animT, vx: e.vx, vy: e.vy, flash: e.flash > 0,
        windup: e.state === "windup", time: performance.now() / 1000,
        kind: e.kind as Exclude<EnemyKind, "kite">,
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

  /** Sprite-mode fallback: ashigaru sprite + drawn weapon / ninja tint. */
  private drawEnemySprite(e: Enemy, cx: number, bottom: number) {
    const ctx = this.ctx;
    const spec = ENEMY_TYPES[e.kind];
    if (e.state === "dead") {
      const alpha = Math.max(0, 1 - e.t / 0.9);
      if (alpha <= 0) return;
      ctx.save();
      ctx.translate(cx, bottom);
      ctx.rotate((e.dir > 0 ? 1 : -1) * Math.min(1, e.t * 3) * 1.35);
      ctx.translate(-cx, -bottom);
      this.drawSprite("ashWalk", cx, bottom, spec.h, e.dir < 0, alpha, "rgba(120,30,30,0.55)");
      ctx.restore();
      return;
    }
    const moving = Math.abs(e.vx) > 8;
    const walkFps = 5 + Math.abs(e.vx) / 16;
    const walkFrame = Math.floor(e.animT * walkFps) % 4;
    const attacking = e.state === "windup" || e.state === "strike" || e.state === "recover";
    const name = attacking ? "ashAtk" : moving ? `ashWalk${walkFrame}` : "ashWalk0";
    const bob = moving && !attacking && walkFrame % 2 === 1 ? 1.5 : 0;
    const windupShake = e.state === "windup" ? (Math.random() - 0.5) * 3 : 0;
    const kindTint = e.kind === "ninja" ? "rgba(24,28,52,0.62)"
      : e.kind === "spear" ? "rgba(36,64,107,0.4)"
      : e.kind === "bow" ? "rgba(46,107,70,0.4)"
      : e.kind === "gun" ? "rgba(150,60,40,0.42)" : undefined;
    const tint = e.flash > 0 ? "rgba(255,255,255,0.85)"
      : e.state === "windup" ? "rgba(255,90,60,0.35)" : kindTint;
    const drawH = attacking ? spec.h * 0.96 : spec.h;
    this.drawSprite(name, cx + windupShake, bottom - bob, drawH, e.dir < 0, 1, tint);

    // Weapon overlay so each kind reads at a glance in sprite mode too.
    const hy = e.y + 34;
    ctx.save();
    ctx.translate(cx, hy);
    ctx.scale(e.dir, 1);
    ctx.lineCap = "round";
    if (e.kind === "spear") {
      const ext = e.state === "strike" ? 46 : e.state === "windup" ? -16 : 8;
      ctx.strokeStyle = "#8a5f30"; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(-38 + ext, 10); ctx.lineTo(96 + ext, -6); ctx.stroke();
      ctx.fillStyle = "#dfe7ee";
      ctx.beginPath();
      ctx.moveTo(118 + ext, -8); ctx.lineTo(94 + ext, -13); ctx.lineTo(96 + ext, 0);
      ctx.closePath(); ctx.fill();
    } else if (e.kind === "bow") {
      const pull = e.state === "windup" ? 14 : 2;
      ctx.strokeStyle = "#6d4a26"; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(24, -52);
      ctx.quadraticCurveTo(40, 0, 24, 52);
      ctx.stroke();
      ctx.strokeStyle = "rgba(240,240,230,0.9)"; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(24, -52); ctx.lineTo(24 - pull, 0); ctx.lineTo(24, 52);
      ctx.stroke();
      if (e.state === "windup") {
        ctx.strokeStyle = "#8a5f30"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(24 - pull, 0); ctx.lineTo(58, -2); ctx.stroke();
      }
    } else if (e.kind === "gun") {
      const aim = e.dir > 0 ? e.aimAngle : Math.PI - e.aimAngle;
      ctx.rotate(e.state === "windup" || e.state === "strike" ? aim : 0.5);
      ctx.strokeStyle = "#5d4023"; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(-16, 4); ctx.lineTo(14, 0); ctx.stroke();
      ctx.strokeStyle = "#3c3f45"; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(58, 0); ctx.stroke();
    } else if (e.kind === "ninja") {
      // Mask band + red scarf tail
      ctx.fillStyle = "#1c2138";
      ctx.fillRect(-13, -52, 26, 15);
      ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-10, -34);
      ctx.quadraticCurveTo(-26, -28 + Math.sin(performance.now() / 130) * 4, -36, -18);
      ctx.stroke();
      if (e.state === "windup") {
        ctx.fillStyle = "#cfd8e2";
        ctx.beginPath(); ctx.arc(26, -8, 7, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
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
        attackDur: p.attackStage >= 0 ? (WEAPONS[p.weapon].combo[p.attackStage]?.dur ?? 0.3) : 0.3,
        weapon: p.weapon,
        hurt: p.hurtT > 0.12, dead: p.dead, deadT: p.deadT,
        alpha, time: performance.now() / 1000,
      });
      return;
    }

    if (p.attackStage >= 0 && !p.dead) {
      const dur = WEAPONS[p.weapon].combo[p.attackStage]?.dur ?? 0.3;
      if (this.heroReady) {
        // The new sheet has no attack row: lean-in hero pose as the base,
        // with the existing slash effect / weapon overlays on top.
        const pose = !p.grounded
          ? this.heroFrame()
          : p.weapon === "katana"
            ? { name: ["run2", "run5", "skid5"][p.attackStage] ?? "run2", scaleMul: 1 }
            : { name: "idle1", scaleMul: 1 };
        this.drawHeroSprite(pose.name, cx + p.dir * 4, bottom + 2, pose.scaleMul, p.dir < 0, alpha);
        if (p.weapon === "katana") this.drawKatanaBlade(cx, bottom, alpha);
      } else {
        // Fallback until the hero sheet loads: old catalog attack sprites.
        const frames = ["atk0", "atk1", "atk2", "atk3"];
        const stageFrame = [1, 2, 3][p.attackStage] ?? 1;
        const frame = p.attackT < dur * 0.3 ? 0 : stageFrame;
        const name = frames[frame] ?? "atk1";
        const h = frame === 0 ? 90 : 97;
        this.drawSprite(name, cx + p.dir * 12, bottom + 2, h, p.dir < 0, alpha);
      }
      if (p.weapon !== "katana") {
        this.drawWeaponOverlay(cx, p.y, p.dir, alpha);
        return;
      }
      // Slash arc effect overlay
      if (p.attackT >= 0.05 && p.attackT < dur * 0.85) {
        const fxName = p.attackStage === 1 ? "slashFx2" : "slashFx";
        const fxH = p.attackStage === 2 ? 118 : 92;
        ctx.save();
        ctx.translate(cx + p.dir * 52, p.y + p.h * 0.45);
        if (p.dir < 0) ctx.scale(-1, 1);
        ctx.rotate(p.attackStage === 1 ? 2.6 : 0.5);
        ctx.globalAlpha = 0.85 * alpha;
        const r = this.sprite(fxName);
        if (r && this.atlasReady) {
          const w = r.w * (fxH / r.h);
          ctx.drawImage(this.atlas, r.x, r.y, r.w, r.h, -w / 2, -fxH / 2, w, fxH);
        }
        ctx.restore();
      }
      return;
    }

    const tint = p.hurtT > 0.2 ? "rgba(255,80,60,0.45)" : undefined;
    if (this.heroReady) {
      const frame = this.heroFrame();
      this.drawHeroSprite(frame.name, cx, bottom + 2, frame.scaleMul, p.dir < 0, alpha, tint);
    } else {
      // Fallback until the hero sheet loads: previous player sprites.
      const anim = ANIM[p.anim] ?? ANIM.idle;
      if (!anim) return;
      const idx = p.dead
        ? Math.min(anim.frames.length - 1, Math.floor(p.animT * anim.fps))
        : Math.floor(p.animT * anim.fps) % anim.frames.length;
      const name = anim.frames[idx] ?? "idle0";
      const h = p.anim === "down" ? 88 : 92;
      this.drawSprite(name, cx, bottom + 2, h, p.dir < 0, alpha, tint);
    }
    if (p.weapon !== "katana" && !p.dead) this.drawWeaponOverlay(cx, p.y, p.dir, alpha);
  }

  /** Drawn katana blade sweeping over the hero pose during a combo. */
  private drawKatanaBlade(cx: number, bottom: number, alpha: number) {
    const p = this.p;
    const ctx = this.ctx;
    const dur = WEAPONS.katana.combo[p.attackStage]?.dur ?? 0.3;
    const q = Math.min(1, p.attackT / Math.max(0.01, dur));
    const ease = 1 - Math.pow(1 - q, 2.2);
    // Stage 1 sweeps back up; stages 0/2 chop down-forward.
    const ang = p.attackStage === 1 ? 0.55 - 2.9 * ease : -2.25 + 2.75 * ease;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx + p.dir * 12, bottom - 46);
    ctx.scale(p.dir, 1);
    ctx.rotate(ang);
    ctx.lineCap = "round";
    // Handle + guard
    ctx.strokeStyle = "#2c2f34";
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(1, 0); ctx.stroke();
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(0, -4.5, 3.5, 9);
    // Blade
    ctx.fillStyle = "#e8eef4";
    ctx.beginPath();
    ctx.moveTo(3.5, -2.6);
    ctx.lineTo(50, -1.4);
    ctx.lineTo(58, 0.6);
    ctx.lineTo(50, 2.2);
    ctx.lineTo(3.5, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(38,48,63,0.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  /** Sprite-mode weapon overlay (spear / gun / bomb drawn over the sprite). */
  private drawWeaponOverlay(cx: number, topY: number, dir: 1 | -1, alpha: number) {
    const p = this.p;
    const ctx = this.ctx;
    const attacking = p.attackStage >= 0;
    const q = attacking
      ? Math.min(1, p.attackT / Math.max(0.01, WEAPONS[p.weapon].combo[p.attackStage]?.dur ?? 0.4))
      : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, topY + 34);
    ctx.scale(dir, 1);
    ctx.lineCap = "round";
    if (p.weapon === "spear") {
      let ang = -0.5;
      let ext = 0;
      if (attacking && p.attackStage === 0) { ang = -0.04; ext = Math.sin(q * Math.PI) * 46; }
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
        ctx.fillStyle = "#2c2f34";
        ctx.beginPath(); ctx.arc(bx, by, 10.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = OUTLINE_DARK; ctx.lineWidth = 1.8; ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.ellipse(bx - 3.4, by - 3.8, 3, 2.2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c9b083"; ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(bx, by - 10);
        ctx.quadraticCurveTo(bx + 5, by - 16, bx + 9, by - 14);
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
        const grad = ctx.createLinearGradient(-40, 0, 4, 0);
        grad.addColorStop(0, "rgba(255,215,94,0)");
        grad.addColorStop(1, "rgba(255,215,94,0.9)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 3.6;
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(-40, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = "#3c3f45";
        ctx.beginPath(); ctx.arc(0, 0, 3.8, 0, Math.PI * 2); ctx.fill();
      } else {
        // Lit bomb with a sputtering fuse + spark trail
        ctx.fillStyle = "#2c2f34";
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = OUTLINE_DARK; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.ellipse(-3.6, -4, 3.2, 2.3, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c9b083"; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.quadraticCurveTo(5, -17, 10, -15);
        ctx.stroke();
        const spark = 0.6 + Math.sin(performance.now() / 28) * 0.4;
        ctx.fillStyle = `rgba(255,${Math.round(150 + spark * 70)},60,0.98)`;
        ctx.beginPath(); ctx.arc(11, -15, 3.6, 0, Math.PI * 2); ctx.fill();
        if (Math.random() < 0.7) {
          this.particles.push({
            x: pr.x + 10, y: pr.y - 15,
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
    if (b.kind === "hanzo") {
      // Canvas-drawn in both modes (no sprite-sheet equivalent).
      drawHanzoCanvas(ctx, {
        cx, bottom, dir: b.dir, state: b.state, stateT: b.t,
        animT: b.animT, vx: b.vx, flash: b.flash > 0,
        phase2: b.phase2, time: performance.now() / 1000,
        attackStep: b.attackStep,
      });
    } else if (this.graphicsMode === "canvas") {
      drawBossCanvas(ctx, {
        cx, bottom, dir: b.dir, state: b.state, stateT: b.t,
        animT: b.animT, vx: b.vx, flash: b.flash > 0,
        phase2: b.phase2, time: performance.now() / 1000,
        attackStep: b.attackStep,
      });
    } else {
      // Sprite fallback: enlarged ashigaru + golden crescent kabuto overlay.
      const alpha = b.state === "dead" ? Math.max(0, 1 - b.t / 1.4) : 1;
      ctx.save();
      if (b.state === "dead") {
        const k = Math.min(1, b.t * 1.6);
        ctx.translate(cx, bottom);
        ctx.rotate(1.42 * k * k);
        ctx.translate(-cx, -bottom);
      }
      this.drawSprite(
        b.state === "windup" || b.state === "strike" ? "ashAtk" : "ashWalk0",
        cx, bottom, 122, b.dir < 0, alpha,
        b.flash > 0 ? "rgba(255,255,255,0.85)" : "rgba(90,40,110,0.45)",
      );
      ctx.restore();
      if (b.state !== "dead") {
        ctx.save();
        ctx.translate(cx + b.dir * 4, b.y + 8);
        ctx.scale(b.dir, 1);
        ctx.fillStyle = "#d4a017";
        ctx.beginPath();
        ctx.arc(0, 0, 19, Math.PI * 0.72, Math.PI * 1.72);
        ctx.arc(7, -4, 15, Math.PI * 1.62, Math.PI * 0.8, true);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = OUTLINE_DARK;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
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
