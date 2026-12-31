// Procedural Canvas 2D artwork for the "Canvas版" graphics mode.
// No image assets: every character, prop and terrain pattern is drawn with
// vector shapes, gradients and deterministic world-space patterns, so the
// ground texture continues seamlessly across tiles and the crate sits flush
// on the ground. The sprite mode （素材版） uses the pixel-art atlas
// (pixel-atlas.png) and falls back to these canvas drawings for elements
// with no pixel equivalent; game logic, physics and AI are shared between
// modes — only this drawing layer differs.

type Ctx = CanvasRenderingContext2D;

const OUTLINE = "#26303f";

// Deterministic hash → [0,1). Patterns keyed on world coordinates stay
// continuous no matter where tile boundaries fall.
function hash(x: number, y: number): number {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  n = n - Math.floor(n);
  return n;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function poly(ctx: Ctx, pts: [number, number][], fill: string, stroke = true) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Arrow — ONE design shared by every arrow the player sees: the bowman's
// nocked arrow while drawing, the flying arrow (incl. batted-back and
// arrow-rain), and the arrow stuck in terrain. Drawn along +x with the
// origin at the projectile centre: steel head (鏃) tip at +26 with a
// clear dark outline so the triangle reads at a glance, wooden shaft,
// pink fletching tail at -35. `buried` is the stuck-in-terrain form: the
// head is inside the ground / wood, so only shaft + fletching show, with
// the binding ring at the entry point (local x = +13, the head's base).
// ---------------------------------------------------------------------------
export const ARROW_HEAD_BASE = 13;

export function drawArrowCanvas(
  ctx: Ctx,
  opts: { flash?: boolean; buried?: boolean } = {},
) {
  const c = (normal: string) => (opts.flash ? "#ffffff" : normal);
  // Fletching: two outlined pink vanes.
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(-35, s * 9);
    ctx.lineTo(-18, s * 3.4);
    ctx.closePath();
    ctx.fillStyle = c("#e88bb0");
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.stroke();
    // Feather barbs
    ctx.strokeStyle = opts.flash ? "#ffffff" : "rgba(160,60,105,0.65)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-27, s * 2.2);
    ctx.lineTo(-32.5, s * 6.4);
    ctx.moveTo(-23, s * 1.6);
    ctx.lineTo(-28, s * 5);
    ctx.stroke();
  }
  // Shaft: dark under-stroke gives it an outline against sky and ground,
  // then the wood colour and a thin highlight on top.
  const shaftEnd = opts.buried ? ARROW_HEAD_BASE + 1 : 17;
  limb(ctx, -27, 0, shaftEnd, 0, 6, OUTLINE);
  limb(ctx, -27, 0, shaftEnd, 0, 3.6, c("#8a5f30"));
  limb(ctx, -25, -0.9, shaftEnd - 2, -0.9, 1.2, c("#c49a5e"));
  // Nock notch at the tail.
  limb(ctx, -27.5, -2.4, -27.5, 2.4, 2, OUTLINE);
  if (opts.buried) {
    // Binding ring where the shaft enters the surface.
    limb(ctx, ARROW_HEAD_BASE - 1.5, -3, ARROW_HEAD_BASE - 1.5, 3, 2.6,
      c("#5d4023"));
    return;
  }
  // Steel head （鏃）: triangle with a slightly concave base, wrapped in a
  // bold outline, centre ridge for the forged look.
  ctx.beginPath();
  ctx.moveTo(26, 0);
  ctx.lineTo(ARROW_HEAD_BASE, -6);
  ctx.lineTo(16.5, 0);
  ctx.lineTo(ARROW_HEAD_BASE, 6);
  ctx.closePath();
  ctx.fillStyle = c("#dfe7ee");
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = opts.flash ? "#ffffff" : "#8d9aa8";
  ctx.lineWidth = 1.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(16.5, 0);
  ctx.lineTo(23.5, 0);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Shuriken — ONE design shared by the ninja's held shuriken (patrol /
// chase / throw windup) and the flying one (incl. batted back), scaled
// by radius. A pale outer edge separates the steel from the ninja's
// dark garb, and a bold dark outline traces every point so the star
// silhouette reads against sky, terrain and clothing alike.
// ---------------------------------------------------------------------------
export function drawShurikenCanvas(
  ctx: Ctx,
  radius: number,
  opts: { flash?: boolean } = {},
) {
  const inner = radius * 0.355;
  const star = () => {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const a2 = a + Math.PI / 4;
      const tx = Math.cos(a) * radius, ty = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
      ctx.lineTo(Math.cos(a2) * inner, Math.sin(a2) * inner);
    }
    ctx.closePath();
  };
  const outlineW = Math.max(2.1, radius * 0.14);
  ctx.lineJoin = "round";
  // Pale separation edge under the steel (visible on dark clothing).
  star();
  ctx.strokeStyle = opts.flash ? "#ffffff" : "rgba(245,249,255,0.9)";
  ctx.lineWidth = outlineW + 2.2;
  ctx.stroke();
  // Steel body + bold dark outline around the whole star.
  star();
  ctx.fillStyle = opts.flash ? "#ffffff" : "#cfd8e2";
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = outlineW;
  ctx.stroke();
  // Centre hole, ringed so it stays visible at held size too.
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2.2, radius * 0.183), 0, Math.PI * 2);
  ctx.fillStyle = OUTLINE;
  ctx.fill();
  ctx.strokeStyle = opts.flash ? "#ffffff" : "rgba(245,249,255,0.85)";
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Background: sky, sun, clouds, mountain ridges, distant castle, petals.
// ---------------------------------------------------------------------------
export type BgTheme = "field" | "town" | "bamboo" | "castle" | "tenshu" | "karakuri";

