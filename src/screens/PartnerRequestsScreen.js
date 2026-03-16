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

const PartnerRequestsScreen = () => {
  const navigation = useNavigation();
  const route      = useRoute();
  const { userId } = route.params;

  const [loading,  setLoading]  = useState(true);
  const [requests, setRequests] = useState([]);

  const handleLogout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const loadRequests = async () => {
    try {
      setLoading(true);
      const res  = await fetch(`${API_BASE}/api/partner-requests?partnerId=${userId}`);
      const data = await res.json();
      if (!res.ok) {
        Alert.alert('Error', data.message || 'Could not load requests');
        setRequests([]);
        return;
      }
      setRequests(data);
    } catch (err) {
      console.error('Load partner requests error:', err);
      Alert.alert('Error', 'Network or server error');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [userId]);

  const markDelivered = async request => {
    Alert.alert(
      'Mark as delivered?',
      'This confirms the request has been fulfilled and delivered to the customer.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Yes, delivered',
          onPress: async () => {
            try {
              const res = await fetch(
                `${API_BASE}/api/requests/${request.id}/complete`,
                {
                  method:  'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body:    JSON.stringify({ userId }),
                }
              );
              const data = await res.json();
              if (!res.ok) {
                Alert.alert('Error', data.message || 'Could not complete');
                return;
              }
              Alert.alert('Done', 'Request marked as delivered successfully.');
              await loadRequests();
            } catch (err) {
              console.error('Mark delivered error:', err);
              Alert.alert('Error', 'Network or server error');
            }
          },
        },
      ]
    );
  };

  const cancelRequest = async request => {
    Alert.alert(
      'Cannot fulfil?',
      'This will reassign the request to the next available partner.',
      [
        { text: 'Go back', style: 'cancel' },
        {
          text: 'Yes, cancel',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await fetch(
                `${API_BASE}/api/requests/${request.id}/respond`,
                {
                  method:  'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body:    JSON.stringify({ partnerId: userId, response: 'cancelled' }),
                }
              );
              const data = await res.json();
              if (!res.ok) {
                Alert.alert('Error', data.message || 'Could not cancel');
                return;
              }
              Alert.alert('Noted', 'Request cancelled. It will be reassigned automatically.');
              await loadRequests();
            } catch (err) {
              console.error('Cancel error:', err);
              Alert.alert('Error', 'Network or server error');
            }
          },
        },
      ]
    );
  };

  const openRoute = request => {
    navigation.navigate('RouteScreen', {
      item:            { item_name: request.item_name, category: request.category },
      customerLat:     request.customer_lat,
      customerLng:     request.customer_lng,
      partnerLat:      request.partner_lat,
      partnerLng:      request.partner_lng,
      requestCategory: request.category,
      requestQuantity: request.quantity_requested,
      allocationScore: request.allocation_score,
      partnerName:     request.partner_name,
      customerName:    request.customer_name,
      ngoStock:        { [request.category]: request.item_quantity },
      requestId:       request.id,
      from:            'partner',
    });
  };

  const renderItem = ({ item }) => (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.title}>{item.item_name}</Text>
        <View style={[
          styles.badge,
          item.status === 'completed' && styles.badgeCompleted
        ]}>
          <Text style={[
            styles.badgeText,
            item.status === 'completed' && styles.badgeTextCompleted
          ]}>
            {item.status === 'completed' ? 'Delivered' : item.category}
          </Text>
        </View>
      </View>

      {item.description ? (
        <View style={styles.specificNeedBox}>
          <Text style={styles.specificNeedLabel}>Customer specifically needs:</Text>
          <Text style={styles.specificNeedText}>{item.description}</Text>
        </View>
      ) : null}

      <Text style={styles.detail}>
        Quantity requested: <Text style={styles.bold}>{item.quantity_requested}</Text>
      </Text>
      <Text style={styles.detail}>
        Your stock available: <Text style={styles.bold}>{item.item_quantity}</Text>
      </Text>
      <Text style={styles.detail}>
        Customer: <Text style={styles.bold}>{item.customer_name}</Text>
      </Text>
      {item.allocation_score ? (
        <Text style={styles.score}>
          Match score: {(item.allocation_score * 100).toFixed(0)}%
        </Text>
      ) : null}

      {/* Action buttons — only shown for in_progress */}
      {item.status === 'in_progress' && (
        <View style={styles.row}>
          <TouchableOpacity style={styles.routeButton} onPress={() => openRoute(item)}>
            <Text style={styles.routeText}>View route</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.deliveredButton}
            onPress={() => markDelivered(item)}
          >
            <Text style={styles.deliveredText}>Delivered</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => cancelRequest(item)}
          >
            <Text style={styles.cancelText}>Cannot fulfil</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* For completed requests just show route */}
      {item.status === 'completed' && (
        <TouchableOpacity style={[styles.routeButton, { marginTop: 12 }]} onPress={() => openRoute(item)}>
          <Text style={styles.routeText}>View route</Text>
        </TouchableOpacity>
      )}

      <Text style={styles.assignedAt}>
        Assigned: {item.allocated_at
          ? new Date(item.allocated_at).toLocaleString()
          : '—'}
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Assigned requests</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <Text style={styles.loading}>Loading...</Text>
      ) : (
        <FlatList
          data={requests}
          keyExtractor={r => String(r.id)}
          renderItem={renderItem}
          onRefresh={loadRequests}
          refreshing={loading}
          ListEmptyComponent={
            <Text style={styles.empty}>No requests assigned to you right now.</Text>
          }
        />
      )}
    </View>
  );
};

