import Phaser from 'phaser';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_RIVAL_PROFILE,
  type FighterAccessory,
  type FighterHeadgear,
  type FighterProfile,
} from '../forge/types';

export const RETRO_PALETTE = {
  skyTop: 0x6f8cff,
  skyMid: 0x87a1ff,
  skyBottom: 0xa6bcff,
  grassTop: 0x7be81c,
  grassHighlight: 0xb6ff4d,
  grassShade: 0x2ea014,
  grassDeep: 0x1a680c,
  earthFill: 0xb8581c,
  earthLight: 0xd97a32,
  earthShadow: 0x6e2b09,
  brickFill: 0xc45a28,
  brickLight: 0xe88b4d,
  brickDark: 0x6b280e,
  outline: 0x141824,
  hillBack: 0x38b83c,
  hillBackDark: 0x248c2d,
  hillFront: 0x52cf2c,
  hillFrontDark: 0x2fa01c,
} as const;

export const RETRO_TEXTURE_KEYS = {
  playerIdle: 'retro-player-idle',
  playerRun1: 'retro-player-run-1',
  playerRun2: 'retro-player-run-2',
  playerJump: 'retro-player-jump',
  playerShoot: 'retro-player-shoot',
  playerHit: 'retro-player-hit',
  enemyIdle: 'retro-enemy-idle',
  enemyRun1: 'retro-enemy-run-1',
  enemyRun2: 'retro-enemy-run-2',
  enemyJump: 'retro-enemy-jump',
  enemyShoot: 'retro-enemy-shoot',
  enemyHit: 'retro-enemy-hit',
  projPlayer1: 'retro-proj-player-1',
  projPlayer2: 'retro-proj-player-2',
  projEnemy1: 'retro-proj-enemy-1',
  projEnemy2: 'retro-proj-enemy-2',
  cloudLarge: 'retro-cloud-large',
  cloudSmall: 'retro-cloud-small',
  spark: 'retro-spark',
} as const;

type PaletteMap = Record<string, string>;
type PoseName = 'idle' | 'run1' | 'run2' | 'jump' | 'shoot' | 'hit';

export function hexToNumber(hex: string | undefined, fallback: number): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return fallback;
  }
  return Number.parseInt(hex.slice(1), 16);
}

function darkenHex(hex: string, factor = 0.78): string {
  const num = hexToNumber(hex, 0x808080);
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 0xff) * factor)));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function buildPaletteMap(profile: FighterProfile): PaletteMap {
  const p = profile.palette;
  return {
    K: '#141824', // crisp black pixel outline
    C: p.primary, // primary outfit/armor
    L: p.highlight, // bright highlight
    D: p.shadow, // deep shade
    S: p.skin, // face / mask base
    P: darkenHex(p.skin, 0.84), // subtle face shade
    E: p.eyes, // eye / visor glow
    W: '#ffffff', // crisp specular / white trim
    G: '#ffd83d', // gold buckle / crown / emblem
    B: p.boots, // pants / boots
    A: p.accent, // vibrant scarf / cape / wings accent
    Q: p.projectileCore, // energy / projectile core
    M: p.projectileGlow, // energy / projectile glow
  };
}

