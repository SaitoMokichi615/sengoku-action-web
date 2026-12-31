declare module "*.css";

/**
 * Build-time flag injected by build.mjs via Bun's `define`.
 *
 * - `bun run build` (default, committed for GitHub Pages): false.
 *   App gates every admin-editor reference behind it, so the
 *   bundler's dead-code elimination drops AdminEditor.tsx and
 *   adminDrafts.ts from assets/game.js entirely -- the Pages build
 *   contains no admin code and shows no entry UI. Preset-stage
 *   editing is a Muse Space feature.
 * - `bun run build:admin`: true, for a local admin-enabled build.
 *
 * The custom map editor is not behind this flag and ships in both.
 */
declare const __SENGOKU_ADMIN__: boolean;
