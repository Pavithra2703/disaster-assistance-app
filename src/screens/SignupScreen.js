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

import API_BASE from '../config/api';

const SignupScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const [name, setName] = useState('');
  const [role, setRole] = useState('customer');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [addressText, setAddressText] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');

  // LOG: screen mounted
  useEffect(() => {
    console.log('[SignupScreen] mounted');
    console.log('[SignupScreen] API_BASE =', API_BASE);
  }, []);

  // LOG: route params received from LocationPicker
  useEffect(() => {
    console.log('[SignupScreen] route params changed:', route.params);

    if (route.params?.pickedLat && route.params?.pickedLng) {
      console.log('[SignupScreen] picked location received');
      console.log('[SignupScreen] pickedLat =', route.params.pickedLat);
      console.log('[SignupScreen] pickedLng =', route.params.pickedLng);

      setLat(String(route.params.pickedLat));
      setLng(String(route.params.pickedLng));
    }
  }, [route.params?.pickedLat, route.params?.pickedLng]);

  const handleSignup = async () => {
    // LOG: button pressed
    console.log('[SignupScreen] Create Account button pressed');

    // LOG: current form values before validation
    console.log('[SignupScreen] current form values:', {
      name,
      role,
      phone,
      email,
      passwordLength: password.length,
      addressText,
      lat,
      lng,
    });

    // BEFORE validation
    if (!name || !role || !phone || !email || !password) {
      console.log('[SignupScreen] validation failed: missing required fields');
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }

    // AFTER validation success
    console.log('[SignupScreen] validation passed');

    const payload = {
      name,
      role,
      phone,
      email,
      password,
      address_text: addressText || null,
      lat: lat ? Number(lat) : null,
      lng: lng ? Number(lng) : null,
    };

    // LOG: payload created
    console.log('[SignupScreen] payload created:', payload);

    const signupUrl = `${API_BASE}/api/signup`;

    // LOG: final URL
    console.log('[SignupScreen] signup URL =', signupUrl);

    try {
      // BEFORE fetch
      console.log('[SignupScreen] sending POST request to signup endpoint');

      const res = await fetch(signupUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      // AFTER fetch returns
      console.log('[SignupScreen] fetch completed');
      console.log('[SignupScreen] response status =', res.status);
      console.log('[SignupScreen] response ok =', res.ok);

      let data;
      try {
        // BEFORE parsing JSON
        console.log('[SignupScreen] parsing response JSON');

        data = await res.json();

        // AFTER parsing JSON
        console.log('[SignupScreen] parsed response JSON:', data);
      } catch (e) {
        console.error('[SignupScreen] response was not valid JSON:', e);
        throw new Error('Invalid server response');
      }

      if (!res.ok) {
        // LOG: backend returned error response
        console.error('[SignupScreen] signup failed response from server:', data);
        Alert.alert('Signup failed', data.message || 'Please try again');
        return;
      }

      // LOG: signup success before navigation reset
      console.log('[SignupScreen] signup successful, preparing to reset navigation to Login');

      Alert.alert('Success', 'Account created', [
        {
          text: 'OK',
          onPress: () => {
            // BEFORE navigation reset
            console.log('[SignupScreen] resetting navigation to Login');

            navigation.reset({
              index: 0,
              routes: [{ name: 'Login' }],
            });

            // AFTER navigation reset call
            console.log('[SignupScreen] navigation.reset called');
          },
        },
      ]);
    } catch (err) {
      // LOG: network/server/catch block
      console.error('[SignupScreen] signup error (network or server):', err);
      Alert.alert('Error', 'Something went wrong');
    }
  };

  const openMap = () => {
    // LOG: map button pressed
    console.log('[SignupScreen] Pick location on map button pressed');

    // BEFORE navigation to map
    console.log('[SignupScreen] navigating to LocationPicker');

    navigation.navigate('LocationPicker', {
      from: 'Signup',
    });

    // AFTER navigation call
    console.log('[SignupScreen] navigation.navigate(LocationPicker) called');
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Sign Up</Text>

      <TextInput
        style={styles.input}
        placeholder="Full Name"
        value={name}
        onChangeText={(text) => {
          console.log('[SignupScreen] name changed:', text);
          setName(text);
        }}
      />

      <TextInput
        style={styles.input}
        placeholder="Role (e.g. customer, partner)"
        value={role}
        onChangeText={(text) => {
          console.log('[SignupScreen] role changed:', text);
          setRole(text);
        }}
      />

      <TextInput
        style={styles.input}
        placeholder="Phone"
        keyboardType="phone-pad"
        value={phone}
        onChangeText={(text) => {
          console.log('[SignupScreen] phone changed:', text);
          setPhone(text);
        }}
      />

      <TextInput
        style={styles.input}
        placeholder="Email"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={(text) => {
          console.log('[SignupScreen] email changed:', text);
          setEmail(text);
        }}
      />

      <TextInput
        style={styles.input}
        placeholder="Password"
        secureTextEntry
        value={password}
        onChangeText={(text) => {
          console.log('[SignupScreen] password changed, length =', text.length);
          setPassword(text);
        }}
      />

      <TextInput
        style={[styles.input, styles.multiline]}
        placeholder="Address"
        value={addressText}
        onChangeText={(text) => {
          console.log('[SignupScreen] address changed:', text);
          setAddressText(text);
        }}
        multiline
      />

      <View style={styles.row}>
        <View style={{ flex: 1, marginRight: 6 }}>
          <TextInput
            style={styles.input}
            placeholder="Latitude"
            keyboardType="decimal-pad"
            value={lat}
            onChangeText={(text) => {
              console.log('[SignupScreen] latitude changed:', text);
              setLat(text);
            }}
          />
        </View>
        <View style={{ flex: 1, marginLeft: 6 }}>
          <TextInput
            style={styles.input}
            placeholder="Longitude"
            keyboardType="decimal-pad"
            value={lng}
            onChangeText={(text) => {
              console.log('[SignupScreen] longitude changed:', text);
              setLng(text);
            }}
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