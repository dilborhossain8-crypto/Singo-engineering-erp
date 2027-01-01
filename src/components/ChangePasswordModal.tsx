import React, { useMemo, useState } from 'react';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  updatePassword,
  User,
} from 'firebase/auth';
import { CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { auth } from '../lib/firebase';
import { confirmErpAction } from '../lib/actionGuard';
import { Modal } from './Modal';
import { btnPrimaryClass, btnSecondaryClass, Field, inputClass } from './Field';
import { NotificationTone } from './NotificationFooterDock';

interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
  onToast?: (
    message: string,
    tone?: NotificationTone,
    options?: { title?: string; durationMs?: number }
  ) => void;
}

export function ChangePasswordModal({
  open,
  onClose,
  user,
  onToast,
}: ChangePasswordModalProps) {
  const hasPasswordProvider = useMemo(
    () => user.providerData.some((p) => p.providerId === 'password'),
    [user.providerData]
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const passwordStrength = useMemo(() => {
    if (!newPassword) return { score: 0, label: '', color: 'bg-slate-200 dark:bg-slate-800' };
    let score = 0;
    if (newPassword.length >= 8) score++;
    if (/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)) score++;
    if (/\d/.test(newPassword)) score++;
    if (/[^A-Za-z0-9]/.test(newPassword)) score++;
    if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-rose-500' };
    if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
    if (score === 3) return { score: 3, label: 'Good', color: 'bg-sky-500' };
    return { score: 4, label: 'Strong', color: 'bg-emerald-600' };
  }, [newPassword]);

  const resetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccessMsg(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!user.email) {
      setError('Your account does not have an email address attached.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (hasPasswordProvider && !currentPassword) {
      setError('Please enter your current password to verify your identity.');
      return;
    }

    const confirmed = await confirmErpAction({
      title: hasPasswordProvider ? 'Confirm Password Change' : 'Confirm Set Account Password',
      message: hasPasswordProvider
        ? 'Update your Singo Engineering ERP sign-in password now?'
        : 'Link an Email & Password login to your Singo Engineering ERP account?',
      confirmLabel: hasPasswordProvider ? 'Update Password' : 'Save Password',
      details: [{ label: 'Account', value: user.email }],
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      if (hasPasswordProvider) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
        const msg = 'Your ERP password has been updated successfully.';
        setSuccessMsg(msg);
        onToast?.(msg, 'success', { title: 'Password Updated' });
      } else {
        // User signed in with Google only — link an Email/Password credential
        const emailCred = EmailAuthProvider.credential(user.email, newPassword);
        try {
          await linkWithCredential(user, emailCred);
        } catch (linkErr) {
          const code = (linkErr as { code?: string })?.code || '';
          if (code === 'auth/requires-recent-login') {
            await reauthenticateWithPopup(user, new GoogleAuthProvider());
            await linkWithCredential(user, emailCred);
          } else {
            throw linkErr;
          }
        }
        const msg = 'Password login has been set for your account. You can now sign in with email & password or Google.';
        setSuccessMsg(msg);
        onToast?.(msg, 'success', { title: 'Password Configured' });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setError('Current password is incorrect. You can also send a reset email below.');
      } else if (code === 'auth/weak-password') {
        setError('Please choose a stronger password (at least 6 characters).');
      } else if (code === 'auth/requires-recent-login') {
        setError('For your security, please sign out and sign in again, or use "Send Reset Link to My Email".');
      } else if (code === 'auth/provider-already-linked') {
        try {
          await updatePassword(user, newPassword);
          setSuccessMsg('Your ERP password has been updated successfully.');
          onToast?.('Your ERP password has been updated.', 'success', { title: 'Password Updated' });
        } catch (updErr) {
          setError(updErr instanceof Error ? updErr.message : 'Unable to update password.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Failed to update password.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (!user.email) return;
    setError(null);
    setSuccessMsg(null);
    const confirmed = await confirmErpAction({
      title: 'Confirm Send Password Reset Link',
      message: `Send an official password reset email to ${user.email}?`,
      confirmLabel: 'Send Reset Email',
      details: [{ label: 'Recipient', value: user.email }],
    });
    if (!confirmed) return;

    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      const msg = `Official password reset link sent to ${user.email}. Check your inbox or spam folder.`;
      setSuccessMsg(msg);
      onToast?.(msg, 'info', { title: 'Reset Link Sent' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={hasPasswordProvider ? 'Change My Password' : 'Set Account Password'}
      subtitle={`Signed in as ${user.email || 'ERP User'}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <span>
            {hasPasswordProvider
              ? 'Enter your current password to verify your identity, then set your new ERP password.'
              : 'You currently sign in with Google. Set a password below to enable Email & Password login as well.'}
          </span>
        </div>

        {error && (
          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {hasPasswordProvider && (
          <Field label="Current Password" required>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className={inputClass}
            />
          </Field>
        )}

        <Field label="New Password" required hint="Minimum 6 characters">
          <div className="relative">
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              className={`${inputClass} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {newPassword && (
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1 flex gap-1">
                {[1, 2, 3, 4].map((step) => (
                  <div
                    key={step}
                    className={`h-1 flex-1 rounded-full ${
                      passwordStrength.score >= step
                        ? passwordStrength.color
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {passwordStrength.label}
              </span>
            </div>
          )}
        </Field>

        <Field label="Confirm New Password" required>
          <input
            type={showPasswords ? 'text' : 'password'}
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className={inputClass}
          />
        </Field>

        <div className="pt-2 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={sendingReset || !user.email}
            onClick={handleSendResetEmail}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer disabled:opacity-50"
          >
            <Mail className="w-3.5 h-3.5" />
            {sendingReset ? 'Sending reset link…' : 'Send reset link to my email instead'}
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={handleClose} className={btnSecondaryClass}>
              Close
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              <KeyRound className="w-4 h-4" />
              {busy ? 'Updating…' : hasPasswordProvider ? 'Update Password' : 'Save Password'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
