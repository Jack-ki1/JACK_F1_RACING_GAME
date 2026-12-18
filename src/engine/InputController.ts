import * as THREE from 'three';
import { GameSettings, TireCompound } from '../types/racing';
import { CarInputState } from './carPhysics';

export interface AnalogInputState {
  active: boolean;
  steer: number;
  throttle: number;
  brake: number;
  ersBoost: boolean;
  drsToggle: boolean;
  boost: boolean;
}

export interface TouchButtonState {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  ersBoost: boolean;
  drsToggle: boolean;
  boost: boolean;
}

export interface InputActionHandlers {
  onUnlockAudio: () => void;
  getSettings: () => GameSettings;
  isRacing: () => boolean;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onTriggerPit: () => void;
  onAdjustSteeringSensitivity: (delta: -1 | 1) => void;
  onToggleMute: () => void;
  onToggleHud: () => void;
  onTriggerFlashback?: () => void;
  onSelectPitCompound?: (compound: TireCompound) => void;
}

/**
 * Modular multi-channel input manager unifying Keyboard, Touch, Virtual Steering Wheel,
 * Mobile Gyroscope Tilt, and Gamepad API polling with zero per-frame allocations.
 */
export class InputController {
  private heldKeys = new Set<string>();
  private analogInput: AnalogInputState = {
    active: false,
    steer: 0,
    throttle: 0,
    brake: 0,
    ersBoost: false,
    drsToggle: false,
    boost: false,
  };
  private touchButtons: TouchButtonState = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    ersBoost: false,
    drsToggle: false,
    boost: false,
  };
  private gyroSteer = 0;
  private gamepadConnected = false;
  private prevGamepadCamBtn = false;
  private gamepadPollCounter = 0;
  private lastRumbleMs = 0;
  private isMobileOrTablet: boolean;
  private handlers: InputActionHandlers;

  private mouseSteerActive = false;
  private mouseSteer = 0;
  private mouseHeightThrottle = 0;
  private mouseHeightBrake = 0;
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private smoothedKeyThrottle = 0;
  private smoothedKeyBrake = 0;
  private lastSampleMs = performance.now();

  private readonly inputScratch: CarInputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    ersBoost: false,
    drsToggle: false,
    boost: false,
  };

  constructor(isMobileOrTablet: boolean, handlers: InputActionHandlers) {
    this.isMobileOrTablet = isMobileOrTablet;
    this.handlers = handlers;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('pointerdown', this.handleGlobalPointerDown, { passive: true });
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    window.addEventListener('gamepadconnected', this.handleGamepadChange);
    window.addEventListener('gamepaddisconnected', this.handleGamepadChange);
  }

  public setIsMobileOrTablet(val: boolean): void {
    this.isMobileOrTablet = val;
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  public isMouseSteerActive(): boolean {
    return this.mouseSteerActive;
  }

  public setMouseSteerActive(active: boolean): void {
    this.mouseSteerActive = active;
    if (!active) {
      this.mouseSteer = 0;
      this.mouseHeightThrottle = 0;
      this.mouseHeightBrake = 0;
      this.mouseLeftDown = false;
      this.mouseRightDown = false;
    }
  }

  public getLastSampledInput(): CarInputState {
    return this.inputScratch;
  }

  public triggerRumble(strongMagnitude: number, weakMagnitude: number, durationMs = 90): void {
    const settings = this.handlers.getSettings();
    if (settings.hapticsEnabled === false) return;

    const now = performance.now();
    if (now - this.lastRumbleMs < 85) return;
    this.lastRumbleMs = now;

    if (
      this.isMobileOrTablet &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        const pulseMs = Math.max(12, Math.min(85, Math.round(durationMs * 0.45 * Math.max(0.35, strongMagnitude))));
        navigator.vibrate(pulseMs);
      } catch {
        // Vibration API unavailable or blocked
      }
    }

    if (!this.gamepadConnected) return;
    try {
      const pads = navigator.getGamepads?.();
      if (!pads) return;
      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
        const actuator = (
          pad as Gamepad & {
            vibrationActuator?: {
              playEffect?: (
                type: string,
                params: {
                  startDelay: number;
                  duration: number;
                  weakMagnitude: number;
                  strongMagnitude: number;
                }
              ) => Promise<string>;
            };
          }
        ).vibrationActuator;
        if (actuator?.playEffect) {
          void actuator
            .playEffect('dual-rumble', {
              startDelay: 0,
              duration: Math.max(40, Math.min(300, Math.round(durationMs))),
              weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
              strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
            })
            .catch(() => {});
        }
        break;
      }
    } catch {
      // Gamepad haptics unsupported
    }
  }

  public setTouchInput(patch: Partial<TouchButtonState>): void {
    this.handlers.onUnlockAudio();
    Object.assign(this.touchButtons, patch);
  }

  public setAnalogInput(patch: Partial<AnalogInputState>): void {
    this.handlers.onUnlockAudio();
    Object.assign(this.analogInput, patch);
  }

  public clearInputs(): void {
    this.heldKeys.clear();
    this.smoothedKeyThrottle = 0;
    this.smoothedKeyBrake = 0;
    this.mouseSteer = 0;
    this.mouseHeightThrottle = 0;
    this.mouseHeightBrake = 0;
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.mouseSteerActive = false;
    this.analogInput.active = false;
    this.analogInput.steer = 0;
    this.analogInput.throttle = 0;
    this.analogInput.brake = 0;
    this.analogInput.ersBoost = false;
    this.analogInput.drsToggle = false;
    this.analogInput.boost = false;
    this.touchButtons.throttle = false;
    this.touchButtons.brake = false;
    this.touchButtons.steerLeft = false;
    this.touchButtons.steerRight = false;
    this.touchButtons.ersBoost = false;
    this.touchButtons.drsToggle = false;
    this.touchButtons.boost = false;
  }

  private handleWindowBlur = () => {
    this.clearInputs();
  };

  private handleGlobalPointerDown = () => {
    this.handlers.onUnlockAudio();
  };

  private handleMouseMove = (e: MouseEvent) => {
    const settings = this.handlers.getSettings();
    const active = this.mouseSteerActive || (settings.controlScheme === 'mouse' && this.handlers.isRacing());
    if (!active || !this.handlers.isRacing()) return;

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const normX = (e.clientX - w * 0.5) / (w * 0.44);
    const deadzone = THREE.MathUtils.clamp((settings.mouseCenterDeadzonePct ?? 3) / 100, 0, 0.15);
    const absX = Math.abs(normX);
    if (absX <= deadzone) {
      this.mouseSteer = 0;
    } else {
      const shaped = THREE.MathUtils.clamp((absX - deadzone) / Math.max(0.05, 1 - deadzone), 0, 1);
      const lin = THREE.MathUtils.clamp(settings.steeringLinearity ?? 1, 0.5, 2.0);
      // Left side of viewport (normX < 0) steers left (+steer)
      this.mouseSteer = -Math.sign(normX) * Math.pow(shaped, lin);
    }

    if ((settings.mousePedalMode ?? 'off') === 'height') {
      const travelScale = THREE.MathUtils.clamp((settings.mousePedalTravelPct ?? 60) / 100, 0.25, 1);
      const halfTravelPx = h * 0.45 * travelScale;
      const dy = (h * 0.5 - e.clientY) / Math.max(40, halfTravelPx);
      if (dy > 0.05) {
        this.mouseHeightThrottle = THREE.MathUtils.clamp((dy - 0.05) / 0.95, 0, 1);
        this.mouseHeightBrake = 0;
      } else if (dy < -0.05) {
        this.mouseHeightBrake = THREE.MathUtils.clamp((-dy - 0.05) / 0.95, 0, 1);
        this.mouseHeightThrottle = 0;
      } else {
        this.mouseHeightThrottle = 0;
        this.mouseHeightBrake = 0;
      }
    } else {
      this.mouseHeightThrottle = 0;
      this.mouseHeightBrake = 0;
    }
  };

  private handleMouseDown = (e: MouseEvent) => {
    const settings = this.handlers.getSettings();
    const active = this.mouseSteerActive || settings.controlScheme === 'mouse';
    if (!active || !this.handlers.isRacing() || (settings.mousePedalMode ?? 'off') !== 'buttons') return;
    this.handlers.onUnlockAudio();
    if (e.button === 0) this.mouseLeftDown = true;
    if (e.button === 2) this.mouseRightDown = true;
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseLeftDown = false;
    if (e.button === 2) this.mouseRightDown = false;
  };

  private handleContextMenu = (e: MouseEvent) => {
    const settings = this.handlers.getSettings();
    const active = this.mouseSteerActive || settings.controlScheme === 'mouse';
    if (active && this.handlers.isRacing() && (settings.mousePedalMode ?? 'off') === 'buttons') {
      e.preventDefault();
    }
  };

  private handleGamepadChange = () => {
    const pads = navigator.getGamepads?.() ?? [];
    this.gamepadConnected = Array.from(pads).some((p) => Boolean(p && p.connected));
  };

  private handleDeviceOrientation = (e: DeviceOrientationEvent) => {
    const settings = this.handlers.getSettings();
    if (settings.controlScheme !== 'tilt') return;
    const rawGamma = e.gamma ?? 0;
    const zeroOffset = settings.tiltZeroOffsetDeg ?? 0;
    const maxAngle = Math.max(12, Math.min(60, settings.tiltMaxAngleDeg ?? 34));
    this.gyroSteer = THREE.MathUtils.clamp(-(rawGamma - zeroOffset) / maxAngle, -1, 1);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.handlers.onUnlockAudio();
    this.heldKeys.add(e.code);

    const settings = this.handlers.getSettings();
    const kb = settings.keyBindings;
    if (
      e.code === kb.throttle ||
      e.code === kb.brake ||
      e.code === kb.steerLeft ||
      e.code === kb.steerRight ||
      e.code === kb.handbrake ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight'
    ) {
      if (this.handlers.isRacing()) {
        e.preventDefault();
      }
    }

    if (e.repeat) return;

    if (e.code === 'Escape' && this.handlers.isRacing()) {
      e.preventDefault();
      this.handlers.onTogglePause();
      return;
    }

    if (e.code === 'KeyV' && this.handlers.isRacing() && !this.isMobileOrTablet) {
      this.setMouseSteerActive(!this.mouseSteerActive);
      return;
    }

    if (e.code === kb.camera || e.code === 'KeyC') {
      this.handlers.onCycleCamera();
    } else if (e.code === kb.pit && this.handlers.isRacing()) {
      this.handlers.onTriggerPit();
    } else if (e.code === 'BracketLeft') {
      this.handlers.onAdjustSteeringSensitivity(-1);
    } else if (e.code === 'BracketRight') {
      this.handlers.onAdjustSteeringSensitivity(1);
    } else if (e.code === 'KeyM') {
      this.handlers.onToggleMute();
    } else if (e.code === 'KeyH' && this.handlers.isRacing()) {
      this.handlers.onToggleHud();
    } else if (e.code === 'KeyX' && this.handlers.isRacing()) {
      this.handlers.onTriggerFlashback?.();
    } else if (e.code === 'Digit1' && this.handlers.isRacing()) {
      this.handlers.onSelectPitCompound?.('Soft');
    } else if (e.code === 'Digit2' && this.handlers.isRacing()) {
      this.handlers.onSelectPitCompound?.('Medium');
    } else if (e.code === 'Digit3' && this.handlers.isRacing()) {
      this.handlers.onSelectPitCompound?.('Hard');
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  public sample(): CarInputState {
    const now = performance.now();
    const dt = THREE.MathUtils.clamp((now - this.lastSampleMs) / 1000, 0.001, 0.05);
    this.lastSampleMs = now;

    const settings = this.handlers.getSettings();
    const kb = settings.keyBindings;

    const rawKeyThrottle =
      this.heldKeys.has(kb.throttle) ||
      this.heldKeys.has('KeyW') ||
      this.heldKeys.has('ArrowUp') ||
      this.touchButtons.throttle
        ? 1
        : 0;
    const rawKeyBrake =
      this.heldKeys.has(kb.brake) ||
      this.heldKeys.has('KeyS') ||
      this.heldKeys.has('ArrowDown') ||
      this.touchButtons.brake
        ? 1
        : 0;

    const throttleRise = THREE.MathUtils.clamp(settings.keyboardThrottleRise ?? 8.5, 2, 25);
    const brakeRise = THREE.MathUtils.clamp(settings.keyboardBrakeRise ?? 11.0, 2, 25);
    if (rawKeyThrottle > this.smoothedKeyThrottle) {
      this.smoothedKeyThrottle = Math.min(1, this.smoothedKeyThrottle + throttleRise * dt);
    } else {
      this.smoothedKeyThrottle = Math.max(0, this.smoothedKeyThrottle - throttleRise * 1.45 * dt);
    }
    if (rawKeyBrake > this.smoothedKeyBrake) {
      this.smoothedKeyBrake = Math.min(1, this.smoothedKeyBrake + brakeRise * dt);
    } else {
      this.smoothedKeyBrake = Math.max(0, this.smoothedKeyBrake - brakeRise * 1.55 * dt);
    }

    let throttle = this.smoothedKeyThrottle;
    let brake = this.smoothedKeyBrake;
    let steer = 0;
    if (
      this.heldKeys.has(kb.steerLeft) ||
      this.heldKeys.has('KeyA') ||
      this.heldKeys.has('ArrowLeft') ||
      this.touchButtons.steerLeft
    ) {
      steer += 1;
    }
    if (
      this.heldKeys.has(kb.steerRight) ||
      this.heldKeys.has('KeyD') ||
      this.heldKeys.has('ArrowRight') ||
      this.touchButtons.steerRight
    ) {
      steer -= 1;
    }

    const mouseActive =
      (this.mouseSteerActive || settings.controlScheme === 'mouse') && this.handlers.isRacing();
    if (mouseActive) {
      if (Math.abs(steer) < 0.05) {
        steer = this.mouseSteer;
      }
      if ((settings.mousePedalMode ?? 'off') === 'height') {
        throttle = Math.max(throttle, this.mouseHeightThrottle);
        brake = Math.max(brake, this.mouseHeightBrake);
      } else if ((settings.mousePedalMode ?? 'off') === 'buttons') {
        if (this.mouseLeftDown) throttle = 1;
        if (this.mouseRightDown) brake = 1;
      }
    }

    let handbrake = this.heldKeys.has(kb.handbrake) || this.heldKeys.has('Space');
    let ersBoost =
      this.heldKeys.has(kb.ers) || this.heldKeys.has('KeyE') || this.touchButtons.ersBoost;
    let drsToggle = this.heldKeys.has(kb.drs) || this.touchButtons.drsToggle;
    const boost =
      this.heldKeys.has('ShiftLeft') ||
      this.heldKeys.has('ShiftRight') ||
      this.touchButtons.boost;

    if (this.analogInput.active) {
      if (Math.abs(this.analogInput.steer) > 0.001) {
        steer = this.analogInput.steer;
      }
      throttle = Math.max(throttle, this.analogInput.throttle);
      brake = Math.max(brake, this.analogInput.brake);
      ersBoost = ersBoost || this.analogInput.ersBoost;
      drsToggle = drsToggle || this.analogInput.drsToggle;
    }

    if (settings.controlScheme === 'tilt' && Math.abs(this.gyroSteer) > 0.02) {
      steer = this.gyroSteer;
    }

    const gamepadPollStride = this.isMobileOrTablet ? 180 : 60;
    if (this.gamepadConnected || ++this.gamepadPollCounter % gamepadPollStride === 0) {
      const pads = navigator.getGamepads?.();
      if (pads) {
        let found = false;
        for (const pad of pads) {
          if (!pad || !pad.connected) continue;
          found = true;
          this.gamepadConnected = true;
          const axisX = pad.axes[0] ?? 0;
          if (Math.abs(axisX) > 0.05) {
            steer = -axisX;
          } else if (pad.buttons[14]?.pressed) {
            steer = 1;
          } else if (pad.buttons[15]?.pressed) {
            steer = -1;
          }
          const rt = pad.buttons[7]?.value ?? 0;
          const lt = pad.buttons[6]?.value ?? 0;
          if (rt > 0.05) throttle = Math.max(throttle, rt);
          if (lt > 0.05) brake = Math.max(brake, lt);
          if (pad.buttons[0]?.pressed) throttle = 1;
          if (pad.buttons[1]?.pressed) handbrake = true;
          if (pad.buttons[2]?.pressed) ersBoost = true;
          const camBtn = Boolean(pad.buttons[3]?.pressed);
          if (camBtn && !this.prevGamepadCamBtn) {
            this.handlers.onCycleCamera();
          }
          this.prevGamepadCamBtn = camBtn;
          break;
        }
        if (!found) this.gamepadConnected = false;
      }
    }

    this.inputScratch.throttle = throttle;
    this.inputScratch.brake = brake;
    this.inputScratch.steer = steer;
    this.inputScratch.handbrake = handbrake;
    this.inputScratch.ersBoost = ersBoost;
    this.inputScratch.drsToggle = drsToggle;
    this.inputScratch.boost = boost || this.analogInput.boost;
    return this.inputScratch;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('pointerdown', this.handleGlobalPointerDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    window.removeEventListener('gamepadconnected', this.handleGamepadChange);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadChange);
  }
}