// 16 x 22 base fighter poses (rows 0..3 reserved for headgear overlay,
// rows 4..7 face/eyes, rows 8..21 torso/arms/legs/boots).
const BASE_POSE_GRIDS: Record<PoseName, readonly string[]> = {
  idle: [
    '................',
    '................',
    '................',
    '....KKKKKKKK....',
    '..KCSSSSSSSSCK..',
    '.KKSSESSSSESKK..',
    '..KSSESSSSESSK..',
    '..KSSSPPPPSSSK..',
    '...KDDDDDDDDK...',
    '..KCCCKGGKCCCK..',
    '.KWLCCGGGGCCLWK.',
    '.KWWCCCCCCCCWWK.',
    '.KWWKCCCCCCKWWK.',
    '..KK.KCCCCK.KK..',
    '....KBBBBBBK....',
    '...KBBBKBBBBK...',
    '...KBBBK.KBBK...',
    '...KBBBK.KBBK...',
    '..KCCCCK.KCCCK..',
    '..KDDDDK.KDDDK..',
    '..KKKKKK.KKKKK..',
    '................',
  ],
  run1: [
    '................',
    '................',
    '................',
    '....KKKKKKKK....',
    '..KCSSSSSSSSCK..',
    '.KKSSESSSSESKK..',
    '..KSSESSSSESSK..',
    '..KSSSPPPPSSSK..',
    '..KDDDDDDDDDK...',
    '.KWWCCGGGGCCCK..',
    '.KWWCCCCCCCCWWK.',
    '..KKKCCCCCCKWWK.',
    '....KCCCCCCKKK..',
    '...KBBBBBBBBK...',
    '..KBBBK..KBBBK..',
    '.KBBBK....KBBBK.',
    '.KCCCK....KBBBK.',
    '.KDDDK.....KCCCK',
    '.KKKKK.....KDDDK',
    '...........KKKKK',
    '................',
    '................',
  ],
  run2: [
    '................',
    '................',
    '................',
    '................',
    '....KKKKKKKK....',
    '..KCSSSSSSSSCK..',
    '.KKSSESSSSESKK..',
    '..KSSESSSSESSK..',
    '..KSSSPPPPSSSK..',
    '...KDDDDDDDDK...',
    '..KCCCGGGGCCWWK.',
    '..KWWCCCCCCKWWK.',
    '..KWWKCCCCCKKK..',
    '...KKKBBBBBK....',
    '....KBBKBBBK....',
    '...KBBK.KBBK....',
    '...KCCK.KCCK....',
    '...KDDK.KDDK....',
    '...KKKK.KKKK....',
    '................',
    '................',
    '................',
  ],
  jump: [
    '................',
    '................',
    '................',
    '....KKKKKKKK..KK',
    '..KCSSSSSSSSCKWK',
    '.KKSSESSSSESKKCK',
    '..KSSESSSSESSCK.',
    '..KSSSPPPPSSSK..',
    '..KDDDDDDDDDK...',
    '.KWWCCGGGGCCCK..',
    '.KWWCCCCCCCCK...',
    '..KKKCCCCCCK....',
    '...KBBBBBBBBK...',
    '..KBBBK..KBBBK..',
    '..KCCCK...KCCCK.',
    '..KDDDK...KDDDK.',
    '..KKKKK...KKKKK.',
    '................',
    '................',
    '................',
    '................',
    '................',
  ],
  shoot: [
    '................',
    '................',
    '................',
    '....KKKKKKKK....',
    '..KCSSSSSSSSCK..',
    '.KKSSESSSSESKK..',
    '..KSSESSSSESSK..',
    '..KSSSPPPPSSSK..',
    '...KDDDDDDDDK...',
    '..KCCCGGGGCCCKKK',
    '.KWLCCCCCCCCQMWK',
    '.KWWCCCCCCCCWWWK',
    '..KKKCCCCCCCKKKK',
    '....KBBBBBBK....',
    '...KBBBKBBBBK...',
    '..KBBBK..KBBBK..',
    '..KCCCK..KCCCK..',
    '..KDDDK..KDDDK..',
    '..KKKKK..KKKKK..',
    '................',
    '................',
    '................',
  ],
  hit: [
    '................',
    '................',
    '................',
    '...KKKKKKKK.....',
    '..KWWWWWWWWK....',
    '.KWSSSSSSSSWK...',
    '..KSSWSSSSWSK...',
    '..KSSSPPPPSSK...',
    '...KDDDDDDDK....',
    '.KWWCCGGGGCCWWK.',
    '.KWWCCCCCCCCWWK.',
    '..KK.KCCCCK.KK..',
    '....KBBBBBBK....',
    '...KBBK..KBBK...',
    '..KCCCK..KCCCK..',
    '..KDDDK..KDDDK..',
    '..KKKKK..KKKKK..',
    '................',
    '................',
    '................',
    '................',
    '................',
  ],
};

