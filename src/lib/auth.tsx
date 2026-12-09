import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';

export type StaffRole = 'Doctor' | 'Nurse' | 'Admin';

export interface StaffUser {
  id: string;
  employee_code: string;
  name: string;
  role: StaffRole;
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
}

// Staff sign in with their employee code. Supabase Auth needs an e-mail
// address, so the code is mapped to an internal, non-routable address.
// Must match EMAIL_DOMAIN in supabase/functions/staff-admin/index.ts.
const AUTH_EMAIL_DOMAIN = 'staff.icu-endorsement.local';
export const EMPLOYEE_CODE_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 10;

export function employeeCodeToEmail(code: string): string {
  return `${code.trim().toLowerCase()}@${AUTH_EMAIL_DOMAIN}`;
}

interface AuthContextValue {
  user: StaffUser | null;
  loading: boolean;
  signIn: (employeeCode: string, password: string) => Promise<StaffUser>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// Module-level copy so non-React code (form submit handlers) can read the
// signed-in user synchronously. The database never trusts this value: row
// level security checks the session token on every request.
let currentUser: StaffUser | null = null;

export function getCurrentUser(): StaffUser | null {
  return currentUser;
}

async function loadProfile(userId: string): Promise<StaffUser | null> {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;
  return (data as StaffUser | null) ?? null;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState(true);

  const setUser = useCallback((next: StaffUser | null) => {
    currentUser = next;
    setUserState(next);
  }, []);

  const syncFromSession = useCallback(
    async (userId: string | undefined) => {
      if (!userId) {
        setUser(null);
        return;
      }
      try {
        const profile = await loadProfile(userId);
        if (!profile || !profile.is_active) {
          // Signed in to Auth but not (or no longer) a member of staff.
          await supabase.auth.signOut();
          setUser(null);
          return;
        }
        setUser(profile);
      } catch (error) {
        console.error('Error loading staff profile:', error);
        setUser(null);
      }
    },
    [setUser]
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      await syncFromSession(data.session?.user.id);
      if (mounted) setLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        // Never await Supabase calls inside this callback (it can deadlock);
        // defer them to the next tick instead.
        setTimeout(() => {
          if (mounted) syncFromSession(session?.user.id);
        }, 0);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [setUser, syncFromSession]);

  const signIn = useCallback(
    async (employeeCode: string, password: string) => {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: employeeCodeToEmail(employeeCode),
        password,
      });
      if (error || !data.user) {
        throw new Error('Invalid employee code or password');
      }

      const profile = await loadProfile(data.user.id);
      if (!profile || !profile.is_active) {
        await supabase.auth.signOut();
        throw new Error('This account is not active. Contact your administrator.');
      }
      setUser(profile);
      return profile;
    },
    [setUser]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    localStorage.removeItem('lastActivity');
    setUser(null);
  }, [setUser]);

  const refreshUser = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await syncFromSession(data.session?.user.id);
  }, [syncFromSession]);

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return context;
}

// Calls the staff-admin Edge Function and surfaces its error message.
export async function callStaffAdmin(body: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabase.functions.invoke('staff-admin', { body });

  if (error) {
    let message = error.message;
    const response = (error as { context?: Response }).context;
    if (response && typeof response.json === 'function') {
      try {
        const payload = await response.json();
        if (payload?.error) message = payload.error;
      } catch {
        // keep the generic message
      }
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
}
