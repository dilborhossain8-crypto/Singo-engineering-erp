# Singo Engineering ERP — Security Specification (Phase 0)

## 1. Data Invariants

1. **Workspace Isolation**: Every ERP document (`companies`, `masterItems`, `tenders`, `projects`, `operations`, `approvals`) must belong to a valid `workspaceId` (`^[a-zA-Z0-9_\-]+$`, max 64 chars). No cross-workspace list scraping is permitted.
2. **Identity Integrity**: On `create`, `ownerId` must strictly equal `request.auth.uid` (and `uid == userId` on `/users/{userId}`). On `update`, `ownerId`, `workspaceId`, and `createdAt` are immutable.
3. **Email Verification Gate**: Every read and write operation requires `request.auth != null && request.auth.token.email_verified == true`.
4. **PII Isolation & RBAC**: `/users/{userId}` stores email and profile metadata. Reads are strictly limited to `isOwner(userId)` or `isAdmin()`. Non-admins cannot self-assign privileged roles on `create` or escalate `role`/`status` on `update`.
5. **Temporal Integrity**: `createdAt == request.time` on `create`; `updatedAt == request.time` on `update`.
6. **Terminal State Locking**: Approval items reaching `Approved` or `Rejected`, and tenders/projects reaching `Closed`/`Archived`, reject further non-admin updates.
7. **Strict Schema Enforcement**: Every `create` checks `hasAll` + `hasOnly`; every `update` uses action-based branches with `affectedKeys().hasOnly(...)` and runs `isValid[Entity](incoming())` first.
8. **Size & Map Bounds**: Every string field has explicit `.size() <= MAX` matching `firebase-blueprint.json`; `metrics` map on `operations` is bounded to `<= 20` keys.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Expected Result |
|---|-------------------|---------------|-----------------|
| 1 | `/users/u2` | Non-admin creates profile with `role: "Director"` (self-assigned privilege escalation) | `PERMISSION_DENIED` |
| 2 | `/users/u1` | User reads `/users/u2` PII document belonging to another user | `PERMISSION_DENIED` |
| 3 | `/users/u1` | User updates own profile with `{ role: "Director", status: "active" }` | `PERMISSION_DENIED` |
| 4 | `/companies/c1` | Shadow update injecting ghost field `{ isVerified: true }` | `PERMISSION_DENIED` |
| 5 | `/tenders/t1` | Spoofed `ownerId: "victim-uid"` on create | `PERMISSION_DENIED` |
| 6 | `/tenders/t1` | Unverified email token (`email_verified: false`) matching admin email | `PERMISSION_DENIED` |
| 7 | `/projects/p1` | Client-supplied forged timestamp `createdAt: "2020-01-01T00:00:00Z"` | `PERMISSION_DENIED` |
| 8 | `/projects/<150-char-id>` | ID poisoning attack exceeding 128 chars or containing `$` / spaces | `PERMISSION_DENIED` |
| 9 | `/operations/op1` | Value poisoning: setting `amount: "ten crore"` (string instead of number) | `PERMISSION_DENIED` |
| 10 | `/operations/op1` | Unbounded `title` string (> 200 chars) Denial-of-Wallet attack | `PERMISSION_DENIED` |
| 11 | `/approvals/a1` | Modifying an already `Approved` approval item as non-admin (terminal lock breach) | `PERMISSION_DENIED` |
| 12 | `/operations` | List query without workspace constraint or by unauthenticated/unverified user | `PERMISSION_DENIED` |
