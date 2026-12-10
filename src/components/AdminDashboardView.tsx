import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Activity,
  CheckCircle2,
  Crown,
  Download,
  Filter,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import { db, handleFirestoreError, isOfflineFirestoreError, OperationType } from '../firebase';
import { logUserActivity, type ActivityAction } from '../services/activityLogger';

interface AdminUserRecord {
  uid: string;
  displayName: string;
  email: string;
  riskProfile: string;
  bankroll: number;
  subscriptionTier: 'free' | 'premium';
  createdAtIso: string;
  updatedAtMs: number;
}

interface ActivityLogRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  action: ActivityAction | string;
  label: string;
  matchId: string;
  details: string;
  createdAtIso: string;
  createdAtMs: number;
}

interface SupportMessageRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  subject: string;
  message: string;
  status: 'nouveau' | 'traite';
  adminReply?: string;
  replySenderName?: string;
  repliedAtIso?: string;
  createdAtIso: string;
  createdAtMs: number;
}

interface AdminDashboardViewProps {
  currentUser: User | null;
  isAdmin: boolean;
  isOnline: boolean;
}

type AdminSubTab = 'logs' | 'users' | 'messages';

const ACTION_OPTIONS: { value: 'all' | ActivityAction; label: string }[] = [
  { value: 'all', label: 'Toutes les actions' },
  { value: 'auth_login', label: 'Connexions Google' },
  { value: 'ai_decision', label: 'Décisions IA' },
  { value: 'save_pick', label: 'Pronos suivis' },
  { value: 'toggle_alert', label: 'Alertes match' },
  { value: 'admin_update', label: 'Actions Admin' },
];

const ACTION_BADGE_META: Record<string, { label: string; className: string }> = {
  auth_login: {
    label: 'Connexion',
    className: 'bg-sky-500/15 border-sky-500/35 text-sky-300',
  },
  ai_decision: {
    label: 'Décision IA',
    className: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
  },
  save_pick: {
    label: 'Prono suivi',
    className: 'bg-amber-500/15 border-amber-500/35 text-amber-300',
  },
  toggle_alert: {
    label: 'Alerte',
    className: 'bg-violet-500/15 border-violet-500/35 text-violet-300',
  },
  ai_analysis: {
    label: 'Analyse IA',
    className: 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300',
  },
  admin_update: {
    label: 'Admin',
    className: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
  },
};