export function drawCanvasBackground(
  ctx: Ctx, camX: number, viewW: number, viewH: number, groundY: number, time: number,
  theme: BgTheme = "town",
) {
  if (theme === "tenshu") {
    drawTenshuBackground(ctx, camX, viewW, viewH, groundY, time);
    return;
  }
  if (theme === "karakuri") {
    drawKarakuriBackground(ctx, camX, viewW, viewH, groundY, time);
    return;
  }
  const sky = ctx.createLinearGradient(0, 0, 0, viewH);
  if (theme === "field") {
    // 野戦: mountains and clouds only (2026-12-31) — plain sky,
    // no sun disc, camp, tents, banners or grassy plain.
    sky.addColorStop(0, "#7fb6e4");
    sky.addColorStop(0.5, "#c9e4ef");
    sky.addColorStop(0.82, "#f6e3b4");
    sky.addColorStop(1, "#f3dfae");
  } else if (theme === "bamboo") {
    sky.addColorStop(0, "#a8d8c8");
    sky.addColorStop(0.5, "#d8ecd2");
    sky.addColorStop(0.82, "#f2ecc8");
    sky.addColorStop(1, "#e8e4bc");
  } else if (theme === "castle") {
    sky.addColorStop(0, "#7d9cc4");
    sky.addColorStop(0.5, "#c8c8dc");
    sky.addColorStop(0.82, "#f2d4a8");
    sky.addColorStop(1, "#f7e0bc");
  } else {
    sky.addColorStop(0, "#7db8e6");
    sky.addColorStop(0.5, "#c4e4f2");
    sky.addColorStop(0.82, "#f7e7c3");
    sky.addColorStop(1, "#f9efce");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, viewW, viewH);

  // Sun with soft glow (not on the 野戦 field: mountains and clouds only)
  if (theme !== "field") {
    const glow = ctx.createRadialGradient(824, 80, 8, 824, 80, 96);
    glow.addColorStop(0, "rgba(250,220,130,0.95)");
    glow.addColorStop(0.35, "rgba(246,214,124,0.45)");
    glow.addColorStop(1, "rgba(246,214,124,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(824 - 96, 80 - 96, 192, 192);
    ctx.fillStyle = "#f8dc8a";
    ellipse(ctx, 824, 80, 32, 32);
    ctx.fill();
    ctx.strokeStyle = "rgba(214,164,60,0.6)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Clouds (slow parallax, layered puffs with shaded undersides)
  for (let i = 0; i < 7; i++) {
    const span = viewW + 280;
    const cx = (((i * 271 + time * 7 - camX * 0.07) % span) + span) % span - 140;
    const cy = 42 + (i % 3) * 40 + hash(i, 7) * 14;
    const s = 0.8 + hash(i, 3) * 0.55;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ellipse(ctx, cx, cy, 54 * s, 16 * s); ctx.fill();
    ellipse(ctx, cx - 30 * s, cy + 5 * s, 34 * s, 12 * s); ctx.fill();
    ellipse(ctx, cx + 34 * s, cy + 4 * s, 40 * s, 13 * s); ctx.fill();
    ellipse(ctx, cx + 4 * s, cy - 9 * s, 32 * s, 14 * s); ctx.fill();
    ctx.fillStyle = "rgba(190,214,232,0.55)";
    ellipse(ctx, cx + 2 * s, cy + 9 * s, 46 * s, 9 * s); ctx.fill();
  }

  if (theme === "field") {
    // 野戦: two mountain ridges under the clouds, nothing else.
    ridge(ctx, camX, viewW, viewH, 0.14, 330, 104, "#8aa5b8", "#aec6d4");
    ridge(ctx, camX, viewW, viewH, 0.3, 388, 76, "#6d8a5e", "#8cab77");
  } else if (theme === "bamboo") {
    ridge(ctx, camX, viewW, viewH, 0.14, 336, 118, "#7da88e", "#a3c4ae");
    ridge(ctx, camX, viewW, viewH, 0.3, 392, 88, "#4e7d5a", "#6b9c74");
    // Layered bamboo grove silhouettes (parallax)
    bambooLayer(ctx, camX, viewW, groundY, 0.22, "rgba(84,140,96,0.5)", 300, 13);
    bambooLayer(ctx, camX, viewW, groundY, 0.42, "rgba(52,110,70,0.62)", 356, 17);
    // Mist bands
    ctx.fillStyle = "rgba(240,248,238,0.35)";
    for (let i = 0; i < 3; i++) {
      const my = 300 + i * 52 + Math.sin(time * 0.4 + i * 2) * 5;
      ellipse(ctx, viewW / 2 + Math.sin(time * 0.16 + i) * 60, my, viewW * 0.62, 17);
      ctx.fill();
    }
  } else if (theme === "castle") {
    ridge(ctx, camX, viewW, viewH, 0.14, 336, 118, "#8494b4", "#aab6cc");
    ridge(ctx, camX, viewW, viewH, 0.3, 392, 88, "#5d6d7d", "#7d8d99");
    // Big keep silhouette + long stone wall band
    const castleSpan = 1700;
    const cx0 = 700 - ((camX * 0.4) % castleSpan);
    drawCastle(ctx, cx0, groundY - 4, 210, 0.5);
    drawCastle(ctx, cx0 + castleSpan, groundY - 4, 210, 0.5);
    drawCastle(ctx, cx0 - castleSpan, groundY - 4, 210, 0.5);
    ctx.fillStyle = "rgba(110,118,130,0.55)";
    ctx.fillRect(0, groundY - 58, viewW, 58);
    ctx.strokeStyle = "rgba(70,78,92,0.5)";
    ctx.lineWidth = 2;
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.moveTo(0, groundY - 40 + r * 18);
      ctx.lineTo(viewW, groundY - 40 + r * 18);
      ctx.stroke();
    }
    // White plaster wall + tiled coping along the top of the stone band
    ctx.fillStyle = "rgba(244,239,226,0.75)";
    ctx.fillRect(0, groundY - 84, viewW, 26);
    ctx.fillStyle = "rgba(61,76,99,0.8)";
    ctx.fillRect(0, groundY - 92, viewW, 9);
  } else {
    ridge(ctx, camX, viewW, viewH, 0.14, 336, 118, "#8aa8c4", "#a9c2d8");
    ridge(ctx, camX, viewW, viewH, 0.3, 392, 88, "#64836a", "#7d9c80");
    // Distant castle town silhouettes
    const castleSpan = 1500;
    const cx0 = 660 - ((camX * 0.45) % castleSpan);
    drawCastle(ctx, cx0, groundY - 4, 122, 0.42);
    drawCastle(ctx, cx0 + castleSpan, groundY - 4, 122, 0.42);
    drawCastle(ctx, cx0 - castleSpan, groundY - 4, 122, 0.42);
  }

  // Drifting petals (town/castle) or bamboo leaves. The 野戦 field
  // stays bare: mountains and clouds only.
  ctx.fillStyle = theme === "bamboo" ? "rgba(110,180,110,0.8)" : "rgba(246,183,205,0.85)";
  for (let i = 0; theme !== "field" && i < 26; i++) {
    const speed = 14 + hash(i, 11) * 22;
    const px = (((hash(i, 5) * (viewW + 120) + time * speed - camX * 0.25) % (viewW + 120)) + viewW + 120) % (viewW + 120) - 60;
    const py = ((hash(i, 9) * viewH + time * (10 + hash(i, 13) * 16)) % (viewH + 40)) - 20
      + Math.sin(time * 1.7 + i * 1.9) * 7;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(time * (0.8 + hash(i, 17)) + i);
    ellipse(ctx, 0, 0, 4.6, 2.8);
    ctx.fill();
    ctx.restore();
  }
}

function bambooLayer(
  ctx: Ctx, camX: number, viewW: number, groundY: number,
  parallax: number, color: string, maxH: number, spacing: number,
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  const start = Math.floor((camX * parallax) / spacing) - 1;
  const count = Math.ceil(viewW / spacing) + 3;
  for (let i = 0; i < count; i++) {
    const idx = start + i;
    const x = idx * spacing - camX * parallax + hash(idx, parallax * 100) * 7;
    const h = maxH * (0.62 + hash(idx * 3, 7) * 0.5);
    const w = 5 + hash(idx, 11) * 4;
    ctx.fillRect(x - w / 2, groundY - h, w, h);
    // Node rings
    ctx.globalAlpha = 0.55;
    for (let ny = groundY - h + 34; ny < groundY - 8; ny += 42) {
      ctx.fillRect(x - w / 2 - 1, ny, w + 2, 2.4);
    }
    ctx.globalAlpha = 1;
    // Leaf tufts near the top
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    for (let l = 0; l < 4; l++) {
      const ly = groundY - h + 8 + l * 22;
      const dir = l % 2 === 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x, ly);
      ctx.quadraticCurveTo(x + dir * 17, ly - 9, x + dir * 30, ly + 3);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function ridge(
  ctx: Ctx, camX: number, viewW: number, viewH: number,
  parallax: number, baseY: number, amp: number, color: string, light: string,
) {
  ctx.beginPath();
  ctx.moveTo(-4, viewH);
  const peaks: [number, number][] = [];
  for (let x = -4; x <= viewW + 24; x += 24) {
    const wx = x + camX * parallax;
    const y = baseY - Math.abs(Math.sin(wx * 0.0042 + parallax * 9) * amp) - Math.sin(wx * 0.013) * 16;
    peaks.push([x, y]);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(viewW + 4, viewH);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, baseY - amp, 0, viewH);
  g.addColorStop(0, light);
  g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.fill();
  // Ridge highlight
  ctx.beginPath();
  peaks.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

// Tiered castle keep: stone base, white walls, upturned tiled roofs.
export function drawCastle(ctx: Ctx, cx: number, bottom: number, h: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, bottom);
  const u = h / 100;
  ctx.scale(u, u);
  // Stone base
  poly(ctx, [[-46, 0], [46, 0], [36, -26], [-36, -26]], "#8d9299");
  ctx.strokeStyle = "rgba(70,76,86,0.55)";
  ctx.lineWidth = 1.4;
  for (let r = 0; r < 3; r++) {
    ctx.beginPath();
    ctx.moveTo(-44 + r * 3, -7 - r * 7);
    ctx.lineTo(44 - r * 3, -7 - r * 7);
    ctx.stroke();
  }
  const tier = (w: number, y0: number, wallH: number, roofW: number) => {
    // white wall
    ctx.fillStyle = "#f4efe2";
    ctx.fillRect(-w / 2, y0 - wallH, w, wallH);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-w / 2, y0 - wallH, w, wallH);
    // windows
    ctx.fillStyle = "#33415e";
    const n = Math.max(2, Math.round(w / 18));
    for (let i = 0; i < n; i++) {
      const wx = -w / 2 + ((i + 0.5) * w) / n;
      ctx.fillRect(wx - 3, y0 - wallH + 5, 6, 8);
    }
    // roof with upturned eaves
    const ry = y0 - wallH;
    poly(ctx, [
      [-roofW / 2, ry - 2], [-roofW / 2 + 5, ry - 9], [-roofW * 0.22, ry - 13],
      [0, ry - 15], [roofW * 0.22, ry - 13], [roofW / 2 - 5, ry - 9], [roofW / 2, ry - 2],
      [roofW / 2 - 8, ry + 2], [-roofW / 2 + 8, ry + 2],
    ], "#3d4c63");
  };
  tier(62, -26, 20, 78);
  tier(48, -58, 17, 62);
  tier(34, -86, 14, 48);
  // Golden shachihoko-ish finial
  ctx.fillStyle = "#d4a017";
  ellipse(ctx, 0, -104, 3.4, 5);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Terrain: world-space patterns (no tile seams).
// ---------------------------------------------------------------------------
export interface SolidShape {
  x: number; y: number; w: number; h: number; kind: string;
  /** Legacy grass flag; ignored since grass blocks were retired. */
  cap?: boolean; style?: string;
  /** Slope surface offsets from y at the left / right edges. */
  slope?: { left: number; right: number };
}

export function drawGroundCanvas(
  ctx: Ctx, s: SolidShape, camX: number, viewW: number, _time: number,
  // Exposed top-edge segments [x0, x1] (world px): parts of the top
  // surface not covered by another solid resting on this one. Only
  // these get the lighter surface strip, so stacked tiles read as one
  // continuous body. Undefined = whole top.
  capSegments?: [number, number][],
  // Karakuri mansion: slopes (dirt and stone alike) take the wooden
  // plank-floor palette of the surrounding terrain instead of the
  // pale stone / dirt colours, which floated against the dark wood
  // floors. Drawing only -- collision is unchanged.
  woodFloor = false,
) {
  const x0 = Math.max(s.x, camX - 40);
  const x1 = Math.min(s.x + s.w, camX + viewW + 40);
  if (x1 <= x0) return;
  ctx.save();
  ctx.beginPath();
  if (s.slope) {
    // Slope body: below the surface line, down to the bottom edge.
    ctx.moveTo(s.x, s.y + s.slope.left);
    ctx.lineTo(s.x + s.w, s.y + s.slope.right);
    ctx.lineTo(s.x + s.w, s.y + s.h);
    ctx.lineTo(s.x, s.y + s.h);
    ctx.closePath();
  } else {
    ctx.rect(s.x, s.y, s.w, s.h);
  }
  ctx.clip();

  // Everything below is keyed on WORLD coordinates, never on this
  // solid's own top edge: editor tiles stacked or lined up in any
  // arrangement (and preset ground meeting editor ground) share the
  // same gradient, strata and speckle phase at the same world y, so
  // no seam line or colour step shows between neighbours. Grass is
  // never drawn -- grass-bearing blocks were retired; the exposed
  // surface gets a bare topsoil / dressed-stone strip instead.
  const segments = (capSegments ?? [[s.x, s.x + s.w]])
    .map(([a, b]) => [Math.max(a, x0), Math.min(b, x1)] as [number, number])
    .filter(([a, b]) => b > a);

  if (woodFloor) {
    // Same palette as drawWoodFloorCanvas (top boards #a97a42 over a
    // #8a653c -> #4c3822 body), keyed on world coordinates like the
    // dirt / stone bodies so a slope meeting a wood floor tile shows
    // no colour step.
    const g = ctx.createLinearGradient(0, 0, 0, 720);
    g.addColorStop(0, "#966f42");
    g.addColorStop(0.62, "#75552f");
    g.addColorStop(1, "#4c3822");
    ctx.fillStyle = g;
    ctx.fillRect(s.x, s.y, s.w, s.h);
    // Body plank seams on a world-Y lattice + support beams, as on
    // the flat wood floor.
    ctx.strokeStyle = "rgba(40,26,14,0.45)";
    ctx.lineWidth = 1.8;
    for (let py = Math.ceil(s.y / 30) * 30; py < s.y + s.h; py += 30) {
      ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke();
    }
    const beamW = 192;
    for (let bx = Math.floor(x0 / beamW) * beamW; bx < x1; bx += beamW) {
      ctx.fillStyle = "rgba(56,40,24,0.55)";
      ctx.fillRect(bx, s.y, 12, s.h);
    }
  } else if (s.kind === "stone") {
    const g = ctx.createLinearGradient(0, 0, 0, 720);
    g.addColorStop(0, "#a7adb6");
    g.addColorStop(0.62, "#8f959f");
    g.addColorStop(1, "#6f767f");
    ctx.fillStyle = g;
    ctx.fillRect(s.x, s.y, s.w, s.h);
    // Ashlar stone rows, offset per row, keyed on world coordinates.
    const rowH = 26;
    const colW = 52;
    const rowStart = Math.floor(s.y / rowH);
    const rowEnd = Math.ceil((s.y + s.h) / rowH);
    for (let r = rowStart; r <= rowEnd; r++) {
      const ry = r * rowH;
      const offset = ((r % 2) + 2) % 2 === 0 ? 0 : colW / 2;
      const colStart = Math.floor((x0 - offset) / colW);
      const colEnd = Math.ceil((x1 - offset) / colW);
      for (let c = colStart; c <= colEnd; c++) {
        const bx = c * colW + offset;
        const shade = hash(c * 3 + r * 57, r * 13);
        ctx.fillStyle = shade > 0.66 ? "rgba(255,255,255,0.10)" : shade < 0.33 ? "rgba(40,48,60,0.12)" : "rgba(255,255,255,0.03)";
        ctx.fillRect(bx + 1.5, ry + 1.5, colW - 3, rowH - 3);
        // speckles
        ctx.fillStyle = "rgba(52,60,72,0.35)";
        for (let k = 0; k < 4; k++) {
          const sx = bx + 5 + hash(c * 31 + k, r * 7) * (colW - 10);
          const sy = ry + 4 + hash(c * 17, r * 29 + k) * (rowH - 8);
          ctx.fillRect(sx, sy, 2.2, 2.2);
        }
      }
      ctx.fillStyle = "rgba(58,66,78,0.75)";
      ctx.fillRect(x0, ry - 1, x1 - x0, 2);
    }
    // vertical mortar joints
    ctx.fillStyle = "rgba(58,66,78,0.6)";
    for (let r = rowStart; r <= rowEnd; r++) {
      const offset = ((r % 2) + 2) % 2 === 0 ? 0 : colW / 2;
      const colStart = Math.floor((x0 - offset) / colW);
      const colEnd = Math.ceil((x1 - offset) / colW);
      for (let c = colStart; c <= colEnd; c++) {
        ctx.fillRect(c * colW + offset - 1, r * rowH, 2, rowH);
      }
    }
  } else {
    // Dirt body, shaded by world depth only.
    const g = ctx.createLinearGradient(0, 0, 0, 720);
    g.addColorStop(0, "#a37c4e");
    g.addColorStop(0.62, "#8a653e");
    g.addColorStop(1, "#644628");
    ctx.fillStyle = g;
    ctx.fillRect(s.x, s.y, s.w, s.h);
    // Wavy strata bands on a world-Y lattice -- the same band crosses
    // every tile at the same height, so stacked rows stay continuous.
    const bandGap = 34;
    const bandStart = Math.floor(s.y / bandGap);
    const bandEnd = Math.ceil((s.y + s.h) / bandGap);
    for (let band = bandStart; band <= bandEnd; band++) {
      const by = band * bandGap + 17;
      ctx.beginPath();
      for (let x = x0; x <= x1; x += 16) {
        const y = by + Math.sin(x * 0.018 + band * 2.1) * 5 + Math.sin(x * 0.05 + band) * 2;
        if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = ((band % 2) + 2) % 2 === 0
        ? "rgba(70,48,26,0.35)" : "rgba(196,158,104,0.28)";
      ctx.lineWidth = 7;
      ctx.stroke();
    }
    // Pebbles & speckles on a world grid (no bare band under the top
    // edge: a covered tile must look identical to the body below it;
    // the exposed-surface strip below covers the top few px anyway).
    const cell = 30;
    const cx0 = Math.floor(x0 / cell);
    const cx1 = Math.ceil(x1 / cell);
    const cy0 = Math.floor(s.y / cell);
    const cy1 = Math.ceil((s.y + s.h) / cell);
    for (let gy = cy0; gy <= cy1; gy++) {
      for (let gx = cx0; gx <= cx1; gx++) {
        const h1 = hash(gx * 3, gy * 7);
        const px = gx * cell + h1 * (cell - 8) + 4;
        const py = gy * cell + hash(gx, gy * 11) * (cell - 8) + 4;
        if (h1 > 0.72) {
          ctx.fillStyle = "rgba(120,124,130,0.8)";
          ellipse(ctx, px, py, 4.5 + h1 * 3, 3 + h1 * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.25)";
          ellipse(ctx, px - 1.5, py - 1.2, 2.4, 1.4);
          ctx.fill();
        } else {
          ctx.fillStyle = h1 > 0.4 ? "rgba(60,40,20,0.4)" : "rgba(205,170,118,0.4)";
          ellipse(ctx, px, py, 2.6, 1.8);
          ctx.fill();
        }
      }
    }
  }

  // Exposed surface strip (bare topsoil / dressed stone, never
  // grass): only where nothing rests on top, so a tile buried under
  // its neighbour shows no line at the joint at all.
  const stone = s.kind === "stone";
  const surfFill = woodFloor ? "#a97a42" : stone ? "#aeb4bc" : "#9a7448";
  const surfLine = woodFloor ? "rgba(255,240,210,0.55)"
    : stone ? "#d3d8de" : "#c39a63";
  if (s.slope) {
    const surfY = (x: number) =>
      s.y + s.slope!.left + (s.slope!.right - s.slope!.left) * ((x - s.x) / s.w);
    for (const [segX0, segX1] of segments) {
      ctx.fillStyle = surfFill;
      ctx.beginPath();
      ctx.moveTo(segX0, surfY(segX0));
      ctx.lineTo(segX1, surfY(segX1));
      ctx.lineTo(segX1, surfY(segX1) + 11);
      ctx.lineTo(segX0, surfY(segX0) + 11);
      ctx.closePath();
      ctx.fill();
      if (woodFloor) {
        // Board edge under the surface strip, like the flat floor's
        // seam under its top boards (no scalloped dirt edge).
        ctx.strokeStyle = "rgba(40,26,14,0.8)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(segX0, surfY(segX0) + 11);
        ctx.lineTo(segX1, surfY(segX1) + 11);
        ctx.stroke();
      } else {
        for (let x = Math.floor(segX0 / 16) * 16; x <= segX1; x += 16) {
          const r = 7 + hash(x / 16, 3) * 4;
          ellipse(ctx, x + 8, surfY(x + 8) + 10, r, 5);
          ctx.fill();
        }
      }
      ctx.strokeStyle = surfLine;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(segX0, surfY(segX0) + 1);
      ctx.lineTo(segX1, surfY(segX1) + 1);
      ctx.stroke();
    }
  } else {
    for (const [segX0, segX1] of segments) {
      ctx.fillStyle = surfFill;
      ctx.fillRect(segX0, s.y, segX1 - segX0, 10);
      if (!woodFloor) {
        for (let x = Math.floor(segX0 / 16) * 16; x <= segX1; x += 16) {
          const r = 7 + hash(x / 16, 3) * 4;
          ellipse(ctx, x + 8, s.y + 9, r, 5);
          ctx.fill();
        }
      }
      ctx.fillStyle = surfLine;
      ctx.fillRect(segX0, s.y, segX1 - segX0, 3);
    }
  }
  ctx.restore();
}

// Tiled roof slab (瓦屋根): walkable flat top, rows of curved tiles below,
// upturned eave ends. Used for the castle stage roof run and editor roofs.
export function drawRoofCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  if (w < 4 || h < 4) return;
  ctx.save();
  ctx.translate(x, y);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#4a5d7d");
  g.addColorStop(0.4, "#3d4c63");
  g.addColorStop(1, "#2c3850");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Tile columns: vertical ribs with scalloped row ends
  const tw = 22;
  for (let px = 0; px < w; px += tw) {
    const seg = Math.min(tw, w - px);
    ctx.fillStyle = "rgba(255,255,255,0.13)";
    ctx.fillRect(px + 2, 2, 4, h - 6);
    ctx.fillStyle = "rgba(16,24,40,0.55)";
    ctx.fillRect(px + seg - 3, 2, 3, h - 6);
    // Round tile-end (軒丸瓦) along the eave. The last column can be a
    // sliver (roof widths are not multiples of tw); arc() throws on a
    // negative radius, so skip tile-ends that don't fit and clamp the rest.
    if (seg < 6) continue;
    ctx.beginPath();
    ctx.arc(px + seg / 2, h - 5, Math.max(1, Math.min(6, seg / 2 - 1)), 0, Math.PI * 2);
    ctx.fillStyle = "#54688a";
    ctx.fill();
    ctx.strokeStyle = "rgba(16,24,40,0.7)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px + seg / 2, h - 5, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = "#d9dee6";
    ctx.fill();
  }
  // Horizontal tile rows
  ctx.strokeStyle = "rgba(16,24,40,0.5)";
  ctx.lineWidth = 2;
  for (let ry = 13; ry < h - 8; ry += 13) {
    ctx.beginPath();
    ctx.moveTo(0, ry);
    ctx.lineTo(w, ry);
    ctx.stroke();
  }
  // Ridge highlight + outline + upturned eave tips
  ctx.fillStyle = "rgba(230,238,248,0.75)";
  ctx.fillRect(0, 0, w, 3);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  poly(ctx, [[-3, h - 2], [7, h - 2], [-3, h - 13]], "#3d4c63");
  poly(ctx, [[w + 3, h - 2], [w - 7, h - 2], [w + 3, h - 13]], "#3d4c63");
  ctx.restore();
}

// Plaster castle wall (漆喰壁) on a stone base, with loopholes (狭間).
// Backdrop walls are background scenery (no collision): a pale blue-grey
// wash and softer outline set them behind the actors, and the tiled roof
// slab resting on the top edge completes the building.
export function drawWallCanvas(ctx: Ctx, x: number, y: number, w: number, h: number, backdrop = false) {
  if (w < 4 || h < 4) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const baseH = Math.min(64, h * 0.42);
  // Plaster upper wall
  const g = ctx.createLinearGradient(0, y, 0, y + h - baseH);
  g.addColorStop(0, "#f7f2e4");
  g.addColorStop(1, "#e6dcc4");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h - baseH);
  // Loopholes: round + triangular alternating
  const n = Math.max(1, Math.floor(w / 58));
  for (let i = 0; i < n; i++) {
    const lx = x + ((i + 0.5) * w) / n;
    const ly = y + Math.min(38, (h - baseH) * 0.42);
    ctx.fillStyle = "#33415e";
    if (i % 2 === 0) {
      ellipse(ctx, lx, ly, 6, 7.5);
      ctx.fill();
    } else {
      poly(ctx, [[lx, ly - 9], [lx + 7, ly + 7], [lx - 7, ly + 7]], "#33415e", false);
    }
    ctx.strokeStyle = "rgba(90,80,60,0.6)";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(lx - 10, ly - 12, 20, 24);
  }
  // Weather streaks
  ctx.fillStyle = "rgba(170,156,124,0.25)";
  for (let i = 0; i < Math.ceil(w / 34); i++) {
    const sx = x + hash(i, y) * w;
    ctx.fillRect(sx, y + 6, 3, (h - baseH) * (0.3 + hash(i, 5) * 0.5));
  }
  // Stone base
  const by = y + h - baseH;
  ctx.fillStyle = "#8d9299";
  ctx.fillRect(x, by, w, baseH);
  const rowH = 21;
  const colW = 44;
  for (let r = 0; r * rowH < baseH; r++) {
    const offset = r % 2 === 0 ? 0 : colW / 2;
    for (let cx = x - colW + offset; cx < x + w; cx += colW) {
      const shade = hash(cx * 0.1 + r * 31, y);
      ctx.fillStyle = shade > 0.6 ? "rgba(255,255,255,0.12)" : shade < 0.35 ? "rgba(40,48,60,0.14)" : "rgba(255,255,255,0.04)";
      ctx.fillRect(cx + 1.5, by + r * rowH + 1.5, colW - 3, rowH - 3);
    }
    ctx.fillStyle = "rgba(58,66,78,0.75)";
    ctx.fillRect(x, by + r * rowH - 1, w, 2);
  }
  if (backdrop) {
    // Aerial-perspective wash: pushes the wall behind the action.
    ctx.fillStyle = "rgba(168,188,216,0.24)";
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
  // Tiled coping on top (mostly hidden under the roof slab's eaves)
  ctx.fillStyle = backdrop ? "#54657f" : "#3d4c63";
  ctx.fillRect(x - 3, y - 2, w + 6, 8);
  ctx.fillStyle = "rgba(230,238,248,0.6)";
  ctx.fillRect(x - 3, y - 2, w + 6, 2.4);
  ctx.strokeStyle = backdrop ? "rgba(84,98,122,0.6)" : OUTLINE;
  ctx.lineWidth = backdrop ? 1.6 : 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
}

// Front-facing crate, drawn exactly inside its collision box: flat bottom
// edge flush with the ground (or the crate below).
export function drawCrateCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x, y);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#c89a5e");
  g.addColorStop(1, "#a97a42");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Vertical planks + grain
  const planks = 3;
  for (let i = 0; i < planks; i++) {
    const px = (i * w) / planks;
    if (i > 0) {
      ctx.fillStyle = "rgba(90,58,28,0.55)";
      ctx.fillRect(px - 1, 2, 2, h - 4);
    }
    ctx.strokeStyle = "rgba(122,82,40,0.5)";
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 2; k++) {
      const gx = px + 6 + hash(x + i * 7, k * 13) * (w / planks - 12);
      ctx.beginPath();
      ctx.moveTo(gx, 5);
      ctx.bezierCurveTo(gx + 2, h * 0.35, gx - 2, h * 0.65, gx + 1, h - 5);
      ctx.stroke();
    }
  }
  // Diagonal brace
  ctx.save();
  ctx.beginPath();
  ctx.rect(4, 4, w - 8, h - 8);
  ctx.clip();
  ctx.strokeStyle = "#b5854c";
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(2, h - 2);
  ctx.lineTo(w - 2, 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(90,58,28,0.65)";
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(2, h - 7); ctx.lineTo(w - 7, 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(7, h - 2); ctx.lineTo(w - 2, 7); ctx.stroke();
  ctx.restore();
  // Frame
  ctx.strokeStyle = "#8a5f30";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  // Top highlight + bottom contact shading (inside the box, never below)
  ctx.fillStyle = "rgba(255,236,200,0.5)";
  ctx.fillRect(2, 2, w - 4, 3);
  ctx.fillStyle = "rgba(70,44,18,0.45)";
  ctx.fillRect(2, h - 5, w - 4, 3);
  // Nails
  ctx.fillStyle = "#4a4238";
  for (const [nx, ny] of [[7, 7], [w - 7, 7], [7, h - 7], [w - 7, h - 7]] as const) {
    ellipse(ctx, nx, ny, 2, 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Trap-crate markings drawn over a normal crate: red X, a powder keg
 * band and a fuse cord on top. fuse01 = null while unlit; once lit it
 * counts 1 -> 0 and the crate flashes faster as the blast nears.
 */
export function drawTrapCrateOverlay(
  ctx: Ctx, x: number, y: number, w: number, h: number,
  fuse01: number | null, time: number,
) {
  ctx.save();
  ctx.translate(x, y);
  if (fuse01 !== null) {
    const flash = Math.sin(time * (26 + (1 - fuse01) * 40)) > 0;
    if (flash) {
      ctx.fillStyle = "rgba(255,70,40,0.4)";
      ctx.fillRect(1, 1, w - 2, h - 2);
    }
  }
  // Red X across the face
  ctx.strokeStyle = "#c0392b";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(9, 9); ctx.lineTo(w - 9, h - 9);
  ctx.moveTo(w - 9, 9); ctx.lineTo(9, h - 9);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,220,190,0.85)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(9, 9); ctx.lineTo(w - 9, h - 9);
  ctx.moveTo(w - 9, 9); ctx.lineTo(9, h - 9);
  ctx.stroke();
  // Iron band + rivets (powder keg feel)
  ctx.fillStyle = "#4c4f55";
  ctx.fillRect(1, h / 2 - 4, w - 2, 8);
  ctx.fillStyle = "#d9dee6";
  for (const rx of [8, w / 2, w - 8]) {
    ellipse(ctx, rx, h / 2, 2.2, 2.2);
    ctx.fill();
  }
  // Fuse cord curling out of the top, spark at the tip once lit
  ctx.strokeStyle = "#e8dcc0";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, 2);
  ctx.quadraticCurveTo(w / 2 + 9, -8, w / 2 + 16, -5);
  ctx.stroke();
  if (fuse01 !== null) {
    const sx = w / 2 + 16, sy = -5;
    const r = 4.5 + Math.sin(time * 42) * 1.8;
    ctx.fillStyle = "#ffd75e";
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + time * 9;
      const rr2 = i % 2 === 0 ? r * 1.9 : r * 0.8;
      const px = sx + Math.cos(a) * rr2;
      const py = sy + Math.sin(a) * rr2;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff6e0";
    ellipse(ctx, sx, sy, 2.6, 2.6);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Falling spike （落下とげ）: an iron stake with barbs. cx = centre,
 * top = top edge. state: hanging / shaking (telegraph) / falling /
 * stuck (embedded) / raising (winched back up). The chain is drawn
 * in every state except falling, when it has slipped its catch.
 */
export function drawDropSpikeCanvas(
  ctx: Ctx, cx: number, top: number, state: string, time: number, alpha = 1,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, top);
  {
    // Chain up out of frame, drawn in EVERY state — hanging, shaking,
    // falling, stuck and raising — so the spike never looks detached
    // from its winch. Below the hanging spot the chain runs the whole
    // way up; the wooden bracket only shows at the top.
    const atTop = state === "hanging" || state === "shaking";
    ctx.strokeStyle = "#4c4f55";
    ctx.lineWidth = 3.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, atTop ? -170 : -640);
    ctx.lineTo(0, 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Chain links over the dashes so it reads as a chain, not a rope.
    ctx.strokeStyle = "rgba(30,34,40,0.85)";
    ctx.lineWidth = 1.6;
    const chainTop = atTop ? -170 : -640;
    for (let ly = -12; ly > chainTop; ly -= 18) {
      ctx.beginPath();
      ctx.ellipse(0, ly, 3.4, 5.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (atTop) {
      ctx.fillStyle = "#5d4023";
      ctx.fillRect(-17, -6, 34, 8);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(-17, -6, 34, 8);
    }
  }
  const wobble = state === "shaking" ? Math.sin(time * 46) * 0.05 : 0;
  ctx.rotate(wobble);
  // Iron head block
  const g = ctx.createLinearGradient(-15, 0, 15, 0);
  g.addColorStop(0, "#5a6068");
  g.addColorStop(0.5, "#9aa2ac");
  g.addColorStop(1, "#4c5258");
  ctx.fillStyle = g;
  rr(ctx, -15, 0, 30, 17, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#c0392b";
  ctx.fillRect(-15, 11, 30, 5);
  // Main stake + side barbs
  const stake = (ox: number, len: number, wid: number) => {
    const sg = ctx.createLinearGradient(ox - wid, 0, ox + wid, 0);
    sg.addColorStop(0, "#6d747c");
    sg.addColorStop(0.5, "#dfe7ee");
    sg.addColorStop(1, "#596068");
    poly(ctx, [[ox - wid, 15], [ox, 15 + len], [ox + wid, 15]], "#c8d2dc");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(ox - wid, 15); ctx.lineTo(ox, 15 + len); ctx.lineTo(ox + wid, 15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.7;
    ctx.stroke();
  };
  stake(-10, 30, 4.6);
  stake(10, 30, 4.6);
  stake(0, 46, 7);
  // Rivets
  ctx.fillStyle = "#2e3238";
  for (const rx of [-9, 0, 9]) {
    ellipse(ctx, rx, 6, 2, 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Pop-up stakes （出現棘）: iron plate anchored in a 48x48 cell at
 * (x, y), three stakes thrusting out in `dir`. ext01 0 = fully hidden
 * (only the plate + slots show), 1 = fully extended. Full reach is
 * lengthTiles blocks minus the plate inset (default 3 tiles = 136px;
 * 1 tile = the old 40px), editor-adjustable per spike.
 */
export function drawPopSpikeCanvas(
  ctx: Ctx, x: number, y: number, dir: "up" | "down" | "left" | "right",
  ext01: number, warning: boolean, lengthTiles = 3,
) {
  ctx.save();
  ctx.translate(x + 24, y + 24);
  const ang = dir === "up" ? 0 : dir === "right" ? Math.PI / 2
    : dir === "down" ? Math.PI : -Math.PI / 2;
  ctx.rotate(ang);
  // Local frame: stakes thrust toward -y from the plate at y=+16..24.
  const ext = Math.max(0, Math.min(1, ext01)) *
    (Math.min(4, Math.max(1, lengthTiles)) * 48 - 8);
  for (const ox of [-15, 0, 15]) {
    if (ext <= 0.5) break;
    const sg = ctx.createLinearGradient(ox - 5, 0, ox + 5, 0);
    sg.addColorStop(0, "#6d747c");
    sg.addColorStop(0.5, "#e6eef6");
    sg.addColorStop(1, "#596068");
    ctx.fillStyle = sg;
    // Long stake: parallel shaft tapering to the point, so a 3-4
    // block reach still reads as a solid iron spike.
    const shoulder = 18 - ext * 0.78;
    ctx.beginPath();
    ctx.moveTo(ox - 5, 18);
    ctx.lineTo(ox - 2.4, shoulder);
    ctx.lineTo(ox, 18 - ext);
    ctx.lineTo(ox + 2.4, shoulder);
    ctx.lineTo(ox + 5, 18);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Segment rings every block along the shaft.
    ctx.strokeStyle = "rgba(38,48,63,0.55)";
    ctx.lineWidth = 1.4;
    for (let d = 44; d < ext - 14; d += 46) {
      const wHalf = 5 - (d / Math.max(1, ext)) * 2.2;
      ctx.beginPath();
      ctx.moveTo(ox - wHalf, 18 - d);
      ctx.lineTo(ox + wHalf, 18 - d);
      ctx.stroke();
    }
  }
  // Anchor plate with slots + rivets; rim glows while warning.
  const g = ctx.createLinearGradient(0, 12, 0, 26);
  g.addColorStop(0, "#7a6a4c");
  g.addColorStop(1, "#4c3f2a");
  ctx.fillStyle = g;
  rr(ctx, -24, 13, 48, 12, 3);
  ctx.fill();
  ctx.strokeStyle = warning ? "#ff5a3c" : OUTLINE;
  ctx.lineWidth = warning ? 3 : 2;
  ctx.stroke();
  ctx.fillStyle = "#241c10";
  for (const ox of [-15, 0, 15]) ctx.fillRect(ox - 5.5, 14.5, 11, 3.4);
  ctx.fillStyle = "#d9c9a3";
  for (const rx of [-20, 20]) {
    ellipse(ctx, rx, 20, 2.2, 2.2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawBarrelCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x + w / 2, y + h);
  const hw = w / 2;
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(-hw + 3, 0);
    ctx.bezierCurveTo(-hw - 4, -h * 0.35, -hw - 4, -h * 0.65, -hw + 3, -h + 4);
    ctx.lineTo(hw - 3, -h + 4);
    ctx.bezierCurveTo(hw + 4, -h * 0.65, hw + 4, -h * 0.35, hw - 3, 0);
    ctx.closePath();
  };
  const g = ctx.createLinearGradient(-hw, 0, hw, 0);
  g.addColorStop(0, "#8a5f30");
  g.addColorStop(0.5, "#c08d4e");
  g.addColorStop(1, "#7d5527");
  body();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  body();
  ctx.clip();
  ctx.strokeStyle = "rgba(90,58,28,0.55)";
  ctx.lineWidth = 1.6;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * (w / 5.4), 0);
    ctx.quadraticCurveTo(i * (w / 4.6), -h / 2, i * (w / 5.4), -h);
    ctx.stroke();
  }
  ctx.fillStyle = "#4c4f55";
  ctx.fillRect(-hw - 5, -h * 0.78, w + 10, 6);
  ctx.fillRect(-hw - 5, -h * 0.24, w + 10, 6);
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(-hw - 5, -h * 0.78, w + 10, 2);
  ctx.fillRect(-hw - 5, -h * 0.24, w + 10, 2);
  ctx.restore();
  body();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ellipse(ctx, 0, -h + 4, hw - 3, 5);
  ctx.fillStyle = "#d9b078";
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// Wooden one-way platform: planks on a beam with scaffold legs
// reaching one tile below the top; top is flush.
export function drawPlatformCanvas(ctx: Ctx, x: number, y: number, w: number, style: string = "wood") {
  ctx.save();
  ctx.translate(x, y);
  if (style === "bridge") {
    // Suspension bridge: rope handrails on end posts, plank deck with gaps.
    ctx.strokeStyle = "#6d4a26";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    for (const px of [3, w - 3]) {
      ctx.beginPath();
      ctx.moveTo(px, 16);
      ctx.lineTo(px, -52);
      ctx.stroke();
      ctx.fillStyle = "#c0392b";
      ellipse(ctx, px, -55, 4.6, 4.6);
      ctx.fill();
    }
    // Sagging ropes (two heights) + hangers
    for (const [ry, sag] of [[-50, 15], [-26, 11]] as const) {
      ctx.strokeStyle = "#a98a5c";
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(3, ry);
      ctx.quadraticCurveTo(w / 2, ry + sag * 2, w - 3, ry);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(140,112,72,0.85)";
    ctx.lineWidth = 2.2;
    const hangers = Math.max(2, Math.floor(w / 42));
    for (let i = 1; i < hangers; i++) {
      const hx = (i * w) / hangers;
      const t = hx / w;
      const ropeY = -50 + 30 * 2 * t * (1 - t) * 1.0;
      ctx.beginPath();
      ctx.moveTo(hx, ropeY);
      ctx.lineTo(hx, 2);
      ctx.stroke();
    }
    // Deck planks with small gaps
    const pw = 30;
    for (let px = 0; px < w; px += pw) {
      const seg = Math.min(pw - 4, w - px);
      if (seg <= 2) continue;
      const g = ctx.createLinearGradient(0, 0, 0, 11);
      g.addColorStop(0, "#d9ab6d");
      g.addColorStop(1, "#9a6c38");
      ctx.fillStyle = g;
      ctx.fillRect(px, 0, seg, 10);
      ctx.strokeStyle = "rgba(90,58,28,0.8)";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px + 0.7, 0.7, seg - 1.4, 8.6);
    }
    // Under-deck ropes
    ctx.strokeStyle = "#8a6f45";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 13);
    ctx.quadraticCurveTo(w / 2, 24, w, 13);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // Scaffold braces under the beam: an X (cross brace) per tile,
  // running from under the beam (y=10) down to y=48 -- one full tile
  // below the board's top. Boards stacked a tile apart therefore
  // stand on the board below like a yagura (watchtower scaffold)
  // with a lattice of X braces, and a board one tile above the
  // ground plants its feet on the ground. (This replaced an
  // inverted-V-plus-rung brace that read as the letter A.) Drawing
  // only: collision stays the board's top surface (one-way), the
  // braces have no hitbox, and where they overlap terrain they
  // simply read as posts in front of / planted into it.
  ctx.strokeStyle = "#6d4a26";
  ctx.lineWidth = 5.5;
  ctx.lineCap = "round";
  const brackets = Math.max(1, Math.round(w / 48));
  const half = Math.max(10, Math.min(20, w / brackets / 2 - 5));
  for (let i = 0; i < brackets; i++) {
    const bx = ((i + 0.5) * w) / brackets;
    ctx.beginPath();
    ctx.moveTo(bx - half, 10);
    ctx.lineTo(bx + half, 48);
    ctx.moveTo(bx + half, 10);
    ctx.lineTo(bx - half, 48);
    ctx.stroke();
    // Bolt where the two diagonals cross.
    ctx.fillStyle = "#4a4238";
    ellipse(ctx, bx, 29, 3, 3);
    ctx.fill();
  }
  // Beam
  ctx.fillStyle = "#7d5527";
  ctx.fillRect(0, 8, w, 9);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(0, 8, w, 9);
  // Planks
  const pw = 34;
  for (let px = 0; px < w; px += pw) {
    const seg = Math.min(pw, w - px);
    const g = ctx.createLinearGradient(0, 0, 0, 10);
    g.addColorStop(0, "#d9ab6d");
    g.addColorStop(1, "#b5854c");
    ctx.fillStyle = g;
    ctx.fillRect(px, 0, seg, 9);
    ctx.strokeStyle = "rgba(90,58,28,0.7)";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px + 0.7, 0.7, seg - 1.4, 7.6);
    ctx.fillStyle = "#4a4238";
    ellipse(ctx, px + 5, 4.5, 1.6, 1.6); ctx.fill();
    ellipse(ctx, px + seg - 5, 4.5, 1.6, 1.6); ctx.fill();
  }
  ctx.fillStyle = "rgba(255,240,210,0.55)";
  ctx.fillRect(0, 0, w, 2.4);
  ctx.restore();
}

export function drawWaterCanvas(
  ctx: Ctx, x: number, y: number, w: number, h: number, time: number,
) {
  ctx.save();
  const g = ctx.createLinearGradient(0, y, 0, y + h + 30);
  g.addColorStop(0, "rgba(96,178,226,0.92)");
  g.addColorStop(1, "rgba(38,104,168,0.95)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y + h + 30);
  ctx.lineTo(x, y + 4);
  for (let px = 0; px <= w; px += 12) {
    ctx.lineTo(x + px, y + 4 + Math.sin(px * 0.09 + time * 3.2) * 3);
  }
  ctx.lineTo(x + w, y + h + 30);
  ctx.closePath();
  ctx.fill();
  // Keep the white sparkle waves and bubbles inside the water rectangle —
  // unclipped, the drifting sparkle lines spill onto the stone banks.
  ctx.beginPath();
  ctx.rect(x, y, w, h + 30);
  ctx.clip();
  // Surface sparkle lines
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  for (let i = 0; i < Math.ceil(w / 46); i++) {
    const sx = x + ((i * 46 + time * 26) % (w + 30)) - 15;
    const sy = y + 12 + hash(i, 4) * 14;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + 16 + hash(i, 8) * 12, sy);
    ctx.stroke();
  }
  // Bubbles
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = 0; i < 8; i++) {
    const bx = x + hash(i, 31) * w;
    const by = y + h - ((time * (9 + hash(i, 3) * 10) + hash(i, 7) * 60) % (h + 16));
    ellipse(ctx, bx, by, 2.4, 2.4);
    ctx.fill();
  }
  ctx.restore();
}

// Abatis (逆茂木): sharpened stakes angled toward the enemy, lashed to a log.
export function drawSpikesCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x, y + h);
  // Base log
  rr(ctx, -2, -9, w + 4, 10, 5);
  ctx.fillStyle = "#7d5527";
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  const n = Math.max(3, Math.round(w / 22));
  for (let i = 0; i < n; i++) {
    const bx = ((i + 0.5) * w) / n;
    const lean = (hash(i, x) - 0.5) * 10 - 7;
    const sh = h - 4 + hash(i, 9) * 7;
    poly(ctx, [
      [bx - 5, -4], [bx + lean, -sh], [bx + 5, -4],
    ], i % 2 === 0 ? "#a97a42" : "#96693a");
    ctx.strokeStyle = "rgba(90,58,28,0.6)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bx, -6);
    ctx.lineTo(bx + lean * 0.8, -sh + 8);
    ctx.stroke();
  }
  // Rope lashing
  ctx.strokeStyle = "#c9b083";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(w, -12);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Decor props. Origin: bottom-center at (x, y), height h.
// ---------------------------------------------------------------------------
export function drawDecorCanvas(
  ctx: Ctx, name: string, x: number, y: number, h: number,
  flip: boolean, time: number,
) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  const u = h / 100;
  ctx.scale(u, u);
  switch (name) {
    case "fence": drawFence(ctx); break;
    case "flag": drawFlag(ctx, time, false); break;
    case "nobori": drawFlag(ctx, time, true); break;
    case "pine": drawPine(ctx); break;
    case "sakura": drawSakura(ctx, time); break;
    case "torch": drawTorch(ctx, time); break;
    case "bonfire": drawBonfire(ctx, time); break;
    case "lantern": drawLantern(ctx); break;
    case "gate": drawGate(ctx); break;
    case "chest": drawChest(ctx); break;
    case "bamboo": drawBamboo(ctx, time); break;
    case "yagura": drawYagura(ctx); break;
    case "jinmaku": drawJinmaku(ctx, time); break;
    // Indoor props for the tenshu (stage 4) — background only, no collision.
    case "andon": drawAndon(ctx, time); break;
    case "shokudai": drawShokudai(ctx, time); break;
    case "kakejiku": drawKakejiku(ctx); break;
    case "katanakake": drawKatanakake(ctx); break;
    case "yoroi": drawYoroi(ctx); break;
    case "byobu": drawByobu(ctx); break;
    case "bundai": drawBundai(ctx); break;
    case "bonsai": drawBonsai(ctx); break;
    case "chaki": drawChaki(ctx); break;
    case "hibachi": drawHibachi(ctx, time); break;
    case "fusuma": drawFusuma(ctx); break;
    case "gear": drawGearDecor(ctx, time, x); break;
    default: break;
  }
  ctx.restore();
}

function drawFence(ctx: Ctx) {
  // Bamboo/wood palisade segment
  for (let i = 0; i < 6; i++) {
    const px = -52 + i * 19;
    const ph = 62 + hash(i, 5) * 10;
    const g = ctx.createLinearGradient(px, 0, px + 13, 0);
    g.addColorStop(0, "#a97a42");
    g.addColorStop(0.5, "#c89a5e");
    g.addColorStop(1, "#8a5f30");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, -ph + 8);
    ctx.lineTo(px + 6.5, -ph);
    ctx.lineTo(px + 13, -ph + 8);
    ctx.lineTo(px + 13, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  for (const ry of [-20, -46]) {
    ctx.fillStyle = "#7d5527";
    ctx.fillRect(-56, ry - 4, 112, 8);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-56, ry - 4, 112, 8);
    ctx.strokeStyle = "#c9b083";
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 6; i++) {
      const px = -52 + i * 19 + 6.5;
      ctx.beginPath();
      ctx.moveTo(px - 5, ry - 5);
      ctx.lineTo(px + 5, ry + 5);
      ctx.moveTo(px + 5, ry - 5);
      ctx.lineTo(px - 5, ry + 5);
      ctx.stroke();
    }
  }
}

/**
 * 陣幕 (camp curtain) as background decor: indigo-and-white vertical
 * stripes with red crest roundels on three poles, the same curtain
 * as the 野戦 background's enemy camp, kept as a placeable prop after
 * stage 1's background reverted to 城下 (2026-12-31). The hem hangs a
 * little above the ground so the pole feet and the ground shadow
 * read as planted; no collision (decor layer).
 *
 * Height (2026-12-31): enlarged to match the sakura tree. At the
 * shared decor scale h=108 (u = 1.08) the pole finials top out at
 * -116.7 units ≈ 126px above the base, the same as the sakura
 * canopy top. Colours are muted a step so the bigger curtain stays
 * behind the actors instead of competing with them.
 */
function drawJinmaku(ctx: Ctx, time: number) {
  // Ground shadow first, so the curtain sits on the earth.
  ctx.fillStyle = "rgba(60,45,25,0.16)";
  ellipse(ctx, 0, -2, 88, 6.5);
  ctx.fill();
  // Poles (behind the cloth, feet at the origin line)
  for (const px of [-76, 0, 76]) {
    limb(ctx, px, 0, px, -113, 5, "#7a5a36");
    ctx.fillStyle = "#96703f";
    ellipse(ctx, px, -113, 3.7, 3.7);
    ctx.fill();
    ctx.strokeStyle = "rgba(38,48,63,0.72)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Cloth with a gently waving bottom hem
  const sway = Math.sin(time * 1.3) * 1.6;
  const cloth = () => {
    ctx.beginPath();
    ctx.moveTo(-72, -102);
    ctx.lineTo(72, -102);
    ctx.lineTo(72, -12 + sway);
    ctx.quadraticCurveTo(36, -7 - sway, 0, -11 + sway);
    ctx.quadraticCurveTo(-36, -15 - sway, -72, -10 + sway);
    ctx.closePath();
  };
  cloth();
  ctx.fillStyle = "#e9e2d0";
  ctx.fill();
  ctx.save();
  cloth();
  ctx.clip();
  // Indigo stripes (white bands between them carry the crests)
  ctx.fillStyle = "#46597a";
  for (const sx of [-56, -24, 8, 40]) ctx.fillRect(sx, -102, 16, 98);
  // Soft fold shading at the band boundaries
  ctx.fillStyle = "rgba(38,48,63,0.09)";
  for (let fx = -64; fx <= 64; fx += 16) ctx.fillRect(fx, -102, 2.4, 98);
  // Crest roundels on the white bands
  ctx.fillStyle = "#a84a42";
  for (const cx of [-64, -32, 0, 32, 64]) {
    ellipse(ctx, cx, -57, 7.6, 7.6);
    ctx.fill();
  }
  ctx.fillStyle = "#e9e2d0";
  for (const cx of [-64, -32, 0, 32, 64]) {
    ellipse(ctx, cx, -57, 3.6, 3.6);
    ctx.fill();
  }
  ctx.restore();
  cloth();
  ctx.strokeStyle = "rgba(38,48,63,0.72)";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.stroke();
  // Top rope tying the cloth to the poles
  limb(ctx, -78, -102, 78, -102, 2.6, "#96754a");
  for (const px of [-76, 0, 76]) {
    ctx.strokeStyle = "#6d4f2c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px - 3, -106);
    ctx.lineTo(px + 3, -98);
    ctx.moveTo(px + 3, -106);
    ctx.lineTo(px - 3, -98);
    ctx.stroke();
  }
}

function drawFlag(ctx: Ctx, time: number, nobori: boolean) {
  // Pole. The nobori pole is taller (2026-12-31): at the shared
  // decor scale h=108 its finial tops out at -116.7 units ≈ 126px
  // above the base, the same height as the sakura canopy and the
  // 陣幕 poles. The hata-jirushi flag keeps its previous size.
  const poleTop = nobori ? -113 : -100;
  limb(ctx, 0, 0, 0, poleTop, 5, nobori ? "#7a5a36" : "#6d4a26");
  ctx.fillStyle = nobori ? "#c9a13c" : "#d4a017";
  ellipse(ctx, 0, poleTop - (nobori ? 0 : 2), nobori ? 3.7 : 4, nobori ? 3.7 : 4);
  ctx.fill();
  ctx.strokeStyle = nobori ? "rgba(38,48,63,0.72)" : OUTLINE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const wave = Math.sin(time * 3.4) * 3;
  if (nobori) {
    // Vertical banner hanging from a crossbar, longer than before so
    // the cloth itself reads bigger; muted colours keep it a backdrop.
    limb(ctx, 0, -108, 35, -108, 4, "#7a5a36");
    ctx.beginPath();
    ctx.moveTo(3, -108);
    ctx.lineTo(34, -108);
    ctx.quadraticCurveTo(37 + wave, -64, 32 + wave, -22);
    ctx.lineTo(5, -22);
    ctx.quadraticCurveTo(1, -64, 3, -108);
    ctx.closePath();
    ctx.fillStyle = "#ece5d3";
    ctx.fill();
    ctx.strokeStyle = "rgba(38,48,63,0.72)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#b04a40";
    ctx.fillRect(3, -108, 31, 13);
    ellipse(ctx, 18 + wave * 0.4, -72, 9.5, 9.5);
    ctx.fill();
    ctx.fillStyle = "#ece5d3";
    ellipse(ctx, 18 + wave * 0.4, -72, 4.8, 4.8);
    ctx.fill();
    ctx.fillStyle = "#33506f";
    ctx.fillRect(6, -44, 25, 5);
    ctx.fillRect(6, -35, 25, 5);
  } else {
    // Hata-jirushi style flag
    ctx.beginPath();
    ctx.moveTo(2, -98);
    ctx.quadraticCurveTo(30, -102 + wave, 56, -94 + wave * 1.6);
    ctx.quadraticCurveTo(30, -84 + wave, 2, -76);
    ctx.closePath();
    ctx.fillStyle = "#c0392b";
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#f4efe2";
    ellipse(ctx, 24, -88 + wave * 0.7, 8.5, 8.5);
    ctx.fill();
    ctx.fillStyle = "#c0392b";
    ellipse(ctx, 24, -88 + wave * 0.7, 4.2, 4.2);
    ctx.fill();
  }
}

function drawPine(ctx: Ctx) {
  // Gnarled trunk
  ctx.strokeStyle = "#5d4023";
  ctx.lineCap = "round";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-7, -34, 3, -58);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(-2, -40); ctx.quadraticCurveTo(-24, -50, -38, -62); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, -52); ctx.quadraticCurveTo(24, -58, 38, -70); ctx.stroke();
  const cluster = (cx: number, cy: number, w: number) => {
    for (let i = 0; i < 5; i++) {
      const ox = (hash(cx, i) - 0.5) * w * 0.7;
      const oy = (hash(cy, i * 3) - 0.5) * 12;
      ctx.fillStyle = i % 2 === 0 ? "#2f5d3a" : "#3c7350";
      ellipse(ctx, cx + ox, cy + oy, w * 0.34, 10 + hash(i, cx) * 5);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(140,200,150,0.5)";
    ellipse(ctx, cx - w * 0.12, cy - 6, w * 0.3, 6);
    ctx.fill();
  };
  cluster(-40, -66, 62);
  cluster(40, -74, 66);
  cluster(2, -88, 74);
}

function drawSakura(ctx: Ctx, time: number) {
  ctx.strokeStyle = "#4a3421";
  ctx.lineCap = "round";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(4, -30, -3, -52);
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(-2, -44); ctx.quadraticCurveTo(-26, -56, -40, -70); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -50); ctx.quadraticCurveTo(24, -60, 38, -74); ctx.stroke();
  const pinks = ["#f2a9c4", "#f7c3d6", "#ec93b4", "#fadbe7"];
  const blobs: [number, number, number][] = [
    [-38, -76, 30], [0, -92, 38], [38, -80, 32], [-16, -70, 26], [18, -68, 25], [0, -76, 30],
  ];
  blobs.forEach(([cx, cy, r], bi) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + bi;
      const ox = Math.cos(a) * r * 0.45;
      const oy = Math.sin(a) * r * 0.3;
      ctx.fillStyle = pinks[(bi + i) % pinks.length] ?? "#f2a9c4";
      ellipse(ctx, cx + ox, cy + oy, r * 0.52, r * 0.4);
      ctx.fill();
    }
  });
  // Petals falling from the canopy
  ctx.fillStyle = "rgba(246,183,205,0.9)";
  for (let i = 0; i < 7; i++) {
    const fall = ((time * (7 + hash(i, 3) * 6) + hash(i, 9) * 80) % 78);
    const px = -40 + hash(i, 5) * 80 + Math.sin(time * 1.6 + i * 2.2) * 6;
    ellipse(ctx, px, -84 + fall, 3.6, 2.2);
    ctx.fill();
  }
}

function flame(ctx: Ctx, x: number, y: number, s: number, time: number, seed: number) {
  const flick = 1 + Math.sin(time * 11 + seed) * 0.12 + Math.sin(time * 23 + seed * 2) * 0.06;
  const sway = Math.sin(time * 6 + seed) * 2.4;
  const layers: [string, number, number][] = [
    ["rgba(230,110,40,0.9)", 13, 30],
    ["rgba(245,166,35,0.95)", 9, 22],
    ["rgba(253,224,130,0.98)", 5, 13],
  ];
  for (const [color, w, hgt] of layers) {
    ctx.beginPath();
    ctx.moveTo(x - w * s, y);
    ctx.quadraticCurveTo(x - w * s * 0.7, y - hgt * s * flick * 0.55, x + sway * s, y - hgt * s * flick);
    ctx.quadraticCurveTo(x + w * s * 0.7, y - hgt * s * flick * 0.55, x + w * s, y);
    ctx.quadraticCurveTo(x, y + 4 * s, x - w * s, y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawTorch(ctx: Ctx, time: number) {
  const glow = ctx.createRadialGradient(0, -84, 4, 0, -84, 52);
  glow.addColorStop(0, "rgba(250,190,90,0.4)");
  glow.addColorStop(1, "rgba(250,190,90,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-52, -136, 104, 104);
  limb(ctx, 0, 0, 0, -72, 7, "#6d4a26");
  limb(ctx, -13, 0, 0, -26, 5, "#7d5527");
  limb(ctx, 13, 0, 0, -26, 5, "#7d5527");
  // Iron basket
  poly(ctx, [[-13, -72], [13, -72], [8, -60], [-8, -60]], "#4c4f55");
  flame(ctx, 0, -70, 1, time, 1.7);
}

function drawBonfire(ctx: Ctx, time: number) {
  const glow = ctx.createRadialGradient(0, -34, 4, 0, -34, 62);
  glow.addColorStop(0, "rgba(250,180,80,0.38)");
  glow.addColorStop(1, "rgba(250,180,80,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-62, -96, 124, 124);
  // Stones
  for (let i = 0; i < 6; i++) {
    const sx = -34 + i * 13.5;
    ctx.fillStyle = i % 2 ? "#8d9299" : "#767d88";
    ellipse(ctx, sx, -4, 8.5, 6);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  // Logs
  limb(ctx, -24, -6, 14, -20, 9, "#6d4a26");
  limb(ctx, 24, -6, -14, -20, 9, "#7d5527");
  limb(ctx, -4, -8, 4, -24, 8, "#5d4023");
  flame(ctx, 0, -16, 1.5, time, 4.2);
  flame(ctx, -14, -12, 0.85, time, 8.9);
  flame(ctx, 14, -12, 0.85, time, 2.3);
  // Embers
  ctx.fillStyle = "rgba(253,200,110,0.95)";
  for (let i = 0; i < 6; i++) {
    const rise = ((time * (16 + hash(i, 3) * 14) + hash(i, 7) * 70) % 66);
    ellipse(ctx, (hash(i, 11) - 0.5) * 34 + Math.sin(time * 3 + i * 2.4) * 4, -26 - rise, 1.9, 1.9);
    ctx.fill();
  }
}

function drawLantern(ctx: Ctx) {
  const stone = "#969ca4";
  const dark = "#767d88";
  // Base + pillar
  poly(ctx, [[-17, 0], [17, 0], [12, -10], [-12, -10]], dark);
  ctx.fillStyle = stone;
  ctx.fillRect(-6, -42, 12, 32);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-6, -42, 12, 32);
  poly(ctx, [[-16, -42], [16, -42], [11, -50], [-11, -50]], dark);
  // Light chamber with warm glow
  ctx.fillStyle = stone;
  ctx.fillRect(-13, -72, 26, 22);
  ctx.strokeRect(-13, -72, 26, 22);
  const glow = ctx.createRadialGradient(0, -61, 2, 0, -61, 26);
  glow.addColorStop(0, "rgba(253,214,130,0.95)");
  glow.addColorStop(1, "rgba(253,214,130,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-26, -87, 52, 52);
  ctx.fillStyle = "#fbd67c";
  ctx.fillRect(-7, -68, 14, 14);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-7, -68, 14, 14);
  ctx.beginPath();
  ctx.moveTo(0, -68); ctx.lineTo(0, -54);
  ctx.moveTo(-7, -61); ctx.lineTo(7, -61);
  ctx.stroke();
  // Roof + jewel
  poly(ctx, [[-24, -72], [24, -72], [13, -86], [-13, -86]], dark);
  ctx.fillStyle = stone;
  ellipse(ctx, 0, -91, 5.5, 6.5);
  ctx.fill();
  ctx.stroke();
}

function drawGate(ctx: Ctx) {
  // Castle gate: plastered pillars, dark opening, tiled roof.
  ctx.fillStyle = "#3a2c1e";
  ctx.fillRect(-30, -74, 60, 74);
  // Open wooden doors
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(side * 30, 0);
    ctx.scale(side, 1);
    ctx.fillStyle = "#7d5527";
    ctx.fillRect(0, -70, 17, 70);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(0, -70, 17, 70);
    ctx.strokeStyle = "rgba(70,44,18,0.7)";
    ctx.lineWidth = 1.4;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 5.6, -70);
      ctx.lineTo(i * 5.6, 0);
      ctx.stroke();
    }
    ctx.fillStyle = "#4c4f55";
    ctx.fillRect(0, -58, 17, 5);
    ctx.fillRect(0, -18, 17, 5);
    ctx.restore();
  }
  // Pillars (white plaster, stone foot)
  for (const side of [-1, 1] as const) {
    const px = side * 46;
    ctx.fillStyle = "#f4efe2";
    ctx.fillRect(px - 11, -84, 22, 84);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 11, -84, 22, 84);
    ctx.fillStyle = "#8d9299";
    ctx.fillRect(px - 13, -18, 26, 18);
    ctx.strokeRect(px - 13, -18, 26, 18);
  }
  // Lintel + crest plaque
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(-58, -88, 116, 10);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-58, -88, 116, 10);
  ctx.fillStyle = "#1e3a5f";
  rr(ctx, -13, -86, 26, 20, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f4efe2";
  ellipse(ctx, 0, -76, 6.5, 6.5);
  ctx.fill();
  ctx.fillStyle = "#1e3a5f";
  ellipse(ctx, 0, -76, 3.2, 3.2);
  ctx.fill();
  // Tiled roof
  poly(ctx, [
    [-72, -88], [-64, -100], [-30, -108], [0, -111], [30, -108], [64, -100], [72, -88],
    [60, -84], [-60, -84],
  ], "#3d4c63");
  ctx.strokeStyle = "rgba(20,28,42,0.55)";
  ctx.lineWidth = 1.6;
  for (let i = -5; i <= 5; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 12, -107 + Math.abs(i) * 1.6);
    ctx.lineTo(i * 13.4, -87);
    ctx.stroke();
  }
  ctx.fillStyle = "#d4a017";
  ellipse(ctx, -66, -99, 3.6, 4.6); ctx.fill();
  ellipse(ctx, 66, -99, 3.6, 4.6); ctx.fill();
}

function drawChest(ctx: Ctx) {
  // Treasure chest (decor on the platform)
  const g = ctx.createLinearGradient(0, -46, 0, 0);
  g.addColorStop(0, "#a97a42");
  g.addColorStop(1, "#7d5527");
  ctx.fillStyle = g;
  rr(ctx, -34, -30, 68, 30, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Domed lid
  ctx.beginPath();
  ctx.moveTo(-34, -30);
  ctx.quadraticCurveTo(-34, -50, 0, -50);
  ctx.quadraticCurveTo(34, -50, 34, -30);
  ctx.closePath();
  ctx.fillStyle = "#b5854c";
  ctx.fill();
  ctx.stroke();
  // Iron bands + lock
  ctx.fillStyle = "#4c4f55";
  ctx.fillRect(-26, -49, 7, 49);
  ctx.fillRect(19, -49, 7, 49);
  ctx.fillRect(-34, -33, 68, 6);
  ctx.fillStyle = "#d4a017";
  rr(ctx, -7, -36, 14, 16, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = "#5d4023";
  ellipse(ctx, 0, -30, 2.6, 2.6);
  ctx.fill();
  ctx.fillRect(-1.4, -30, 2.8, 5);
}

// Bamboo cluster: segmented green culms with leaf sprays, gentle sway.
// Local space is 100 units tall (scaled by decor height).
function drawBamboo(ctx: Ctx, time: number) {
  const stalks: [number, number, number][] = [
    [-26, 88, 7], [-13, 100, 8.5], [0, 94, 7.5], [13, 102, 8], [26, 84, 6.5], [6, 76, 6],
  ];
  stalks.forEach(([sx, sh, sw], si) => {
    const sway = Math.sin(time * 1.1 + si * 1.7 + sx) * 2.2;
    const topX = sx + sway;
    const g = ctx.createLinearGradient(sx - sw / 2, 0, sx + sw / 2, 0);
    g.addColorStop(0, "#3e7d4a");
    g.addColorStop(0.45, "#69b455");
    g.addColorStop(1, "#2f6138");
    ctx.beginPath();
    ctx.moveTo(sx - sw / 2, 0);
    ctx.quadraticCurveTo(sx - sw / 2 + sway * 0.4, -sh * 0.55, topX - sw / 2 + 1, -sh);
    ctx.lineTo(topX + sw / 2 - 1, -sh);
    ctx.quadraticCurveTo(sx + sw / 2 + sway * 0.4, -sh * 0.55, sx + sw / 2, 0);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(30,70,40,0.65)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Node rings
    ctx.strokeStyle = "rgba(240,248,220,0.75)";
    ctx.lineWidth = 2;
    for (let ny = -16; ny > -sh + 8; ny -= 17) {
      const t = -ny / sh;
      const cx = sx + sway * t * t;
      ctx.beginPath();
      ctx.moveTo(cx - sw / 2, ny);
      ctx.lineTo(cx + sw / 2, ny);
      ctx.stroke();
    }
    // Leaf sprays
    ctx.lineCap = "round";
    for (let l = 0; l < 5; l++) {
      const ly = -sh + 4 + l * 13;
      const t = -ly / sh;
      const cx = sx + sway * t * t;
      const dir = (l + si) % 2 === 0 ? 1 : -1;
      const len = 17 + hash(si, l) * 10;
      ctx.strokeStyle = l % 2 === 0 ? "#4c9a52" : "#67b86a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, ly);
      ctx.quadraticCurveTo(cx + dir * len * 0.6, ly - 7, cx + dir * len, ly + 4);
      ctx.stroke();
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, ly + 3);
      ctx.quadraticCurveTo(cx - dir * len * 0.5, ly - 3, cx - dir * len * 0.8, ly + 7);
      ctx.stroke();
    }
  });
  // Fallen leaves at the base
  ctx.fillStyle = "rgba(90,150,80,0.7)";
  for (let i = 0; i < 7; i++) {
    ellipse(ctx, -30 + hash(i, 3) * 60, -2 - hash(i, 7) * 3, 5, 1.8);
    ctx.fill();
  }
}

// Turret (櫓): stone base, plaster walls with loopholes, tiled roof.
// Local space is 100 units tall; decor height scales it up.
function drawYagura(ctx: Ctx) {
  // Stone base (trapezoid)
  poly(ctx, [[-40, 0], [40, 0], [31, -30], [-31, -30]], "#8d9299");
  ctx.strokeStyle = "rgba(58,66,78,0.6)";
  ctx.lineWidth = 1.6;
  for (let r = 0; r < 3; r++) {
    ctx.beginPath();
    ctx.moveTo(-38 + r * 3, -9 - r * 9);
    ctx.lineTo(38 - r * 3, -9 - r * 9);
    ctx.stroke();
  }
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 15, -2);
    ctx.lineTo(i * 12.5, -29);
    ctx.stroke();
  }
  // Plaster body
  ctx.fillStyle = "#f4efe2";
  ctx.fillRect(-29, -66, 58, 36);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-29, -66, 58, 36);
  // Dark timber band + windows / loopholes
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(-29, -66, 58, 6);
  ctx.fillStyle = "#33415e";
  ctx.fillRect(-19, -54, 11, 14);
  ctx.fillRect(8, -54, 11, 14);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-19, -54, 11, 14);
  ctx.strokeRect(8, -54, 11, 14);
  ctx.beginPath();
  ctx.moveTo(-13.5, -54); ctx.lineTo(-13.5, -40);
  ctx.moveTo(13.5, -54); ctx.lineTo(13.5, -40);
  ctx.stroke();
  poly(ctx, [[0, -50], [5, -40], [-5, -40]], "#33415e", false);
  // Crest plaque
  ctx.fillStyle = "#1e3a5f";
  ellipse(ctx, 0, -58, 5, 5);
  ctx.fill();
  ctx.fillStyle = "#f4efe2";
  ellipse(ctx, 0, -58, 2.4, 2.4);
  ctx.fill();
  // Tiled roof with upturned eaves
  poly(ctx, [
    [-44, -66], [-36, -79], [-16, -86], [0, -88], [16, -86], [36, -79], [44, -66],
    [34, -62], [-34, -62],
  ], "#3d4c63");
  ctx.strokeStyle = "rgba(20,28,42,0.55)";
  ctx.lineWidth = 1.6;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 9, -85 + Math.abs(i) * 1.8);
    ctx.lineTo(i * 10.2, -65);
    ctx.stroke();
  }
  ctx.fillStyle = "#d4a017";
  ellipse(ctx, -40, -75, 3.4, 4.4); ctx.fill();
  ellipse(ctx, 40, -75, 3.4, 4.4); ctx.fill();
  ellipse(ctx, 0, -91, 3.2, 4.6); ctx.fill();
}

