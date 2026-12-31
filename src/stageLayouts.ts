// Shipped layouts for preset stages 1 and 2, reflected from the
// owner's admin-editor drafts on 2026-12-31 (stage 1 renamed
// 敵陣突破， 種別 野戦 but with the previous 城下 background restored
// at the owner's request, keeping only the 陣幕 curtain as background
// decor; stage 2 竹林の小径).
//
// Each layer is a row-string map of the editor grid: one character
// per cell, "." for empty, `top` = first grid row, and a legend
// mapping characters to cell kinds. stages.ts feeds these through
// the same customToStage conversion the admin editor's test play
// uses, so the shipped stage is exactly the layout that was edited
// and test-played. presetToCustomData converts the shipped stage
// back to this identical grid, so the next admin-editor session
// starts from the reflected layout (the consumed drafts were
// deleted by migration 0009).
import type { CellKind, LayerCells, LayerId } from "./stages";

interface LayerRows {
  /** First grid row covered by `rows` (0-11). */
  top: number;
  legend: Record<string, CellKind>;
  rows: string[];
}

function decode(layers: Record<LayerId, LayerRows>): LayerCells {
  const out: LayerCells = {
    background: {}, terrain: {}, enemy: {}, item: {}, spikeSettings: {},
  };
  for (const layer of ["background", "terrain", "enemy", "item"] as LayerId[]) {
    const { top, legend, rows } = layers[layer];
    rows.forEach((row, i) => {
      const y = top + i;
      [...row].forEach((ch, x) => {
        if (ch === ".") return;
        const kind = legend[ch];
        if (!kind) throw new Error(`stageLayouts: unknown ${layer} cell "${ch}" at ${x},${y}`);
        out[layer][`${x},${y}`] = kind;
      });
    });
  }
  return out;
}

export const STAGE1_WIDTH_TILES = 106;
export const STAGE1_LAYOUT: LayerCells = decode({
  background: { top: 5, legend: { "o": "bonfire", "f": "fence", "n": "nobori", "p": "pine", "s": "sakura", "m": "jinmaku" }, rows: [
      "....................................p.....................................................................",
      ".................................n........................................................................",
      "........................................................................s.....................n...........",
      "...fff.s.....m...s.....nfffffn......m.......n.fsfn....ffff.o...p..........n.......fff.n.............m.....",
    ] },
  terrain: { top: 6, legend: { "B": "barrel", "=": "bridge", "C": "crate", "F": "falling", "#": "groundBare", "-": "platform", "6": "slopeGround45L", "1": "slopeGround45R", "\\": "slopeGroundGentleL", "/": "slopeGroundGentleR", "7": "slopeGroundSteepL", "2": "slopeGroundSteepR", "9": "slopeStone45L", "4": "slopeStone45R", "^": "spikes", "S": "stoneBare", "~": "water" }, rows: [
      "................................./.##6....--.........=====....................SS..........................",
      "..........C.....................1#####7...--.......C........................C.SS..........................",
      ".........CCC..B...........B.../.######....--......CC.B...B.............1#\\..C4SS9B...B....FF.2#6..........",
      "###################====################^^^######################\\....1##################6.....############",
      "###################~~~~###########################################~~~####################7...#############",
      "###################~~~~###########################################~~~####################....#############",
    ] },
  enemy: { top: 5, legend: { "a": "ashigaru", "w": "bow", "G": "goal", "u": "gun", "A": "katanaElite", "j": "ninja", "e": "spear", "P": "start" }, rows: [
      "...................................w......u............w......................j...........................",
      "..........................................................................................................",
      "........................................................................w.....................u...........",
      "..P.............a........e..................a...a.......e...a...a..................A.............G........",
    ] },
  item: { top: 8, legend: { "d": "dango", "m": "koban" }, rows: [
      "..............................................d........m..................................................",
    ] },
});

export const STAGE2_WIDTH_TILES = 114;
export const STAGE2_LAYOUT: LayerCells = decode({
  background: { top: 5, legend: { "b": "bamboo" }, rows: [
      ".................................b.........................b......................................................",
      ".................................b.............b.bb......b.........................................bb.............",
      "................................bb...b.........b.bb................................................bb.............",
      "..b.b...b....b......b.b..bbbbb..bb..bbbbb..b.b.bbbb...b.......bb................bbb...............bbbb...bb.bbb...",
      "................................bb..bb.....................................bb.....................................",
      "................................bb..b......................................bb.....................................",
    ] },
  terrain: { top: 4, legend: { "B": "barrel", "=": "bridge", "C": "crate", "F": "falling", "#": "groundBare", "-": "platform", "6": "slopeGround45L", "1": "slopeGround45R", "\\": "slopeGroundGentleL", "/": "slopeGroundGentleR", "7": "slopeGroundSteepL", "2": "slopeGroundSteepR", "9": "slopeStone45L", "8": "slopeStoneGentleL", "3": "slopeStoneGentleR", "0": "slopeStoneSteepL", "5": "slopeStoneSteepR", "^": "spikes", "S": "stoneBare", "T": "trapCrate", "~": "water" }, rows: [
      ".................................-.....................................................................--.........",
      "................................-...............---......./.7.........FF..............3.9..............--.........",
      "..........................----.............---........../.##..----..................3.SSS8.............--.........",
      "......C.................C................C.............1#####7...................C.5SSSSSSS0...........--.........",
      ".....CC....B....===....CC^...^^^......B^^C....^^^...B.1######.^^......^^..====...C^.SSSSSSS.^^===...T.B---........",
      "###############~~~~#############6....1##########################6....1##6.....1###############...#################",
      "###############~~~~##############6^^^############################7..2####\\.^^1################~~~#################",
      "###############~~~~##############################################....#########################~~~#################",
    ] },
  enemy: { top: 3, legend: { "a": "ashigaru", "w": "bow", "W": "bowElite", "G": "goal", "u": "gun", "j": "ninja", "e": "spear", "P": "start" }, rows: [
      ".................................w......................................................................W.........",
      "................................................w.................................................................",
      "...........................w...............j...................w.....................j...j........................",
      "........................u...............................e..............................................u..........",
      ".................w....................u...........................................................................",
      "..P......a..e..............e.......................u............................w..................j..W.a..G......",
    ] },
  item: { top: 5, legend: { "m": "koban", "i": "onigiri" }, rows: [
      "..........................i.................mm....................................................................",
    ] },
});
