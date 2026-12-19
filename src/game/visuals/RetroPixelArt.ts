import Phaser from 'phaser';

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

const PLAYER_COLORS: PaletteMap = {
  K: '#141824', // crisp black pixel outline
  C: '#1ca8f5', // vibrant cobalt/cyan cap & tunic
  L: '#6be6ff', // bright cyan highlight
  D: '#0f5c99', // deep blue shade
  S: '#ffd0a6', // warm skin tone
  P: '#e09e70', // skin shade
  W: '#ffffff', // crisp white gloves / headband stripe
  G: '#ffd83d', // gold buckle / emblem
  B: '#2b3a67', // navy pants / boots trim
  R: '#ff4f4f', // bright red scarf accent
};

const ENEMY_COLORS: PaletteMap = {
  K: '#141824', // crisp black pixel outline
  C: '#e63939', // fierce crimson rival armor
  L: '#ff7a59', // bright orange-red highlight
  D: '#8a1924', // deep maroon shade
  S: '#352a45', // dark visor mask
  P: '#ffd83d', // glowing golden eyes / horns
  W: '#fff4c2', // specular glint
  G: '#ffb020', // gold shoulder/belt trim
  B: '#241c33', // dark iron boots / greaves
  R: '#ff922b', // flame cape accent
};

// 16 x 22 pixel hero frames (BOLT)
const PLAYER_IDLE_GRID = [
  '....KKKKKKKK....',
  '...KLLLLLLLLK...',
  '..KLCCCCCCCCLK..',
  '..KWWWWWWWWWWK..',
  '..KCSSSSSSSSCK..',
  '.KKSSKSSSSKSSKK.',
  '..KSSKSSSSKSSK..',
  '..KSSSPPPPSSSK..',
  '...KRRRRRRRRK...',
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
];

const PLAYER_RUN1_GRID = [
  '....KKKKKKKK....',
  '...KLLLLLLLLK...',
  '..KLCCCCCCCCLK..',
  '..KWWWWWWWWWWK..',
  '..KCSSSSSSSSCK..',
  '.KKSSKSSSSKSSKK.',
  '..KSSKSSSSKSSK..',
  '..KSSSPPPPSSSK..',
  '..KRRRRRRRRRK...',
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
];

const PLAYER_RUN2_GRID = [
  '................',
  '....KKKKKKKK....',
  '...KLLLLLLLLK...',
  '..KLCCCCCCCCLK..',
  '..KWWWWWWWWWWK..',
  '..KCSSSSSSSSCK..',
  '.KKSSKSSSSKSSKK.',
  '..KSSKSSSSKSSK..',
  '..KSSSPPPPSSSK..',
  '...KRRRRRRRRK...',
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
];

const PLAYER_JUMP_GRID = [
  '....KKKKKKKK..KK',
  '...KLLLLLLLLKKWK',
  '..KLCCCCCCCCLKWK',
  '..KWWWWWWWWWWKCK',
  '..KCSSSSSSSSCCK.',
  '.KKSSKSSSSKSSK..',
  '..KSSKSSSSKSSK..',
  '..KSSSPPPPSSSK..',
  '..KRRRRRRRRRK...',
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
];

const PLAYER_SHOOT_GRID = [
  '....KKKKKKKK....',
  '...KLLLLLLLLK...',
  '..KLCCCCCCCCLK..',
  '..KWWWWWWWWWWK..',
  '..KCSSSSSSSSCK..',
  '.KKSSKSSSSKSSKK.',
  '..KSSKSSSSKSSK..',
  '..KSSSPPPPSSSK..',
  '...KRRRRRRRRK...',
  '..KCCCGGGGCCCKKK',
  '.KWLCCCCCCCCLLWK',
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
];

