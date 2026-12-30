import type { ImagePickerAsset } from 'expo-image-picker';
import { imagePart } from '../../lib/privateUploads';

const origin = 'https://praneeth4040-freefire-image-separator.hf.space';
const quadrants = ['TL', 'TR', 'BL', 'BR'] as const;

async function separate(image: ImagePickerAsset): Promise<string[]> {
  const body = new FormData();
  body.append('file', imagePart(image, 'lobby') as any);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    // This external service must never receive LazarFlow authorization headers.
    const response = await fetch(origin + '/process_lobby', {
      method: 'POST', body, signal: controller.signal, credentials: 'omit',
    });
    if (!response.ok) throw Error('Lobby separation failed');
    const { team_cell_urls: cells } = await response.json();
    return quadrants.map(key => cells?.[key]).filter((url): url is string =>
      typeof url === 'string' && url.startsWith(origin + '/static/lobbies/'));
  } finally {
    clearTimeout(timer);
  }
}

// Quadrants repeat across screenshots. Only the printed team number identifies a slot.
export async function separateLobbyImages(images: ImagePickerAsset[]) {
  const urls: string[] = [];
  for (let offset = 0; offset < images.length; offset += 3) {
    const batch = await Promise.allSettled(images.slice(offset, offset + 3).map(separate));
    for (const result of batch) {
      if (result.status === 'fulfilled') urls.push(...result.value);
    }
  }
  if (!urls.length) throw Error('No lobby cards returned');
  return urls;
}
