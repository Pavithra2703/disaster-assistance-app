import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const API_BASE = 'http://192.168.29.254:3000';

const ItemDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { item, userId, mode } = route.params;

  const [quantityRequested, setQuantityRequested] = useState('1');
  const [requestStatus, setRequestStatus] = useState(null);
  const [customerLocation, setCustomerLocation] = useState(null);
  const [loadingLocation, setLoadingLocation] = useState(true);

  const handleLogout = () => {
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  // Fetch customer location from database using userId
  useEffect(() => {
    const fetchCustomerLocation = async () => {
      try {
        console.log(`Fetching customer location for userId: ${userId}`);
        const res = await fetch(`${API_BASE}/api/users/${userId}`);
        const userData = await res.json();
        
        if (!res.ok) {
          throw new Error(userData.message || 'User not found');
        }
        
        const lat = Number(userData.lat);
        const lng = Number(userData.lng);
        
        console.log('Customer location fetched:', { lat, lng });
        
        if (!isNaN(lat) && !isNaN(lng) && lat && lng) {
          setCustomerLocation({ latitude: lat, longitude: lng });
        } else {
          Alert.alert('No Location', 'Your signup location is missing. Update profile.');
        }
      } catch (err) {
        console.error('Fetch customer location error:', err);
        Alert.alert('Error', `Could not fetch location: ${err.message}`);
      } finally {
        setLoadingLocation(false);
      }
    };

    if (userId) {
      fetchCustomerLocation();
    }
  }, [userId]);

  const showRouteOnly = () => {
    const partnerLat = Number(item.partner_lat || item.partnerLat);
    const partnerLng = Number(item.partner_lng || item.partnerLng);

    if (isNaN(partnerLat) || isNaN(partnerLng)) {
      Alert.alert('Error', 'Partner location missing.');
      return;
    }

    if (!customerLocation) {
      Alert.alert('Error', 'Customer location not loaded. Refresh screen.');
      return;
    }

    console.log('Navigating to RouteScreen with:', {
      customerLat: customerLocation.latitude,
      customerLng: customerLocation.longitude,
      partnerLat,
      partnerLng,
    });

    navigation.navigate('RouteScreen', {
      item,
      customerLat: customerLocation.latitude,
      customerLng: customerLocation.longitude,
      partnerLat,
      partnerLng,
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

      Alert.alert('Success', 'Request sent to partner!');
    } catch (err) {
      console.error('Request error:', err);
      setRequestStatus(null);
      Alert.alert('Error', 'Network error');
    }
  };

  const isCustomer = mode === 'view' || mode === 'ngo';

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Item Details</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        <Text style={styles.name}>{item.item_name}</Text>
        <Text style={styles.category}>{item.category}</Text>
        <Text style={styles.text}>Available: {item.quantity}</Text>
        {item.details ? <Text style={styles.text}>{item.details}</Text> : null}
        <Text style={styles.text}>
          Partner: {item.partner_name || item.partnerName}
        </Text>
        <Text style={styles.text}>
          Partner: {item.partner_lat || item.partnerLat}, {item.partner_lng || item.partnerLng}
        </Text>
        {customerLocation ? (
          <Text style={styles.text}>
            You: {customerLocation.latitude.toFixed(5)}, {customerLocation.longitude.toFixed(5)}
          </Text>
        ) : loadingLocation ? (
          <Text style={styles.text}>Loading your location...</Text>
        ) : (
          <Text style={styles.textError}>No location saved</Text>
        )}
      </View>

      {isCustomer && (
        <>
          <Text style={styles.label}>Quantity needed:</Text>
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            value={quantityRequested}
            onChangeText={setQuantityRequested}
            placeholder="1"
          />
          <TouchableOpacity
            style={[
              styles.requestButton,
              requestStatus === 'pending' && styles.requestButtonDisabled,
            ]}
            onPress={handleSendRequest}
            disabled={requestStatus === 'pending'}
          >
            <Text style={styles.requestText}>
              {requestStatus === 'pending'
                ? 'Request sent!'
                : 'Send Request'}
            </Text>
          </TouchableOpacity>
        </>
      )}

      <TouchableOpacity
        style={[
          styles.routeButton,
          (loadingLocation || !customerLocation) && styles.routeButtonDisabled,
        ]}
        onPress={showRouteOnly}
        disabled={loadingLocation || !customerLocation}
      >
        <Text style={styles.routeText}>
          {loadingLocation
            ? 'Loading...'
            : customerLocation
            ? '🗺️ Show Road Route'
            : 'No Location'}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

export default ItemDetailsScreen;

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    padding: 20, 
    backgroundColor: '#f8fafc',
    paddingTop: 50,
  },
  header: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    alignItems: 'center', 
    marginBottom: 20 
  },
  title: { fontSize: 24, fontWeight: '700', color: '#1e293b' },
  logoutButton: { 
    backgroundColor: '#ef4444', 
    paddingHorizontal: 16, 
    paddingVertical: 8, 
    borderRadius: 8 
  },
  logoutText: { color: 'white', fontWeight: '600', fontSize: 14 },
  card: { 
    backgroundColor: 'white',
    borderRadius: 12, 
    padding: 20, 
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  name: { fontSize: 22, fontWeight: '700', marginBottom: 8, color: '#1e293b' },
  category: { fontSize: 16, color: '#3b82f6', fontWeight: '600', marginBottom: 12 },
  text: { fontSize: 15, marginBottom: 6, color: '#475569' },
  textError: { fontSize: 15, marginBottom: 6, color: '#ef4444', fontWeight: '500' },
  label: { fontSize: 16, fontWeight: '600', marginBottom: 8, color: '#1e293b' },
  input: { 
    borderWidth: 1, 
    borderColor: '#e2e8f0', 
    borderRadius: 10, 
    padding: 14, 
    fontSize: 16,
    marginBottom: 12,
    backgroundColor: 'white',
  },
  requestButton: { 
    backgroundColor: '#10b981', 
    paddingVertical: 16, 
    borderRadius: 12, 
    marginBottom: 16 
  },
  requestButtonDisabled: { backgroundColor: '#6b7280' },
  requestText: { 
    color: 'white', 
    textAlign: 'center', 
    fontWeight: '700', 
    fontSize: 16 
  },
  routeButton: { 
    backgroundColor: '#3b82f6', 
    paddingVertical: 18, 
    borderRadius: 12 
  },
  routeButtonDisabled: { backgroundColor: '#9ca3af' },
  routeText: { 
    color: 'white', 
    textAlign: 'center', 
    fontWeight: '700', 
    fontSize: 16 
  },
});
