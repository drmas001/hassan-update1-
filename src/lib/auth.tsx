import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { db } from './db';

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

// Staff sign in with their employee code. The auth service identifies
// accounts by e-mail address, so the code is mapped to an internal,
// non-routable address. Nothing is ever e-mailed to it.
const AUTH_EMAIL_DOMAIN = 'staff.icu-endorsement.local';
export const EMPLOYEE_CODE_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
export const MIN_PASSWORD_LENGTH = 10;

export function employeeCodeToEmail(code: string): string {
  return `${code.trim().toLowerCase()}@${AUTH_EMAIL_DOMAIN}`;
}

// The auth client's admin / password methods, typed loosely: only the calls
// used in this file are relied on.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const authApi = db.auth as any;

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

/** Runs an auth call and returns its data, whether the SDK throws or returns { error }. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function authCall(call: () => Promise<any>, fallback: string): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let result: any;
  try {
    result = await call();
  } catch (error) {
    throw new Error(errorMessage(error, fallback));
  }
  if (result?.error) throw new Error(errorMessage(result.error, fallback));
  return result?.data ?? result;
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

async function getSessionUserId(): Promise<string | undefined> {
  try {
    const result = await authApi.getSession();
    return result?.data?.user?.id ?? undefined;
  } catch {
    return undefined;
  }
}

async function loadProfile(userId: string): Promise<StaffUser | null> {
  const { data, error } = await db.from('users').select('*').eq('id', userId).maybeSingle();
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

  const refreshUser = useCallback(async () => {
    const userId = await getSessionUserId();
    if (!userId) {
      setUser(null);
      return;
    }
    try {
      const profile = await loadProfile(userId);
      if (!profile || !profile.is_active) {
        // Signed in to the auth service but not (or no longer) a member of staff.
        await authApi.signOut().catch(() => undefined);
        setUser(null);
        return;
      }
      setUser(profile);
    } catch (error) {
      console.error('Error loading staff profile:', error);
      setUser(null);
    }
  }, [setUser]);

  useEffect(() => {
    let mounted = true;
    refreshUser().finally(() => {
      if (mounted) setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [refreshUser]);

  const signIn = useCallback(
    async (employeeCode: string, password: string) => {
      let data;
      try {
        data = await authCall(
          () => authApi.signIn.email({ email: employeeCodeToEmail(employeeCode), password }),
          'Invalid employee code or password'
        );
      } catch {
        throw new Error('Invalid employee code or password');
      }

      const userId: string | undefined = data?.user?.id ?? (await getSessionUserId());
      const profile = userId ? await loadProfile(userId) : null;
      if (!profile || !profile.is_active) {
        await authApi.signOut().catch(() => undefined);
        throw new Error('This account is not active. Contact your administrator.');
      }
      setUser(profile);
      return profile;
    },
    [setUser]
  );

  const signOut = useCallback(async () => {
    await authApi.signOut().catch(() => undefined);
    localStorage.removeItem('lastActivity');
    setUser(null);
  }, [setUser]);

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

// ---------------------------------------------------------------------------
// Password + staff account operations
// ---------------------------------------------------------------------------

/** Signed-in user replaces their own password (needs the current one). */
export async function changeOwnPassword(currentPassword: string, newPassword: string): Promise<void> {
  await authCall(
    () => authApi.changePassword({ currentPassword, newPassword, revokeOtherSessions: true }),
    'Failed to update password'
  );
  const { error } = await db.rpc('password_changed');
  if (error) throw new Error(error.message);
}

/**
 * First-run setup: creates the caller's account and, with the one-time setup
 * code, makes it the first Admin. The database refuses once any staff exist.
 */
export async function bootstrapFirstAdmin(input: {
  setupCode: string;
  employeeCode: string;
  name: string;
  password: string;
}): Promise<void> {
  const email = employeeCodeToEmail(input.employeeCode);

  try {
    await authCall(
      () => authApi.signUp.email({ email, password: input.password, name: input.name }),
      'Could not create the account'
    );
  } catch (signUpError) {
    // The account may exist from an earlier attempt (e.g. a mistyped setup code).
    try {
      await authCall(() => authApi.signIn.email({ email, password: input.password }), 'Could not create the account');
    } catch {
      throw signUpError;
    }
  }

  const { error } = await db.rpc('bootstrap_admin', {
    p_setup_code: input.setupCode,
    p_employee_code: input.employeeCode,
    p_name: input.name,
  });

  // Either way, end this session: on success the next sign-in starts a fresh
  // one that carries the new admin rights.
  await authApi.signOut().catch(() => undefined);
  if (error) throw new Error(error.message);
}

/** Admin creates a staff account with a temporary password. */
export async function createStaffAccount(input: {
  employeeCode: string;
  name: string;
  role: StaffRole;
  password: string;
}): Promise<void> {
  let created;
  try {
    created = await authCall(
      () =>
        authApi.admin.createUser({
          email: employeeCodeToEmail(input.employeeCode),
          password: input.password,
          name: input.name,
          role: input.role === 'Admin' ? 'admin' : 'user',
        }),
      'Could not create the account'
    );
  } catch (error) {
    const message = errorMessage(error, 'Could not create the account');
    throw new Error(/exist/i.test(message) ? 'Employee code already exists' : message);
  }

  const userId: string | undefined = created?.user?.id ?? created?.id;
  if (!userId) throw new Error('Could not create the account');

  const { error } = await db.from('users').insert({
    id: userId,
    employee_code: input.employeeCode,
    name: input.name,
    role: input.role,
    must_change_password: true,
  });
  if (error) {
    // Do not leave a sign-in without a staff profile behind.
    await authApi.admin.removeUser({ userId }).catch(() => undefined);
    throw new Error(error.code === '23505' ? 'Employee code already exists' : error.message);
  }
}

/** Admin sets a new temporary password for a staff member. */
export async function resetStaffPassword(userId: string, newPassword: string): Promise<void> {
  await authCall(() => authApi.admin.setUserPassword({ userId, newPassword }), 'Could not reset the password');
  await authApi.admin.revokeUserSessions({ userId }).catch(() => undefined);

  const { error } = await db.from('users').update({ must_change_password: true }).eq('id', userId);
  if (error) throw new Error(error.message);
}

/**
 * Admin deactivates a staff member. The profile flag is what cuts off data
 * access (row level security); the ban and session revocation also stop
 * sign-in. Staff are never deleted, so their name stays on what they recorded.
 */
export async function deactivateStaff(userId: string): Promise<void> {
  const { data, error } = await db.from('users').update({ is_active: false }).eq('id', userId).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error('Not allowed');

  await authApi.admin.banUser({ userId, banReason: 'Deactivated by administrator' }).catch(() => undefined);
  await authApi.admin.revokeUserSessions({ userId }).catch(() => undefined);
}
