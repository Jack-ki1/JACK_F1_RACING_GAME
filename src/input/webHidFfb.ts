export interface FfbTorqueInput {
  frontLeftSlipRad: number;
  frontRightSlipRad: number;
  frontLeftLoadN: number;
  frontRightLoadN: number;
  speedMs: number;
  steerAngleRad: number;
  maxSteerRad: number;
  steerRateRadS?: number;
  onCurb?: boolean;
  barrierImpactStrength?: number;
  ffbGain?: number;
  ffbDamper?: number;
  ffbInvert?: boolean;
  simTimeMs?: number;
}

export interface FfbTorqueResult {
  torqueNm: number;
  normalized: number;
}

const MAX_RACK_TORQUE_NM = 12;

export function computeSteeringFeedbackTorqueNm(input: FfbTorqueInput): FfbTorqueResult {
  const speedAbs = Math.max(0, Math.abs(input.speedMs));
  const gain = Math.max(0, Math.min(1.5, input.ffbGain ?? 0.65));
  if (gain <= 0.001) {
    return { torqueNm: 0, normalized: 0 };
  }

  const leftLoad = Math.max(0, input.frontLeftLoadN);
  const rightLoad = Math.max(0, input.frontRightLoadN);
  const totalFrontLoad = leftLoad + rightLoad;
  const weightedSlip =
    totalFrontLoad > 1
      ? (input.frontLeftSlipRad * leftLoad + input.frontRightSlipRad * rightLoad) / totalFrontLoad
      : (input.frontLeftSlipRad + input.frontRightSlipRad) * 0.5;

  // Pneumatic trail + self-aligning torque peaks around ~7 deg slip and drops gently beyond limit
  const peakSlipRad = 0.125;
  const slipRatio = weightedSlip / peakSlipRad;
  const aligningSaturation = Math.tanh(slipRatio) * (1 - 0.18 * Math.min(1.5, Math.abs(slipRatio)));
  const speedAuthority = Math.min(1, Math.max(0.08, (speedAbs - 1.5) / 18));
  const loadScale = Math.min(1.45, Math.max(0.25, totalFrontLoad / 3200));

  // Self-aligning torque opposes the slip direction to pull the wheel back toward velocity vector
  let torqueNm = -aligningSaturation * loadScale * speedAuthority * 7.8;

  // Speed-scaled gyroscopic + mechanical damping
  const damperGain = Math.max(0, Math.min(1, input.ffbDamper ?? 0.25));
  const steerRate = input.steerRateRadS ?? 0;
  const gyroFactor = Math.min(1, speedAbs / 55);
  torqueNm -= steerRate * (0.28 + 0.55 * gyroFactor) * damperGain * 2.2;

  // Soft steering rack lock near full angle
  const maxSteer = Math.max(0.08, input.maxSteerRad);
  const lockNorm = Math.abs(input.steerAngleRad) / maxSteer;
  if (lockNorm > 0.88) {
    const excess = Math.min(1, (lockNorm - 0.88) / 0.12);
    torqueNm -= Math.sign(input.steerAngleRad) * excess * excess * 4.5;
  }

  // Tactile curb buzz & barrier impact impulse
  if (input.onCurb && speedAbs > 6) {
    const phase = (input.simTimeMs ?? 0) * 0.18;
    torqueNm += Math.sin(phase) * Math.min(1.8, 0.55 + speedAbs * 0.02);
  }
  if ((input.barrierImpactStrength ?? 0) > 0.05) {
    const dir = input.steerAngleRad >= 0 ? -1 : 1;
    torqueNm += dir * Math.min(5.0, (input.barrierImpactStrength ?? 0) * 4.2);
  }

  torqueNm *= gain;
  if (input.ffbInvert) {
    torqueNm = -torqueNm;
  }

  const clampedNm = Math.max(-MAX_RACK_TORQUE_NM, Math.min(MAX_RACK_TORQUE_NM, torqueNm));
  return {
    torqueNm: Number(clampedNm.toFixed(3)),
    normalized: Math.max(-1, Math.min(1, clampedNm / MAX_RACK_TORQUE_NM)),
  };
}

interface HidDeviceLike {
  opened: boolean;
  productName?: string;
  vendorId: number;
  productId: number;
  open: () => Promise<void>;
  close: () => Promise<void>;
  sendReport: (reportId: number, data: BufferSource) => Promise<void>;
}

interface NavigatorWithHid {
  hid?: {
    requestDevice: (opts: { filters: { vendorId?: number }[] }) => Promise<HidDeviceLike[]>;
    getDevices?: () => Promise<HidDeviceLike[]>;
  };
}

const KNOWN_WHEEL_FILTERS = [
  { vendorId: 0x046d }, // Logitech
  { vendorId: 0x044f }, // Thrustmaster
  { vendorId: 0x0eb7 }, // Fanatec
  { vendorId: 0x346e }, // Moza
  { vendorId: 0x0483 }, // Simagic / STM HID
];

let activeDevice: HidDeviceLike | null = null;
let lastSendMs = 0;

export function isWebHidSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as NavigatorWithHid).hid?.requestDevice);
}

export function getFfbDeviceStatus(): { connected: boolean; name: string | null } {
  return {
    connected: Boolean(activeDevice && activeDevice.opened),
    name: activeDevice?.productName ?? (activeDevice ? `USB Wheel (0x${activeDevice.vendorId.toString(16)})` : null),
  };
}

export async function connectFfbWheel(): Promise<{ ok: boolean; name?: string; error?: string }> {
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithHid) : null;
  if (!nav?.hid?.requestDevice) {
    return { ok: false, error: 'WebHID is not supported in this browser.' };
  }
  try {
    let devices = await nav.hid.requestDevice({ filters: KNOWN_WHEEL_FILTERS });
    if (!devices || devices.length === 0) {
      devices = await nav.hid.requestDevice({ filters: [] });
    }
    const dev = devices[0];
    if (!dev) {
      return { ok: false, error: 'No wheel device selected.' };
    }
    if (!dev.opened) {
      await dev.open();
    }
    activeDevice = dev;
    return {
      ok: true,
      name: dev.productName || `USB Wheel (0x${dev.vendorId.toString(16)})`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to connect HID wheel.',
    };
  }
}

export async function disconnectFfbWheel(): Promise<void> {
  if (!activeDevice) return;
  try {
    await sendFfbTorque(0, true);
    if (activeDevice.opened) {
      await activeDevice.close();
    }
  } catch {
    // Ignore device close errors
  } finally {
    activeDevice = null;
  }
}

const ffbReportScratch = new Int16Array(2);

export async function sendFfbTorque(normalizedForce: number, forceImmediate = false): Promise<void> {
  if (!activeDevice || !activeDevice.opened) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!forceImmediate && now - lastSendMs < 16) return;
  lastSendMs = now;

  const clamped = Math.max(-1, Math.min(1, Number.isFinite(normalizedForce) ? normalizedForce : 0));
  const scaled = Math.round(clamped * 10000);
  // Standard USB HID PID Constant Force / Set Effect magnitude packet (report ID 1)
  ffbReportScratch[0] = 1;
  ffbReportScratch[1] = scaled;
  try {
    await activeDevice.sendReport(1, ffbReportScratch.buffer);
  } catch {
    // Fallback to raw magnitude byte packet if descriptor rejects report ID 1
    try {
      const byteBuf = new Uint8Array([scaled & 0xff, (scaled >> 8) & 0xff]);
      await activeDevice.sendReport(0, byteBuf);
    } catch {
      // Device disconnected or unsupported HID PID report
    }
  }
}
