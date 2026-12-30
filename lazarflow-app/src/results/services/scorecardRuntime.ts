import { Asset } from 'expo-asset';
import { Platform } from 'react-native';
import type { InferenceSession } from 'onnxruntime-react-native';
import config from '../../../assets/scorecard/config.json';
import type { Inference } from './scorecardReader';

let loading: Promise<Inference> | undefined;

async function load(): Promise<Inference> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    throw new Error('Open LazarFlow on Android or iOS to scan scorecards.');
  }
  // Load lazily so manual scoring still works in a client without the native runtime.
  const { InferenceSession, Tensor }: typeof import('onnxruntime-react-native') = require('onnxruntime-react-native');
  async function open(moduleId: number): Promise<InferenceSession> {
    const asset = await Asset.fromModule(moduleId).downloadAsync();
    if (!asset.localUri) throw new Error('Missing scorecard model asset.');
    return InferenceSession.create(asset.localUri, { intraOpNumThreads: 2, enableMemPattern: false });
  }
  const detector = await open(require('../../../assets/scorecard/detector.onnx'));
  let recognizer: InferenceSession;
  try {
    recognizer = await open(require('../../../assets/scorecard/recognizer.onnx'));
  } catch (error) {
    await detector.release();
    throw error;
  }
  const sessions = { detector, recognizer };
  return async (model, input, height, width, batch = 1) => {
    const image = new Tensor('float32', input, [batch, 3, height, width]);
    try {
      const outputs = await sessions[model].run({ [config.input]: image });
      const output = outputs[config.output];
      if (!output || output.type !== 'float32' || output.dims[0] !== batch) throw new Error('Unexpected scorecard tensor.');
      return output.data as Float32Array;
    } finally {
      image.dispose();
    }
  };
}

export function prepareScorecardReader(): Promise<Inference> {
  if (!loading) {
    loading = load().catch(() => {
      loading = undefined;
      throw new Error('Please reopen LazarFlow and try again, or enter your results manually.');
    });
  }
  return loading;
}
