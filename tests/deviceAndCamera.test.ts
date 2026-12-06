import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDeviceProfile } from '../src/engine/deviceProfile';
import { computeAspectCompensatedFov } from '../src/rendering/CameraRig';

test('evaluateDeviceProfile identifies portrait and landscape phones cleanly', () => {
  const portraitPhone = evaluateDeviceProfile({
    width: 390,
    height: 844,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    maxTouchPoints: 5,
    anyCoarse: true,
    primaryCoarse: true,
    hasHover: false,
  });

  assert.equal(portraitPhone.isTouchDevice, true);
  assert.equal(portraitPhone.isMobilePhone, true);
  assert.equal(portraitPhone.isTablet, false);
  assert.equal(portraitPhone.isPortrait, true);
  assert.equal(portraitPhone.isLandscapeMobile, false);
  assert.equal(portraitPhone.isCompactHeight, false);
  assert.equal(portraitPhone.isCompactViewport, true);

  const landscapePhone = evaluateDeviceProfile({
    width: 844,
    height: 390,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    maxTouchPoints: 5,
    anyCoarse: true,
    primaryCoarse: true,
    hasHover: false,
  });

  assert.equal(landscapePhone.isTouchDevice, true);
  assert.equal(landscapePhone.isMobilePhone, true);
  assert.equal(landscapePhone.isTablet, false);
  assert.equal(landscapePhone.isPortrait, false);
  assert.equal(landscapePhone.isLandscapeMobile, true);
  assert.equal(landscapePhone.isCompactHeight, true);
  assert.equal(landscapePhone.isCompactViewport, true);
});

test('evaluateDeviceProfile handles iPadOS desktop UA and avoids downgrading touch laptops', () => {
  const ipadDesktopUa = evaluateDeviceProfile({
    width: 1024,
    height: 768,
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15',
    maxTouchPoints: 5,
    anyCoarse: true,
    primaryCoarse: true,
    hasHover: false,
  });

  assert.equal(ipadDesktopUa.isTouchDevice, true);
  assert.equal(ipadDesktopUa.isTablet, true);
  assert.equal(ipadDesktopUa.isMobilePhone, false);
  assert.equal(ipadDesktopUa.isMobileOrTablet, true);

  const windowsTouchLaptop = evaluateDeviceProfile({
    width: 1440,
    height: 900,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    maxTouchPoints: 10,
    anyCoarse: true,
    primaryCoarse: false,
    hasHover: true,
  });

  assert.equal(windowsTouchLaptop.isTouchDevice, false);
  assert.equal(windowsTouchLaptop.isMobilePhone, false);
  assert.equal(windowsTouchLaptop.isTablet, false);
  assert.equal(windowsTouchLaptop.isMobileOrTablet, false);
  assert.equal(windowsTouchLaptop.isCompactViewport, false);
});

test('computeAspectCompensatedFov widens portrait sightlines while preserving widescreen FOV', () => {
  const baseFov = 62;
  const widescreenFov = computeAspectCompensatedFov(baseFov, 16 / 9, 102);
  const tabletFov = computeAspectCompensatedFov(baseFov, 4 / 3, 102);
  const portraitPhoneFov = computeAspectCompensatedFov(baseFov, 390 / 844, 102);

  assert.equal(widescreenFov, baseFov);
  assert.ok(tabletFov > baseFov && tabletFov < 75, `expected mild tablet boost, got ${tabletFov}`);
  assert.ok(
    portraitPhoneFov > 82 && portraitPhoneFov <= 102,
    `expected clamped Vert+ portrait FOV, got ${portraitPhoneFov}`
  );
});
