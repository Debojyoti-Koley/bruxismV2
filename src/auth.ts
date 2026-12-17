import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { supabase, supabaseConfigured } from './supabase';

export async function sendCode(email: string): Promise<void> {
    if (!supabaseConfigured) {
        throw new Error('Supabase is not configured. Check .env and rebuild the app.');
    }
    const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: true },
    });
    if (error) throw error;
}

export async function verifyCode(email: string, code: string): Promise<Session | null> {
    const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: code.trim(),
        type: 'email',
    });
    if (error) throw error;
    return data.session;
}

export async function signOut(): Promise<void> {
    const { error } = await supabase.auth.signOut();
    if (error) {
        // Offline or token already invalid: still clear the session on this phone.
        const { error: localError } = await supabase.auth.signOut({ scope: 'local' });
        if (localError) throw localError;
    }
}

export function useSession(): { session: Session | null; loading: boolean } {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        supabase.auth
            .getSession()
            .then(({ data }) => {
                if (active) setSession(data.session);
            })
            .catch((e) => console.warn('[auth] getSession failed', e))
            .finally(() => {
                if (active) setLoading(false);
            });

        const { data } = supabase.auth.onAuthStateChange((_event, next) => {
            // Keep this callback synchronous: no supabase calls inside it.
            setSession(next);
            setLoading(false);
        });

        return () => {
            active = false;
            data.subscription.unsubscribe();
        };
    }, []);

    return { session, loading };
}