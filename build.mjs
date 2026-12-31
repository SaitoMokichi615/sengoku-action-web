// Rebuilds assets/game.js and assets/style.css from src/.
//
// The built files are committed to the repository, so playing the game (or
// publishing it on GitHub Pages) needs no build step. Run this only after
// editing the TypeScript source:
//
//   bun install
//   bun run build          # GitHub Pages build (default, committed)
//   bun run build:admin    # local admin-enabled build (do not commit
//                          # its output over the Pages build)
//
// Admin editor exclusion (two layers, so it cannot leak):
// The repository source includes the preset-stage admin editor
// (src/AdminEditor.tsx, src/adminDrafts.ts, src/bossParams.ts), but the
// default Pages build excludes it entirely:
//   1. __SENGOKU_ADMIN__ is defined as false and App.tsx gates every
//      admin reference (entry UI, draft loading/applying, test play)
//      behind it, so dead-code elimination drops those branches.
//   2. The plugin below replaces the three admin modules with empty
//      stubs at resolve time, so their code never enters the bundle
//      at all (dead-code elimination alone would keep top-level
//      initializers such as the boss-field table in bossParams.ts).
// Result: assets/game.js contains no admin code and the game shows no
// admin entry. Preset-stage editing is done in the Muse Space (a saved
// draft there becomes the played stage immediately). The custom map
// editor (src/Editor.tsx) is not gated or stubbed and ships in both
// builds, so players can still make their own stages on Pages.
//
// The binary assets under assets/media/ (BGM mp3s, title illustrations)
// are referenced by relative path at runtime and are NOT bundled; this
// build never touches them, so it also works before they are uploaded.

import { renameSync } from "node:fs";
import tailwind from "bun-plugin-tailwind";

const admin = process.argv.includes("--admin");

// Empty stand-ins for the admin modules in the Pages build. Only the
// names App.tsx imports need to exist (type imports are erased); if
// App ever imports more from these modules, the build fails loudly
// here instead of silently shipping admin code.
const ADMIN_STUBS = {
  "./AdminEditor": "export const AdminEditor = () => null;",
  "./adminDrafts":
    "export const adminApi = { getPresetDrafts: async () => ({ stages: [], bosses: [], isOwner: false }) };",
  "./bossParams": "export const effectiveBossParams = () => ({});",
};

const excludeAdminPlugin = {
  name: "exclude-admin-editor",
  setup(build) {
    build.onResolve(
      { filter: /^\.\/(AdminEditor|adminDrafts|bossParams)$/ },
      (args) => ({ path: args.path, namespace: "admin-stub" }),
    );
    build.onLoad({ filter: /.*/, namespace: "admin-stub" }, (args) => ({
      contents: ADMIN_STUBS[args.path] ?? "",
      loader: "js",
    }));
  },
};

const result = await Bun.build({
  entrypoints: ["./src/main.tsx"],
  outdir: "./assets",
  target: "browser",
  format: "iife",
  minify: true,
  define: {
    "process.env.NODE_ENV": '"production"',
    __SENGOKU_ADMIN__: admin ? "true" : "false",
  },
  plugins: admin ? [tailwind] : [excludeAdminPlugin, tailwind],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

// Bun names the outputs after the entrypoint (main.js / main.css);
// index.html expects game.js / style.css.
renameSync("./assets/main.js", "./assets/game.js");
renameSync("./assets/main.css", "./assets/style.css");
console.log(
  admin
    ? "assets/game.js and assets/style.css written (ADMIN build -- local only, do not commit over the Pages build)"
    : "assets/game.js and assets/style.css written (GitHub Pages build, admin editor excluded)",
);
