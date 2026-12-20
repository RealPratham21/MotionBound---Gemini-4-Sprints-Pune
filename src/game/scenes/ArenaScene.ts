import Phaser from 'phaser';
import { CpuController } from '../ai/CpuController';
import type {
  CpuDifficulty,
  CpuPerception,
  CpuStrategyProfile,
} from '../ai/types';
import { RetroSfx } from '../audio/RetroSfx';
import type { CombatTelemetryEvent } from '../banter/types';
import { DEFAULT_GAME_CONFIG } from '../config';
import { GestureInput } from '../input/GestureInput';
import { KeyboardMouseInput } from '../input/KeyboardMouseInput';
import { SwitchableInput } from '../input/SwitchableInput';
import {
  applyProjectileHit,
  createMatchState,
  createNeutralInput,
  resetMatchState,
  startMatch,
  stepMatchTimers,
  toMatchSnapshot,
  tryConsumeShot,
} from '../rules';
import type {
  FighterId,
  GameConfig,
  InputSourceMode,
  MatchPhase,
  MatchSnapshot,
  MatchState,
  PlayerInput,
} from '../types';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_RIVAL_PROFILE,
  type FighterProfile,
  type RivalFighterProfile,
} from '../forge/types';
import {
  buildFighterTextures,
  drawGrassyPlatformCap,
  drawPlatformSupportPillar,
  drawRetroGround,
  drawRetroOverworldBackdrop,
  drawRetroSideWall,
  ensureRetroTextures,
  hexToNumber,
  RETRO_TEXTURE_KEYS,
} from '../visuals/RetroPixelArt';

interface FighterEntity {
  id: FighterId;
  sprite: Phaser.GameObjects.Sprite;
  body: Phaser.Physics.Arcade.Body;
  shadow: Phaser.GameObjects.Ellipse;
  shieldRing: Phaser.GameObjects.Arc;
  aimLine: Phaser.GameObjects.Graphics;
  hitFlashMs: number;
  shootPoseMs: number;
  animTimerMs: number;
  runFrame: 0 | 1;
  wasGrounded: boolean;
}

interface ProjectileEntity {
  owner: FighterId;
  sprite: Phaser.GameObjects.Sprite;
  body: Phaser.Physics.Arcade.Body;
  remainingLifetimeMs: number;
  animTimerMs: number;
  trailTimerMs: number;
  frameToggle: boolean;
}

interface PixelParticle {
  sprite: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  gravity: number;
  lifeMs: number;
  maxLifeMs: number;
}

interface DriftingCloud {
  sprite: Phaser.GameObjects.Image;
  speedPxPerSec: number;
}

export interface ArenaSceneCallbacks {
  onSnapshot: (snapshot: MatchSnapshot) => void;
  onCombatEvent?: (event: CombatTelemetryEvent) => void;
  gestureInput?: GestureInput;
  sfx?: RetroSfx;
  initialInputMode?: InputSourceMode;
  initialCpuDifficulty?: CpuDifficulty;
}

/**
 * Fixed 2D side-view retro 16-bit arena scene.
 * Bright overworld visual styling with procedural pixel sprites, hit sparks,
 * chiptune SFX, decoupled combat rules, MediaPipe gestures, and local CPU rival.
 */
export class ArenaScene extends Phaser.Scene {
  private readonly configData: GameConfig;
  private readonly callbacks: ArenaSceneCallbacks;
  private readonly sfx: RetroSfx;

  private matchState: MatchState;
  private prevMatchPhase: MatchPhase = 'ready';
  private playerInput!: SwitchableInput;
  private cpuController: CpuController;
  private activeInputMode: InputSourceMode;
  private playerEntity!: FighterEntity;
  private enemyEntity!: FighterEntity;
  private platforms!: Phaser.Physics.Arcade.StaticGroup;
  private projectiles: ProjectileEntity[] = [];
  private particles: PixelParticle[] = [];
  private clouds: DriftingCloud[] = [];
  private crosshair!: Phaser.GameObjects.Container;
  private feedbackTexts: Array<{
    text: Phaser.GameObjects.Text;
    lifeMs: number;
  }> = [];

  private lastSnapshotKey = '';
  private handleHotkeyDown?: (event: KeyboardEvent) => void;
  private playerProfile: FighterProfile = DEFAULT_PLAYER_PROFILE;
  private rivalProfile: RivalFighterProfile = DEFAULT_RIVAL_PROFILE;
  private playerShieldColor = hexToNumber(
    DEFAULT_PLAYER_PROFILE.palette.shieldColor,
    0x5ce1ff,
  );
  private enemyShieldColor = hexToNumber(
    DEFAULT_RIVAL_PROFILE.palette.shieldColor,
    0xffb020,
  );
  private playerSparkColor = hexToNumber(
    DEFAULT_PLAYER_PROFILE.palette.projectileGlow,
    0x6be6ff,
  );
  private enemySparkColor = hexToNumber(
    DEFAULT_RIVAL_PROFILE.palette.projectileGlow,
    0xffb020,
  );

