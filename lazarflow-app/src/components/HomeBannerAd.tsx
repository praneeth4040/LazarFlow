import React, { useState } from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import { AD_UNIT_IDS, AD_PLACEMENTS } from '../config/adConfig';

let ads: typeof import('react-native-google-mobile-ads') | undefined;
try {
  ads = require('react-native-google-mobile-ads');
} catch {
  // Expo Go has no native ads module.
}

const requestOptions = { requestNonPersonalizedAdsOnly: true };

const HomeBannerAd: React.FC = () => {
  const [adLoaded, setAdLoaded] = useState(false);

  if (!AD_PLACEMENTS.HOME_BANNER.enabled) return null;
  if (!ads || (!__DEV__ && Platform.OS !== 'android')) return null;
  const { BannerAd, BannerAdSize, TestIds } = ads;

  return (
    <View style={[styles.container, !adLoaded && styles.hidden]}>
      <BannerAd
        unitId={__DEV__ ? TestIds.BANNER : AD_UNIT_IDS.HOME_TOURNAMENT_LIST_BANNER}
        size={BannerAdSize.BANNER}
        requestOptions={requestOptions}
        onAdLoaded={() => setAdLoaded(true)}
        onAdFailedToLoad={() => {
          setAdLoaded(false);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginVertical: 8,
  },
  hidden: {
    height: 0,
    overflow: 'hidden',
    marginVertical: 0,
  },
});

export default HomeBannerAd;
