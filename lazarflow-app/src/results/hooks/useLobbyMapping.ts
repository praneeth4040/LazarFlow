import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { separateLobbyImages } from '../services/lobbySeparator';
import { scanLobbyCards } from '../services/lobbyRuntime';
import { extractApiErrorMessage } from '../../lib/apiClient';
import * as ImagePicker from 'expo-image-picker';
import { lobbyRepository } from '../../shared/infrastructure/repositories/LobbyRepository';
import { CustomAlert as Alert } from '../../lib/AlertService';
import { submitProcessLobbyJob } from '../../lib/dataService';
import { useOcrJobs } from '../../context/OcrJobContext';
import { ProcessedSlot, LobbyData } from '../types';

export type LobbyProcessPhase = 'idle' | 'scanning' | 'uploading' | 'queued' | 'done' | 'error';

export const useLobbyMapping = (lobby: LobbyData, teams: any[], fetchLobbyData: () => void) => {
  const ocrJobCtx = useOcrJobs();
  const [lobbyImages, setLobbyImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [lobbyPhase, setLobbyPhase] = useState<LobbyProcessPhase>('idle');
  const [lobbyJobStatus, setLobbyJobStatus] = useState<string | null>(null);
  const [processedSlots, setProcessedSlots] = useState<ProcessedSlot[]>([]);
  const [showSlotMapping, setShowSlotMapping] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [lobbyProgress, setLobbyProgress] = useState(0);
  const localLobby = (Platform.OS === 'android' || Platform.OS === 'ios') && (lobby?.game || 'freeFire').toLowerCase().replace(/ /g, '') === 'freefire';
  const scanning = useRef(false);

  /** Convenience boolean kept for any remaining callers */
  const processingLobby = lobbyPhase === 'scanning' || lobbyPhase === 'uploading' || lobbyPhase === 'queued';

  // Always keep a fresh reference to teams so the effect never captures a stale empty array
  const teamsRef = useRef(teams);
  teamsRef.current = teams;

  // Track which job we've already processed to avoid double-processing
  const processedJobIdRef = useRef<string | null>(null);

  // ── Watch context for process_lobby job completion ────────────────────────
  useEffect(() => {
    // Other jobs can refresh while these images are still uploading.
    if (!lobby?.id || scanning.current || lobbyPhase === 'uploading') return;
    const job = ocrJobCtx.jobs.find(
      j => j.lobbyId === lobby.id && j.jobType === 'process_lobby',
    );

    // If job no longer exists but we have local state, reset it
    // This handles the case where user dismissed/submitted results
    if (!job && (processedSlots.length > 0 || showSlotMapping || lobbyPhase !== 'idle')) {
      setProcessedSlots([]);
      setShowSlotMapping(false);
      setLobbyPhase('idle');
      setLobbyJobStatus(null);
      processedJobIdRef.current = null;
      return;
    }

    if (!job) return;

    setLobbyJobStatus(job.status);

    if (job.status === 'running' || job.status === 'queued' || job.status === 'uploading') {
      setLobbyPhase('queued');
    }

    if (job.status === 'done' && job.jobId !== processedJobIdRef.current) {
      processedJobIdRef.current = job.jobId;

      const rawSlots: any[] = Array.isArray(job.result)
        ? job.result
        : (job.result?.teams ?? []);

      if (rawSlots.length === 0) {
        setLobbyPhase('error');
        Alert.alert('Error', 'No slots identified in the screenshots. Please try again.');
        return;
      }

      const formattedSlots: ProcessedSlot[] = rawSlots
        .map((item: any, index: number) => {
          const slotNum = item.team_number ?? item.slot ?? item.position ?? (index + 1);
          const players = (item.players ?? []).map((p: any) =>
            typeof p === 'object' ? p.name : p,
          );
          // Use teamsRef.current so we always read the latest teams, never a stale snapshot
          const currentTeams = teamsRef.current;
          const matchedTeam = currentTeams.find(
            t => Number(t.respective_slotlist_postion) === Number(slotNum) ||
                 String(t.respective_slotlist_postion) === String(slotNum)
          );
          return {
            slot: slotNum,
            players,
            mappedTeamId: matchedTeam ? matchedTeam.id : null,
            url: item.url || (item.verification_urls && item.verification_urls.length > 0 ? item.verification_urls[0] : undefined),
          };
        })
        .sort((a, b) => (Number(a.slot) || 0) - (Number(b.slot) || 0));

      setProcessedSlots(formattedSlots);
      setLobbyPhase('done');
      setShowSlotMapping(true);
      if (job.result?.expected) {
        const warning = formattedSlots.length < job.result.expected
          ? ' Some cards were missing, unreadable or repeated.' : '';
        Alert.alert('On-device scan complete',
          `Found ${formattedSlots.length} slots.${warning} Check team assignments and player names before saving.`);
        return;
      }
      Alert.alert(
        'Lobby Processed',
        `Successfully identified ${formattedSlots.length} slots. You can now map them to teams.`,
      );
    }

    if (job.status === 'failed' && job.jobId !== processedJobIdRef.current) {
      processedJobIdRef.current = job.jobId;
      setLobbyPhase('error');
      Alert.alert(
        'Error',
        'We couldn’t match the teams. Try a clearer screenshot or assign teams manually.',
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocrJobCtx.jobs, lobby?.id]);

  const handlePickLobbyImages = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: localLobby ? 1 : 0.8,
    });

    if (!result.canceled) {
      setLobbyImages(prev => [...prev, ...result.assets]);
    }
  };

  const handleRemoveLobbyImage = (index: number) => {
    setLobbyImages(prev => prev.filter((_, i) => i !== index));
  };

  const handleProcessLobby = async () => {
    if (lobbyImages.length === 0) {
      Alert.alert('Error', 'Please select lobby screenshots first');
      return;
    }

    if (processingLobby || scanning.current || !lobby?.id) return;
    if (localLobby) {
      scanning.current = true;
      setLobbyProgress(0);
      setLobbyPhase('uploading');
      let separated = false;
      try {
        const urls = await separateLobbyImages(lobbyImages);
        separated = true;
        setLobbyPhase('scanning');
        const slots = await scanLobbyCards(urls, setLobbyProgress);
        scanning.current = false;
        ocrJobCtx.saveLobbyScan(lobby.id, lobby.name ?? 'Lobby', slots, lobbyImages.length * 4);
      } catch {
        setLobbyPhase('error');
        Alert.alert('Could not scan lobby',
          separated
            ? 'Could not read the team cards. Try clearer screenshots or assign teams manually.'
            : 'Could not separate the screenshots. Check your connection and try full lobby screenshots.');
      } finally {
        scanning.current = false;
      }
      return;
    }

    try {
      // 1. Submit job — returns instantly (HTTP 202)
      setLobbyPhase('uploading');
      const { job_id } = await submitProcessLobbyJob(lobby.id, lobbyImages);

      if (!job_id) throw new Error();

      // 2. Hand off to global context — polling continues even if user navigates away
      ocrJobCtx.startJob({
        jobId: job_id,
        jobType: 'process_lobby',
        lobbyId: lobby.id,
        lobbyName: (lobby as any).name ?? 'Lobby',
      });

      setLobbyPhase('queued');
      // The useEffect above will react when the context job transitions to done/failed
    } catch (err: any) {
      setLobbyPhase('error');
      Alert.alert(
        'Error',
        extractApiErrorMessage(err, 'Try a clearer screenshot or assign teams manually.'),
      );
    }
  };

  const handleUpdateSlotMapping = (slotIndex: number, teamId: string | null) => {
    const updatedSlots = [...processedSlots];
    if (!updatedSlots[slotIndex]) return;   // stale index — nothing to map
    updatedSlots[slotIndex].mappedTeamId = teamId;
    setProcessedSlots(updatedSlots);
  };

  const handleUpdatePlayerName = (slotIndex: number, playerIndex: number, newName: string) => {
    setProcessedSlots(current => current.map((slot, i) => i !== slotIndex ? slot : {
      ...slot, players: slot.players.map((name, j) => j === playerIndex ? newName : name),
    }));
  };

  const handleSaveSlotMappings = async () => {
    setSubmitting(true);
    try {
      const updates = [];
      const teamIds = new Set<string>();
      for (const slot of processedSlots) {
        if (!slot.mappedTeamId) continue;
        const names = slot.players.map(name => name?.trim()).filter(Boolean);
        if (!names.length) continue;
        if (teamIds.has(slot.mappedTeamId)) {
          Alert.alert('Check mappings', 'Assign each team to only one slot.');
          return;
        }
        teamIds.add(slot.mappedTeamId);
        updates.push({
          id: slot.mappedTeamId,
          members: names.map(name => ({ name, kills: 0, wwcd: 0, matches_played: 0 })),
        });
      }
      if (!updates.length) {
        Alert.alert('Check mappings', 'Map at least one team with a player name.');
        return;
      }

      const saved = await lobbyRepository.batchUpdateTeamMembers(lobby.id, updates);
      const savedIds = new Set(Array.isArray(saved) ? saved.map(team => team.id) : []);
      if (updates.some(team => !savedIds.has(team.id))) {
        Alert.alert('Check mappings', 'Some teams could not be saved. Review the mappings and try again.');
        return;
      }

      const currentStatus = (lobby as any).status?.toLowerCase() || '';
      if (currentStatus === 'setup' || !currentStatus) {
        try {
          await lobbyRepository.updateLobby(lobby.id, { status: 'active' });
        } catch (statusErr: any) {
        }
      }

      Alert.alert('Success', 'Team mappings saved. Slots without player names were left unchanged.');
      ocrJobCtx.clearJob(lobby.id, 'process_lobby');
      setShowSlotMapping(false);
      if (fetchLobbyData) fetchLobbyData();
    } catch (err) {
      Alert.alert('Error', extractApiErrorMessage(err, 'Failed to save team member mappings'));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    lobbyImages,
    localLobby,
    lobbyProgress,
    // Phase-aware fields
    lobbyPhase,
    lobbyJobStatus,
    // Convenience boolean for backward compatibility
    processingLobby,
    processedSlots,
    showSlotMapping,
    submitting,
    setShowSlotMapping,
    handlePickLobbyImages,
    handleRemoveLobbyImage,
    handleProcessLobby,
    handleUpdateSlotMapping,
    handleUpdatePlayerName,
    handleSaveSlotMappings,
  };
};
