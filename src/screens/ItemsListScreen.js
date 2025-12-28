// src/screens/ItemsListScreen.js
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

const ItemsListScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { mode, userId } = route.params;

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);

  const handleLogout = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: 'Login' }],
    });
  };

  const loadItems = async () => {
    try {
      setLoading(true);
      const endpoint = mode === 'requirements' ? '/api/requirements' : '/api/items';
      const url = `${API_BASE}${endpoint}${userId ? `?userId=${userId}` : ''}`;

      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) {
        Alert.alert(
          'Error',
          data.message || `Could not load ${mode === 'requirements' ? 'requirements' : 'items'}`
        );
        return;
      }

      const enriched = data.map(item => ({
        ...item,
        partnerName: item.partner_name || item.partnerName || 'Unknown Partner',
        customerName: item.customer_name || item.customerName || 'Unknown Customer',
      }));

      setItems(enriched);
    } catch (err) {
      console.error('Load items error:', err);
      Alert.alert('Error', 'Network or server error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [mode, userId]);

  const handleSelectItem = item => {
    navigation.navigate('ItemDetails', { item, userId, mode });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>
          {mode === 'requirements' ? 'Customer Requirements' : 'Available Items'}
        </Text>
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
            <TouchableOpacity style={styles.card} onPress={() => handleSelectItem(item)}>
              <Text style={styles.category}>{item.category}</Text>
              <Text style={styles.description}>
                {item.item_name || item.description} — {item.quantity}
              </Text>
              <Text style={styles.partner}>
                {mode === 'requirements'
                  ? `Posted by: ${item.customerName}`
                  : `Posted by: ${item.partnerName}`}
              </Text>
              {item.details ? <Text style={styles.details}>{item.details}</Text> : null}
              <Text style={styles.link}>Tap to view details</Text>
            </TouchableOpacity>
          )}
        />
      )}

      <TouchableOpacity style={styles.loginButton} onPress={handleLogout}>
        <Text style={styles.loginText}>Go to Login</Text>
      </TouchableOpacity>
    </View>
  );
};

export default ItemsListScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '600', flex: 1 },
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
    padding: 16,
    marginBottom: 12,
  },
  category: { fontWeight: '600', fontSize: 16, marginBottom: 4 },
  description: { fontSize: 15, marginBottom: 6 },
  partner: { fontSize: 14, color: '#2563EB', marginBottom: 4 },
  details: { fontSize: 13, color: '#6b7280', marginBottom: 6 },
  link: { marginTop: 4, color: '#2563EB', fontSize: 12 },
  loginButton: {
    backgroundColor: '#e5e7eb',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  loginText: { color: '#111', textAlign: 'center', fontWeight: '500' },
});
