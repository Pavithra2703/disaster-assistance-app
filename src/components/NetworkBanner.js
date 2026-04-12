// src/components/NetworkBanner.js
//
// Shows a banner at the top of the screen:
//   🔴 "You are offline. X request(s) queued."
//   🔄 "Syncing X queued request(s)…"
//   ✅ "Back online. All requests sent!" (auto-hides after 3s)

/*import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

export default function NetworkBanner({ isOnline, queueSize, syncing }) {
    const slideAnim  = useRef(new Animated.Value(-60)).current;
    const [visible, setVisible] = useState(false);
    const hideTimer  = useRef(null);

    useEffect(() => {
        const shouldShow = !isOnline || syncing || (isOnline && queueSize === 0 && visible);

        if (!isOnline || syncing || queueSize > 0) {
            // Show banner
            setVisible(true);
            clearTimeout(hideTimer.current);
            Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true }).start();
        } else if (isOnline && queueSize === 0 && visible) {
            // Just finished syncing — show success briefly then hide
            clearTimeout(hideTimer.current);
            hideTimer.current = setTimeout(() => {
                Animated.timing(slideAnim, { toValue: -60, duration: 300, useNativeDriver: true }).start(() => {
                    setVisible(false);
                });
            }, 2500);
        }

        return () => clearTimeout(hideTimer.current);
    }, [isOnline, queueSize, syncing]);

    if (!visible) return null;

    const bgColor =
        syncing         ? '#f59e0b' :
        !isOnline       ? '#ef4444' :
        queueSize === 0 ? '#16a34a' : '#f59e0b';

    const message =
        syncing
            ? `🔄 Syncing ${queueSize} queued request(s)…`
            : !isOnline
                ? `🔴 Offline — ${queueSize} request(s) queued locally`
                : queueSize > 0
                    ? `🔄 Back online — sending ${queueSize} queued request(s)…`
                    : '✅ Back online — all requests sent!';

    return (
        <Animated.View style={[styles.banner, { backgroundColor: bgColor }, { transform: [{ translateY: slideAnim }] }]}>
            <Text style={styles.text}>{message}</Text>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    banner: {
        position:   'absolute',
        top:        0,
        left:       0,
        right:      0,
        zIndex:     999,
        paddingVertical:   10,
        paddingHorizontal: 16,
        alignItems: 'center',
    },
    text: {
        color:      '#fff',
        fontWeight: '600',
        fontSize:   13,
    },
});*/
// src/components/NetworkBanner.js
//
// Shows a banner at the top of the screen:
//   🔴 "You are offline. X request(s) queued."
//   🔄 "Syncing X queued request(s)…"
//   ✅ "Back online. All requests sent!" (auto-hides after 3s)

import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

export default function NetworkBanner({ isOnline, queueSize, syncing }) {
    const slideAnim = useRef(new Animated.Value(-60)).current;
    const [visible, setVisible] = useState(false);
    const hideTimer = useRef(null);

    useEffect(() => {
        if (!isOnline || syncing || queueSize > 0) {
            // --- Show banner ---
            setVisible(true);
            clearTimeout(hideTimer.current);
            Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true }).start();

        } else {
            // --- isOnline && queueSize === 0 && !syncing ---
            // Just came back online with nothing left in queue.
            // Start the hide timer unconditionally — no `&& visible` guard.
            // The `if (!visible) return null` at the bottom prevents any
            // visual glitch on the very first render when banner was never shown.
            clearTimeout(hideTimer.current);
            hideTimer.current = setTimeout(() => {
                Animated.timing(slideAnim, {
                    toValue: -60,
                    duration: 300,
                    useNativeDriver: true,
                }).start(() => setVisible(false));
            }, 2500);
        }

        return () => clearTimeout(hideTimer.current);

        // FIX: `visible` is intentionally removed from the dependency array.
        // Previously the code had `else if (isOnline && queueSize === 0 && visible)`
        // which read `visible` from a stale closure — on the second offline→online
        // cycle `visible` was still `false` inside the effect, so the hide timer
        // never fired and the banner got stuck. Now we don't read `visible` at all
        // inside the effect, so there is no stale value to capture.
    }, [isOnline, queueSize, syncing]); // ← `visible` removed

    if (!visible) return null;

    const bgColor =
        syncing         ? '#f59e0b' :
        !isOnline       ? '#ef4444' :
        queueSize === 0 ? '#16a34a' : '#f59e0b';

    const message =
        syncing
            ? `🔄 Syncing ${queueSize} queued request(s)…`
            : !isOnline
                ? `🔴 Offline — ${queueSize} request(s) queued locally`
                : queueSize > 0
                    ? `🔄 Back online — sending ${queueSize} queued request(s)…`
                    : '✅ Back online — all requests sent!';

    return (
        <Animated.View style={[
            styles.banner,
            { backgroundColor: bgColor },
            { transform: [{ translateY: slideAnim }] },
        ]}>
            <Text style={styles.text}>{message}</Text>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    banner: {
        position:          'absolute',
        top:               0,
        left:              0,
        right:             0,
        zIndex:            999,
        paddingVertical:   10,
        paddingHorizontal: 16,
        alignItems:        'center',
    },
    text: {
        color:      '#fff',
        fontWeight: '600',
        fontSize:   13,
    },
});