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

const CustomerRequestsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { userId } = route.params; // customer id

  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState([]);

  const logout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const load = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/api/customer-requests?customerId=${userId}`);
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

  const openRoute = (req) => {
    navigation.navigate('RouteScreen', {
      item: {
        item_name: req.item_name,
        category: req.category,
      },
      customerLat: req.customer_lat,
      customerLng: req.customer_lng,
      partnerLat: req.partner_lat,
      partnerLng: req.partner_lng,
      from: 'customer',
    });
  };

  const renderItem = ({ item }) => (
    <View style={styles.card}>
      <Text style={styles.title}>{item.item_name} ({item.category})</Text>
      <Text>Requested: {item.quantity_requested}</Text>
      <Text>Status: {item.status}</Text>
      <Text>Partner: {item.partner_name}</Text>
      <TouchableOpacity style={styles.routeButton} onPress={() => openRoute(item)}>
        <Text style={styles.routeText}>View route</Text>
      </TouchableOpacity>
    </View>
  );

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
          ListEmptyComponent={<Text>No requests yet.</Text>}
        />
      )}
    </View>
  );
};

export default CustomerRequestsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#fff' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  headerTitle: { fontSize: 20, fontWeight: '600' },
  logoutButton: { backgroundColor: '#ef4444', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  card: { borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '600', marginBottom: 4 },
  routeButton: { marginTop: 8, backgroundColor: '#2563eb', paddingVertical: 8, borderRadius: 6 },
  routeText: { color: '#fff', textAlign: 'center', fontWeight: '500' },
});