// 16 x 6 headgear layers drawn onto rows 0..5 (shifted +1 row on run2 for bounce)
const HEADGEAR_GRIDS: Record<FighterHeadgear, readonly string[]> = {
  cap: [
    '....KKKKKKKK....',
    '...KLLLLLLLLK...',
    '..KLCCCCCCCCLK..',
    '..KWWWWWWWWWWK..',
    '................',
    '................',
  ],
  horns: [
    '..KK........KK..',
    '..KAK..KK..KAK..',
    '..KGAKKKKKKAGK..',
    '...KCCCCCCCCK...',
    '................',
    '................',
  ],
  crown: [
    '...K...KK...K...',
    '..KGK.KGGK.KGK..',
    '..KGGKGGGGKGGK..',
    '..KGAKGWGKGAGK..',
    '...KKKKKKKKKK...',
    '................',
  ],
  hood: [
    '.....KKKKKK.....',
    '...KKDDDDDDKK...',
    '..KDDCCCCCCDDK..',
    '..KDCLLLLLLCDK..',
    '..KD........DK..',
    '..KD........DK..',
  ],
  visor: [
    '....KKKKKKKK....',
    '...KLLLLLLLLK...',
    '..KCCCCCCCCCCK..',
    '..KDDDDDDDDDDK..',
    '..KKEEEEEEEEKK..',
    '..KKEMWWWWMEKK..',
  ],
  wizard_hat: [
    '.......KKK......',
    '......KCCCK.....',
    '....KKCCCCCK....',
    '.KKKAAAAAAAACKK.',
    '.KCCCCCCCCCCCCK.',
    '..KKKKKKKKKKKK..',
  ],
  samurai: [
    '..KK........KK..',
    '...KGK.KK.KGK...',
    '..KDCGGGGGGCDK..',
    '.KDDCCCCCCCCDDK.',
    '.KD..........DK.',
    '................',
  ],
  mohawk: [
    '......KKKK......',
    '.....KAAAAK.....',
    '.....KALLAK.....',
    '....KKCCCCKK....',
    '................',
    '................',
  ],
};

function cloneGrid(grid: readonly string[]): string[][] {
  return grid.map((row) => row.split(''));
}

function stampOverlay(
  canvas: string[][],
  overlay: readonly string[],
  yOffset = 0,
  xOffset = 0,
  onlyOnEmpty = false,
): void {
  for (let y = 0; y < overlay.length; y += 1) {
    const ty = y + yOffset;
    if (ty < 0 || ty >= canvas.length) continue;
    const row = overlay[y];
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (ch === '.') continue;
      const tx = x + xOffset;
      if (tx < 0 || tx >= canvas[ty].length) continue;
      if (onlyOnEmpty && canvas[ty][tx] !== '.') continue;
      canvas[ty][tx] = ch;
    }
  }
}

