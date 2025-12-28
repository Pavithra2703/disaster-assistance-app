import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useState } from 'react';
import {
    Alert,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';

const API_BASE = 'http://10.0.2.2:3000';

const ItemDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { item, userId, mode } = route.params;   // mode: 'view' or 'ngo'

  const [quantityRequested, setQuantityRequested] = useState('1');
  const [requestStatus, setRequestStatus] = useState(null); // null | 'pending' | 'approved' | 'rejected';

  const handleLogout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const showRouteOnly = () => {
    navigation.navigate('RouteScreen', {
      item,
      customerLat: item.customer_lat || item.customerLat,
      customerLng: item.customer_lng || item.customerLng,
      partnerLat: item.partner_lat || item.partnerLat,
      partnerLng: item.partner_lng || item.partnerLng,
      from: 'customer',
    });
  };

  const handleSendRequest = async () => {
    if (!quantityRequested || Number(quantityRequested) <= 0) {
      Alert.alert('Error', 'Enter a valid quantity');
      return;
    }

    try {
      setRequestStatus('pending');
      const res = await fetch(`${API_BASE}/api/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: userId,
          partnerId: item.partner_id || item.partnerId,
          itemId: item.id,
          quantityRequested: Number(quantityRequested),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setRequestStatus(null);
        Alert.alert('Error', data.message || 'Could not send request');
        return;
      }

      Alert.alert('Request sent', 'Partner will approve or reject your request.');
      // In a real app you would subscribe to status updates; here we keep UI as pending.
    } catch (err) {
      console.error('Request error:', err);
      setRequestStatus(null);
      Alert.alert('Error', 'Network or server error');
    }
  };

  const isCustomer = mode === 'view' || mode === 'ngo';

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Item details</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.name}>{item.item_name}</Text>
        <Text style={styles.category}>{item.category}</Text>
        <Text style={styles.text}>Available quantity: {item.quantity}</Text>
        {item.details ? <Text style={styles.text}>{item.details}</Text> : null}
        <Text style={styles.text}>
          Partner: {item.partner_name || item.partnerName}
        </Text>
        <Text style={styles.text}>
          Partner location: {item.partner_lat || item.partnerLat},{' '}
          {item.partner_lng || item.partnerLng}
        </Text>
      </View>

      {isCustomer && (
        <>
          <Text style={styles.label}>Quantity to request</Text>
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            value={quantityRequested}
            onChangeText={setQuantityRequested}
          />
          <TouchableOpacity
            style={styles.requestButton}
            onPress={handleSendRequest}
            disabled={requestStatus === 'pending'}
          >
            <Text style={styles.requestText}>
              {requestStatus === 'pending' ? 'Request sent (pending)' : 'Send request to partner'}
            </Text>
          </TouchableOpacity>
        </>
      )}

      <TouchableOpacity style={styles.routeButton} onPress={showRouteOnly}>
        <Text style={styles.routeText}>Show route</Text>
      </TouchableOpacity>
    </View>
  );
};

export default ItemDetailsScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, backgroundColor: '#fff' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 22, fontWeight: '600' },
  logoutButton: { backgroundColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  card: { borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb', padding: 16, marginBottom: 16 },
  name: { fontSize: 18, fontWeight: '600', marginBottom: 4 },
  category: { fontSize: 14, color: '#2563eb', marginBottom: 8 },
  text: { fontSize: 14, marginBottom: 4 },
  label: { marginTop: 8, marginBottom: 4, fontWeight: '500' },
  input: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  requestButton: { backgroundColor: '#10b981', paddingVertical: 12, borderRadius: 8, marginTop: 12 },
  requestText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
  routeButton: { backgroundColor: '#2563eb', paddingVertical: 12, borderRadius: 8, marginTop: 12 },
  routeText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
});
