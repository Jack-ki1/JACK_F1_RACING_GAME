import { GameSettings, TireCompound } from '../../types/racing';
import { InputController } from '../InputController';
import { CarInputState } from '../carPhysics';

export interface InputServiceCallbacks {
  onUnlockAudio: () => void;
  getSettings: () => GameSettings;
  isRacing: () => boolean;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onTriggerPit: () => void;
  onAdjustSteeringSensitivity: (delta: number) => void;
  onToggleMute: () => void;
  onToggleHud: () => void;
  onTriggerFlashback?: () => void;
  onSelectPitCompound?: (compound: TireCompound) => void;
}

export class InputService {
  private readonly controller: InputController;

  constructor(isMobileOrTablet: boolean, callbacks: InputServiceCallbacks) {
    this.controller = new InputController(isMobileOrTablet, callbacks);
  }

  public sample(): CarInputState {
    return this.controller.sample();
  }

  public clearInputs(): void {
    this.controller.clearInputs();
  }

  public setIsMobileOrTablet(val: boolean): void {
    this.controller.setIsMobileOrTablet(val);
  }

  public isGamepadConnected(): boolean {
    return this.controller.isGamepadConnected();
  }

  public isMouseSteerActive(): boolean {
    return this.controller.isMouseSteerActive();
  }

  public setMouseSteerActive(active: boolean): void {
    this.controller.setMouseSteerActive(active);
  }

  public getLastSampledInput(): CarInputState {
    return this.controller.getLastSampledInput();
  }

  public triggerRumble(weak: number, strong: number, durationMs: number): void {
    this.controller.triggerRumble(weak, strong, durationMs);
  }

  public setTouchInput(patch: {
    throttle?: boolean;
    brake?: boolean;
    steerLeft?: boolean;
    steerRight?: boolean;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }): void {
    this.controller.setTouchInput(patch);
  }

  public setAnalogInput(patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }): void {
    this.controller.setAnalogInput(patch);
  }

  public dispose(): void {
    this.controller.dispose();
  }
}
