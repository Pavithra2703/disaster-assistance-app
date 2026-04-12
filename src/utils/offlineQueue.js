// src/utils/offlineQueue.js
//
// Offline-first request queue.
// When network is unavailable, requests are cached in AsyncStorage.
// When connectivity is restored, the queue is automatically flushed to the server.
//
// Usage:
//   import { submitRequest } from './offlineQueue';
//   const result = await submitRequest(requestData, userId);

/*import AsyncStorage       from '@react-native-async-storage/async-storage';
import NetInfo            from '@react-native-community/netinfo';
import API_BASE           from '../config/api';

const QUEUE_KEY = 'offline_request_queue';

// ─────────────────────────────────────────────────────────────────────────────
// Queue helpers
// ─────────────────────────────────────────────────────────────────────────────
export async function getQueue() {
    try {
        const raw = await AsyncStorage.getItem(QUEUE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

async function saveQueue(queue) {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

async function addToQueue(requestData) {
    const queue = await getQueue();
    const entry = {
        id:          `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        requestData,
        queuedAt:    new Date().toISOString(),
        attempts:    0,
    };
    queue.push(entry);
    await saveQueue(queue);
    console.log(`[OfflineQueue] Queued request. Queue size: ${queue.length}`);
    return entry;
}

async function removeFromQueue(offlineId) {
    const queue = await getQueue();
    const updated = queue.filter(e => e.id !== offlineId);
    await saveQueue(updated);
}

// ─────────────────────────────────────────────────────────────────────────────
// Check network
// ─────────────────────────────────────────────────────────────────────────────
export async function isOnline() {
    const state = await NetInfo.fetch();
    return state.isConnected && state.isInternetReachable !== false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Submit a single request to the server
// ─────────────────────────────────────────────────────────────────────────────
async function postToServer(requestData) {
    const res = await fetch(`${API_BASE}/api/requests`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(requestData),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Server error');
    return data;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main function — try online, fall back to queue
// Returns:
//   { success: true,  online: true,  requestId, message }   — sent live
//   { success: true,  online: false, offlineId, message }   — queued locally
//   { success: false, error }                               — hard failure
// ─────────────────────────────────────────────────────────────────────────────
export async function submitRequest(requestData) {
    const online = await isOnline();

    if (online) {
        try {
            const data = await postToServer(requestData);
            console.log(`[OfflineQueue] Sent online. requestId=${data.requestId}`);
            return { success: true, online: true, requestId: data.requestId, message: data.message };
        } catch (err) {
            // Network call failed even though we thought we were online
            // (e.g. server down, timeout) — queue it
            console.warn(`[OfflineQueue] Online send failed: ${err.message} — queuing`);
            const entry = await addToQueue(requestData);
            return {
                success:   true,
                online:    false,
                offlineId: entry.id,
                message:   'Request saved locally. Will be sent when connection is restored.',
            };
        }
    } else {
        // Definitely offline — queue immediately
        console.log('[OfflineQueue] Offline — queuing request');
        const entry = await addToQueue(requestData);
        return {
            success:   true,
            online:    false,
            offlineId: entry.id,
            message:   'You are offline. Request saved and will be sent automatically when you reconnect.',
        };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Flush queue — call this when connectivity is restored
// Returns array of results for each queued item
// ─────────────────────────────────────────────────────────────────────────────
export async function flushQueue(onProgress) {
    const queue = await getQueue();
    if (!queue.length) return [];

    console.log(`[OfflineQueue] Flushing ${queue.length} queued request(s)…`);
    const results = [];

    for (const entry of queue) {
        try {
            const data = await postToServer(entry.requestData);
            await removeFromQueue(entry.id);
            console.log(`[OfflineQueue] Flushed ${entry.id} → requestId=${data.requestId}`);
            results.push({ offlineId: entry.id, success: true, requestId: data.requestId });
            onProgress?.({ offlineId: entry.id, success: true, requestId: data.requestId, queuedAt: entry.queuedAt });
        } catch (err) {
            console.warn(`[OfflineQueue] Failed to flush ${entry.id}: ${err.message}`);
            // Increment attempt count but keep in queue
            const queue2 = await getQueue();
            const idx    = queue2.findIndex(e => e.id === entry.id);
            if (idx !== -1) {
                queue2[idx].attempts += 1;
                queue2[idx].lastError = err.message;
                await saveQueue(queue2);
            }
            results.push({ offlineId: entry.id, success: false, error: err.message });
            onProgress?.({ offlineId: entry.id, success: false, error: err.message });
        }
    }

    return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Clear entire queue (for testing/demo reset)
// ─────────────────────────────────────────────────────────────────────────────
export async function clearQueue() {
    await AsyncStorage.removeItem(QUEUE_KEY);
    console.log('[OfflineQueue] Queue cleared');
}*/
// src/utils/offlineQueue.js
//
// Offline-first request queue.
// When network is unavailable, requests are cached in AsyncStorage.
// When connectivity is restored, the queue is automatically flushed to the server.
//
// Usage:
//   import { submitRequest } from './offlineQueue';
//   const result = await submitRequest(requestData);

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo      from '@react-native-community/netinfo';
import API_BASE     from '../config/api';

