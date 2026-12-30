import { AD_UNIT_IDS, AD_PLACEMENTS } from '../config/adConfig';
import { useInterstitialAd } from './useInterstitialAd';

export const useResultsInterstitialAd = () =>
  useInterstitialAd(AD_UNIT_IDS.RESULTS_SAVE_INTERSTITIAL, AD_PLACEMENTS.RESULTS_INTERSTITIAL);
