import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import type { InterstitialAd } from 'react-native-google-mobile-ads';

let ads: typeof import('react-native-google-mobile-ads') | undefined;
try {
  ads = require('react-native-google-mobile-ads');
} catch {
  // Expo Go has no native ads module.
}

export function useInterstitialAd(unitId: string, placement: { enabled: boolean; retryDelayMs: number }) {
  const ready = useRef<InterstitialAd | null>(null);

  useEffect(() => {
    if (!ads || !placement.enabled || (!__DEV__ && Platform.OS !== 'android')) return;
    const { AdEventType, InterstitialAd, TestIds } = ads;
    const ad = InterstitialAd.createForAdRequest(__DEV__ ? TestIds.INTERSTITIAL : unitId, {
      requestNonPersonalizedAdsOnly: true,
    });
    let retry: ReturnType<typeof setTimeout> | undefined;
    const loaded = ad.addAdEventListener(AdEventType.LOADED, () => {
      clearTimeout(retry);
      ready.current = ad;
    });
    const closed = ad.addAdEventListener(AdEventType.CLOSED, () => {
      ready.current = null;
      ad.load();
    });
    const failed = ad.addAdEventListener(AdEventType.ERROR, () => {
      ready.current = null;
      clearTimeout(retry);
      retry = setTimeout(() => ad.load(), placement.retryDelayMs);
    });
    ad.load();
    return () => {
      clearTimeout(retry);
      ready.current = null;
      loaded();
      closed();
      failed();
    };
  }, [unitId, placement]);

  const showAdIfReady = useCallback(async () => {
    const ad = ready.current;
    ready.current = null;
    if (!ad) return;
    try {
      await ad.show();
    } catch {
      // An unavailable ad must never interrupt a successful save.
    }
  }, []);

  return { showAdIfReady };
}
