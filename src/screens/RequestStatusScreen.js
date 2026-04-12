// RequestStatusScreen.js
/*import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import API_BASE from '../config/api';

const RequestStatusScreen = () => {
  const navigation                                        = useNavigation();
  const { requestId, item, victimLat, victimLng, userId } = useRoute().params;
  const [statusText, setStatusText]                       = useState('Finding the best partner for you...');

  useEffect(() => {
    console.log('RequestStatusScreen params:', { requestId, victimLat, victimLng, userId });

    const interval = setInterval(async () => {
      try {
        console.log('Polling:', `${API_BASE}/api/requests/${requestId}/status`);

        const res  = await fetch(`${API_BASE}/api/requests/${requestId}/status`);
        const data = await res.json();

        console.log('Poll response:', data);

        if (data.status === 'in_progress' || data.status === 'allocated') {
          clearInterval(interval);

          // Use passed coords if available, otherwise fetch from users API
          let customerLat  = victimLat ? Number(victimLat) : null;
          let customerLng  = victimLng ? Number(victimLng) : null;
          let customerName = 'Customer';

          if ((!customerLat || !customerLng) && userId) {
            try {
              const userRes  = await fetch(`${API_BASE}/api/users/${userId}`);
              const userData = await userRes.json();
              customerLat    = Number(userData.lat);
              customerLng    = Number(userData.lng);
              customerName   = userData.name;
            } catch (e) {
              console.warn('Could not fetch customer location:', e);
            }
          }

          navigation.replace('RouteScreen', {
            item,
            customerLat,
            customerLng,
            partnerLat:      Number(data.partner_lat),
            partnerLng:      Number(data.partner_lng),
            ngoStock:        { [data.category]: Number(data.partner_stock ?? 0) },
            requestCategory: data.category,
            requestQuantity: data.quantity_requested,
            allocationScore: data.allocation_score,
            partnerName:     data.partner_name,
            customerName,
          });

        } else if (data.status === 'failed') {
          clearInterval(interval);
          setStatusText('No partner is available right now. Please try again later.');
        } else {
          setStatusText('Finding the best partner for you...');
        }
      } catch (e) {
        console.warn('Status poll error:', e);
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [requestId]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color="#2563eb" />
      <Text style={styles.text}>{statusText}</Text>
    </View>
  );
};

export default RequestStatusScreen;

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  text:      { fontSize: 15, color: '#475569', textAlign: 'center', paddingHorizontal: 32 },
});*/
// src/screens/RequestStatusScreen.js
//
// Shows status of a request.
// Handles both:
//   - Normal request  (single NGO assigned)
//   - Split request   (multiple NGOs, one per sub-request)
// Shows route map for each assigned NGO.

// src/screens/RequestStatusScreen.js
//
// Shows status of a request.
// Handles both:
//   - Normal request  (single NGO assigned)
//   - Split request   (multiple NGOs, one per sub-request)
// Shows route map for each assigned NGO.

import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import API_BASE from '../config/api';

const POLL_INTERVAL_MS = 5000;   // poll every 5s

// ── Status badge colours ──────────────────────────────────────────────────────
const STATUS_CONFIG = {
    pending:     { color: '#f59e0b', label: 'Finding partner…'  },
    in_progress: { color: '#2563EB', label: 'On the way!'        },
    completed:   { color: '#16a34a', label: 'Delivered ✅'       },
    failed:      { color: '#ef4444', label: 'Could not fulfil'   },
    split:       { color: '#8b5cf6', label: 'Split across NGOs'  },
};

