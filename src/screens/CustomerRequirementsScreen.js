// src/screens/CustomerRequirementsScreen.js
//
// Voice: expo-av records WAV → sends to Python /transcribe
// Offline: AsyncStorage queue via submitRequest / useNetworkSync
//
// Install:
//   npx expo install expo-av
//   npx expo install @react-native-async-storage/async-storage
//   npx expo install @react-native-community/netinfo

import { useNavigation, useRoute } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { Audio }         from 'expo-av';
import { CATEGORIES }    from '../constants/categories';
import API_BASE          from '../config/api';
import { submitRequest } from '../utils/offlineQueue';
import useNetworkSync    from '../hooks/useNetworkSync';
import NetworkBanner     from '../components/NetworkBanner';

// ─── Chatbot server URL ───────────────────────────────────────────────────────
const CHATBOT_BASE = 'http://10.161.218.83:5001';

// ─────────────────────────────────────────────────────────────────────────────
// WAV recording preset
// ─────────────────────────────────────────────────────────────────────────────
const WAV_RECORDING_OPTIONS = {
    android: {
        extension:        '.wav',
        outputFormat:     Audio.AndroidOutputFormat.DEFAULT,
        audioEncoder:     Audio.AndroidAudioEncoder.DEFAULT,
        sampleRate:       16000,
        numberOfChannels: 1,
        bitRate:          128000,
    },
    ios: {
        extension:            '.wav',
        audioQuality:         Audio.IOSAudioQuality.HIGH,
        sampleRate:           16000,
        numberOfChannels:     1,
        bitRate:              128000,
        linearPCMBitDepth:    16,
        linearPCMIsBigEndian: false,
        linearPCMIsFloat:     false,
    },
    web: {},
};

// ─────────────────────────────────────────────────────────────────────────────
// useAudioRecorder hook
// ─────────────────────────────────────────────────────────────────────────────
function useAudioRecorder({ onTranscribed, onError }) {
    const [isRecording,    setIsRecording]    = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);
    const recordingRef                        = useRef(null);

    const startRecording = async () => {
        try {
            const { granted } = await Audio.requestPermissionsAsync();
            if (!granted) { onError('Microphone permission denied.'); return; }
            await Audio.setAudioModeAsync({
                allowsRecordingIOS:         true,
                playsInSilentModeIOS:       true,
                shouldDuckAndroid:          true,
                playThroughEarpieceAndroid: false,
            });
            const { recording } = await Audio.Recording.createAsync(WAV_RECORDING_OPTIONS);
            recordingRef.current = recording;
            setIsRecording(true);
        } catch (err) {
            console.error('Start recording error:', err);
            onError('Could not start recording. Check mic permissions.');
        }
    };

    const stopRecording = async () => {
        if (!recordingRef.current) return;
        setIsRecording(false);
        setIsTranscribing(true);
        try {
            await recordingRef.current.stopAndUnloadAsync();
            const uri = recordingRef.current.getURI();
            recordingRef.current = null;
            await Audio.setAudioModeAsync({ allowsRecordingIOS: false });

            const formData = new FormData();
            formData.append('audio', { uri, name: 'recording.wav', type: 'audio/wav' });

            const res  = await fetch(`${CHATBOT_BASE}/transcribe`, { method: 'POST', body: formData });
            const data = await res.json();
            if (data.text) onTranscribed(data.text);
            else           onError(data.error ?? 'Could not understand. Please try again.');
        } catch (err) {
            console.error('Transcribe error:', err);
            onError('Transcription failed. Make sure chatbot server is running.');
        } finally {
            setIsTranscribing(false);
        }
    };

    const toggleRecording = () => { if (isRecording) stopRecording(); else startRecording(); };
    return { isRecording, isTranscribing, toggleRecording };
}