// ---------------------------------------------------------------------------
// Indoor props for the tenshu interior (stage 4). Same decor convention:
// origin bottom-center, local space 100 units tall, scaled by decor height.
// All background dressing — no collision, actors pass in front.
// ---------------------------------------------------------------------------

/** 行灯 andon: wooden-framed paper lamp on short legs, warm glow. */
function drawAndon(ctx: Ctx, time: number) {
  const pulse = 0.85 + Math.sin(time * 5.2) * 0.08 + Math.sin(time * 11.7) * 0.05;
  const glow = ctx.createRadialGradient(0, -52, 4, 0, -52, 62);
  glow.addColorStop(0, `rgba(255,205,110,${0.42 * pulse})`);
  glow.addColorStop(1, "rgba(255,205,110,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-62, -114, 124, 124);
  // Legs + base frame
  ctx.fillStyle = "#4c3319";
  for (const sx of [-24, 24]) ctx.fillRect(sx - 3.5, -16, 7, 16);
  ctx.fillRect(-32, -20, 64, 7);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-32, -20, 64, 7);
  // Paper shade with warm gradient
  const paper = ctx.createLinearGradient(0, -86, 0, -20);
  paper.addColorStop(0, "#fbeec4");
  paper.addColorStop(0.55, "#f7dc9a");
  paper.addColorStop(1, "#eec987");
  ctx.fillStyle = paper;
  ctx.fillRect(-29, -86, 58, 66);
  // Candle silhouette behind the paper
  ctx.fillStyle = "rgba(190,110,40,0.55)";
  ellipse(ctx, 0, -48, 7, 13 * pulse);
  ctx.fill();
  ctx.fillStyle = "rgba(255,240,200,0.8)";
  ellipse(ctx, 0, -46, 3.4, 7 * pulse);
  ctx.fill();
  // Wooden lattice frame
  ctx.strokeStyle = "#5d4023";
  ctx.lineWidth = 4.4;
  ctx.strokeRect(-29, -86, 58, 66);
  ctx.lineWidth = 2.6;
  for (const lx of [-14.5, 0, 14.5]) {
    ctx.beginPath(); ctx.moveTo(lx, -86); ctx.lineTo(lx, -20); ctx.stroke();
  }
  for (const ly of [-64, -42]) {
    ctx.beginPath(); ctx.moveTo(-29, ly); ctx.lineTo(29, ly); ctx.stroke();
  }
  // Top board + carrying handle
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(-33, -93, 66, 7);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-33, -93, 66, 7);
  ctx.strokeStyle = "#4c3319";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-13, -93);
  ctx.quadraticCurveTo(0, -106, 13, -93);
  ctx.stroke();
}

/** 燭台 shokudai: tall iron candle stand with a flickering candle. */
function drawShokudai(ctx: Ctx, time: number) {
  const glow = ctx.createRadialGradient(0, -90, 3, 0, -90, 46);
  glow.addColorStop(0, "rgba(255,205,110,0.4)");
  glow.addColorStop(1, "rgba(255,205,110,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-46, -136, 92, 92);
  // Tripod feet + stem
  limb(ctx, 0, -14, -17, 0, 5, "#3c3f45");
  limb(ctx, 0, -14, 17, 0, 5, "#3c3f45");
  limb(ctx, 0, -14, 0, -2, 5, "#33363c");
  limb(ctx, 0, -6, 0, -66, 5.5, "#454a52");
  ctx.fillStyle = "#565d68";
  ellipse(ctx, 0, -38, 6, 4);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Drip dish + spike
  poly(ctx, [[-16, -66], [16, -66], [9, -59], [-9, -59]], "#454a52");
  // Candle
  const wax = ctx.createLinearGradient(-6, 0, 6, 0);
  wax.addColorStop(0, "#e8dcc0");
  wax.addColorStop(0.5, "#fdf6e0");
  wax.addColorStop(1, "#d9c9a4");
  ctx.fillStyle = wax;
  ctx.fillRect(-6, -88, 12, 22);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-6, -88, 12, 22);
  ctx.fillStyle = "rgba(230,215,180,0.9)";
  ellipse(ctx, -3, -80, 2.2, 5);
  ctx.fill();
  flame(ctx, 0, -88, 0.62, time, 6.1);
}

/** 掛け軸 kakejiku: hanging scroll with an ink pine and moon. The decor
 *  origin is the scroll's bottom roller, so it is placed above the floor. */
function drawKakejiku(ctx: Ctx) {
  // Hanging cords + top bar
  ctx.strokeStyle = "#7a4a3a";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-16, -100); ctx.lineTo(0, -112);
  ctx.moveTo(16, -100); ctx.lineTo(0, -112);
  ctx.stroke();
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(-24, -102, 48, 5);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-24, -102, 48, 5);
  // Silk mounting (indigo with a gold inner border)
  ctx.fillStyle = "#2c4470";
  ctx.fillRect(-21, -97, 42, 88);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-21, -97, 42, 88);
  ctx.strokeStyle = "#c9a44c";
  ctx.lineWidth = 2.4;
  ctx.strokeRect(-16.5, -92.5, 33, 79);
  // Paper painting: moon over a pine branch
  ctx.fillStyle = "#f6efdb";
  ctx.fillRect(-15, -91, 30, 76);
  ctx.fillStyle = "#e8c96a";
  ellipse(ctx, 6, -78, 6.5, 6.5);
  ctx.fill();
  ctx.strokeStyle = "rgba(60,52,40,0.9)";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-14, -22);
  ctx.quadraticCurveTo(-6, -44, 4, -56);
  ctx.quadraticCurveTo(10, -62, 14, -64);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-4, -46); ctx.quadraticCurveTo(-10, -52, -14, -54);
  ctx.stroke();
  ctx.fillStyle = "rgba(52,92,62,0.92)";
  for (const [cx, cy, r] of [[-11, -56, 8], [2, -60, 9], [12, -66, 7.5], [-5, -50, 6.5]] as const) {
    ellipse(ctx, cx, cy, r, r * 0.48);
    ctx.fill();
  }
  // Red seal stamp
  ctx.fillStyle = "#c0392b";
  ctx.fillRect(7, -26, 6, 6);
  // Bottom roller with knobs
  ctx.fillStyle = "#8a5f30";
  ctx.fillRect(-25, -9, 50, 6);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-25, -9, 50, 6);
  ctx.fillStyle = "#3c2a16";
  ellipse(ctx, -27, -6, 3.6, 3.6); ctx.fill();
  ellipse(ctx, 27, -6, 3.6, 3.6); ctx.fill();
}

/** 刀掛け katanakake: lacquered stand holding a pair of katana. */
function drawKatanakake(ctx: Ctx) {
  // Side posts with feet and hooks
  for (const sx of [-38, 38]) {
    ctx.fillStyle = "#3a2418";
    ctx.fillRect(sx - 4, -72, 8, 72);
    ctx.fillRect(sx - 11, -7, 22, 7);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(sx - 4, -72, 8, 72);
    ctx.strokeRect(sx - 11, -7, 22, 7);
    ctx.fillStyle = "#c9a44c";
    ellipse(ctx, sx, -74, 5, 4);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = "#3a2418";
  ctx.fillRect(-38, -14, 76, 5);
  const katana = (y: number, saya: string, flip: boolean) => {
    ctx.save();
    ctx.translate(0, y);
    if (flip) ctx.scale(-1, 1);
    // Scabbard (saya) with a slight curve
    ctx.beginPath();
    ctx.moveTo(-52, 2);
    ctx.quadraticCurveTo(0, -3, 30, -1);
    ctx.lineTo(30, 4.5);
    ctx.quadraticCurveTo(0, 3, -52, 7.5);
    ctx.closePath();
    ctx.fillStyle = saya;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = "#c9a44c";
    ctx.fillRect(-53, 1, 5, 7);
    // Guard (tsuba) + wrapped handle (tsuka)
    ctx.fillStyle = "#8a6a2c";
    ellipse(ctx, 33, 1.6, 3.4, 7.5);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = "#232946";
    ctx.fillRect(36, -2.4, 24, 8);
    ctx.strokeRect(36, -2.4, 24, 8);
    ctx.strokeStyle = "rgba(240,230,205,0.85)";
    ctx.lineWidth = 1.7;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(39 + i * 6, -2.4);
      ctx.lineTo(43 + i * 6, 5.6);
      ctx.stroke();
    }
    ctx.fillStyle = "#c9a44c";
    ctx.fillRect(58, -2.4, 4.5, 8);
    ctx.restore();
  };
  katana(-58, "#1d1d24", false);
  katana(-34, "#6e2430", true);
}