// ── Single NGO card with route info ──────────────────────────────────────────
function NgoCard({ sub, customerLat, customerLng, userId, onCompleted }) {
    const cfg    = STATUS_CONFIG[sub.status] ?? STATUS_CONFIG.pending;
    const distKm = sub.partner_lat && customerLat
        ? haversineDistance(
            Number(sub.partner_lat), Number(sub.partner_lng),
            Number(customerLat),     Number(customerLng)
          ).toFixed(1)
        : null;

    return (
        <View style={styles.ngoCard}>
            {/* Partner header */}
            <View style={styles.ngoCardHeader}>
                <View style={{ flex: 1 }}>
                    <Text style={styles.ngoName}>{sub.partner_name ?? 'Assigning…'}</Text>
                    {sub.partner_phone && (
                        <Text style={styles.ngoPhone}>📞 {sub.partner_phone}</Text>
                    )}
                    {distKm && (
                        <Text style={styles.ngoDist}>📍 {distKm} km away</Text>
                    )}
                </View>
                <View style={[styles.statusBadge, { backgroundColor: cfg.color + '22', borderColor: cfg.color }]}>
                    <Text style={[styles.statusBadgeText, { color: cfg.color }]}>{cfg.label}</Text>
                </View>
            </View>

            {/* Quantity */}
            <Text style={styles.ngoQty}>
                Quantity: <Text style={{ fontWeight: '700' }}>{sub.quantity_requested}</Text>
            </Text>

            {/* Complete button — only the customer can mark completed */}
            {sub.status === 'in_progress' && userId && (
                <TouchableOpacity
                    style={styles.completeBtn}
                    onPress={() => onCompleted(sub.id)}
                >
                    <Text style={styles.completeBtnText}>Mark as Received</Text>
                </TouchableOpacity>
            )}
        </View>
    );
}

