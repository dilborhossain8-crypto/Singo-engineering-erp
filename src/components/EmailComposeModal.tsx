import React, { useEffect, useState } from 'react';
import { CheckCircle2, Mail, Paperclip, Send, ShieldCheck } from 'lucide-react';
import { connectGmailForSending, getGmailAccessToken } from '../lib/firebase';
import { EmailAttachment, sendGmailMessage } from '../lib/gmailService';
import { ActionCancelledError, runGuardedAction } from '../lib/actionGuard';
import { Modal } from './Modal';
import { btnPrimaryClass, btnSecondaryClass, Field, inputClass } from './Field';

export interface EmailComposeDraft {
  to: string;
  cc?: string;
  subject: string;
  note?: string;
  contextLabel: string;
  previewSummary?: string;
  buildHtml: (personalNote: string) => string;
  attachment?: EmailAttachment;
  onSent?: (sentMeta: { to: string; from: string; sentAt: string }) => Promise<void> | void;
}

interface EmailComposeModalProps {
  open: boolean;
  onClose: () => void;
  userEmail: string;
  draft: EmailComposeDraft | null;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function EmailComposeModal({
  open,
  onClose,
  userEmail,
  draft,
  onToast,
}: EmailComposeModalProps) {
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const [gmailConnected, setGmailConnected] = useState<boolean>(() => Boolean(getGmailAccessToken()));
  const [connecting, setConnecting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && draft) {
      setTo(draft.to || '');
      setCc(draft.cc || '');
      setSubject(draft.subject || '');
      setNote(draft.note || '');
      setGmailConnected(Boolean(getGmailAccessToken()));
      setError(null);
    }
  }, [open, draft]);

  if (!draft) return null;

  const handleConnectGmail = async () => {
    setConnecting(true);
    setError(null);
    try {
      await connectGmailForSending();
      setGmailConnected(true);
      onToast?.(`Gmail connected for ${userEmail}. Ready to send.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Gmail account.';
      setError(msg);
      onToast?.(msg, 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handleConfirmSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!to.trim() || !subject.trim()) {
      setError('Recipient email and subject are required.');
      return;
    }

    setSending(true);
    setError(null);
    try {
      await runGuardedAction(
        {
          lockKey: `gmail:send:${to.trim().toLowerCase()}:${subject.trim()}`,
          confirm: {
            title: 'Confirm Send Email via Gmail',
            message: 'Please confirm sending this official email from your connected Gmail account.',
            confirmLabel: 'Confirm & Send',
            tone: 'approve',
            details: [
              { label: 'From', value: userEmail || 'Signed-in Google Account' },
              { label: 'To', value: to.trim() },
              ...(cc.trim() ? [{ label: 'CC', value: cc.trim() }] : []),
              { label: 'Subject', value: subject.trim() },
              ...(draft.attachment ? [{ label: 'Attachment', value: draft.attachment.filename }] : []),
            ],
          },
        },
        async () => {
          let token = getGmailAccessToken();
          if (!token) {
            const res = await connectGmailForSending();
            token = res.token;
            setGmailConnected(true);
          }

          const htmlBody = draft.buildHtml(note);
          await sendGmailMessage({
            accessToken: token,
            fromEmail: userEmail,
            to: to.trim(),
            cc: cc.trim() || undefined,
            subject: subject.trim(),
            htmlBody,
            attachment: draft.attachment,
          });

          const sentAt = new Date().toISOString();
          await draft.onSent?.({ to: to.trim(), from: userEmail, sentAt });
          onToast?.(`Email sent from ${userEmail} to ${to.trim()}.`, 'success');
          onClose();
        }
      );
    } catch (err) {
      if (err instanceof ActionCancelledError) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Email sending failed.';
      setError(msg);
      onToast?.(msg, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Send Email · ${draft.contextLabel}`}
      subtitle="Emails are dispatched directly from your own connected Google / Gmail address only after your confirmation."
      wide
    >
      <form onSubmit={handleConfirmSend} className="space-y-4">
        {/* Sender Identity & Gmail Connection Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Sending from your email ID
              </div>
              <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                {userEmail || 'Signed-in Google Account'}
              </div>
            </div>
          </div>

          {gmailConnected ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Gmail Send Ready
            </span>
          ) : (
            <button
              type="button"
              onClick={handleConnectGmail}
              disabled={connecting}
              className={btnSecondaryClass}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {connecting ? 'Connecting Gmail…' : 'Authorize Gmail Send'}
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-3.5">
          <Field label="Recipient Email (To)" required>
            <input
              type="email"
              required
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="recipient@company.com"
              className={inputClass}
            />
          </Field>
          <Field label="CC (Optional)">
            <input
              type="text"
              value={cc}
              onChange={(e) => setCc(e.target.value)}
              placeholder="manager@singoengineering.in"
              className={inputClass}
            />
          </Field>
        </div>

        <Field label="Subject" required>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label="Covering Message (Optional)">
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a brief personal note above the formatted official document or salary slip…"
            className={inputClass}
          />
        </Field>

        {(draft.previewSummary || draft.attachment) && (
          <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 space-y-1.5 text-xs">
            {draft.previewSummary && (
              <div className="text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">Included Content: </span>
                {draft.previewSummary}
              </div>
            )}
            {draft.attachment && (
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]">
                <Paperclip className="w-3.5 h-3.5" />
                Attached file: {draft.attachment.filename}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--app-border)]">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Confirm details above before dispatching via Gmail.
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={sending} className={btnPrimaryClass}>
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Sending via Gmail…' : 'Confirm & Send Email'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
