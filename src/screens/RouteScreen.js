import polyline from '@mapbox/polyline';
import { useRoute } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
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

const RouteScreen = () => {
  const route = useRoute();
  const { item, customerLat, customerLng, partnerLat, partnerLng } = route.params;

  const cLat = Number(customerLat);
  const cLng = Number(customerLng);
  const pLat = Number(partnerLat);
  const pLng = Number(partnerLng);

  const [routeCoords, setRouteCoords] = useState([]);
  const [roadDistance, setRoadDistance] = useState(0);
  const [loading, setLoading] = useState(true);

  const airDistanceKm = haversineDistance(cLat, cLng, pLat, pLng).toFixed(2);

  const region = {
    latitude: (cLat + pLat) / 2,
    longitude: (cLng + pLng) / 2,
    latitudeDelta: Math.abs(cLat - pLat) + 0.1,
    longitudeDelta: Math.abs(cLng - pLng) + 0.1,
  };

  useEffect(() => {
    const fetchRoute = async () => {
      try {
        const origin = `${pLng},${pLat}`; // lng,lat format for OSRM
        const destination = `${cLng},${cLat}`;
        const url = `http://router.project-osrm.org/route/v1/driving/${origin};${destination}?overview=full&geometries=polyline&steps=false`;

        const res = await fetch(url);
        const json = await res.json();

        if (json.routes && json.routes.length > 0) {
          const routeData = json.routes[0];
          const points = routeData.geometry;
          const decoded = polyline.decode(points, 5);
          const coords = decoded.map(([latitude, longitude]) => ({
            latitude,
            longitude,
          }));
          setRouteCoords(coords);
          setRoadDistance((routeData.distance / 1000).toFixed(2)); // meters to km
        }
      } catch (e) {
        console.warn('Error fetching OSRM route:', e);
      } finally {
        setLoading(false);
      }
    };

    if (pLat && pLng && cLat && cLng) {
      fetchRoute();
    }
  }, [cLat, cLng, pLat, pLng]);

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
      <Text style={styles.subtitle}>Air Distance: {airDistanceKm} km</Text>
      {loading ? (
        <Text style={styles.subtitle}>Loading route...</Text>
      ) : (
        <Text style={styles.subtitle}>Road Distance: {roadDistance} km</Text>
      )}

      <MapView style={styles.map} initialRegion={region}>
        <Marker coordinate={{ latitude: pLat, longitude: pLng }} title="Partner" />
        <Marker
          coordinate={{ latitude: cLat, longitude: cLng }}
          title="Customer"
          pinColor="green"
        />
        {routeCoords.length > 0 && (
          <Polyline
            coordinates={routeCoords}
            strokeColor="#2563eb"
            strokeWidth={4}
          />
        )}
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
