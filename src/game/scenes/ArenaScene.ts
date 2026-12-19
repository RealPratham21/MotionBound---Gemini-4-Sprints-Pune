import Phaser from 'phaser';
import { DEFAULT_GAME_CONFIG } from '../config';
import { GestureInput } from '../input/GestureInput';
import type { InputAdapter } from '../input/InputAdapter';
import { KeyboardMouseInput } from '../input/KeyboardMouseInput';
import { PassiveEnemyInput } from '../input/PassiveEnemyInput';
import { SwitchableInput } from '../input/SwitchableInput';
import {
  applyProjectileHit,
  createMatchState,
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
  MatchSnapshot,
  MatchState,
  PlayerInput,
} from '../types';

interface FighterEntity {
  id: FighterId;
  rect: Phaser.GameObjects.Rectangle;
  body: Phaser.Physics.Arcade.Body;
  shieldRing: Phaser.GameObjects.Arc;
  aimLine: Phaser.GameObjects.Graphics;
  hitFlashMs: number;
  baseColor: number;
}

interface ProjectileEntity {
  owner: FighterId;
  sprite: Phaser.GameObjects.Arc;
  body: Phaser.Physics.Arcade.Body;
  remainingLifetimeMs: number;
}

export interface ArenaSceneCallbacks {
  onSnapshot: (snapshot: MatchSnapshot) => void;
  gestureInput?: GestureInput;
  initialInputMode?: InputSourceMode;
}

/**
 * Fixed 2D side-view combat sandbox scene.
 * Uses placeholder geometry and Arcade Physics while keeping game rules and
 * input adapters decoupled for keyboard/mouse fallback and MediaPipe gestures.
 */
export class ArenaScene extends Phaser.Scene {
  private readonly configData: GameConfig;
  private readonly callbacks: ArenaSceneCallbacks;

  private matchState: MatchState;
  private playerInput!: SwitchableInput;
  private enemyInput!: InputAdapter;
  private activeInputMode: InputSourceMode;
  private playerEntity!: FighterEntity;
  private enemyEntity!: FighterEntity;
  private platforms!: Phaser.Physics.Arcade.StaticGroup;
  private projectiles: ProjectileEntity[] = [];
  private crosshair!: Phaser.GameObjects.Container;
  private feedbackTexts: Array<{
    text: Phaser.GameObjects.Text;
    lifeMs: number;
  }> = [];

  private debugShotsTriggered = 0;
  private lastSnapshotKey = '';
  private handleDebugKeyDown?: (event: KeyboardEvent) => void;

  constructor(
    callbacks: ArenaSceneCallbacks,
    config: GameConfig = DEFAULT_GAME_CONFIG,
  ) {
    super('ArenaScene');
    this.callbacks = callbacks;
    this.configData = config;
    this.matchState = createMatchState(config, 'ready');
    this.activeInputMode = callbacks.initialInputMode ?? 'keyboard-mouse';
  }

