// src/screens/CustomerRequirementsScreen.js
import { useNavigation, useRoute } from '@react-navigation/native';
import { useState } from 'react';
import {
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { CATEGORIES } from '../constants/categories';

const API_BASE = 'http://10.0.2.2:3000';

const CustomerRequirementsScreen = () => {
  const route = useRoute();
  const navigation = useNavigation();
  const userId = route.params?.userId;

  const [selectedCategory, setSelectedCategory] = useState(CATEGORIES[0]);
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [description, setDescription] = useState('');

  const handleLogout = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: 'Login' }],
    });
  };

  const handleSubmit = async () => {
    if (!itemName || !quantity) {
      Alert.alert('Error', 'Please enter item name and quantity');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/requirements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: userId,
          category: selectedCategory,
          item_name: itemName,
          quantity,
          details: description,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        Alert.alert('Error', data.message || 'Could not save requirement');
        return;
      }

      Alert.alert('Success', 'Requirement posted');
    } catch (err) {
      console.error('Requirement post error:', err);
      Alert.alert('Error', 'Network or server error');
    }
  };

  const handleViewNgos = () => {
    navigation.navigate('NgoItemsList', {
      customerId: userId,
      category: selectedCategory,
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Post Requirement</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.label}>Select category</Text>
      <View style={styles.categoriesContainer}>
        {CATEGORIES.map(cat => (
          <TouchableOpacity
            key={cat}
            style={[
              styles.categoryChip,
              selectedCategory === cat && styles.categoryChipSelected,
            ]}
            onPress={() => setSelectedCategory(cat)}
          >
            <Text
              style={[
                styles.categoryText,
                selectedCategory === cat && styles.categoryTextSelected,
              ]}
            >
              {cat}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={styles.label}>Item name</Text>
      <TextInput
        style={styles.input}
        value={itemName}
        onChangeText={setItemName}
        placeholder="e.g. Rice"
      />

      <Text style={styles.label}>Quantity</Text>
      <TextInput
        style={styles.input}
        value={quantity}
        onChangeText={setQuantity}
        placeholder="e.g. 10 kg"
      />

      <Text style={styles.label}>Details</Text>
      <TextInput
        style={styles.textArea}
        multiline
        value={description}
        onChangeText={setDescription}
        placeholder="Any extra info"
      />

      <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
        <Text style={styles.submitText}>Post requirement</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.secondaryButton} onPress={handleViewNgos}>
        <Text style={styles.secondaryText}>View nearby NGOs for this category</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.loginButton} onPress={handleLogout}>
        <Text style={styles.loginText}>Go to Login</Text>
      </TouchableOpacity>
    </ScrollView>
  );
};

export default CustomerRequirementsScreen;

const styles = StyleSheet.create({
  container: { padding: 24, backgroundColor: '#fff' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 24, fontWeight: '600', textAlign: 'center', flex: 1 },
  logoutButton: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  logoutText: { color: '#fff', fontSize: 12, fontWeight: '500' },
  label: { fontWeight: '500', marginBottom: 8, marginTop: 8 },
  categoriesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  categoryChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ccc',
    marginRight: 8,
    marginBottom: 8,
  },
  categoryChipSelected: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  categoryText: { fontSize: 12, color: '#111' },
  categoryTextSelected: { color: '#fff' },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  textArea: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: 10,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  submitButton: {
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  submitText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
  secondaryButton: {
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2563EB',
  },
  secondaryText: { color: '#2563EB', textAlign: 'center', fontWeight: '500' },
  loginButton: {
    marginTop: 20,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#e5e7eb',
  },
  loginText: { color: '#111', textAlign: 'center', fontWeight: '500' },
});
