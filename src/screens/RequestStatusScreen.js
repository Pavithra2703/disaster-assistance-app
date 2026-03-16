// RequestStatusScreen.js
import { useNavigation, useRoute } from '@react-navigation/native';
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
});