/** 甲冑飾り yoroi: suit of armor displayed on a stand over its storage box. */
function drawYoroi(ctx: Ctx) {
  // Storage box (櫃) the armor stands on
  const box = ctx.createLinearGradient(0, -22, 0, 0);
  box.addColorStop(0, "#7d5527");
  box.addColorStop(1, "#5d4023");
  ctx.fillStyle = box;
  ctx.fillRect(-34, -22, 68, 22);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-34, -22, 68, 22);
  ctx.fillStyle = "#3c3f45";
  ctx.fillRect(-34, -22, 68, 5);
  ctx.fillRect(-5, -17, 10, 12);
  ctx.fillStyle = "#c9a44c";
  ellipse(ctx, 0, -11, 3, 3);
  ctx.fill();
  // Stand post
  ctx.fillStyle = "#4c3319";
  ctx.fillRect(-3.5, -58, 7, 36);
  // Kusazuri skirt: lamellar panels flaring out
  for (let row = 0; row < 3; row++) {
    const y = -56 + row * 11;
    const half = 20 + row * 6;
    for (let i = -2; i <= 2; i++) {
      const px = i * (half / 2.4);
      ctx.fillStyle = (i + row) % 2 === 0 ? "#8c2f39" : "#24406b";
      ctx.beginPath();
      ctx.moveTo(px - half / 4.4, y);
      ctx.lineTo(px + half / 4.4, y);
      ctx.lineTo(px + half / 3.9, y + 12);
      ctx.lineTo(px - half / 3.9, y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(20,16,12,0.65)";
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
  // Cuirass (dō) with lacing rows
  const dou = ctx.createLinearGradient(-20, 0, 20, 0);
  dou.addColorStop(0, "#6e2430");
  dou.addColorStop(0.5, "#9c3542");
  dou.addColorStop(1, "#5e1f29");
  ctx.beginPath();
  ctx.moveTo(-19, -88);
  ctx.quadraticCurveTo(0, -94, 19, -88);
  ctx.lineTo(17, -54);
  ctx.quadraticCurveTo(0, -50, -17, -54);
  ctx.closePath();
  ctx.fillStyle = dou;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = "rgba(240,220,170,0.75)";
  ctx.lineWidth = 1.8;
  for (const ly of [-80, -71, -62]) {
    ctx.beginPath();
    ctx.moveTo(-17.5, ly);
    ctx.quadraticCurveTo(0, ly + 4, 17.5, ly);
    ctx.stroke();
  }
  ctx.fillStyle = "#c9a44c";
  ellipse(ctx, 0, -84, 5, 5);
  ctx.fill();
  ctx.fillStyle = "#6e2430";
  ellipse(ctx, 0, -84, 2.4, 2.4);
  ctx.fill();
  // Sode shoulder guards
  for (const side of [-1, 1] as const) {
    for (let row = 0; row < 3; row++) {
      ctx.fillStyle = row % 2 === 0 ? "#24406b" : "#8c2f39";
      const sx = side * (21 + row * 2.5);
      ctx.beginPath();
      ctx.moveTo(sx, -90 + row * 10);
      ctx.lineTo(sx + side * 15, -86 + row * 10);
      ctx.lineTo(sx + side * 16, -75 + row * 10);
      ctx.lineTo(sx + side * 1, -79 + row * 10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(20,16,12,0.65)";
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
  // Kabuto helmet with golden crescent + neck guard
  for (let row = 0; row < 2; row++) {
    ctx.fillStyle = row === 0 ? "#8c2f39" : "#24406b";
    ctx.beginPath();
    ctx.moveTo(-16 - row * 3, -96 + row * 7);
    ctx.quadraticCurveTo(0, -90 + row * 7, 16 + row * 3, -96 + row * 7);
    ctx.lineTo(18 + row * 3, -89 + row * 7);
    ctx.quadraticCurveTo(0, -83 + row * 7, -18 - row * 3, -89 + row * 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(20,16,12,0.65)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, -96, 15, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = "#33363c";
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = "rgba(200,205,215,0.5)";
  ctx.lineWidth = 1.6;
  for (const off of [-9, -4.5, 0, 4.5, 9]) {
    ctx.beginPath();
    ctx.moveTo(off * 0.4, -110);
    ctx.quadraticCurveTo(off, -104, off * 1.55, -96);
    ctx.stroke();
  }
  // Golden crescent maedate
  ctx.save();
  ctx.translate(0, -118);
  ctx.beginPath();
  ctx.arc(0, 0, 13, Math.PI * 0.72, Math.PI * 2.28);
  ctx.arc(4.5, -3.5, 10.5, Math.PI * 2.2, Math.PI * 0.8, true);
  ctx.closePath();
  ctx.fillStyle = "#e3b83c";
  ctx.fill();
  ctx.strokeStyle = "#8a6a2c";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#8a6a2c";
  ctx.fillRect(-2.5, -112, 5, 7);
}

/** 屏風 byobu: three-panel gold folding screen with a pine. */
function drawByobu(ctx: Ctx) {
  const panels: [number, string][] = [[-66, "#cda94e"], [-22, "#d9b45c"], [22, "#c29a42"]];
  for (const [px, shade] of panels) {
    ctx.fillStyle = shade;
    ctx.fillRect(px, -96, 44, 96);
    ctx.strokeStyle = "#5d4023";
    ctx.lineWidth = 3;
    ctx.strokeRect(px, -96, 44, 96);
    ctx.strokeStyle = "rgba(120,90,40,0.55)";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px + 4, -92, 36, 88);
  }
  ctx.strokeStyle = "rgba(46,74,52,0.9)";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-52, -4);
  ctx.quadraticCurveTo(-34, -44, -2, -58);
  ctx.quadraticCurveTo(26, -68, 52, -62);
  ctx.stroke();
  ctx.fillStyle = "rgba(52,92,62,0.92)";
  for (const [cx, cy, r] of [[-34, -52, 17], [2, -66, 20], [40, -58, 16], [-8, -44, 13]] as const) {
    ellipse(ctx, cx, cy, r, r * 0.5);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(192,57,43,0.9)";
  ellipse(ctx, 50, -84, 8, 8);
  ctx.fill();
}

/** 文机 bundai: low writing desk with an open scroll, brush and inkstone. */
function drawBundai(ctx: Ctx) {
  // Legs + top
  ctx.fillStyle = "#4c3319";
  for (const sx of [-44, 44]) ctx.fillRect(sx - 4, -26, 8, 26);
  ctx.fillRect(-52, -34, 104, 9);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-52, -34, 104, 9);
  ctx.fillStyle = "rgba(255,230,190,0.35)";
  ctx.fillRect(-52, -34, 104, 3);
  // Open scroll / book
  ctx.fillStyle = "#f6efdb";
  ctx.beginPath();
  ctx.moveTo(-34, -34);
  ctx.quadraticCurveTo(-17, -42, 0, -36);
  ctx.quadraticCurveTo(17, -42, 34, -34);
  ctx.lineTo(34, -30);
  ctx.quadraticCurveTo(0, -36, -34, -30);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(90,70,45,0.8)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.strokeStyle = "rgba(50,45,40,0.75)";
  ctx.lineWidth = 1.7;
  for (const [x0, x1, y] of [[-28, -8, -36.5], [-26, -10, -33.5], [8, 28, -36.5], [10, 26, -33.5]] as const) {
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y - 1); ctx.stroke();
  }
  // Rolled scrolls (巻物) stacked at the side
  for (const [sx, sy] of [[42, -40], [42, -49]] as const) {
    ctx.fillStyle = "#efe3c2";
    rr(ctx, sx - 13, sy - 4.5, 26, 9, 4.5);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#c0392b";
    ctx.fillRect(sx - 2, sy - 4.5, 4, 9);
    ctx.fillStyle = "#d9c9a4";
    ellipse(ctx, sx + 13, sy, 3, 4.5);
    ctx.fill();
    ctx.stroke();
  }
  // Inkstone + brush
  ctx.fillStyle = "#33363c";
  rr(ctx, -50, -42, 15, 8, 2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#14161c";
  ellipse(ctx, -42.5, -39.5, 4.5, 2.4);
  ctx.fill();
  limb(ctx, -46, -44, -32, -52, 3.4, "#8a5f30");
  poly(ctx, [[-32, -52], [-27, -54], [-30, -47]], "#23201c", false);
}

/** 盆栽 bonsai: pine in a blue pot on a small wooden stand. */
function drawBonsai(ctx: Ctx) {
  // Stand
  ctx.fillStyle = "#4c3319";
  for (const sx of [-22, 22]) ctx.fillRect(sx - 3, -18, 6, 18);
  ctx.fillRect(-30, -23, 60, 6);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.7;
  ctx.strokeRect(-30, -23, 60, 6);
  // Pot
  poly(ctx, [[-26, -42], [26, -42], [20, -23], [-20, -23]], "#2c4a7c");
  ctx.fillStyle = "#3d639c";
  ctx.fillRect(-28, -46, 56, 6);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-28, -46, 56, 6);
  ctx.fillStyle = "rgba(240,240,235,0.85)";
  ellipse(ctx, 0, -33, 6, 4.4);
  ctx.fill();
  // Soil + moss
  ctx.fillStyle = "#4a3826";
  ellipse(ctx, 0, -46, 24, 4);
  ctx.fill();
  ctx.fillStyle = "#5d8a4c";
  ellipse(ctx, -12, -47, 9, 3);
  ctx.fill();
  ellipse(ctx, 13, -47, 8, 2.8);
  ctx.fill();
  // Gnarled trunk + pine pads
  ctx.strokeStyle = "#5d4023";
  ctx.lineCap = "round";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(-4, -46);
  ctx.quadraticCurveTo(4, -62, -2, -76);
  ctx.stroke();
  ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(0, -64); ctx.quadraticCurveTo(-18, -70, -28, -78); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-1, -72); ctx.quadraticCurveTo(16, -78, 26, -86); ctx.stroke();
  const pad = (cx: number, cy: number, r: number) => {
    ctx.fillStyle = "#2f5d3a";
    ellipse(ctx, cx, cy, r, r * 0.42);
    ctx.fill();
    ctx.fillStyle = "#3c7350";
    ellipse(ctx, cx - r * 0.2, cy - r * 0.22, r * 0.72, r * 0.32);
    ctx.fill();
    ctx.fillStyle = "rgba(150,210,160,0.55)";
    ellipse(ctx, cx - r * 0.3, cy - r * 0.34, r * 0.42, r * 0.16);
    ctx.fill();
  };
  pad(-30, -82, 19);
  pad(28, -90, 20);
  pad(-2, -94, 22);
}

/** 茶器 chaki: tea set on a low tray table. */
function drawChaki(ctx: Ctx) {
  ctx.fillStyle = "#3a2418";
  for (const sx of [-30, 30]) ctx.fillRect(sx - 3.5, -16, 7, 16);
  ctx.fillRect(-40, -22, 80, 7);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-40, -22, 80, 7);
  ctx.fillStyle = "#8c2f39";
  ctx.fillRect(-34, -26, 68, 4.5);
  ctx.strokeRect(-34, -26, 68, 4.5);
  // Iron teapot (鉄瓶)
  ctx.fillStyle = "#33363c";
  ellipse(ctx, -12, -38, 17, 12.5);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = "rgba(210,215,225,0.35)";
  ellipse(ctx, -18, -44, 7, 4);
  ctx.fill();
  poly(ctx, [[3, -42], [16, -48], [17, -43], [5, -35]], "#33363c");
  ctx.strokeStyle = "#23262c";
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(-12, -48, 13, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.fillStyle = "#454a52";
  ellipse(ctx, -12, -50, 6, 3);
  ctx.fill();
  ctx.fillStyle = "#c9a44c";
  ellipse(ctx, -12, -53.5, 2.6, 2.6);
  ctx.fill();
  // Tea cups with steam
  for (const cx of [14, 28]) {
    poly(ctx, [[cx - 6.5, -35], [cx + 6.5, -35], [cx + 4.5, -26], [cx - 4.5, -26]], "#e8e2d2");
    ctx.fillStyle = "#7a9a52";
    ellipse(ctx, cx, -35, 6, 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 2, -39);
    ctx.quadraticCurveTo(cx - 5, -45, cx - 1, -51);
    ctx.stroke();
  }
}

/** 火鉢 hibachi: ceramic brazier with glowing charcoal. */
function drawHibachi(ctx: Ctx, time: number) {
  const glow = ctx.createRadialGradient(0, -34, 3, 0, -34, 44);
  glow.addColorStop(0, "rgba(255,150,70,0.38)");
  glow.addColorStop(1, "rgba(255,150,70,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-44, -78, 88, 88);
  // Wooden base frame
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(-30, -10, 60, 10);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-30, -10, 60, 10);
  // Ceramic bowl
  const bowl = ctx.createLinearGradient(-28, 0, 28, 0);
  bowl.addColorStop(0, "#6e5a4a");
  bowl.addColorStop(0.5, "#96806a");
  bowl.addColorStop(1, "#5e4c3e");
  ctx.beginPath();
  ctx.moveTo(-29, -38);
  ctx.quadraticCurveTo(-27, -14, -16, -10);
  ctx.lineTo(16, -10);
  ctx.quadraticCurveTo(27, -14, 29, -38);
  ctx.closePath();
  ctx.fillStyle = bowl;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = "rgba(240,230,205,0.7)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-27.5, -28);
  ctx.quadraticCurveTo(0, -23, 27.5, -28);
  ctx.stroke();
  // Ash bed + glowing charcoal
  ctx.fillStyle = "#b8b2a4";
  ellipse(ctx, 0, -38, 28, 6.5);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  for (let i = 0; i < 7; i++) {
    const cx = -18 + i * 6 + (hash(i, 4) - 0.5) * 3;
    const cy = -39 + (hash(i, 8) - 0.5) * 4;
    const hot = 0.65 + Math.sin(time * 3.4 + i * 1.9) * 0.3;
    ctx.fillStyle = "#2c2622";
    ellipse(ctx, cx, cy, 4.6, 3.4);
    ctx.fill();
    ctx.fillStyle = `rgba(255,${Math.round(110 + hot * 70)},50,${hot})`;
    ellipse(ctx, cx, cy - 0.8, 2.6, 1.8);
    ctx.fill();
  }
  flame(ctx, 0, -40, 0.5, time, 9.3);
}

/** 襖 fusuma: sliding-door entrance used as the indoor goal doorway. */
function drawFusuma(ctx: Ctx) {
  // Frame posts + lintel
  ctx.fillStyle = "#4c3319";
  ctx.fillRect(-56, -100, 10, 100);
  ctx.fillRect(46, -100, 10, 100);
  ctx.fillRect(-60, -104, 120, 10);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(-56, -100, 10, 100);
  ctx.strokeRect(46, -100, 10, 100);
  ctx.strokeRect(-60, -104, 120, 10);
  ctx.fillStyle = "#c9a44c";
  ellipse(ctx, 0, -99, 5.5, 4);
  ctx.fill();
  ctx.stroke();
  // Two sliding panels (one slightly open onto darkness)
  ctx.fillStyle = "#241a12";
  ctx.fillRect(-46, -94, 92, 94);
  const panel = (px: number, w: number, shade: string) => {
    ctx.fillStyle = shade;
    ctx.fillRect(px, -94, w, 94);
    ctx.strokeStyle = "#5d4023";
    ctx.lineWidth = 3;
    ctx.strokeRect(px, -94, w, 94);
    ctx.strokeStyle = "rgba(140,104,62,0.6)";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(px + 4, -90, w - 8, 86);
  };
  panel(-46, 46, "#f2e7cd");
  panel(14, 32, "#e9dcc0");
  // Pine sprig painted across the left panel
  ctx.strokeStyle = "rgba(46,74,52,0.85)";
  ctx.lineWidth = 3.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-42, -14);
  ctx.quadraticCurveTo(-30, -40, -12, -52);
  ctx.stroke();
  ctx.fillStyle = "rgba(52,92,62,0.9)";
  for (const [cx, cy, r] of [[-32, -44, 11], [-14, -56, 12], [-24, -34, 9]] as const) {
    ellipse(ctx, cx, cy, r, r * 0.48);
    ctx.fill();
  }
  // Crest + finger pulls
  ctx.strokeStyle = "#24406b";
  ctx.lineWidth = 2.6;
  ellipse(ctx, 30, -72, 8, 8);
  ctx.stroke();
  ctx.fillStyle = "#24406b";
  ellipse(ctx, 30, -72, 3, 3);
  ctx.fill();
  ctx.fillStyle = "#3c2a16";
  ellipse(ctx, -4, -48, 3.4, 5);
  ctx.fill();
  ellipse(ctx, 17, -48, 3.4, 5);
  ctx.fill();
  // Threshold
  ctx.fillStyle = "#6d4a26";
  ctx.fillRect(-58, -5, 116, 5);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-58, -5, 116, 5);
}

// ---------------------------------------------------------------------------
// Hero samurai — procedural animation.
// Design: navy kimono, white hakama, red obi, topknot, katana at the waist.
// ---------------------------------------------------------------------------
export interface PlayerPose {
  cx: number; bottom: number; dir: 1 | -1;
  anim: string; animT: number; vx: number; vy: number;
  attackStage: number; attackT: number; attackDur: number;
  /** Move flavour: drives the drawn arc per move of the form
   *  (katana moves + spear thrust / sweep / spinning rush). */
  attackKind?: "down" | "up" | "thrust" | "rising" | "slam" | "iai"
    | "spearThrust" | "spearSweep" | "spearRush";
  /** Equipped weapon: katana | spear | gun | bomb. */
  weapon?: string;
  /** Koban weapon-power level 0-3 (spear draws longer, etc.). */
  powerLevel?: number;
  hurt: boolean; dead: boolean; deadT: number;
  alpha: number; time: number;
}

export function drawPlayerCanvas(ctx: Ctx, p: PlayerPose) {
  const NAVY = "#24406b";
  const NAVY_D = "#1a3054";
  const NAVY_L = "#33548a";
  const HAKAMA = "#f3ead8";
  const HAKAMA_D = "#d9cdb2";
  const RED = "#c0392b";
  const SKIN = "#f2c49b";
  const HAIR = "#2b2118";

  ctx.save();
  ctx.globalAlpha = p.alpha;
  ctx.translate(p.cx, p.bottom);
  ctx.scale(p.dir, 1);

  const attacking = p.attackStage >= 0 && !p.dead;
  const running = p.anim === "run";
  const walking = p.anim === "walk";
  const airborne = p.anim === "jump" || p.anim === "fall";

  // Cycle phase / bob / lean
  const phase = p.animT * (running ? 14.5 : 10);
  const swing = Math.sin(phase);
  let bob = 0;
  if (p.anim === "idle") bob = Math.sin(p.time * 2.1) * 1.3;
  else if (walking) bob = -Math.abs(Math.cos(phase)) * 2.2;
  else if (running) bob = -Math.abs(Math.cos(phase)) * 3.4;
  let lean = 0;
  if (running) lean = 0.14;
  else if (walking) lean = 0.06;
  else if (p.anim === "skid") lean = -0.3;
  else if (p.anim === "jump") lean = 0.08;
  else if (p.anim === "fall") lean = -0.06;
  if (p.hurt) lean = -0.32;
  if (attacking) lean = p.attackKind === "iai" ? 0.48
    : p.attackKind === "spearRush" ? 0.42
    : p.attackKind === "thrust" ? 0.3
    : p.attackKind === "slam" ? 0.34
    : p.attackKind === "rising" ? -0.06
    : p.attackKind === "down" || p.attackKind === "spearThrust" ||
        p.attackKind === "spearSweep" ? 0.22
    : p.attackKind === "up" ? 0.1
    : 0.14;

  if (p.dead) {
    const k = Math.min(1, p.deadT * 2.4);
    ctx.rotate(-1.42 * k * k);
    ctx.translate(0, -2 * k);
  }

  // Feet targets (local, origin at ground under body center)
  let footF: [number, number] = [9, 0];
  let footB: [number, number] = [-8, 0];
  if (walking || running) {
    const amp = running ? 23 : 16;
    const lift = running ? 11 : 6.5;
    footF = [swing * amp, -Math.max(0, Math.cos(phase)) * lift];
    footB = [-swing * amp, -Math.max(0, -Math.cos(phase)) * lift];
  } else if (p.anim === "jump") {
    footF = [12, -15];
    footB = [-11, -6];
  } else if (p.anim === "fall") {
    footF = [15, -4];
    footB = [-14, -9];
  } else if (p.anim === "skid") {
    footF = [19, 0];
    footB = [-15, -2];
  } else if (p.anim === "turn") {
    footF = [5, -3];
    footB = [-5, 0];
  }
  const hipY = -40 + bob + (airborne ? -2 : 0);
  const shoulderY = -63 + bob;
  const headY = -79 + bob;

  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(lean);
  ctx.translate(0, -hipY);

  // --- Back arm (behind torso) ---
  const armSwingB = walking || running ? swing * 11 : Math.sin(p.time * 2.1) * 1.6;
  const handB: [number, number] = attacking
    ? [-13, shoulderY + 17]
    : [-4 - armSwingB, shoulderY + 24];
  limb(ctx, -3, shoulderY + 3, handB[0], handB[1], 11, NAVY_D);
  ellipse(ctx, handB[0], handB[1], 4.6, 4.6);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // --- Hakama legs (wide white trousers) ---
  const drawLeg = (foot: [number, number], front: boolean) => {
    const hipX = front ? 5 : -5;
    const kneeX = (hipX + foot[0]) / 2 + (front ? 5 : 2);
    const kneeY = (hipY + foot[1]) / 2 + 3;
    const sway = (walking || running) ? Math.sin(phase - 0.7) * (front ? 3 : -3) : 0;
    poly(ctx, [
      [hipX - 9, hipY - 2],
      [hipX + 10, hipY - 2],
      [kneeX + 9 + sway, kneeY],
      [foot[0] + 8, foot[1] - 3],
      [foot[0] - 8, foot[1] - 3],
      [kneeX - 9 + sway, kneeY],
    ], front ? HAKAMA : HAKAMA_D);
    // Fold lines
    ctx.strokeStyle = "rgba(150,134,102,0.65)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hipX + 1, hipY + 3);
    ctx.quadraticCurveTo(kneeX + sway * 0.6, kneeY, foot[0] + 1, foot[1] - 5);
    ctx.stroke();
    // Sandal foot
    ctx.fillStyle = "#8a5f30";
    ellipse(ctx, foot[0] + 2, foot[1] - 1.6, 8.4, 3.2);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = SKIN;
    ellipse(ctx, foot[0] + 3, foot[1] - 4, 6, 3.4);
    ctx.fill();
    ctx.stroke();
  };
  drawLeg(footB, false);

  // --- Torso: navy kimono ---
  const torso = () => {
    ctx.beginPath();
    ctx.moveTo(-13, shoulderY - 2);
    ctx.quadraticCurveTo(0, shoulderY - 7, 14, shoulderY - 1);
    ctx.lineTo(12, hipY + 6);
    ctx.quadraticCurveTo(0, hipY + 11, -12, hipY + 6);
    ctx.closePath();
  };
  torso();
  const tg = ctx.createLinearGradient(-14, 0, 16, 0);
  tg.addColorStop(0, NAVY_D);
  tg.addColorStop(0.55, NAVY);
  tg.addColorStop(1, NAVY_L);
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = "round";
  ctx.stroke();
  // Collar V (white under-kimono + navy lapels)
  poly(ctx, [[-6, shoulderY - 4], [7, shoulderY - 4], [1, shoulderY + 13]], "#f7f2e4", false);
  ctx.strokeStyle = NAVY_D;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-7, shoulderY - 5);
  ctx.lineTo(1, shoulderY + 13);
  ctx.lineTo(9, shoulderY - 5);
  ctx.stroke();
  // Kimono skirt over hakama
  poly(ctx, [[-13, hipY - 4], [13, hipY - 4], [15, hipY + 9], [-15, hipY + 9]], NAVY);
  // Red obi belt + knot
  ctx.fillStyle = RED;
  rr(ctx, -13.5, hipY - 11, 27, 9, 3);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = "#a93226";
  ellipse(ctx, -14, hipY - 6, 5.5, 4.6);
  ctx.fill();
  ctx.stroke();

  // Scabbard at the waist (hidden while the blade is out)
  if (!attacking) {
    ctx.save();
    ctx.translate(-2, hipY - 7);
    ctx.rotate(0.5);
    limb(ctx, 0, 0, -30, 0, 6.5, "#33261a");
    limb(ctx, -30, 0, -34, 0, 5, "#d4a017");
    limb(ctx, 0, 0, 11, 0, 5.5, "#1e2a3d");
    ctx.fillStyle = "#d4a017";
    ellipse(ctx, 1.5, 0, 3.4, 4.6);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }

  drawLeg(footF, true);

  // --- Front arm + katana ---
  const shoulder: [number, number] = [6, shoulderY + 3];
  const handDot = (hand: [number, number]) => {
    ellipse(ctx, hand[0], hand[1], 5, 5);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };
  if (attacking && p.weapon === "spear") {
    // Spear: thrust (single at Lv0-1, 三連突き at Lv2+), wide sweep
    // (nagi-harai), and the Lv3 spinning rush （突進）.
    const q = Math.min(1, p.attackT / Math.max(0.01, p.attackDur));
    if (p.attackKind === "spearThrust" || p.attackKind === undefined) {
      // 三連突き varies the thrust line per poke (high / low / centre,
      // the third driving deepest) so the three hits read apart.
      const triple = (p.powerLevel ?? 0) >= 2;
      const lineOff = triple ? [-9, 8, 0][Math.min(p.attackStage, 2)] ?? 0 : 0;
      const extScale = triple && p.attackStage === 2 ? 1.18 : 1;
      const ext = Math.sin(Math.min(1, q * 1.15) * Math.PI) * 52 * extScale;
      const gripF: [number, number] = [shoulder[0] + 20 + ext * 0.5, shoulder[1] + 12 + lineOff];
      const gripB: [number, number] = [shoulder[0] - 6 + ext * 0.35, shoulder[1] + 18 + lineOff * 0.7];
      const butt: [number, number] = [gripB[0] - 40, gripB[1] + 5];
      const tipBase: [number, number] = [gripF[0] + 82 + (p.powerLevel ?? 0) * 22, gripF[1] - 4];
      const tip: [number, number] = [tipBase[0] + 26, tipBase[1] - 1];
      if (q > 0.18 && q < 0.75) {
        ctx.strokeStyle = "rgba(200,228,255,0.8)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        for (const off of [-10, 0, 10]) {
          ctx.beginPath();
          ctx.moveTo(tip[0] - 74, tip[1] + off);
          ctx.lineTo(tip[0] - 14, tip[1] + off * 0.6);
          ctx.stroke();
        }
      }
      limb(ctx, butt[0], butt[1], tipBase[0], tipBase[1], 4.8, "#8a5f30");
      poly(ctx, [tip, [tipBase[0], tipBase[1] - 4.6], [tipBase[0], tipBase[1] + 4.6]], "#e8eef4");
      ctx.strokeStyle = RED;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tipBase[0] - 3, tipBase[1] + 2);
      ctx.quadraticCurveTo(tipBase[0] - 9, tipBase[1] + 11, tipBase[0] - 15, tipBase[1] + 17);
      ctx.stroke();
      limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 11, NAVY_D);
      handDot(gripB);
      limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 12, NAVY);
      handDot(gripF);
    } else if (p.attackKind === "spearRush") {
      // 突進: the spear spins three full turns around the shoulder
      // during the dash (first ~65% of the stage; game.ts
      // SPEAR_RUSH.dashDur 0.40 of 0.62s), tip orbiting at the 124px
      // hit radius so the circle reads as covering front and back.
      // Recovery eases the spear back to a forward guard.
      const dashQ = Math.min(1, p.attackT / 0.4);
      const spinning = p.attackT <= 0.4;
      const spinAng = -1.2 + dashQ * 3 * Math.PI * 2;
      const recQ = spinning ? 0
        : Math.min(1, (p.attackT - 0.4) / Math.max(0.01, p.attackDur - 0.4));
      const ang = spinning ? spinAng
        : spinAng + (-0.35 - (spinAng % (Math.PI * 2))) *
            (1 - Math.pow(1 - recQ, 2));
      const centre: [number, number] = [shoulder[0] + 4, shoulder[1] + 6];
      if (spinning) {
        // Speed lines streaming past the rushing body.
        ctx.strokeStyle = "rgba(170,225,190,0.75)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        for (const off of [-44, -24, 16, 34]) {
          ctx.beginPath();
          ctx.moveTo(-64, shoulder[1] + off);
          ctx.lineTo(-14, shoulder[1] + off);
          ctx.stroke();
        }
        // Trailing spin arcs at the tip radius and inside it.
        for (let i = 0; i < 3; i++) {
          const r = 124 - i * 15;
          ctx.beginPath();
          ctx.arc(centre[0], centre[1], r,
            ang - 2.4 * (1 - i * 0.22), ang, false);
          ctx.strokeStyle = i === 0
            ? "rgba(255,255,255,0.9)"
            : `rgba(170,225,190,${0.55 - i * 0.16})`;
          ctx.lineWidth = 8 - i * 2.4;
          ctx.lineCap = "round";
          ctx.stroke();
        }
      }
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const tipBase: [number, number] = [
        centre[0] + ux * 98, centre[1] + uy * 98,
      ];
      const tip: [number, number] = [
        centre[0] + ux * 124, centre[1] + uy * 124,
      ];
      const butt: [number, number] = [
        centre[0] - ux * 68, centre[1] - uy * 68,
      ];
      limb(ctx, butt[0], butt[1], tipBase[0], tipBase[1], 4.8, "#8a5f30");
      const px = -uy, py = ux;
      poly(ctx, [
        tip,
        [tipBase[0] + px * 4.6, tipBase[1] + py * 4.6],
        [tipBase[0] - px * 4.6, tipBase[1] - py * 4.6],
      ], "#e8eef4");
      // Red tassel trailing from the spearhead base.
      ctx.strokeStyle = RED;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tipBase[0] - ux * 3, tipBase[1] - uy * 3);
      ctx.quadraticCurveTo(
        tipBase[0] - ux * 14 - px * 6, tipBase[1] - uy * 14 - py * 6,
        tipBase[0] - ux * 22 - px * 12, tipBase[1] - uy * 22 - py * 12,
      );
      ctx.stroke();
      // Both hands ride the shaft near the spin centre.
      const gripF: [number, number] = [
        centre[0] + ux * 20, centre[1] + uy * 20,
      ];
      const gripB: [number, number] = [
        centre[0] - ux * 24, centre[1] - uy * 24,
      ];
      limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 11, NAVY_D);
      handDot(gripB);
      limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 12, NAVY);
      handDot(gripF);
    } else {
      const ease = 1 - Math.pow(1 - q, 2.2);
      const ang = -2.0 + 2.75 * ease;
      const hand: [number, number] = [
        shoulder[0] + Math.cos(ang) * 22,
        shoulder[1] + Math.sin(ang) * 22,
      ];
      if (q > 0.08 && q < 0.92) {
        for (let i = 0; i < 3; i++) {
          // Arc tops out ~104px above the head, matching the hit band.
          const r = 104 + (p.powerLevel ?? 0) * 22 + i * 12;
          ctx.beginPath();
          ctx.arc(shoulder[0], shoulder[1], r, ang - 1.25 * (1 - i * 0.2), ang, false);
          ctx.strokeStyle = i === 0
            ? `rgba(255,255,255,${0.9 * (1 - q * 0.5)})`
            : `rgba(170,225,190,${(0.5 - i * 0.15) * (1 - q * 0.5)})`;
          ctx.lineWidth = 8 - i * 2.4;
          ctx.lineCap = "round";
          ctx.stroke();
        }
      }
      const tip: [number, number] = [
        hand[0] + Math.cos(ang) * (108 + (p.powerLevel ?? 0) * 22),
        hand[1] + Math.sin(ang) * (108 + (p.powerLevel ?? 0) * 22),
      ];
      const butt: [number, number] = [
        hand[0] - Math.cos(ang) * 34,
        hand[1] - Math.sin(ang) * 34,
      ];
      limb(ctx, butt[0], butt[1], tip[0], tip[1], 4.8, "#8a5f30");
      const px = -Math.sin(ang), py = Math.cos(ang);
      poly(ctx, [
        [tip[0] + Math.cos(ang) * 24, tip[1] + Math.sin(ang) * 24],
        [tip[0] + px * 4.6, tip[1] + py * 4.6],
        [tip[0] - px * 4.6, tip[1] - py * 4.6],
      ], "#e8eef4");
      limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 12, NAVY);
      handDot(hand);
    }
  } else if (attacking && p.weapon === "gun") {
    // Matchlock: aim, fire (muzzle flash), recoil back.
    const q = Math.min(1, p.attackT / Math.max(0.01, p.attackDur));
    const recoil = q > 0.36 ? Math.max(0, 1 - (q - 0.36) * 2.2) * 11 : 0;
    const origin: [number, number] = [shoulder[0] + 6 - recoil, shoulder[1] + 6];
    limb(ctx, origin[0] - 20, origin[1] + 4, origin[0] + 16, origin[1] + 2, 8.5, "#7d5527");
    limb(ctx, origin[0] - 20, origin[1] + 4, origin[0] - 8, origin[1] + 11, 7, "#6d4a26");
    limb(ctx, origin[0] + 6, origin[1], origin[0] + 60, origin[1], 5, "#3c3f45");
    limb(ctx, origin[0] + 54, origin[1], origin[0] + 60, origin[1], 6.6, "#2c2f34");
    ctx.strokeStyle = "#c9b083";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(origin[0] + 2, origin[1] - 5);
    ctx.quadraticCurveTo(origin[0] - 5, origin[1] - 13, origin[0] - 13, origin[1] - 8);
    ctx.stroke();
    if (q >= 0.34 && q < 0.62) {
      const mx = origin[0] + 66, my = origin[1];
      ctx.fillStyle = "rgba(255,214,110,0.95)";
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? 23 : 9;
        const x = mx + Math.cos(a) * r;
        const y = my + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,250,230,0.98)";
      ellipse(ctx, mx, my, 7.5, 7.5);
      ctx.fill();
    }
    const gripB: [number, number] = [origin[0] - 4, origin[1] + 7];
    const gripF: [number, number] = [origin[0] + 32, origin[1] + 5];
    limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 11, NAVY_D);
    handDot(gripB);
    limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 12, NAVY);
    handDot(gripF);
  } else if (attacking && p.weapon === "bomb") {
    // Bomb throw: wind back, lob forward; the bomb leaves the hand mid-swing.
    const q = Math.min(1, p.attackT / Math.max(0.01, p.attackDur));
    const ease = 1 - Math.pow(1 - q, 2.2);
    const ang = -2.5 + 2.6 * ease;
    const hand: [number, number] = [
      shoulder[0] + Math.cos(ang) * 25,
      shoulder[1] + Math.sin(ang) * 25,
    ];
    limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 12, NAVY);
    handDot(hand);
    if (q < 0.45) {
      const bx = hand[0] + Math.cos(ang) * 7;
      const by = hand[1] + Math.sin(ang) * 7;
      // Bomb grows with the koban power level (same x1.14/Lv as
      // game.ts bombVisualScaleFor; duplicated to avoid a cycle).
      const s = 1 + 0.14 * Math.min(Math.max(p.powerLevel ?? 0, 0), 3);
      ellipse(ctx, bx, by, 10.5 * s, 10.5 * s);
      ctx.fillStyle = "#2c2f34";
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ellipse(ctx, bx - 3.4 * s, by - 3.8 * s, 3 * s, 2.2 * s);
      ctx.fill();
      ctx.strokeStyle = "#c9b083";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(bx, by - 10 * s);
      ctx.quadraticCurveTo(bx + 5 * s, by - 16 * s, bx + 9 * s, by - 14 * s);
      ctx.stroke();
      const spark = 0.6 + Math.sin(p.time * 30) * 0.4;
      ctx.fillStyle = `rgba(255,${Math.round(150 + spark * 70)},60,0.95)`;
      ellipse(ctx, bx + 10 * s, by - 14 * s, 3.2, 3.2);
      ctx.fill();
    }
  } else if (attacking && p.weapon === "katana" && p.attackKind === "thrust") {
    // 刺突 finisher: pull the blade back to the hip, then stab
    // straight forward with the whole body behind it. The hand and
    // blade travel horizontally (no arc), with speed lines along
    // the thrust line; reach grows a little with the power level.
    const q = Math.min(1, p.attackT / Math.max(0.01, p.attackDur));
    const ext = Math.sin(Math.min(1, q * 1.18) * Math.PI);
    const hand: [number, number] = [
      shoulder[0] + 2 + ext * 34,
      shoulder[1] + 13 - ext * 3,
    ];
    const bladeLen = 60 + (p.powerLevel ?? 0) * 7;
    const tip: [number, number] = [hand[0] + bladeLen, hand[1] - 3];
    if (q > 0.14 && q < 0.82) {
      ctx.strokeStyle = "rgba(160,220,255,0.85)";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      for (const off of [-12, 0, 12]) {
        ctx.beginPath();
        ctx.moveTo(hand[0] + 6, hand[1] + off);
        ctx.lineTo(tip[0] - 12, tip[1] + off * 0.5);
        ctx.stroke();
      }
      // Point flash at full extension
      if (ext > 0.82) {
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.beginPath();
        ctx.moveTo(tip[0] + 13, tip[1]);
        ctx.lineTo(tip[0] + 2, tip[1] - 5);
        ctx.lineTo(tip[0] + 2, tip[1] + 5);
        ctx.closePath();
        ctx.fill();
      }
    }
    limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 12, NAVY);
    handDot(hand);
    // Handle + guard + straight blade
    limb(ctx, hand[0] - 11, hand[1] + 1, hand[0], hand[1], 5.5, "#1e2a3d");
    ctx.fillStyle = "#d4a017";
    ellipse(ctx, hand[0] + 2, hand[1], 4.4, 4.4);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hand[0] + 2, hand[1] - 2.2);
    ctx.lineTo(tip[0], tip[1]);
    ctx.lineTo(hand[0] + 2, hand[1] + 2.6);
    ctx.closePath();
    ctx.fillStyle = "#e8eef4";
    ctx.fill();
    ctx.strokeStyle = "rgba(120,150,180,0.9)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else if (attacking) {

    const q = Math.min(1, p.attackT / Math.max(0.01, p.attackDur));
    const ease = 1 - Math.pow(1 - q, 2.4);
    // Swing arc per move of the form (angle of the blade arm,
    // 0 = forward, negative = overhead). 振り下ろし sweeps down,
    // 振り上げ / 切り上げ sweep up (切り上げ bigger, with the leap),
    // 切りおろし raises the blade overhead first, then chops down,
    // 居合 cuts level while dashing through.
    const arcs: Record<string, [number, number]> = {
      down: [-2.55, 0.75],
      up: [0.85, -2.45],
      rising: [0.95, -2.85],
      slam: [-2.95, 0.95],
      iai: [-1.2, 0.55],
    };
    const [a0, a1] = arcs[p.attackKind ?? "down"] ?? arcs.down!;
    let ang: number;
    if (p.attackKind === "slam") {
      // Windup (first ~45%): blade rises from guard to overhead;
      // then the chop falls fast with the dive.
      ang = q < 0.45
        ? -1.7 + (a0 + 1.7) * (q / 0.45)
        : a0 + (a1 - a0) * (1 - Math.pow(1 - Math.min(1, (q - 0.45) / 0.4), 2.2));
    } else {
      ang = a0 + (a1 - a0) * ease;
    }
    const hand: [number, number] = [
      shoulder[0] + Math.cos(ang) * 24,
      shoulder[1] + Math.sin(ang) * 24,
    ];
    // 居合 speed lines streaming past the dashing body.
    if (p.attackKind === "iai" && q < 0.78) {
      ctx.strokeStyle = "rgba(160,220,255,0.8)";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      for (const off of [-46, -28, -8, 12]) {
        ctx.beginPath();
        ctx.moveTo(-58, shoulder[1] + off);
        ctx.lineTo(-6, shoulder[1] + off);
        ctx.stroke();
      }
    }
    // Slash crescent (trailing arc); bigger for 切り上げ / 切りおろし / 居合.
    // The slam's crescent only shows once the chop starts falling.
    const bigArc = p.attackKind === "rising" || p.attackKind === "slam" ||
      p.attackKind === "iai";
    if (q > 0.08 && q < 0.92 && (p.attackKind !== "slam" || q >= 0.45)) {
      const dirSign = Math.sign(a1 - a0);
      const trail = 1.15 * (bigArc ? 1.4 : 1);
      for (let i = 0; i < 3; i++) {
        const r = 58 + i * 9 + (bigArc ? 18 : p.attackKind === "up" ? 6 : 0);
        ctx.beginPath();
        ctx.arc(shoulder[0], shoulder[1], r, ang - dirSign * trail * (1 - i * 0.22), ang, dirSign < 0);
        ctx.strokeStyle = i === 0
          ? `rgba(255,255,255,${0.95 * (1 - q * 0.55)})`
          : `rgba(160,220,255,${(0.55 - i * 0.16) * (1 - q * 0.5)})`;
        ctx.lineWidth = 9 - i * 2.6;
        ctx.lineCap = "round";
        ctx.stroke();
      }
    }
    // Sleeve + hand
    limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 12, NAVY);
    ellipse(ctx, hand[0], hand[1], 5, 5);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Katana: handle, guard, curved blade
    const bladeAng = ang + 0.12;
    const tip: [number, number] = [
      hand[0] + Math.cos(bladeAng) * 52,
      hand[1] + Math.sin(bladeAng) * 52,
    ];
    const mid: [number, number] = [
      hand[0] + Math.cos(bladeAng) * 27 - Math.sin(bladeAng) * 3.5,
      hand[1] + Math.sin(bladeAng) * 27 + Math.cos(bladeAng) * 3.5,
    ];
    limb(ctx, hand[0] - Math.cos(bladeAng) * 9, hand[1] - Math.sin(bladeAng) * 9, hand[0], hand[1], 5.5, "#1e2a3d");
    ctx.fillStyle = "#d4a017";
    ellipse(ctx, hand[0] + Math.cos(bladeAng) * 2, hand[1] + Math.sin(bladeAng) * 2, 4.4, 4.4);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hand[0], hand[1]);
    ctx.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1]);
    ctx.strokeStyle = "#e8eef4";
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hand[0], hand[1]);
    ctx.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1]);
    ctx.strokeStyle = "rgba(120,150,180,0.8)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else if (p.weapon === "spear" || p.weapon === "gun" || p.weapon === "bomb") {
    // Held poses while moving / idle with each weapon equipped.
    const sway = walking || running ? Math.sin(phase) * 3 : Math.sin(p.time * 2.1) * 1.4;
    if (p.weapon === "spear") {
      const gripF: [number, number] = [shoulder[0] + 15, shoulder[1] + 15 + sway * 0.4];
      const gripB: [number, number] = [shoulder[0] - 7, shoulder[1] + 21];
      const butt: [number, number] = [gripB[0] - 34, gripB[1] + 12];
      const tipBase: [number, number] = [gripF[0] + 62 + (p.powerLevel ?? 0) * 16, gripF[1] - 34 - (p.powerLevel ?? 0) * 8];
      const tip: [number, number] = [tipBase[0] + 17, tipBase[1] - 10];
      limb(ctx, butt[0], butt[1], tipBase[0], tipBase[1], 4.8, "#8a5f30");
      poly(ctx, [tip, [tipBase[0] - 3, tipBase[1] - 5], [tipBase[0] + 5, tipBase[1] + 3]], "#e8eef4");
      ctx.strokeStyle = RED;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tipBase[0] - 2, tipBase[1] + 2);
      ctx.quadraticCurveTo(tipBase[0] - 8, tipBase[1] + 10, tipBase[0] - 13, tipBase[1] + 15);
      ctx.stroke();
      limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 11, NAVY_D);
      handDot(gripB);
      limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 12, NAVY);
      handDot(gripF);
    } else if (p.weapon === "gun") {
      // Carried at the ready, barrel angled up; ramrod pose is in the HUD.
      const origin: [number, number] = [shoulder[0] + 4, shoulder[1] + 13 + sway * 0.4];
      const ang = -0.34;
      const along = (d: number, side = 0): [number, number] => [
        origin[0] + Math.cos(ang) * d - Math.sin(ang) * side,
        origin[1] + Math.sin(ang) * d + Math.cos(ang) * side,
      ];
      limb(ctx, along(-19, 4)[0], along(-19, 4)[1], along(15, 2)[0], along(15, 2)[1], 8.5, "#7d5527");
      limb(ctx, along(5)[0], along(5)[1], along(56)[0], along(56)[1], 5, "#3c3f45");
      limb(ctx, along(50)[0], along(50)[1], along(56)[0], along(56)[1], 6.6, "#2c2f34");
      const gripB = along(-5, 7);
      const gripF = along(29, 5);
      limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 11, NAVY_D);
      handDot(gripB);
      limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 12, NAVY);
      handDot(gripF);
    } else {
      const hand: [number, number] = [shoulder[0] + 13, shoulder[1] + 17 + sway * 0.5];
      limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 12, NAVY);
      handDot(hand);
      // Held bomb grows with the power level (r 10 -> 14.2 at Lv3).
      const s = 1 + 0.14 * Math.min(Math.max(p.powerLevel ?? 0, 0), 3);
      ellipse(ctx, hand[0] + 5, hand[1] + 3, 10 * s, 10 * s);
      ctx.fillStyle = "#2c2f34";
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ellipse(ctx, hand[0] + 5 - 3.4 * s, hand[1] + 3 - 3.6 * s, 3 * s, 2.2 * s);
      ctx.fill();
      ctx.strokeStyle = "#c9b083";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(hand[0] + 5, hand[1] + 3 - 10 * s);
      ctx.quadraticCurveTo(
        hand[0] + 5 + 5 * s, hand[1] + 3 - 16 * s,
        hand[0] + 5 + 9 * s, hand[1] + 3 - 14 * s,
      );
      ctx.stroke();
    }
  } else {
    const armSwingF = walking || running ? -swing * 11 : Math.sin(p.time * 2.1 + 0.6) * 1.6;
    let handF: [number, number] = [7 + armSwingF, shoulderY + 25];
    if (p.anim === "jump") handF = [16, shoulderY + 6];
    else if (p.anim === "fall") handF = [17, shoulderY + 14];
    else if (p.anim === "skid") handF = [18, shoulderY + 18];
    limb(ctx, shoulder[0], shoulder[1], handF[0], handF[1], 12, NAVY);
    // Sleeve cuff
    ellipse(ctx, (shoulder[0] + handF[0]) / 2 + 2, (shoulder[1] + handF[1]) / 2 + 3, 7.5, 6);
    ctx.fillStyle = NAVY_L;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ellipse(ctx, handF[0], handF[1], 4.8, 4.8);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.stroke();
  }

  // --- Head ---
  const headX = 3;
  // Neck
  ctx.fillStyle = SKIN;
  ctx.fillRect(headX - 4, headY + 9, 8, 9);
  // Face
  ellipse(ctx, headX, headY, 14.5, 15);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Ear
  ellipse(ctx, headX - 12.5, headY + 2, 3.6, 4.4);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.stroke();
  // Hair cap (shaved pate sides, hair swept back to the topknot)
  ctx.beginPath();
  ctx.arc(headX, headY - 1, 14.8, Math.PI * 0.98, Math.PI * 2.02);
  ctx.quadraticCurveTo(headX + 4, headY - 9, headX - 6, headY - 8.5);
  ctx.quadraticCurveTo(headX - 13, headY - 8, headX - 14.6, headY - 1);
  ctx.closePath();
  ctx.fillStyle = HAIR;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Topknot (mage): folded hair pointing forward
  ctx.save();
  ctx.translate(headX - 2, headY - 15);
  ctx.rotate(-0.32);
  rr(ctx, -4, -8, 17, 7.5, 3.6);
  ctx.fillStyle = HAIR;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#c9b083";
  ctx.fillRect(-4.5, -3.4, 4, 3);
  ctx.restore();
  // Sideburn
  ctx.fillStyle = HAIR;
  ctx.fillRect(headX - 13.6, headY - 4, 3.4, 9);
  // Face details
  const blink = !p.dead && (p.time % 3.7) > 3.55;
  ctx.strokeStyle = "#33261a";
  ctx.lineCap = "round";
  if (p.dead || p.hurt) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX + 5, headY - 2);
    ctx.lineTo(headX + 10, headY + 3);
    ctx.moveTo(headX + 10, headY - 2);
    ctx.lineTo(headX + 5, headY + 3);
    ctx.stroke();
  } else if (blink) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX + 5, headY + 1);
    ctx.lineTo(headX + 10.5, headY + 1);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#2b2118";
    ellipse(ctx, headX + 8, headY + 0.5, 2.1, 3);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ellipse(ctx, headX + 8.8, headY - 0.6, 0.8, 1.1);
    ctx.fill();
  }
  // Eyebrow (determined when attacking / running)
  ctx.strokeStyle = "#33261a";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (attacking || running) {
    ctx.moveTo(headX + 4, headY - 5.5);
    ctx.lineTo(headX + 11.5, headY - 3.4);
  } else {
    ctx.moveTo(headX + 4.5, headY - 4.6);
    ctx.quadraticCurveTo(headX + 8, headY - 6, headX + 11.5, headY - 4.8);
  }
  ctx.stroke();
  // Nose + mouth
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(headX + 13.4, headY + 3);
  ctx.lineTo(headX + 12.2, headY + 6);
  ctx.stroke();
  ctx.beginPath();
  if (attacking) {
    ctx.arc(headX + 9, headY + 9.5, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = "#8a4a3a";
    ctx.fill();
  } else if (p.hurt || p.dead) {
    ctx.moveTo(headX + 6, headY + 10.5);
    ctx.quadraticCurveTo(headX + 9, headY + 8.6, headX + 12, headY + 10.5);
    ctx.stroke();
  } else {
    ctx.moveTo(headX + 6.5, headY + 9.6);
    ctx.quadraticCurveTo(headX + 9.5, headY + 11, headX + 12, headY + 9.4);
    ctx.stroke();
  }
  // Cheek blush
  ctx.fillStyle = "rgba(240,150,130,0.5)";
  ellipse(ctx, headX + 4.5, headY + 6.5, 3.6, 2.4);
  ctx.fill();

  ctx.restore(); // lean
  ctx.restore(); // translate/flip
}

