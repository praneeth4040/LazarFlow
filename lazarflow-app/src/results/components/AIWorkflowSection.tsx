import React from 'react';
import { View, Text, TouchableOpacity, Image } from 'react-native';
import { Camera, Upload, Plus, X, Check, Info } from 'lucide-react-native';
import { Theme } from '../../styles/theme';
import { styles } from '../styles/calculateResults.styles';

interface LobbyImage {
    uri: string;
}

interface ResultImage {
    uri: string;
}

interface AIWorkflowSectionProps {
    teams: any[];
    lobbyImages: LobbyImage[];
    localLobby?: boolean;
    resultImages: ResultImage[];
    aiPhase: string;
    onPickLobbyImages: () => void;
    onRemoveLobbyImage: (index: number) => void;
    onProcessLobby: () => void;
    onPickResultImages: () => void;
    onRemoveResultImage: (index: number) => void;
    onAIUpload: (images: ResultImage[]) => void;
}

export const AIWorkflowSection: React.FC<AIWorkflowSectionProps> = ({
    teams,
    lobbyImages,
    localLobby,
    resultImages,
    aiPhase,
    onPickLobbyImages,
    onRemoveLobbyImage,
    onProcessLobby,
    onPickResultImages,
    onRemoveResultImage,
    onAIUpload,
}) => {
    return (
        <View style={styles.aiWorkflowContainer}>
            {/* ── Process Lobby Section ──────────────────────── */}
            <View style={styles.workflowSection}>
                <View style={styles.sectionHeaderRow}>
                    <Text style={styles.workflowSectionTitle}>Match Teams</Text>
                    {teams.some(t => t.members && t.members.length > 0) ? (
                        <View style={styles.completedBadgeNew}>
                            <Text style={styles.completedBadgeTextNew}>COMPLETED</Text>
                        </View>
                    ) : (
                        <View style={styles.stepBadgeNew}>
                            <Text style={styles.stepBadgeTextNew}>STEP 1</Text>
                        </View>
                    )}
                </View>

                <View style={styles.workflowCard}>
                    <Text style={styles.workflowInstruction}>
                        {localLobby
                            ? 'Upload full lobby screenshots. The separator returns team cards via public links. Your phone reads the names for you to review.'
                            : 'Upload a lobby screenshot to automatically detect teams and players.'}
                    </Text>

                    {teams.some(t => t.members && t.members.length > 0) ? (
                        <View style={styles.uploadBoxProcessed}>
                            <View style={styles.successIconCircle}>
                                <Check size={32} color="#10b981" />
                            </View>
                            <Text style={styles.processedText}>Lobby Screenshot Processed</Text>
                        </View>
                    ) : (
                        <TouchableOpacity
                            style={styles.uploadBox}
                            onPress={onPickLobbyImages}
                        >
                            {lobbyImages.length > 0 ? (
                                <View style={styles.uploadedImagesGrid}>
                                    {lobbyImages.map((img, idx) => (
                                        <View key={idx} style={styles.miniPreviewContainer}>
                                            <Image source={{ uri: img.uri }} style={styles.miniImage} />
                                            <TouchableOpacity
                                                style={styles.removeMiniImageBtn}
                                                onPress={() => onRemoveLobbyImage(idx)}
                                            >
                                                <X size={12} color="#fff" />
                                            </TouchableOpacity>
                                        </View>
                                    ))}
                                    <TouchableOpacity
                                        style={styles.addMoreMiniBtn}
                                        onPress={onPickLobbyImages}
                                    >
                                        <Plus size={20} color={Theme.colors.accent} />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <>
                                    <View style={styles.uploadIconCircle}>
                                        <Camera size={32} color={Theme.colors.accent} />
                                    </View>
                                    <Text style={styles.uploadBoxText}>Add Lobby Screenshot</Text>
                                </>
                            )}
                        </TouchableOpacity>
                    )}

                    {teams.some(t => t.members && t.members.length > 0) ? (
                        <View style={styles.completedActionBtn}>
                            <Check size={20} color="#cbd5e1" style={{ marginRight: 8 }} />
                            <Text style={styles.completedActionBtnText}>Completed</Text>
                        </View>
                    ) : (
                        <TouchableOpacity
                            style={[styles.primaryActionBtn, lobbyImages.length === 0 && styles.disabledBtn]}
                            onPress={onProcessLobby}
                            disabled={lobbyImages.length === 0}
                        >
                            <Text style={styles.primaryActionBtnText}>{localLobby ? 'Process Lobby' : 'Match Teams'}</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* ── Extract Results Section ─────────────────────── */}
            <View style={styles.workflowSection}>
                <View style={styles.sectionHeaderRow}>
                    <View style={styles.titleWithIcon}>
                        <Text style={styles.workflowSectionTitle}>Extract Results</Text>
                        <Info size={16} color={Theme.colors.textSecondary} style={{ marginLeft: 6 }} />
                    </View>
                    <View style={styles.stepBadgeNew}>
                        <Text style={styles.stepBadgeTextNew}>STEP 2 / MANUAL</Text>
                    </View>
                </View>

                <View style={styles.workflowCard}>
                    {aiPhase === 'done' ? (
                        <View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
                            <View style={styles.successIconCircle}>
                                <Check size={32} color="#10b981" />
                            </View>
                            <Text style={{ color: '#10b981', fontWeight: '700', fontSize: 16 }}>Extraction Complete</Text>
                            <Text style={{ color: Theme.colors.textSecondary, fontSize: 13, textAlign: 'center' }}>
                                Results loaded below — map teams and submit
                            </Text>
                        </View>
                    ) : (
                        /* ── IDLE STATE ─────────────────────────────────── */
                        <>
                            <Text style={styles.workflowInstruction}>
                                Upload match result screens. <Text style={{ color: Theme.colors.accent, fontWeight: 'bold' }}>Standalone extraction</Text> is supported.
                            </Text>

                            <TouchableOpacity
                                style={styles.uploadBox}
                                onPress={onPickResultImages}
                            >
                                {resultImages.length > 0 ? (
                                    <View style={styles.uploadedImagesGrid}>
                                        {resultImages.map((img, idx) => (
                                            <View key={idx} style={styles.miniPreviewContainer}>
                                                <Image source={{ uri: img.uri }} style={styles.miniImage} />
                                                <TouchableOpacity
                                                    style={styles.removeMiniImageBtn}
                                                    onPress={() => onRemoveResultImage(idx)}
                                                >
                                                    <X size={12} color="#fff" />
                                                </TouchableOpacity>
                                            </View>
                                        ))}
                                        <TouchableOpacity
                                            style={styles.addMoreMiniBtn}
                                            onPress={onPickResultImages}
                                        >
                                            <Plus size={20} color={Theme.colors.accent} />
                                        </TouchableOpacity>
                                    </View>
                                ) : (
                                    <>
                                        <View style={styles.uploadIconCircle}>
                                            <Upload size={32} color={Theme.colors.accent} />
                                        </View>
                                        <Text style={styles.uploadBoxText}>Upload Result Screenshots</Text>
                                        <Text style={styles.uploadBoxSubtext}>Select up to 3 screenshots</Text>
                                    </>
                                )}
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[styles.secondaryActionBtn, resultImages.length === 0 && styles.disabledBtn]}
                                onPress={() => onAIUpload(resultImages)}
                                disabled={resultImages.length === 0}
                            >
                                <Text style={styles.secondaryActionBtnText}>Extract From Screenshots</Text>
                            </TouchableOpacity>

                            <Text style={styles.independentModeHint}>
                                Independent mode: Requires manual team mapping
                            </Text>
                        </>
                    )}
                </View>
            </View>
        </View>
    );
};
