// Rebuilds assets/game.js and assets/style.css from src/.
//
// The built files are committed to the repository, so playing the game (or
// publishing it on GitHub Pages) needs no build step. Run this only after
// editing the TypeScript source:
//
//   bun install
//   bun run build
//
// The binary assets under assets/media/ (BGM mp3s, sprite atlases) are
// referenced by relative path at runtime and are NOT bundled; this build
// never touches them, so it also works before they are uploaded.

import { renameSync } from "node:fs";
import tailwind from "bun-plugin-tailwind";

const result = await Bun.build({
  entrypoints: ["./src/main.tsx"],
  outdir: "./assets",
  target: "browser",
  format: "iife",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

// Bun names the outputs after the entrypoint (main.js / main.css);
// index.html expects game.js / style.css.
renameSync("./assets/main.js", "./assets/game.js");
renameSync("./assets/main.css", "./assets/style.css");
console.log("assets/game.js and assets/style.css written");
