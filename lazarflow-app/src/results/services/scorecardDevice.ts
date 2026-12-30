import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { scanLimits } from './scorecardConcurrency';

export async function scorecardDevice() {
  const heap = Platform.OS === 'android' ? await Device.getMaxMemoryAsync().catch(() => undefined) : undefined;
  const cores = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency;
  const limits = scanLimits(Device.totalMemory, heap, cores);
  const key = `scorecard-workers-v1:${limits.maxWorkers}:${limits.downloads}`;
  const saved = Number(await AsyncStorage.getItem(key).catch(() => null));
  return {
    limits, saved,
    remember: (workers: number) => {
      if (workers !== saved) void AsyncStorage.setItem(key, String(workers)).catch(() => {});
    },
  };
}
