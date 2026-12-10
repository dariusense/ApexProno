# Security Specification — ApexProno Firestore Rules

## 1. Data Invariants
1. **User Profile Ownership & Admin Override**: A `/users/{userId}` document can only be read or created by the verified owner (`request.auth.uid == userId`), or read/listed and updated strictly on `subscriptionTier` by the verified Admin (`dariusnse@gmail.com`).
2. **PII Isolation**: `/users/{userId}` and `/activityLogs/{logId}` store `email` and user metadata; zero non-admin cross-user reads or list operations are permitted.
3. **Master Gate on Subcollections**: A `SavedPick` (`/users/{userId}/picks/{pickId}`) or `MatchAlertSubscription` (`/users/{userId}/alerts/{matchId}`) cannot exist without a valid parent `/users/{userId}` document (`exists(...)`), and `userId` must strictly equal `request.auth.uid` and the path `{userId}`.
4. **Terminal State Locking**: Once a `SavedPick.status` transitions from `'pending'` to `'won'`, `'lost'`, or `'void'`, no subsequent updates are allowed.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation, `createdAt` is immutable on update, and `updatedAt` must equal `request.time` on update.
6. **Immutable Audit Logs**: `/activityLogs/{logId}` documents can only be created by signed-in verified users with `userId == request.auth.uid` and `createdAt == request.time`, and can only be read by `isAdmin()`. Updates and deletes are always denied.
7. **Support Messages Isolation & Status Gate**: `/supportMessages/{messageId}` documents can only be created by verified signed-in users with `userId == request.auth.uid`, `status == 'nouveau'`, and `createdAt == request.time`. Only `isAdmin()` or the owner (`existing().userId == request.auth.uid`) can read/list (`where('userId', '==', uid)`). Only `isAdmin()` can update `status` (`'nouveau'` / `'traite'`) and `adminReply` / `replySenderName == 'ApexProno Support'` / `repliedAt == request.time`; all original fields are immutable and deletes are denied.
8. **Monotonic Cross-Device Free Quota**: On `/users/{userId}`, `dailyQuotaDate` cannot be backdated (`incoming().dailyQuotaDate > existing().dailyQuotaDate` when changed) and `dailyUnlockedMatchIds` (max 3) cannot shrink or drop previously unlocked match IDs on the same Paris date.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing (Profile Create)**: User A creates `/users/userB` with `uid: "userA"` -> Rejected (`userId != request.auth.uid`).
2. **Shadow Field Injection**: Create `UserProfile` with extra field `isAdmin: true` -> Rejected (`hasOnly` check).
3. **Unverified Email Write**: User with `email_verified: false` (even with admin email) attempts to read/write -> Rejected (`email_verified == true` required).
4. **Cross-User PII Read**: Non-admin User A attempts `get` on `/users/userB` -> Rejected (`isOwner(userB) || isAdmin()` fails).
5. **Non-Admin Blanket List Query**: Non-admin user attempts `list` on `/users`, `/activityLogs`, or `/supportMessages` without `userId == request.auth.uid` -> Rejected (`isAdmin()` or `existing().userId == request.auth.uid` fails).
6. **ID Poisoning**: Create `SavedPick` with 300-char `pickId` containing `$` or `/` -> Rejected (`isValidId(pickId)` fails).
7. **Orphaned Pick Write**: Create `SavedPick` under `/users/{uid}/picks/{pickId}` before `/users/{uid}` exists -> Rejected (Master Gate `exists(...)` fails).
8. **Immutable Field Tampering**: Update `SavedPick` or `SupportMessage` changing `createdAt`, `subject`, `message`, or `userId` -> Rejected (`affectedKeys().hasOnly(...)` & immutability checks).
9. **Terminal State Bypass**: Update `SavedPick` when `existing().status == 'won'` -> Rejected (terminal state gate).
10. **Client Timestamp Spoofing**: Create `MatchAlertSubscription`, `ActivityLog`, or `SupportMessage` with `createdAt` set to a past timestamp -> Rejected (`incoming().createdAt == request.time`).
11. **Privilege Escalation (Self-Premium)**: Non-admin user attempts to update their own `subscriptionTier` to `'premium'` -> Rejected (`incoming().subscriptionTier == existing().subscriptionTier`).
12. **ActivityLog & SupportMessage Spoofing**: Non-admin User A creates `/supportMessages/{id}` with `userId: "userB"`, `status: "traite"`, or injected `adminReply`, or tries to read/update someone else's support message -> Rejected (`isValidSupportMessageCreate`, `isAdmin()`).
13. **Daily Quota Reset Tampering**: User clears `dailyUnlockedMatchIds` to `[]` on the same `dailyQuotaDate` or backdates `dailyQuotaDate` -> Rejected (monotonic daily quota guard).