// ---------------------------------------------------------------------------
// Enemies — procedural walk / windup / attack for every kind.
// ashigaru (katana), spear (long yari thrust), bow (yumi + arcing arrow),
// gun (tanegashima, aim + recoil + ramrod reload), ninja (hood, mask,
// shuriken, backflip). Elites （上位刀/槍/弓足軽） reuse their base
// kind's poses and weapon, told apart by a plain dark-iron helmet
// (low dome + neck guard, deliberately NO showy maedate crest),
// fuller lamellar armour with shoulder guards, deeper colours and a
// slightly larger build; the spear elite also carries the big sashimono
// back flag the plain spearman used to wear. No ground shadows,
// matching the hero.
// ---------------------------------------------------------------------------
export type EnemyArtKind =
  | "ashigaru" | "spear" | "bow" | "gun" | "ninja"
  | "katanaElite" | "spearElite" | "bowElite";

export interface EnemyPose {
  cx: number; bottom: number; dir: 1 | -1;
  state: string; stateT: number; animT: number; vx: number; vy: number;
  flash: boolean; windup: boolean; time: number;
  kind: EnemyArtKind;
  /** Aim angle in facing-local space (0 = straight ahead). */
  aim: number;
  /** Gun reload progress 0..1, or -1 when not reloading. */
  reload: number;
  /** Spear elite's chained sweep （薙ぎ） windup / strike pose. */
  sweep?: boolean;
}

interface Palette {
  armor: string; armorD: string; cloth: string; pants: string;
  pantsD: string; wrap: string; wrapD: string; hat: string; hatD: string;
  accent: string; sleeve: string;
}

const PALETTES: Record<EnemyArtKind, Palette> = {
  ashigaru: {
    armor: "#7a6248", armorD: "#5f4c36", cloth: "#8c7a5c", pants: "#4e4a42",
    pantsD: "#403c35", wrap: "#6d6455", wrapD: "#57503f", hat: "#c9a86a",
    hatD: "#a07f42", accent: "#b03a2e", sleeve: "#6d5a40",
  },
  spear: {
    armor: "#33548a", armorD: "#24406b", cloth: "#5c7296", pants: "#3d4454",
    pantsD: "#313845", wrap: "#5a6474", wrapD: "#49525f", hat: "#7d94b5",
    hatD: "#5f7696", accent: "#e8eef4", sleeve: "#42597c",
  },
  bow: {
    armor: "#3c7350", armorD: "#2f5d3a", cloth: "#7d9c80", pants: "#44503f",
    pantsD: "#374233", wrap: "#66755c", wrapD: "#54624b", hat: "#a8bf7d",
    hatD: "#87a05e", accent: "#f2c49b", sleeve: "#4c6b52",
  },
  gun: {
    armor: "#96402c", armorD: "#7a3324", cloth: "#a97a5c", pants: "#4e4238",
    pantsD: "#40362d", wrap: "#6d5a4a", wrapD: "#594a3d", hat: "#c98a5e",
    hatD: "#a96f47", accent: "#f6d67c", sleeve: "#7d4a38",
  },
  ninja: {
    armor: "#232946", armorD: "#1a1f38", cloth: "#2c3357", pants: "#1e2440",
    pantsD: "#171c31", wrap: "#2c3357", wrapD: "#232946", hat: "#232946",
    hatD: "#1a1f38", accent: "#c0392b", sleeve: "#232946",
  },
  // Elites: same colour family as the base kind, deeper and richer;
  // hat/hatD are the plain iron helmet tones.
  katanaElite: {
    armor: "#6e3b2a", armorD: "#532c1f", cloth: "#7a5a44", pants: "#453d34",
    pantsD: "#38312a", wrap: "#5d5346", wrapD: "#4a4238", hat: "#3a3f47",
    hatD: "#2b2f36", accent: "#c9a227", sleeve: "#5d4030",
  },
  spearElite: {
    armor: "#1f3a5f", armorD: "#162c49", cloth: "#46586e", pants: "#333c4a",
    pantsD: "#29313d", wrap: "#4c5666", wrapD: "#3e4756", hat: "#363c45",
    hatD: "#282d34", accent: "#d8dee6", sleeve: "#2c4258",
  },
  bowElite: {
    armor: "#234d33", armorD: "#1a3d28", cloth: "#5d7a5e", pants: "#3a4638",
    pantsD: "#2f3a2e", wrap: "#55654e", wrapD: "#45543f", hat: "#383e42",
    hatD: "#2a2f33", accent: "#e8c96a", sleeve: "#37543f",
  },
};