function applyAccessory(
  canvas: string[][],
  accessory: FighterAccessory,
  pose: PoseName,
  yShift: number,
): void {
  if (accessory === 'none') return;

  if (accessory === 'scarf') {
    const scarfNeck = [
      '...KAAAAAAAAK...',
    ];
    stampOverlay(canvas, scarfNeck, 8 + yShift);
    // Fluttering pixel tail on the left side
    const tail =
      pose === 'run1' || pose === 'jump'
        ? [
            'KKAA............',
            'KAAK............',
          ]
        : [
            '.KAA............',
            '.KAK............',
          ];
    stampOverlay(canvas, tail, 9 + yShift, 0, true);
    return;
  }

  if (accessory === 'cape') {
    const capeBack =
      pose === 'jump' || pose === 'run1'
        ? [
            '.KK..........KK.',
            'KAAK........KAAK',
            'KADK........KDAK',
            'KADK........KDAK',
            '.KK..........KK.',
          ]
        : [
            '.KK..........KK.',
            '.KAK........KAK.',
            '.KADK......KDAK.',
            '.KADK......KDAK.',
            '..KK........KK..',
          ];
    stampOverlay(canvas, capeBack, 9 + yShift, 0, true);
    // Clasp bar at collar
    stampOverlay(canvas, ['..KKAAAAAAAAKK..'], 8 + yShift);
    return;
  }

  if (accessory === 'wings') {
    const wings =
      pose === 'jump'
        ? [
            'KKK..........KKK',
            'KAWK........KWAK',
            'KAAK........KAAK',
            '.KK..........KK.',
          ]
        : [
            '.KK..........KK.',
            'KAWK........KWAK',
            'KAAK........KAAK',
            'KAK..........KAK',
            '.K............K.',
          ];
    stampOverlay(canvas, wings, pose === 'jump' ? 6 + yShift : 8 + yShift, 0, true);
    return;
  }

  if (accessory === 'jetpack') {
    const pack =
      pose === 'jump' || pose === 'run1'
        ? [
            'KK............KK',
            'KDK..........KDK',
            'KAK..........KAK',
            'KMK..........KMK',
            '.Q............Q.',
          ]
        : [
            'KK............KK',
            'KDK..........KDK',
            'KAK..........KAK',
            'KK............KK',
          ];
    stampOverlay(canvas, pack, 9 + yShift, 0, true);
    return;
  }

  if (accessory === 'halo') {
    // Crisp floating glowing halo ring right across the top row
    const halo = ['....KKGGGGKK....'];
    stampOverlay(canvas, halo, 0, 0, false);
  }
}

function composeFighterGrid(profile: FighterProfile, pose: PoseName): string[] {
  const grid = cloneGrid(BASE_POSE_GRIDS[pose]);
  const yShift = pose === 'run2' ? 1 : 0;

  // Apply accessory first for behind-body layers, then headgear on top
  applyAccessory(grid, profile.accessory, pose, yShift);

  const headgearGrid = HEADGEAR_GRIDS[profile.headgear] ?? HEADGEAR_GRIDS.cap;
  stampOverlay(grid, headgearGrid, yShift, 0, false);

  // Re-stamp halo on top of tall headgear so it always floats visibly
  if (profile.accessory === 'halo') {
    stampOverlay(grid, ['....KKGGGGKK....'], 0, 0, false);
  }

  // On hit pose, brighten upper outline pixels to crisp white flash
  if (pose === 'hit') {
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        if (grid[y][x] === 'L' || grid[y][x] === 'C') {
          grid[y][x] = 'W';
        }
      }
    }
  }

  return grid.map((row) => row.join(''));
}

// 10x10 spinning pixel energy/fireballs using dynamic Q (core), M (glow), C (primary), W (spark)
const PROJ_FRAME_1 = [
  '...KKKK...',
  '.KKMMMMKK.',
  '.KMWWWWMK.',
  'KMWWQQWWMK',
  'KWWQQQQWWK',
  'KWWQQQQWWK',
  'KMWWQQWWMK',
  '.KMWWWWMK.',
  '.KKCCCCKK.',
  '...KKKK...',
];

const PROJ_FRAME_2 = [
  '..KK..KK..',
  '.KMMKKMMK.',
  'KMWWWWWWMK',
  'KWWQWWQWWK',
  '.KWQQQQWK.',
  '.KWQQQQWK.',
  'KWWQWWQWWK',
  'KMWWWWWWMK',
  '.KCCKKCCK.',
  '..KK..KK..',
];

const CLOUD_COLORS: PaletteMap = {
  K: '#1e2c52',
  W: '#ffffff',
  S: '#d2e6ff',
  B: '#9ec4ff',
};

