import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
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
  View,
} from 'react-native';

import { useSession } from '../src/auth';
import { importBackup, NOT_BACKUP_MESSAGE, shareBackup, shareCsv } from '../src/backup';
import { CountChart } from '../src/components/CountChart';
import { ProgressCard } from '../src/components/ProgressCard';
import { useAnalysisJob } from '../src/useAnalysisJob';

const UNSUPPORTED_MESSAGE = 'Choose an MP3 or WAV file.';

function isSupportedName(name: string): boolean {
  return /\.(mp3|wav)$/i.test(name);
}

export default function HomeScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { progress, busy, start, savedVersion, autosave, setAutosave } = useAnalysisJob();
  const [picking, setPicking] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [importVersion, setImportVersion] = useState(0);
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

  const onShare = useCallback(
    async (kind: 'json' | 'csv') => {
      if (backupBusy) return;
      setBackupBusy(true);
      try {
        const res = kind === 'json' ? await shareBackup() : await shareCsv();
        if (res === 'empty') {
          Alert.alert('Nothing to export', 'There are no saved results yet.');
        }
      } catch (e) {
        console.warn('[backup] export failed', e);
        Alert.alert(
          'Export failed',
          e instanceof Error && e.message ? e.message : 'Could not create the file.'
        );
      } finally {
        setBackupBusy(false);
      }
    },
    [backupBusy]
  );

  const onImport = useCallback(async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const res = await importBackup();
      if (res.status === 'cancelled') return;
      setImportVersion((v) => v + 1);
      Alert.alert(
        'Import finished',
        `Imported ${res.added} new results. ${res.skipped} were already on this phone.`
      );
    } catch (e) {
      console.warn('[backup] import failed', e);
      const msg =
        e instanceof Error && e.message === NOT_BACKUP_MESSAGE
          ? NOT_BACKUP_MESSAGE
          : e instanceof Error && e.message
            ? e.message
            : 'Could not read the file.';
      Alert.alert('Import failed', msg);
    } finally {
      setBackupBusy(false);
    }
  }, [backupBusy]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>Grinding events</Text>
        <Pressable
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => router.push('/account')}
          style={styles.accountLink}
        >
          <Text style={styles.accountText} numberOfLines={1} ellipsizeMode="middle">
            {session?.user.email ?? 'Sign in'}
          </Text>
        </Pressable>
      </View>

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

      <View>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: autosave, disabled }}
          disabled={disabled}
          style={[styles.checkRow, disabled && styles.checkRowDisabled]}
          onPress={() => void setAutosave(!autosave)}
        >
          <View style={[styles.checkBox, autosave && styles.checkBoxOn]}>
            {autosave ? <Text style={styles.checkMark}>✓</Text> : null}
          </View>
          <Text style={styles.checkLabel}>Autosave results</Text>
        </Pressable>
        {disabled ? <Text style={styles.checkHint}>Can't change during analysis</Text> : null}
      </View>

      {progress ? <ProgressCard event={progress} /> : null}

      <CountChart reloadKey={savedVersion + importVersion} />

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Backup</Text>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: backupBusy }}
          disabled={backupBusy}
          style={({ pressed }) => [
            styles.secondaryButton,
            backupBusy && styles.secondaryDisabled,
            pressed && !backupBusy && styles.secondaryPressed,
          ]}
          onPress={() => void onShare('json')}
        >
          <Text style={styles.secondaryText}>Share backup</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: backupBusy }}
          disabled={backupBusy}
          style={({ pressed }) => [
            styles.secondaryButton,
            backupBusy && styles.secondaryDisabled,
            pressed && !backupBusy && styles.secondaryPressed,
          ]}
          onPress={() => void onShare('csv')}
        >
          <Text style={styles.secondaryText}>Export CSV</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: backupBusy }}
          disabled={backupBusy}
          style={({ pressed }) => [
            styles.secondaryButton,
            backupBusy && styles.secondaryDisabled,
            pressed && !backupBusy && styles.secondaryPressed,
          ]}
          onPress={() => void onImport()}
        >
          <Text style={styles.secondaryText}>Import backup</Text>
        </Pressable>

        <Text style={styles.hint}>
          Send the backup to your laptop with Quick Share or email, or save it to
          Download and copy it by USB.
        </Text>
      </View>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { fontSize: 28, fontWeight: '700', flexShrink: 1 },
  accountLink: { maxWidth: '45%' },
  accountText: { fontSize: 14, color: '#2563eb', fontWeight: '600' },
  button: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#2563eb',
  },
  buttonPressed: { backgroundColor: '#1d4ed8' },
  buttonDisabled: { backgroundColor: '#9ca3af' },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  checkRowDisabled: { opacity: 0.4 },
  checkBox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  checkBoxOn: { backgroundColor: '#2563eb' },
  checkMark: { color: '#ffffff', fontSize: 16, fontWeight: '700', lineHeight: 20 },
  checkLabel: { fontSize: 16, color: '#111827' },
  checkHint: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  section: { gap: 10, marginTop: 8 },
  sectionTitle: { fontSize: 20, fontWeight: '700' },
  secondaryButton: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2563eb',
    backgroundColor: '#ffffff',
  },
  secondaryPressed: { backgroundColor: '#eff6ff' },
  secondaryDisabled: { opacity: 0.4 },
  secondaryText: { color: '#2563eb', fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 13, color: '#6b7280', lineHeight: 18 },
});