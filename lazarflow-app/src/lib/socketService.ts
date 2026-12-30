import { io, Socket } from 'socket.io-client';
import { supabase } from './supabaseClient';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface JobUpdatePayload {
  job_id: string;
  status: 'running' | 'done' | 'failed';
  result: any | null;
  error: string | null;
  timestamp: string;
}

interface SocketServiceConfig {
  onJobUpdate: (payload: JobUpdatePayload) => void;
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onError?: (error: Error) => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────
// Honors EXPO_PUBLIC_API_URL so local dev can target a local backend.
// Dev-only override — see apiClient.js.
const SOCKET_URL = (__DEV__ && process.env.EXPO_PUBLIC_API_URL) || 'https://lazarflow-backend-production-904249234907.asia-south1.run.app';
const MAX_RECONNECT_ATTEMPTS = 5;
// ─── Singleton ────────────────────────────────────────────────────────────────

class SocketService {
  private socket: Socket | null = null;
  private config: SocketServiceConfig | null = null;
  private reconnectAttempts = 0;
  private authToken: string | null = null;

  /**
   * Initialize and connect to the Socket.IO server.
   */
  async connect(config: SocketServiceConfig): Promise<boolean> {
    this.config = config;

    try {

      // Get fresh token from Supabase session (handles expiration automatically)
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();

      if (this.config !== config || sessionError) {
        return false;
      }

      if (!session?.access_token) {
        return false;
      }

      this.authToken = session.access_token;

      if (this.socket?.connected) {
        return true;
      }

      this.socket = io(SOCKET_URL, {
        auth: { token: this.authToken },
        transports: ['websocket'],
        reconnection: true,
        reconnectionAttempts: MAX_RECONNECT_ATTEMPTS,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 10000,
      });

      this.setupListeners();
      return true;
    } catch (error) {
      this.config?.onError?.(error as Error);
      return false;
    }
  }

  private setupListeners(): void {
    if (!this.socket) return;


    this.socket.on('connect', () => {
      this.reconnectAttempts = 0;
      this.config?.onConnect?.();
    });

    this.socket.on('disconnect', (reason) => {
      this.config?.onDisconnect?.(reason);

      // Auto-reconnect if server disconnected us
      if (reason === 'io server disconnect') {
        this.socket?.connect();
      }
    });

    this.socket.on('connect_error', (error) => {
      this.reconnectAttempts++;
      this.config?.onError?.(error as Error);
    });

    // Listen for socket_error events (e.g., token expired, invalid token)
    this.socket.on('socket_error', async (error: { code: string; message: string }) => {

      if (error.code === 'INVALID_TOKEN' || error.code === 'TOKEN_EXPIRED') {
        await this.reconnect();
      }
    });

    // Primary event: OCR job updates
    this.socket.on('ocr_job_update', (data: JobUpdatePayload) => {
      this.config?.onJobUpdate(data);
    });

  }

  /**
   * Subscribe to a specific job for granular updates.
   */
  subscribeToJob(jobId: string): void {
    this.socket?.emit('subscribe_job', { job_id: jobId });
  }

  /**
   * Unsubscribe from a specific job.
   */
  unsubscribeFromJob(jobId: string): void {
    this.socket?.emit('unsubscribe_job', { job_id: jobId });
  }

  /**
   * Disconnect from the socket server.
   */
  disconnect(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.authToken = null;
    this.socket = null;
    this.config = null;
  }

  /**
   * Check if socket is currently connected.
   */
  isConnected(): boolean {
    return this.socket?.connected ?? false;
  }

  /**
   * Reconnect with fresh auth token.
   */
  async reconnect(): Promise<boolean> {
    const config = this.config;
    this.disconnect();
    return config ? this.connect(config) : false;
  }
}

export const socketService = new SocketService();