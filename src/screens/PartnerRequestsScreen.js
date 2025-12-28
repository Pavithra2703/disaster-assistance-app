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

const API_BASE = 'http://10.0.2.2:3000';

const PartnerRequestsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { userId } = route.params;   // partnerId

  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState([]);

  const handleLogout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const loadRequests = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/api/partner-requests?partnerId=${userId}`);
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

  const decideRequest = async (request, decision) => {
    try {
      const res = await fetch(`${API_BASE}/api/requests/${request.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        Alert.alert('Error', data.message || 'Could not save decision');
        return;
      }

      Alert.alert(
        'Success',
        decision === 'approved' ? 'Request approved. Quantity updated.' : 'Request rejected.'
      );
      await loadRequests();
    } catch (err) {
      console.error('Decision error:', err);
      Alert.alert('Error', 'Network or server error');
    }
  };

  const openRoute = request => {
    navigation.navigate('RouteScreen', {
      item: {
        item_name: request.item_name,
        category: request.category,
      },
      customerLat: request.customer_lat,
      customerLng: request.customer_lng,
      partnerLat: request.partner_lat,
      partnerLng: request.partner_lng,
      from: 'partner',
    });
  };

  const renderItem = ({ item }) => (
    <View style={styles.card}>
      <Text style={styles.title}>{item.item_name} ({item.category})</Text>
      <Text>Requested: {item.quantity_requested}</Text>
      <Text>Available now: {item.item_quantity}</Text>
      <Text>Customer: {item.customer_name}</Text>
      <View style={styles.row}>
        <TouchableOpacity style={styles.routeButton} onPress={() => openRoute(item)}>
          <Text style={styles.routeText}>View route</Text>
        </TouchableOpacity>
      </View>
      {item.status === 'pending' ? (
        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.decisionButton, { backgroundColor: '#10b981' }]}
            onPress={() => decideRequest(item, 'approved')}
          >
            <Text style={styles.decisionText}>Approve</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.decisionButton, { backgroundColor: '#ef4444' }]}
            onPress={() => decideRequest(item, 'rejected')}
          >
            <Text style={styles.decisionText}>Reject</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={styles.status}>
          Status: {item.status}
        </Text>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Pending requests</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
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
          ListEmptyComponent={<Text>No requests yet.</Text>}
        />
      )}
    </View>
  );
};

export default PartnerRequestsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#fff' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  headerTitle: { fontSize: 20, fontWeight: '600' },
  logoutButton: { backgroundColor: '#ef4444', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  row: { flexDirection: 'row', marginTop: 8 },
  routeButton: { backgroundColor: '#2563eb', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6 },
  routeText: { color: '#fff', fontWeight: '500' },
  decisionButton: { flex: 1, paddingVertical: 10, borderRadius: 6, marginRight: 8, marginTop: 8 },
  decisionText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
  status: { marginTop: 8, fontWeight: '500' },
});
