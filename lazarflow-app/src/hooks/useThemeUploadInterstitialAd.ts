import { AD_UNIT_IDS, AD_PLACEMENTS } from '../config/adConfig';
import { useInterstitialAd } from './useInterstitialAd';

export const useThemeUploadInterstitialAd = () =>
  useInterstitialAd(AD_UNIT_IDS.THEME_UPLOAD_INTERSTITIAL, AD_PLACEMENTS.THEME_UPLOAD_INTERSTITIAL);
