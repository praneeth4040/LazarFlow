import React from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity } from 'react-native';
import { Trophy } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Theme } from '../../styles/theme';
import LobbyCard from './LobbyCard';
import { DashboardTabProps, Lobby } from '../types';
import HomeBannerAd from '../../components/HomeBannerAd';
import { AD_PLACEMENTS } from '../../config/adConfig';

interface HomeTabProps extends DashboardTabProps {
    lobbies: Lobby[];
    refreshing: boolean;
    onRefresh: () => void;
    onViewAll: () => void;
    onCalculate: (lobby: Lobby) => void;
    onRender: (lobbyId: string) => void;
    onEdit: (lobby: Lobby) => void;
    onDelete: (lobby: Lobby) => void;
    onEnd: (lobby: Lobby) => void;
    onManageTeams: (lobby: Lobby) => void;
    onShare?: (lobby: Lobby) => void;
}

const HomeTab: React.FC<HomeTabProps> = ({ 
    lobbies, 
    refreshing, 
    onRefresh, 
    activeSettingsId, 
    toggleSettings, 
    onViewAll,
    onCalculate,
    onRender,
    onEdit,
    onDelete,
    onEnd,
    onManageTeams,
    onShare,
}) => {
    const { t } = useTranslation();
    return (
        <ScrollView
            style={styles.content}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Theme.colors.accent} />}
            onScroll={() => activeSettingsId && toggleSettings(null)}
            scrollEventThrottle={16}
        >
            {/* Greeting Section */}
            <View style={styles.greetingSection}>
                <Text style={styles.welcomeTitle}>{t('dashboard.welcome')}</Text>
            </View>

            <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>{t('dashboard.recentLobbies')}</Text>
                  <TouchableOpacity onPress={onViewAll}>
                      <Text style={styles.viewAllText}>{t('dashboard.viewAll')}</Text>
                  </TouchableOpacity>
              </View>

            {lobbies.length > 0 ? (
                lobbies.slice(0, 5).map((lobby, index) => (
                    <React.Fragment key={lobby.id}>
                        <LobbyCard 
                            lobby={lobby}
                            index={index}
                            activeSettingsId={activeSettingsId}
                            toggleSettings={toggleSettings}
                            onCalculate={onCalculate}
                            onRender={onRender}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            onEnd={onEnd}
                            onManageTeams={onManageTeams}
                            onShare={onShare}
                        />
                        {/* Banner ad inserted after the configured index */}
                        {index === AD_PLACEMENTS.HOME_BANNER.insertAfterIndex && <HomeBannerAd />}
                    </React.Fragment>
                ))
            ) : (
                <View style={styles.emptyState}>
                    <Trophy size={48} color="#334155" />
                    <Text style={styles.emptyText}>No active lobbies</Text>
                </View>
            )}

             <View style={{ height: 80 }} />
        </ScrollView>
    );
};

const styles = StyleSheet.create({
    content: {
        flex: 1,
        padding: 16,
        backgroundColor: Theme.colors.secondary,
    },
    greetingSection: {
        marginBottom: 24,
    },
    welcomeTitle: {
        fontSize: 24,
        fontFamily: Theme.fonts.outfit.bold,
        color: Theme.colors.textPrimary,
        marginBottom: 4,
    },
    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    sectionTitle: {
        fontSize: 18,
        fontFamily: Theme.fonts.outfit.bold,
        color: Theme.colors.textPrimary,
    },
    viewAllText: {
        fontSize: 14,
        fontFamily: Theme.fonts.outfit.semibold,
        color: Theme.colors.accent,
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 40,
    },
    emptyText: {
        color: Theme.colors.textSecondary,
        fontSize: 16,
        marginTop: 10,
    },
});

export default HomeTab;
