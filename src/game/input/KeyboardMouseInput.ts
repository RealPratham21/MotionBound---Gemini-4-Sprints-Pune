import type { PlayerInput } from '../types';
import type { InputAdapter } from './InputAdapter';

export interface PointerToArenaMapper {
  (clientX: number, clientY: number): { x: number; y: number } | null;
}

/**
 * Debug/accessibility keyboard + mouse adapter.
 * Produces one-shot jump and shoot edges using the shared PlayerInput shape
 * so MediaPipe gesture input can replace or supplement it in Phase 2.
 */
export class KeyboardMouseInput implements InputAdapter {
  private readonly pressedKeys = new Set<string>();
  private rightMouseDown = false;
  private leftMouseHeld = false;
  private pendingShoot = false;
  private pendingJump = false;
  private aimX: number;
  private aimY: number;
  private readonly targetElement: HTMLElement;
  private readonly mapPointer: PointerToArenaMapper;

  constructor(
    targetElement: HTMLElement,
    mapPointer: PointerToArenaMapper,
    initialAimX: number,
    initialAimY: number,
  ) {
    this.targetElement = targetElement;
    this.mapPointer = mapPointer;
    this.aimX = initialAimX;
    this.aimY = initialAimY;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mouseup', this.handleWindowMouseUp);
    this.targetElement.addEventListener('mousemove', this.handleMouseMove);
    this.targetElement.addEventListener('mousedown', this.handleMouseDown);
    this.targetElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  sample(_dtMs: number): PlayerInput {
    const left =
      this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft');
    const right =
      this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight');
    const move = (right ? 1 : 0) - (left ? 1 : 0);

    const shield =
      this.pressedKeys.has('ShiftLeft') ||
      this.pressedKeys.has('ShiftRight') ||
      this.rightMouseDown;

    const shoot = this.pendingShoot;
    const jump = this.pendingJump;
    this.pendingShoot = false;
    this.pendingJump = false;

    return {
      move,
      jump,
      shield,
      aimX: this.aimX,
      aimY: this.aimY,
      shoot,
    };
  }

  reset(): void {
    this.pendingShoot = false;
    this.pendingJump = false;
    this.leftMouseHeld = false;
    this.rightMouseDown = false;
    this.pressedKeys.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mouseup', this.handleWindowMouseUp);
    this.targetElement.removeEventListener('mousemove', this.handleMouseMove);
    this.targetElement.removeEventListener('mousedown', this.handleMouseDown);
    this.targetElement.removeEventListener(
      'contextmenu',
      this.handleContextMenu,
    );
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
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

    const isGameKey =
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight' ||
      event.code === 'ArrowUp' ||
      event.code === 'Space';

    if (isGameKey) {
      event.preventDefault();
    }

    const wasDown = this.pressedKeys.has(event.code);
    this.pressedKeys.add(event.code);

    if (
      !wasDown &&
      (event.code === 'Space' ||
        event.code === 'KeyW' ||
        event.code === 'ArrowUp')
    ) {
      this.pendingJump = true;
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.reset();
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    const mapped = this.mapPointer(event.clientX, event.clientY);
    if (mapped) {
      this.aimX = mapped.x;
      this.aimY = mapped.y;
    }
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    const mapped = this.mapPointer(event.clientX, event.clientY);
    if (mapped) {
      this.aimX = mapped.x;
      this.aimY = mapped.y;
    }

    if (event.button === 0) {
      // One-shot trigger on press edge only; holding left click does not auto-fire.
      if (!this.leftMouseHeld) {
        this.pendingShoot = true;
      }
      this.leftMouseHeld = true;
    } else if (event.button === 2) {
      this.rightMouseDown = true;
    }
  };

  private readonly handleWindowMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) {
      this.leftMouseHeld = false;
    } else if (event.button === 2) {
      this.rightMouseDown = false;
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
}