export function drawEnemyCanvas(ctx: Ctx, e: EnemyPose) {
  const c = (normal: string) => (e.flash ? "#ffffff" : normal);
  const pal = PALETTES[e.kind];
  const elite = e.kind === "katanaElite" || e.kind === "spearElite" || e.kind === "bowElite";
  // Weapon / pose logic follows the base kind; elite only changes
  // palette, helmet, armour bulk and build size.
  const base: EnemyArtKind = e.kind === "katanaElite" ? "ashigaru"
    : e.kind === "spearElite" ? "spear"
    : e.kind === "bowElite" ? "bow" : e.kind;
  const ARMOR = c(pal.armor);
  const ARMOR_D = c(pal.armorD);
  const CLOTH = c(pal.cloth);
  const PANTS = c(pal.pants);
  const SKIN = c("#e8b58c");
  const HAT = c(pal.hat);
  const ACCENT = c(pal.accent);
  const ninja = base === "ninja";

  ctx.save();
  ctx.translate(e.cx, e.bottom);
  const build = elite ? 1.05 : 1;
  ctx.scale(e.dir * build, build);

  const dead = e.state === "dead";
  if (dead) {
    const k = Math.min(1, e.stateT * 3);
    ctx.globalAlpha = Math.max(0, 1 - e.stateT / 0.9);
    ctx.rotate(1.38 * k * k);
  }
  const leaping = e.state === "leap";
  if (leaping) {
    // Backflip rotation through the jump arc.
    const k = Math.max(0, Math.min(1, 1 - e.stateT / 0.62));
    ctx.translate(0, -26);
    ctx.rotate(-Math.PI * 2 * k * k * (3 - 2 * k));
    ctx.translate(0, 26);
  }
  const moving = Math.abs(e.vx) > 8 && !dead && !leaping;
  const speedRate = ninja ? 8.5 + Math.abs(e.vx) / 11 : 5.5 + Math.abs(e.vx) / 13;
  const phase = e.animT * speedRate;
  const swing = moving ? Math.sin(phase) : 0;
  const bob = moving
    ? -Math.abs(Math.cos(phase)) * (ninja ? 3 : 2)
    : Math.sin(e.time * 2 + e.cx) * 0.8;
  const shake = e.windup && base !== "gun" ? (Math.random() - 0.5) * 3 : 0;
  ctx.translate(shake, 0);

  let lean = moving ? (ninja ? 0.16 : 0.08) : 0;
  if (e.state === "windup") lean = base === "bow" ? -0.05 : -0.16;
  else if (e.state === "strike") lean = base === "gun" ? -0.14 : 0.3;
  else if (e.state === "stun") lean = -0.26;
  else if (e.state === "recover") lean = base === "gun" ? 0.04 : 0.12;

  const hipY = -36 + bob;
  const shoulderY = -57 + bob;
  const headY = -70 + bob;

  let footF: [number, number] = [8, 0];
  let footB: [number, number] = [-7, 0];
  if (leaping) {
    footF = [12, -18];
    footB = [-6, -24];
  } else if (moving) {
    const amp = ninja ? 19 : 15;
    const lift = ninja ? 9 : 6;
    footF = [swing * amp, -Math.max(0, Math.cos(phase)) * lift];
    footB = [-swing * amp, -Math.max(0, -Math.cos(phase)) * lift];
  } else if (e.state === "strike" && (base === "ashigaru" || base === "spear")) {
    footF = [19, 0];
    footB = [-15, 0];
  } else if (e.state === "windup" || base === "bow" || base === "gun") {
    footF = [11, 0];
    footB = [-11, 0];
  }

  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(lean);
  ctx.translate(0, -hipY);

  // --- Back gear: sashimono (spear ELITE only — the big back flag is
  //     his marker; the plain spear ashigaru carries none), quiver
  //     (bow), powder flask (gun), flowing scarf (ninja) ---
  if (e.kind === "spearElite") {
    // Enlarged sashimono: pole top at shoulderY-46 (about 108px above
    // the feet once the elite 1.05 build is applied, was ~91px), cloth
    // about 29x26 local px (was ~18x20), crest radius 6.2 (was 4.6).
    limb(ctx, -9, hipY - 2, -15, shoulderY - 46, 4.2, c("#5d4023"));
    ctx.fillStyle = c("#d4a017");
    ellipse(ctx, -15, shoulderY - 48, 3.4, 3.4);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    const wave = Math.sin(e.time * 5 + e.cx) * 2.8;
    ctx.beginPath();
    ctx.moveTo(-15, shoulderY - 46);
    ctx.quadraticCurveTo(-38, shoulderY - 43 + wave, -44, shoulderY - 33 + wave * 1.3);
    ctx.quadraticCurveTo(-46, shoulderY - 25 + wave, -43, shoulderY - 20 + wave);
    ctx.quadraticCurveTo(-29, shoulderY - 23, -14, shoulderY - 21);
    ctx.closePath();
    ctx.fillStyle = c("#24406b");
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = c("#f4efe2");
    ellipse(ctx, -29, shoulderY - 33 + wave * 0.7, 6.2, 6.2);
    ctx.fill();
    ctx.fillStyle = c("#24406b");
    ellipse(ctx, -29, shoulderY - 33 + wave * 0.7, 3.1, 3.1);
    ctx.fill();
  } else if (base === "bow") {
    ctx.save();
    ctx.translate(-11, shoulderY + 8);
    ctx.rotate(0.5);
    rr(ctx, -6, -4, 12, 30, 4);
    ctx.fillStyle = c("#7d5527");
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    for (let i = -1; i <= 1; i++) {
      limb(ctx, i * 3.6, -4, i * 4.4, -17, 2.2, c("#a97a42"));
      ctx.fillStyle = c("#e88bb0");
      poly(ctx, [[i * 4.4, -17], [i * 4.4 - 3.4, -23], [i * 4.4 + 1, -19]], c("#e88bb0"), false);
    }
    ctx.restore();
  } else if (base === "gun") {
    // Powder flask + bullet pouch at the back hip
    ellipse(ctx, -13, hipY + 2, 6, 8);
    ctx.fillStyle = c("#5d4023");
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = c("#d4a017");
    ctx.fillRect(-15, hipY - 8, 4, 4);
  } else if (ninja) {
    // Red scarf streaming behind
    const wave = Math.sin(e.time * 7 + e.cx * 0.1) * 4;
    const stream = moving || leaping ? 16 : 4;
    ctx.beginPath();
    ctx.moveTo(-6, shoulderY - 2);
    ctx.quadraticCurveTo(-22 - stream, shoulderY + 2 + wave, -34 - stream, shoulderY + 12 + wave * 1.4);
    ctx.quadraticCurveTo(-20 - stream * 0.6, shoulderY + 9, -7, shoulderY + 6);
    ctx.closePath();
    ctx.fillStyle = ACCENT;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // --- Back arm (weapon kinds grip with both hands; handled per weapon) ---
  const twoHanded = base === "spear" || base === "gun";
  if (!twoHanded) {
    let handB: [number, number] = [-6 - swing * 8, shoulderY + 22];
    if (base === "bow" && (e.state === "windup" || e.state === "strike")) {
      // Drawing hand pulls the string back to the cheek.
      const pull = e.state === "windup" ? 1 : 0.25;
      handB = [16 - pull * 22, shoulderY + 2];
    } else if (ninja && e.state === "windup") {
      handB = [-16, shoulderY + 6];
    } else if (leaping) {
      handB = [-15, shoulderY + 14];
    }
    limb(ctx, -3, shoulderY + 3, handB[0], handB[1], 10, c(pal.sleeve));
    ellipse(ctx, handB[0], handB[1], 4.4, 4.4);
    ctx.fillStyle = ninja ? c(pal.sleeve) : SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // --- Legs ---
  const drawLeg = (foot: [number, number], front: boolean) => {
    const hipX = front ? 4.5 : -4.5;
    const kneeX = (hipX + foot[0]) / 2 + 4;
    const kneeY = (hipY + foot[1]) / 2 + 2;
    limb(ctx, hipX, hipY, kneeX, kneeY, 11, front ? PANTS : c(pal.pantsD));
    limb(ctx, kneeX, kneeY, foot[0], foot[1] - 4, 8.5, front ? c(pal.wrap) : c(pal.wrapD));
    if (ninja) {
      // Tabi sock + dark sandal
      ctx.fillStyle = c("#2c3357");
      ellipse(ctx, foot[0] + 2, foot[1] - 2.4, 7.6, 3.4);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else {
      ctx.fillStyle = c("#8a5f30");
      ellipse(ctx, foot[0] + 2, foot[1] - 1.6, 8, 3.1);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  };
  drawLeg(footB, false);

  // --- Torso ---
  ctx.beginPath();
  ctx.moveTo(-12, shoulderY - 2);
  ctx.quadraticCurveTo(0, shoulderY - 6, 13, shoulderY - 1);
  ctx.lineTo(11, hipY + 4);
  ctx.quadraticCurveTo(0, hipY + 8, -11, hipY + 4);
  ctx.closePath();
  ctx.fillStyle = CLOTH;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.stroke();
  if (ninja) {
    // Wrapped cloth bands instead of lamellar armor
    ctx.strokeStyle = c("#171c31");
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const py = shoulderY + 6 + i * 8;
      ctx.beginPath();
      ctx.moveTo(-11, py);
      ctx.lineTo(12, py - 3);
      ctx.stroke();
    }
    // Short sword (ninjato) on the back
    ctx.save();
    ctx.translate(-8, shoulderY + 2);
    ctx.rotate(0.85);
    limb(ctx, 0, 0, -24, 0, 5, c("#171c31"));
    limb(ctx, 0, 0, 9, 0, 4.6, c("#3c3f45"));
    ctx.restore();
  } else {
    // Lamellar cuirass; elites wear it fuller (wider rows, an extra
    // row of lacing dots) with a longer skirt of tassets.
    const rows = elite ? 3 : 3;
    for (let i = 0; i < rows; i++) {
      const py = shoulderY + 4 + i * 8.5;
      ctx.fillStyle = i % 2 === 0 ? ARMOR : ARMOR_D;
      rr(ctx, elite ? -13 : -11.5, py, elite ? 27 : 24, 8, 2.5);
      ctx.fill();
      ctx.strokeStyle = "rgba(38,48,63,0.7)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = ACCENT;
      for (let d = 0; d < 4; d++) {
        ellipse(ctx, -7 + d * 6, py + 4, elite ? 1.8 : 1.5, elite ? 1.8 : 1.5);
        ctx.fill();
      }
    }
    for (let i = 0; i < 3; i++) {
      const fx = -11 + i * 8;
      poly(ctx, [[fx, hipY + 2], [fx + 8, hipY + 2],
        [fx + 9, hipY + (elite ? 17 : 13)], [fx - 1, hipY + (elite ? 17 : 13)]],
        i % 2 === 0 ? ARMOR_D : ARMOR);
    }
    if (elite) {
      // Shoulder guards (sode): two layered plates hanging from each
      // shoulder — the clearest armour tell at a glance.
      for (const sx of [-13, 13]) {
        for (let i = 0; i < 2; i++) {
          const py = shoulderY + 1 + i * 7.5;
          ctx.fillStyle = i % 2 === 0 ? ARMOR_D : ARMOR;
          rr(ctx, sx - 6.5, py, 13, 7.5, 3);
          ctx.fill();
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.fillStyle = ACCENT;
        ellipse(ctx, sx, shoulderY + 4.5, 1.7, 1.7);
        ctx.fill();
      }
    }
  }
  // Sash / obi
  ctx.fillStyle = ninja ? ACCENT : c("#b03a2e");
  ctx.fillRect(-12, hipY - 4, 24.5, 5.5);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(-12, hipY - 4, 24.5, 5.5);

  drawLeg(footF, true);

  // --- Front arm + weapon by kind ---
  const shoulder: [number, number] = [6, shoulderY + 3];
  const handCircle = (hand: [number, number]) => {
    ellipse(ctx, hand[0], hand[1], 4.8, 4.8);
    ctx.fillStyle = ninja ? c(pal.sleeve) : SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };

  if (base === "ashigaru") {
    let bladeAng: number;
    let hand: [number, number];
    if (e.state === "windup") {
      bladeAng = -2.35;
      hand = [shoulder[0] + Math.cos(-1.9) * 20, shoulder[1] + Math.sin(-1.9) * 20];
    } else if (e.state === "strike") {
      bladeAng = 0.35;
      hand = [shoulder[0] + Math.cos(0.15) * 23, shoulder[1] + Math.sin(0.15) * 23];
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1], 52, -1.9, 0.35);
      ctx.strokeStyle = "rgba(255,240,220,0.85)";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1], 63, -1.6, 0.3);
      ctx.strokeStyle = "rgba(255,180,140,0.5)";
      ctx.lineWidth = 5;
      ctx.stroke();
    } else if (e.state === "recover") {
      bladeAng = 1.15;
      hand = [shoulder[0] + 15, shoulder[1] + 17];
    } else if (e.state === "stun") {
      bladeAng = 1.7;
      hand = [shoulder[0] + 9, shoulder[1] + 21];
    } else {
      bladeAng = 0.95 + swing * 0.18;
      hand = [shoulder[0] + 10 - swing * 7, shoulder[1] + 21];
    }
    limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 11, c(pal.sleeve));
    handCircle(hand);
    const tip: [number, number] = [
      hand[0] + Math.cos(bladeAng) * 44,
      hand[1] + Math.sin(bladeAng) * 44,
    ];
    limb(ctx, hand[0] - Math.cos(bladeAng) * 8, hand[1] - Math.sin(bladeAng) * 8, hand[0], hand[1], 5, c("#33261a"));
    ctx.fillStyle = c("#8d9299");
    ellipse(ctx, hand[0] + Math.cos(bladeAng) * 2, hand[1] + Math.sin(bladeAng) * 2, 4, 4);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hand[0], hand[1]);
    ctx.lineTo(tip[0], tip[1]);
    ctx.strokeStyle = e.flash ? "#ffffff" : "#dfe7ee";
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.stroke();
  } else if (base === "spear") {
    // Long yari: pulled back in windup, thrust far forward on strike.
    // The elite's chained sweep instead winds the spear up to the
    // side and whips it around in a wide horizontal arc.
    let ext = 6;
    let ang = -0.32 + swing * 0.05;
    if (e.sweep && e.state === "windup") { ext = -26; ang = 0.85; }
    else if (e.sweep && e.state === "strike") { ext = 34; ang = -0.28; }
    else if (e.state === "windup") { ext = -20; ang = -0.1; }
    else if (e.state === "strike") { ext = 52; ang = -0.02; }
    else if (e.state === "recover") { ext = 18; ang = 0.16; }
    else if (e.state === "stun") { ext = -6; ang = 0.55; }
    const gripF: [number, number] = [shoulder[0] + 17 + ext * 0.55, shoulder[1] + 13 + Math.sin(ang) * 20];
    const gripB: [number, number] = [shoulder[0] - 4 + ext * 0.4, shoulder[1] + 19];
    const butt: [number, number] = [gripB[0] - Math.cos(ang) * 34, gripB[1] - Math.sin(ang) * 34];
    const tipBase: [number, number] = [gripF[0] + Math.cos(ang) * 74, gripF[1] + Math.sin(ang) * 74];
    const tip: [number, number] = [tipBase[0] + Math.cos(ang) * 24, tipBase[1] + Math.sin(ang) * 24];
    if (e.sweep && e.state === "strike") {
      // Sweep arc around the body (covers front and behind)
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1] + 6, 96, -2.6, 0.5);
      ctx.strokeStyle = "rgba(200,228,255,0.8)";
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1] + 6, 112, -2.2, 0.35);
      ctx.strokeStyle = "rgba(140,190,240,0.45)";
      ctx.lineWidth = 6;
      ctx.stroke();
    } else if (e.state === "strike") {
      // Thrust speed lines
      ctx.strokeStyle = "rgba(200,228,255,0.75)";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      for (const off of [-9, 0, 9]) {
        ctx.beginPath();
        ctx.moveTo(tip[0] - 66, tip[1] + off);
        ctx.lineTo(tip[0] - 12, tip[1] + off * 0.6);
        ctx.stroke();
      }
    }
    limb(ctx, butt[0], butt[1], tipBase[0], tipBase[1], 4.6, c("#8a5f30"));
    // Spearhead
    const px = -Math.sin(ang), py = Math.cos(ang);
    poly(ctx, [
      [tip[0], tip[1]],
      [tipBase[0] + px * 4.4, tipBase[1] + py * 4.4],
      [tipBase[0] - px * 4.4, tipBase[1] - py * 4.4],
    ], e.flash ? "#ffffff" : "#dfe7ee");
    // Red tassel under the head
    ctx.strokeStyle = c("#c0392b");
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tipBase[0] - Math.cos(ang) * 4, tipBase[1] - Math.sin(ang) * 4);
    ctx.quadraticCurveTo(tipBase[0] - 8, tipBase[1] + 9, tipBase[0] - 13, tipBase[1] + 16);
    ctx.stroke();
    limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 10, c(pal.sleeve));
    handCircle(gripB);
    limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 11, c(pal.sleeve));
    handCircle(gripF);
  } else if (base === "bow") {
    // Tall yumi held out front; string drawn to the cheek in windup.
    const bowX = shoulder[0] + 21;
    const bowTop: [number, number] = [bowX - 3, shoulderY - 44];
    const bowBot: [number, number] = [bowX - 3, shoulderY + 50];
    const aiming = e.state === "windup" || e.state === "strike";
    const pull = e.state === "windup" ? 24 : e.state === "strike" ? 3 : 6;
    const stringMid: [number, number] = [bowX + 7 - pull, shoulderY + 3];
    // Bow limb
    ctx.beginPath();
    ctx.moveTo(bowTop[0], bowTop[1]);
    ctx.quadraticCurveTo(bowX + 13, shoulderY + 3, bowBot[0], bowBot[1]);
    ctx.strokeStyle = c("#6d4a26");
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bowTop[0], bowTop[1]);
    ctx.quadraticCurveTo(bowX + 13, shoulderY + 3, bowBot[0], bowBot[1]);
    ctx.strokeStyle = c("#a97a42");
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // String
    ctx.strokeStyle = e.flash ? "#ffffff" : "rgba(245,242,230,0.95)";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(bowTop[0], bowTop[1]);
    ctx.lineTo(stringMid[0], stringMid[1]);
    ctx.lineTo(bowBot[0], bowBot[1]);
    ctx.stroke();
    // Nocked arrow while drawing: the exact same arrow that flies
    // (drawArrowCanvas), tail resting on the drawn string.
    if (e.state === "windup") {
      ctx.save();
      ctx.translate(stringMid[0] + 35, stringMid[1]);
      drawArrowCanvas(ctx, { flash: e.flash });
      ctx.restore();
    }
    // Front arm holds the grip; relaxed carry when not aiming
    const grip: [number, number] = aiming
      ? [bowX + 6, shoulderY + 3]
      : [shoulder[0] + 13 - swing * 6, shoulder[1] + 20];
    limb(ctx, shoulder[0], shoulder[1], grip[0], grip[1], 11, c(pal.sleeve));
    handCircle(grip);
  } else if (base === "gun") {
    // Tanegashima matchlock: aimed in windup, recoil on strike,
    // ramrod work while reloading.
    const aiming = e.state === "windup" || e.state === "strike";
    const recoil = e.state === "strike" ? 9 : 0;
    const ang = aiming ? e.aim : e.reload >= 0 ? -0.5 : 0.42 + swing * 0.06;
    const origin: [number, number] = [
      shoulder[0] + 8 - Math.cos(ang) * recoil,
      shoulder[1] + 7 - Math.sin(ang) * recoil,
    ];
    const along = (d: number, side = 0): [number, number] => [
      origin[0] + Math.cos(ang) * d - Math.sin(ang) * side,
      origin[1] + Math.sin(ang) * d + Math.cos(ang) * side,
    ];
    // Wooden stock
    limb(ctx, along(-20, 3)[0], along(-20, 3)[1], along(16, 2)[0], along(16, 2)[1], 8.5, c("#7d5527"));
    limb(ctx, along(-20, 3)[0], along(-20, 3)[1], along(-8, 9)[0], along(-8, 9)[1], 7, c("#6d4a26"));
    // Barrel
    limb(ctx, along(6)[0], along(6)[1], along(58)[0], along(58)[1], 5, c("#3c3f45"));
    limb(ctx, along(52)[0], along(52)[1], along(58)[0], along(58)[1], 6.4, c("#2c2f34"));
    // Match cord + serpentine
    ctx.strokeStyle = c("#c9b083");
    ctx.lineWidth = 2;
    ctx.beginPath();
    const serp = along(2, -5);
    ctx.moveTo(serp[0], serp[1]);
    ctx.quadraticCurveTo(serp[0] - 6, serp[1] - 9, serp[0] - 13, serp[1] - 4);
    ctx.stroke();
    if (e.state === "windup") {
      // Glowing match tip
      const glow = 0.6 + Math.sin(e.time * 18) * 0.4;
      ctx.fillStyle = `rgba(255,${Math.round(140 + glow * 80)},60,${0.65 + glow * 0.35})`;
      ellipse(ctx, serp[0] - 2, serp[1] - 4, 3, 3);
      ctx.fill();
    }
    if (e.state === "strike") {
      // Muzzle flash star
      const m = along(62);
      ctx.fillStyle = "rgba(255,214,110,0.95)";
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + ang;
        const r = i % 2 === 0 ? 21 : 8;
        const x = m[0] + Math.cos(a) * r;
        const y = m[1] + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,250,230,0.98)";
      ellipse(ctx, m[0], m[1], 7, 7);
      ctx.fill();
    }
    // Hands: rear hand on the grip, front hand under the barrel.
    // While reloading the front hand works the ramrod up and down.
    let gripF = along(30, 5);
    if (e.reload >= 0) {
      const rod = Math.sin(e.reload * Math.PI * 4) * 13;
      const rodTop = along(58 + rod, -2);
      const rodBot = along(30 + rod, -2);
      limb(ctx, rodBot[0], rodBot[1], rodTop[0], rodTop[1], 2.6, c("#a97a42"));
      gripF = along(44 + rod, 2);
    }
    const gripB = along(-4, 6);
    limb(ctx, -3, shoulderY + 3, gripB[0], gripB[1], 10, c(pal.sleeve));
    handCircle(gripB);
    limb(ctx, shoulder[0], shoulder[1], gripF[0], gripF[1], 11, c(pal.sleeve));
    handCircle(gripF);
  } else {
    // Ninja: shuriken throw pose
    let hand: [number, number];
    if (e.state === "windup") hand = [shoulder[0] + 4, shoulder[1] - 17];
    else if (e.state === "strike") hand = [shoulder[0] + 25, shoulder[1] + 2];
    else if (leaping) hand = [shoulder[0] + 17, shoulder[1] - 8];
    else if (e.state === "stun") hand = [shoulder[0] + 8, shoulder[1] + 21];
    else hand = [shoulder[0] + 11 - swing * 9, shoulder[1] + 19];
    limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 10.5, c(pal.sleeve));
    handCircle(hand);
    if (e.state === "windup" || e.state === "patrol" || e.state === "chase") {
      // Held shuriken between the fingers: same outlined design as the
      // flying one (drawShurikenCanvas), drawn over the hand so the
      // whole star — points and outline — stays readable.
      ctx.save();
      ctx.translate(hand[0] + 3, hand[1] - 4);
      ctx.rotate(e.time * 2.4);
      drawShurikenCanvas(ctx, 12.5, { flash: e.flash });
      ctx.restore();
    }
    if (e.state === "strike") {
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1], 34, -1.15, 0.25);
      ctx.strokeStyle = "rgba(190,215,240,0.7)";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.stroke();
    }
  }

  // --- Head ---
  const headX = 2.5;
  if (ninja) {
    // Hood + mask: only the eyes show.
    ellipse(ctx, headX, headY, 13.5, 14);
    ctx.fillStyle = c(pal.armor);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Hood knot tails
    ctx.strokeStyle = c(pal.armorD);
    ctx.lineWidth = 4.4;
    ctx.lineCap = "round";
    const tailWave = Math.sin(e.time * 6.5 + e.cx) * 3;
    ctx.beginPath();
    ctx.moveTo(headX - 11, headY - 8);
    ctx.quadraticCurveTo(headX - 20, headY - 2 + tailWave, headX - 23, headY + 7 + tailWave);
    ctx.stroke();
    // Eye slit
    rr(ctx, headX - 8, headY - 5, 21, 8.5, 4);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (dead || e.state === "stun") {
      ctx.strokeStyle = "#33261a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(headX + 4.5, headY - 3.4);
      ctx.lineTo(headX + 9.5, headY + 1.6);
      ctx.moveTo(headX + 9.5, headY - 3.4);
      ctx.lineTo(headX + 4.5, headY + 1.6);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#1c1410";
      ellipse(ctx, headX + 7.5, headY - 0.8, 2.1, 2.7);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ellipse(ctx, headX + 8.2, headY - 1.7, 0.8, 1);
      ctx.fill();
      ctx.strokeStyle = "#33261a";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(headX + 3.5, headY - 4.6);
      ctx.lineTo(headX + 11, headY - 3.2);
      ctx.stroke();
    }
    // Mask folds
    ctx.strokeStyle = "rgba(10,13,26,0.55)";
    ctx.lineWidth = 1.6;
    for (const off of [5, 9]) {
      ctx.beginPath();
      ctx.moveTo(headX - 9, headY + off);
      ctx.quadraticCurveTo(headX + 2, headY + off + 2.4, headX + 12, headY + off - 1);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = SKIN;
    ctx.fillRect(headX - 4, headY + 8, 8, 8);
    ellipse(ctx, headX, headY, 13, 13.5);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "#33261a";
    ctx.lineCap = "round";
    if (dead || e.state === "stun") {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(headX + 4.5, headY - 1);
      ctx.lineTo(headX + 9.5, headY + 4);
      ctx.moveTo(headX + 9.5, headY - 1);
      ctx.lineTo(headX + 4.5, headY + 4);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#2b2118";
      ellipse(ctx, headX + 7.5, headY + 1.5, 2, 2.8);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(headX + 3.5, headY - 4.5);
      ctx.lineTo(headX + 11, headY - 1.8);
      ctx.stroke();
    }
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (e.state === "windup" || e.state === "strike") {
      ctx.arc(headX + 8, headY + 8.5, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = c("#8a4a3a");
      ctx.fill();
    } else {
      ctx.moveTo(headX + 5.5, headY + 9.5);
      ctx.lineTo(headX + 11.5, headY + 8.6);
      ctx.stroke();
    }
    if (elite) {
      // Plain iron helmet (tetsu-kabuto): a low riveted dome with a
      // short peak and a flared neck guard (shikoro). Deliberately
      // no maedate crest or other showy fitting — a working
      // soldier's helmet, distinct from the base kind's jingasa.
      // Neck guard first (behind the jaw line)
      ctx.beginPath();
      ctx.moveTo(headX - 14, headY - 4);
      ctx.quadraticCurveTo(headX - 17, headY + 8, headX - 13, headY + 14);
      ctx.quadraticCurveTo(headX - 4, headY + 10, headX - 5, headY - 2);
      ctx.closePath();
      ctx.fillStyle = c(pal.hatD);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = "rgba(20,24,30,0.55)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(headX - 15.5, headY + 3);
      ctx.quadraticCurveTo(headX - 10, headY + 6, headX - 5.5, headY + 4);
      ctx.stroke();
      // Dome
      ctx.beginPath();
      ctx.moveTo(headX - 14.5, headY - 3);
      ctx.quadraticCurveTo(headX - 13, headY - 19, headX, headY - 20.5);
      ctx.quadraticCurveTo(headX + 13, headY - 19, headX + 14.5, headY - 3);
      ctx.quadraticCurveTo(headX, headY + 1.5, headX - 14.5, headY - 3);
      ctx.closePath();
      const hg = ctx.createLinearGradient(headX - 14, 0, headX + 14, 0);
      hg.addColorStop(0, c(pal.hatD));
      hg.addColorStop(0.45, HAT);
      hg.addColorStop(1, c(pal.hatD));
      ctx.fillStyle = hg;
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Plate seams + rivets (plain, no crest)
      ctx.strokeStyle = "rgba(18,22,28,0.5)";
      ctx.lineWidth = 1.3;
      for (const off of [-8, 0, 8]) {
        ctx.beginPath();
        ctx.moveTo(headX + off * 0.35, headY - 19.5 + Math.abs(off) * 0.22);
        ctx.quadraticCurveTo(headX + off, headY - 11, headX + off * 1.35, headY - 3.5);
        ctx.stroke();
      }
      ctx.fillStyle = c("#9aa4ae");
      for (const off of [-10, -5, 0, 5, 10]) {
        ellipse(ctx, headX + off, headY - 5.2 + Math.abs(off) * 0.1, 1.25, 1.25);
        ctx.fill();
      }
      // Short peak over the brow
      ctx.beginPath();
      ctx.moveTo(headX + 6, headY - 5.5);
      ctx.quadraticCurveTo(headX + 16, headY - 6.5, headX + 19, headY - 3);
      ctx.quadraticCurveTo(headX + 12, headY - 1.8, headX + 6, headY - 2.4);
      ctx.closePath();
      ctx.fillStyle = c(pal.hatD);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Chin cord
      ctx.strokeStyle = c("#8a4a3a");
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(headX - 11, headY - 2);
      ctx.quadraticCurveTo(headX + 2, headY + 13, headX + 12, headY - 2);
      ctx.stroke();
    } else {
    // Jingasa (conical hat), tinted per kind
    ctx.beginPath();
    ctx.moveTo(headX - 24, headY - 6);
    ctx.quadraticCurveTo(headX, headY - 26, headX + 24, headY - 6);
    ctx.quadraticCurveTo(headX, headY - 1.5, headX - 24, headY - 6);
    ctx.closePath();
    const hg = ctx.createLinearGradient(headX - 24, 0, headX + 24, 0);
    hg.addColorStop(0, c(pal.hatD));
    hg.addColorStop(0.5, HAT);
    hg.addColorStop(1, c(pal.hatD));
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(60,50,36,0.45)";
    ctx.lineWidth = 1.4;
    for (const off of [-14, -7, 0, 7, 14]) {
      ctx.beginPath();
      ctx.moveTo(headX + off * 0.25, headY - 19 + Math.abs(off) * 0.35);
      ctx.lineTo(headX + off * 1.45, headY - 5.5);
      ctx.stroke();
    }
    ctx.strokeStyle = c("#8a4a3a");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(headX - 10, headY - 4);
    ctx.quadraticCurveTo(headX + 2, headY + 13, headX + 12, headY - 3);
    ctx.stroke();
    }
  }

  ctx.restore(); // lean
  ctx.restore(); // translate/flip
}

// ---------------------------------------------------------------------------
// Tenshu interior (stage 4): plaster walls, pillars, shoji, byobu screens,
// crest banners, ceiling beams. Warm lantern light, slight parallax.
// ---------------------------------------------------------------------------
function drawTenshuBackground(
  ctx: Ctx, camX: number, viewW: number, viewH: number, groundY: number, time: number,
) {
  const wall = ctx.createLinearGradient(0, 0, 0, viewH);
  wall.addColorStop(0, "#e9dcc0");
  wall.addColorStop(0.55, "#f2e7cd");
  wall.addColorStop(1, "#e2d0ab");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, viewW, viewH);

  // Shoji panel grid (far layer, slow parallax)
  const shojiSpan = 168;
  const shojiOff = -((camX * 0.3) % shojiSpan);
  for (let x = shojiOff - shojiSpan; x < viewW + shojiSpan; x += shojiSpan) {
    ctx.fillStyle = "rgba(250,246,232,0.85)";
    ctx.fillRect(x + 8, 74, shojiSpan - 16, groundY - 150);
    ctx.strokeStyle = "rgba(109,74,38,0.75)";
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 8, 74, shojiSpan - 16, groundY - 150);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(140,104,62,0.55)";
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x + 8 + (i * (shojiSpan - 16)) / 4, 74);
      ctx.lineTo(x + 8 + (i * (shojiSpan - 16)) / 4, groundY - 76);
      ctx.stroke();
    }
    for (let i = 1; i < 6; i++) {
      const y = 74 + (i * (groundY - 150)) / 6;
      ctx.beginPath();
      ctx.moveTo(x + 8, y);
      ctx.lineTo(x + shojiSpan - 8, y);
      ctx.stroke();
    }
    // Soft light through the paper
    ctx.fillStyle = "rgba(255,238,190,0.20)";
    ctx.fillRect(x + 8, 74, shojiSpan - 16, 90);
  }

  // Byobu folding screens (gold, pine silhouettes) mid layer
  const byobuSpan = 560;
  const byobuOff = -((camX * 0.45) % byobuSpan);
  for (let x = byobuOff - byobuSpan; x < viewW + byobuSpan; x += byobuSpan) {
    const bx = x + 90;
    const by = groundY - 196;
    for (let panel = 0; panel < 4; panel++) {
      const px = bx + panel * 62;
      const shade = panel % 2 === 0 ? "#d9b45c" : "#cda94e";
      ctx.fillStyle = shade;
      ctx.fillRect(px, by, 62, 196);
      ctx.strokeStyle = "rgba(93,64,35,0.9)";
      ctx.lineWidth = 3;
      ctx.strokeRect(px, by, 62, 196);
      ctx.strokeStyle = "rgba(120,90,40,0.5)";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px + 5, by + 5, 52, 186);
    }
    // Pine silhouette across the screen
    ctx.strokeStyle = "rgba(46,74,52,0.85)";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx + 26, by + 190);
    ctx.quadraticCurveTo(bx + 60, by + 110, bx + 118, by + 84);
    ctx.quadraticCurveTo(bx + 160, by + 64, bx + 214, by + 70);
    ctx.stroke();
    ctx.fillStyle = "rgba(52,92,62,0.9)";
    for (const [cx, cy, r] of [[70, 92, 34], [128, 66, 40], [196, 58, 34], [104, 118, 26]] as const) {
      ellipse(ctx, bx + cx, by + cy, r, r * 0.5);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(192,57,43,0.85)";
    ellipse(ctx, bx + 218, by + 34, 13, 13);
    ctx.fill();
  }

  // Crest banners (maku) hanging from the beam
  const bannerSpan = 420;
  const bannerOff = -((camX * 0.6) % bannerSpan);
  for (let x = bannerOff - bannerSpan; x < viewW + bannerSpan; x += bannerSpan) {
    const bx = x + 250;
    const sway = Math.sin(time * 1.3 + bx * 0.02) * 2.2;
    ctx.fillStyle = "#24406b";
    ctx.beginPath();
    ctx.moveTo(bx, 52);
    ctx.lineTo(bx + 74, 52);
    ctx.lineTo(bx + 74 + sway, 168);
    ctx.quadraticCurveTo(bx + 37 + sway, 158, bx + sway, 168);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#f4efe2";
    ctx.fillRect(bx, 52, 74, 10);
    // White circle crest with a diamond
    ellipse(ctx, bx + 37 + sway * 0.5, 108, 19, 19);
    ctx.strokeStyle = "#f4efe2";
    ctx.lineWidth = 4;
    ctx.stroke();
    poly(ctx, [
      [bx + 37 + sway * 0.5, 96], [bx + 48 + sway * 0.5, 108],
      [bx + 37 + sway * 0.5, 120], [bx + 26 + sway * 0.5, 108],
    ], "#f4efe2", false);
  }

  // Pillars + ceiling beams (near layer)
  const pillarSpan = 300;
  const pillarOff = -((camX * 0.72) % pillarSpan);
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(0, 0, viewW, 34);
  ctx.fillStyle = "#6d4a26";
  ctx.fillRect(0, 34, viewW, 14);
  ctx.strokeStyle = "rgba(40,26,14,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 48); ctx.lineTo(viewW, 48); ctx.stroke();
  for (let x = pillarOff - pillarSpan; x < viewW + pillarSpan; x += pillarSpan) {
    const px = x + 40;
    const grad = ctx.createLinearGradient(px, 0, px + 30, 0);
    grad.addColorStop(0, "#4c3319");
    grad.addColorStop(0.45, "#7d5527");
    grad.addColorStop(1, "#4c3319");
    ctx.fillStyle = grad;
    ctx.fillRect(px, 30, 30, groundY - 30);
    ctx.strokeStyle = "rgba(40,26,14,0.85)";
    ctx.lineWidth = 2;
    ctx.strokeRect(px, 30, 30, groundY - 30);
    ctx.fillStyle = "#3c2a16";
    ctx.fillRect(px - 5, groundY - 26, 40, 26);
    // Hanging lantern glow beside the pillar
    const lx = px + 66;
    const ly = 118 + Math.sin(time * 1.6 + px) * 2;
    const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 58);
    glow.addColorStop(0, "rgba(255,214,130,0.55)");
    glow.addColorStop(1, "rgba(255,214,130,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 58, ly - 58, 116, 116);
    ctx.strokeStyle = "#5d4023";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lx, 48); ctx.lineTo(lx, ly - 20); ctx.stroke();
    ctx.fillStyle = "#f6d67c";
    ellipse(ctx, lx, ly, 13, 17);
    ctx.fill();
    ctx.strokeStyle = "rgba(160,110,40,0.9)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx - 13, ly - 6); ctx.lineTo(lx + 13, ly - 6);
    ctx.moveTo(lx - 13, ly + 6); ctx.lineTo(lx + 13, ly + 6);
    ctx.stroke();
  }

  // Wainscot band above the floor
  ctx.fillStyle = "#8a6a42";
  ctx.fillRect(0, groundY - 34, viewW, 34);
  ctx.strokeStyle = "rgba(70,48,26,0.7)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, groundY - 34); ctx.lineTo(viewW, groundY - 34); ctx.stroke();
  const plankOff = -((camX * 0.85) % 92);
  ctx.strokeStyle = "rgba(70,48,26,0.45)";
  ctx.lineWidth = 1.6;
  for (let x = plankOff - 92; x < viewW + 92; x += 92) {
    ctx.beginPath(); ctx.moveTo(x, groundY - 34); ctx.lineTo(x, groundY); ctx.stroke();
  }
}

/** Tatami floor for the tenshu stage (top mats + board edge below). */
export function drawTatamiCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  // Board floor below the mats
  ctx.fillStyle = "#9a7448";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(93,64,35,0.55)";
  ctx.lineWidth = 2;
  for (let py = y + 30; py < y + h; py += 26) {
    ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x + w, py); ctx.stroke();
  }
  for (let px = x + 60; px < x + w; px += 120) {
    ctx.beginPath(); ctx.moveTo(px, y + 30); ctx.lineTo(px, y + h); ctx.stroke();
  }
  // Tatami mats along the top (world-aligned so they continue seamlessly)
  const matW = 132;
  const startX = Math.floor(x / matW) * matW;
  for (let mx = startX; mx < x + w; mx += matW) {
    const grad = ctx.createLinearGradient(mx, y, mx, y + 30);
    grad.addColorStop(0, "#cfd6a4");
    grad.addColorStop(1, "#b3bd8a");
    ctx.fillStyle = grad;
    ctx.fillRect(mx, y, matW, 30);
    ctx.strokeStyle = "#3f5d3a";
    ctx.lineWidth = 5;
    ctx.strokeRect(mx + 2, y + 2, matW - 4, 26);
    ctx.strokeStyle = "rgba(120,130,86,0.5)";
    ctx.lineWidth = 1.2;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(mx + 6, y + i * 6);
      ctx.lineTo(mx + matW - 6, y + i * 6);
      ctx.stroke();
    }
  }
  ctx.fillStyle = "rgba(255,246,220,0.5)";
  ctx.fillRect(x, y, w, 3);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Daimyo boss — big build, kabuto with golden crescent, lamellar armor under
