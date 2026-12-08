# Security Specification — ApexProno Firestore Rules

## 1. Data Invariants
1. **User Profile Ownership**: A `/users/{userId}` document can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId` and `uid == request.auth.uid`.
2. **PII Isolation**: `/users/{userId}` stores `email` and `bankroll`; zero cross-user reads or list operations are permitted.
3. **Master Gate on Subcollections**: A `SavedPick` (`/users/{userId}/picks/{pickId}`) or `MatchAlertSubscription` (`/users/{userId}/alerts/{matchId}`) cannot exist without a valid parent `/users/{userId}` document (`exists(...)`), and `userId` must strictly equal `request.auth.uid` and the path `{userId}`.
4. **Terminal State Locking**: Once a `SavedPick.status` transitions from `'pending'` to `'won'`, `'lost'`, or `'void'`, no subsequent updates are allowed.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation, `createdAt` is immutable on update, and `updatedAt` must equal `request.time` on update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing (Profile Create)**: User A creates `/users/userB` with `uid: "userA"` -> Rejected (`userId != request.auth.uid`).
2. **Shadow Field Injection**: Create `UserProfile` with extra field `isAdmin: true` -> Rejected (`hasOnly` check).
3. **Unverified Email Write**: User with `email_verified: false` attempts to write profile -> Rejected (`email_verified == true` required).
4. **Cross-User PII Read**: User A attempts `get` on `/users/userB` -> Rejected (`isOwner(userB)` fails).
5. **Blanket List Query**: User attempts `list` on `/users` -> Rejected (no list permission on `/users`).
6. **ID Poisoning**: Create `SavedPick` with 300-char `pickId` containing `$` or `/` -> Rejected (`isValidId(pickId)` fails).
7. **Orphaned Pick Write**: Create `SavedPick` under `/users/{uid}/picks/{pickId}` before `/users/{uid}` exists -> Rejected (Master Gate `exists(...)` fails).
8. **Immutable Field Tampering**: Update `SavedPick` changing `createdAt` or `matchId` -> Rejected (`affectedKeys().hasOnly(...)` & immutability checks).
9. **Terminal State Bypass**: Update `SavedPick` when `existing().status == 'won'` -> Rejected (terminal state gate).
10. **Client Timestamp Spoofing**: Create `MatchAlertSubscription` with `createdAt` set to a past timestamp -> Rejected (`incoming().createdAt == request.time`).
11. **Array Exhaustion**: Create `UserProfile` with `favoriteSports` containing 15 items or non-string element -> Rejected (`size() <= 4` and `[0] is string`).
12. **Value Type Poisoning**: Update `UserProfile.bankroll` to `"unlimited"` or `-500` -> Rejected (`bankroll is number && bankroll >= 1 && bankroll <= 10000000`).
