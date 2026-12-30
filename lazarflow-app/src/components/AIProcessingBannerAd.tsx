import { memo, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AD_UNIT_IDS, AD_PLACEMENTS } from '../config/adConfig';

let ads: typeof import('react-native-google-mobile-ads') | undefined;
try {
  ads = require('react-native-google-mobile-ads');
} catch {
  // Expo Go has no native ads module.
}

const requestOptions = { requestNonPersonalizedAdsOnly: true };

// Keep one native banner mounted as progress and job phases change.
function AIProcessingBannerAd() {
  const [failed, setFailed] = useState(false);
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();

  if (!ads || !AD_PLACEMENTS.AI_PROCESSING_BANNER.enabled || !focused || failed) return null;
  if (width - left - right < 320 || (!__DEV__ && Platform.OS !== 'android')) return null;

  const { BannerAd, BannerAdSize, TestIds } = ads;
  return (
    <View style={styles.container}>
      <BannerAd
        unitId={__DEV__ ? TestIds.BANNER : AD_UNIT_IDS.AI_PROCESSING_BANNER}
        size={BannerAdSize.BANNER}
        requestOptions={requestOptions}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 74,
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#DFEAFA',
  },
});

export default memo(AIProcessingBannerAd);