// ─────────────────────────────────────────────────────────────────────────────
// Mic button
// ─────────────────────────────────────────────────────────────────────────────
const MicButton = ({ isRecording, isTranscribing, onPress }) => {
    const pulseAnim = useRef(new Animated.Value(1)).current;
    const ringAnim  = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        if (isRecording) {
            Animated.loop(Animated.sequence([
                Animated.timing(pulseAnim, { toValue: 1.15, duration: 500, useNativeDriver: true }),
                Animated.timing(pulseAnim, { toValue: 1,    duration: 500, useNativeDriver: true }),
            ])).start();
            Animated.loop(Animated.sequence([
                Animated.timing(ringAnim, { toValue: 1.7, duration: 700, useNativeDriver: true }),
                Animated.timing(ringAnim, { toValue: 1,   duration: 0,   useNativeDriver: true }),
            ])).start();
        } else {
            pulseAnim.stopAnimation(); pulseAnim.setValue(1);
            ringAnim.stopAnimation();  ringAnim.setValue(1);
        }
    }, [isRecording]);

    const bg   = isTranscribing ? '#f59e0b' : isRecording ? '#ef4444' : '#2563EB';
    const icon = isTranscribing ? '⏳' : isRecording ? '⏹' : '🎙️';

    return (
        <TouchableOpacity onPress={onPress} disabled={isTranscribing} activeOpacity={0.8}>
            <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                {isRecording && (
                    <Animated.View style={{
                        position: 'absolute', width: 44, height: 44, borderRadius: 22,
                        backgroundColor: '#ef444430', transform: [{ scale: ringAnim }],
                    }} />
                )}
                <Animated.View style={{
                    width: 44, height: 44, borderRadius: 22, backgroundColor: bg,
                    alignItems: 'center', justifyContent: 'center',
                    transform: [{ scale: pulseAnim }],
                }}>
                    <Text style={{ fontSize: 20 }}>{icon}</Text>
                </Animated.View>
            </View>
        </TouchableOpacity>
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// Chatbot Modal
// ─────────────────────────────────────────────────────────────────────────────
const ChatbotModal = ({ visible, onClose, userId, onMedicinesDetected }) => {
    const [messages,   setMessages]   = useState([]);
    const [inputText,  setInputText]  = useState('');
    const [loading,    setLoading]    = useState(false);
    const [voiceError, setVoiceError] = useState(null);
    const scrollRef = useRef(null);

    const audio = useAudioRecorder({
        onTranscribed: (text) => {
            setVoiceError(null);
            setInputText(text);
            setTimeout(() => sendMessage(text), 400);
        },
        onError: (msg) => setVoiceError(msg),
    });

    const sendMessage = async (text) => {
        const trimmed = (typeof text === 'string' ? text : inputText).trim();
        if (!trimmed) return;
        setMessages(prev => [...prev, { role: 'user', text: trimmed }]);
        setInputText('');
        setLoading(true);
        try {
            const res  = await fetch(`${CHATBOT_BASE}/chat`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body:   JSON.stringify({ message: trimmed }),
            });
            const data = await res.json();
            const top  = data.top_match;
            let botText = data.message ?? "Here's what I found.";
            if (top) {
                botText +=
                    `\n\n🔍 Condition  : ${top.disease}` +
                    `\n💊 Medicines  : ${(data.medicines ?? []).join(', ') || top.medication}` +
                    `\n📊 Confidence : ${top.confidence} (score ${top.score})`;
                if (data.other_possibilities?.length)
                    botText += `\n\nAlso possible: ${data.other_possibilities.map(o => o.disease).join(', ')}`;
                botText += `\n\n${data.disclaimer}`;
            }
            setMessages(prev => [...prev, { role: 'bot', text: botText }]);
            if (data.medicines?.length) {
                onMedicinesDetected({
                    topMatch:   top?.disease   ?? 'Unknown condition',
                    medicines:  data.medicines,
                    confidence: top?.confidence ?? null,
                    score:      top?.score      ?? null,
                    alsoLikely: data.other_possibilities?.map(o => `${o.disease} (${o.score})`).join(', ') ?? null,
                });
            }
        } catch (err) {
            console.error('Chatbot error:', err);
            setMessages(prev => [...prev, {
                role: 'bot',
                text: '⚠️ Could not reach the health assistant. Make sure chatbot_server.py is running on port 5001.',
            }]);
        } finally {
            setLoading(false);
            setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
        }
    };

    const handleClose = () => { setMessages([]); setInputText(''); setVoiceError(null); onClose(); };

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
            <View style={chatStyles.overlay}>
                <View style={chatStyles.sheet}>
                    <View style={chatStyles.header}>
                        <View style={chatStyles.headerLeft}>
                            <View style={chatStyles.avatar}>
                                <Text style={chatStyles.avatarText}>🩺</Text>
                            </View>
                            <View>
                                <Text style={chatStyles.headerTitle}>Health Assistant</Text>
                                <Text style={chatStyles.headerSub}>Type or tap 🎙️ to speak</Text>
                            </View>
                        </View>
                        <TouchableOpacity onPress={handleClose} style={chatStyles.closeBtn}>
                            <Text style={chatStyles.closeBtnText}>✕</Text>
                        </TouchableOpacity>
                    </View>

                    {(audio.isRecording || audio.isTranscribing || voiceError) && (
                        <View style={[
                            chatStyles.voiceBanner,
                            voiceError           && chatStyles.voiceBannerError,
                            audio.isTranscribing && chatStyles.voiceBannerProcessing,
                        ]}>
                            <Text style={chatStyles.voiceBannerText}>
                                {voiceError
                                    ? `⚠️ ${voiceError}`
                                    : audio.isTranscribing ? '⏳ Converting speech to text…'
                                    : '🔴 Recording… tap ⏹ to stop'}
                            </Text>
                        </View>
                    )}

                    <ScrollView
                        ref={scrollRef}
                        style={chatStyles.messageList}
                        contentContainerStyle={{ paddingVertical: 12 }}
                        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
                    >
                        {messages.length === 0 && (
                            <View style={chatStyles.emptyHint}>
                                <Text style={chatStyles.emptyEmoji}>💬</Text>
                                <Text style={chatStyles.emptyText}>
                                    Tap 🎙️ and speak, or type what you're experiencing.
                                </Text>
                                <View style={chatStyles.exampleChips}>
                                    {['I have skin burns', 'Fever and chills', 'Severe headache', 'Stomach pain'].map(ex => (
                                        <TouchableOpacity key={ex} style={chatStyles.chip} onPress={() => sendMessage(ex)}>
                                            <Text style={chatStyles.chipText}>{ex}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        )}
                        {messages.map((msg, i) => (
                            <View key={i} style={[chatStyles.bubble, msg.role === 'user' ? chatStyles.userBubble : chatStyles.botBubble]}>
                                {msg.role === 'bot' && <Text style={chatStyles.bubbleLabel}>Assistant</Text>}
                                <Text style={[chatStyles.bubbleText, msg.role === 'user' && chatStyles.userBubbleText]}>
                                    {msg.text}
                                </Text>
                            </View>
                        ))}
                        {loading && (
                            <View style={[chatStyles.bubble, chatStyles.botBubble]}>
                                <ActivityIndicator size="small" color="#2563EB" />
                                <Text style={[chatStyles.bubbleText, { marginTop: 4 }]}>Analysing symptoms…</Text>
                            </View>
                        )}
                    </ScrollView>

                    <View style={chatStyles.inputRow}>
                        <TextInput
                            style={chatStyles.input}
                            value={inputText}
                            onChangeText={setInputText}
                            placeholder={
                                audio.isRecording    ? 'Recording… tap ⏹ to stop' :
                                audio.isTranscribing ? 'Converting speech…' :
                                'Describe your symptoms…'
                            }
                            placeholderTextColor="#94a3b8"
                            onSubmitEditing={() => sendMessage(inputText)}
                            returnKeyType="send"
                            editable={!loading && !audio.isRecording && !audio.isTranscribing}
                        />
                        <MicButton isRecording={audio.isRecording} isTranscribing={audio.isTranscribing} onPress={audio.toggleRecording} />
                        <TouchableOpacity
                            style={[chatStyles.sendBtn, (loading || audio.isRecording || audio.isTranscribing) && chatStyles.sendBtnDisabled]}
                            onPress={() => sendMessage(inputText)}
                            disabled={loading || audio.isRecording || audio.isTranscribing}
                        >
                            <Text style={chatStyles.sendBtnText}>{loading ? '…' : '➤'}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// Medicine Booking Modal
// ─────────────────────────────────────────────────────────────────────────────
const MedicineBookingModal = ({ visible, parsed, userId, onClose, onBooked }) => {
    const [selected,   setSelected]   = useState({});
    const [quantities, setQuantities] = useState({});
    const [booking,    setBooking]    = useState(false);

    useEffect(() => {
        if (parsed?.medicines) {
            const sel = {}, qty = {};
            parsed.medicines.forEach(m => { sel[m] = true; qty[m] = '1'; });
            setSelected(sel); setQuantities(qty);
        }
    }, [parsed]);

    const toggleMed = (med) => setSelected(prev => ({ ...prev, [med]: !prev[med] }));

    // ── Uses submitRequest so medicine requests are also queued when offline ──
    const handleBook = async () => {
        const chosen = (parsed?.medicines ?? []).filter(m => selected[m]);
        if (!chosen.length) { Alert.alert('No medicines selected', 'Select at least one.'); return; }
        setBooking(true);
        const results = [];

        for (const med of chosen) {
            const result = await submitRequest({
                customerId:        userId,
                category:          'Medicines',
                quantityRequested: Number(quantities[med]) || 1,
                description:       med,
            });
            results.push({ med, ...result });
        }

        setBooking(false);
        const succeeded = results.filter(r => r.success);
        const online    = results.filter(r => r.success && r.online);
        const queued    = results.filter(r => r.success && !r.online);
        const failed    = results.filter(r => !r.success);

        if (succeeded.length) {
            const requestIds = online.map(r => r.requestId).filter(Boolean);
            onBooked(requestIds);

            let msg = '';
            if (online.length)  msg += `${online.length} request(s) sent for auto-allocation.`;
            if (queued.length)  msg += `\n${queued.length} saved offline — will send when you reconnect.`;
            if (failed.length)  msg += `\n${failed.length} could not be processed.`;
            Alert.alert('✅ Done!', msg.trim());
        } else {
            Alert.alert('Error', 'All requests failed. Please try again.');
        }
    };

    if (!parsed) return null;
    const confColor = parsed.confidence === 'High' ? '#16a34a' : parsed.confidence === 'Moderate' ? '#d97706' : '#dc2626';

    return (
        <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
            <View style={bookStyles.overlay}>
                <View style={bookStyles.card}>
                    <View style={bookStyles.diagnosisRow}>
                        <Text style={bookStyles.diagnosisEmoji}>🔍</Text>
                        <View style={{ flex: 1 }}>
                            <Text style={bookStyles.diagnosisLabel}>DETECTED CONDITION</Text>
                            <Text style={bookStyles.diagnosisName}>{parsed.topMatch}</Text>
                        </View>
                        {parsed.confidence && (
                            <View style={[bookStyles.badge, { backgroundColor: confColor + '22', borderColor: confColor }]}>
                                <Text style={[bookStyles.badgeText, { color: confColor }]}>{parsed.confidence}</Text>
                            </View>
                        )}
                    </View>
                    {parsed.alsoLikely && <Text style={bookStyles.alsoLikely}>Also possible: {parsed.alsoLikely}</Text>}
                    <Text style={bookStyles.sectionTitle}>💊 Recommended medicines</Text>
                    <Text style={bookStyles.subtitle}>Select medicines to request. Nearest NGO auto-assigned.</Text>
                    {parsed.medicines.map((med, i) => (
                        <View key={i} style={bookStyles.medRow}>
                            <TouchableOpacity
                                style={[bookStyles.checkbox, selected[med] && bookStyles.checkboxChecked]}
                                onPress={() => toggleMed(med)}
                            >
                                {selected[med] && <Text style={bookStyles.checkmark}>✓</Text>}
                            </TouchableOpacity>
                            <Text style={bookStyles.medName}>{med}</Text>
                            {selected[med] && (
                                <View style={bookStyles.qtyBox}>
                                    <TouchableOpacity style={bookStyles.qtyBtn} onPress={() => setQuantities(prev => ({ ...prev, [med]: String(Math.max(1, (Number(prev[med]) || 1) - 1)) }))}>
                                        <Text style={bookStyles.qtyBtnText}>−</Text>
                                    </TouchableOpacity>
                                    <Text style={bookStyles.qtyValue}>{quantities[med] || '1'}</Text>
                                    <TouchableOpacity style={bookStyles.qtyBtn} onPress={() => setQuantities(prev => ({ ...prev, [med]: String((Number(prev[med]) || 1) + 1) }))}>
                                        <Text style={bookStyles.qtyBtnText}>+</Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    ))}
                    <View style={bookStyles.actions}>
                        <TouchableOpacity style={bookStyles.noBtn} onPress={onClose} disabled={booking}>
                            <Text style={bookStyles.noBtnText}>No, skip</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[bookStyles.yesBtn, booking && bookStyles.yesBtnDisabled]} onPress={handleBook} disabled={booking}>
                            {booking ? <ActivityIndicator size="small" color="#fff" /> : <Text style={bookStyles.yesBtnText}>Yes, request →</Text>}
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Screen
// ─────────────────────────────────────────────────────────────────────────────
const CustomerRequirementsScreen = () => {
    const route      = useRoute();
    const navigation = useNavigation();
    const userId     = route.params?.userId;

    const [selectedCategory,   setSelectedCategory]   = useState(CATEGORIES[0]);
    const [specificNeed,       setSpecificNeed]        = useState('');
    const [quantity,           setQuantity]            = useState('');
    const [description,        setDescription]         = useState('');
    const [nearestNgo,         setNearestNgo]          = useState(null);
    const [loadingNearest,     setLoadingNearest]      = useState(false);
    const [showNearestSection, setShowNearestSection]  = useState(false);
    const [requesting,         setRequesting]          = useState(false);
    const [chatVisible,        setChatVisible]         = useState(false);
    const [parsedBot,          setParsedBot]           = useState(null);
    const [bookingVisible,     setBookingVisible]      = useState(false);

    // ── Network sync — auto-flushes queue when connectivity restored ──────────
    const { isOnline, queueSize, syncing } = useNetworkSync((synced) => {
        // Called each time a queued request is successfully sent after reconnect
        console.log(`[Sync] Queued request sent online: requestId=${synced.requestId}`);
    });

    const handleLogout = () => navigation.reset({ index: 0, routes: [{ name: 'Login' }] });

    const handleMedicinesDetected = (parsed) => {
        setParsedBot(parsed);
        setTimeout(() => setBookingVisible(true), 500);
    };

    const handleBookingDone = (requestIds) => {
        setBookingVisible(false);
        setChatVisible(false);
        if (requestIds?.length === 1) {
            navigation.navigate('RequestStatusScreen', {
                requestId: requestIds[0],
                item:      { item_name: parsedBot?.topMatch ?? 'Medicine', category: 'Medicines' },
                victimLat: null, victimLng: null, userId,
            });
        }
    };

    const handleSubmit = async () => {
        if (!specificNeed || !quantity) { Alert.alert('Error', 'Please enter what you need and the quantity'); return; }
        try {
            const res  = await fetch(`${API_BASE}/api/requirements`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerId: userId, category: selectedCategory, item_name: specificNeed, quantity, details: description }),
            });
            const data = await res.json();
            if (!res.ok) { Alert.alert('Error', data.message || 'Could not save requirement'); return; }
            Alert.alert('Success', 'Requirement posted');
        } catch { Alert.alert('Error', 'Network or server error'); }
    };

    // ── handleRequestNow — uses submitRequest for offline support ─────────────
    const handleRequestNow = async () => {
        if (!quantity || Number(quantity) <= 0) {
            Alert.alert('Error', 'Please enter a quantity before requesting');
            return;
        }
        try {
            setRequesting(true);

            const result = await submitRequest({
                customerId:        userId,
                category:          selectedCategory,
                quantityRequested: Number(quantity),
                description:       specificNeed || description || null,
            });

            if (!result.success) {
                Alert.alert('Error', result.error || 'Could not send request');
                return;
            }

            if (result.online) {
                // Sent live — navigate to status screen as normal
                navigation.navigate('RequestStatusScreen', {
                    requestId: result.requestId,
                    item:      { item_name: specificNeed || selectedCategory, category: selectedCategory },
                    victimLat: null, victimLng: null, userId,
                });
            } else {
                // Saved to AsyncStorage — show friendly offline message
                Alert.alert(
                    '📦 Saved Offline',
                    `You are currently offline. Your request for "${specificNeed || selectedCategory}" has been saved and will be automatically sent when you reconnect.`,
                    [{ text: 'OK' }]
                );
            }
        } catch (err) {
            console.error('Request error:', err);
            Alert.alert('Error', 'Something went wrong. Please try again.');
        } finally {
            setRequesting(false);
        }
    };

    const fetchNearestNgo = async (category) => {
        if (!userId) return;
        setLoadingNearest(true);
        try {
            const res = await fetch(`${API_BASE}/api/ngos/nearest?category=${encodeURIComponent(category)}&customerId=${userId}`);
            const txt = await res.text();
            if (!res.ok) { setShowNearestSection(false); return; }
            let data; try { data = JSON.parse(txt); } catch { setShowNearestSection(false); return; }
            if (data.ngo) { setNearestNgo(data.ngo); setShowNearestSection(true); }
            else { setShowNearestSection(false); }
        } catch { setShowNearestSection(false); }
        finally { setLoadingNearest(false); }
    };

    useEffect(() => { fetchNearestNgo(selectedCategory); }, [selectedCategory]);

    const handleSelectNearestNgo = () => {
        if (!nearestNgo) { Alert.alert('Error', 'No nearest NGO available'); return; }
        navigation.navigate('NgoItemsList', {
            customerId: userId, category: selectedCategory,
            selectedPartnerId: nearestNgo.id, selectedPartnerName: nearestNgo.name,
            selectedPartnerDetails: nearestNgo,
            requirement: { item_name: specificNeed, quantity, details: description },
        });
    };

    // ── Whether banner is visible (affects ScrollView top padding) ───────────
    const bannerVisible = !isOnline || syncing || queueSize > 0;

    return (
        <View style={{ flex: 1, backgroundColor: '#fff' }}>
            {/* ── Offline/sync banner pinned at top ── */}
            <NetworkBanner isOnline={isOnline} queueSize={queueSize} syncing={syncing} />

            <ScrollView contentContainerStyle={[styles.container, bannerVisible && { paddingTop: 56 }]}>
                <View style={styles.header}>
                    <Text style={styles.title}>Post Requirement</Text>
                    <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
                        <Text style={styles.logoutText}>Logout</Text>
                    </TouchableOpacity>
                </View>

                <TouchableOpacity style={styles.chatbotBanner} onPress={() => setChatVisible(true)} activeOpacity={0.85}>
                    <View style={styles.chatbotBannerLeft}>
                        <Text style={styles.chatbotBannerIcon}>🎙️</Text>
                        <View>
                            <Text style={styles.chatbotBannerTitle}>Not sure what you need?</Text>
                            <Text style={styles.chatbotBannerSub}>Speak or type symptoms — AI suggests medicines</Text>
                        </View>
                    </View>
                    <Text style={styles.chatbotBannerArrow}>›</Text>
                </TouchableOpacity>

                <Text style={styles.label}>Select category</Text>
                <View style={styles.categoriesContainer}>
                    {CATEGORIES.map(cat => (
                        <TouchableOpacity key={cat}
                            style={[styles.categoryChip, selectedCategory === cat && styles.categoryChipSelected]}
                            onPress={() => setSelectedCategory(cat)}>
                            <Text style={[styles.categoryText, selectedCategory === cat && styles.categoryTextSelected]}>{cat}</Text>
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
                        selectedCategory === 'Grains'            ? 'e.g. Rice 25kg bag'      :
                        selectedCategory === 'Fruits'            ? 'e.g. Bananas'             :
                        selectedCategory === 'Clothes'           ? 'e.g. Warm blanket'        :
                        selectedCategory === 'Vegetables'        ? 'e.g. Tomatoes'            :
                        selectedCategory === 'Pulses'            ? 'e.g. Lentils'             :
                        selectedCategory === 'Snacks'            ? 'e.g. Biscuits'            :
                        selectedCategory === 'Personal Wellness' ? 'e.g. Soap'                :
                        selectedCategory === 'Stationery'        ? 'e.g. Notebooks'           :
                        'Describe what you need'
                    }
                />
                <Text style={styles.hint}>This is shown to the assigned partner so they know exactly what to bring.</Text>

                <Text style={styles.label}>Quantity</Text>
                <TextInput style={styles.input} value={quantity} onChangeText={setQuantity} placeholder="e.g. 10" keyboardType="number-pad" />

                <Text style={styles.label}>Additional details</Text>
                <TextInput style={styles.textArea} multiline value={description} onChangeText={setDescription} placeholder="Any extra info — urgency, location details, special needs" />

                <View style={styles.autoRequestBox}>
                    <TouchableOpacity
                        style={[styles.requestNowButton, requesting && styles.requestNowButtonDisabled]}
                        onPress={handleRequestNow}
                        disabled={requesting}
                    >
                        <Text style={styles.requestNowText}>
                            {requesting
                                ? (isOnline ? 'Finding best partner…' : 'Saving offline…')
                                : isOnline
                                    ? 'Request now'
                                    : `Request now (offline${queueSize > 0 ? ` · ${queueSize} queued` : ''})`}
                        </Text>
                    </TouchableOpacity>
                </View>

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
                                    <Text style={styles.ngoDistance}>{nearestNgo.distance ? `${nearestNgo.distance.toFixed(1)} km away` : 'Nearby'}</Text>
                                    <Text style={styles.ngoAddress} numberOfLines={2}>{nearestNgo.address}</Text>
                                </View>
                                <TouchableOpacity style={[styles.submitButton, styles.selectNgoButton]} onPress={handleSelectNearestNgo}>
                                    <Text style={styles.submitText}>View Item Details</Text>
                                </TouchableOpacity>
                            </>
                        ) : <Text style={styles.noNgoText}>No NGOs found nearby for this category</Text>}
                    </View>
                )}

                <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
                    <Text style={styles.submitText}>Post requirement</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => navigation.navigate('NgoItemsList', { customerId: userId, category: selectedCategory })}>
                    <Text style={styles.secondaryText}>View all NGOs for this category</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.loginButton} onPress={handleLogout}>
                    <Text style={styles.loginText}>Go to Login</Text>
                </TouchableOpacity>
            </ScrollView>

            <ChatbotModal visible={chatVisible} onClose={() => setChatVisible(false)} userId={userId} onMedicinesDetected={handleMedicinesDetected} />
            <MedicineBookingModal visible={bookingVisible} parsed={parsedBot} userId={userId} onClose={() => setBookingVisible(false)} onBooked={handleBookingDone} />
        </View>
    );
};

