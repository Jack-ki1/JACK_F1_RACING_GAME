import { GraphicsQuality } from '../types/racing';

export interface DeviceProfile {
  isTouchDevice: boolean;
  isMobilePhone: boolean;
  isTablet: boolean;
  isMobileOrTablet: boolean;
  deviceMemoryGb: number;
  hardwareConcurrency: number;
}

let cachedProfile: DeviceProfile | null = null;

export function getDeviceProfile(): DeviceProfile {
  if (cachedProfile) return cachedProfile;

  if (typeof window === 'undefined') {
    cachedProfile = {
      isTouchDevice: false,
      isMobilePhone: false,
      isTablet: false,
      isMobileOrTablet: false,
      deviceMemoryGb: 8,
      hardwareConcurrency: 8,
    };
    return cachedProfile;
  }

  const coarse = Boolean(window.matchMedia?.('(any-pointer: coarse)').matches);
  const touchPts = navigator.maxTouchPoints ?? 0;
  const uaMobile = /Android|iPhone|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent
  );
  const uaTablet = /iPad|Tablet|PlayBook|Silk/i.test(navigator.userAgent);
  const isTouchDevice = coarse || touchPts > 0 || uaMobile || uaTablet;

  const shortSide = Math.min(window.innerWidth || 1024, window.innerHeight || 768);
  const isMobilePhone = isTouchDevice && (shortSide < 640 || (uaMobile && !uaTablet && shortSide < 768));
  const isTablet = isTouchDevice && !isMobilePhone;

  const nav = navigator as Navigator & { deviceMemory?: number };
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : isMobilePhone ? 4 : 8;
  const hardwareConcurrency = navigator.hardwareConcurrency || (isMobilePhone ? 4 : 8);

  cachedProfile = {
    isTouchDevice,
    isMobilePhone,
    isTablet,
    isMobileOrTablet: isMobilePhone || isTablet,
    deviceMemoryGb,
    hardwareConcurrency,
  };
  return cachedProfile;
}

export function getRecommendedPixelRatio(
  quality: GraphicsQuality,
  isSoftwareGl: boolean,
  profile = getDeviceProfile()
): number {
  if (isSoftwareGl) return 1;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  if (quality === 'Performance') {
    return profile.isMobilePhone ? Math.min(dpr, 0.95) : 1;
  }
  if (quality === 'High') {
    if (profile.isMobilePhone) return Math.min(dpr, 1.45);
    if (profile.isTablet) return Math.min(dpr, 1.65);
    return Math.min(dpr, 2);
  }
  // Auto
  if (profile.isMobilePhone) return Math.min(dpr, 1.15);
  if (profile.isTablet) return Math.min(dpr, 1.35);
  return Math.min(dpr, 1.75);
}

export function shouldUseAntialias(
  isSoftwareGl: boolean,
  profile = getDeviceProfile()
): boolean {
  if (isSoftwareGl) return false;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  // High-DPR touchscreens waste massive TBDR tile bandwidth on 4x MSAA
  if (profile.isMobilePhone && dpr >= 1.5) return false;
  if (profile.isTablet && dpr >= 2.0) return false;
  return true;
}

export function shouldEnableShadows(
  quality: GraphicsQuality,
  isSoftwareGl: boolean,
  profile = getDeviceProfile()
): boolean {
  if (isSoftwareGl || quality === 'Performance') return false;
  if (quality === 'High') return true;
  // In Auto, skip directional shadow pass on phones (cars still use crisp radial contact shadows)
  return !profile.isMobilePhone;
}

export function getRecommendedAnisotropy(
  maxSupported: number,
  profile = getDeviceProfile()
): number {
  if (profile.isMobilePhone) return Math.min(maxSupported, 2);
  if (profile.isTablet) return Math.min(maxSupported, 4);
  return Math.min(maxSupported, 8);
}