const CLOUD_LARGE_GRID = [
  '..........KKKKKK............',
  '........KKWWWWWWKK..........',
  '.......KWWWWWWWWWWK.........',
  '.....KKWWWWWWWWWWWWKK.......',
  '....KWWWWWWWWWWWWWWWWKK.....',
  '...KWWWWWWWWWWWWWWWWWWWKK...',
  '..KWWWWWWWWWWWWWWWWWWWWWWK..',
  '.KWWWWWWWWWWWWWWWWWWWWWWWWK.',
  '.KWWWWWWWSWWWWWWWWSWWWWWWWK.',
  'KWWWWWWSSSWWWWWWSSSWWWWWWWWK',
  'KWWWWWSSSSSWWWWSSSSSWWWWWWWK',
  'KSSSSSBBBBSSSSSBBBBBSSSSSSSK',
  '.KKKKKBBBBKKKKKBBBBBKKKKKKK.',
  '......KKKK.....KKKKK........',
];

const CLOUD_SMALL_GRID = [
  '......KKKKKK......',
  '....KKWWWWWWKK....',
  '...KWWWWWWWWWWKK..',
  '..KWWWWWWWWWWWWWK.',
  '.KWWWWWWWWWWWWWWWK',
  'KWWWWWSWWWWWSWWWWK',
  'KWWWWSSSWWWSSSWWWK',
  'KSSSSBBBSSSBBBSSSK',
  '.KKKKKKKKKKKKKKKK.',
];

function paintGridTexture(
  scene: Phaser.Scene,
  key: string,
  grid: readonly string[],
  palette: PaletteMap,
  pixelScale: number,
  overwrite = false,
): void {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;
  const width = cols * pixelScale;
  const height = rows * pixelScale;

  let canvasTex: Phaser.Textures.CanvasTexture | null = null;

  if (scene.textures.exists(key)) {
    if (!overwrite) {
      return;
    }
    const existing = scene.textures.get(key);
    if (
      existing instanceof Phaser.Textures.CanvasTexture &&
      existing.width === width &&
      existing.height === height
    ) {
      canvasTex = existing;
    } else {
      scene.textures.remove(key);
    }
  }

  if (!canvasTex) {
    canvasTex = scene.textures.createCanvas(key, width, height);
  }
  if (!canvasTex) {
    return;
  }

  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);

  for (let y = 0; y < rows; y += 1) {
    const row = grid[y];
    for (let x = 0; x < cols; x += 1) {
      const ch = row[x];
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * pixelScale, y * pixelScale, pixelScale, pixelScale);
    }
  }
  canvasTex.refresh();
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/**
 * Dynamically builds (or repaints in-place) all 6 animation frames + 2 projectile frames
 * for either the player or rival fighter from a FighterProfile.
 */
export function buildFighterTextures(
  scene: Phaser.Scene,
  side: 'player' | 'enemy',
  profile: FighterProfile,
  overwrite = true,
): void {
  const fighterScale = 4; // 16x22 -> 64x88 crisp retro sprites
  const palette = buildPaletteMap(profile);

  const keys =
    side === 'player'
      ? {
          idle: RETRO_TEXTURE_KEYS.playerIdle,
          run1: RETRO_TEXTURE_KEYS.playerRun1,
          run2: RETRO_TEXTURE_KEYS.playerRun2,
          jump: RETRO_TEXTURE_KEYS.playerJump,
          shoot: RETRO_TEXTURE_KEYS.playerShoot,
          hit: RETRO_TEXTURE_KEYS.playerHit,
          proj1: RETRO_TEXTURE_KEYS.projPlayer1,
          proj2: RETRO_TEXTURE_KEYS.projPlayer2,
        }
      : {
          idle: RETRO_TEXTURE_KEYS.enemyIdle,
          run1: RETRO_TEXTURE_KEYS.enemyRun1,
          run2: RETRO_TEXTURE_KEYS.enemyRun2,
          jump: RETRO_TEXTURE_KEYS.enemyJump,
          shoot: RETRO_TEXTURE_KEYS.enemyShoot,
          hit: RETRO_TEXTURE_KEYS.enemyHit,
          proj1: RETRO_TEXTURE_KEYS.projEnemy1,
          proj2: RETRO_TEXTURE_KEYS.projEnemy2,
        };

  const poses: PoseName[] = ['idle', 'run1', 'run2', 'jump', 'shoot', 'hit'];
  for (const pose of poses) {
    paintGridTexture(
      scene,
      keys[pose],
      composeFighterGrid(profile, pose),
      palette,
      fighterScale,
      overwrite,
    );
  }

  paintGridTexture(scene, keys.proj1, PROJ_FRAME_1, palette, 2, overwrite);
  paintGridTexture(scene, keys.proj2, PROJ_FRAME_2, palette, 2, overwrite);
}

