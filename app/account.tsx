import { Stack, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

import { sendCode, signOut, useSession, verifyCode } from '../src/auth';

function messageOf(e: unknown, fallback: string): string {
    return e instanceof Error && e.message ? e.message : fallback;
}

export default function AccountScreen() {
    const router = useRouter();
    const { session, loading } = useSession();
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [codeSent, setCodeSent] = useState(false);
    const [working, setWorking] = useState(false);
    const [info, setInfo] = useState<string | null>(null);

    const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());
    const codeOk = /^\d{6,10}$/.test(code.trim());

    const onSend = useCallback(async () => {
        if (working || !emailOk) return;
        setWorking(true);
        setInfo(null);
        try {
            await sendCode(email);
            setCodeSent(true);
            setInfo('Code sent. Check your email (and spam).');
        } catch (e) {
            Alert.alert('Could not send code', messageOf(e, 'Try again in a minute.'));
        } finally {
            setWorking(false);
        }
    }, [working, emailOk, email]);

    const onVerify = useCallback(async () => {
        if (working || !emailOk || !codeOk) return;
        setWorking(true);
        setInfo(null);
        try {
            await verifyCode(email, code);
            setCode('');
            setCodeSent(false);
        } catch (e) {
            Alert.alert('Sign in failed', messageOf(e, 'The code is wrong or expired.'));
        } finally {
            setWorking(false);
        }
    }, [working, emailOk, codeOk, email, code]);

    const onSignOut = useCallback(async () => {
        if (working) return;
        setWorking(true);
        try {
            await signOut();
        } catch (e) {
            Alert.alert('Sign out failed', messageOf(e, 'Try again.'));
        } finally {
            setWorking(false);
        }
    }, [working]);

    return (
        <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
        >
            <Stack.Screen options={{ headerShown: false }} />

            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
                <Text style={styles.backText}>‹ Back</Text>
            </Pressable>

            <Text style={styles.title}>Account</Text>

            {loading ? (
                <ActivityIndicator />
            ) : session ? (
                <View style={styles.block}>
                    <Text style={styles.label}>Signed in as</Text>
                    <Text style={styles.email}>{session.user.email}</Text>
                    <Pressable
                        accessibilityRole="button"
                        disabled={working}
                        style={({ pressed }) => [
                            styles.secondaryButton,
                            working && styles.disabled,
                            pressed && !working && styles.secondaryPressed,
                        ]}
                        onPress={() => void onSignOut()}
                    >
                        <Text style={styles.secondaryText}>Sign out</Text>
                    </Pressable>
                </View>
            ) : (
                <View style={styles.block}>
                    <Text style={styles.label}>Email</Text>
                    <TextInput
                        style={styles.input}
                        value={email}
                        onChangeText={setEmail}
                        placeholder="you@example.com"
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="email"
                        keyboardType="email-address"
                        editable={!working}
                    />
                    <Pressable
                        accessibilityRole="button"
                        disabled={working || !emailOk}
                        style={({ pressed }) => [
                            styles.button,
                            (working || !emailOk) && styles.buttonDisabled,
                            pressed && !working && emailOk && styles.buttonPressed,
                        ]}
                        onPress={() => void onSend()}
                    >
                        <Text style={styles.buttonText}>{codeSent ? 'Send code again' : 'Send code'}</Text>
                    </Pressable>

                    <Text style={styles.label}>Code from the email</Text>
                    <TextInput
                        style={styles.input}
                        value={code}
                        onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                        placeholder="123456"
                        keyboardType="number-pad"
                        maxLength={10}
                        editable={!working}
                    />
                    <Pressable
                        accessibilityRole="button"
                        disabled={working || !emailOk || !codeOk}
                        style={({ pressed }) => [
                            styles.button,
                            (working || !emailOk || !codeOk) && styles.buttonDisabled,
                            pressed && !working && emailOk && codeOk && styles.buttonPressed,
                        ]}
                        onPress={() => void onVerify()}
                    >
                        <Text style={styles.buttonText}>Sign in</Text>
                    </Pressable>

                    {working ? <ActivityIndicator /> : null}
                    {info ? <Text style={styles.hint}>{info}</Text> : null}
                </View>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    scroll: { flex: 1, backgroundColor: '#ffffff' },
    container: {
        padding: 24,
        paddingTop: (StatusBar.currentHeight ?? 0) + 16,
        paddingBottom: 48,
        gap: 16,
    },
    back: { alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 12 },
    backText: { fontSize: 16, color: '#2563eb', fontWeight: '600' },
    title: { fontSize: 28, fontWeight: '700' },
    block: { gap: 12 },
    label: { fontSize: 14, color: '#6b7280' },
    email: { fontSize: 18, fontWeight: '600', color: '#111827' },
    input: {
        borderWidth: 1,
        borderColor: '#d1d5db',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 16,
        color: '#111827',
    },
    button: {
        paddingVertical: 14,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: '#2563eb',
    },
    buttonPressed: { backgroundColor: '#1d4ed8' },
    buttonDisabled: { backgroundColor: '#9ca3af' },
    buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
    secondaryButton: {
        paddingVertical: 12,
        borderRadius: 10,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#2563eb',
        backgroundColor: '#ffffff',
    },
    secondaryPressed: { backgroundColor: '#eff6ff' },
    secondaryText: { color: '#2563eb', fontSize: 16, fontWeight: '600' },
    disabled: { opacity: 0.4 },
    hint: { fontSize: 13, color: '#6b7280', lineHeight: 18 },
});