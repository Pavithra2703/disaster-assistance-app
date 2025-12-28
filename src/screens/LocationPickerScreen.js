// src/screens/LocationPickerScreen.js
import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { Button, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

export default function LocationPickerScreen() {
  const navigation = useNavigation();

  // Avoid map on web
  if (Platform.OS === 'web') {
    return (
      <View style={styles.fallback}>
        <Text>Map picker works on Android/iOS only.</Text>
      </View>
    );
  }

  const [region, setRegion] = useState({
    latitude: 8.5241,
    longitude: 76.9366,
    latitudeDelta: 0.3,
    longitudeDelta: 0.3,
  });

  const [markerCoord, setMarkerCoord] = useState({
    latitude: 8.5241,
    longitude: 76.9366,
  });

  const onRegionChangeComplete = r => {
    setRegion(r);
    setMarkerCoord({ latitude: r.latitude, longitude: r.longitude });
  };

  const onConfirm = () => {
    navigation.navigate('Signup', {
      pickedLat: markerCoord.latitude,
      pickedLng: markerCoord.longitude,
    });
  };

  return (
    <View style={styles.container}>
      <MapView
        style={styles.map}          // use flex: 1
        region={region}
        onRegionChangeComplete={onRegionChangeComplete}
      >
        <Marker coordinate={markerCoord} />
      </MapView>
      <View style={styles.buttonContainer}>
        <Button title="Use this location" onPress={onConfirm} color="#0F766E" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },                 // IMPORTANT
  buttonContainer: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
  },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