/**
 * Generates all crisp 8-bit/16-bit procedural pixel sprites, projectiles,
 * clouds, and particle textures once per Phaser game instance.
 */
export function ensureRetroTextures(
  scene: Phaser.Scene,
  playerProfile: FighterProfile = DEFAULT_PLAYER_PROFILE,
  rivalProfile: FighterProfile = DEFAULT_RIVAL_PROFILE,
): void {
  buildFighterTextures(scene, 'player', playerProfile, false);
  buildFighterTextures(scene, 'enemy', rivalProfile, false);

  paintGridTexture(scene, RETRO_TEXTURE_KEYS.cloudLarge, CLOUD_LARGE_GRID, CLOUD_COLORS, 4);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.cloudSmall, CLOUD_SMALL_GRID, CLOUD_COLORS, 4);

  // Crisp 6x6 pixel spark particle
  if (!scene.textures.exists(RETRO_TEXTURE_KEYS.spark)) {
    const sparkTex = scene.textures.createCanvas(RETRO_TEXTURE_KEYS.spark, 8, 8);
    if (sparkTex) {
      const ctx = sparkTex.getContext();
      ctx.fillStyle = '#141824';
      ctx.fillRect(0, 0, 8, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1, 1, 6, 6);
      sparkTex.refresh();
      scene.textures
        .get(RETRO_TEXTURE_KEYS.spark)
        .setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
  }
}

/**
 * Draws a bright 8-bit/16-bit overworld sky with pixel hills and horizon accents.
 */
export function drawRetroOverworldBackdrop(
  scene: Phaser.Scene,
  width: number,
  height: number,
  floorHeight: number,
): void {
  const g = scene.add.graphics();
  g.setDepth(0);

  const skyBottomY = height - floorHeight;

  // Classic bright stepped sky bands (periwinkle blue like retro overworld)
  g.fillStyle(RETRO_PALETTE.skyTop, 1);
  g.fillRect(0, 0, width, skyBottomY * 0.45);
  g.fillStyle(RETRO_PALETTE.skyMid, 1);
  g.fillRect(0, skyBottomY * 0.45, width, skyBottomY * 0.35);
  g.fillStyle(RETRO_PALETTE.skyBottom, 1);
  g.fillRect(0, skyBottomY * 0.8, width, skyBottomY * 0.2);

  // Crisp stepped pixel hills along the horizon
  drawPixelHill(g, 190, skyBottomY, 260, 155, RETRO_PALETTE.hillBack, RETRO_PALETTE.hillBackDark);
  drawPixelHill(g, 640, skyBottomY, 340, 195, RETRO_PALETTE.hillBack, RETRO_PALETTE.hillBackDark);
  drawPixelHill(g, 1080, skyBottomY, 280, 165, RETRO_PALETTE.hillBack, RETRO_PALETTE.hillBackDark);

  // Foreground brighter hills/bushes
  drawPixelHill(g, 420, skyBottomY, 180, 74, RETRO_PALETTE.hillFront, RETRO_PALETTE.hillFrontDark);
  drawPixelHill(g, 870, skyBottomY, 190, 82, RETRO_PALETTE.hillFront, RETRO_PALETTE.hillFrontDark);
}

