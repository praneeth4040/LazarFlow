import type { OcrJob } from '../context/OcrJobContext';

export function inFlight(job: OcrJob) {
  return job.status === 'running' || job.status === 'queued' || job.status === 'uploading';
}

// Socket messages, polls and foreground refreshes can arrive out of order.
export function applyJobUpdate(job: OcrJob, status: string, result?: unknown): OcrJob {
  if (!inFlight(job)) return job;
  if (status === 'running' && job.status !== status) return { ...job, status };
  if (status === 'done' || status === 'failed') {
    return { ...job, status, result: status === 'done' ? result ?? null : null, error: null, isRead: false };
  }
  return job;
}

interface ServerJob {
  id: string;
  job_type: string;
  lobby_id: string;
  lobby_name?: string;
  created_at: string;
  status: string;
  result?: unknown;
}

export function mergeServerJobs(local: OcrJob[], rows: ServerJob[]): OcrJob[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  const merged = local.map(job => {
    const row = byId.get(job.jobId);
    return row ? applyJobUpdate(job, row.status, row.result) : job;
  });

  // The server lists newest first. Do not resurrect dismissed reviews or
  // replace a newer submission for the same lobby with an older attempt.
  for (const row of rows) {
    if (!row.lobby_id || !row.id || !['pending', 'queued', 'running', 'uploading'].includes(row.status)) continue;
    const jobType = row.job_type?.replace(/_v3$/, '');
    if (jobType !== 'extract_results' && jobType !== 'process_lobby') continue;
    if (merged.some(job => job.jobId === row.id ||
      (job.lobbyId === row.lobby_id && job.jobType === jobType))) continue;
    merged.push({
      jobId: row.id, jobType, lobbyId: row.lobby_id, lobbyName: row.lobby_name || 'Lobby',
      status: row.status === 'running' ? 'running' : 'queued',
      result: null, error: null, submittedAt: row.created_at, isRead: true,
    });
  }
  return merged;
}