const PLAYER_HIT_GRID = [
  '...KKKKKKKK.....',
  '..KWWWWWWWWK....',
  '.KWLLLLLLLLWK...',
  '.KWCCCCCCCCWK...',
  '.KWSSSSSSSSWK...',
  '..KSSWSSSSWSK...',
  '..KSSSPPPPSSK...',
  '...KRRRRRRRK....',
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
  '................',
];

// 16 x 22 pixel rival frames (VEX)
const ENEMY_IDLE_GRID = [
  '..KK........KK..',
  '..KPK..KK..KPK..',
  '..KGPKKKKKKPGK..',
  '...KCCCCCCCCK...',
  '..KLCCCCCCCCLK..',
  '..KCSSSSSSSSCK..',
  '..KSSPPSSPPSSK..',
  '..KSSWPSSWPSSK..',
  '..KDDDDDDDDDDK..',
  '.KRRKGGGGGGKRRK.',
  '.KRKCCCCCCCCKRK.',
  '.KKGCCCCCCCCGKK.',
  '..KGGCCCCCCGGK..',
  '..KK.KCCCCK.KK..',
  '....KBBBBBBK....',
  '...KBBBKBBBBK...',
  '...KBBBK.KBBK...',
  '...KBBBK.KBBK...',
  '..KCCCCK.KCCCK..',
  '..KDDDDK.KDDDK..',
  '..KKKKKK.KKKKK..',
  '................',
];

const ENEMY_RUN1_GRID = [
  '..KK........KK..',
  '..KPK..KK..KPK..',
  '..KGPKKKKKKPGK..',
  '...KCCCCCCCCK...',
  '..KLCCCCCCCCLK..',
  '..KCSSSSSSSSCK..',
  '..KSSPPSSPPSSK..',
  '..KSSWPSSWPSSK..',
  '..KDDDDDDDDDDK..',
  '.KRRKGGGGGGKK...',
  '.KGGCCCCCCCCGGK.',
  '..KKKCCCCCCKGGK.',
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
];

const ENEMY_RUN2_GRID = [
  '................',
  '..KK........KK..',
  '..KPK..KK..KPK..',
  '..KGPKKKKKKPGK..',
  '...KCCCCCCCCK...',
  '..KLCCCCCCCCLK..',
  '..KCSSSSSSSSCK..',
  '..KSSPPSSPPSSK..',
  '..KSSWPSSWPSSK..',
  '..KDDDDDDDDDDK..',
  '..KRRGGGGGGKGGK.',
  '..KGGCCCCCCKGGK.',
  '..KKKCCCCCCKKK..',
  '....KBBBBBBK....',
  '....KBBKBBBK....',
  '...KBBK.KBBK....',
  '...KCCK.KCCK....',
  '...KDDK.KDDK....',
  '...KKKK.KKKK....',
  '................',
  '................',
  '................',
];

const ENEMY_JUMP_GRID = [
  '..KK........KK..',
  '..KPK..KK..KPK..',
  '..KGPKKKKKKPGK..',
  '...KCCCCCCCCK...',
  '..KLCCCCCCCCLK..',
  '..KCSSSSSSSSCK..',
  '..KSSPPSSPPSSK..',
  '..KSSWPSSWPSSK..',
  '..KDDDDDDDDDDK..',
  '.KGGKGGGGGGKGGK.',
  '.KGGCCCCCCCCGGK.',
  '..KKKCCCCCCKKK..',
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
];

const ENEMY_SHOOT_GRID = [
  '..KK........KK..',
  '..KPK..KK..KPK..',
  '..KGPKKKKKKPGK..',
  '...KCCCCCCCCK...',
  '..KLCCCCCCCCLK..',
  '..KCSSSSSSSSCK..',
  '..KSSPPSSPPSSK..',
  '..KSSWPSSWPSSK..',
  '..KDDDDDDDDDDK..',
  '.KRRKGGGGGGCKKK.',
  '.KRKCCCCCCCCPPWK',
  '.KKGCCCCCCCCGGWK',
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
];