const QUEUE_KEY    = 'offline_request_queue';
const MAX_ATTEMPTS = 3;                        // drop entry after this many failures
const MAX_AGE_MS   = 48 * 60 * 60 * 1000;     // drop entry older than 48 hours

// ─────────────────────────────────────────────────────────────────────────────
// Queue helpers
// ─────────────────────────────────────────────────────────────────────────────
export async function getQueue() {
    try {
        const raw = await AsyncStorage.getItem(QUEUE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

async function saveQueue(queue) {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

async function addToQueue(requestData) {
    const queue = await getQueue();
    const entry = {
        id:          `offline_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        requestData,
        queuedAt:    new Date().toISOString(),
        attempts:    0,
    };
    queue.push(entry);
    await saveQueue(queue);
    console.log(`[OfflineQueue] Queued request. Queue size: ${queue.length}`);
    return entry;
}

async function removeFromQueue(offlineId) {
    const queue   = await getQueue();
    const updated = queue.filter(e => e.id !== offlineId);
    await saveQueue(updated);
}

// ─────────────────────────────────────────────────────────────────────────────
// Check network
// ─────────────────────────────────────────────────────────────────────────────
export async function isOnline() {
    const state = await NetInfo.fetch();
    return state.isConnected && state.isInternetReachable !== false;
}

// ─────────────────────────────────────────────────────────────────────────────
// Submit a single request to the server
// ─────────────────────────────────────────────────────────────────────────────
async function postToServer(requestData) {
    const res  = await fetch(`${API_BASE}/api/requests`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(requestData),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Server error');
    return data;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main function — try online, fall back to queue
// Returns:
//   { success: true,  online: true,  requestId, message }   — sent live
//   { success: true,  online: false, offlineId, message }   — queued locally
//   { success: false, error }                               — hard failure
// ─────────────────────────────────────────────────────────────────────────────
export async function submitRequest(requestData) {
    const online = await isOnline();

    if (online) {
        try {
            const data = await postToServer(requestData);
            console.log(`[OfflineQueue] Sent online. requestId=${data.requestId}`);
            return { success: true, online: true, requestId: data.requestId, message: data.message };
        } catch (err) {
            // Network call failed even though we thought we were online
            // (e.g. server down, timeout) — queue it
            console.warn(`[OfflineQueue] Online send failed: ${err.message} — queuing`);
            const entry = await addToQueue(requestData);
            return {
                success:   true,
                online:    false,
                offlineId: entry.id,
                message:   'Request saved locally. Will be sent when connection is restored.',
            };
        }
    } else {
        // Definitely offline — queue immediately
        console.log('[OfflineQueue] Offline — queuing request');
        const entry = await addToQueue(requestData);
        return {
            success:   true,
            online:    false,
            offlineId: entry.id,
            message:   'You are offline. Request saved and will be sent automatically when you reconnect.',
        };
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Flush queue — call this when connectivity is restored.
//
// FIX 1: Entries that have hit MAX_ATTEMPTS are dropped instead of
//         retried forever (zombie requests).
// FIX 2: Entries older than MAX_AGE_MS are dropped regardless of
//         attempt count (prevents unbounded storage growth).
//
// Returns array of results for each queued item:
//   { offlineId, success: true,  requestId }   — sent
//   { offlineId, success: false, error }        — failed this cycle, kept for retry
//   { offlineId, success: false, dropped: true, reason } — permanently dropped
// ─────────────────────────────────────────────────────────────────────────────
export async function flushQueue(onProgress) {
    const queue = await getQueue();
    if (!queue.length) return [];

    console.log(`[OfflineQueue] Flushing ${queue.length} queued request(s)…`);
    const results = [];
    const now     = Date.now();

    for (const entry of queue) {

        // ── FIX 2: drop entries that are too old ──────────────────────────
        const ageMs = now - new Date(entry.queuedAt).getTime();
        if (ageMs > MAX_AGE_MS) {
            console.warn(
                `[OfflineQueue] Dropping ${entry.id} — too old ` +
                `(${Math.round(ageMs / 3600000)}h > ${MAX_AGE_MS / 3600000}h limit)`
            );
            await removeFromQueue(entry.id);
            const result = { offlineId: entry.id, success: false, dropped: true, reason: 'expired' };
            results.push(result);
            onProgress?.(result);
            continue;
        }

        // ── FIX 1: drop entries that have exceeded max attempts ───────────
        if (entry.attempts >= MAX_ATTEMPTS) {
            console.warn(
                `[OfflineQueue] Dropping ${entry.id} — ` +
                `exceeded ${MAX_ATTEMPTS} attempts. Last error: ${entry.lastError}`
            );
            await removeFromQueue(entry.id);
            const result = {
                offlineId: entry.id,
                success:   false,
                dropped:   true,
                reason:    'max_attempts',
                lastError: entry.lastError,
            };
            results.push(result);
            onProgress?.(result);
            continue;
        }

        // ── Normal attempt ────────────────────────────────────────────────
        try {
            const data = await postToServer(entry.requestData);
            await removeFromQueue(entry.id);
            console.log(`[OfflineQueue] Flushed ${entry.id} → requestId=${data.requestId}`);
            const result = {
                offlineId: entry.id,
                success:   true,
                requestId: data.requestId,
                queuedAt:  entry.queuedAt,
            };
            results.push(result);
            onProgress?.(result);
        } catch (err) {
            console.warn(`[OfflineQueue] Failed to flush ${entry.id}: ${err.message}`);
            // Increment attempt count and keep in queue for next flush
            const queue2 = await getQueue();
            const idx    = queue2.findIndex(e => e.id === entry.id);
            if (idx !== -1) {
                queue2[idx].attempts  += 1;
                queue2[idx].lastError  = err.message;
                await saveQueue(queue2);
                console.log(
                    `[OfflineQueue] ${entry.id} attempt ` +
                    `${queue2[idx].attempts}/${MAX_ATTEMPTS}`
                );
            }
            const result = { offlineId: entry.id, success: false, error: err.message };
            results.push(result);
            onProgress?.(result);
        }
    }

    return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Clear entire queue (for logout, testing, or manual reset)
// ─────────────────────────────────────────────────────────────────────────────
export async function clearQueue() {
    await AsyncStorage.removeItem(QUEUE_KEY);
    console.log('[OfflineQueue] Queue cleared');
}

// ─────────────────────────────────────────────────────────────────────────────
// Purge only expired / over-limit entries without attempting to send them.
// Useful to call on app launch to clean up stale queue entries before
// the user goes online and flushQueue() runs.
// ─────────────────────────────────────────────────────────────────────────────
export async function purgeStaleEntries() {
    const queue  = await getQueue();
    const now    = Date.now();
    const before = queue.length;

    const clean = queue.filter(entry => {
        const tooOld       = now - new Date(entry.queuedAt).getTime() > MAX_AGE_MS;
        const tooManyTries = entry.attempts >= MAX_ATTEMPTS;
        return !tooOld && !tooManyTries;
    });

    if (clean.length !== before) {
        await saveQueue(clean);
        console.log(
            `[OfflineQueue] Purged ${before - clean.length} stale entries. ` +
            `${clean.length} remaining.`
        );
    }

    return { before, after: clean.length, purged: before - clean.length };
}