export default PartnerRequestsScreen;

const styles = StyleSheet.create({
  container:    { flex: 1, padding: 16, backgroundColor: '#f8fafc' },
  header:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  headerTitle:  { fontSize: 20, fontWeight: '600', color: '#0f172a' },
  logoutButton: { backgroundColor: '#ef4444', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  logoutText:   { color: '#fff', fontSize: 12, fontWeight: '500' },
  loading:      { textAlign: 'center', marginTop: 40, color: '#64748b' },
  empty:        { textAlign: 'center', marginTop: 40, color: '#64748b', fontSize: 15 },

  card: {
    backgroundColor: '#ffffff',
    borderRadius:    10,
    padding:         14,
    marginBottom:    12,
    shadowColor:     '#000',
    shadowOpacity:   0.06,
    shadowRadius:    4,
    shadowOffset:    { width: 0, height: 2 },
    elevation:       2,
  },
  cardHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title:       { fontSize: 16, fontWeight: '600', color: '#0f172a', flex: 1 },
  badge:       { backgroundColor: '#dbeafe', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText:   { fontSize: 11, fontWeight: '600', color: '#1d4ed8' },
  badgeCompleted:     { backgroundColor: '#dcfce7' },
  badgeTextCompleted: { color: '#15803d' },

  specificNeedBox: {
    backgroundColor:  '#fefce8',
    borderLeftWidth:  3,
    borderLeftColor:  '#d97706',
    borderRadius:     0,
    paddingHorizontal: 10,
    paddingVertical:   8,
    marginBottom:      10,
  },
  specificNeedLabel: { fontSize: 10, fontWeight: '600', color: '#92400e', marginBottom: 2, textTransform: 'uppercase' },
  specificNeedText:  { fontSize: 14, fontWeight: '500', color: '#78350f' },

  detail:     { fontSize: 14, color: '#475569', marginBottom: 3 },
  bold:       { fontWeight: '600', color: '#0f172a' },
  score:      { fontSize: 13, color: '#10b981', fontWeight: '600', marginTop: 4 },
  assignedAt: { fontSize: 11, color: '#94a3b8', marginTop: 8 },

  row:              { flexDirection: 'row', marginTop: 12, gap: 8 },
  routeButton:      { flex: 1, backgroundColor: '#2563eb', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  routeText:        { color: '#fff', fontWeight: '600', fontSize: 13 },
  deliveredButton:  { flex: 1, backgroundColor: '#10b981', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  deliveredText:    { color: '#fff', fontWeight: '600', fontSize: 13 },
  cancelButton:     { flex: 1, backgroundColor: '#fee2e2', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  cancelText:       { color: '#dc2626', fontWeight: '600', fontSize: 13 },
});