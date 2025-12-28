// src/screens/SignupScreen.js
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import {
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';

// For Android emulator talking to Node on your PC:
const API_BASE = 'http://10.0.2.2:3000';
// For a real phone on same Wi‑Fi, use your PC's IP instead.
// e.g. const API_BASE = 'http://192.168.1.10:3000';

const SignupScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const [name, setName] = useState('');
  const [role, setRole] = useState('customer'); // 'customer' or 'partner'
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [addressText, setAddressText] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  // when coming back from LocationPicker with params
  useEffect(() => {
    if (route.params?.pickedLat && route.params?.pickedLng) {
      setLat(String(route.params.pickedLat));
      setLng(String(route.params.pickedLng));
    }
  }, [route.params?.pickedLat, route.params?.pickedLng]);

  const handleSignup = async () => {
    if (!name || !role || !phone || !email || !password) {
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }

    const payload = {
      name,
      role,
      phone,
      email,
      password, // backend hashes into password_hash
      address_text: addressText || null,
      lat: lat ? Number(lat) : null,
      lng: lng ? Number(lng) : null,
    };

    try {
      const res = await fetch(`${API_BASE}/api/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data;
      try {
        data = await res.json();
      } catch (e) {
        console.error('Signup response not JSON:', e);
        throw new Error('Invalid server response');
      }

      if (!res.ok) {
        console.error('Signup failed response:', data);
        Alert.alert('Signup failed', data.message || 'Please try again');
        return;
      }

      // After success, go back to Login screen
      Alert.alert('Success', 'Account created', [
        {
          text: 'OK',
          onPress: () =>
            navigation.reset({
              index: 0,
              routes: [{ name: 'Login' }],
            }),
        },
      ]);
    } catch (err) {
      console.error('Signup error (network or server):', err);
      Alert.alert('Error', 'Something went wrong');
    }
  };

  const openMap = () => {
    navigation.navigate('LocationPicker', {
      from: 'Signup',
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Sign Up</Text>

      <TextInput
        style={styles.input}
        placeholder="Full Name"
        value={name}
        onChangeText={setName}
      />

      <TextInput
        style={styles.input}
        placeholder="Role (e.g. customer, partner)"
        value={role}
        onChangeText={setRole}
      />

      <TextInput
        style={styles.input}
        placeholder="Phone"
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />

      <TextInput
        style={styles.input}
        placeholder="Email"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />

      <TextInput
        style={styles.input}
        placeholder="Password"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />

      <TextInput
        style={[styles.input, styles.multiline]}
        placeholder="Address"
        value={addressText}
        onChangeText={setAddressText}
        multiline
      />

      <View style={styles.row}>
        <View style={{ flex: 1, marginRight: 6 }}>
          <TextInput
            style={styles.input}
            placeholder="Latitude"
            keyboardType="decimal-pad"
            value={lat}
            onChangeText={setLat}
          />
        </View>
        <View style={{ flex: 1, marginLeft: 6 }}>
          <TextInput
            style={styles.input}
            placeholder="Longitude"
            keyboardType="decimal-pad"
            value={lng}
            onChangeText={setLng}
          />
        </View>
      </View>

      <TouchableOpacity style={styles.mapButton} onPress={openMap}>
        <Text style={styles.mapButtonText}>
          {lat && lng ? 'Change location on map' : 'Pick location on map'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.button} onPress={handleSignup}>
        <Text style={styles.buttonText}>Create Account</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

export default SignupScreen;

const styles = StyleSheet.create({
  container: { padding: 24, backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '600', marginBottom: 24, textAlign: 'center' },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  mapButton: {
    backgroundColor: '#0F766E',
    paddingVertical: 10,
    borderRadius: 8,
    marginBottom: 16,
  },
  mapButtonText: { color: '#fff', textAlign: 'center', fontWeight: '500' },
  button: {
    backgroundColor: '#16A34A',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 8,
    marginBottom: 24,
  },
  buttonText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
});
