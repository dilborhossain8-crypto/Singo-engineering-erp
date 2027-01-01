export type ConfirmTone = 'default' | 'approve' | 'danger';

export interface ConfirmDetailRow {
  label: string;
  value: string;
}

export interface ActionConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  details?: ConfirmDetailRow[];
}

export interface DuplicateAlertPayload {
  title: string;
  message: string;
  fieldLabel: string;
  duplicateValue: string;
  existingSummary?: string;
}

export const ACTION_CANCELLED_CODE = 'ERP_ACTION_CANCELLED';
export const DUPLICATE_ENTRY_CODE = 'ERP_DUPLICATE_ENTRY';

export class ActionCancelledError extends Error {
  readonly code = ACTION_CANCELLED_CODE;
  constructor(message = 'Action cancelled by user.') {
    super(message);
    this.name = 'ActionCancelledError';
  }
}

export class DuplicateEntryError extends Error {
  readonly code = DUPLICATE_ENTRY_CODE;
  readonly payload: DuplicateAlertPayload;
  constructor(payload: DuplicateAlertPayload) {
    super(`Duplicate Entry Blocked: ${payload.message}`);
    this.name = 'DuplicateEntryError';
    this.payload = payload;
  }
}

export function isActionCancelledError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof ActionCancelledError) return true;
  if (typeof err === 'object' && (err as { code?: string }).code === ACTION_CANCELLED_CODE) {
    return true;
  }
  if (err instanceof Error && err.message === 'Action cancelled by user.') {
    return true;
  }
  return false;
}

export function isDuplicateEntryError(err: unknown): err is DuplicateEntryError {
  if (!err) return false;
  if (err instanceof DuplicateEntryError) return true;
  if (typeof err === 'object' && (err as { code?: string }).code === DUPLICATE_ENTRY_CODE) {
    return true;
  }
  return false;
}

export type ActiveGuardDialog =
  | {
      kind: 'confirm';
      request: ActionConfirmRequest;
      resolve: (confirmed: boolean) => void;
    }
  | {
      kind: 'duplicate';
      payload: DuplicateAlertPayload;
      resolve: () => void;
    };

type DialogListener = (dialog: ActiveGuardDialog | null) => void;

const listeners = new Set<DialogListener>();
let currentDialog: ActiveGuardDialog | null = null;
const dialogQueue: ActiveGuardDialog[] = [];

// Tracks nested confirmed scope so a single user action never prompts twice
let confirmedScopeDepth = 0;

// In-flight lock set to block rapid double-click / concurrent duplicate submissions
const inFlightLocks = new Set<string>();

function emitCurrentDialog() {
  listeners.forEach((fn) => fn(currentDialog));
}

function showNextDialog() {
  if (currentDialog) return;
  const next = dialogQueue.shift() || null;
  currentDialog = next;
  emitCurrentDialog();
}

export function subscribeGuardDialog(listener: DialogListener): () => void {
  listeners.add(listener);
  listener(currentDialog);
  return () => {
    listeners.delete(listener);
  };
}

export function resolveCurrentConfirm(confirmed: boolean): void {
  const active = currentDialog;
  if (!active) return;
  currentDialog = null;
  emitCurrentDialog();
  if (active.kind === 'confirm') {
    active.resolve(confirmed);
  } else {
    active.resolve();
  }
  showNextDialog();
}

export function isInsideConfirmedScope(): boolean {
  return confirmedScopeDepth > 0;
}

export async function runInsideConfirmedScope<T>(fn: () => Promise<T>): Promise<T> {
  confirmedScopeDepth += 1;
  try {
    return await fn();
  } finally {
    confirmedScopeDepth = Math.max(0, confirmedScopeDepth - 1);
  }
}

export function confirmErpAction(request: ActionConfirmRequest): Promise<boolean> {
  // If no dialog UI is mounted (e.g. headless test), allow cleanly
  if (listeners.size === 0) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    dialogQueue.push({
      kind: 'confirm',
      request,
      resolve,
    });
    showNextDialog();
  });
}

export function showDuplicateBlockedDialog(payload: DuplicateAlertPayload): Promise<void> {
  if (listeners.size === 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    dialogQueue.push({
      kind: 'duplicate',
      payload,
      resolve,
    });
    showNextDialog();
  });
}

export interface GuardedActionOptions {
  lockKey: string;
  confirm: ActionConfirmRequest;
  /** Optional pre-check run BEFORE asking for confirmation. Return a DuplicateAlertPayload to block immediately. */
  checkDuplicate?: () => Promise<DuplicateAlertPayload | null> | DuplicateAlertPayload | null;
}

/**
 * Universal ERP mutation guard:
 * 1. Prevents rapid double-click / concurrent duplicate submissions via lockKey.
 * 2. Runs duplicate-entry checks BEFORE prompting and blocks with an unmistakable alert if a duplicate exists.
 * 3. Prompts ONCE per user action (nested internal service calls inherit the confirmed scope without double-prompting).
 */
export async function runGuardedAction<T>(
  options: GuardedActionOptions,
  work: () => Promise<T>
): Promise<T> {
  const { lockKey, confirm, checkDuplicate } = options;

  // If already inside a confirmed parent operation (e.g. saveTender -> auto createApproval),
  // still honor duplicate checks if provided, but never prompt twice!
  if (confirmedScopeDepth > 0) {
    if (checkDuplicate) {
      const dup = await checkDuplicate();
      if (dup) {
        await showDuplicateBlockedDialog(dup);
        throw new DuplicateEntryError(dup);
      }
    }
    return await work();
  }

  // Block rapid double-click / double submission
  if (inFlightLocks.has(lockKey)) {
    throw new ActionCancelledError('Action already in progress.');
  }

  inFlightLocks.add(lockKey);
  try {
    if (checkDuplicate) {
      const dup = await checkDuplicate();
      if (dup) {
        await showDuplicateBlockedDialog(dup);
        throw new DuplicateEntryError(dup);
      }
    }

    const ok = await confirmErpAction(confirm);
    if (!ok) {
      throw new ActionCancelledError();
    }

    // Re-check duplicates right after confirmation in case another tab/action completed while dialog was open
    if (checkDuplicate) {
      const dupAfter = await checkDuplicate();
      if (dupAfter) {
        await showDuplicateBlockedDialog(dupAfter);
        throw new DuplicateEntryError(dupAfter);
      }
    }

    return await runInsideConfirmedScope(work);
  } finally {
    inFlightLocks.delete(lockKey);
  }
}

/** Normalize identifiers (codes, invoice numbers, UTRs, emails) for strict case/whitespace-insensitive duplicate detection */
export function normKey(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Compact alphanumeric normalization for account numbers, GSTINs, PANs, invoice/bill numbers */
export function normStrictCode(value: string | null | undefined): string {
  if (!value) return '';
  return value.trim().replace(/\s+/g, '').toLowerCase();
}
