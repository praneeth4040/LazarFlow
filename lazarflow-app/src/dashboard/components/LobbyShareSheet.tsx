import React, { useRef, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Share2, X } from 'lucide-react-native';
import { shareLobbyInvite } from '../../lib/lobbyInvite';
import { Theme } from '../../styles/theme';
import type { Lobby } from '../types';

type Props = { lobby: Lobby; onClose: () => void };

const steps = [
  'Share the lobby link with your teams.',
  'Players sign in to LazarTrack, pick their team and approve the link.',
  'They can then track rankings, kills and points.',
];

export function LobbyShareSheet({ lobby, onClose }: Props) {
  const { bottom } = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sharing = useRef(false);
  const touchStart = useRef(0);

  async function share() {
    if (sharing.current) return;
    sharing.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await shareLobbyInvite(lobby.id);
      onClose();
    } catch {
      sharing.current = false;
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <Modal transparent animationType="slide" onRequestClose={onClose} visible>
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={[s.sheet, { paddingBottom: Math.max(bottom, 16) }]}>
          <View
            style={s.gripArea}
            onStartShouldSetResponder={() => true}
            onResponderGrant={e => { touchStart.current = e.nativeEvent.pageY; }}
            onResponderRelease={e => {
              if (e.nativeEvent.pageY - touchStart.current > 40) onClose();
            }}
          >
            <View style={s.grip} />
          </View>
          <ScrollView bounces={false}>
            <View style={s.header}>
              <Image style={s.logo} source={require('../../../assets/lazartrack.png')} />
              <View style={s.heading}>
                <Text accessibilityRole="header" style={s.title}>Share with LazarTrack</Text>
                <Text numberOfLines={2} style={s.name}>{lobby.name}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}>
                <X size={21} color={Theme.colors.textSecondary} />
              </Pressable>
            </View>
            <View style={s.preview}>
              <Image
                source={require('../../../assets/lazartrack-demo.png')}
                style={s.dashboard}
                resizeMethod="resize"
                fadeDuration={0}
                accessibilityLabel="Example LazarTrack dashboard showing team rankings, kills and points"
              />
            </View>
            <View style={s.steps}>
              {steps.map((step, index) => (
                <View key={step} style={s.step}>
                  <View style={s.badge}>
                    <Text style={s.number}>{index + 1}</Text>
                  </View>
                  <Text style={s.body}>{step}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
          {failed && <Text accessibilityRole="alert" style={s.error}>Couldn’t share the link. Please try again.</Text>}
          <Pressable accessibilityRole="button" disabled={busy} onPress={share}
            style={({ pressed }) => [s.action, (pressed || busy) && s.pressed]}>
            <Share2 size={19} color={Theme.colors.primary} />
            <Text style={s.actionText}>Share link</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={s.cancel}>
            <Text style={s.cancelText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const { colors, fonts } = Theme;
const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(12, 20, 36, 0.45)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '90%', paddingHorizontal: 22 },
  gripArea: { height: 36, justifyContent: 'center', alignItems: 'center' },
  grip: { height: 4, width: 42, borderRadius: 2, backgroundColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 44, height: 44, borderRadius: 12, resizeMode: 'contain' },
  heading: { flex: 1 },
  title: { fontFamily: fonts.outfit.semibold, fontSize: 21, color: colors.textPrimary },
  name: { fontFamily: fonts.inter.medium, fontSize: 14, color: colors.textSecondary, marginTop: 3 },
  close: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
  // Frame only the dashboard below the browser toolbar in the supplied screenshot.
  preview: { marginTop: 16, width: '100%', aspectRatio: 2940 / 1660, overflow: 'hidden', borderRadius: 12, backgroundColor: colors.secondary },
  dashboard: { position: 'absolute', bottom: 0, left: 0, width: '100%', height: '115.18%', resizeMode: 'cover' },
  steps: { gap: 12, paddingVertical: 18 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  badge: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#E8F0FE' },
  number: { fontFamily: fonts.inter.semibold, fontSize: 13, color: colors.accentHover },
  body: { flex: 1, fontFamily: fonts.inter.regular, fontSize: 15, lineHeight: 22, color: colors.textPrimary },
  error: { color: colors.danger, marginBottom: 12 },
  action: { borderRadius: 14, paddingVertical: 16, backgroundColor: colors.accent, flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.75 },
  actionText: { fontFamily: fonts.inter.semibold, fontSize: 16, color: colors.primary },
  cancel: { alignItems: 'center', paddingVertical: 15 },
  cancelText: { fontFamily: fonts.inter.medium, fontSize: 15, color: colors.textSecondary },
});
