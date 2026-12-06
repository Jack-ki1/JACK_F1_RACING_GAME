import { GraphicsQuality } from '../types/racing';

export interface DeviceProfile {
  isTouchDevice: boolean;
  isMobilePhone: boolean;
  isTablet: boolean;
  isMobileOrTablet: boolean;
  isPortrait: boolean;
  isLandscapeMobile: boolean;
  isCompactHeight: boolean;
  isCompactViewport: boolean;
  viewportWidth: number;
  viewportHeight: number;
  deviceMemoryGb: number;
  hardwareConcurrency: number;
}

export interface DeviceProbeInput {
  width: number;
  height: number;
  userAgent: string;
  maxTouchPoints: number;
  anyCoarse: boolean;
  primaryCoarse: boolean;
  hasHover: boolean;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
}

let cachedProfile: DeviceProfile | null = null;
const profileListeners = new Set<(p: DeviceProfile) => void>();

export function evaluateDeviceProfile(input: DeviceProbeInput): DeviceProfile {
  const viewportWidth = Math.max(1, Math.round(input.width || 1024));
  const viewportHeight = Math.max(1, Math.round(input.height || 768));
  const shortSide = Math.min(viewportWidth, viewportHeight);
  const isPortrait = viewportHeight > viewportWidth;

  const ua = input.userAgent || '';
  const uaPhone = /iPhone|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    (/Android/i.test(ua) && /Mobile/i.test(ua));
  const isIpadOsDesktopUa = /Macintosh/i.test(ua) && input.maxTouchPoints > 1;
  const uaTablet =
    /iPad|Tablet|PlayBook|Silk/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua)) ||
    isIpadOsDesktopUa;

  // Distinguish genuine phones/tablets from touch-enabled Windows/Mac laptops that have fine trackpads/mice
  const primaryTouchOnly = input.primaryCoarse || (!input.hasHover && input.maxTouchPoints > 0);
  const isTouchDevice =
    uaPhone ||
    uaTablet ||
    primaryTouchOnly ||
    (input.anyCoarse && shortSide < 900);

  const isMobilePhone =
    (uaPhone && shortSide < 768) ||
    (isTouchDevice && !uaTablet && shortSide < 560);

  const isTablet =
    (uaTablet && !isMobilePhone) ||
    (isTouchDevice && !isMobilePhone && shortSide < 1024);

  const isMobileOrTablet = isMobilePhone || isTablet;
  const isLandscapeMobile = isMobilePhone && viewportWidth > viewportHeight;
  const isCompactHeight = viewportHeight <= 520 || isLandscapeMobile;
  const isCompactViewport = isMobilePhone || viewportWidth < 768 || isCompactHeight;

  const deviceMemoryGb =
    typeof input.deviceMemoryGb === 'number'
      ? input.deviceMemoryGb
      : isMobilePhone
        ? 4
        : 8;
  const hardwareConcurrency =
    input.hardwareConcurrency || (isMobilePhone ? 4 : 8);

  return {
    isTouchDevice,
    isMobilePhone,
    isTablet,
    isMobileOrTablet,
    isPortrait,
    isLandscapeMobile,
    isCompactHeight,
    isCompactViewport,
    viewportWidth,
    viewportHeight,
    deviceMemoryGb,
    hardwareConcurrency,
  };
}

function readBrowserDeviceProfile(): DeviceProfile {
  if (typeof window === 'undefined') {
    return {
      isTouchDevice: false,
      isMobilePhone: false,
      isTablet: false,
      isMobileOrTablet: false,
      isPortrait: false,
      isLandscapeMobile: false,
      isCompactHeight: false,
      isCompactViewport: false,
      viewportWidth: 1024,
      viewportHeight: 768,
      deviceMemoryGb: 8,
      hardwareConcurrency: 8,
    };
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const vv = window.visualViewport;
  const width = vv?.width || window.innerWidth || 1024;
  const height = vv?.height || window.innerHeight || 768;

  return evaluateDeviceProfile({
    width,
    height,
    userAgent: navigator.userAgent || '',
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    anyCoarse: Boolean(window.matchMedia?.('(any-pointer: coarse)').matches),
    primaryCoarse: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
    hasHover: Boolean(window.matchMedia?.('(hover: hover)').matches),
    deviceMemoryGb: nav.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
  });
}

export function getDeviceProfile(): DeviceProfile {
  if (!cachedProfile) {
    cachedProfile = readBrowserDeviceProfile();
  }
  return cachedProfile;
}

export function refreshDeviceProfile(): DeviceProfile {
  const next = readBrowserDeviceProfile();
  const prev = cachedProfile;
  cachedProfile = next;
  if (
    !prev ||
    prev.isTouchDevice !== next.isTouchDevice ||
    prev.isMobilePhone !== next.isMobilePhone ||
    prev.isTablet !== next.isTablet ||
    prev.isPortrait !== next.isPortrait ||
    prev.isLandscapeMobile !== next.isLandscapeMobile ||
    prev.isCompactHeight !== next.isCompactHeight ||
    prev.isCompactViewport !== next.isCompactViewport ||
    prev.viewportWidth !== next.viewportWidth ||
    prev.viewportHeight !== next.viewportHeight
  ) {
    profileListeners.forEach((cb) => cb(next));
  }
  return next;
}

export function subscribeDeviceProfile(listener: (p: DeviceProfile) => void): () => void {
  profileListeners.add(listener);
  return () => {
    profileListeners.delete(listener);
  };
}

export function getRecommendedPixelRatio(
  quality: GraphicsQuality,
  isSoftwareGl: boolean,
  profile = getDeviceProfile()
): number {
  if (isSoftwareGl) return 1;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  if (quality === 'Performance') {
    return profile.isMobilePhone ? Math.min(dpr, 0.9) : 1;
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
