// src/hooks/useNetworkSync.js
//
// Listens for network changes.
// When connectivity is restored, automatically flushes the offline queue.
// Shows a banner to the user indicating online/offline status.
//
// Usage — add once at your app root (App.js or RootNavigator.js):
//   const { isOnline, queueSize, syncing } = useNetworkSync();

import { useCallback, useEffect, useRef, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { flushQueue, getQueue } from '../utils/offlineQueue';

export default function useNetworkSync(onSynced) {
    const [isOnline,   setIsOnline]   = useState(true);
    const [queueSize,  setQueueSize]  = useState(0);
    const [syncing,    setSyncing]    = useState(false);
    const [lastSynced, setLastSynced] = useState(null);
    const wasOffline = useRef(false);

    const refreshQueueSize = useCallback(async () => {
        const q = await getQueue();
        setQueueSize(q.length);
    }, []);

    const sync = useCallback(async () => {
        const q = await getQueue();
        if (!q.length) return;

        setSyncing(true);
        console.log('[NetworkSync] Connectivity restored — flushing queue…');

        const results = await flushQueue((progress) => {
            refreshQueueSize();
            if (progress.success) {
                onSynced?.(progress);
            }
        });

        setSyncing(false);
        setLastSynced(new Date());
        refreshQueueSize();
        console.log(`[NetworkSync] Flush complete. ${results.filter(r => r.success).length} sent.`);
    }, [onSynced, refreshQueueSize]);

    useEffect(() => {
        refreshQueueSize();

        const unsubscribe = NetInfo.addEventListener(state => {
            const online = state.isConnected && state.isInternetReachable !== false;
            setIsOnline(online);

            if (online && wasOffline.current) {
                // Just came back online — flush queue
                sync();
            }
            wasOffline.current = !online;
        });

        return () => unsubscribe();
    }, [sync, refreshQueueSize]);

    return { isOnline, queueSize, syncing, lastSynced, refreshQueueSize };
}