function drawPixelHill(
  g: Phaser.GameObjects.Graphics,
  centerX: number,
  baseY: number,
  baseWidth: number,
  peakHeight: number,
  fill: number,
  dotColor: number,
): void {
  const step = 12;
  const levels = Math.floor(peakHeight / step);

  for (let i = 0; i < levels; i += 1) {
    const t = i / levels;
    const w = Math.max(24, Math.round((baseWidth * (1 - t * 0.82)) / 8) * 8);
    const y = baseY - (i + 1) * step;
    const x = Math.round((centerX - w / 2) / 4) * 4;

    // Outline shell
    g.fillStyle(RETRO_PALETTE.outline, 1);
    g.fillRect(x - 3, y - 3, w + 6, step + 3);
    // Hill body
    g.fillStyle(fill, 1);
    g.fillRect(x, y, w, step);
  }

  // Classic retro pixel texture spots on the hill
  g.fillStyle(dotColor, 1);
  g.fillRect(centerX - 24, baseY - Math.round(peakHeight * 0.52), 8, 12);
  g.fillRect(centerX + 16, baseY - Math.round(peakHeight * 0.35), 8, 12);
  g.fillRect(centerX - 6, baseY - Math.round(peakHeight * 0.72), 8, 10);
}

/**
 * Draws decorative earthy-brown ribbed support pillars beneath raised grassy platforms
 * (strictly background visual, zero collision so movement underneath stays open).
 */
export function drawPlatformSupportPillar(
  scene: Phaser.Scene,
  x: number,
  topY: number,
  pillarWidth: number,
  floorTopY: number,
): void {
  const height = Math.max(0, floorTopY - topY);
  if (height <= 0) return;

  const g = scene.add.graphics();
  g.setDepth(1);

  const left = Math.round(x - pillarWidth / 2);

  // Subtle recessed earth-pillar backdrop
  g.fillStyle(RETRO_PALETTE.outline, 1);
  g.fillRect(left - 3, topY, pillarWidth + 6, height);

  g.fillStyle(RETRO_PALETTE.earthFill, 1);
  g.fillRect(left, topY, pillarWidth, height);

  // Left highlight + right shadow for 16-bit depth
  g.fillStyle(RETRO_PALETTE.earthLight, 1);
  g.fillRect(left, topY, 8, height);
  g.fillStyle(RETRO_PALETTE.earthShadow, 1);
  g.fillRect(left + pillarWidth - 10, topY, 10, height);

  // Classic vertical dashed timber/cliff bark striations (inspired by retro cliff pillars)
  g.fillStyle(RETRO_PALETTE.earthShadow, 0.9);
  for (let px = left + 16; px < left + pillarWidth - 14; px += 18) {
    const offset = ((px - left) / 18) % 2 === 0 ? 6 : 16;
    for (let py = topY + offset; py < floorTopY - 8; py += 26) {
      g.fillRect(px, py, 4, 12);
    }
  }

  // Soft shadow lip directly under grass overhang
  g.fillStyle(RETRO_PALETTE.outline, 0.35);
  g.fillRect(left, topY, pillarWidth, 8);
}

/**
 * Draws a vivid scalloped lime-green grass cap matching a raised platform's exact hitbox.
 */
