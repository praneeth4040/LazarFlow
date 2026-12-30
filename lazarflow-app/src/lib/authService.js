import apiClient from './apiClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authEvents } from './authEvents';
import { unregisterPushToken } from './dataService';
import axios from 'axios';
import { supabase } from './supabaseClient';
import * as Application from 'expo-application';
import { Platform } from 'react-native';

// Get a stable unique device fingerprint
async function getDeviceId() {
    try {
        if (Platform.OS === 'android') {
            return Application.androidId;
        } else {
            return await Application.getIosIdForVendorAsync();
        }
    } catch (e) {
        return null;
    }
}

// Shared promise to prevent multiple parallel refresh attempts (refresh collision)
let refreshPromise = null;

export const authService = {
    async register(email, password, data = null) {
        const payload = { email, password };
        if (data) {
            payload.data = data;
        }
        const response = await apiClient.post('/api/auth/register', payload);
        
        // Use Supabase to handle the session session if provided
        if (response.data?.session?.access_token && response.data?.session?.refresh_token) {
            await supabase.auth.setSession({
                access_token: response.data.session.access_token,
                refresh_token: response.data.session.refresh_token
            });
            

            // Keep local backups if still needed for interceptors, but Supabase is primary now
            await AsyncStorage.setItem('access_token', response.data.session.access_token);
            await AsyncStorage.setItem('refresh_token', response.data.session.refresh_token);
            
            if (response.data.session.expires_in) {
                const expiryTime = Date.now() + (response.data.session.expires_in * 1000);
                await AsyncStorage.setItem('token_expiry', String(expiryTime));
            }
            authEvents.emit('SIGNED_IN', response.data);
        }
        return response.data;
    },

    async login(email, password) {
        const deviceId = await getDeviceId();
        let response;
        try {
            response = await apiClient.post('/api/auth/login', { email, password, device_id: deviceId });
        } catch (err) {
            // Handle device limit before anything else
            if (err.response?.status === 403 && err.response?.data?.detail?.code === 'DEVICE_LIMIT_EXCEEDED') {
                const error = new Error('DEVICE_LIMIT_EXCEEDED');
                error.code = 'DEVICE_LIMIT_EXCEEDED';
                throw error;
            }
            throw err;
        }

        if (response.data?.session?.access_token && response.data?.session?.refresh_token) {
            const { access_token, refresh_token, expires_in, expires_at, session_token } = response.data.session;
            
            await AsyncStorage.setItem('access_token', access_token);
            await AsyncStorage.setItem('refresh_token', refresh_token);

            // Store session_token for device session enforcement BEFORE syncing with Supabase
            // to avoid race condition where UserContext fetches getMe() before token is saved
            if (session_token) {
                await AsyncStorage.setItem('session_token', session_token);
            }
            
            // Prefer expires_at (absolute Unix epoch) over expires_in (relative seconds)
            if (expires_at) {
                await AsyncStorage.setItem('token_expiry', String(expires_at * 1000));
            } else if (expires_in) {
                const expiryTime = Date.now() + (expires_in * 1000);
                await AsyncStorage.setItem('token_expiry', String(expiryTime));
            }

            await supabase.auth.setSession({
                access_token,
                refresh_token
            });

            
            authEvents.emit('SIGNED_IN', response.data);
        }
        return response.data;
    },

    async refreshToken() {
        // Use a shared promise to prevent "refresh collision"
        if (refreshPromise) {
            return refreshPromise;
        }

        refreshPromise = (async () => {
            try {
                
                const { data, error } = await supabase.auth.refreshSession();
                
                if (error) {
                    const refreshToken = await AsyncStorage.getItem('refresh_token');
                    if (!refreshToken) throw new Error('No refresh token available');

                    const refreshApiClient = axios.create({
                        baseURL: apiClient.defaults.baseURL,
                        timeout: 15000, // Shorter timeout for refresh
                        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    });

                    const response = await refreshApiClient.post('/api/auth/refresh', {
                        refresh_token: refreshToken
                    });

                    if (response.data?.session?.access_token) {
                        const session = response.data.session;
                        await supabase.auth.setSession({
                            access_token: session.access_token,
                            refresh_token: session.refresh_token
                        });
                        
                        await AsyncStorage.setItem('access_token', session.access_token);
                        await AsyncStorage.setItem('refresh_token', session.refresh_token);
                        if (session.expires_in) {
                            const expiryTime = Date.now() + (session.expires_in * 1000);
                            await AsyncStorage.setItem('token_expiry', String(expiryTime));
                        }
                        return response.data;
                    }
                    throw error;
                }

                if (data?.session) {
                    const { access_token, refresh_token, expires_in } = data.session;
                    
                    await AsyncStorage.setItem('access_token', access_token);
                    await AsyncStorage.setItem('refresh_token', refresh_token);
                    if (expires_in) {
                        const expiryTime = Date.now() + (expires_in * 1000);
                        await AsyncStorage.setItem('token_expiry', String(expiryTime));
                    }
                    
                    return data;
                }
                throw new Error('No session after refresh');
            } catch (error) {
                // Only sign out when the session is definitively dead.
                // Network errors, timeouts, or server 5xx are transient — don't log the user out.
                const status = error.response?.status;
                const msg = error.message?.toLowerCase() ?? '';
                const isHardFailure =
                    status === 400 ||
                    msg.includes('invalid refresh token') ||
                    msg.includes('invalid_grant') ||
                    msg.includes('token expired') ||
                    msg.includes('no refresh token');

                if (isHardFailure) {
                    authEvents.emit('SIGNED_OUT');
                }
                throw error;
            } finally {
                refreshPromise = null;
            }
        })();

        return refreshPromise;
    },

    async logout() {
        try {
            await unregisterPushToken().catch(e => {});
            
            // Sign out from Google if signed in via Google
            const { signOutGoogle } = require('./googleAuth');
            await signOutGoogle().catch(() => {});

            // Logout from Supabase
            await supabase.auth.signOut();
            
            await apiClient.post('/api/auth/logout').catch(e => {});
        } catch (error) {
        } finally {
            const keysToRemove = [
                'access_token', 
                'refresh_token', 
                'token_expiry', 
                'expires_in', 
                'last_push_token',
                'session_token',
            ];
            await Promise.all(keysToRemove.map(key => AsyncStorage.removeItem(key)));
            authEvents.emit('SIGNED_OUT');
        }
    },

    async getMe() {
        try {
            // If we're refreshing, wait for it
            if (refreshPromise) await refreshPromise;

            const response = await apiClient.get('/api/auth/me');
            if (response.data?.user && Object.keys(response.data.user).length > 0) {
                return response.data.user;
            }
            
            const { data: { user: sbUser } } = await supabase.auth.getUser();
            return sbUser;
        } catch (error) {
            
            // If it failed with 401, it's likely apiClient is already handling a refresh
            // We can try one more time if a new token was just obtained
            if (error.response?.status === 401) {
                try {
                    const response = await apiClient.get('/api/auth/me');
                    return response.data?.user;
                } catch (retryError) {
                }
            }
            throw error;
        }
    },

    async refreshSession() {
        return this.refreshToken();
    },
    
    async getSession() {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
            return { data: { session } };
        }
        
        const token = await AsyncStorage.getItem('access_token');
        if (!token) return { data: { session: null } };
        return { data: { session: { access_token: token } } };
    },

    async resetPasswordForEmail(email) {
        const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: 'lazarflow://reset-password',
        });
        if (error) throw error;
        return data;
    },

    async updatePassword(newPassword) {
        const { data, error } = await supabase.auth.updateUser({
            password: newPassword
        });
        if (error) throw error;
        return data;
    }
};
