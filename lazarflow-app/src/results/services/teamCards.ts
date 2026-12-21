import { readCard, type Inference, type Reading } from './scorecardReader';
import type { ExtractedAIResult } from '../types';

export interface SeparatedCards {
  cell_request_id?: string;
  cards: { position: number; urls: string[] }[];
}

async function download(url: string) {
  if (!url.startsWith('https://')) throw new Error('Invalid team card URL.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    // Public separator URLs must never receive the API client's bearer token.
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('Could not download a team card.');
    return new Uint8Array(await response.arrayBuffer());
  } finally {
    clearTimeout(timeout);
  }
}

export async function scanCards(
  batch: SeparatedCards,
  infer: Inference,
  progress: (message: string) => void,
  read = async (url: string) => readCard(await download(url), infer),
): Promise<ExtractedAIResult[]> {
  const teams: ExtractedAIResult[] = [];
  const errors: string[] = [];
  let scanned = 0;
  const total = batch.cards.reduce((count, card) => count + card.urls.length, 0);
  for (const card of batch.cards) {
    // One team can appear on multiple screenshots. Never add overlapping kills twice.
    let best: Reading | undefined;
    let score = -Infinity;
    for (const url of card.urls) {
      progress(`Reading card ${++scanned} of ${total} on this device`);
      try {
        const reading = await read(url);
        if (!reading.players.length) continue;
        const complete = reading.players.filter(p => p.name && p.kills !== undefined).length;
        const value = complete * 20 + reading.quality + (reading.rank === card.position ? 1 : 0);
        if (value > score) {
          score = value;
          best = reading;
        }
      } catch (err) {
        if (err instanceof Error) errors.push(err.message);
      }
    }
    const players = best?.players ?? [];
    const rank = best?.rank;
    const reviewReason = !best ? 'Could not read this card. Add the players from the image.'
      : rank !== card.position ? `Check rank. Reader saw ${rank || 'no rank'}, separator returned ${card.position}.`
      : players.some(p => !p.name || p.kills === undefined) ? 'Fill in the missing name or kills.' : undefined;
    teams.push({
      rank: card.position,
      players,
      kills: players.reduce((sum, player) => sum + (player.kills ?? 0), 0),
      verification_urls: card.urls,
      cell_request_id: batch.cell_request_id,
      onDevice: true,
      reviewReason,
    });
  }
  if (!teams.some(t => t.players?.length)) {
    throw new Error(errors.find(s => s.startsWith('Unsupported team card')) ??
      'No team cards could be read. Retry the scan or enter results manually.');
  }
  return teams;
}
