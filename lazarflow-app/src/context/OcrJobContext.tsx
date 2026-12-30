import { applyJobUpdate, inFlight, mergeServerJobs } from '../lib/ocrJobUpdates';
import { ocrStorageKey } from '../lib/ocrStorage';
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getOcrJobStatus, listOcrJobs } from '../lib/dataService';
import { socketService, JobUpdatePayload } from '../lib/socketService';
import type { LobbySlot } from '../results/services/lobbyReader';
import type { ExtractedAIResult } from '../results/types';

// ─── Types ────────────────────────────────────────────────────────────────────

export type OcrJobStatus = 'uploading' | 'queued' | 'running' | 'done' | 'failed';
export type OcrJobType = 'extract_results' | 'process_lobby';

export interface OcrJob {
  jobId: string;
  jobType: OcrJobType;
  lobbyId: string;
  lobbyName: string;
  status: OcrJobStatus;
  result: any | null;
  error: string | null;
  submittedAt: string;
  isRead: boolean;
}

interface StartJobParams {
  jobId: string;
  jobType: OcrJobType;
  lobbyId: string;
  lobbyName: string;
}

interface OcrJobContextValue {
  jobs: OcrJob[];
  unreadCount: number;
  activeJobsCount: number;
  activeJobForLobby: (lobbyId: string) => OcrJob | null;
  startJob: (params: StartJobParams) => void;
  saveLobbyScan: (lobbyId: string, lobbyName: string, teams: LobbySlot[], expected: number) => void;
  saveDeviceResult: (lobbyId: string, lobbyName: string, teams: ExtractedAIResult[]) => void;
  markAllRead: () => void;
  dismissJob: (jobId: string) => void;
  clearCompletedJobs: () => void;
  clearJob: (lobbyId: string, jobType: OcrJobType) => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────


const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 120_000;

// ─── Context ──────────────────────────────────────────────────────────────────

const OcrJobContext = createContext<OcrJobContextValue | null>(null);

export const useOcrJobs = (): OcrJobContextValue => {
  const ctx = useContext(OcrJobContext);
  if (!ctx) throw new Error('useOcrJobs must be used within OcrJobProvider');
  return ctx;
};

// ─── Provider ─────────────────────────────────────────────────────────────────

// AppNavigator remounts this provider when the authenticated account changes.
export const OcrJobProvider: React.FC<{ accountId?: string | null; children: React.ReactNode }> = ({ accountId, children }) => {
  const storageKey = ocrStorageKey(accountId);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [jobs, setJobs] = useState<OcrJob[]>([]);
  const [restored, setRestored] = useState(false);
  const [background, setBackground] = useState(AppState.currentState === 'background');
  const pollers = useRef(new Map<string, () => void>());

  const updateJob = useCallback((jobId: string, status: string, result?: unknown) => {
    setJobs(prev => {
      const index = prev.findIndex(job => job.jobId === jobId);
      if (index < 0) return prev;
      const updated = applyJobUpdate(prev[index], status, result);
      if (updated === prev[index]) return prev;
      const next = [...prev];
      next[index] = updated;
      return next;
    });
  }, []);

  const handleSocketJobUpdate = useCallback(({ job_id, status, result }: JobUpdatePayload) => {
    updateJob(job_id, status, result);
  }, [updateJob]);

  // ── Initialize socket connection ─────────────────────────────────────────

  useEffect(() => {
    if (!storageKey) return;
    let isMounted = true;
    let retryCount = 0;
    const MAX_RETRIES = 10;

    const initSocket = async () => {
      if (!isMounted) return;
      const connected = await socketService.connect({ onJobUpdate: handleSocketJobUpdate });

      // If not connected and no token, retry after delay
      if (!connected && retryCount < MAX_RETRIES && isMounted) {
        retryCount++;
        setTimeout(initSocket, 2000);
      }
    };

    initSocket();

    return () => {
      isMounted = false;
      socketService.disconnect();
    };
  }, [handleSocketJobUpdate, storageKey]);

  // Restore before fetching the job list so a slow storage read cannot
  // overwrite a newer server response or a job submitted during startup.
  useEffect(() => {
    if (!storageKey) return;
    let cancelled = false;
    AsyncStorage.getItem(storageKey).then(raw => {
      if (!raw || cancelled) return;
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved)) return;
      const valid: OcrJob[] = saved.filter(job => job?.jobId && job.lobbyId)
        .map(job => job.status === 'pending' ? { ...job, status: 'queued' } : job);
      setJobs(prev => [...prev, ...valid.filter(job => !prev.some(current =>
        current.lobbyId === job.lobbyId && current.jobType === job.jobType))]);
    }).catch(() => {}).finally(() => {
      if (!cancelled) setRestored(true);
    });
    return () => { cancelled = true; };
  }, [storageKey]);

  useEffect(() => {
    if (storageKey && restored) {
      AsyncStorage.setItem(storageKey, JSON.stringify(jobs)).catch(() => {});
    }
  }, [jobs, storageKey, restored]);

  // Keep the fallback alive through running events. Stop when a job is
  // completed, replaced or dismissed, and ignore late network responses.
  useEffect(() => {
    if (!storageKey) return;
    const active = new Set(background ? [] : jobs.filter(inFlight).map(job => job.jobId));
    for (const [id, stop] of pollers.current) {
      if (!active.has(id)) {
        stop();
        pollers.current.delete(id);
      }
    }
    for (const id of active) {
      if (pollers.current.has(id)) continue;
      let stopped = false;
      let fetching = false;
      const started = Date.now();
      const tick = async () => {
        if (stopped || AppState.currentState === 'background') return;
        if (Date.now() - started >= POLL_TIMEOUT_MS) {
          updateJob(id, 'failed');
          return;
        }
        if (fetching) return;
        fetching = true;
        try {
          const data = await getOcrJobStatus(id);
          if (!stopped) updateJob(id, data.status, data.result);
        } catch {
          // Retry transient failures on the next tick.
        } finally {
          fetching = false;
        }
      };
      const interval = setInterval(tick, POLL_INTERVAL_MS);
      pollers.current.set(id, () => {
        stopped = true;
        clearInterval(interval);
      });
      tick();
    }
  }, [background, jobs, storageKey, updateJob]);

  useEffect(() => {
    const timers = pollers.current;
    return () => {
      timers.forEach(stop => stop());
      timers.clear();
    };
  }, []);

  const refreshJobsFromServer = useCallback(async () => {
    try {
      const { jobs: rows } = await listOcrJobs(50);
      if (mounted.current && Array.isArray(rows) && rows.length) {
        setJobs(prev => mergeServerJobs(prev, rows));
      }
    } catch {
      // Individual job polls still run if the list is unavailable.
    }
  }, []);

  // Listen for app coming to foreground
  useEffect(() => {
    if (!storageKey) return;

    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      setBackground(nextAppState === 'background');
      if (restored && nextAppState === 'active') {
        refreshJobsFromServer();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    if (restored && AppState.currentState !== 'background') refreshJobsFromServer();

    return () => {
      subscription?.remove();
    };
  }, [refreshJobsFromServer, restored, storageKey]);

  // ── Public API ────────────────────────────────────────────────────────────

  const startJob = useCallback(
    ({ jobId, jobType, lobbyId, lobbyName }: StartJobParams) => {
      const newJob: OcrJob = {
        jobId,
        jobType,
        lobbyId,
        lobbyName,
        status: 'queued',
        result: null,
        error: null,
        submittedAt: new Date().toISOString(),
        isRead: true, // Don't badge until job completes
      };

      setJobs(prev => {
        const filtered = prev.filter(
          j => !(j.lobbyId === lobbyId && j.jobType === jobType),
        );
        return [newJob, ...filtered];
      });
    },
    [],
  );

  // Store completed local results for review after navigation. A device job
  // never gets a server polling timer or a socket subscription.
  const saveDeviceResult = useCallback((lobbyId: string, lobbyName: string, teams: ExtractedAIResult[]) => {
    const result: OcrJob = {
      jobId: `device-${lobbyId}-${Date.now()}`, jobType: 'extract_results', lobbyId, lobbyName,
      status: 'done', result: { teams }, error: null, submittedAt: new Date().toISOString(), isRead: false,
    };
    setJobs(prev => {
      return [result, ...prev.filter(j => j.lobbyId !== lobbyId || j.jobType !== 'extract_results')];
    });
  }, []);

  const saveLobbyScan = useCallback((lobbyId: string, lobbyName: string, teams: LobbySlot[], expected: number) => {
    const result: OcrJob = {
      jobId: `device-lobby-${lobbyId}-${Date.now()}`, jobType: 'process_lobby', lobbyId, lobbyName,
      status: 'done', result: { teams, expected }, error: null, submittedAt: new Date().toISOString(), isRead: false,
    };
    setJobs(prev => [result, ...prev.filter(j => j.lobbyId !== lobbyId || j.jobType !== 'process_lobby')]);
  }, []);

  const markAllRead = useCallback(() => {
    setJobs(prev => {
      return prev.map(j => ({ ...j, isRead: true }));
    });
  }, []);

  const dismissJob = useCallback(
    (jobId: string) => {
      setJobs(prev => {
        return prev.filter(j => j.jobId !== jobId);
      });
    },
    [],
  );

  const clearCompletedJobs = useCallback(() => {
    setJobs(prev => {
      return prev.filter(j => j.status !== 'done' && j.status !== 'failed');
    });
  }, []);

  const clearJob = useCallback(
    (lobbyId: string, jobType: OcrJobType) => {
      setJobs(prev => {
        return prev.filter(j => !(j.lobbyId === lobbyId && j.jobType === jobType));
      });
    },
    [],
  );

  const activeJobForLobby = useCallback(
    (lobbyId: string): OcrJob | null => {
      return (
        jobs.find(j => j.lobbyId === lobbyId && j.jobType === 'extract_results') ?? null
      );
    },
    [jobs],
  );

  const unreadCount = jobs.filter(
    j => !j.isRead && (j.status === 'done' || j.status === 'failed'),
  ).length;

  const activeJobsCount = jobs.filter(inFlight).length;

  return (
    <OcrJobContext.Provider
      value={{
        jobs,
        unreadCount,
        activeJobsCount,
        activeJobForLobby,
        startJob,
        saveDeviceResult,
        saveLobbyScan,
        markAllRead,
        dismissJob,
        clearCompletedJobs,
        clearJob,
      }}
    >
      {children}
    </OcrJobContext.Provider>
  );
};
