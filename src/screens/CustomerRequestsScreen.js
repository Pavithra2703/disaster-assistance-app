import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import API_BASE from '../config/api';

const ALLOCATED_STATUSES = ['allocated', 'in_progress', 'completed'];

const STATUS_STYLE = {
  pending:     { label: 'Finding partner..', color: '#d97706' },
  allocated:   { label: 'Partner assigned',  color: '#2563eb' },
  in_progress: { label: 'On the way',        color: '#10b981' },
  completed:   { label: 'Delivered',         color: '#6b7280' },
  failed:      { label: 'No partner found',  color: '#ef4444' },
  approved:    { label: 'Approved',          color: '#10b981' },
  rejected:    { label: 'Rejected',          color: '#ef4444' },
};

const CustomerRequestsScreen = () => {
  const navigation = useNavigation();
  const route      = useRoute();
  const { userId } = route.params;

  const [loading,  setLoading]  = useState(true);
  const [requests, setRequests] = useState([]);

  const logout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const load = async () => {
    try {
      setLoading(true);
      const res  = await fetch(`${API_BASE}/api/customer-requests?customerId=${userId}`);
      const data = await res.json();
      if (!res.ok) {
        Alert.alert('Error', data.message || 'Could not load requests');
        setRequests([]);
        return;
      }
      setRequests(data);
    } catch (err) {
      console.error('Load customer requests error:', err);
      Alert.alert('Error', 'Network or server error');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [userId]);

  const confirmReceived = async req => {
    Alert.alert(
      'Confirm received?',
      'This marks your request as fulfilled and closes it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Yes, received',
          onPress: async () => {
            try {
              const res = await fetch(
                `${API_BASE}/api/requests/${req.id}/complete`,
                {
                  method:  'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body:    JSON.stringify({ userId }),
                }
              );
              const data = await res.json();
              if (!res.ok) {
                Alert.alert('Error', data.message || 'Could not confirm');
                return;
              }
              Alert.alert('Thank you', 'Request marked as received. Stay safe!');
              await load();
            } catch (err) {
              console.error('Confirm received error:', err);
              Alert.alert('Error', 'Network or server error');
            }
          },
        },
      ]
    );
  };

  const openRoute = req => {
    if (ALLOCATED_STATUSES.includes(req.status)) {
      navigation.navigate('RouteScreen', {
        item:            { item_name: req.item_name, category: req.category },
        customerLat:     req.customer_lat,
        customerLng:     req.customer_lng,
        partnerLat:      req.partner_lat,
        partnerLng:      req.partner_lng,
        requestCategory: req.category,
        requestQuantity: req.quantity_requested,
        allocationScore: req.allocation_score,
        partnerName:     req.partner_name,
        customerName:    req.customer_name,
        ngoStock:        { [req.category]: req.quantity_requested },
        requestId:       req.id,
        from:            'customer',
      });
    } else {
      navigation.navigate('RequestStatusScreen', {
        requestId: req.id,
        item:      { item_name: req.item_name, category: req.category },
        victimLat: req.customer_lat,
        victimLng: req.customer_lng,
        userId,
      });
    }
  };

  const renderItem = ({ item }) => {
    const statusInfo   = STATUS_STYLE[item.status] ?? { label: item.status, color: '#6b7280' };
    const canViewRoute = ALLOCATED_STATUSES.includes(item.status);
    const isPending    = item.status === 'pending';
    const isCompleted  = item.status === 'completed';

    return (
      <View style={styles.card}>
        <Text style={styles.title}>{item.item_name} ({item.category})</Text>
        <Text style={styles.detail}>Requested: {item.quantity_requested}</Text>

        {item.partner_name ? (
          <Text style={styles.detail}>Partner: {item.partner_name}</Text>
        ) : null}

        {/* Status badge */}
        <View style={[styles.statusBadge, { backgroundColor: statusInfo.color + '20' }]}>
          <Text style={[styles.statusText, { color: statusInfo.color }]}>
            {statusInfo.label}
          </Text>
        </View>

        {/* View route button */}
        {(isPending || canViewRoute) && !isCompleted && item.status !== 'failed' ? (
          <TouchableOpacity style={styles.routeButton} onPress={() => openRoute(item)}>
            <Text style={styles.routeText}>
              {canViewRoute ? 'View route' : 'Track allocation'}
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* Confirm received — only for in_progress */}
        {item.status === 'in_progress' ? (
          <TouchableOpacity
            style={styles.receivedButton}
            onPress={() => confirmReceived(item)}
          >
            <Text style={styles.receivedText}>Confirm received</Text>
          </TouchableOpacity>
        ) : null}

        {/* Completed message */}
        {isCompleted ? (
          <View style={styles.completedBanner}>
            <Text style={styles.completedText}>Request fulfilled</Text>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.headerTitle}>My requests</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={logout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <Text>Loading...</Text>
      ) : (
        <FlatList
          data={requests}
          keyExtractor={r => String(r.id)}
          renderItem={renderItem}
          onRefresh={load}
          refreshing={loading}
          ListEmptyComponent={<Text style={styles.empty}>No requests yet.</Text>}
        />
      )}
    </View>
  );
};

export default CustomerRequestsScreen;

const styles = StyleSheet.create({
  container:    { flex: 1, padding: 16, backgroundColor: '#fff' },
  headerRow:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  headerTitle:  { fontSize: 20, fontWeight: '600' },
  logoutButton: { backgroundColor: '#ef4444', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  logoutText:   { color: '#fff', fontSize: 12, fontWeight: '500' },
  card:         { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12, marginBottom: 10 },
  title:        { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  detail:       { fontSize: 14, color: '#374151', marginBottom: 2 },
  statusBadge:  { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginTop: 6 },
  statusText:   { fontSize: 12, fontWeight: '600' },
  routeButton:  { marginTop: 10, backgroundColor: '#2563eb', paddingVertical: 8, borderRadius: 6 },
  routeText:    { color: '#fff', textAlign: 'center', fontWeight: '500' },
  receivedButton: { marginTop: 8, backgroundColor: '#10b981', paddingVertical: 8, borderRadius: 6 },
  receivedText:   { color: '#fff', textAlign: 'center', fontWeight: '600' },
  completedBanner: {
    marginTop:        10,
    backgroundColor:  '#f0fdf4',
    borderRadius:     6,
    paddingVertical:  8,
    paddingHorizontal: 12,
    borderWidth:      1,
    borderColor:      '#16a34a',
  },
  completedText: { color: '#15803d', textAlign: 'center', fontWeight: '600', fontSize: 13 },
  empty:         { color: '#6b7280', textAlign: 'center', marginTop: 40 },
});