import { useEffect, useState } from 'react';
import {
  DeviceProfile,
  getDeviceProfile,
  refreshDeviceProfile,
  subscribeDeviceProfile,
} from '../engine/deviceProfile';

export function useDeviceProfile(): DeviceProfile {
  const [profile, setProfile] = useState<DeviceProfile>(() => getDeviceProfile());

  useEffect(() => {
    const sync = () => {
      setProfile(refreshDeviceProfile());
    };
    const unsubscribe = subscribeDeviceProfile(setProfile);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.visualViewport?.addEventListener('resize', sync);
    const mq = window.matchMedia?.('(any-pointer: coarse)');
    mq?.addEventListener?.('change', sync);
    sync();

    return () => {
      unsubscribe();
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
      mq?.removeEventListener?.('change', sync);
    };
  }, []);

  return profile;
}
