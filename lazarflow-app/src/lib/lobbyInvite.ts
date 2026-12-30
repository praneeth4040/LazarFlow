import { Share } from 'react-native';

// LazarTrack handles authentication and approval. The ID only identifies the lobby.
export function lobbyInviteUrl(lobbyId: string): string {
  const id = lobbyId?.trim();
  if (!id) throw new Error('Missing lobby ID');
  return `https://lazartrack.app/import/lazarflow?lobbyId=${encodeURIComponent(id)}`;
}

export async function shareLobbyInvite(lobbyId: string) {
  const url = lobbyInviteUrl(lobbyId);
  await Share.share({
    title: 'Link lobby to LazarTrack',
    message: `Open this lobby in LazarTrack to review your teams and approve the link.\n\n${url}`,
  });
}
