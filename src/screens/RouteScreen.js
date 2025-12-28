import { useRoute } from '@react-navigation/native';
import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';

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

function buildSampleRoute(lat1, lng1, lat2, lng2) {
  const midLat = (lat1 + lat2) / 2;
  const midLng = (lng1 + lng2) / 2;
  const offLat = (lat2 - lat1) * 0.1;
  const offLng = (lng2 - lng1) * 0.1;

  return [
    { latitude: lat1, longitude: lng1 },
    { latitude: midLat + offLat, longitude: midLng - offLng },
    { latitude: midLat - offLat, longitude: midLng + offLng },
    { latitude: lat2, longitude: lng2 },
  ];
}

const RouteScreen = () => {
  const route = useRoute();
  const { item, customerLat, customerLng, partnerLat, partnerLng } = route.params;

  const cLat = Number(customerLat);
  const cLng = Number(customerLng);
  const pLat = Number(partnerLat);
  const pLng = Number(partnerLng);

  const distanceKm = haversineDistance(cLat, cLng, pLat, pLng).toFixed(2);

  const region = {
    latitude: (cLat + pLat) / 2,
    longitude: (cLng + pLng) / 2,
    latitudeDelta: Math.abs(cLat - pLat) + 0.1,
    longitudeDelta: Math.abs(cLng - pLng) + 0.1,
  };

  const routeCoords = buildSampleRoute(pLat, pLng, cLat, cLng);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.fallback}>
        <Text>Map is only available on device/emulator.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        Route for: {item?.item_name || item?.description}
      </Text>
      <Text style={styles.subtitle}>Distance: {distanceKm} km</Text>

      <MapView style={styles.map} initialRegion={region}>
        <Marker coordinate={{ latitude: pLat, longitude: pLng }} title="Partner" />
        <Marker
          coordinate={{ latitude: cLat, longitude: cLng }}
          title="Customer"
          pinColor="green"
        />
        <Polyline coordinates={routeCoords} strokeColor="#2563eb" strokeWidth={4} />
      </MapView>
    </View>
  );
};

export default RouteScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  title: { fontSize: 16, fontWeight: '600', marginTop: 12, textAlign: 'center' },
  subtitle: { fontSize: 14, textAlign: 'center', marginBottom: 8 },
  map: { flex: 1, marginTop: 8 },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
