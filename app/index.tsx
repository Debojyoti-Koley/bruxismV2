import * as DocumentPicker from 'expo-document-picker';
import { useCallback } from 'react';
import {
  Alert,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
} from 'react-native';

import { CountChart } from '../src/components/CountChart';
import { ProgressCard } from '../src/components/ProgressCard';
import { useAnalysisJob } from '../src/useAnalysisJob';

const UNSUPPORTED_MESSAGE = 'Choose an MP3 or WAV file.';

function isSupportedName(name: string): boolean {
  return /\.(mp3|wav)$/i.test(name);
}

export default function HomeScreen() {
  const { progress, busy, start, savedVersion } = useAnalysisJob();

  const onUpload = useCallback(async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/*'],
      copyToCacheDirectory: false,
      multiple: false,
    });
    if (result.canceled || result.assets.length === 0) return;

    const asset = result.assets[0];
    if (!isSupportedName(asset.name)) {
      Alert.alert('Unsupported file', UNSUPPORTED_MESSAGE);
      return;
    }

    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      try {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
        );
      } catch {
        // continue anyway
      }
    }

    await start(asset.uri, asset.name);
  }, [start]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Grinding events</Text>

      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        disabled={busy}
        onPress={() => void onUpload()}
      >
        <Text style={styles.buttonText}>Upload recording</Text>
      </Pressable>

      {progress ? <ProgressCard event={progress} /> : null}

      <CountChart reloadKey={savedVersion} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#ffffff' },
  container: {
    padding: 24,
    paddingTop: (StatusBar.currentHeight ?? 0) + 24,
    gap: 16,
  },
  title: { fontSize: 28, fontWeight: '700' },
  button: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#2563eb',
  },
  buttonDisabled: { backgroundColor: '#9ca3af' },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});