export function drawGrassyPlatformCap(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const g = scene.add.graphics();
  g.setDepth(4);

  const left = Math.round(x - width / 2);
  const top = Math.round(y - height / 2);

  // Outer pixel outline
  g.fillStyle(RETRO_PALETTE.outline, 1);
  g.fillRect(left - 3, top - 3, width + 6, height + 6);

  // Vivid grass main block
  g.fillStyle(RETRO_PALETTE.grassTop, 1);
  g.fillRect(left, top, width, height);

  // Bright lime top highlight bar
  g.fillStyle(RETRO_PALETTE.grassHighlight, 1);
  g.fillRect(left + 2, top + 2, width - 4, 5);

  // Lower shade strip
  g.fillStyle(RETRO_PALETTE.grassShade, 1);
  g.fillRect(left, top + height - 6, width, 6);

  // Classic scalloped turf teeth hanging just 4px below the grass edge
  const toothWidth = 16;
  const teethCount = Math.floor(width / toothWidth);
  for (let i = 0; i < teethCount; i += 1) {
    const tx = left + i * toothWidth + 2;
    g.fillStyle(RETRO_PALETTE.outline, 1);
    g.fillRect(tx - 2, top + height, toothWidth, 7);
    g.fillStyle(RETRO_PALETTE.grassShade, 1);
    g.fillRect(tx, top + height - 2, toothWidth - 4, 6);
    g.fillStyle(RETRO_PALETTE.grassTop, 1);
    g.fillRect(tx + 2, top + height - 4, toothWidth - 8, 4);
  }
}

/**
 * Draws the tiled retro masonry brick ground with lush grassy top trim.
 */
export function drawRetroGround(
  scene: Phaser.Scene,
  width: number,
  height: number,
  floorHeight: number,
): void {
  const g = scene.add.graphics();
  g.setDepth(4);

  const top = height - floorHeight;
  const grassBand = 16;

  // Brick base
  g.fillStyle(RETRO_PALETTE.brickFill, 1);
  g.fillRect(0, top + grassBand, width, floorHeight - grassBand);

  const brickW = 40;
  const brickH = 26;
  for (let row = 0; row < 2; row += 1) {
    const by = top + grassBand + row * brickH;
    const shift = row % 2 === 0 ? 0 : brickW / 2;
    for (let bx = -shift; bx < width; bx += brickW) {
      // Top-left bevel highlight
      g.fillStyle(RETRO_PALETTE.brickLight, 1);
      g.fillRect(bx + 2, by + 2, brickW - 6, 4);
      g.fillRect(bx + 2, by + 2, 4, brickH - 6);
      // Bottom-right bevel shade
      g.fillStyle(RETRO_PALETTE.brickDark, 1);
      g.fillRect(bx + 2, by + brickH - 5, brickW - 4, 4);
      g.fillRect(bx + brickW - 5, by + 2, 4, brickH - 4);
      // Crisp dark mortar lines
      g.fillStyle(RETRO_PALETTE.outline, 1);
      g.fillRect(bx, by, brickW, 2);
      g.fillRect(bx, by, 2, brickH);
    }
  }

  // Lush top grass strip
  g.fillStyle(RETRO_PALETTE.outline, 1);
  g.fillRect(0, top - 3, width, grassBand + 6);
  g.fillStyle(RETRO_PALETTE.grassTop, 1);
  g.fillRect(0, top, width, grassBand);
  g.fillStyle(RETRO_PALETTE.grassHighlight, 1);
  g.fillRect(0, top + 2, width, 4);
  g.fillStyle(RETRO_PALETTE.grassShade, 1);
  g.fillRect(0, top + grassBand - 4, width, 4);
}

/**
 * Draws classic beveled brick side walls framing the arena.
 */
export function drawRetroSideWall(
  scene: Phaser.Scene,
  x: number,
  width: number,
  height: number,
): void {
  const g = scene.add.graphics();
  g.setDepth(4);

  const left = Math.round(x - width / 2);
  g.fillStyle(RETRO_PALETTE.outline, 1);
  g.fillRect(left, 0, width, height);

  const blockH = 32;
  for (let y = 0; y < height; y += blockH) {
    g.fillStyle(RETRO_PALETTE.brickFill, 1);
    g.fillRect(left + 2, y + 2, width - 4, blockH - 4);
    g.fillStyle(RETRO_PALETTE.brickLight, 1);
    g.fillRect(left + 2, y + 2, width - 6, 3);
    g.fillRect(left + 2, y + 2, 3, blockH - 6);
    g.fillStyle(RETRO_PALETTE.brickDark, 1);
    g.fillRect(left + 2, y + blockH - 5, width - 4, 3);
  }
}
