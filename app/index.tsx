import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useState } from 'react';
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
  const [picking, setPicking] = useState(false);
  const disabled = busy || picking;

  const onUpload = useCallback(async () => {
    if (picking) return;
    setPicking(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/*'],
        copyToCacheDirectory: false,
        multiple: false,
      });
      if (result.canceled || result.assets.length === 0) return;

      const asset = result.assets[0];
      if (!asset.name || !isSupportedName(asset.name)) {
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
    } catch (e) {
      console.warn('[upload] failed', e);
      Alert.alert(
        'Could not open the file',
        e instanceof Error && e.message
          ? e.message
          : 'The file picker failed. Try again.'
      );
    } finally {
      setPicking(false);
    }
  }, [picking, start]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Grinding events</Text>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.button,
          disabled && styles.buttonDisabled,
          pressed && !disabled && styles.buttonPressed,
        ]}
        disabled={disabled}
        onPress={() => void onUpload()}
      >
        <Text style={styles.buttonText}>
          {busy ? 'Analysis running…' : picking ? 'Opening…' : 'Upload recording'}
        </Text>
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
    paddingBottom: 48,
    gap: 16,
  },
  title: { fontSize: 28, fontWeight: '700' },
  button: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#2563eb',
  },
  buttonPressed: { backgroundColor: '#1d4ed8' },
  buttonDisabled: { backgroundColor: '#9ca3af' },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});