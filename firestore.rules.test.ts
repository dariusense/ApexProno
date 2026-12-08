/**
 * Firestore Security Rules Verification Spec ("Dirty Dozen" Adversarial Payloads)
 * Maps each payload from security_spec.md to the rule gate that rejects it.
 */
export const dirtyDozenSecurityMatrix = [
  { id: 1, name: 'Identity Spoofing', path: '/users/userB', expected: 'PERMISSION_DENIED', ruleGate: 'isOwner(userId) && incoming().uid == request.auth.uid' },
  { id: 2, name: 'Shadow Field Injection', path: '/users/userA', expected: 'PERMISSION_DENIED', ruleGate: 'data.keys().hasOnly([...])' },
  { id: 3, name: 'Unverified Email Write', path: '/users/userA', expected: 'PERMISSION_DENIED', ruleGate: 'request.auth.token.email_verified == true' },
  { id: 4, name: 'Cross-User PII Read', path: '/users/userB', expected: 'PERMISSION_DENIED', ruleGate: 'isOwner(userId)' },
  { id: 5, name: 'Blanket List Query', path: '/users', expected: 'PERMISSION_DENIED', ruleGate: 'allow list: if false' },
  { id: 6, name: 'ID Poisoning', path: '/users/userA/picks/invalid$id', expected: 'PERMISSION_DENIED', ruleGate: 'isValidId(pickId)' },
  { id: 7, name: 'Orphaned Pick Write', path: '/users/userA/picks/pick1', expected: 'PERMISSION_DENIED', ruleGate: 'exists(/databases/$(database)/documents/users/$(userId))' },
  { id: 8, name: 'Immutable Field Tampering', path: '/users/userA/picks/pick1', expected: 'PERMISSION_DENIED', ruleGate: 'incoming().createdAt == existing().createdAt && affectedKeys().hasOnly(...)' },
  { id: 9, name: 'Terminal State Bypass', path: '/users/userA/picks/pick1', expected: 'PERMISSION_DENIED', ruleGate: 'existing().status == "pending"' },
  { id: 10, name: 'Client Timestamp Spoofing', path: '/users/userA/alerts/match1', expected: 'PERMISSION_DENIED', ruleGate: 'incoming().createdAt == request.time' },
  { id: 11, name: 'Array Exhaustion', path: '/users/userA', expected: 'PERMISSION_DENIED', ruleGate: 'favoriteSports.size() <= 4 && favoriteSports.hasOnly(...)' },
  { id: 12, name: 'Value Type Poisoning', path: '/users/userA', expected: 'PERMISSION_DENIED', ruleGate: 'bankroll is number && bankroll >= 1 && bankroll <= 10000000' },
];