  constructor(
    callbacks: ArenaSceneCallbacks,
    config: GameConfig = DEFAULT_GAME_CONFIG,
  ) {
    super('ArenaScene');
    this.callbacks = callbacks;
    this.configData = config;
    this.sfx = callbacks.sfx ?? new RetroSfx();
    this.matchState = createMatchState(config, 'ready');
    this.activeInputMode = callbacks.initialInputMode ?? 'keyboard-mouse';
    this.cpuController = new CpuController({
      difficulty: callbacks.initialCpuDifficulty ?? 'normal',
    });
  }

  create(): void {
    const { width, height, floorHeight, wallThickness, platforms } =
      this.configData.arena;
    const floorTopY = height - floorHeight;

    this.physics.world.setBounds(0, 0, width, height);
    this.cameras.main.setBackgroundColor('#6f8cff');

    ensureRetroTextures(this, this.playerProfile, this.rivalProfile);
    drawRetroOverworldBackdrop(this, width, height, floorHeight);
    this.spawnRetroClouds();

    this.platforms = this.physics.add.staticGroup();

    // Decorative background cliff/timber pillars beneath raised platforms (zero collision)
    for (const plat of platforms) {
      const pillarWidth = Math.min(plat.width - 56, 136);
      drawPlatformSupportPillar(
        this,
        plat.x,
        plat.y + plat.height / 2,
        pillarWidth,
        floorTopY,
      );
    }

    // Visual ground & side walls
    drawRetroGround(this, width, height, floorHeight);
    drawRetroSideWall(this, wallThickness / 2, wallThickness, height);
    drawRetroSideWall(this, width - wallThickness / 2, wallThickness, height);

    // Static physics colliders (exact match to config dimensions)
    this.addStaticCollider(width / 2, height - floorHeight / 2, width, floorHeight);
    this.addStaticCollider(wallThickness / 2, height / 2, wallThickness, height);
    this.addStaticCollider(width - wallThickness / 2, height / 2, wallThickness, height);

    for (const plat of platforms) {
      drawGrassyPlatformCap(this, plat.x, plat.y, plat.width, plat.height);
      this.addStaticCollider(plat.x, plat.y, plat.width, plat.height);
    }

    // Create animated pixel fighters
    this.playerEntity = this.createFighterEntity(
      'player',
      this.configData.fighter.playerSpawn.x,
      this.configData.fighter.playerSpawn.y,
      RETRO_TEXTURE_KEYS.playerIdle,
      this.playerShieldColor,
    );
    this.enemyEntity = this.createFighterEntity(
      'enemy',
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
      RETRO_TEXTURE_KEYS.enemyIdle,
      this.enemyShieldColor,
    );
    this.enemyEntity.sprite.setFlipX(true);

    // Fighter vs static platforms/walls
    this.physics.add.collider(this.playerEntity.sprite, this.platforms);
    this.physics.add.collider(this.enemyEntity.sprite, this.platforms);

    // Crosshair in arena coordinates
    this.crosshair = this.createCrosshair();

    // Input adapters
    const keyboardInput = new KeyboardMouseInput(
      this.game.canvas,
      (clientX, clientY) => this.mapClientToArena(clientX, clientY),
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y - 20,
    );
    const gestureInput =
      this.callbacks.gestureInput ??
      new GestureInput({
        initialAimX: this.configData.fighter.enemySpawn.x,
        initialAimY: this.configData.fighter.enemySpawn.y - 20,
      });
    this.playerInput = new SwitchableInput(
      keyboardInput,
      gestureInput,
      this.activeInputMode,
    );
    this.cpuController.reset();

    // Quick restart hotkey
    this.handleHotkeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.code === 'KeyR' && !event.repeat) {
        if (this.matchState.phase !== 'ready') {
          this.restartMatch();
        }
      }
    };
    window.addEventListener('keydown', this.handleHotkeyDown);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanup();
    });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.cleanup();
    });

    this.emitSnapshot(true);
  }

  update(_time: number, rawDeltaMs: number): void {
    const dtMs = Math.min(rawDeltaMs, 50);

    this.updateClouds(dtMs);

    const playerIn = this.playerInput.sample(dtMs);
    let enemyIn: PlayerInput = createNeutralInput(
      this.playerEntity.sprite.x,
      this.playerEntity.sprite.y,
    );

    this.updateCrosshair(playerIn.aimX, playerIn.aimY);

    if (this.matchState.phase === 'playing') {
      const perception = this.buildCpuPerception();
      enemyIn = this.cpuController.update(perception, dtMs);

      const wasPlayerShieldLocked = this.matchState.player.shieldDepletedLock;
      const wasEnemyShieldLocked = this.matchState.enemy.shieldDepletedLock;
      stepMatchTimers(
        this.matchState,
        dtMs,
        playerIn.shield,
        enemyIn.shield,
        this.configData,
      );
      if (!wasPlayerShieldLocked && this.matchState.player.shieldDepletedLock) {
        this.sfx.playShieldBreak();
        this.cameras.main.shake(120, 0.005);
        this.spawnPixelBurst(
          this.playerEntity.sprite.x,
          this.playerEntity.sprite.y,
          this.playerShieldColor,
          14,
        );
        this.emitCombatEvent({ type: 'player_shield_break' });
      }
      if (!wasEnemyShieldLocked && this.matchState.enemy.shieldDepletedLock) {
        this.sfx.playShieldBreak();
        this.spawnPixelBurst(
          this.enemyEntity.sprite.x,
          this.enemyEntity.sprite.y,
          this.enemyShieldColor,
          14,
        );
      }

      this.applyFighterInput(this.playerEntity, playerIn);
      this.applyFighterInput(this.enemyEntity, enemyIn);
    } else {
      this.playerEntity.body.setVelocityX(0);
      this.enemyEntity.body.setVelocityX(0);
    }

    this.handlePhaseTransitionFx();

    this.updateFighterVisuals(this.playerEntity, playerIn, dtMs);
    this.updateFighterVisuals(this.enemyEntity, enemyIn, dtMs);
    this.updateProjectiles(dtMs);
    this.updateParticles(dtMs);
    this.updateFeedbackTexts(dtMs);
    this.emitSnapshot(false);
  }

  start(): void {
    this.sfx.unlock();
    this.sfx.playStart();
    startMatch(this.matchState);
    this.prevMatchPhase = this.matchState.phase;
    this.playerInput.reset();
    this.cpuController.reset();
    this.emitCombatEvent({ type: 'match_started' });
    this.emitSnapshot(true);
  }

  setInputMode(mode: InputSourceMode): void {
    this.activeInputMode = mode;
    if (this.playerInput) {
      this.playerInput.setMode(mode);
    }
    this.emitSnapshot(true);
  }

  setCpuDifficulty(difficulty: CpuDifficulty): void {
    this.cpuController.setDifficulty(difficulty);
    this.emitSnapshot(true);
  }

  setCpuStrategyProfile(profile: Partial<CpuStrategyProfile>): void {
    this.cpuController.setStrategyProfile(profile);
    this.emitSnapshot(true);
  }

  setFighterProfiles(
    player: FighterProfile,
    rival: RivalFighterProfile,
  ): void {
    this.playerProfile = player;
    this.rivalProfile = rival;
    this.playerShieldColor = hexToNumber(player.palette.shieldColor, 0x5ce1ff);
    this.enemyShieldColor = hexToNumber(rival.palette.shieldColor, 0xffb020);
    this.playerSparkColor = hexToNumber(player.palette.projectileGlow, 0x6be6ff);
    this.enemySparkColor = hexToNumber(rival.palette.projectileGlow, 0xffb020);

    if (this.textures) {
      buildFighterTextures(this, 'player', player, true);
      buildFighterTextures(this, 'enemy', rival, true);
    }

    if (this.playerEntity) {
      this.playerEntity.shieldRing.setFillStyle(this.playerShieldColor, 0.22);
      this.playerEntity.shieldRing.setStrokeStyle(4, this.playerShieldColor, 0.95);
      this.playerEntity.sprite.setTexture(this.playerEntity.sprite.texture.key);
    }
    if (this.enemyEntity) {
      this.enemyEntity.shieldRing.setFillStyle(this.enemyShieldColor, 0.22);
      this.enemyEntity.shieldRing.setStrokeStyle(4, this.enemyShieldColor, 0.95);
      this.enemyEntity.sprite.setTexture(this.enemyEntity.sprite.texture.key);
    }

    this.cpuController.setStrategyProfile(rival.strategyProfile);
    this.emitSnapshot(true);
  }

  returnToReady(): void {
    this.clearProjectiles();
    this.clearParticles();
    this.clearFeedbackTexts();

    this.matchState = resetMatchState(this.configData, false);
    this.prevMatchPhase = this.matchState.phase;
    this.playerInput?.reset();
    this.cpuController.reset();

    if (this.playerEntity) {
      this.resetFighterEntity(
        this.playerEntity,
        this.configData.fighter.playerSpawn.x,
        this.configData.fighter.playerSpawn.y,
        false,
      );
    }
    if (this.enemyEntity) {
      this.resetFighterEntity(
        this.enemyEntity,
        this.configData.fighter.enemySpawn.x,
        this.configData.fighter.enemySpawn.y,
        true,
      );
    }

    this.emitSnapshot(true);
  }

  restartMatch(): void {
    this.sfx.unlock();
    this.sfx.playStart();
    this.clearProjectiles();
    this.clearParticles();
    this.clearFeedbackTexts();

    this.matchState = resetMatchState(this.configData, true);
    this.prevMatchPhase = this.matchState.phase;
    this.playerInput.reset();
    this.cpuController.reset();

    this.resetFighterEntity(
      this.playerEntity,
      this.configData.fighter.playerSpawn.x,
      this.configData.fighter.playerSpawn.y,
      false,
    );
    this.resetFighterEntity(
      this.enemyEntity,
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
      true,
    );

    this.emitCombatEvent({ type: 'match_started' });
    this.emitSnapshot(true);
  }

  private handlePhaseTransitionFx(): void {
    const phase = this.matchState.phase;
    if (phase === this.prevMatchPhase) {
      return;
    }
    this.prevMatchPhase = phase;

    if (phase === 'victory') {
      this.sfx.playVictory();
      this.cameras.main.shake(180, 0.008);
      this.spawnPixelBurst(
        this.enemyEntity.sprite.x,
        this.enemyEntity.sprite.y,
        0xffd83d,
        24,
      );
      this.spawnPixelBurst(
        this.enemyEntity.sprite.x,
        this.enemyEntity.sprite.y,
        0xff5c4d,
        18,
      );
    } else if (phase === 'defeat') {
      this.sfx.playDefeat();
      this.cameras.main.shake(180, 0.008);
      this.spawnPixelBurst(
        this.playerEntity.sprite.x,
        this.playerEntity.sprite.y,
        0x5ce1ff,
        22,
      );
    } else if (phase === 'draw') {
      this.sfx.playDraw();
    }
  }

  private buildCpuPerception(): CpuPerception {
    const enemyState = this.matchState.enemy;
    const playerState = this.matchState.player;
    const enemyBody = this.enemyEntity.body;
    const playerBody = this.playerEntity.body;

    const incomingProjectiles = [];
    for (const proj of this.projectiles) {
      if (proj.owner === 'player' && proj.sprite.active) {
        incomingProjectiles.push({
          x: proj.sprite.x,
          y: proj.sprite.y,
          vx: proj.body.velocity.x,
          vy: proj.body.velocity.y,
        });
      }
    }

    return {
      self: {
        x: this.enemyEntity.sprite.x,
        y: this.enemyEntity.sprite.y,
        vx: enemyBody.velocity.x,
        vy: enemyBody.velocity.y,
        grounded: enemyBody.blocked.down || enemyBody.touching.down,
        hp: enemyState.hp,
        maxHp: enemyState.maxHp,
        ammo: enemyState.ammo,
        shieldEnergy: enemyState.shieldEnergy,
        shieldLocked: enemyState.shieldDepletedLock,
        shieldActive: enemyState.shieldActive,
        shotCooldownRemainingMs: enemyState.shotCooldownRemainingMs,
      },
      player: {
        x: this.playerEntity.sprite.x,
        y: this.playerEntity.sprite.y,
        vx: playerBody.velocity.x,
        vy: playerBody.velocity.y,
        hp: playerState.hp,
        maxHp: playerState.maxHp,
        shieldActive: playerState.shieldActive,
      },
      incomingProjectiles,
      arenaWidth: this.configData.arena.width,
      arenaHeight: this.configData.arena.height,
      wallThickness: this.configData.arena.wallThickness,
      platforms: this.configData.arena.platforms,
    };
  }

  private spawnRetroClouds(): void {
    const configs = [
      { key: RETRO_TEXTURE_KEYS.cloudLarge, x: 210, y: 112, speed: 12 },
      { key: RETRO_TEXTURE_KEYS.cloudSmall, x: 540, y: 172, speed: 17 },
      { key: RETRO_TEXTURE_KEYS.cloudLarge, x: 920, y: 98, speed: 10 },
      { key: RETRO_TEXTURE_KEYS.cloudSmall, x: 1160, y: 215, speed: 15 },
    ];
    for (const c of configs) {
      const sprite = this.add.image(c.x, c.y, c.key);
      sprite.setDepth(1);
      sprite.setAlpha(0.95);
      this.clouds.push({ sprite, speedPxPerSec: c.speed });
    }
  }

  private updateClouds(dtMs: number): void {
    const width = this.configData.arena.width;
    const dtSec = dtMs / 1000;
    for (const cloud of this.clouds) {
      cloud.sprite.x += cloud.speedPxPerSec * dtSec;
      if (cloud.sprite.x - cloud.sprite.width / 2 > width + 40) {
        cloud.sprite.x = -cloud.sprite.width / 2 - 40;
      }
    }
  }

  private addStaticCollider(
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const rect = this.add.rectangle(x, y, width, height, 0x000000, 0);
    this.physics.add.existing(rect, true);
    this.platforms.add(rect);
  }

  private createFighterEntity(
    id: FighterId,
    x: number,
    y: number,
    textureKey: string,
    shieldColor: number,
  ): FighterEntity {
    const { width, height, gravity } = this.configData.fighter;
    const sprite = this.add.sprite(x, y, textureKey);
    sprite.setDepth(10);
    this.physics.add.existing(sprite);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setSize(width, height);
    body.setOffset(
      Math.round((sprite.width - width) / 2),
      Math.round(sprite.height - height - 4),
    );
    body.setCollideWorldBounds(true);
    body.setGravityY(gravity);
    body.setMaxVelocity(520, 1100);

    const shadow = this.add.ellipse(x, y + height / 2, 44, 10, 0x141824, 0.32);
    shadow.setDepth(6);

    const shieldRing = this.add.circle(x, y, 52, shieldColor, 0.22);
    shieldRing.setStrokeStyle(4, shieldColor, 0.95);
    shieldRing.setDepth(12);
    shieldRing.setVisible(false);

    const aimLine = this.add.graphics();
    aimLine.setDepth(9);

    return {
      id,
      sprite,
      body,
      shadow,
      shieldRing,
      aimLine,
      hitFlashMs: 0,
      shootPoseMs: 0,
      animTimerMs: 0,
      runFrame: 0,
      wasGrounded: true,
    };
  }

  private resetFighterEntity(
    entity: FighterEntity,
    x: number,
    y: number,
    flipX: boolean,
  ): void {
    entity.sprite.setPosition(x, y);
    entity.sprite.clearTint();
    entity.sprite.setFlipX(flipX);
    entity.sprite.setTexture(
      entity.id === 'player'
        ? RETRO_TEXTURE_KEYS.playerIdle
        : RETRO_TEXTURE_KEYS.enemyIdle,
    );
    entity.body.setVelocity(0, 0);
    entity.body.reset(x, y);
    entity.hitFlashMs = 0;
    entity.shootPoseMs = 0;
    entity.animTimerMs = 0;
    entity.runFrame = 0;
    entity.wasGrounded = true;
    entity.shieldRing.setVisible(false);
    entity.aimLine.clear();
  }

  private createCrosshair(): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    // Crisp dark pixel halo so reticle pops cleanly over bright sky & clouds
    g.lineStyle(5, 0x141824, 0.95);
    g.strokeCircle(0, 0, 13);
    g.lineBetween(-20, 0, -6, 0);
    g.lineBetween(6, 0, 20, 0);
    g.lineBetween(0, -20, 0, -6);
    g.lineBetween(0, 6, 0, 20);

    // Bright gold/white arcade crosshair core
    g.lineStyle(2, 0xffd83d, 1);
    g.strokeCircle(0, 0, 13);
    g.lineBetween(-19, 0, -7, 0);
    g.lineBetween(7, 0, 19, 0);
    g.lineBetween(0, -19, 0, -7);
    g.lineBetween(0, 7, 0, 19);
    g.fillStyle(0xffffff, 1);
    g.fillRect(-2, -2, 4, 4);

    const container = this.add.container(
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
      [g],
    );
    container.setDepth(24);
    return container;
  }

  private mapClientToArena(
    clientX: number,
    clientY: number,
  ): { x: number; y: number } | null {
    const rect = this.game.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }

    const normalizedX = (clientX - rect.left) / rect.width;
    const normalizedY = (clientY - rect.top) / rect.height;

    const clampedX = Math.max(0, Math.min(1, normalizedX));
    const clampedY = Math.max(0, Math.min(1, normalizedY));

    return {
      x: clampedX * this.configData.arena.width,
      y: clampedY * this.configData.arena.height,
    };
  }

  private updateCrosshair(aimX: number, aimY: number): void {
    this.crosshair.setPosition(aimX, aimY);
  }

  private applyFighterInput(entity: FighterEntity, input: PlayerInput): void {
    const state =
      entity.id === 'player' ? this.matchState.player : this.matchState.enemy;

    const moveSpeed = state.shieldActive
      ? this.configData.fighter.moveSpeed * 0.6
      : this.configData.fighter.moveSpeed;
    const clampedMove = Math.max(-1, Math.min(1, input.move));
    entity.body.setVelocityX(clampedMove * moveSpeed);

    const isGrounded = entity.body.blocked.down || entity.body.touching.down;
    if (input.jump && isGrounded) {
      entity.body.setVelocityY(-this.configData.fighter.jumpSpeed);
      this.spawnPixelBurst(
        entity.sprite.x,
        entity.sprite.y + this.configData.fighter.height / 2 - 4,
        0xf0f6ff,
        5,
      );
      if (entity.id === 'player') {
        this.sfx.playJump();
        this.emitCombatEvent({ type: 'player_jump' });
      }
    }

    if (input.shoot && tryConsumeShot(this.matchState, entity.id, this.configData)) {
      entity.shootPoseMs = 150;
      const originX = entity.sprite.x;
      const originY = entity.sprite.y - 6;
      this.spawnProjectile(entity.id, originX, originY, input.aimX, input.aimY);
      if (entity.id === 'player') {
        this.sfx.playPlayerShoot();
        this.emitCombatEvent({ type: 'player_shot_fired' });
        if (state.ammo <= 0) {
          this.emitCombatEvent({ type: 'player_out_of_ammo' });
        }
      } else {
        this.sfx.playEnemyShoot();
        this.emitCombatEvent({ type: 'enemy_shot_fired' });
      }
    } else if (input.shoot && entity.id === 'player') {
      if (state.shieldActive) {
        this.spawnFloatingText(
          entity.sprite.x,
          entity.sprite.y - 54,
          'SHIELD UP',
          '#7cf0ff',
        );
      } else if (state.ammo <= 0) {
        this.sfx.playNoAmmo();
        this.emitCombatEvent({ type: 'player_out_of_ammo' });
        this.spawnFloatingText(
          entity.sprite.x,
          entity.sprite.y - 54,
          'NO AMMO',
          '#ffd83d',
        );
      }
    }
  }

  private updateFighterVisuals(
    entity: FighterEntity,
    input: PlayerInput,
    dtMs: number,
  ): void {
    const state =
      entity.id === 'player' ? this.matchState.player : this.matchState.enemy;
    const isPlayer = entity.id === 'player';
    const isGrounded = entity.body.blocked.down || entity.body.touching.down;

    // Landing dust puff
    if (isGrounded && !entity.wasGrounded) {
      this.spawnPixelBurst(
        entity.sprite.x,
        entity.sprite.y + this.configData.fighter.height / 2 - 2,
        0xd8f5b2,
        4,
      );
    }
    entity.wasGrounded = isGrounded;

    // Grounded contact shadow
    entity.shadow.setPosition(
      entity.sprite.x,
      entity.sprite.y + this.configData.fighter.height / 2 + 2,
    );
    entity.shadow.setVisible(isGrounded);

    // Facing direction
    if (isPlayer) {
      if (Math.abs(input.aimX - entity.sprite.x) > 8) {
        entity.sprite.setFlipX(input.aimX < entity.sprite.x);
      }
    } else {
      entity.sprite.setFlipX(this.playerEntity.sprite.x < entity.sprite.x);
    }

    // Timers
    if (entity.hitFlashMs > 0) {
      entity.hitFlashMs = Math.max(0, entity.hitFlashMs - dtMs);
    }
    if (entity.shootPoseMs > 0) {
      entity.shootPoseMs = Math.max(0, entity.shootPoseMs - dtMs);
    }

    // Select crisp pixel frame
    const speedX = Math.abs(entity.body.velocity.x);
    let nextKey: string;
    if (entity.hitFlashMs > 0) {
      nextKey = isPlayer
        ? RETRO_TEXTURE_KEYS.playerHit
        : RETRO_TEXTURE_KEYS.enemyHit;
    } else if (entity.shootPoseMs > 0) {
      nextKey = isPlayer
        ? RETRO_TEXTURE_KEYS.playerShoot
        : RETRO_TEXTURE_KEYS.enemyShoot;
    } else if (!isGrounded) {
      nextKey = isPlayer
        ? RETRO_TEXTURE_KEYS.playerJump
        : RETRO_TEXTURE_KEYS.enemyJump;
    } else if (speedX > 24 && this.matchState.phase === 'playing') {
      entity.animTimerMs += dtMs;
      if (entity.animTimerMs >= 110) {
        entity.animTimerMs = 0;
        entity.runFrame = entity.runFrame === 0 ? 1 : 0;
      }
      nextKey = isPlayer
        ? entity.runFrame === 0
          ? RETRO_TEXTURE_KEYS.playerRun1
          : RETRO_TEXTURE_KEYS.playerRun2
        : entity.runFrame === 0
          ? RETRO_TEXTURE_KEYS.enemyRun1
          : RETRO_TEXTURE_KEYS.enemyRun2;
    } else {
      entity.animTimerMs = 0;
      nextKey = isPlayer
        ? RETRO_TEXTURE_KEYS.playerIdle
        : RETRO_TEXTURE_KEYS.enemyIdle;
    }

    if (entity.sprite.texture.key !== nextKey) {
      entity.sprite.setTexture(nextKey);
    }

    if (entity.hitFlashMs > 0) {
      entity.sprite.setTintFill(0xffffff);
    } else {
      entity.sprite.clearTint();
    }

    // Shield bubble visual
    entity.shieldRing.setPosition(entity.sprite.x, entity.sprite.y);
    entity.shieldRing.setVisible(state.shieldActive);
    if (state.shieldActive) {
      const lowEnergy = state.shieldEnergy < 30;
      const pulse = lowEnergy
        ? 0.94 + Math.sin(this.time.now * 0.04) * 0.08
        : 0.98 + Math.sin(this.time.now * 0.015) * 0.04;
      entity.shieldRing.setScale(pulse);
      entity.shieldRing.setAlpha(lowEnergy ? 0.65 : 0.92);
    }

    // Crisp dotted/solid player aim guide
    entity.aimLine.clear();
    if (isPlayer && this.matchState.phase === 'playing') {
      const dx = input.aimX - entity.sprite.x;
      const dy = input.aimY - (entity.sprite.y - 6);
      const len = Math.hypot(dx, dy);
      if (len > 14) {
        const previewLen = Math.min(len, 74);
        const endX = entity.sprite.x + (dx / len) * previewLen;
        const endY = entity.sprite.y - 6 + (dy / len) * previewLen;
        entity.aimLine.lineStyle(4, 0x141824, 0.55);
        entity.aimLine.lineBetween(
          entity.sprite.x,
          entity.sprite.y - 6,
          endX,
          endY,
        );
        entity.aimLine.lineStyle(2, 0xffd83d, 0.9);
        entity.aimLine.lineBetween(
          entity.sprite.x,
          entity.sprite.y - 6,
          endX,
          endY,
        );
      }
    }
  }

  private spawnProjectile(
    owner: FighterId,
    originX: number,
    originY: number,
    targetX: number,
    targetY: number,
  ): void {
    const dx = targetX - originX;
    const dy = targetY - originY;
    const length = Math.hypot(dx, dy);
    const dirX = length > 1 ? dx / length : owner === 'player' ? 1 : -1;
    const dirY = length > 1 ? dy / length : 0;

    const radius = this.configData.combat.projectileRadius;
    const startX = originX + dirX * 32;
    const startY = originY + dirY * 32;

    const texKey =
      owner === 'player'
        ? RETRO_TEXTURE_KEYS.projPlayer1
        : RETRO_TEXTURE_KEYS.projEnemy1;

    const sprite = this.add.sprite(startX, startY, texKey);
    sprite.setDepth(15);
    this.physics.add.existing(sprite);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setCircle(
      radius,
      Math.max(0, Math.round(sprite.width / 2 - radius)),
      Math.max(0, Math.round(sprite.height / 2 - radius)),
    );
    body.setVelocity(
      dirX * this.configData.combat.projectileSpeed,
      dirY * this.configData.combat.projectileSpeed,
    );

    // Muzzle spark
    this.spawnPixelBurst(
      startX,
      startY,
      owner === 'player' ? this.playerSparkColor : this.enemySparkColor,
      4,
    );

    const projectile: ProjectileEntity = {
      owner,
      sprite,
      body,
      remainingLifetimeMs: this.configData.combat.projectileLifetimeMs,
      animTimerMs: 0,
      trailTimerMs: 0,
      frameToggle: false,
    };

    // Stop on platforms/walls
    this.physics.add.collider(sprite, this.platforms, () => {
      if (projectile.sprite.active) {
        this.sfx.playCoverImpact();
        this.spawnPixelBurst(
          projectile.sprite.x,
          projectile.sprite.y,
          0xe88b4d,
          6,
        );
        if (owner === 'player') {
          this.emitCombatEvent({ type: 'player_shot_cover' });
        }
      }
      this.destroyProjectile(projectile);
    });

    // Hit opposing fighter
    const targetEntity = owner === 'player' ? this.enemyEntity : this.playerEntity;
    this.physics.add.overlap(sprite, targetEntity.sprite, () => {
      if (!projectile.sprite.active) {
        return;
      }
      const outcome = applyProjectileHit(
        this.matchState,
        owner,
        targetEntity.id,
        this.configData,
      );
      if (outcome === 'blocked') {
        this.sfx.playBlock();
        this.spawnPixelBurst(
          projectile.sprite.x,
          projectile.sprite.y,
          targetEntity.id === 'player'
            ? this.playerShieldColor
            : this.enemyShieldColor,
          10,
        );
        this.spawnFloatingText(
          targetEntity.sprite.x,
          targetEntity.sprite.y - 56,
          'BLOCKED!',
          '#7cf0ff',
        );
      } else if (outcome === 'damaged') {
        targetEntity.hitFlashMs = 120;
        this.sfx.playHit();
        this.cameras.main.shake(90, 0.0045);
        this.spawnPixelBurst(
          projectile.sprite.x,
          projectile.sprite.y,
          0xffd83d,
          12,
        );
        this.spawnPixelBurst(
          projectile.sprite.x,
          projectile.sprite.y,
          0xff4f4f,
          8,
        );
        this.spawnFloatingText(
          targetEntity.sprite.x,
          targetEntity.sprite.y - 56,
          `-${this.configData.combat.projectileDamage}`,
          '#ff4f4f',
        );
      }
      if (outcome === 'blocked' || outcome === 'damaged') {
        this.emitCombatEvent(
          owner === 'player'
            ? { type: 'player_shot_hit', outcome }
            : { type: 'enemy_shot_hit', outcome },
        );
      }
      this.destroyProjectile(projectile);
      this.emitSnapshot(true);
    });

    this.projectiles.push(projectile);
  }

  private updateProjectiles(dtMs: number): void {
    const { width, height } = this.configData.arena;

    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj.sprite.active) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Spinning 2-frame pixel fireball animation
      proj.animTimerMs += dtMs;
      if (proj.animTimerMs >= 65) {
        proj.animTimerMs = 0;
        proj.frameToggle = !proj.frameToggle;
        proj.sprite.setTexture(
          proj.owner === 'player'
            ? proj.frameToggle
              ? RETRO_TEXTURE_KEYS.projPlayer2
              : RETRO_TEXTURE_KEYS.projPlayer1
            : proj.frameToggle
              ? RETRO_TEXTURE_KEYS.projEnemy2
              : RETRO_TEXTURE_KEYS.projEnemy1,
        );
      }

      // Subtle trailing spark
      proj.trailTimerMs += dtMs;
      if (proj.trailTimerMs >= 55) {
        proj.trailTimerMs = 0;
        this.spawnTrailSpark(
          proj.sprite.x,
          proj.sprite.y,
          proj.owner === 'player'
            ? this.playerSparkColor
            : this.enemySparkColor,
        );
      }

      proj.remainingLifetimeMs -= dtMs;
      const outOfBounds =
        proj.sprite.x < -32 ||
        proj.sprite.x > width + 32 ||
        proj.sprite.y < -32 ||
        proj.sprite.y > height + 32;

      if (proj.remainingLifetimeMs <= 0 || outOfBounds) {
        if (proj.owner === 'player') {
          this.emitCombatEvent({ type: 'player_shot_missed' });
        }
        this.destroyProjectile(proj);
      }
    }
  }

  private spawnTrailSpark(x: number, y: number, tint: number): void {
    if (this.particles.length > 90) return;
    const sprite = this.add.image(x, y, RETRO_TEXTURE_KEYS.spark);
    sprite.setDepth(14);
    sprite.setTint(tint);
    sprite.setScale(0.75);
    this.particles.push({
      sprite,
      vx: (Math.random() - 0.5) * 35,
      vy: (Math.random() - 0.5) * 35,
      gravity: 0,
      lifeMs: 160,
      maxLifeMs: 160,
    });
  }

  private spawnPixelBurst(
    x: number,
    y: number,
    tint: number,
    count: number,
  ): void {
    const budget = Math.min(count, Math.max(0, 120 - this.particles.length));
    for (let i = 0; i < budget; i += 1) {
      const angle = (Math.PI * 2 * i) / Math.max(1, budget) + (Math.random() - 0.5) * 0.5;
      const speed = 90 + Math.random() * 210;
      const sprite = this.add.image(x, y, RETRO_TEXTURE_KEYS.spark);
      sprite.setDepth(22);
      sprite.setTint(tint);
      sprite.setScale(0.85 + Math.random() * 0.65);
      const maxLifeMs = 240 + Math.random() * 220;
      this.particles.push({
        sprite,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        gravity: 560,
        lifeMs: maxLifeMs,
        maxLifeMs,
      });
    }
  }

  private updateParticles(dtMs: number): void {
    const dtSec = dtMs / 1000;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.lifeMs -= dtMs;
      if (p.lifeMs <= 0) {
        p.sprite.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.sprite.x += p.vx * dtSec;
      p.sprite.y += p.vy * dtSec;
      p.sprite.setAlpha(Math.max(0, p.lifeMs / p.maxLifeMs));
    }
  }

  private clearParticles(): void {
    for (const p of this.particles) {
      p.sprite.destroy();
    }
    this.particles = [];
  }

  private destroyProjectile(proj: ProjectileEntity): void {
    if (!proj.sprite.active) {
      return;
    }
    proj.sprite.destroy();
    const index = this.projectiles.indexOf(proj);
    if (index >= 0) {
      this.projectiles.splice(index, 1);
    }
  }

  private clearProjectiles(): void {
    for (const proj of this.projectiles) {
      if (proj.sprite.active) {
        proj.sprite.destroy();
      }
    }
    this.projectiles = [];
  }

  private spawnFloatingText(
    x: number,
    y: number,
    label: string,
    color: string,
  ): void {
    const text = this.add
      .text(x, y, label, {
        fontFamily: '"Press Start 2P", monospace',
        fontSize: '14px',
        fontStyle: 'bold',
        color,
        stroke: '#141824',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    text.setDepth(26);
    this.feedbackTexts.push({ text, lifeMs: 700 });
  }

  private updateFeedbackTexts(dtMs: number): void {
    for (let i = this.feedbackTexts.length - 1; i >= 0; i -= 1) {
      const entry = this.feedbackTexts[i];
      entry.lifeMs -= dtMs;
      entry.text.y -= (dtMs / 1000) * 48;
      entry.text.setAlpha(Math.max(0, entry.lifeMs / 700));

      if (entry.lifeMs <= 0) {
        entry.text.destroy();
        this.feedbackTexts.splice(i, 1);
      }
    }
  }

  private clearFeedbackTexts(): void {
    for (const entry of this.feedbackTexts) {
      entry.text.destroy();
    }
    this.feedbackTexts = [];
  }

  private emitCombatEvent(event: CombatTelemetryEvent): void {
    this.callbacks.onCombatEvent?.(event);
  }

  private emitSnapshot(force: boolean): void {
    const snapshot = toMatchSnapshot(this.matchState, this.activeInputMode, {
      difficulty: this.cpuController.getDifficulty(),
      behaviorState: this.cpuController.getBehaviorState(),
      strategy: this.cpuController.getStrategyProfile().strategy,
    });
    const key = [
      snapshot.phase,
      snapshot.endReason ?? '',
      snapshot.timeRemainingSeconds,
      snapshot.activeInputSource,
      snapshot.cpu.difficulty,
      snapshot.cpu.behaviorState,
      snapshot.cpu.strategy,
      snapshot.player.hp,
      snapshot.player.ammo,
      snapshot.player.shieldEnergy,
      snapshot.player.shieldActive ? 1 : 0,
      snapshot.player.shieldLocked ? 1 : 0,
      snapshot.player.shotsFired,
      snapshot.player.shotsHit,
      snapshot.player.shotsBlocked,
      snapshot.enemy.hp,
      snapshot.enemy.ammo,
      snapshot.enemy.shieldEnergy,
      snapshot.enemy.shieldActive ? 1 : 0,
      snapshot.enemy.shieldLocked ? 1 : 0,
      snapshot.enemy.shotsHit,
    ].join('|');

    if (force || key !== this.lastSnapshotKey) {
      this.lastSnapshotKey = key;
      this.callbacks.onSnapshot(snapshot);
    }
  }

  private cleanup(): void {
    this.playerInput?.dispose();
    if (this.handleHotkeyDown) {
      window.removeEventListener('keydown', this.handleHotkeyDown);
      this.handleHotkeyDown = undefined;
    }
    this.clearProjectiles();
    this.clearParticles();
    this.clearFeedbackTexts();
  }
}
