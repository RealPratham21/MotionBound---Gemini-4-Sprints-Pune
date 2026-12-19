import type { GameConfig } from './types';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  arena: {
    width: 1280,
    height: 720,
    floorHeight: 68,
    wallThickness: 24,
    platforms: [
      { x: 260, y: 505, width: 240, height: 24 },
      { x: 1020, y: 505, width: 240, height: 24 },
      { x: 640, y: 385, width: 280, height: 24 },
    ],
  },
  fighter: {
    width: 48,
    height: 76,
    maxHp: 100,
    moveSpeed: 340,
    jumpSpeed: 640,
    gravity: 1450,
    playerSpawn: { x: 220, y: 580 },
    enemySpawn: { x: 1060, y: 580 },
  },
  combat: {
    playerStartingAmmo: 20,
    enemyStartingAmmo: 20,
    projectileDamage: 10,
    projectileSpeed: 760,
    projectileRadius: 8,
    projectileLifetimeMs: 2200,
    playerShotCooldownMs: 350,
    enemyShotCooldownMs: 650,
    shieldMaxEnergy: 100,
    shieldDrainPerSecond: 38,
    shieldRechargePerSecond: 24,
    shieldRechargeDelayMs: 600,
    shieldMinReengageEnergy: 20,
    shieldBlockEnergyCost: 14,
    matchDurationSeconds: 90,
  },
};
