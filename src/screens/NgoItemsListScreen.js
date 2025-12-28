import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';

const API_BASE = 'http://10.0.2.2:3000';

const NgoItemsListScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { customerId, category } = route.params;

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);

  const handleLogout = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: 'Login' }],
    });
  };

  const load = async () => {
    try {
      setLoading(true);
      const url = `${API_BASE}/api/ngo-items?customerId=${customerId}${
        category ? `&category=${encodeURIComponent(category)}` : ''
      }`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        Alert.alert('Error', data.message || 'Could not load NGOs');
        setItems([]);
        return;
      }
      setItems(data);
    } catch (err) {
      console.error('Load NGO items error:', err);
      Alert.alert('Error', 'Network or server error');
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [customerId, category]);

  const handleSelectNgo = item => {
  navigation.navigate('ItemDetails', {
    item,
    userId: customerId,
    mode: 'ngo',
  });
};


  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Nearby NGOs ({category || 'All'})</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#2563EB" style={styles.loading} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={item => String(item.id)}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.card} onPress={() => handleSelectNgo(item)}>
              <Text style={styles.partnerName}>{item.partnerName}</Text>
              <Text style={styles.category}>{item.category}</Text>
              <Text>{item.item_name} — {item.quantity}</Text>
              {item.details ? <Text style={styles.details}>{item.details}</Text> : null}
              <Text style={styles.distance}>Distance: {item.distanceKm?.toFixed(1) || 'N/A'} km</Text>
              <Text style={styles.link}>Tap to see details</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No NGOs found for this category.</Text>
            </View>
          }
        />
      )}

      <TouchableOpacity style={styles.loginButton} onPress={handleLogout}>
        <Text style={styles.loginText}>Go to Login</Text>
      </TouchableOpacity>
    </View>
  );
};

export default NgoItemsListScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#fff' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 18, fontWeight: '600', flex: 1 },
  logoutButton: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  loading: { flex: 1, justifyContent: 'center' },
  card: {
    borderWidth: 1,
    borderColor: '#eee',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
  },
  partnerName: { fontWeight: '700', marginBottom: 2, fontSize: 16 },
  category: { fontWeight: '500', marginBottom: 4, color: '#2563EB' },
  details: { fontSize: 12, color: '#4b5563', marginTop: 2 },
  distance: { marginTop: 4, fontWeight: '500', color: '#059669' },
  link: { marginTop: 4, color: '#2563EB', fontSize: 12 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { textAlign: 'center', marginTop: 40, color: '#6b7280', fontSize: 16 },
  loginButton: {
    backgroundColor: '#e5e7eb',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  loginText: { color: '#111', textAlign: 'center', fontWeight: '500' },
});
