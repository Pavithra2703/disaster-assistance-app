// src/screens/LoginScreen.js
import React, { useState } from 'react';
import {
    Alert,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';

// For Android emulator, 10.0.2.2 points to your PC (where Node is running)
// For real phone on Wi‑Fi, replace with your PC's LAN IP, e.g. 'http://192.168.1.10:3000'
const API_BASE = 'http://10.0.2.2:3000';

const LoginScreen = ({ navigation }) => {
  const [email, setEmail] = useState(''); // username
  const [password, setPassword] = useState('');

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('Error', 'Please enter email and password');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      let data;
      try {
        data = await res.json();
      } catch (e) {
        console.error('Login response not JSON:', e);
        throw new Error('Invalid server response');
      }

      if (!res.ok) {
        console.error('Login failed response:', data);
        Alert.alert('Login failed', data.message || 'Invalid credentials');
        return;
      }

      console.log('Login success:', data);

      // Navigate based on role from backend
      if (data.role === 'customer') {
        navigation.reset({
          index: 0,
          routes: [{ name: 'CustomerHome', params: { userId: data.userId } }],
        });
      } else if (data.role === 'partner') {
        navigation.reset({
          index: 0,
          routes: [{ name: 'PartnerHome', params: { userId: data.userId } }],
        });
      } else {
        Alert.alert('Error', 'Unknown user role');
      }
    } catch (err) {
      console.error('Login error (network or server):', err);
      Alert.alert('Error', 'Something went wrong');
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Login</Text>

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

      <TouchableOpacity style={styles.button} onPress={handleLogin}>
        <Text style={styles.buttonText}>Login</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.linkButton}
        onPress={() => navigation.navigate('Signup')}
      >
        <Text style={styles.linkText}>New user? Sign up</Text>
      </TouchableOpacity>
    </View>
  );
};

export default LoginScreen;

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#fff' },
  title: { fontSize: 28, fontWeight: '600', marginBottom: 24, textAlign: 'center' },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  button: {
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 8,
  },
  buttonText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
  linkButton: { marginTop: 16 },
  linkText: { textAlign: 'center', color: '#2563EB', fontWeight: '500' },
});