// ── Haversine (client-side distance) ─────────────────────────────────────────
function haversineDistance(lat1, lng1, lat2, lng2) {
    const toRad = d => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Main screen ───────────────────────────────────────────────────────────────
export default function RequestStatusScreen() {
    const route      = useRoute();
    const navigation = useNavigation();

    const {
        requestId,
        item,
        victimLat,
        victimLng,
        userId,
    } = route.params ?? {};

    const [data,        setData]        = useState(null);
    const [loading,     setLoading]     = useState(true);
    const [refreshing,  setRefreshing]  = useState(false);
    const [completing,  setCompleting]  = useState(null);   // subRequestId being completed
    const pollRef = useRef(null);

    // ── Fetch status ─────────────────────────────────────────────────────────
    const fetchStatus = async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const res  = await fetch(`${API_BASE}/api/requests/${requestId}/status`);
            const json = await res.json();
            setData(json);

            // ── Single NGO assigned (in_progress) — navigate to RouteScreen ──
            if (json.status === 'in_progress' && json.partner_lat && json.partner_lng) {
                stopPolling();
                let customerLat  = victimLat ? Number(victimLat) : null;
                let customerLng  = victimLng ? Number(victimLng) : null;
                let customerName = 'Customer';
                if ((!customerLat || !customerLng) && userId) {
                    try {
                        const uRes  = await fetch(`${API_BASE}/api/users/${userId}`);
                        const uData = await uRes.json();
                        customerLat  = Number(uData.lat);
                        customerLng  = Number(uData.lng);
                        customerName = uData.name;
                    } catch (e) { console.warn('Could not fetch customer location:', e); }
                }
                navigation.replace('RouteScreen', {
                    item,
                    customerLat,
                    customerLng,
                    partnerLat:      Number(json.partner_lat),
                    partnerLng:      Number(json.partner_lng),
                    ngoStock:        { [json.category]: Number(json.partner_stock ?? 0) },
                    requestCategory: json.category,
                    requestQuantity: json.quantity_requested,
                    allocationScore: json.allocation_score,
                    partnerName:     json.partner_name,
                    customerName,
                });
                return;
            }

            // ── Split request — stay on this screen, show all NGO cards ──
            // ── Failed — stop polling ──
            const allDone = (json.sub_requests ?? []).every(
                s => s.status === 'completed' || s.status === 'failed'
            );
            const parentDone = ['completed', 'failed'].includes(json.status) && !(json.sub_requests?.length);
            if (allDone || parentDone) stopPolling();
        } catch (err) {
            console.error('Status fetch error:', err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    const startPolling = () => {
        stopPolling();
        pollRef.current = setInterval(() => fetchStatus(true), POLL_INTERVAL_MS);
    };

    const stopPolling = () => {
        if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    };

    useEffect(() => {
        fetchStatus();
        startPolling();
        return stopPolling;
    }, [requestId]);

    // ── Mark sub-request completed ────────────────────────────────────────────
    const handleComplete = async (subId) => {
        Alert.alert(
            'Confirm Receipt',
            'Have you received this delivery?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Yes, received',
                    onPress: async () => {
                        setCompleting(subId);
                        try {
                            const res = await fetch(`${API_BASE}/api/requests/${subId}/complete`, {
                                method:  'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body:    JSON.stringify({ userId }),
                            });
                            const json = await res.json();
                            if (res.ok) {
                                await fetchStatus(true);
                            } else {
                                Alert.alert('Error', json.message);
                            }
                        } catch {
                            Alert.alert('Error', 'Network error');
                        } finally {
                            setCompleting(null);
                        }
                    },
                },
            ]
        );
    };

    // ── Loading state ─────────────────────────────────────────────────────────
    if (loading && !data) {
        return (
            <View style={styles.center}>
                <ActivityIndicator size="large" color="#2563EB" />
                <Text style={styles.loadingText}>Finding your partner…</Text>
            </View>
        );
    }

    if (!data) {
        return (
            <View style={styles.center}>
                <Text style={styles.errorText}>Could not load request status.</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={() => fetchStatus()}>
                    <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
            </View>
        );
    }

    // ── Determine what to show ────────────────────────────────────────────────
    const isSplit       = data.status === 'split' || (data.sub_requests?.length > 0);
    const subRequests   = data.sub_requests ?? [];
    const parentCfg     = STATUS_CONFIG[data.status] ?? STATUS_CONFIG.pending;

    // For a normal (non-split) request, wrap it as a single sub-request shape
    const displayItems = isSplit
        ? subRequests
        : [{
            id:               data.id,
            status:           data.status,
            quantity_requested: data.quantity_requested,
            partner_id:       data.partner_id,
            partner_name:     data.partner_name,
            partner_phone:    data.partner_phone,
            partner_lat:      data.partner_lat,
            partner_lng:      data.partner_lng,
            allocation_score: data.allocation_score,
        }];

    const fulfilledQty  = displayItems
        .filter(s => ['in_progress', 'completed'].includes(s.status))
        .reduce((sum, s) => sum + Number(s.quantity_requested ?? 0), 0);
    const pendingQty    = Number(data.quantity_requested) - fulfilledQty;

    return (
        <ScrollView
            contentContainerStyle={styles.container}
            refreshControl={
                <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => { setRefreshing(true); fetchStatus(); }}
                />
            }
        >
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
                    <Text style={styles.backBtnText}>‹ Back</Text>
                </TouchableOpacity>
                <Text style={styles.title}>Request Status</Text>
            </View>

            {/* Request summary */}
            <View style={styles.summaryCard}>
                <Text style={styles.summaryItem}>
                    {item?.item_name ?? data.description ?? data.category}
                </Text>
                <Text style={styles.summaryQty}>
                    Requested: <Text style={{ fontWeight: '700' }}>{data.quantity_requested}</Text>
                    {isSplit && fulfilledQty > 0 && (
                        <Text style={{ color: '#16a34a' }}>  •  Allocated: {fulfilledQty}</Text>
                    )}
                    {isSplit && pendingQty > 0 && (
                        <Text style={{ color: '#f59e0b' }}>  •  Pending: {pendingQty}</Text>
                    )}
                </Text>

                {/* Overall status badge */}
                <View style={[styles.statusBadge, { backgroundColor: parentCfg.color + '22', borderColor: parentCfg.color, alignSelf: 'flex-start', marginTop: 8 }]}>
                    <Text style={[styles.statusBadgeText, { color: parentCfg.color }]}>
                        {isSplit ? `Split across ${subRequests.length} NGO(s)` : parentCfg.label}
                    </Text>
                </View>
            </View>

            {/* Split info banner */}
            {isSplit && (
                <View style={styles.splitBanner}>
                    <Text style={styles.splitBannerText}>
                        ℹ️ Your request is being fulfilled by {subRequests.length} NGO(s).
                        Each delivery is tracked separately below.
                    </Text>
                </View>
            )}

            {/* NGO cards */}
            <Text style={styles.sectionTitle}>
                {isSplit ? 'Assigned NGOs' : 'Assigned NGO'}
            </Text>

            {displayItems.map((sub, i) => (
                <NgoCard
                    key={sub.id ?? i}
                    sub={sub}
                    customerLat={victimLat}
                    customerLng={victimLng}
                    userId={userId}
                    onCompleted={handleComplete}
                />
            ))}

            {/* Pending queue info */}
            {pendingQty > 0 && (
                <View style={styles.pendingBanner}>
                    <Text style={styles.pendingBannerTitle}>⏳ {pendingQty} unit(s) still pending</Text>
                    <Text style={styles.pendingBannerText}>
                        These will be automatically allocated when an NGO posts matching stock.
                        You will be notified when they are on the way.
                    </Text>
                </View>
            )}

            {/* Refresh hint */}
            <Text style={styles.refreshHint}>Pull down to refresh • Auto-updates every 5s</Text>
        </ScrollView>
    );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
    container:   { padding: 20, backgroundColor: '#f8fafc', flexGrow: 1 },
    center:      { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    loadingText: { marginTop: 12, color: '#64748b', fontSize: 14 },
    errorText:   { color: '#ef4444', fontSize: 14, marginBottom: 12 },
    retryBtn:    { backgroundColor: '#2563EB', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
    retryBtnText:{ color: '#fff', fontWeight: '600' },

    header:      { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
    backBtn:     { marginRight: 12 },
    backBtnText: { fontSize: 18, color: '#2563EB', fontWeight: '500' },
    title:       { fontSize: 20, fontWeight: '700', color: '#0f172a' },

    summaryCard: {
        backgroundColor: '#fff', borderRadius: 14, padding: 16,
        marginBottom: 12, shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06,
        shadowRadius: 8, elevation: 3,
    },
    summaryItem: { fontSize: 18, fontWeight: '700', color: '#0f172a', marginBottom: 4 },
    summaryQty:  { fontSize: 14, color: '#475569' },

    statusBadge:     { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
    statusBadgeText: { fontSize: 12, fontWeight: '600' },

    splitBanner: {
        backgroundColor: '#f0f9ff', borderWidth: 1, borderColor: '#bae6fd',
        borderRadius: 10, padding: 12, marginBottom: 16,
    },
    splitBannerText: { fontSize: 13, color: '#0369a1', lineHeight: 18 },

    sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 10 },

    ngoCard: {
        backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 12,
        shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06, shadowRadius: 8, elevation: 3,
    },
    ngoCardHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
    ngoName:       { fontSize: 16, fontWeight: '700', color: '#0f172a' },
    ngoPhone:      { fontSize: 13, color: '#64748b', marginTop: 2 },
    ngoDist:       { fontSize: 13, color: '#059669', marginTop: 2 },
    ngoQty:        { fontSize: 14, color: '#475569', marginBottom: 10 },

    completeBtn: {
        backgroundColor: '#16a34a', borderRadius: 8,
        paddingVertical: 10, alignItems: 'center',
    },
    completeBtnText: { color: '#fff', fontWeight: '600', fontSize: 14 },

    pendingBanner: {
        backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a',
        borderRadius: 10, padding: 14, marginTop: 4, marginBottom: 12,
    },
    pendingBannerTitle: { fontSize: 14, fontWeight: '700', color: '#92400e', marginBottom: 4 },
    pendingBannerText:  { fontSize: 13, color: '#78350f', lineHeight: 18 },

    refreshHint: { textAlign: 'center', color: '#94a3b8', fontSize: 11, marginTop: 8 },
});