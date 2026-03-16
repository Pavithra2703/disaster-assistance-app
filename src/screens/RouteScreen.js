import polyline from '@mapbox/polyline';
import { useRoute } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

import API_BASE from '../config/api';

// ─── Haversine ────────────────────────────────────────────────────────────────
function haversineDistance(lat1, lng1, lat2, lng2) {
  const toRad = d => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// ─── Scoring config ───────────────────────────────────────────────────────────
const SCORING_CONFIG = {
  maxTravelTimeSec: 7200,
  maxDistanceKm:    150,
  weights: { travelTime: 0.50, stock: 0.35, distance: 0.15 },
};

function scoreNGO(ngo, request, travelTimeSeconds) {
  const { maxTravelTimeSec, maxDistanceKm, weights } = SCORING_CONFIG;
  const timeScore  = 1 - Math.min(travelTimeSeconds / maxTravelTimeSec, 1);
  const requested  = request.quantity ?? 1;
  const available  = getStock(ngo.stock, request.category);
  const stockScore = Math.min(available / requested, 1);
  const distKm     = haversineDistance(ngo.lat, ngo.lng, request.lat, request.lng);
  const distScore  = 1 - Math.min(distKm / maxDistanceKm, 1);
  return (weights.travelTime * timeScore) + (weights.stock * stockScore) + (weights.distance * distScore);
}

// Case-insensitive stock lookup
function getStock(ngoStock, category) {
  if (!ngoStock || !category) return 0;
  if (ngoStock[category] !== undefined) return Number(ngoStock[category]);
  const lower      = String(category).toLowerCase();
  const matchedKey = Object.keys(ngoStock).find(k => String(k).toLowerCase() === lower);
  return matchedKey !== undefined ? Number(ngoStock[matchedKey]) : 0;
}

function getScoreInfo(score) {
  if (score >= 0.75) return { label: 'Excellent match', color: '#16a34a', bg: '#f0fdf4' };
  if (score >= 0.50) return { label: 'Good match',      color: '#2563eb', bg: '#eff6ff' };
  if (score >= 0.25) return { label: 'Fair match',      color: '#d97706', bg: '#fffbeb' };
  return               { label: 'Poor match',           color: '#dc2626', bg: '#fef2f2' };
}

// ─── Component ────────────────────────────────────────────────────────────────
const RouteScreen = () => {
  const route = useRoute();
  const {
    item,
    customerLat,    customerLng,
    partnerLat,     partnerLng,
    ngoStock,       requestCategory, requestQuantity,
    allocationScore,
    partnerName,
    customerName,
    requestId,
  } = route.params;

  const cLat = Number(customerLat);
  const cLng = Number(customerLng);
  const pLat = Number(partnerLat);
  const pLng = Number(partnerLng);

  const [routeCoords,    setRouteCoords]    = useState([]);
  const [roadDistanceKm, setRoadDistanceKm] = useState(null);
  const [travelTimeSec,  setTravelTimeSec]  = useState(null);
  const [matchScore,     setMatchScore]     = useState(null);
  const [freshStock,     setFreshStock]     = useState(null);
  const [loading,        setLoading]        = useState(true);

  const airDistanceKm = haversineDistance(cLat, cLng, pLat, pLng).toFixed(2);

  const region = {
    latitude:       (cLat + pLat) / 2,
    longitude:      (cLng + pLng) / 2,
    latitudeDelta:  Math.abs(cLat - pLat) + 0.1,
    longitudeDelta: Math.abs(cLng - pLng) + 0.1,
  };

  useEffect(() => {
    if (!pLat || !pLng || !cLat || !cLng) return;

    const fetchAll = async () => {
      try {
        // ── OSRM route ──
        const url =
          `http://router.project-osrm.org/route/v1/driving/` +
          `${pLng},${pLat};${cLng},${cLat}` +
          `?overview=full&geometries=polyline&steps=false`;

        const res  = await fetch(url);
        const json = await res.json();

        if (json.routes?.length > 0) {
          const routeData = json.routes[0];
          const decoded   = polyline.decode(routeData.geometry, 5);
          setRouteCoords(decoded.map(([latitude, longitude]) => ({ latitude, longitude })));

          const distKm  = routeData.distance / 1000;
          const timeSec = routeData.duration;
          setRoadDistanceKm(distKm.toFixed(2));
          setTravelTimeSec(timeSec);

          // Set score from allocation if available, else compute locally
          if (allocationScore) {
            setMatchScore(Number(allocationScore));
          } else {
            const ngo = { lat: pLat, lng: pLng, stock: ngoStock ?? {} };
            const req = { lat: cLat, lng: cLng, category: requestCategory, quantity: requestQuantity };
            setMatchScore(scoreNGO(ngo, req, timeSec));
          }
        }

        // ── Fetch fresh stock and score from DB (handles cascade reassignment) ──
        if (requestId) {
          try {
            const statusRes  = await fetch(`${API_BASE}/api/requests/${requestId}/status`);
            const statusData = await statusRes.json();
            if (statusData.partner_stock !== undefined) {
              setFreshStock(Number(statusData.partner_stock));
            }
            // Also refresh score in case it changed after cascade
            if (statusData.allocation_score) {
              setMatchScore(Number(statusData.allocation_score));
            }
          } catch (e) {
            console.warn('Could not refresh stock from status:', e);
          }
        }

      } catch (e) {
        console.warn('OSRM error:', e);
      } finally {
        setLoading(false);
      }
    };

    fetchAll();
  }, [cLat, cLng, pLat, pLng, requestId]);

  const formatTime = sec => {
    if (sec === null) return '—';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  if (Platform.OS === 'web') {
    return (
      <View style={styles.fallback}>
        <Text>Map is only available on device/emulator.</Text>
      </View>
    );
  }

  // Use fresh stock from DB if available, else fall back to passed params
  const stockAvailable      = freshStock !== null
    ? freshStock
    : getStock(ngoStock, requestCategory);

  const scoreInfo           = matchScore !== null ? getScoreInfo(matchScore) : null;
  const displayPartnerName  = partnerName  || item?.partner_name || 'Partner';
  const displayCustomerName = customerName || 'Customer';

  return (
    <View style={styles.container}>

      {/* ── Match banner ── */}
      {scoreInfo && (
        <View style={[styles.matchBanner, { backgroundColor: scoreInfo.bg, borderColor: scoreInfo.color }]}>
          <View style={styles.matchNames}>
            <View style={[styles.namePill, { backgroundColor: scoreInfo.color }]}>
              <Text style={styles.namePillText}>{displayCustomerName}</Text>
            </View>
            <Text style={[styles.matchedLabel, { color: scoreInfo.color }]}>matched with</Text>
            <View style={[styles.namePill, { backgroundColor: scoreInfo.color }]}>
              <Text style={styles.namePillText}>{displayPartnerName}</Text>
            </View>
          </View>
          <Text style={[styles.scoreLabel, { color: scoreInfo.color }]}>
            {scoreInfo.label} — {(matchScore * 100).toFixed(0)}%
          </Text>
        </View>
      )}

      {/* ── Stat cards ── */}
      <View style={styles.statRow}>
        <StatCard label="Air dist."  value={`${airDistanceKm} km`} />
        <StatCard label="Road dist." value={loading ? '…' : roadDistanceKm ? `${roadDistanceKm} km` : '—'} />
        <StatCard label="Travel"     value={loading ? '…' : formatTime(travelTimeSec)} />
        {scoreInfo && (
          <StatCard
            label="Match"
            value={`${(matchScore * 100).toFixed(0)}%`}
            accent={scoreInfo.color}
          />
        )}
      </View>

      {/* ── Score breakdown ── */}
      {!loading && matchScore !== null && (
        <ScoreBreakdown
          travelTimeSec={travelTimeSec}
          roadDistanceKm={roadDistanceKm}
          stockAvailable={stockAvailable}
          requestCategory={requestCategory}
          requestQuantity={requestQuantity}
        />
      )}

      {/* ── Map ── */}
      <MapView style={styles.map} initialRegion={region}>
        <Marker coordinate={{ latitude: pLat, longitude: pLng }} title={displayPartnerName} />
        <Marker coordinate={{ latitude: cLat, longitude: cLng }} title={displayCustomerName} pinColor="green" />
        {routeCoords.length > 0 && (
          <Polyline coordinates={routeCoords} strokeColor="#2563eb" strokeWidth={4} />
        )}
      </MapView>
    </View>
  );
};

// ─── Stat card ────────────────────────────────────────────────────────────────
const StatCard = ({ label, value, accent }) => (
  <View style={[styles.statCard, accent && { borderTopColor: accent, borderTopWidth: 2 }]}>
    <Text style={styles.statLabel}>{label}</Text>
    <Text style={[styles.statValue, accent && { color: accent }]}>{value}</Text>
  </View>
);

// ─── Score breakdown ──────────────────────────────────────────────────────────
const ScoreBreakdown = ({
  travelTimeSec, roadDistanceKm,
  stockAvailable, requestCategory, requestQuantity,
}) => {
  const { maxTravelTimeSec, maxDistanceKm, weights } = SCORING_CONFIG;

  const requested  = Number(requestQuantity) || 1;
  const available  = Number(stockAvailable)  || 0;

  const timeScore  = 1 - Math.min(travelTimeSec / maxTravelTimeSec, 1);
  const stockScore = Math.min(available / requested, 1);
  const distScore  = 1 - Math.min(Number(roadDistanceKm) / maxDistanceKm, 1);

  const rows = [
    {
      factor: 'Travel time',
      raw:    `${Math.floor(travelTimeSec / 60)}m`,
      score:  timeScore,
      weight: weights.travelTime,
    },
    {
      factor: 'Stock availability',
      raw:    `${available} / ${requested} ${requestCategory ?? ''}`,
      score:  stockScore,
      weight: weights.stock,
    },
    {
      factor: 'Distance',
      raw:    `${roadDistanceKm} km`,
      score:  distScore,
      weight: weights.distance,
    },
  ];

  return (
    <View style={styles.breakdown}>
      <Text style={styles.breakdownTitle}>Score breakdown</Text>
      {rows.map(({ factor, raw, score, weight }) => (
        <View key={factor} style={styles.breakdownRow}>
          <View style={styles.breakdownLeft}>
            <Text style={styles.breakdownFactor}>{factor}</Text>
            <Text style={styles.breakdownRaw}>{raw}</Text>
          </View>
          <View style={styles.barBg}>
            <View style={[styles.barFill, { width: `${score * 100}%` }]} />
          </View>
          <Text style={styles.breakdownContrib}>
            {(score * weight * 100).toFixed(0)}pts
          </Text>
        </View>
      ))}
    </View>
  );
};

export default RouteScreen;

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  fallback:  { flex: 1, alignItems: 'center', justifyContent: 'center' },

  matchBanner: {
    marginHorizontal: 12,
    marginTop:        10,
    borderRadius:     10,
    borderWidth:      1,
    padding:          10,
  },
  matchNames: {
    flexDirection:  'row',
    alignItems:     'center',
    justifyContent: 'center',
    flexWrap:       'wrap',
    gap:            6,
    marginBottom:   5,
  },
  namePill:      { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  namePillText:  { color: '#fff', fontWeight: '600', fontSize: 12 },
  matchedLabel:  { fontSize: 11, fontWeight: '500' },
  scoreLabel:    { textAlign: 'center', fontSize: 11, fontWeight: '600' },

  statRow: {
    flexDirection:     'row',
    paddingHorizontal: 12,
    paddingVertical:    6,
    gap:               6,
  },
  statCard: {
    flex:              1,
    backgroundColor:   '#ffffff',
    borderRadius:      8,
    paddingVertical:   5,
    paddingHorizontal: 4,
    alignItems:        'center',
    shadowColor:       '#000',
    shadowOpacity:     0.05,
    shadowRadius:      3,
    shadowOffset:      { width: 0, height: 1 },
    elevation:         1,
  },
  statLabel: { fontSize: 8,  color: '#64748b', marginBottom: 2 },
  statValue: { fontSize: 12, fontWeight: '700', color: '#0f172a' },

  breakdown: {
    backgroundColor:  '#ffffff',
    marginHorizontal: 12,
    marginBottom:     6,
    borderRadius:     10,
    padding:          10,
    shadowColor:      '#000',
    shadowOpacity:    0.04,
    shadowRadius:     3,
    shadowOffset:     { width: 0, height: 1 },
    elevation:        1,
  },
  breakdownTitle: {
    fontSize:      10,
    fontWeight:    '600',
    color:         '#475569',
    marginBottom:  5,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  breakdownRow:    { flexDirection: 'row', alignItems: 'center', marginBottom: 4, gap: 6 },
  breakdownLeft:   { width: 115 },
  breakdownFactor: { fontSize: 10, fontWeight: '500', color: '#0f172a' },
  breakdownRaw:    { fontSize: 9,  color: '#94a3b8' },
  barBg: {
    flex:            1,
    height:          4,
    backgroundColor: '#e2e8f0',
    borderRadius:    2,
    overflow:        'hidden',
  },
  barFill:          { height: 4, backgroundColor: '#2563eb', borderRadius: 2 },
  breakdownContrib: { width: 30, fontSize: 9, fontWeight: '600', color: '#2563eb', textAlign: 'right' },

  map: { flex: 1, marginTop: 4 },
});