// a red jinbaori vest, mustache, long katana. States mirror the boss AI:
// idle / intro / chase / windup / strike / dashWindup / dash / rainWindup /
// summon / stun / dead. Phase 2 adds a red aura flame.
// ---------------------------------------------------------------------------
export interface BossPose {
  cx: number; bottom: number; dir: 1 | -1;
  state: string; stateT: number; animT: number; vx: number;
  flash: boolean; phase2: boolean; time: number;
  /** Combo slash index 0..2 (changes the swing arc). */
  attackStep: number;
}

export function drawBossCanvas(ctx: Ctx, e: BossPose) {
  const c = (normal: string) => (e.flash ? "#ffffff" : normal);
  const ARMOR = c("#3d2c4e");
  const ARMOR_D = c("#2c1f3a");
  const VEST = c("#a93226");
  const VEST_D = c("#87281e");
  const GOLD = c("#d4a017");
  const SKIN = c("#e8b58c");
  const HAKAMA = c("#4e4a42");

  ctx.save();
  ctx.translate(e.cx, e.bottom);
  ctx.scale(e.dir, 1);

  const dead = e.state === "dead";
  if (dead) {
    const k = Math.min(1, e.stateT * 1.6);
    ctx.rotate(1.42 * k * k);
    ctx.translate(0, -4 * k);
  }
  const moving = Math.abs(e.vx) > 14 && !dead;
  const phase = e.animT * (e.state === "dash" ? 20 : 8.5);
  const swing = moving ? Math.sin(phase) : 0;
  const bob = moving ? -Math.abs(Math.cos(phase)) * 3 : Math.sin(e.time * 1.8) * 1.4;
  const shake = (e.state === "windup" || e.state === "dashWindup" || e.state === "intro")
    ? (Math.random() - 0.5) * 2.6 : 0;
  ctx.translate(shake, 0);

  let lean = moving ? 0.1 : 0;
  if (e.state === "windup" || e.state === "dashWindup") lean = -0.18;
  else if (e.state === "strike") lean = 0.34;
  else if (e.state === "dash") lean = 0.42;
  else if (e.state === "stun") lean = -0.3;
  else if (e.state === "rainWindup" || e.state === "summon" || e.state === "intro") lean = -0.08;

  const hipY = -50 + bob;
  const shoulderY = -80 + bob;
  const headY = -99 + bob;

  // Phase-2 aura flames behind the body
  if (e.phase2 && !dead) {
    for (let i = 0; i < 7; i++) {
      const fx = -26 + i * 9 + Math.sin(e.time * 9 + i * 2.1) * 4;
      const fh = 66 + Math.sin(e.time * 11 + i * 1.7) * 18;
      ctx.beginPath();
      ctx.moveTo(fx - 8, 0);
      ctx.quadraticCurveTo(fx - 3, -fh * 0.6, fx + Math.sin(e.time * 13 + i) * 5, -fh);
      ctx.quadraticCurveTo(fx + 6, -fh * 0.55, fx + 8, 0);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "rgba(230,80,40,0.30)" : "rgba(246,166,35,0.28)";
      ctx.fill();
    }
  }
  if (e.state === "dash") {
    // Speed streaks
    ctx.strokeStyle = "rgba(255,240,220,0.75)";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    for (const off of [-88, -62, -36, -14]) {
      ctx.beginPath();
      ctx.moveTo(-30, off);
      ctx.lineTo(-104 - Math.random() * 34, off + 3);
      ctx.stroke();
    }
  }

  let footF: [number, number] = [13, 0];
  let footB: [number, number] = [-12, 0];
  if (moving) {
    const amp = e.state === "dash" ? 30 : 19;
    const lift = e.state === "dash" ? 13 : 8;
    footF = [swing * amp, -Math.max(0, Math.cos(phase)) * lift];
    footB = [-swing * amp, -Math.max(0, -Math.cos(phase)) * lift];
  } else if (e.state === "strike" || e.state === "dashWindup") {
    footF = [24, 0];
    footB = [-19, 0];
  } else if (e.state === "windup") {
    footF = [15, 0];
    footB = [-16, 0];
  }

  ctx.save();
  ctx.translate(0, hipY);
  ctx.rotate(lean);
  ctx.translate(0, -hipY);

  const handDot = (hand: [number, number]) => {
    ellipse(ctx, hand[0], hand[1], 6, 6);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  };

  // Jinbaori back panel flowing behind
  const flow = moving ? 18 : 5 + Math.sin(e.time * 2.4) * 3;
  ctx.beginPath();
  ctx.moveTo(-14, shoulderY - 4);
  ctx.quadraticCurveTo(-30 - flow, hipY - 6, -26 - flow, hipY + 30);
  ctx.quadraticCurveTo(-14, hipY + 22, -12, hipY + 8);
  ctx.closePath();
  ctx.fillStyle = VEST_D;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Back arm (raised for rain / summon / intro roar)
  let handB: [number, number] = [-9 - swing * 9, shoulderY + 30];
  if (e.state === "rainWindup" || e.state === "summon" || e.state === "intro") {
    handB = [-20, shoulderY - 26];
  } else if (e.state === "windup" || e.state === "strike") {
    handB = [-4, shoulderY + 22];
  }
  limb(ctx, -5, shoulderY + 4, handB[0], handB[1], 14, ARMOR_D);
  handDot(handB);

  // Hakama legs (wide, dark)
  const drawLeg = (foot: [number, number], front: boolean) => {
    const hipX = front ? 7 : -7;
    const kneeX = (hipX + foot[0]) / 2 + 6;
    const kneeY = (hipY + foot[1]) / 2 + 3;
    poly(ctx, [
      [hipX - 12, hipY - 2], [hipX + 13, hipY - 2],
      [kneeX + 11, kneeY], [foot[0] + 10, foot[1] - 3],
      [foot[0] - 10, foot[1] - 3], [kneeX - 11, kneeY],
    ], front ? HAKAMA : c("#403c35"));
    ctx.fillStyle = c("#8a5f30");
    ellipse(ctx, foot[0] + 3, foot[1] - 1.8, 10, 3.6);
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };
  drawLeg(footB, false);

  // Torso: lamellar armor + jinbaori vest panels
  ctx.beginPath();
  ctx.moveTo(-17, shoulderY - 3);
  ctx.quadraticCurveTo(0, shoulderY - 8, 18, shoulderY - 2);
  ctx.lineTo(15, hipY + 6);
  ctx.quadraticCurveTo(0, hipY + 11, -15, hipY + 6);
  ctx.closePath();
  ctx.fillStyle = ARMOR;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const py = shoulderY + 4 + i * 10;
    ctx.fillStyle = i % 2 === 0 ? ARMOR : ARMOR_D;
    rr(ctx, -15, py, 31, 9.5, 3);
    ctx.fill();
    ctx.strokeStyle = "rgba(20,14,30,0.7)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = GOLD;
    for (let d = 0; d < 5; d++) {
      ellipse(ctx, -10 + d * 6.4, py + 4.8, 1.7, 1.7);
      ctx.fill();
    }
  }
  // Vest front panels with gold trim + crest
  poly(ctx, [[-17, shoulderY - 3], [-4, shoulderY + 2], [-6, hipY + 14], [-17, hipY + 10]], VEST);
  poly(ctx, [[18, shoulderY - 2], [7, shoulderY + 2], [8, hipY + 14], [16, hipY + 10]], VEST);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-4, shoulderY + 2); ctx.lineTo(-6, hipY + 14);
  ctx.moveTo(7, shoulderY + 2); ctx.lineTo(8, hipY + 14);
  ctx.stroke();
  ellipse(ctx, 12.5, shoulderY + 16, 5.4, 5.4);
  ctx.strokeStyle = c("#f4efe2");
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Shoulder guards (sode)
  poly(ctx, [[-24, shoulderY - 6], [-8, shoulderY - 10], [-7, shoulderY + 14], [-23, shoulderY + 16]], ARMOR_D);
  poly(ctx, [[10, shoulderY - 10], [25, shoulderY - 6], [24, shoulderY + 16], [11, shoulderY + 14]], ARMOR_D);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  for (const sx of [-23, 24]) {
    ctx.beginPath();
    ctx.moveTo(sx, shoulderY + 8);
    ctx.lineTo(sx + (sx < 0 ? 15 : -13), shoulderY + 10);
    ctx.stroke();
  }
  // Sash + scabbard
  ctx.fillStyle = c("#33261a");
  ctx.fillRect(-15.5, hipY - 5, 31, 7);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-15.5, hipY - 5, 31, 7);
  if (e.state !== "strike" && e.state !== "windup") {
    ctx.save();
    ctx.translate(-3, hipY - 2);
    ctx.rotate(0.42);
    limb(ctx, 0, 0, -38, 0, 7, c("#241a30"));
    limb(ctx, -38, 0, -43, 0, 5.4, GOLD);
    ctx.restore();
  }
  // Armor skirt (kusazuri)
  for (let i = 0; i < 4; i++) {
    const fx = -16 + i * 8.4;
    poly(ctx, [[fx, hipY + 3], [fx + 8.4, hipY + 3], [fx + 9.6, hipY + 17], [fx - 1.2, hipY + 17]],
      i % 2 === 0 ? ARMOR_D : ARMOR);
  }

  drawLeg(footF, true);

  // Front arm + long katana
  const shoulder: [number, number] = [8, shoulderY + 4];
  let bladeAng = 0.9 + swing * 0.16;
  let hand: [number, number] = [shoulder[0] + 13 - swing * 8, shoulder[1] + 27];
  if (e.state === "intro" || e.state === "rainWindup" || e.state === "summon") {
    bladeAng = -2.5;
    hand = [shoulder[0] + 10, shoulder[1] - 27];
  } else if (e.state === "windup" || e.state === "dashWindup") {
    bladeAng = e.attackStep === 1 ? 0.7 : -2.35;
    hand = [shoulder[0] + Math.cos(-1.85) * 25, shoulder[1] + Math.sin(-1.85) * 25];
  } else if (e.state === "strike") {
    bladeAng = e.attackStep === 1 ? -2.1 : e.attackStep === 2 ? 1.0 : 0.4;
    hand = [shoulder[0] + Math.cos(0.1) * 29, shoulder[1] + Math.sin(0.1) * 29];
    // Slash crescent
    const a0 = e.attackStep === 1 ? 0.7 : -2.1;
    const a1 = bladeAng;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(shoulder[0], shoulder[1], 74 + i * 12, Math.min(a0, a1), Math.max(a0, a1), false);
      ctx.strokeStyle = i === 0 ? "rgba(255,244,224,0.92)" : `rgba(255,170,120,${0.55 - i * 0.16})`;
      ctx.lineWidth = 10 - i * 3;
      ctx.lineCap = "round";
      ctx.stroke();
    }
  } else if (e.state === "dash") {
    bladeAng = 0.12;
    hand = [shoulder[0] + 27, shoulder[1] + 10];
  } else if (e.state === "stun") {
    bladeAng = 1.75;
    hand = [shoulder[0] + 11, shoulder[1] + 28];
  } else if (e.state === "recover") {
    bladeAng = 1.2;
    hand = [shoulder[0] + 18, shoulder[1] + 22];
  }
  limb(ctx, shoulder[0], shoulder[1], hand[0], hand[1], 14.5, ARMOR);
  handDot(hand);
  const tip: [number, number] = [
    hand[0] + Math.cos(bladeAng) * 62,
    hand[1] + Math.sin(bladeAng) * 62,
  ];
  const mid: [number, number] = [
    hand[0] + Math.cos(bladeAng) * 32 - Math.sin(bladeAng) * 4,
    hand[1] + Math.sin(bladeAng) * 32 + Math.cos(bladeAng) * 4,
  ];
  limb(ctx, hand[0] - Math.cos(bladeAng) * 11, hand[1] - Math.sin(bladeAng) * 11, hand[0], hand[1], 6, c("#241a30"));
  ctx.fillStyle = GOLD;
  ellipse(ctx, hand[0] + Math.cos(bladeAng) * 2.4, hand[1] + Math.sin(bladeAng) * 2.4, 5.2, 5.2);
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(hand[0], hand[1]);
  ctx.quadraticCurveTo(mid[0], mid[1], tip[0], tip[1]);
  ctx.strokeStyle = e.flash ? "#ffffff" : "#eef3f8";
  ctx.lineWidth = 5.4;
  ctx.lineCap = "round";
  ctx.stroke();

  // Head + kabuto with golden crescent maedate
  const headX = 3;
  ctx.fillStyle = SKIN;
  ctx.fillRect(headX - 5, headY + 10, 10, 10);
  ellipse(ctx, headX, headY, 16, 16.5);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Mustache + beard shadow
  ctx.strokeStyle = c("#2b2118");
  ctx.lineWidth = 4.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(headX + 2, headY + 8);
  ctx.quadraticCurveTo(headX + 10, headY + 11, headX + 16, headY + 8.4);
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(headX + 6, headY + 13.4);
  ctx.lineTo(headX + 13, headY + 12.6);
  ctx.stroke();
  // Eyes (fierce; X when dead/stunned)
  if (dead || e.state === "stun") {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(headX + 6, headY - 2);
    ctx.lineTo(headX + 12, headY + 4);
    ctx.moveTo(headX + 12, headY - 2);
    ctx.lineTo(headX + 6, headY + 4);
    ctx.stroke();
  } else {
    ctx.fillStyle = e.phase2 ? "#c0392b" : "#1c1410";
    ellipse(ctx, headX + 9.5, headY + 1, 2.5, 3.4);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ellipse(ctx, headX + 10.4, headY - 0.2, 0.9, 1.2);
    ctx.fill();
    ctx.strokeStyle = c("#2b2118");
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(headX + 4, headY - 5.6);
    ctx.lineTo(headX + 13.5, headY - 2.4);
    ctx.stroke();
  }
  // Kabuto bowl + neck guard (shikoro)
  for (let i = 0; i < 3; i++) {
    poly(ctx, [
      [headX - 17 - i * 2.4, headY - 4 + i * 6],
      [headX - 6, headY - 7 + i * 6],
      [headX - 7, headY - 1 + i * 6],
      [headX - 18 - i * 2.4, headY + 2 + i * 6],
    ], i % 2 === 0 ? ARMOR_D : ARMOR);
  }
  ctx.beginPath();
  ctx.arc(headX, headY - 3, 17.5, Math.PI * 0.96, Math.PI * 2.04);
  ctx.quadraticCurveTo(headX, headY - 13, headX - 17.5, headY - 3);
  ctx.closePath();
  const kg = ctx.createLinearGradient(headX - 18, 0, headX + 18, 0);
  kg.addColorStop(0, ARMOR_D);
  kg.addColorStop(0.55, ARMOR);
  kg.addColorStop(1, c("#52406b"));
  ctx.fillStyle = kg;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.2;
  for (const off of [-11, -5.5, 0, 5.5, 11]) {
    ctx.beginPath();
    ctx.moveTo(headX + off, headY - 19.4 + Math.abs(off) * 0.28);
    ctx.lineTo(headX + off * 1.35, headY - 6);
    ctx.stroke();
  }
  // Golden crescent maedate
  ctx.save();
  ctx.translate(headX + 6, headY - 24);
  ctx.rotate(0.5);
  ctx.beginPath();
  ctx.arc(0, 0, 17, Math.PI * 0.72, Math.PI * 1.72);
  ctx.arc(6.5, -3.4, 13.5, Math.PI * 1.62, Math.PI * 0.8, true);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
  limb(ctx, headX + 4, headY - 17, headX + 7, headY - 24, 4.4, GOLD);

  ctx.restore(); // lean
  ctx.restore(); // translate/flip
}

// ---------------------------------------------------------------------------
// Karakuri mansion (stage 3): dim wooden interior — plank walls, heavy
// beams and pillars, slowly turning gears, ropes and pulleys, shoji
// windows letting in pale light, hanging paper lanterns. Background only;
// the dim veil is applied by the game on top of this layer, like the
// castle stages, so actors and terrain stay bright.
// ---------------------------------------------------------------------------
function drawGearShape(ctx: Ctx, r: number, teeth: number, rot: number, fill: string) {
  ctx.save();
  ctx.rotate(rot);
  ctx.fillStyle = fill;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const step = (Math.PI * 2) / teeth;
    const pts: [number, number][] = [
      [Math.cos(a) * r, Math.sin(a) * r],
      [Math.cos(a + step * 0.28) * r, Math.sin(a + step * 0.28) * r],
      [Math.cos(a + step * 0.4) * r * 1.18, Math.sin(a + step * 0.4) * r * 1.18],
      [Math.cos(a + step * 0.62) * r * 1.18, Math.sin(a + step * 0.62) * r * 1.18],
      [Math.cos(a + step * 0.74) * r, Math.sin(a + step * 0.74) * r],
    ];
    pts.forEach(([px, py], j) => {
      if (i === 0 && j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Rim + spokes + hub
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(38,48,63,0.55)"; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.lineWidth = Math.max(3, r * 0.13);
  ctx.strokeStyle = fill;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16);
    ctx.lineTo(Math.cos(a) * r * 0.76, Math.sin(a) * r * 0.76);
    ctx.stroke();
  }
  ctx.fillStyle = "#4c3319";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#c9a227";
  ctx.beginPath(); ctx.arc(0, 0, r * 0.08, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Wall-mounted gear decor (background layer, slowly turning). */
function drawGearDecor(ctx: Ctx, time: number, seedX: number) {
  // Decor space: 100 units tall, origin at the base centre. The gear hangs
  // on the wall; a rope over its top hints at the mechanism.
  const dir = Math.floor(seedX / 97) % 2 === 0 ? 1 : -1;
  ctx.strokeStyle = "rgba(140,110,72,0.9)";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-34, -118); ctx.lineTo(-30, -62); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(34, -118); ctx.lineTo(30, -62); ctx.stroke();
  ctx.save();
  ctx.translate(0, -58);
  drawGearShape(ctx, 42, 12, dir * time * 0.35 + seedX * 0.01, "#8a6a42");
  ctx.restore();
  ctx.save();
  ctx.translate(38, -22);
  drawGearShape(ctx, 20, 9, -dir * time * 0.72 + seedX * 0.02, "#75572f");
  ctx.restore();
}

function drawKarakuriBackground(
  ctx: Ctx, camX: number, viewW: number, viewH: number, groundY: number, time: number,
) {
  // Dim plank wall
  const wall = ctx.createLinearGradient(0, 0, 0, viewH);
  wall.addColorStop(0, "#4a3a2c");
  wall.addColorStop(0.55, "#5d4a36");
  wall.addColorStop(1, "#3e3023");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, viewW, viewH);
  // Horizontal planks (far layer)
  const plankOff = -((camX * 0.25) % 150);
  ctx.strokeStyle = "rgba(30,20,12,0.5)";
  ctx.lineWidth = 2;
  for (let y = 56; y < groundY; y += 46) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(viewW, y); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(30,20,12,0.35)";
  for (let x = plankOff - 150; x < viewW + 150; x += 150) {
    ctx.beginPath(); ctx.moveTo(x, 48); ctx.lineTo(x, groundY); ctx.stroke();
  }
  // Shoji windows with pale light (mid layer)
  const winSpan = 430;
  const winOff = -((camX * 0.42) % winSpan);
  for (let x = winOff - winSpan; x < viewW + winSpan; x += winSpan) {
    const wx = x + 120;
    const wy = 92;
    const glow = ctx.createRadialGradient(wx + 55, wy + 80, 10, wx + 55, wy + 80, 190);
    glow.addColorStop(0, "rgba(240,226,180,0.30)");
    glow.addColorStop(1, "rgba(240,226,180,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(wx - 140, wy - 110, 390, 390);
    ctx.fillStyle = "rgba(238,230,205,0.88)";
    ctx.fillRect(wx, wy, 110, 160);
    ctx.strokeStyle = "rgba(60,40,20,0.9)";
    ctx.lineWidth = 4;
    ctx.strokeRect(wx, wy, 110, 160);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(90,64,36,0.7)";
    for (let i = 1; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(wx + (i * 110) / 3, wy); ctx.lineTo(wx + (i * 110) / 3, wy + 160); ctx.stroke();
    }
    for (let i = 1; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(wx, wy + (i * 160) / 5); ctx.lineTo(wx + 110, wy + (i * 160) / 5); ctx.stroke();
    }
    // Silhouette of a branch outside
    ctx.strokeStyle = "rgba(70,80,70,0.5)";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(wx + 6, wy + 150);
    ctx.quadraticCurveTo(wx + 50, wy + 96, wx + 104, wy + 70);
    ctx.stroke();
  }
  // Big slow gears + ropes (mid layer, opposite the windows)
  const gearSpan = 520;
  const gearOff = -((camX * 0.5) % gearSpan);
  for (let x = gearOff - gearSpan; x < viewW + gearSpan; x += gearSpan) {
    const gx = x + 330;
    ctx.save();
    ctx.translate(gx, 150);
    ctx.globalAlpha = 0.82;
    drawGearShape(ctx, 64, 14, time * 0.22 + x * 0.01, "#6d5233");
    ctx.restore();
    ctx.save();
    ctx.translate(gx + 96, 216);
    ctx.globalAlpha = 0.82;
    drawGearShape(ctx, 38, 11, -time * 0.37 + x * 0.02, "#5d452a");
    ctx.restore();
    ctx.globalAlpha = 1;
    // Rope + pulley + counterweight
    ctx.strokeStyle = "rgba(160,128,84,0.85)";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(gx + 150, 48); ctx.lineTo(gx + 150, 250); ctx.stroke();
    ctx.fillStyle = "#4c3319";
    ctx.beginPath(); ctx.arc(gx + 150, 66, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#6d6d72";
    rr(ctx, gx + 136, 250, 28, 36, 4); ctx.fill(); ctx.stroke();
  }
  // Ceiling beams + pillars (near layer)
  ctx.fillStyle = "#382818";
  ctx.fillRect(0, 0, viewW, 36);
  ctx.fillStyle = "#46331f";
  ctx.fillRect(0, 36, viewW, 14);
  ctx.strokeStyle = "rgba(20,12,6,0.85)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 50); ctx.lineTo(viewW, 50); ctx.stroke();
  const pillarSpan = 330;
  const pillarOff = -((camX * 0.72) % pillarSpan);
  for (let x = pillarOff - pillarSpan; x < viewW + pillarSpan; x += pillarSpan) {
    const px = x + 30;
    const grad = ctx.createLinearGradient(px, 0, px + 32, 0);
    grad.addColorStop(0, "#33240f");
    grad.addColorStop(0.45, "#5d4023");
    grad.addColorStop(1, "#33240f");
    ctx.fillStyle = grad;
    ctx.fillRect(px, 30, 32, groundY - 30);
    ctx.strokeStyle = "rgba(20,12,6,0.85)";
    ctx.lineWidth = 2;
    ctx.strokeRect(px, 30, 32, groundY - 30);
    ctx.fillStyle = "#2a1c0c";
    ctx.fillRect(px - 5, groundY - 24, 42, 24);
    // Hanging paper lantern beside the pillar
    const lx = px + 74;
    const ly = 126 + Math.sin(time * 1.5 + px) * 2.4;
    const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 66);
    glow.addColorStop(0, "rgba(255,206,120,0.5)");
    glow.addColorStop(1, "rgba(255,206,120,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 66, ly - 66, 132, 132);
    ctx.strokeStyle = "#382818";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lx, 50); ctx.lineTo(lx, ly - 21); ctx.stroke();
    ctx.fillStyle = "#f2d492";
    ellipse(ctx, lx, ly, 14, 18); ctx.fill();
    ctx.strokeStyle = "rgba(150,100,40,0.9)";
    ctx.lineWidth = 1.6; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx - 14, ly - 6); ctx.lineTo(lx + 14, ly - 6);
    ctx.moveTo(lx - 14, ly + 6); ctx.lineTo(lx + 14, ly + 6);
    ctx.stroke();
    ctx.fillStyle = "#c0392b";
    ctx.fillRect(lx - 6, ly - 23, 12, 5);
    ctx.fillRect(lx - 6, ly + 18, 12, 5);
  }
  // Wainscot band above the floor
  ctx.fillStyle = "#4c3822";
  ctx.fillRect(0, groundY - 30, viewW, 30);
  ctx.strokeStyle = "rgba(20,12,6,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, groundY - 30); ctx.lineTo(viewW, groundY - 30); ctx.stroke();
}

/** Wooden plank floor for the karakuri mansion (top boards + dark body). */
export function drawWoodFloorCanvas(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#8a653c");
  g.addColorStop(0.25, "#75552f");
  g.addColorStop(1, "#4c3822");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // Top boards (world-aligned seams so long floors continue seamlessly)
  ctx.fillStyle = "#a97a42";
  ctx.fillRect(x, y, w, 14);
  ctx.strokeStyle = "rgba(70,44,18,0.75)";
  ctx.lineWidth = 2;
  const boardW = 96;
  const startX = Math.floor(x / boardW) * boardW;
  for (let bx = startX; bx < x + w; bx += boardW) {
    ctx.beginPath(); ctx.moveTo(bx, y); ctx.lineTo(bx, y + 14); ctx.stroke();
    ctx.fillStyle = "#4a4238";
    ellipse(ctx, bx + 8, y + 7, 1.8, 1.8); ctx.fill();
    ellipse(ctx, bx + boardW - 8, y + 7, 1.8, 1.8); ctx.fill();
  }
  ctx.fillStyle = "rgba(255,240,210,0.45)";
  ctx.fillRect(x, y, w, 3);
  ctx.strokeStyle = "rgba(40,26,14,0.8)";
  ctx.beginPath(); ctx.moveTo(x, y + 14); ctx.lineTo(x + w, y + 14); ctx.stroke();
  // Body planks + support beams
  ctx.strokeStyle = "rgba(40,26,14,0.45)";
  ctx.lineWidth = 1.8;
  for (let py = y + 44; py < y + h; py += 30) {
    ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x + w, py); ctx.stroke();
  }
  for (let bx = startX; bx < x + w; bx += boardW * 2) {
    ctx.fillStyle = "rgba(56,40,24,0.55)";
    ctx.fillRect(bx, y + 14, 12, h - 14);
  }
  ctx.restore();
}

/**
 * Dynamic platform: falling floors are cracked pale planks (shake offset
 * handled by the caller; a fallen floor never respawns during the run),
 * moving floors are sturdy planks on a gear-and-rope mechanism.
 */
export function drawDynPlatformCanvas(
  ctx: Ctx, x: number, y: number, w: number,
  kind: "falling" | "moving", time: number,
) {
  ctx.save();
  ctx.translate(x, y);
  if (kind === "moving") {
    // Ropes up to the ceiling + side gears turning with travel
    ctx.strokeStyle = "rgba(160,128,84,0.9)";
    ctx.lineWidth = 3;
    for (const rx of [12, w - 12]) {
      ctx.beginPath(); ctx.moveTo(rx, 2); ctx.lineTo(rx, -150); ctx.stroke();
    }
    ctx.save();
    ctx.translate(10, 20);
    drawGearShape(ctx, 13, 9, time * 1.6, "#8a6a42");
    ctx.restore();
    ctx.save();
    ctx.translate(w - 10, 20);
    drawGearShape(ctx, 13, 9, -time * 1.6, "#8a6a42");
    ctx.restore();
    // Beam + planks
    ctx.fillStyle = "#5d4023";
    ctx.fillRect(0, 10, w, 10);
    const pw = 34;
    for (let px = 0; px < w; px += pw) {
      const seg = Math.min(pw, w - px);
      const g = ctx.createLinearGradient(0, 0, 0, 12);
      g.addColorStop(0, "#c89a5e");
      g.addColorStop(1, "#9a6c38");
      ctx.fillStyle = g;
      ctx.fillRect(px, 0, seg, 11);
      ctx.strokeStyle = "rgba(90,58,28,0.85)";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(px + 0.7, 0.7, seg - 1.4, 9.6);
    }
    ctx.fillStyle = "#c9a227";
    ctx.fillRect(0, 0, w, 3);
  } else {
    // Falling floor: pale cracked planks with a red warning stripe so it
    // reads as "this will drop" at a glance.
    const pw = 36;
    for (let px = 0; px < w; px += pw) {
      const seg = Math.min(pw, w - px);
      const g = ctx.createLinearGradient(0, 0, 0, 14);
      g.addColorStop(0, "#d8c49a");
      g.addColorStop(1, "#b39a6d");
      ctx.fillStyle = g;
      ctx.fillRect(px, 0, seg, 13);
      ctx.strokeStyle = "rgba(90,70,40,0.9)";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(px + 0.7, 0.7, seg - 1.4, 11.6);
    }
    // Cracks
    ctx.strokeStyle = "rgba(60,42,20,0.95)";
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    const seed = Math.round(x / 10);
    for (let i = 0; i < 4; i++) {
      const cx0 = 12 + hash(seed, i * 3) * (w - 24);
      ctx.beginPath();
      ctx.moveTo(cx0, 1);
      ctx.lineTo(cx0 + (hash(seed, i * 5) - 0.5) * 16, 6);
      ctx.lineTo(cx0 + (hash(seed, i * 7) - 0.5) * 22, 12);
      ctx.stroke();
    }
    // Warning stripe on the front edge
    ctx.fillStyle = "#c0392b";
    for (let px = 4; px < w - 8; px += 22) {
      poly(ctx, [[px, 13], [px + 9, 13], [px + 5, 19], [px - 4, 19]], "#c0392b", false);
    }
    ctx.fillStyle = "rgba(255,246,220,0.55)";
    ctx.fillRect(0, 0, w, 2.6);
  }
  ctx.restore();
}

/**
 * Gate goal: heavy wooden double doors in a frame. While enemies remain
 * the doors are barred shut with a seal; once all are defeated they slide
 * open (open01 0..1) revealing a blinking golden doorway region.
 */
