/**
 * Security Rules Specification Verification Matrix (Phase 0 TDD)
 * Run against Firebase Local Emulator Suite when testing rules locally.
 * Confirms all "Dirty Dozen" payloads are blocked by firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payloadSummary: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  { id: 1, name: 'Self-Assigned Director Role', collection: '/users/u2', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '{ uid: "u2", role: "Director", workspaceId: "singo-india" }' },
  { id: 2, name: 'Cross-User PII Read', collection: '/users/u2', operation: 'get', expected: 'PERMISSION_DENIED', payloadSummary: 'User u1 attempts get(/users/u2)' },
  { id: 3, name: 'Privilege Escalation Update', collection: '/users/u1', operation: 'update', expected: 'PERMISSION_DENIED', payloadSummary: '{ role: "Director" }' },
  { id: 4, name: 'Shadow Field Injection', collection: '/companies/c1', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '{ ...validCompany, isVerified: true }' },
  { id: 5, name: 'Owner UID Spoofing', collection: '/tenders/t1', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '{ ...validTender, ownerId: "other-uid" }' },
  { id: 6, name: 'Unverified Admin Email Spoof', collection: '/projects/p1', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: 'email: dilborhossain8@gmail.com, email_verified: false' },
  { id: 7, name: 'Client-Forged Timestamp', collection: '/projects/p1', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '{ ...validProject, createdAt: "2020-01-01T00:00:00Z" }' },
  { id: 8, name: 'Path Variable ID Poisoning', collection: '/projects/' + 'a'.repeat(150), operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '150-char document ID' },
  { id: 9, name: 'Amount Type Poisoning', collection: '/operations/op1', operation: 'update', expected: 'PERMISSION_DENIED', payloadSummary: '{ amount: "not-a-number" }' },
  { id: 10, name: 'Title Size Exhaustion', collection: '/operations/op1', operation: 'create', expected: 'PERMISSION_DENIED', payloadSummary: '{ title: "x".repeat(500) }' },
  { id: 11, name: 'Terminal State Override', collection: '/approvals/a1', operation: 'update', expected: 'PERMISSION_DENIED', payloadSummary: 'Mutating doc with stage == "Approved" as non-admin' },
  { id: 12, name: 'Unscoped List Scraping', collection: '/operations', operation: 'list', expected: 'PERMISSION_DENIED', payloadSummary: 'list without verified workspace membership' },
];