  create(): void {
    const { width, height, floorHeight, wallThickness, platforms } =
      this.configData.arena;

    this.physics.world.setBounds(0, 0, width, height);
    this.cameras.main.setBackgroundColor('#111626');

    this.drawBackground(width, height, floorHeight);

    this.platforms = this.physics.add.staticGroup();

    // Floor
    this.addStaticPlatform(
      width / 2,
      height - floorHeight / 2,
      width,
      floorHeight,
      0x26314c,
      0x41547d,
    );

    // Side walls (keep fighters and bullets inside arena)
    this.addStaticPlatform(
      wallThickness / 2,
      height / 2,
      wallThickness,
      height,
      0x1d263b,
      0x34466b,
    );
    this.addStaticPlatform(
      width - wallThickness / 2,
      height / 2,
      wallThickness,
      height,
      0x1d263b,
      0x34466b,
    );

    // Raised platforms
    for (const plat of platforms) {
      this.addStaticPlatform(
        plat.x,
        plat.y,
        plat.width,
        plat.height,
        0x2e3b5c,
        0x5a76ab,
      );
    }

    // Create fighters
    this.playerEntity = this.createFighterEntity(
      'player',
      this.configData.fighter.playerSpawn.x,
      this.configData.fighter.playerSpawn.y,
      0x28c7fa,
      0x7cf0ff,
    );
    this.enemyEntity = this.createFighterEntity(
      'enemy',
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
      0xff5c4d,
      0xffa27a,
    );

    // Fighter vs static platforms/walls
    this.physics.add.collider(this.playerEntity.rect, this.platforms);
    this.physics.add.collider(this.enemyEntity.rect, this.platforms);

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
    this.enemyInput = new PassiveEnemyInput();

    // Phase 1 debug hotkey: [E] fires a single test shot from the passive enemy
    // toward the player so shield blocking, damage, and defeat can be tested cleanly.
    this.handleDebugKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'KeyE' && !event.repeat) {
        this.fireDebugEnemyShot();
      } else if (event.code === 'KeyR' && !event.repeat) {
        if (this.matchState.phase !== 'ready') {
          this.restartMatch();
        }
      }
    };
    window.addEventListener('keydown', this.handleDebugKeyDown);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanup();
    });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.cleanup();
    });

    this.emitSnapshot(true);
  }

  update(_time: number, rawDeltaMs: number): void {
    // Clamp delta to avoid huge physics jumps after tab switching
    const dtMs = Math.min(rawDeltaMs, 50);

    const playerIn = this.playerInput.sample(dtMs);
    const enemyIn = this.enemyInput.sample(dtMs);

    this.updateCrosshair(playerIn.aimX, playerIn.aimY);

    if (this.matchState.phase === 'playing') {
      stepMatchTimers(
        this.matchState,
        dtMs,
        playerIn.shield,
        enemyIn.shield,
        this.configData,
      );

      this.applyFighterInput(this.playerEntity, playerIn);
      this.applyFighterInput(this.enemyEntity, enemyIn);
    } else {
      this.playerEntity.body.setVelocityX(0);
      this.enemyEntity.body.setVelocityX(0);
    }

    this.updateFighterVisuals(this.playerEntity, playerIn, dtMs);
    this.updateFighterVisuals(this.enemyEntity, enemyIn, dtMs);
    this.updateProjectiles(dtMs);
    this.updateFeedbackTexts(dtMs);
    this.emitSnapshot(false);
  }

  start(): void {
    startMatch(this.matchState);
    this.playerInput.reset();
    this.enemyInput.reset();
    this.emitSnapshot(true);
  }

  setInputMode(mode: InputSourceMode): void {
    this.activeInputMode = mode;
    if (this.playerInput) {
      this.playerInput.setMode(mode);
    }
    this.emitSnapshot(true);
  }

  restartMatch(): void {
    this.clearProjectiles();
    this.clearFeedbackTexts();
    this.debugShotsTriggered = 0;

    this.matchState = resetMatchState(this.configData, true);
    this.playerInput.reset();
    this.enemyInput.reset();

    this.resetFighterEntity(
      this.playerEntity,
      this.configData.fighter.playerSpawn.x,
      this.configData.fighter.playerSpawn.y,
    );
    this.resetFighterEntity(
      this.enemyEntity,
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
    );

    this.emitSnapshot(true);
  }

  /**
   * Explicit Phase 1 test helper: fires one projectile from the passive enemy
   * toward the player's current position so blocking, damage, and defeat can be verified.
   */
  fireDebugEnemyShot(): void {
    if (this.matchState.phase !== 'playing') {
      return;
    }
    this.debugShotsTriggered += 1;
    this.spawnProjectile(
      'enemy',
      this.enemyEntity.rect.x,
      this.enemyEntity.rect.y - 6,
      this.playerEntity.rect.x,
      this.playerEntity.rect.y,
      0xff7b54,
    );
    this.spawnFloatingText(
      this.enemyEntity.rect.x,
      this.enemyEntity.rect.y - 54,
      'TEST SHOT',
      '#ffb085',
    );
    this.emitSnapshot(true);
  }

  private drawBackground(
    width: number,
    height: number,
    floorHeight: number,
  ): void {
    const graphics = this.add.graphics();
    // Subtle moonlit industrial ruin grid backdrop (placeholder for Phase 6 art)
    graphics.fillStyle(0x161d31, 1);
    graphics.fillRect(0, 0, width, height - floorHeight);

    graphics.lineStyle(1, 0x222d48, 0.55);
    const step = 64;
    for (let x = step; x < width; x += step) {
      graphics.lineBetween(x, 0, x, height - floorHeight);
    }
    for (let y = step; y < height - floorHeight; y += step) {
      graphics.lineBetween(0, y, width, y);
    }

    // Moon circle placeholder
    graphics.fillStyle(0xdde8ff, 0.14);
    graphics.fillCircle(width * 0.72, 130, 58);

    // Subtle silhouette pillars
    graphics.fillStyle(0x0f1526, 0.7);
    graphics.fillRect(140, 260, 70, height - floorHeight - 260);
    graphics.fillRect(1070, 220, 86, height - floorHeight - 220);
    graphics.fillRect(590, 440, 100, height - floorHeight - 440);
  }

  private addStaticPlatform(
    x: number,
    y: number,
    width: number,
    height: number,
    fillColor: number,
    strokeColor: number,
  ): void {
    const rect = this.add.rectangle(x, y, width, height, fillColor);
    rect.setStrokeStyle(2, strokeColor);
    this.physics.add.existing(rect, true);
    this.platforms.add(rect);
  }

  private createFighterEntity(
    id: FighterId,
    x: number,
    y: number,
    color: number,
    shieldColor: number,
  ): FighterEntity {
    const { width, height, gravity } = this.configData.fighter;
    const rect = this.add.rectangle(x, y, width, height, color);
    rect.setStrokeStyle(3, 0xffffff, 0.7);
    this.physics.add.existing(rect);

    const body = rect.body as Phaser.Physics.Arcade.Body;
    body.setCollideWorldBounds(true);
    body.setGravityY(gravity);
    body.setMaxVelocity(520, 1100);

    const shieldRing = this.add.circle(x, y, 54, shieldColor, 0.16);
    shieldRing.setStrokeStyle(4, shieldColor, 0.9);
    shieldRing.setVisible(false);

    const aimLine = this.add.graphics();
    aimLine.setDepth(5);

    return {
      id,
      rect,
      body,
      shieldRing,
      aimLine,
      hitFlashMs: 0,
      baseColor: color,
    };
  }

  private resetFighterEntity(
    entity: FighterEntity,
    x: number,
    y: number,
  ): void {
    entity.rect.setPosition(x, y);
    entity.rect.setFillStyle(entity.baseColor);
    entity.body.setVelocity(0, 0);
    entity.body.reset(x, y);
    entity.hitFlashMs = 0;
    entity.shieldRing.setVisible(false);
    entity.aimLine.clear();
  }

  private createCrosshair(): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.lineStyle(2, 0x7cf0ff, 0.95);
    g.strokeCircle(0, 0, 12);
    g.lineBetween(-18, 0, -6, 0);
    g.lineBetween(6, 0, 18, 0);
    g.lineBetween(0, -18, 0, -6);
    g.lineBetween(0, 6, 0, 18);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(0, 0, 2);

    const container = this.add.container(
      this.configData.fighter.enemySpawn.x,
      this.configData.fighter.enemySpawn.y,
      [g],
    );
    container.setDepth(20);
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
    }

    if (input.shoot && tryConsumeShot(this.matchState, entity.id, this.configData)) {
      const originX = entity.rect.x;
      const originY = entity.rect.y - 6;
      this.spawnProjectile(
        entity.id,
        originX,
        originY,
        input.aimX,
        input.aimY,
        entity.id === 'player' ? 0x7cf0ff : 0xff9b71,
      );
    } else if (input.shoot && entity.id === 'player') {
      if (state.shieldActive) {
        this.spawnFloatingText(
          entity.rect.x,
          entity.rect.y - 52,
          'SHIELD UP',
          '#9deaff',
        );
      } else if (state.ammo <= 0) {
        this.spawnFloatingText(
          entity.rect.x,
          entity.rect.y - 52,
          'NO AMMO',
          '#ffd166',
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

    entity.shieldRing.setPosition(entity.rect.x, entity.rect.y);
    entity.shieldRing.setVisible(state.shieldActive);

    if (entity.hitFlashMs > 0) {
      entity.hitFlashMs = Math.max(0, entity.hitFlashMs - dtMs);
      entity.rect.setFillStyle(entity.hitFlashMs > 0 ? 0xffffff : entity.baseColor);
    }

    entity.aimLine.clear();
    if (entity.id === 'player' && this.matchState.phase === 'playing') {
      const dx = input.aimX - entity.rect.x;
      const dy = input.aimY - (entity.rect.y - 6);
      const len = Math.hypot(dx, dy);
      if (len > 10) {
        const previewLen = Math.min(len, 68);
        const endX = entity.rect.x + (dx / len) * previewLen;
        const endY = entity.rect.y - 6 + (dy / len) * previewLen;
        entity.aimLine.lineStyle(2, 0x7cf0ff, 0.45);
        entity.aimLine.lineBetween(
          entity.rect.x,
          entity.rect.y - 6,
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
    color: number,
  ): void {
    const dx = targetX - originX;
    const dy = targetY - originY;
    const length = Math.hypot(dx, dy);
    const dirX = length > 1 ? dx / length : owner === 'player' ? 1 : -1;
    const dirY = length > 1 ? dy / length : 0;

    const radius = this.configData.combat.projectileRadius;
    const startX = originX + dirX * 32;
    const startY = originY + dirY * 32;

    const sprite = this.add.circle(startX, startY, radius, color);
    sprite.setStrokeStyle(2, 0xffffff, 0.9);
    this.physics.add.existing(sprite);

    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setCircle(radius);
    body.setVelocity(
      dirX * this.configData.combat.projectileSpeed,
      dirY * this.configData.combat.projectileSpeed,
    );

    const projectile: ProjectileEntity = {
      owner,
      sprite,
      body,
      remainingLifetimeMs: this.configData.combat.projectileLifetimeMs,
    };

    // Stop on platforms/walls
    this.physics.add.collider(sprite, this.platforms, () => {
      this.destroyProjectile(projectile);
    });

    // Hit opposing fighter
    const targetEntity = owner === 'player' ? this.enemyEntity : this.playerEntity;
    this.physics.add.overlap(sprite, targetEntity.rect, () => {
      const outcome = applyProjectileHit(
        this.matchState,
        owner,
        targetEntity.id,
        this.configData,
      );
      if (outcome === 'blocked') {
        this.spawnFloatingText(
          targetEntity.rect.x,
          targetEntity.rect.y - 54,
          'BLOCKED',
          '#7cf0ff',
        );
      } else if (outcome === 'damaged') {
        targetEntity.hitFlashMs = 110;
        this.spawnFloatingText(
          targetEntity.rect.x,
          targetEntity.rect.y - 54,
          `-${this.configData.combat.projectileDamage}`,
          '#ff758f',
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

      proj.remainingLifetimeMs -= dtMs;
      const outOfBounds =
        proj.sprite.x < -32 ||
        proj.sprite.x > width + 32 ||
        proj.sprite.y < -32 ||
        proj.sprite.y > height + 32;

      if (proj.remainingLifetimeMs <= 0 || outOfBounds) {
        this.destroyProjectile(proj);
      }
    }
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
        fontFamily: 'monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color,
        stroke: '#090d16',
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    text.setDepth(25);
    this.feedbackTexts.push({ text, lifeMs: 650 });
  }

  private updateFeedbackTexts(dtMs: number): void {
    for (let i = this.feedbackTexts.length - 1; i >= 0; i -= 1) {
      const entry = this.feedbackTexts[i];
      entry.lifeMs -= dtMs;
      entry.text.y -= (dtMs / 1000) * 42;
      entry.text.setAlpha(Math.max(0, entry.lifeMs / 650));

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

  private emitSnapshot(force: boolean): void {
    const snapshot = toMatchSnapshot(
      this.matchState,
      this.debugShotsTriggered,
      this.activeInputMode,
    );
    const key = [
      snapshot.phase,
      snapshot.endReason ?? '',
      snapshot.timeRemainingSeconds,
      snapshot.activeInputSource,
      snapshot.player.hp,
      snapshot.player.ammo,
      snapshot.player.shieldEnergy,
      snapshot.player.shieldActive ? 1 : 0,
      snapshot.player.shieldLocked ? 1 : 0,
      snapshot.player.shotsFired,
      snapshot.player.shotsHit,
      snapshot.player.shotsBlocked,
      snapshot.enemy.hp,
      snapshot.enemy.shotsHit,
      snapshot.debugShotsTriggered,
    ].join('|');

    if (force || key !== this.lastSnapshotKey) {
      this.lastSnapshotKey = key;
      this.callbacks.onSnapshot(snapshot);
    }
  }

  private cleanup(): void {
    this.playerInput?.dispose();
    this.enemyInput?.dispose();
    if (this.handleDebugKeyDown) {
      window.removeEventListener('keydown', this.handleDebugKeyDown);
      this.handleDebugKeyDown = undefined;
    }
    this.clearProjectiles();
    this.clearFeedbackTexts();
  }
}
