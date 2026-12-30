import { Asset } from 'expo-asset';
import { downloadCard } from './teamCards';
import type { InferenceSession } from 'onnxruntime-react-native';
import { readLobbyCard, type LobbySlot } from './lobbyReader';
import type { Inference } from './scorecardReader';

// Keep only one decoded card in memory. Release both native sessions
// when the selection is finished, before the scorecard workflow starts.
export async function scanLobbyCards(
  urls: string[],
  progress: (percent: number) => void,
): Promise<LobbySlot[]> {
  const { InferenceSession, Tensor }: typeof import('onnxruntime-react-native') = require('onnxruntime-react-native');
  async function open(id: number): Promise<InferenceSession> {
    const asset = await Asset.fromModule(id).downloadAsync();
    if (!asset.localUri) throw Error('Missing lobby model');
    return InferenceSession.create(asset.localUri, { intraOpNumThreads: 2, enableMemPattern: false });
  }

  const detector = await open(require('../../../assets/lobbyOcr/det.onnx'));
  let recognizer: InferenceSession | undefined;
  try {
    recognizer = await open(require('../../../assets/lobbyOcr/rec.onnx'));
    const sessions = { detector, recognizer };
    const infer: Inference = async (model, data, height, width) => {
      const input = new Tensor('float32', data, [1, 3, height, width]);
      try {
        const { output } = await sessions[model].run({ input });
        if (output?.type !== 'float32') throw Error('Invalid lobby output');
        try {
          return (output.data as Float32Array).slice();
        } finally {
          output.dispose();
        }
      } finally {
        input.dispose();
      }
    };

    const slots = new Map<number, LobbySlot>();
    // Prefetch one compressed crop while the current card is being recognized.
    // Keep inference sequential so only one decoded bitmap is live at a time.
    const fetchAt = (index: number) => index < urls.length
      ? downloadCard(urls[index]).catch(() => null)
      : null;
    let pending = fetchAt(0);
    for (const [index, url] of urls.entries()) {
      const bytes = await pending;
      pending = fetchAt(index + 1);
      try {
        if (!bytes) continue;
        const team = await readLobbyCard(bytes, url, infer);
        if (!team) continue;
        const previous = slots.get(team.team_number);
        if (!previous || previous.players.filter(Boolean).length < team.players.filter(Boolean).length) {
          slots.set(team.team_number, team);
        }
      } catch {
        // A missing or unreadable card should not discard the other editable slots.
      } finally {
        progress(Math.floor(100 * (index + 1) / urls.length));
      }
    }
    if (![...slots.values()].some(slot => slot.players.some(Boolean))) throw Error('No readable lobby');
    return [...slots.values()];
  } finally {
    await Promise.allSettled([detector.release(), recognizer?.release()]);
  }
}
