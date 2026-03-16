// src/screens/CustomerRequirementsScreen.js
import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { CATEGORIES } from '../constants/categories';

import API_BASE from '../config/api';

const CustomerRequirementsScreen = () => {
    const route      = useRoute();
    const navigation = useNavigation();
    const userId     = route.params?.userId;

    const [selectedCategory,   setSelectedCategory]   = useState(CATEGORIES[0]);
    const [specificNeed,       setSpecificNeed]       = useState('');
    const [quantity,           setQuantity]           = useState('');
    const [description,        setDescription]        = useState('');
    const [nearestNgo,         setNearestNgo]         = useState(null);
    const [loadingNearest,     setLoadingNearest]     = useState(false);
    const [showNearestSection, setShowNearestSection] = useState(false);
    const [requesting,         setRequesting]         = useState(false);

    const handleLogout = () => {
        navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    };

    // ── Post to requirements table ──
    const handleSubmit = async () => {
        if (!specificNeed || !quantity) {
            Alert.alert('Error', 'Please enter what you need and the quantity');
            return;
        }
        try {
            const res = await fetch(`${API_BASE}/api/requirements`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({
                    customerId: userId,
                    category:   selectedCategory,
                    item_name:  specificNeed,
                    quantity,
                    details:    description,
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

    // ── Auto-allocation request ──
    const handleRequestNow = async () => {
        if (!quantity || Number(quantity) <= 0) {
            Alert.alert('Error', 'Please enter a quantity before requesting');
            return;
        }
        try {
            setRequesting(true);
            const res = await fetch(`${API_BASE}/api/requests`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({
                    customerId:        userId,
                    category:          selectedCategory,
                    quantityRequested: Number(quantity),
                    description:       specificNeed || description || null,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                Alert.alert('Error', data.message || 'Could not send request');
                return;
            }
            navigation.navigate('RequestStatusScreen', {
                requestId: data.requestId,
                item:      { item_name: specificNeed || selectedCategory, category: selectedCategory },
                victimLat: null,
                victimLng: null,
                userId,
            });
        } catch (err) {
            console.error('Request now error:', err);
            Alert.alert('Error', 'Network or server error');
        } finally {
            setRequesting(false);
        }
    };

    const fetchNearestNgo = async (category) => {
        if (!userId) return;
        setLoadingNearest(true);
        try {
            const res = await fetch(
                `${API_BASE}/api/ngos/nearest?category=${encodeURIComponent(category)}&customerId=${userId}`,
                { method: 'GET', headers: { 'Content-Type': 'application/json' } }
            );
            const responseText = await res.text();
            if (!res.ok) { setShowNearestSection(false); return; }
            let data;
            try { data = JSON.parse(responseText); } catch { setShowNearestSection(false); return; }
            if (data.ngo) { setNearestNgo(data.ngo); setShowNearestSection(true); }
            else { setShowNearestSection(false); }
        } catch (err) {
            console.error('Nearest NGO fetch error:', err);
            setShowNearestSection(false);
        } finally {
            setLoadingNearest(false);
        }
    };

    useEffect(() => {
        fetchNearestNgo(selectedCategory);
    }, [selectedCategory]);

    const handleSelectNearestNgo = () => {
        if (!nearestNgo) { Alert.alert('Error', 'No nearest NGO available'); return; }
        navigation.navigate('NgoItemsList', {
            customerId:             userId,
            category:               selectedCategory,
            selectedPartnerId:      nearestNgo.id,
            selectedPartnerName:    nearestNgo.name,
            selectedPartnerDetails: nearestNgo,
            requirement: { item_name: specificNeed, quantity, details: description },
        });
    };

    const handleViewNgos = () => {
        navigation.navigate('NgoItemsList', { customerId: userId, category: selectedCategory });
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
                        style={[styles.categoryChip, selectedCategory === cat && styles.categoryChipSelected]}
                        onPress={() => setSelectedCategory(cat)}
                    >
                        <Text style={[styles.categoryText, selectedCategory === cat && styles.categoryTextSelected]}>
                            {cat}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            <Text style={styles.label}>What do you need specifically?</Text>
            <TextInput
                style={styles.input}
                value={specificNeed}
                onChangeText={setSpecificNeed}
                placeholder={
                    selectedCategory === 'Medicines'         ? 'e.g. Paracetamol 500mg' :
                    selectedCategory === 'Grains'            ? 'e.g. Rice 25kg bag' :
                    selectedCategory === 'Fruits'            ? 'e.g. Bananas' :
                    selectedCategory === 'Clothes'           ? 'e.g. Warm blanket' :
                    selectedCategory === 'Vegetables'        ? 'e.g. Tomatoes' :
                    selectedCategory === 'Pulses'            ? 'e.g. Lentils' :
                    selectedCategory === 'Snacks'            ? 'e.g. Biscuits' :
                    selectedCategory === 'Personal Wellness' ? 'e.g. Soap' :
                    selectedCategory === 'Stationery'        ? 'e.g. Notebooks' :
                    'Describe what you need'
                }
            />
            <Text style={styles.hint}>
                This is shown to the assigned partner so they know exactly what to bring.
            </Text>

            <Text style={styles.label}>Quantity</Text>
            <TextInput
                style={styles.input}
                value={quantity}
                onChangeText={setQuantity}
                placeholder="e.g. 10"
                keyboardType="number-pad"
            />

            <Text style={styles.label}>Additional details</Text>
            <TextInput
                style={styles.textArea}
                multiline
                value={description}
                onChangeText={setDescription}
                placeholder="Any extra info — urgency, location details, special needs"
            />

            {/* ── Auto-allocation box — title and subtitle removed, button renamed ── */}
            <View style={styles.autoRequestBox}>
                <TouchableOpacity
                    style={[styles.requestNowButton, requesting && styles.requestNowButtonDisabled]}
                    onPress={handleRequestNow}
                    disabled={requesting}
                >
                    <Text style={styles.requestNowText}>
                        {requesting ? 'Finding best partner...' : 'Request now'}
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Nearest NGO section — unchanged */}
            {showNearestSection && (
                <View style={styles.nearestNgoSection}>
                    <Text style={styles.sectionTitle}>Nearest NGO Found!</Text>
                    {loadingNearest ? (
                        <View style={styles.loadingContainer}>
                            <ActivityIndicator size="small" color="#2563EB" />
                            <Text style={styles.loadingText}>Finding nearest NGO...</Text>
                        </View>
                    ) : nearestNgo ? (
                        <>
                            <View style={styles.ngoCard}>
                                <Text style={styles.ngoName}>{nearestNgo.name}</Text>
                                <Text style={styles.ngoDistance}>
                                    {nearestNgo.distance ? `${nearestNgo.distance.toFixed(1)} km away` : 'Nearby'}
                                </Text>
                                <Text style={styles.ngoAddress} numberOfLines={2}>{nearestNgo.address}</Text>
                            </View>
                            <TouchableOpacity
                                style={[styles.submitButton, styles.selectNgoButton]}
                                onPress={handleSelectNearestNgo}
                            >
                                <Text style={styles.submitText}>View Item Details</Text>
                            </TouchableOpacity>
                        </>
                    ) : (
                        <Text style={styles.noNgoText}>No NGOs found nearby for this category</Text>
                    )}
                </View>
            )}

            <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
                <Text style={styles.submitText}>Post requirement</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.secondaryButton} onPress={handleViewNgos}>
                <Text style={styles.secondaryText}>View all NGOs for this category</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.loginButton} onPress={handleLogout}>
                <Text style={styles.loginText}>Go to Login</Text>
            </TouchableOpacity>
        </ScrollView>
    );
};

export default CustomerRequirementsScreen;

const styles = StyleSheet.create({
    container:    { padding: 24, backgroundColor: '#fff' },
    header:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    title:        { fontSize: 24, fontWeight: '600', textAlign: 'center', flex: 1 },
    logoutButton: { backgroundColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    logoutText:   { color: '#fff', fontSize: 12, fontWeight: '500' },

    label: { fontWeight: '500', marginBottom: 6, marginTop: 12, color: '#0f172a' },
    hint:  { fontSize: 11, color: '#94a3b8', marginTop: 4, marginBottom: 4 },

    categoriesContainer: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
    categoryChip: {
        paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16,
        borderWidth: 1, borderColor: '#ccc', marginRight: 8, marginBottom: 8,
    },
    categoryChipSelected: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
    categoryText:         { fontSize: 12, color: '#111' },
    categoryTextSelected: { color: '#fff' },

    input: {
        borderWidth: 1, borderColor: '#ccc', borderRadius: 8,
        paddingHorizontal: 12, paddingVertical: 10,
    },
    textArea: {
        borderWidth: 1, borderColor: '#ccc', borderRadius: 8,
        padding: 10, minHeight: 70, textAlignVertical: 'top',
    },

    // Auto-allocation box — only the button inside now
    autoRequestBox: {
        backgroundColor: '#f0fdf4',
        borderWidth:      1,
        borderColor:      '#16a34a',
        borderRadius:     12,
        padding:          16,
        marginTop:        20,
    },
    requestNowButton:         { backgroundColor: '#16a34a', paddingVertical: 13, borderRadius: 8 },
    requestNowButtonDisabled: { backgroundColor: '#6b7280' },
    requestNowText: { color: '#fff', textAlign: 'center', fontWeight: '600', fontSize: 15 },

    submitButton:    { backgroundColor: '#2563EB', paddingVertical: 12, borderRadius: 8, marginTop: 16 },
    submitText:      { color: '#fff', textAlign: 'center', fontWeight: '600' },
    secondaryButton: { marginTop: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#2563EB' },
    secondaryText:   { color: '#2563EB', textAlign: 'center', fontWeight: '500' },
    loginButton:     { marginTop: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: '#e5e7eb' },
    loginText:       { color: '#111', textAlign: 'center', fontWeight: '500' },

    nearestNgoSection: {
        backgroundColor: '#F0F9FF', padding: 16, borderRadius: 12,
        marginTop: 16, marginBottom: 16, borderWidth: 1, borderColor: '#2563EB',
    },
    sectionTitle:     { fontSize: 18, fontWeight: '600', color: '#2563EB', marginBottom: 12, textAlign: 'center' },
    ngoCard: {
        backgroundColor: '#fff', padding: 16, borderRadius: 8, marginBottom: 12,
        shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1, shadowRadius: 4, elevation: 3,
    },
    ngoName:          { fontSize: 16, fontWeight: '600', color: '#111', marginBottom: 4 },
    ngoDistance:      { fontSize: 14, color: '#059669', fontWeight: '500', marginBottom: 4 },
    ngoAddress:       { fontSize: 12, color: '#666', lineHeight: 16 },
    selectNgoButton:  { backgroundColor: '#059669' },
    loadingContainer: { alignItems: 'center', paddingVertical: 20 },
    loadingText:      { marginTop: 8, color: '#666', fontSize: 14 },
    noNgoText:        { textAlign: 'center', color: '#666', fontSize: 14, fontStyle: 'italic' },
});