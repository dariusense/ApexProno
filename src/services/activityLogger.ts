import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export type ActivityAction =
  | 'auth_login'
  | 'ai_decision'
  | 'save_pick'
  | 'toggle_alert'
  | 'ai_analysis'
  | 'admin_update';

export interface LogUserActivityParams {
  user: User | null | undefined;
  action: ActivityAction;
  label: string;
  matchId?: string;
  details?: string;
}

export function logUserActivity({
  user,
  action,
  label,
  matchId,
  details,
}: LogUserActivityParams): void {
  if (!user || !user.uid || !user.emailVerified) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const rawEmail = (user.email || 'utilisateur@apexprono.app').trim();
  const userEmail = (rawEmail.length >= 3 ? rawEmail : 'utilisateur@apexprono.app').slice(0, 160);
  const userName = ((user.displayName || 'Parieur Apex').trim() || 'Parieur Apex').slice(0, 80);
  const safeLabel = (String(label || '').trim() || action).slice(0, 140);
  const safeMatchId = matchId
    ? String(matchId)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 64)
    : '';
  const safeDetails = String(details || '')
    .trim()
    .slice(0, 400);

  void addDoc(collection(db, 'activityLogs'), {
    userId: user.uid,
    userEmail,
    userName,
    action,
    label: safeLabel,
    matchId: safeMatchId,
    details: safeDetails,
    createdAt: serverTimestamp(),
  }).catch(() => {
    // Non-blocking audit logger: never interrupt UX
  });
}
