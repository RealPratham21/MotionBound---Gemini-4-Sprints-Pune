import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const sourceDir = join(
  rootDir,
  'node_modules',
  '@mediapipe',
  'tasks-vision',
  'wasm',
);
const targetDir = join(rootDir, 'public', 'mediapipe', 'wasm');

const REQUIRED_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

if (!existsSync(sourceDir)) {
  console.error(
    `[sync-mediapipe-assets] Missing MediaPipe WASM source directory: ${sourceDir}`,
  );
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });

let copiedCount = 0;
for (const filename of REQUIRED_FILES) {
  const src = join(sourceDir, filename);
  const dest = join(targetDir, filename);

  if (!existsSync(src)) {
    console.error(`[sync-mediapipe-assets] Missing expected file: ${src}`);
    process.exit(1);
  }

  const srcStat = statSync(src);
  const needsCopy =
    !existsSync(dest) ||
    statSync(dest).size !== srcStat.size ||
    statSync(dest).mtimeMs < srcStat.mtimeMs;

  if (needsCopy) {
    copyFileSync(src, dest);
    copiedCount += 1;
  }
}

if (copiedCount > 0) {
  console.log(
    `[sync-mediapipe-assets] Synced ${copiedCount} MediaPipe WASM asset(s) to public/mediapipe/wasm.`,
  );
}