export function drawGoalGateCanvas(
  ctx: Ctx, gx: number, gy: number, open01: number, time: number, remaining: number,
) {
  const W = 118;
  const H = 196;
  const x0 = gx - W / 2;
  const y0 = gy - H;
  ctx.save();
  // Doorway darkness / blinking open region
  const blink = 0.55 + Math.sin(time * 5.2) * 0.35;
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x0 + 14, y0 + 26, W - 28, H - 26);
  if (open01 > 0.05) {
    const g = ctx.createLinearGradient(0, y0 + 26, 0, gy);
    g.addColorStop(0, `rgba(255,224,140,${0.75 * blink * open01})`);
    g.addColorStop(1, `rgba(255,180,80,${0.95 * blink * open01})`);
    ctx.fillStyle = g;
    ctx.fillRect(x0 + 14, y0 + 26, W - 28, H - 26);
    // Sparkles in the doorway
    ctx.fillStyle = `rgba(255,248,220,${blink})`;
    for (let i = 0; i < 7; i++) {
      const sx = x0 + 26 + hash(i, 31) * (W - 52);
      const sy = gy - 16 - ((time * 34 + hash(i, 37) * 150) % 150);
      ellipse(ctx, sx, sy, 2.6, 2.6);
      ctx.fill();
    }
  }
  // Doors slide into the frame as open01 grows
  const doorW = (W - 28) / 2;
  const slide = doorW * open01;
  for (const side of [-1, 1] as const) {
    const dx = side < 0 ? x0 + 14 - slide : x0 + 14 + doorW + slide;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 + 10, y0 + 22, W - 20, H - 22);
    ctx.clip();
    const g = ctx.createLinearGradient(dx, 0, dx + doorW, 0);
    g.addColorStop(0, "#7d5527");
    g.addColorStop(0.5, "#96693a");
    g.addColorStop(1, "#6d4a26");
    ctx.fillStyle = g;
    ctx.fillRect(dx, y0 + 26, doorW, H - 26);
    ctx.strokeStyle = "rgba(50,32,14,0.85)";
    ctx.lineWidth = 2;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(dx + (i * doorW) / 3, y0 + 26);
      ctx.lineTo(dx + (i * doorW) / 3, gy);
      ctx.stroke();
    }
    ctx.fillStyle = "#3c3f45";
    ctx.fillRect(dx, y0 + 58, doorW, 8);
    ctx.fillRect(dx, gy - 42, doorW, 8);
    ctx.fillStyle = "#c9a227";
    for (const sy of [y0 + 62, gy - 38]) {
      for (let i = 0; i < 3; i++) {
        ellipse(ctx, dx + 8 + i * (doorW - 16) / 2, sy, 2.4, 2.4);
        ctx.fill();
      }
    }
    ctx.restore();
  }
  // Bar + seal while closed
  if (open01 < 0.6) {
    ctx.save();
    ctx.globalAlpha = 1 - open01 / 0.6;
    ctx.fillStyle = "#4c3319";
    ctx.fillRect(x0 + 6, gy - 96, W - 12, 15);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 + 6, gy - 96, W - 12, 15);
    // Paper seal with 封
    ctx.fillStyle = "#f6efdb";
    rr(ctx, gx - 17, gy - 128, 34, 62, 3);
    ctx.fill();
    ctx.strokeStyle = "#a93226";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = "#a93226";
    ctx.font = "bold 26px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
    ctx.textAlign = "center";
    ctx.fillText("封", gx, gy - 96);
    ctx.font = "bold 13px 'Hiragino Kaku Gothic ProN', sans-serif";
    ctx.fillText(`残り${remaining}体`, gx, gy - 76);
    ctx.restore();
  }
  // Frame pillars + lintel + tiled cap
  for (const side of [-1, 1] as const) {
    const px = gx + side * (W / 2 - 8);
    const grad = ctx.createLinearGradient(px - 9, 0, px + 9, 0);
    grad.addColorStop(0, "#4c3319");
    grad.addColorStop(0.5, "#7d5527");
    grad.addColorStop(1, "#4c3319");
    ctx.fillStyle = grad;
    ctx.fillRect(px - 9, y0 + 18, 18, H - 18);
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 9, y0 + 18, 18, H - 18);
    ctx.fillStyle = "#3c3f45";
    ctx.fillRect(px - 11, gy - 16, 22, 16);
    ctx.strokeRect(px - 11, gy - 16, 22, 16);
  }
  ctx.fillStyle = "#5d4023";
  ctx.fillRect(x0 - 12, y0 + 8, W + 24, 18);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2;
  ctx.strokeRect(x0 - 12, y0 + 8, W + 24, 18);
  poly(ctx, [
    [x0 - 22, y0 + 10], [x0 - 12, y0 - 8], [gx, y0 - 18],
    [x0 + W + 12, y0 - 8], [x0 + W + 22, y0 + 10], [x0 + W + 8, y0 + 16], [x0 - 8, y0 + 16],
  ], "#3d4c63");
  ctx.fillStyle = "#d4a017";
  ellipse(ctx, x0 - 16, y0 + 2, 4, 5); ctx.fill();
  ellipse(ctx, x0 + W + 16, y0 + 2, 4, 5); ctx.fill();
  // Plaque
  ctx.fillStyle = "#1e3a5f";
  rr(ctx, gx - 30, y0 + 28, 60, 24, 3);
  ctx.fill();
  ctx.strokeStyle = "#c9a227";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#f5efe0";
  ctx.font = "bold 16px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.fillText(open01 > 0.6 ? "ゴール" : "門", gx, y0 + 46);
  ctx.restore();
}

/**
 * Glowing-ground goal （野戦・竹林， 2026-12-31): no gate — the ground
 * at the goal point itself glows. A pulsing golden light pool spreads
 * over the surface, ripple rings expand from the centre, a soft light
 * pillar rises so the spot reads from a distance, and sparkles drift
 * up through it. The clear zone is unchanged (see game.ts).
 */
export function drawGoalGlowCanvas(
  ctx: Ctx, gx: number, gy: number, time: number,
) {
  const pulse = 0.5 + Math.sin(time * 3.4) * 0.5;
  ctx.save();
  // Light pillar: soft trapezoid fading upward, wider at the ground.
  const pillarH = 196;
  const pillar = ctx.createLinearGradient(0, gy - pillarH, 0, gy);
  pillar.addColorStop(0, "rgba(255,232,160,0)");
  pillar.addColorStop(0.55, `rgba(255,222,130,${0.1 + pulse * 0.07})`);
  pillar.addColorStop(1, `rgba(255,205,92,${0.3 + pulse * 0.14})`);
  ctx.fillStyle = pillar;
  ctx.beginPath();
  ctx.moveTo(gx - 26, gy - pillarH);
  ctx.lineTo(gx + 26, gy - pillarH);
  ctx.lineTo(gx + 62, gy);
  ctx.lineTo(gx - 62, gy);
  ctx.closePath();
  ctx.fill();
  // Bright core of the pillar.
  const core = ctx.createLinearGradient(0, gy - pillarH, 0, gy);
  core.addColorStop(0, "rgba(255,246,210,0)");
  core.addColorStop(1, `rgba(255,240,190,${0.28 + pulse * 0.16})`);
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(gx - 9, gy - pillarH);
  ctx.lineTo(gx + 9, gy - pillarH);
  ctx.lineTo(gx + 24, gy);
  ctx.lineTo(gx - 24, gy);
  ctx.closePath();
  ctx.fill();
  // Glowing pool on the ground surface (ellipse in side view, so the
  // light spills a little down the face of the ground).
  ctx.save();
  ctx.translate(gx, gy + 5);
  ctx.scale(1, 0.24);
  const pool = ctx.createRadialGradient(0, 0, 4, 0, 0, 96);
  pool.addColorStop(0, `rgba(255,248,214,${0.95})`);
  pool.addColorStop(0.35, `rgba(255,226,130,${0.78 + pulse * 0.14})`);
  pool.addColorStop(0.72, `rgba(255,196,80,${0.42 + pulse * 0.16})`);
  pool.addColorStop(1, "rgba(255,180,70,0)");
  ctx.fillStyle = pool;
  ellipse(ctx, 0, 0, 96, 96);
  ctx.fill();
  ctx.restore();
  // Expanding ripple rings on the surface.
  for (let i = 0; i < 3; i++) {
    const t = ((time * 0.55 + i / 3) % 1);
    ctx.strokeStyle = `rgba(255,236,170,${(1 - t) * 0.75})`;
    ctx.lineWidth = 2.6 - t * 1.4;
    ellipse(ctx, gx, gy + 5, 18 + t * 78, (18 + t * 78) * 0.24);
    ctx.stroke();
  }
  // Hot bright strip right on the surface line.
  const strip = ctx.createLinearGradient(gx - 78, 0, gx + 78, 0);
  strip.addColorStop(0, "rgba(255,220,120,0)");
  strip.addColorStop(0.5, `rgba(255,250,224,${0.85 + pulse * 0.15})`);
  strip.addColorStop(1, "rgba(255,220,120,0)");
  ctx.fillStyle = strip;
  ctx.fillRect(gx - 78, gy - 2.5, 156, 5);
  // Sparkles rising through the pillar.
  for (let i = 0; i < 14; i++) {
    const rise = ((time * (26 + hash(i, 41) * 22) + hash(i, 43) * 180) % 180);
    const sx = gx + (hash(i, 47) - 0.5) * 84 * (1 - rise / 260)
      + Math.sin(time * 2.2 + i * 1.9) * 4;
    const sy = gy - 6 - rise;
    const fade = Math.sin((rise / 180) * Math.PI);
    const r = 1.8 + hash(i, 53) * 2.2;
    ctx.fillStyle = `rgba(255,246,205,${fade * (0.55 + pulse * 0.4)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy - r * 1.9);
    ctx.lineTo(sx + r * 0.55, sy - r * 0.55);
    ctx.lineTo(sx + r * 1.9, sy);
    ctx.lineTo(sx + r * 0.55, sy + r * 0.55);
    ctx.lineTo(sx, sy + r * 1.9);
    ctx.lineTo(sx - r * 0.55, sy + r * 0.55);
    ctx.lineTo(sx - r * 1.9, sy);
    ctx.lineTo(sx - r * 0.55, sy - r * 0.55);
    ctx.closePath();
    ctx.fill();
  }
  // Floating label so the glowing spot reads as the goal at a glance.
  const bobY = gy - pillarH - 8 + Math.sin(time * 2.1) * 3;
  ctx.font = "bold 19px 'Hiragino Mincho ProN', 'Yu Mincho', serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = "rgba(90,58,10,0.85)";
  ctx.strokeText("ゴール", gx, bobY);
  ctx.fillStyle = "#ffe9a8";
  ctx.fillText("ゴール", gx, bobY);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Items: だんご (small heal), おにぎり (large heal) and 小判 (gold coin
// that powers up weapons). Drawn centred on (cx, cy) at roughly
// 36px across, with a soft golden glow and orbiting sparkles so they read
// as pickups at a glance. Used by the game and the map editor alike.
// ---------------------------------------------------------------------------
export function drawItemCanvas(
  ctx: Ctx, kind: "dango" | "onigiri" | "koban", cx: number, cy: number, time: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  const pulse = 0.5 + Math.sin(time * 4.2) * 0.5;
  // Golden glow halo + ground sheen
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 27);
  glow.addColorStop(0, `rgba(255,224,140,${0.5 + pulse * 0.22})`);
  glow.addColorStop(1, "rgba(255,224,140,0)");
  ctx.fillStyle = glow;
  ellipse(ctx, 0, 0, 27, 27);
  ctx.fill();
  ctx.fillStyle = `rgba(255,215,94,${0.28 + pulse * 0.14})`;
  ellipse(ctx, 0, 17, 19, 5.5);
  ctx.fill();
  // Orbiting sparkles
  ctx.fillStyle = `rgba(255,246,200,${0.65 + pulse * 0.35})`;
  for (let i = 0; i < 3; i++) {
    const a = time * 2.4 + (i * Math.PI * 2) / 3;
    const sx = Math.cos(a) * 21;
    const sy = Math.sin(a) * 13 - 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 4);
    ctx.lineTo(sx + 1.6, sy - 1.2);
    ctx.lineTo(sx + 4, sy);
    ctx.lineTo(sx + 1.6, sy + 1.2);
    ctx.lineTo(sx, sy + 4);
    ctx.lineTo(sx - 1.6, sy + 1.2);
    ctx.lineTo(sx - 4, sy);
    ctx.lineTo(sx - 1.6, sy - 1.2);
    ctx.closePath();
    ctx.fill();
  }
  if (kind === "koban") {
    // Koban: oval gold coin with hammered rim and stamped markings,
    // slowly flipping (scaleX) so it glints like a pickup.
    const flip = Math.cos(time * 3.4);
    ctx.save();
    ctx.scale(Math.max(0.24, Math.abs(flip)) * Math.sign(flip || 1), 1);
    const g = ctx.createRadialGradient(-4, -7, 2, 0, 0, 20);
    g.addColorStop(0, "#ffe9a8");
    g.addColorStop(0.55, "#f2c94c");
    g.addColorStop(1, "#c9930a");
    ctx.fillStyle = g;
    ellipse(ctx, 0, 0, 12.5, 17.5);
    ctx.fill();
    ctx.strokeStyle = "#8a6208";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(138,98,8,0.75)";
    ctx.lineWidth = 1.6;
    ellipse(ctx, 0, 0, 9.6, 14.6);
    ctx.stroke();
    // Stamped marks: fan crest on top, two vertical strokes below.
    ctx.fillStyle = "rgba(122,84,6,0.9)";
    ctx.beginPath();
    ctx.moveTo(0, -12.5); ctx.lineTo(4.6, -6.4); ctx.lineTo(-4.6, -6.4);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(-4.4, -2.6, 2.6, 8.6);
    ctx.fillRect(1.8, -2.6, 2.6, 8.6);
    ctx.fillRect(-4.4, 8.2, 8.8, 2.2);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ellipse(ctx, -4.6, -8.5, 2.6, 5);
    ctx.fill();
    ctx.restore();
  } else if (kind === "dango") {
    // Skewer, diagonal
    limb(ctx, -15, 17, 15, -17, 3.4, "#a97a42");
    limb(ctx, -15, 17, 15, -17, 1.4, "#c89a5e");
    // Three balls: green / white / pink (hanami dango)
    const balls: [number, number, string, string][] = [
      [-9.5, 9.5, "#7fb069", "#5d8a4c"],
      [0, 0, "#fff6e8", "#e3d3b8"],
      [9.5, -9.5, "#f2a9c4", "#d67ba0"],
    ];
    for (const [bx, by, fill, shade] of balls) {
      const g = ctx.createRadialGradient(bx - 3, by - 3.5, 1.5, bx, by, 9.5);
      g.addColorStop(0, fill);
      g.addColorStop(1, shade);
      ctx.fillStyle = g;
      ellipse(ctx, bx, by, 9, 9);
      ctx.fill();
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ellipse(ctx, bx - 3.2, by - 3.6, 2.6, 1.8);
      ctx.fill();
    }
  } else {
    // Onigiri: rounded triangle of rice with a nori band
    const body = () => {
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.quadraticCurveTo(3, -17, 6, -12);
      ctx.quadraticCurveTo(15, 2, 16.5, 10);
      ctx.quadraticCurveTo(17, 15, 11, 15);
      ctx.lineTo(-11, 15);
      ctx.quadraticCurveTo(-17, 15, -16.5, 10);
      ctx.quadraticCurveTo(-15, 2, -6, -12);
      ctx.quadraticCurveTo(-3, -17, 0, -17);
      ctx.closePath();
    };
    const g = ctx.createLinearGradient(0, -17, 0, 15);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, "#efe6d2");
    body();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Rice grain speckles
    ctx.fillStyle = "rgba(190,175,145,0.8)";
    for (const [gx, gy] of [[-8, -4], [7, -7], [-3, 1], [10, 3], [-11, 6]] as const) {
      ellipse(ctx, gx, gy, 1.7, 1.1);
      ctx.fill();
    }
    // Nori band
    ctx.save();
    body();
    ctx.clip();
    const ng = ctx.createLinearGradient(-8, 0, 8, 0);
    ng.addColorStop(0, "#1d3325");
    ng.addColorStop(0.5, "#2e4d38");
    ng.addColorStop(1, "#1d3325");
    ctx.fillStyle = ng;
    rr(ctx, -7.5, 1.5, 15, 15, 2.5);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(-7.5, 1.5, 15, 2.4);
    ctx.restore();
    ctx.strokeStyle = OUTLINE;
    ctx.lineWidth = 1.6;
    rr(ctx, -7.5, 1.5, 15, 13.5, 2.5);
    ctx.stroke();
    // Sesame dots on the rice
    ctx.fillStyle = "#4a3a26";
    for (const [gx, gy] of [[-5, -9], [4, -11], [0, -5]] as const) {
      ellipse(ctx, gx, gy, 1.3, 0.9);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Kite ninja （凧忍者）: rides a big diamond kite, hangs below it and drops
// fire. Drawn in both graphics modes (no sprite-sheet equivalent).
// cx/bottom = ninja body centre / feet, matching the enemy hitbox.
// ---------------------------------------------------------------------------
export interface KitePose {
  cx: number; bottom: number; dir: 1 | -1;
  state: string; animT: number; vx: number; vy: number;
  flash: boolean; time: number;
  /** 0..1 fire-drop telegraph charge (fireball grows in hand). */
  charge: number;
}

export function drawKiteNinjaCanvas(ctx: Ctx, e: KitePose) {
  const c = (normal: string) => (e.flash ? "#ffffff" : normal);
  const dead = e.state === "dead";
  ctx.save();
  ctx.translate(e.cx, e.bottom);
  if (dead) ctx.rotate(Math.min(1, e.animT * 2.2) * 2.4 * e.dir);
  ctx.scale(e.dir, 1);
  const sway = Math.sin(e.time * 2.1 + e.cx * 0.01) * 3;
  const tilt = Math.max(-0.22, Math.min(0.22, e.vx * 0.0009)) + Math.sin(e.time * 1.7) * 0.04;
  // Kite (diamond, above the ninja)
  ctx.save();
  ctx.translate(sway, -118);
  ctx.rotate(tilt);
  poly(ctx, [[0, -52], [58, -6], [0, 44], [-58, -6]], c("#e8e0c8"));
  poly(ctx, [[0, -52], [58, -6], [0, -6]], c("#c0392b"));
  poly(ctx, [[0, 44], [-58, -6], [0, -6]], c("#24406b"));
  ctx.strokeStyle = "rgba(70,50,26,0.85)";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, -52); ctx.lineTo(0, 44);
  ctx.moveTo(-58, -6); ctx.lineTo(58, -6);
  ctx.stroke();
  ctx.fillStyle = c("#f5efe0");
  ellipse(ctx, 0, -26, 13, 13); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = c("#c0392b");
  ellipse(ctx, 0, -26, 6, 6); ctx.fill();
  // Tail streamers
  ctx.strokeStyle = c("#c0392b");
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  for (const off of [-16, 0, 16]) {
    ctx.beginPath();
    ctx.moveTo(off * 0.4, 40);
    ctx.quadraticCurveTo(off + Math.sin(e.time * 6 + off) * 6, 62, off * 1.4 + Math.sin(e.time * 7 + off) * 9, 84);
    ctx.stroke();
  }
  ctx.restore();
  // Strings from kite corners to the ninja's hands
  ctx.strokeStyle = "rgba(90,70,44,0.9)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(sway - 52, -122); ctx.lineTo(-13, -52);
  ctx.moveTo(sway + 52, -122); ctx.lineTo(13, -52);
  ctx.moveTo(sway, -76); ctx.lineTo(0, -56);
  ctx.stroke();
  // Ninja body hanging below (legs tucked, scarf trailing)
  const GARB = c("#232946");
  const GARB_D = c("#171c31");
  const SKIN = c("#e8b58c");
  // Scarf
  ctx.strokeStyle = c("#c0392b");
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-6, -52);
  ctx.quadraticCurveTo(-26, -46 + Math.sin(e.time * 8) * 4, -38, -34 + Math.sin(e.time * 9) * 5);
  ctx.stroke();
  // Legs (tucked, tabi)
  limb(ctx, -4, -22, -12, -8, 9, GARB_D);
  limb(ctx, 6, -22, 12, -10, 9, GARB_D);
  ctx.fillStyle = c("#e8e0c8");
  ellipse(ctx, -13, -6, 6, 3.6); ctx.fill();
  ellipse(ctx, 13, -8, 6, 3.6); ctx.fill();
  // Torso
  poly(ctx, [[-13, -56], [13, -56], [10, -20], [-10, -20]], GARB);
  ctx.fillStyle = c("#c0392b");
  ctx.fillRect(-11, -30, 22, 6);
  // Arms up holding the strings
  limb(ctx, -9, -52, -15, -66, 8, GARB);
  limb(ctx, 9, -52, 15, -66, 8, GARB);
  ctx.fillStyle = SKIN;
  ellipse(ctx, -15, -67, 4.4, 4.4); ctx.fill();
  ellipse(ctx, 15, -67, 4.4, 4.4); ctx.fill();
  // Head with hood + mask, eyes visible
  ctx.fillStyle = GARB;
  ellipse(ctx, 2, -66, 13, 14); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = SKIN;
  ctx.fillRect(-4, -72, 17, 8);
  ctx.fillStyle = "#26303f";
  ellipse(ctx, 5, -68, 2, 2.6); ctx.fill();
  ellipse(ctx, 11, -68, 2, 2.6); ctx.fill();
  ctx.fillStyle = c("#c0392b");
  ctx.fillRect(-11, -80, 26, 6);
  // Fireball charging in the front hand during the telegraph
  if (e.charge > 0 && !dead) {
    const fx = 24;
    const fy = -38;
    const r = 5 + e.charge * 11;
    const glow = ctx.createRadialGradient(fx, fy, 2, fx, fy, r * 2.6);
    glow.addColorStop(0, "rgba(255,200,100,0.85)");
    glow.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(fx - r * 2.6, fy - r * 2.6, r * 5.2, r * 5.2);
    flame(ctx, fx, fy + r * 0.7, r / 13, e.time, e.cx);
    limb(ctx, 9, -50, fx - 4, fy + 4, 8, GARB);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Hanzo （半蔵） boss: lean ninja master — dark indigo garb, mask and hood,
// red scarf, kusarigama (chain sickle) in hand. States mirror the boss AI:
// idle / intro / chase / windup / strike / chainWindup / chain /
// fireWindup / leapWindup / leap / recover / stun / dead.
// The chain itself is drawn by the game (world-space entity).
// ---------------------------------------------------------------------------
export function drawHanzoCanvas(ctx: Ctx, e: BossPose) {
  const c = (normal: string) => (e.flash ? "#ffffff" : normal);
  const GARB = c("#232946");
  const GARB_D = c("#171c31");
  const SKIN = c("#e8b58c");
  const RED = c("#c0392b");
  const dead = e.state === "dead";
  const moving = Math.abs(e.vx) > 24 && !dead;
  const runPh = e.animT * (moving ? 11 : 3);
  const bob = moving ? Math.abs(Math.sin(runPh)) * 3 : Math.sin(e.time * 2.4) * 1.6;
  const crouch = e.state === "chainWindup" || e.state === "leapWindup" || e.state === "windup"
    ? 7 : e.state === "stun" ? 5 : 0;
  const airborne = e.state === "leap";

  ctx.save();
  ctx.translate(e.cx, e.bottom);
  if (dead) {
    const k = Math.min(1, e.stateT * 1.7);
    ctx.rotate(1.45 * k * k * e.dir);
  }
  ctx.scale(e.dir, 1);
  ctx.translate(0, -bob + crouch);

  // Phase-2 aura
  if (e.phase2 && !dead) {
    for (let i = 0; i < 5; i++) {
      const fx = -26 + i * 13 + Math.sin(e.time * 9 + i * 2) * 3;
      flame(ctx, fx, -2, 0.85, e.time, i * 7 + e.cx * 0.01);
    }
  }
  // Scarf trailing behind
  ctx.strokeStyle = RED;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  const scarfWave = Math.sin(e.time * 7) * 5;
  ctx.beginPath();
  ctx.moveTo(-8, -74);
  ctx.quadraticCurveTo(-34, -68 + scarfWave, -52, -52 + scarfWave * 1.4);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-8, -70);
  ctx.quadraticCurveTo(-30, -60 - scarfWave, -44, -44 - scarfWave);
  ctx.stroke();
  // Legs: run cycle / leap tuck / stance
  const legSwing = airborne ? 0 : moving ? Math.sin(runPh) * 17 : 7;
  const kneeLift = airborne ? 16 : moving ? Math.max(0, Math.sin(runPh + 1.2)) * 9 : 2;
  limb(ctx, -3, -38, -6 - legSwing * 0.6, -18 - kneeLift * 0.4, 10, GARB_D);
  limb(ctx, -6 - legSwing * 0.6, -18 - kneeLift * 0.4, -8 - legSwing, -2, 9, GARB_D);
  limb(ctx, 5, -38, 8 + legSwing * 0.6, -18 - kneeLift, 10, GARB);
  limb(ctx, 8 + legSwing * 0.6, -18 - kneeLift, 10 + legSwing, airborne ? -14 : -2, 9, GARB);
  ctx.fillStyle = c("#e8e0c8");
  ellipse(ctx, -8 - legSwing + 3, -2, 7, 3.6); ctx.fill();
  ellipse(ctx, 10 + legSwing + 3, airborne ? -13 : -2, 7, 3.6); ctx.fill();
  // Torso with cross straps + belt pouches
  poly(ctx, [[-15, -80], [15, -80], [12, -36], [-12, -36]], GARB);
  ctx.strokeStyle = c("#4a5578");
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-13, -78); ctx.lineTo(12, -44);
  ctx.moveTo(13, -78); ctx.lineTo(-12, -44);
  ctx.stroke();
  ctx.fillStyle = RED;
  ctx.fillRect(-13, -44, 26, 7);
  ctx.fillStyle = c("#5d4023");
  rr(ctx, -16, -38, 11, 10, 2); ctx.fill();
  rr(ctx, 6, -38, 11, 10, 2); ctx.fill();
  // Back arm (holds the chain coil)
  const backArm: [number, number] = e.state === "fireWindup" ? [-20, -96] : [-22, -56];
  limb(ctx, -11, -76, backArm[0], backArm[1], 9, GARB_D);
  ctx.fillStyle = SKIN;
  ellipse(ctx, backArm[0], backArm[1], 4.6, 4.6); ctx.fill();
  // Chain coil in back hand
  ctx.strokeStyle = c("#9aa4b2");
  ctx.lineWidth = 2.6;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(backArm[0], backArm[1] + 7 + i * 2, 7 - i * 1.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Front arm + kusarigama sickle, posed per state
  let hand: [number, number] = [24, -62];
  let sickleAng = -0.5;
  if (e.state === "windup") { hand = [16, -92]; sickleAng = -2.2; }
  else if (e.state === "strike") { hand = [34, -58]; sickleAng = 0.7; }
  else if (e.state === "chainWindup") {
    // Whirling the sickle overhead before the throw
    const a = e.time * 22;
    hand = [10 + Math.cos(a) * 16, -88 + Math.sin(a) * 10];
    sickleAng = a + 1.2;
  } else if (e.state === "chain") { hand = [30, -66]; sickleAng = 0.2; }
  else if (e.state === "fireWindup") { hand = [22, -98]; sickleAng = -1.4; }
  else if (e.state === "leap" || e.state === "leapWindup") { hand = [26, -84]; sickleAng = -0.9; }
  else if (e.state === "stun") { hand = [18, -44]; sickleAng = 1.1; }
  limb(ctx, 11, -76, hand[0], hand[1], 9, GARB);
  ctx.fillStyle = SKIN;
  ellipse(ctx, hand[0], hand[1], 4.8, 4.8); ctx.fill();
  // Sickle: short handle + curved blade
  ctx.save();
  ctx.translate(hand[0], hand[1]);
  ctx.rotate(sickleAng);
  ctx.strokeStyle = c("#5d4023");
  ctx.lineWidth = 4.4;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-4, 10); ctx.lineTo(2, -8); ctx.stroke();
  ctx.strokeStyle = c("#dfe7ee");
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(2, -8);
  ctx.quadraticCurveTo(20, -16, 30, -4);
  ctx.stroke();
  ctx.strokeStyle = "rgba(38,48,63,0.6)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(2, -5);
  ctx.quadraticCurveTo(18, -12, 28, -2);
  ctx.stroke();
  ctx.restore();
  // Fireball gathering overhead during 火遁 windup
  if (e.state === "fireWindup" && !dead) {
    const r = 12 + Math.sin(e.time * 14) * 3;
    const glow = ctx.createRadialGradient(2, -122, 3, 2, -122, r * 3);
    glow.addColorStop(0, "rgba(255,200,100,0.9)");
    glow.addColorStop(1, "rgba(255,110,40,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(2 - r * 3, -122 - r * 3, r * 6, r * 6);
    flame(ctx, 2, -108, 1.5, e.time, e.cx * 0.01);
  }
  // Head: hood, mask, headband with metal plate, sharp eyes
  ctx.fillStyle = GARB;
  ellipse(ctx, 3, -92, 14.5, 15.5); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = SKIN;
  ctx.fillRect(-5, -99, 19, 9);
  ctx.fillStyle = "#1c2138";
  const eyeY = -94.5;
  ctx.beginPath();
  ctx.moveTo(3, eyeY - 2); ctx.lineTo(9, eyeY + 0.5); ctx.lineTo(3, eyeY + 2.4);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(11, eyeY - 2); ctx.lineTo(15.5, eyeY + 0.5); ctx.lineTo(11, eyeY + 2.4);
  ctx.closePath(); ctx.fill();
  // Headband + plate + tails
  ctx.fillStyle = RED;
  ctx.fillRect(-12, -106, 30, 7);
  ctx.fillStyle = c("#cfd8e2");
  rr(ctx, 0, -107, 15, 9, 2); ctx.fill();
  ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = "#26303f";
  ctx.font = "bold 8px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("忍", 7.5, -99.5);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-11, -103);
  ctx.quadraticCurveTo(-24, -96 + scarfWave * 0.6, -30, -84 + scarfWave);
  ctx.stroke();
  // Kunai holster on the thigh
  ctx.fillStyle = c("#3c3f45");
  rr(ctx, 12, -34, 7, 14, 2); ctx.fill();
  ctx.restore();
}