const ENEMY_HIT_GRID = [
  '..KK........KK..',
  '..KWK..KK..KWK..',
  '..KWWKKKKKKWWK..',
  '...KWWWWWWWWK...',
  '..KWCCCCCCCCWK..',
  '..KSSWWSSWWSSK..',
  '..KDDDDDDDDDDK..',
  '.KWWKGGGGGGKWWK.',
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
  '................',
  '................',
];

// 10x10 spinning pixel plasma/fireballs
const PROJ_PLAYER_1 = [
  '...KKKK...',
  '.KKLLLLKK.',
  '.KLWWWWLK.',
  'KLWWCCWWLK',
  'KWWCCCCWWK',
  'KWWCCCCWWK',
  'KLWWCCWWLK',
  '.KLWWWWLK.',
  '.KKLLLLKK.',
  '...KKKK...',
];

const PROJ_PLAYER_2 = [
  '..KK..KK..',
  '.KLLKKLLK.',
  'KLWWWWWWLK',
  'KWWCWWCWWK',
  '.KWCCCCWK.',
  '.KWCCCCWK.',
  'KWWCWWCWWK',
  'KLWWWWWWLK',
  '.KLLKKLLK.',
  '..KK..KK..',
];

const PROJ_ENEMY_1 = [
  '...KKKK...',
  '.KKRRRRKK.',
  '.KRGGGGKR.',
  'KRGWWWWGRK',
  'KRGWWWWGRK',
  'KRGGGGGGKK',
  'KCRGGGGCRK',
  '.KCRRRRKK.',
  '.KKCCCCKK.',
  '...KKKK...',
];

const PROJ_ENEMY_2 = [
  '..KK..KK..',
  '.KRRKKRRK.',
  'KRGGGGGGKR',
  'KGGWWWWGGK',
  '.KGWWWWGK.',
  '.KGGCCGGK.',
  'KRGGGGGGKR',
  'KCRRRRRRCK',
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
): void {
  if (scene.textures.exists(key)) {
    return;
  }
  const rows = grid.length;
  const cols = grid[0]?.length ?? 1;
  const canvasTex = scene.textures.createCanvas(
    key,
    cols * pixelScale,
    rows * pixelScale,
  );
  if (!canvasTex) {
    return;
  }
  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;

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
 * Generates all crisp 8-bit/16-bit procedural pixel sprites, projectiles,
 * clouds, and particle textures once per Phaser game instance.
 */
export function ensureRetroTextures(scene: Phaser.Scene): void {
  const fighterScale = 4; // 16x22 -> 64x88 crisp retro sprites

  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerIdle, PLAYER_IDLE_GRID, PLAYER_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerRun1, PLAYER_RUN1_GRID, PLAYER_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerRun2, PLAYER_RUN2_GRID, PLAYER_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerJump, PLAYER_JUMP_GRID, PLAYER_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerShoot, PLAYER_SHOOT_GRID, PLAYER_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.playerHit, PLAYER_HIT_GRID, PLAYER_COLORS, fighterScale);

  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyIdle, ENEMY_IDLE_GRID, ENEMY_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyRun1, ENEMY_RUN1_GRID, ENEMY_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyRun2, ENEMY_RUN2_GRID, ENEMY_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyJump, ENEMY_JUMP_GRID, ENEMY_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyShoot, ENEMY_SHOOT_GRID, ENEMY_COLORS, fighterScale);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.enemyHit, ENEMY_HIT_GRID, ENEMY_COLORS, fighterScale);

  paintGridTexture(scene, RETRO_TEXTURE_KEYS.projPlayer1, PROJ_PLAYER_1, PLAYER_COLORS, 2);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.projPlayer2, PROJ_PLAYER_2, PLAYER_COLORS, 2);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.projEnemy1, PROJ_ENEMY_1, ENEMY_COLORS, 2);
  paintGridTexture(scene, RETRO_TEXTURE_KEYS.projEnemy2, PROJ_ENEMY_2, ENEMY_COLORS, 2);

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