function escapeCsvCell(value: string): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  currentUser,
  isAdmin,
  isOnline,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('logs');
  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [logsList, setLogsList] = useState<ActivityLogRecord[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessageRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [logSearch, setLogSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | ActivityAction>('all');
  const [userSearch, setUserSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [messageStatusFilter, setMessageStatusFilter] = useState<'all' | 'nouveau' | 'traite'>('all');
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [updatingMessageId, setUpdatingMessageId] = useState<string | null>(null);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUser || !currentUser.emailVerified || !isAdmin) {
      setUsersList([]);
      setLogsList([]);
      setSupportMessages([]);
      setLoadingUsers(false);
      setLoadingLogs(false);
      setLoadingMessages(false);
      return;
    }

    setLoadingUsers(true);
    setLoadingLogs(true);
    setLoadingMessages(true);
    setErrorMsg(null);

    const usersQuery = query(collection(db, 'users'), limit(200));
    const unsubUsers = onSnapshot(
      usersQuery,
      (snapshot) => {
        const parsed: AdminUserRecord[] = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            const updatedAtMs = d.updatedAt?.toMillis
              ? d.updatedAt.toMillis()
              : d.createdAt?.toMillis
                ? d.createdAt.toMillis()
                : 0;
            const createdAtIso = d.createdAt?.toDate
              ? d.createdAt.toDate().toISOString()
              : new Date().toISOString();
            return {
              uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
              displayName: typeof d.displayName === 'string' ? d.displayName : 'Parieur Apex',
              email: typeof d.email === 'string' ? d.email : '',
              riskProfile: typeof d.riskProfile === 'string' ? d.riskProfile : 'equilibre',
              bankroll: typeof d.bankroll === 'number' ? d.bankroll : 0,
              subscriptionTier: (d.subscriptionTier === 'premium' ? 'premium' : 'free') as
                | 'free'
                | 'premium',
              createdAtIso,
              updatedAtMs,
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setUsersList(parsed);
        setLoadingUsers(false);
      },
      (err) => {
        setLoadingUsers(false);
        setErrorMsg('Impossible de lire la liste des utilisateurs (droits ou réseau).');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, 'users');
          } catch {
            // Non-fatal UI surface
          }
        }
      },
    );

    const logsQuery = query(
      collection(db, 'activityLogs'),
      orderBy('createdAt', 'desc'),
      limit(200),
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snapshot) => {
        const parsed: ActivityLogRecord[] = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            const createdAtMs = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
            const createdAtIso = d.createdAt?.toDate
              ? d.createdAt.toDate().toISOString()
              : new Date().toISOString();
            return {
              id: docSnap.id,
              userId: typeof d.userId === 'string' ? d.userId : '',
              userEmail: typeof d.userEmail === 'string' ? d.userEmail : '',
              userName: typeof d.userName === 'string' ? d.userName : 'Utilisateur',
              action: typeof d.action === 'string' ? d.action : 'auth_login',
              label: typeof d.label === 'string' ? d.label : '',
              matchId: typeof d.matchId === 'string' ? d.matchId : '',
              details: typeof d.details === 'string' ? d.details : '',
              createdAtIso,
              createdAtMs,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setLogsList(parsed);
        setLoadingLogs(false);
      },
      (err) => {
        setLoadingLogs(false);
        setErrorMsg('Impossible de lire le flux activityLogs (droits ou réseau).');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, 'activityLogs');
          } catch {
            // Non-fatal UI surface
          }
        }
      },
    );

    const supportQuery = query(
      collection(db, 'supportMessages'),
      orderBy('createdAt', 'desc'),
      limit(200),
    );
    const unsubMessages = onSnapshot(
      supportQuery,
      (snapshot) => {
        const parsed: SupportMessageRecord[] = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            const createdAtMs = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
            const createdAtIso = d.createdAt?.toDate
              ? d.createdAt.toDate().toISOString()
              : new Date().toISOString();
            const repliedAtIso = d.repliedAt?.toDate
              ? d.repliedAt.toDate().toISOString()
              : undefined;
            return {
              id: docSnap.id,
              userId: typeof d.userId === 'string' ? d.userId : '',
              userEmail: typeof d.userEmail === 'string' ? d.userEmail : '',
              userName: typeof d.userName === 'string' ? d.userName : 'Utilisateur',
              subject: typeof d.subject === 'string' ? d.subject : '(Sans objet)',
              message: typeof d.message === 'string' ? d.message : '',
              status: (d.status === 'traite' ? 'traite' : 'nouveau') as 'nouveau' | 'traite',
              adminReply: typeof d.adminReply === 'string' ? d.adminReply : undefined,
              replySenderName:
                typeof d.replySenderName === 'string' ? d.replySenderName : 'ApexProno Support',
              repliedAtIso,
              createdAtIso,
              createdAtMs,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setSupportMessages(parsed);
        setLoadingMessages(false);
      },
      (err) => {
        setLoadingMessages(false);
        setErrorMsg('Impossible de lire les messages Support (droits ou réseau).');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, 'supportMessages');
          } catch {
            // Non-fatal UI surface
          }
        }
      },
    );

    return () => {
      unsubUsers();
      unsubLogs();
      unsubMessages();
    };
  }, [currentUser, isAdmin]);

  const premiumCount = useMemo(
    () => usersList.filter((u) => u.subscriptionTier === 'premium').length,
    [usersList],
  );

  const aiAndPicksCount = useMemo(
    () =>
      logsList.filter(
        (l) =>
          l.action === 'ai_decision' ||
          l.action === 'save_pick' ||
          l.action === 'ai_analysis',
      ).length,
    [logsList],
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logsList.filter((item) => {
      if (actionFilter !== 'all' && item.action !== actionFilter) return false;
      if (!q) return true;
      return (
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        item.matchId.toLowerCase().includes(q)
      );
    });
  }, [logsList, logSearch, actionFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q),
    );
  }, [usersList, userSearch]);

  const unreadMessagesCount = useMemo(
    () => supportMessages.filter((m) => m.status === 'nouveau').length,
    [supportMessages],
  );

  const filteredMessages = useMemo(() => {
    const q = messageSearch.trim().toLowerCase();
    return supportMessages.filter((m) => {
      if (messageStatusFilter !== 'all' && m.status !== messageStatusFilter) return false;
      if (!q) return true;
      return (
        m.subject.toLowerCase().includes(q) ||
        m.message.toLowerCase().includes(q) ||
        m.userName.toLowerCase().includes(q) ||
        m.userEmail.toLowerCase().includes(q)
      );
    });
  }, [supportMessages, messageSearch, messageStatusFilter]);

  const handleExportCsv = () => {
    const headers = [
      'Date (ISO)',
      'Utilisateur',
      'Email',
      'Action',
      'Libellé',
      'Match ID',
      'Détails',
    ];
    const rows = filteredLogs.map((log) => [
      escapeCsvCell(log.createdAtIso),
      escapeCsvCell(log.userName),
      escapeCsvCell(log.userEmail),
      escapeCsvCell(log.action),
      escapeCsvCell(log.label),
      escapeCsvCell(log.matchId),
      escapeCsvCell(log.details),
    ]);
    const csvContent =
      '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `apexprono-activite-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleToggleUserPremium = async (targetUser: AdminUserRecord) => {
    if (!currentUser || !isAdmin || !isOnline) return;
    const nextTier: 'free' | 'premium' =
      targetUser.subscriptionTier === 'premium' ? 'free' : 'premium';
    setUpdatingUserId(targetUser.uid);
    setErrorMsg(null);
    const userPath = `users/${targetUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        subscriptionTier: nextTier,
        updatedAt: serverTimestamp(),
      });
      logUserActivity({
        user: currentUser,
        action: 'admin_update',
        label: `Statut ${nextTier.toUpperCase()} · ${targetUser.displayName}`,
        details: `${targetUser.email} passé en ${nextTier}`,
      });
    } catch (err) {
      setErrorMsg('Impossible de mettre à jour le statut de cet utilisateur.');
      if (!isOfflineFirestoreError(err)) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, userPath);
        } catch {
          // Non-fatal UI surface
        }
      }
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleToggleSupportStatus = async (msg: SupportMessageRecord) => {
    if (!currentUser || !isAdmin || !isOnline) return;
    const nextStatus: 'nouveau' | 'traite' = msg.status === 'nouveau' ? 'traite' : 'nouveau';
    setUpdatingMessageId(msg.id);
    setErrorMsg(null);
    const msgPath = `supportMessages/${msg.id}`;
    try {
      await updateDoc(doc(db, 'supportMessages', msg.id), {
        status: nextStatus,
      });
      logUserActivity({
        user: currentUser,
        action: 'admin_update',
        label: `Support ${nextStatus === 'traite' ? 'traité' : 'rouvert'} · ${msg.subject}`,
        details: `${msg.userEmail} · statut ${nextStatus}`,
      });
    } catch (err) {
      setErrorMsg('Impossible de mettre à jour le statut de ce message support.');
      if (!isOfflineFirestoreError(err)) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, msgPath);
        } catch {
          // Non-fatal UI surface
        }
      }
    } finally {
      setUpdatingMessageId(null);
    }
  };

  const handleSendSupportReply = async (msg: SupportMessageRecord) => {
    if (!currentUser || !isAdmin || !isOnline) return;
    const raw = (replyDrafts[msg.id] ?? msg.adminReply ?? '').trim().slice(0, 2000);
    if (!raw) {
      setErrorMsg('Veuillez saisir une réponse avant d’envoyer via ApexProno Support.');
      return;
    }

    setSendingReplyId(msg.id);
    setErrorMsg(null);
    const msgPath = `supportMessages/${msg.id}`;
    try {
      await updateDoc(doc(db, 'supportMessages', msg.id), {
        status: 'traite',
        adminReply: raw,
        replySenderName: 'ApexProno Support',
        repliedAt: serverTimestamp(),
      });
      setReplyOpenId(null);
      setReplyDrafts((prev) => ({ ...prev, [msg.id]: '' }));
      logUserActivity({
        user: currentUser,
        action: 'admin_update',
        label: `Réponse ApexProno Support · ${msg.subject}`,
        details: `Réponse envoyée à ${msg.userName} via ApexProno Support`,
      });
    } catch (err) {
      setErrorMsg('Impossible d’envoyer la réponse ApexProno Support.');
      if (!isOfflineFirestoreError(err)) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, msgPath);
        } catch {
          // Non-fatal UI surface
        }
      }
    } finally {
      setSendingReplyId(null);
    }
  };

  if (!isAdmin) {
    return (
      <section className="rounded-3xl bg-[#131a26] border border-white/10 p-6 sm:p-8 text-center space-y-3">
        <ShieldCheck className="w-8 h-8 text-rose-400 mx-auto" />
        <h2 className="text-lg font-bold text-white">Accès Administrateur refusé</h2>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Cet espace est strictement réservé au compte administrateur autorisé.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Header */}
      <section className="rounded-3xl bg-[#131a26] border border-white/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Administration Sécurisée · Temps réel</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Console Administrateur
          </h1>
          <p className="text-xs text-slate-400 truncate">
            Connecté en tant que <span className="text-slate-200 font-medium">{currentUser?.email}</span>
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0b0f17] border border-white/10 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'logs'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Mouvements en direct ({logsList.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'users'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Utilisateurs ({usersList.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('messages')}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
              subTab === 'messages'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>
              Messages ({unreadMessagesCount > 0 ? `${unreadMessagesCount} nouveau${unreadMessagesCount > 1 ? 'x' : ''}` : supportMessages.length})
            </span>
          </button>
        </div>
      </section>

      {!isOnline && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex items-center gap-2.5 text-xs text-amber-200">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Mode hors-ligne : les flux temps réel et modifications de statut nécessitent une connexion active.</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline text-rose-300 shrink-0"
          >
            Fermer
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-[#131a26] border border-white/10 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Utilisateurs inscrits</span>
            <Users className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <div className="font-display text-3xl font-bold text-white tabular-nums">
            {loadingUsers ? '—' : usersList.length}
          </div>
        </div>

        <div className="rounded-2xl bg-[#131a26] border border-white/10 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Abonnés Premium</span>
            <Crown className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <div className="font-display text-3xl font-bold text-emerald-400 tabular-nums">
            {loadingUsers ? '—' : premiumCount}
          </div>
        </div>

        <div className="rounded-2xl bg-[#131a26] border border-white/10 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Mouvements récents</span>
            <Activity className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div className="font-display text-3xl font-bold text-white tabular-nums">
            {loadingLogs ? '—' : logsList.length}
          </div>
        </div>

        <div className="rounded-2xl bg-[#131a26] border border-white/10 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Analyses IA & Pronos</span>
            <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <div className="font-display text-3xl font-bold text-white tabular-nums">
            {loadingLogs ? '—' : aiAndPicksCount}
          </div>
        </div>
      </section>

      {/* Tab 1: Mouvements en direct */}
      {subTab === 'logs' && (
        <section className="rounded-3xl bg-[#131a26] border border-white/10 p-4 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Rechercher utilisateur, email, match ou action..."
                  className="w-full min-h-[42px] pl-9 pr-3.5 py-2 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="relative sm:w-56 shrink-0">
                <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Filtrer par action"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value as 'all' | ActivityAction)}
                  className="w-full min-h-[42px] pl-8 pr-3 py-2 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                >
                  {ACTION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={filteredLogs.length === 0}
              onClick={handleExportCsv}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Exporter CSV</span>
            </button>
          </div>

          {loadingLogs ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-2xl bg-[#0b0f17] border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="rounded-2xl bg-[#0b0f17] border border-white/10 p-8 text-center text-xs text-slate-400">
              Aucun mouvement enregistré pour ces critères.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredLogs.map((item) => {
                const badge = ACTION_BADGE_META[item.action] || {
                  label: item.action,
                  className: 'bg-white/10 border-white/15 text-slate-300',
                };
                return (
                  <article
                    key={item.id}
                    className="rounded-2xl bg-[#0b0f17] border border-white/10 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-xs font-semibold text-white truncate">
                          {item.label}
                        </span>
                        {item.matchId && (
                          <span className="font-mono text-[10px] text-slate-400 bg-white/5 px-2 py-0.5 rounded-md">
                            #{item.matchId}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-200 font-medium">{item.userName}</span>
                        <span>({item.userEmail})</span>
                        {item.details && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-300">{item.details}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                      {new Date(item.createdAtIso).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Utilisateurs */}
      {subTab === 'users' && (
        <section className="rounded-3xl bg-[#131a26] border border-white/10 p-4 sm:p-6 space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filtrer par nom ou e-mail..."
              className="w-full min-h-[42px] pl-9 pr-3.5 py-2 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {loadingUsers ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 rounded-2xl bg-[#0b0f17] border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="rounded-2xl bg-[#0b0f17] border border-white/10 p-8 text-center text-xs text-slate-400">
              Aucun utilisateur trouvé.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredUsers.map((u) => {
                const isPremium = u.subscriptionTier === 'premium';
                const isBusy = updatingUserId === u.uid;
                return (
                  <article
                    key={u.uid}
                    className="rounded-2xl bg-[#0b0f17] border border-white/10 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">
                          {u.displayName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${
                            isPremium
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          {isPremium && <Crown className="w-3 h-3" />}
                          {isPremium ? 'PREMIUM' : 'GRATUIT'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-slate-300">{u.email}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">Profil {u.riskProfile}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{u.bankroll} €</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!isOnline || isBusy}
                      onClick={() => handleToggleUserPremium(u)}
                      className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                        isPremium
                          ? 'bg-white/5 border border-white/15 text-slate-200 hover:bg-rose-500/15 hover:border-rose-500/40 hover:text-rose-200'
                          : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      }`}
                    >
                      {isBusy
                        ? 'Mise à jour...'
                        : isPremium
                          ? 'Désactiver Premium'
                          : 'Activer Premium'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Messages Support */}
      {subTab === 'messages' && (
        <section className="rounded-3xl bg-[#131a26] border border-white/10 p-4 sm:p-6 space-y-4">
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-100">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Sous-compte expéditeur actif : <strong className="text-white">ApexProno Support</strong>. Vos réponses sont publiées directement dans l’espace Support de l’utilisateur sans jamais exposer votre adresse e-mail personnelle.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={messageSearch}
                onChange={(e) => setMessageSearch(e.target.value)}
                placeholder="Rechercher par objet, contenu ou utilisateur..."
                className="w-full min-h-[42px] pl-9 pr-3.5 py-2 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0b0f17] border border-white/10 self-start sm:self-auto">
              {(
                [
                  { id: 'all', label: `Tous (${supportMessages.length})` },
                  { id: 'nouveau', label: `Nouveaux (${unreadMessagesCount})` },
                  {
                    id: 'traite',
                    label: `Traités (${supportMessages.length - unreadMessagesCount})`,
                  },
                ] as { id: 'all' | 'nouveau' | 'traite'; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMessageStatusFilter(opt.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    messageStatusFilter === opt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loadingMessages ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-[#0b0f17] border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="rounded-2xl bg-[#0b0f17] border border-white/10 p-8 text-center text-xs text-slate-400">
              Aucun message support enregistré pour ces critères.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMessages.map((msg) => {
                const isNew = msg.status === 'nouveau';
                const isBusy = updatingMessageId === msg.id;
                const isSendingReply = sendingReplyId === msg.id;
                const isReplyOpen = replyOpenId === msg.id;
                const draftVal = replyDrafts[msg.id] ?? msg.adminReply ?? '';

                return (
                  <article
                    key={msg.id}
                    className={`rounded-2xl bg-[#0b0f17] border p-4 sm:p-5 space-y-3 ${
                      isNew ? 'border-amber-500/35' : 'border-white/10'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${
                              isNew
                                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            }`}
                          >
                            {isNew ? 'Nouveau' : 'Traité'}
                          </span>
                          <h3 className="text-sm font-semibold text-white">{msg.subject}</h3>
                        </div>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-slate-200 font-medium">{msg.userName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-500">ID #{msg.userId.slice(0, 8)}</span>
                        </div>
                      </div>

                      <div className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {new Date(msg.createdAtIso).toLocaleString('fr-FR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>

                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap border-t border-white/10 pt-3">
                      {msg.message}
                    </p>

                    {msg.adminReply && !isReplyOpen && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-emerald-300 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Répondu par {msg.replySenderName || 'ApexProno Support'}</span>
                          </span>
                          {msg.repliedAtIso && (
                            <span className="font-mono text-slate-400 tabular-nums">
                              {new Date(msg.repliedAtIso).toLocaleString('fr-FR', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-wrap">
                          {msg.adminReply}
                        </p>
                      </div>
                    )}

                    {isReplyOpen && (
                      <div className="rounded-xl bg-[#131a26] border border-emerald-500/30 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Expéditeur : ApexProno Support</span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {draftVal.length}/2000
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          maxLength={2000}
                          value={draftVal}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [msg.id]: e.target.value }))
                          }
                          placeholder={`Rédigez la réponse de ApexProno Support pour ${msg.userName}...`}
                          className="w-full px-3 py-2 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 resize-y"
                        />
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setReplyOpenId(null)}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:text-white transition-colors"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={!isOnline || isSendingReply}
                            onClick={() => handleSendSupportReply(msg)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {isSendingReply
                                ? 'Envoi...'
                                : 'Envoyer en tant que ApexProno Support'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyOpenId(isReplyOpen ? null : msg.id);
                          if (!isReplyOpen && msg.adminReply && replyDrafts[msg.id] === undefined) {
                            setReplyDrafts((prev) => ({ ...prev, [msg.id]: msg.adminReply || '' }));
                          }
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-white/5 border border-white/15 text-slate-100 text-xs font-semibold hover:bg-white/10 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>
                          {msg.adminReply
                            ? 'Modifier la réponse (ApexProno Support)'
                            : 'Répondre (ApexProno Support)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={!isOnline || isBusy}
                        onClick={() => handleToggleSupportStatus(msg)}
                        className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50 ${
                          isNew
                            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            : 'bg-white/5 border border-white/15 text-slate-200 hover:bg-white/10'
                        }`}
                      >
                        {isNew ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {isBusy
                            ? 'Mise à jour...'
                            : isNew
                              ? 'Marquer traité'
                              : 'Rouvrir'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