export default CustomerRequirementsScreen;

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
    container:    { padding: 24, backgroundColor: '#fff' },
    header:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    title:        { fontSize: 24, fontWeight: '600', textAlign: 'center', flex: 1 },
    logoutButton: { backgroundColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    logoutText:   { color: '#fff', fontSize: 12, fontWeight: '500' },

    chatbotBanner:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 12, padding: 14, marginBottom: 18 },
    chatbotBannerLeft:  { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
    chatbotBannerIcon:  { fontSize: 24 },
    chatbotBannerTitle: { fontSize: 14, fontWeight: '600', color: '#1d4ed8' },
    chatbotBannerSub:   { fontSize: 11, color: '#3b82f6', marginTop: 2 },
    chatbotBannerArrow: { fontSize: 22, color: '#2563EB' },

    label:    { fontWeight: '500', marginBottom: 6, marginTop: 12, color: '#0f172a' },
    hint:     { fontSize: 11, color: '#94a3b8', marginTop: 4, marginBottom: 4 },
    input:    { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
    textArea: { borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 10, minHeight: 70, textAlignVertical: 'top' },

    categoriesContainer:  { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
    categoryChip:         { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#ccc', marginRight: 8, marginBottom: 8 },
    categoryChipSelected: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
    categoryText:         { fontSize: 12, color: '#111' },
    categoryTextSelected: { color: '#fff' },

    autoRequestBox:           { backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#16a34a', borderRadius: 12, padding: 16, marginTop: 20 },
    requestNowButton:         { backgroundColor: '#16a34a', paddingVertical: 13, borderRadius: 8 },
    requestNowButtonDisabled: { backgroundColor: '#6b7280' },
    requestNowText:           { color: '#fff', textAlign: 'center', fontWeight: '600', fontSize: 15 },

    submitButton:    { backgroundColor: '#2563EB', paddingVertical: 12, borderRadius: 8, marginTop: 16 },
    submitText:      { color: '#fff', textAlign: 'center', fontWeight: '600' },
    secondaryButton: { marginTop: 12, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: '#2563EB' },
    secondaryText:   { color: '#2563EB', textAlign: 'center', fontWeight: '500' },
    loginButton:     { marginTop: 20, paddingVertical: 12, borderRadius: 8, backgroundColor: '#e5e7eb' },
    loginText:       { color: '#111', textAlign: 'center', fontWeight: '500' },

    nearestNgoSection: { backgroundColor: '#F0F9FF', padding: 16, borderRadius: 12, marginTop: 16, marginBottom: 16, borderWidth: 1, borderColor: '#2563EB' },
    sectionTitle:      { fontSize: 18, fontWeight: '600', color: '#2563EB', marginBottom: 12, textAlign: 'center' },
    ngoCard:           { backgroundColor: '#fff', padding: 16, borderRadius: 8, marginBottom: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
    ngoName:           { fontSize: 16, fontWeight: '600', color: '#111', marginBottom: 4 },
    ngoDistance:       { fontSize: 14, color: '#059669', fontWeight: '500', marginBottom: 4 },
    ngoAddress:        { fontSize: 12, color: '#666', lineHeight: 16 },
    selectNgoButton:   { backgroundColor: '#059669' },
    loadingContainer:  { alignItems: 'center', paddingVertical: 20 },
    loadingText:       { marginTop: 8, color: '#666', fontSize: 14 },
    noNgoText:         { textAlign: 'center', color: '#666', fontSize: 14, fontStyle: 'italic' },
});

const chatStyles = StyleSheet.create({
    overlay:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
    sheet:       { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '85%', paddingBottom: 16 },
    header:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
    headerLeft:  { flexDirection: 'row', alignItems: 'center', gap: 12 },
    avatar:      { width: 40, height: 40, borderRadius: 20, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
    avatarText:  { fontSize: 20 },
    headerTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
    headerSub:   { fontSize: 12, color: '#64748b', marginTop: 1 },
    closeBtn:    { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
    closeBtnText:{ fontSize: 14, color: '#475569', fontWeight: '600' },
    voiceBanner:          { marginHorizontal: 16, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fca5a5' },
    voiceBannerError:     { backgroundColor: '#fff7ed', borderColor: '#fed7aa' },
    voiceBannerProcessing:{ backgroundColor: '#fefce8', borderColor: '#fde68a' },
    voiceBannerText:      { fontSize: 13, color: '#dc2626', fontStyle: 'italic', textAlign: 'center' },
    messageList: { flex: 1, paddingHorizontal: 16 },
    emptyHint:   { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 16 },
    emptyEmoji:  { fontSize: 36, marginBottom: 10 },
    emptyText:   { textAlign: 'center', color: '#64748b', fontSize: 13, lineHeight: 20, marginBottom: 16 },
    exampleChips:{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
    chip:        { backgroundColor: '#f1f5f9', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: '#e2e8f0' },
    chipText:    { fontSize: 12, color: '#334155' },
    bubble:         { maxWidth: '82%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 10 },
    userBubble:     { alignSelf: 'flex-end',   backgroundColor: '#2563EB', borderBottomRightRadius: 4 },
    botBubble:      { alignSelf: 'flex-start', backgroundColor: '#f1f5f9', borderBottomLeftRadius: 4 },
    bubbleLabel:    { fontSize: 10, color: '#94a3b8', marginBottom: 3, fontWeight: '600' },
    bubbleText:     { fontSize: 14, color: '#0f172a', lineHeight: 20 },
    userBubbleText: { color: '#fff' },
    inputRow:        { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, gap: 8 },
    input:           { flex: 1, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: '#0f172a', backgroundColor: '#f8fafc' },
    sendBtn:         { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center' },
    sendBtnDisabled: { backgroundColor: '#93c5fd' },
    sendBtnText:     { color: '#fff', fontSize: 16, fontWeight: '700' },
});

const bookStyles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
    card:    { backgroundColor: '#fff', borderRadius: 20, padding: 20, width: '100%', maxWidth: 420, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 20, elevation: 10 },
    diagnosisRow:   { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    diagnosisEmoji: { fontSize: 28 },
    diagnosisLabel: { fontSize: 11, color: '#64748b', fontWeight: '500', textTransform: 'uppercase', letterSpacing: 0.5 },
    diagnosisName:  { fontSize: 18, fontWeight: '700', color: '#0f172a', marginTop: 2 },
    badge:          { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
    badgeText:      { fontSize: 11, fontWeight: '600' },
    alsoLikely:     { fontSize: 12, color: '#64748b', marginBottom: 16, fontStyle: 'italic' },
    sectionTitle:   { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 4 },
    subtitle:       { fontSize: 12, color: '#64748b', marginBottom: 14, lineHeight: 17 },
    medRow:          { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9', gap: 10 },
    checkbox:        { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
    checkboxChecked: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
    checkmark:       { color: '#fff', fontSize: 13, fontWeight: '700' },
    medName:         { flex: 1, fontSize: 14, color: '#0f172a', fontWeight: '500' },
    qtyBox:     { flexDirection: 'row', alignItems: 'center', gap: 4 },
    qtyBtn:     { width: 26, height: 26, borderRadius: 13, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
    qtyBtnText: { fontSize: 16, color: '#475569', fontWeight: '600', lineHeight: 20 },
    qtyValue:   { fontSize: 14, fontWeight: '600', color: '#0f172a', minWidth: 20, textAlign: 'center' },
    actions:        { flexDirection: 'row', gap: 10, marginTop: 20 },
    noBtn:          { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center' },
    noBtnText:      { color: '#64748b', fontWeight: '600', fontSize: 14 },
    yesBtn:         { flex: 2, paddingVertical: 12, borderRadius: 10, backgroundColor: '#2563EB', alignItems: 'center' },
    yesBtnDisabled: { backgroundColor: '#93c5fd' },
    yesBtnText:     { color: '#fff', fontWeight: '700', fontSize: 14 },
});