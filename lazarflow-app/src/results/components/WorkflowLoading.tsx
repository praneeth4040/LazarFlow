import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { LoadingScreen } from '../../shared/components/LoadingScreen';
import AIProcessingBannerAd from '../../components/AIProcessingBannerAd';
import { Theme } from '../../styles/theme';

interface Props {
  matching: boolean;
  phase: string;
  progress: number | null;
  onLeave?: () => void;
}

export function WorkflowLoading({ matching, phase, progress, onLeave }: Props) {
  const { t } = useTranslation();
  const background = phase === 'queued';
  return (
    <>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LoadingScreen
          title={t(matching ? 'results.matchingTeams' : 'results.preparingResults')}
          matching={matching}
          hint={t(background ? 'results.backgroundHint' : 'results.stayHint')}
          percent={phase === 'scanning' && progress != null ? progress : undefined}
        >
          {background && onLeave && (
            <TouchableOpacity accessibilityRole="button" style={styles.action} onPress={onLeave}>
              <ArrowLeft size={17} color={Theme.colors.accentHover} />
              <Text style={styles.label}>{t('results.continueBackground')}</Text>
            </TouchableOpacity>
          )}
        </LoadingScreen>
      </ScrollView>
      <AIProcessingBannerAd />
    </>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 18, minHeight: 48, paddingHorizontal: 18, maxWidth: '95%' },
  label: { flexShrink: 1, color: Theme.colors.accentHover, fontFamily: Theme.fonts.inter.semibold, fontSize: 14 },
});
