import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const WORKSPACE_ID = 'singo-india';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'dilborhossain8@gmail.com';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

// Strictly in-memory Gmail access token cache (never stored in localStorage/sessionStorage)
let inMemoryGmailToken: { token: string; email: string; expiresAt: number } | null = null;

onAuthStateChanged(auth, (u) => {
  if (!u) {
    inMemoryGmailToken = null;
  } else if (inMemoryGmailToken && u.email && inMemoryGmailToken.email !== u.email.toLowerCase()) {
    inMemoryGmailToken = null;
  }
});

export function getGmailAccessToken(): string | null {
  if (!inMemoryGmailToken) return null;
  if (Date.now() >= inMemoryGmailToken.expiresAt) {
    inMemoryGmailToken = null;
    return null;
  }
  return inMemoryGmailToken.token;
}

export function clearGmailAccessToken(): void {
  inMemoryGmailToken = null;
}

export async function connectGmailForSending(): Promise<{ token: string; email: string }> {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({
    prompt: 'consent',
    ...(auth.currentUser?.email ? { login_hint: auth.currentUser.email } : {}),
  });

  const result = auth.currentUser
    ? await reauthenticateWithPopup(auth.currentUser, provider)
    : await signInWithPopup(auth, provider);

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Gmail authorization did not return an access token. Please allow send permission.');
  }

  const email = (result.user.email || auth.currentUser?.email || '').toLowerCase();
  // OAuth access tokens typically last 60 minutes; cache in-memory for 50 minutes
  inMemoryGmailToken = {
    token: accessToken,
    email,
    expiresAt: Date.now() + 50 * 60 * 1000,
  };
  return { token: accessToken, email };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Expected permission denied on default-deny test/connection confirms connectivity
    return true;
  }
}

function secureRandomIndex(max: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let val = 0;
  do {
    window.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % max;
}

/**
 * Generates a cryptographically strong password containing uppercase, lowercase,
 * numeric, and special characters using Web Crypto API.
 */
export function generateStrongPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[secureRandomIndex(upper.length)],
    lower[secureRandomIndex(lower.length)],
    digits[secureRandomIndex(digits.length)],
    symbols[secureRandomIndex(symbols.length)],
  ];

  const targetLen = Math.max(8, Math.min(32, length));
  for (let i = chars.length; i < targetLen; i++) {
    chars.push(all[secureRandomIndex(all.length)]);
  }

  // Fisher-Yates shuffle using Web Crypto
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
  barClass: string;
  textClass: string;
} {
  if (!password) {
    return { score: 0, label: '', barClass: 'bg-slate-200 dark:bg-slate-700', textClass: 'text-slate-400' };
  }
  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 1) {
    return { score: 1, label: 'Weak', barClass: 'bg-rose-500', textClass: 'text-rose-600 dark:text-rose-400' };
  }
  if (score === 2) {
    return { score: 2, label: 'Fair', barClass: 'bg-amber-500', textClass: 'text-amber-600 dark:text-amber-400' };
  }
  if (score === 3) {
    return { score: 3, label: 'Good', barClass: 'bg-sky-500', textClass: 'text-sky-600 dark:text-sky-400' };
  }
  return { score: 4, label: 'Strong', barClass: 'bg-emerald-500', textClass: 'text-emerald-600 dark:text-emerald-400' };
}

/**
 * Provisions a brand-new Firebase Auth email/password login for a user using a
 * short-lived isolated secondary Firebase App instance so the currently signed-in
 * Admin session is never interrupted.
 */
export async function provisionUserWithPassword(
  email: string,
  password: string,
  displayName: string
): Promise<{ uid: string; verificationSent: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Please enter a valid corporate email address.');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const appName = `admin-provision-${Date.now()}-${secureRandomIndex(100000)}`;
  const secondaryApp = initializeApp(firebaseConfig, appName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, normalizedEmail, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
    }
    let verificationSent = false;
    try {
      await sendEmailVerification(cred.user);
      verificationSent = true;
    } catch {
      verificationSent = false;
    }
    return { uid: cred.user.uid, verificationSent };
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}
