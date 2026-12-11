import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signInWithPopup, signOut, onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Activity,
  Bell,
  BellRing,
  Calendar,
  ChevronRight,
  Crown,
  Flame,
  Globe,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Star,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
} from './firebase';
import {
  FREE_DAILY_AI_LIMIT,
  INITIAL_MATCHES,
  computeMatchSafetyProfile,
  evaluatePickOutcome,
  type AppLanguage,
  type DeepAnalysisResult,
  type DecisionEvaluation,
  type MatchesFeedResponse,
  type RealtimeAlertEvent,
  type RealtimeMatchPatch,
  type SaasQuotaStatus,
  type SportsMatch,
} from './shared/sportsData';
import {
  DEFAULT_PREFS,
  offlineCache,
  type AlertSubscriptionItem,
  type LocalUserPreferences,
  type SavedPickItem,
} from './services/offlineCache';
import { LANGUAGE_OPTIONS, UI_TRANSLATIONS } from './i18n/translations';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePushAlerts } from './hooks/usePushAlerts';
import { useRealtimeAlerts } from './hooks/useRealtimeAlerts';
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { MatchDetailSheet } from './components/MatchDetailSheet';
import { PremiumExpertView } from './components/PremiumExpertView';
import { AlertsCenterView } from './components/AlertsCenterView';
import { ProfileAndOfflineView } from './components/ProfileAndOfflineView';
import { StartupSplash } from './components/StartupSplash';
import { AdminDashboardView } from './components/AdminDashboardView';
import { logUserActivity } from './services/activityLogger';
import { APEX_LOGO_DATA_URL } from './assets/apexLogoInline';
import { Lock, TrendingUp } from 'lucide-react';
import { MarketMovementsModal } from './components/MarketMovementsModal';

type TabKey = 'pronostics' | 'analyses' | 'alertes' | 'profil' | 'admin';

const TIER_FILTERS: { id: 'priority_safe' | 'high_prob'; label: string }[] = [
  { id: 'priority_safe', label: 'Priorité Gains Sûrs' },
  { id: 'high_prob', label: 'Fortes Analyses' },
];

function isMajorLeagueName(league: string): boolean {
  const n = league.toLowerCase();
  return (
    n.includes('champions league') ||
    n.includes('europa') ||
    n.includes('conference') ||
    n.includes('premier league') ||
    n.includes('laliga') ||
    n.includes('la liga') ||
    n.includes('serie a') ||
    n.includes('bundesliga') ||
    n.includes('ligue 1') ||
    n.includes('world cup') ||
    n.includes('coupe du monde') ||
    n.includes('euro') ||
    n.includes('afcon') ||
    n.includes('nations league') ||
    n.includes('copa') ||
    n.includes('eredivisie') ||
    n.includes('primeira') ||
    n.includes('liga portugal')
  );
}

const VALID_ALERT_TRIGGERS = new Set([
  'goal',
  'momentum',
  'odds_shift',
  'final_whistle',
  'red_card',
  'set_break',
]);

function sanitizeFirestoreId(raw: string, maxLen = 64): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return cleaned || 'item_0';
}

async function parseJsonSafe<T>(resp: Response): Promise<T> {
  const raw = await resp.text();
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Réponse serveur invalide (HTTP ${resp.status}).`);
  }
}

function buildMatchesFingerprint(list: SportsMatch[]): string {
  return list
    .map(
      (m) =>
        `${m.id}:${m.status}:${m.homeScore}-${m.awayScore}:${m.minuteOrTime}:${m.odds.home.toFixed(2)}:${m.odds.away.toFixed(2)}`,
    )
    .join('|');
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('pronostics');
  const [language, setLanguage] = useState<AppLanguage>(() => offlineCache.getLanguage());
  const t = UI_TRANSLATIONS[language];
  const [tierFilter, setTierFilter] = useState<'priority_safe' | 'high_prob'>('priority_safe');
  const [dateFilter, setDateFilter] = useState<'today' | 'tomorrow'>('today');

  const [matches, setMatches] = useState<SportsMatch[]>(() => offlineCache.getMatches());
  const [parisDate, setParisDate] = useState<string>(() => offlineCache.getParisDate());
  const [isMatchesLoading, setIsMatchesLoading] = useState<boolean>(
    () => offlineCache.getMatches().length === 0,
  );
  const [isRefreshingMatches, setIsRefreshingMatches] = useState(false);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [externalSelectedMatch, setExternalSelectedMatch] = useState<SportsMatch | null>(null);
  const [showMarketMovements, setShowMarketMovements] = useState(false);

  const [evaluations, setEvaluations] = useState<Record<string, DecisionEvaluation>>(() =>
    offlineCache.getEvaluations(),
  );
  const [analyses, setAnalyses] = useState<Record<string, DeepAnalysisResult>>(() =>
    offlineCache.getAnalyses(),
  );
  const [rankings] = useState<
    Record<string, { personalizationScore: number; fitNormalized: number }>
  >(() => offlineCache.getRankings());

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const getTodayParisIso = useCallback(() => {
    if (parisDate && /^\d{4}-\d{2}-\d{2}$/.test(parisDate)) return parisDate;
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }, [parisDate]);

  const [unlockedMatchIds, setUnlockedMatchIds] = useState<string[]>(() => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    return offlineCache.getDailyUnlockedMatchIds(today);
  });
  const [quotaExceeded, setQuotaExceeded] = useState(() => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    return (
      offlineCache.getPrefs().subscriptionTier !== 'premium' &&
      offlineCache.getDailyUnlockedMatchIds(today).length >= FREE_DAILY_AI_LIMIT
    );
  });
  const [saasQuota, setSaasQuota] = useState<SaasQuotaStatus>(() => {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const localIds = offlineCache.getDailyUnlockedMatchIds(today);
    const isPrem = offlineCache.getPrefs().subscriptionTier === 'premium';
    return {
      plan: isPrem ? 'premium' : 'free',
      dailyLimit: isPrem ? null : FREE_DAILY_AI_LIMIT,
      usedToday: localIds.length,
      remainingToday: isPrem ? null : Math.max(0, FREE_DAILY_AI_LIMIT - localIds.length),
      resetDateParis: today,
      unlockedMatchIds: localIds,
    };
  });
  const [heroImgError, setHeroImgError] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const isAdmin = Boolean(user?.email && user.email.toLowerCase() === 'dariusnse@gmail.com');

  useEffect(() => {
    if (authReady && !isAdmin && activeTab === 'admin') {
      setActiveTab('pronostics');
    }
  }, [authReady, isAdmin, activeTab]);
  const [displayName, setDisplayName] = useState<string>(() => {
    try {
      return localStorage.getItem('apexprono_display_name') || 'Parieur Apex';
    } catch {
      return 'Parieur Apex';
    }
  });

  const [prefs, setPrefs] = useState<LocalUserPreferences>(() => offlineCache.getPrefs());
  const [picks, setPicks] = useState<SavedPickItem[]>(() => offlineCache.getPicks());
  const [alertSubs, setAlertSubs] = useState<Record<string, AlertSubscriptionItem>>(() =>
    offlineCache.getAlerts(),
  );
  const [followedMatchIds, setFollowedMatchIds] = useState<string[]>(() =>
    offlineCache.getFollowedMatchIds(),
  );
  const [lastSync, setLastSync] = useState<string | null>(() => offlineCache.getLastSync());

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const handleChangeLanguage = useCallback((nextLang: AppLanguage) => {
    setLanguage(nextLang);
    offlineCache.saveLanguage(nextLang);
  }, []);

  const { isOnline, manualOfflineMode, setManualOfflineMode } = useOnlineStatus();
  const { needRefresh, isUpdating, checkAndForceUpdate } = usePWAUpdate();
  const {
    permission,
    alerts: notifications,
    unreadCount,
    latestToast,
    dismissToast,
    requestPushPermission,
    dispatchAlert,
    markAllRead,
  } = usePushAlerts(prefs.pushAlertsEnabled);

  const prevMatchesMapRef = useRef<Record<string, SportsMatch>>({});
  const matchesCountRef = useRef(matches.length);
  matchesCountRef.current = matches.length;
  const matchesFingerprintRef = useRef<string>(buildMatchesFingerprint(matches));
  const lastScrollAtRef = useRef<number>(0);
  const lastFetchAtRef = useRef<number>(0);
  const selectedMatchIdRef = useRef<string | null>(selectedMatchId);
  selectedMatchIdRef.current = selectedMatchId;
  const pendingMatchesRef = useRef<{
    matches: SportsMatch[];
    parisDate: string;
    serverTime: string;
    fingerprint: string;
  } | null>(null);
  const flushMatchesTimerRef = useRef<number | null>(null);
  const alertSubsRef = useRef(alertSubs);
  alertSubsRef.current = alertSubs;
  const pushEnabledRef = useRef(prefs.pushAlertsEnabled);
  pushEnabledRef.current = prefs.pushAlertsEnabled;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const followedMatchIdsRef = useRef(followedMatchIds);
  followedMatchIdsRef.current = followedMatchIds;
  const matchesIdsSetRef = useRef<Set<string>>(new Set(matches.map((m) => m.id)));
  matchesIdsSetRef.current = new Set(matches.map((m) => m.id));

  const handleRealtimeMatchPatch = useCallback((patch: RealtimeMatchPatch) => {
    const existingPrev = prevMatchesMapRef.current[patch.id];
    if (existingPrev) {
      prevMatchesMapRef.current[patch.id] = {
        ...existingPrev,
        status: patch.status,
        homeScore: patch.homeScore,
        awayScore: patch.awayScore,
        minuteOrTime: patch.minuteOrTime,
      };
    }

    setMatches((prev) => {
      let changed = false;
      const next = prev.map((item) => {
        if (item.id !== patch.id) return item;
        if (
          item.status === patch.status &&
          item.homeScore === patch.homeScore &&
          item.awayScore === patch.awayScore &&
          item.minuteOrTime === patch.minuteOrTime
        ) {
          return item;
        }
        changed = true;
        return {
          ...item,
          status: patch.status,
          homeScore: patch.homeScore,
          awayScore: patch.awayScore,
          minuteOrTime: patch.minuteOrTime,
        };
      });
      if (!changed) return prev;
      matchesFingerprintRef.current = buildMatchesFingerprint(next);
      return next;
    });
  }, []);

  const handleRealtimeAlertEvent = useCallback(
    (event: RealtimeAlertEvent) => {
      const sub = alertSubsRef.current[event.matchId];
      if (sub && !sub.enabled) return;

      if (sub?.enabled) {
        if (event.triggerType !== 'kickoff' && !sub.triggers.includes(event.triggerType)) {
          return;
        }
      } else {
        if (!pushEnabledRef.current) return;
        const isFollowed = followedMatchIdsRef.current.includes(event.matchId);
        const isVisibleOnFeed = matchesIdsSetRef.current.has(event.matchId);
        const isFavLeague = prefsRef.current.favoriteLeagues.includes(event.league);
        if (!isFollowed && !isVisibleOnFeed && !isFavLeague && !event.isMajor) {
          return;
        }
      }

      void dispatchAlert({
        dedupId: event.id,
        matchId: event.matchId,
        title: event.title,
        body: event.body,
        category: event.category,
      });
    },
    [dispatchAlert],
  );

  useRealtimeAlerts({
    enabled: isOnline,
    onAlertEvent: handleRealtimeAlertEvent,
    onMatchPatch: handleRealtimeMatchPatch,
  });

  const syncUserProfile = useCallback(async (currentUser: User): Promise<boolean> => {
    if (!currentUser.emailVerified) {
      setProfileReady(false);
      return false;
    }

    const userPath = `users/${currentUser.uid}`;
    const userRef = doc(db, 'users', currentUser.uid);

    try {
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setProfileReady(false);
          return false;
        }
        const localPrefs = offlineCache.getPrefs();
        const chosenName = ((currentUser.displayName || 'Parieur Apex').trim() || 'Parieur Apex').slice(
          0,
          80,
        );
        const cleanLeagues = (localPrefs.favoriteLeagues || [])
          .slice(0, 10)
          .map((l) => String(l).slice(0, 80))
          .filter(Boolean);

        await setDoc(userRef, {
          uid: currentUser.uid,
          displayName: chosenName,
          email: (currentUser.email || 'utilisateur@apexprono.app').slice(0, 160),
          riskProfile: localPrefs.riskProfile,
          favoriteSports: (localPrefs.favoriteSports || []).filter((s) => s === 'football').slice(0, 4),
          favoriteLeagues: cleanLeagues,
          bankroll: Math.max(1, Math.min(10000000, localPrefs.bankroll)),
          pushAlertsEnabled: localPrefs.pushAlertsEnabled,
          subscriptionTier: 'free',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setDisplayName(chosenName);
      } else if (!Array.isArray(snap.data().favoriteLeagues) && !snap.metadata.fromCache) {
        await updateDoc(userRef, {
          favoriteLeagues: offlineCache
            .getPrefs()
            .favoriteLeagues.slice(0, 10)
            .map((l) => String(l).slice(0, 80))
            .filter(Boolean),
          updatedAt: serverTimestamp(),
        });
      }

      const prevOwner = offlineCache.getOwnerUid();
      if (prevOwner && prevOwner !== currentUser.uid) {
        offlineCache.clearUserSessionData();
        setPicks([]);
        setAlertSubs({});
        setFollowedMatchIds([]);
        setUnlockedMatchIds([]);
        setQuotaExceeded(false);
      }
      offlineCache.setOwnerUid(currentUser.uid);

      setProfileReady(true);
      return true;
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        try {
          const cachedSnap = await getDocFromCache(userRef);
          if (cachedSnap.exists()) {
            offlineCache.setOwnerUid(currentUser.uid);
            setProfileReady(true);
            return true;
          }
        } catch {
          // No cached profile yet; retry when backend reconnects
        }
        setProfileReady(false);
        return false;
      }

      setProfileReady(false);
      try {
        handleFirestoreError(err, OperationType.GET, userPath);
      } catch {
        // Logged cleanly without crashing the UI
      }
      return false;
    }
  }, []);

  // Firebase Auth listener & automatic profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setProfileReady(false);
        setPrefs((prev) => {
          if (prev.subscriptionTier === 'free') return prev;
          const resetPrefs: LocalUserPreferences = { ...prev, subscriptionTier: 'free' };
          offlineCache.savePrefs(resetPrefs);
          return resetPrefs;
        });
        return;
      }

      void syncUserProfile(currentUser);
    });
    return unsub;
  }, [syncUserProfile]);

  // Auto-retry profile sync whenever connection returns or tab wakes up
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || profileReady) return;
    let cancelled = false;
    let timerId: number | null = null;
    let attempt = 0;

    const scheduleRetry = () => {
      if (cancelled || timerId !== null) return;
      const delayMs = Math.min(15000, 2500 * Math.pow(2, attempt));
      attempt = Math.min(attempt + 1, 3);
      timerId = window.setTimeout(async () => {
        timerId = null;
        if (cancelled) return;
        const ok = await syncUserProfile(user);
        if (!ok && !cancelled) {
          scheduleRetry();
        }
      }, delayMs);
    };

    const onReconnect = () => {
      if (!cancelled && (!document.visibilityState || document.visibilityState === 'visible')) {
        void syncUserProfile(user);
      }
    };

    scheduleRetry();
    window.addEventListener('online', onReconnect);
    document.addEventListener('visibilitychange', onReconnect);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('online', onReconnect);
      document.removeEventListener('visibilitychange', onReconnect);
    };
  }, [authReady, user, profileReady, syncUserProfile]);

  const cloudQuotaDateRef = useRef<string>('');
  const cloudQuotaIdsRef = useRef<string[]>([]);

  const persistDailyQuotaToCloud = useCallback(
    async (matchIds: string[], parisDateIso: string) => {
      if (!user || !user.emailVerified || !profileReady || !isOnline) return;
      const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(parisDateIso)
        ? parisDateIso
        : getTodayParisIso();
      if (cloudQuotaDateRef.current && cloudQuotaDateRef.current > cleanDate) {
        return;
      }
      const existingSameDay =
        cloudQuotaDateRef.current === cleanDate ? cloudQuotaIdsRef.current : [];
      const mergedIds = Array.from(
        new Set([
          ...existingSameDay,
          ...matchIds.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 64),
        ]),
      ).slice(0, FREE_DAILY_AI_LIMIT);
      if (
        cloudQuotaDateRef.current === cleanDate &&
        mergedIds.length === existingSameDay.length &&
        mergedIds.every((id, i) => id === existingSameDay[i])
      ) {
        return;
      }
      cloudQuotaDateRef.current = cleanDate;
      cloudQuotaIdsRef.current = mergedIds;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          dailyQuotaDate: cleanDate,
          dailyUnlockedMatchIds: mergedIds,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal cross-device quota write
      }
    },
    [user, profileReady, isOnline, getTodayParisIso],
  );

  // Firestore real-time listeners (strictly gated on authReady && user && emailVerified && profileReady)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !profileReady) return;
    const uid = user.uid;

    const userRef = doc(db, 'users', uid);
    const unsubUser = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          if (typeof d.displayName === 'string' && d.displayName.trim()) {
            setDisplayName(d.displayName);
            try {
              localStorage.setItem('apexprono_display_name', d.displayName);
            } catch {
              // ignore
            }
          }
          const nextTier: 'free' | 'premium' =
            d.subscriptionTier === 'premium' ? 'premium' : 'free';
          const syncedPrefs: LocalUserPreferences = {
            riskProfile: d.riskProfile || DEFAULT_PREFS.riskProfile,
            favoriteSports: Array.isArray(d.favoriteSports)
              ? d.favoriteSports.filter((s: string) => s === 'football')
              : DEFAULT_PREFS.favoriteSports,
            favoriteLeagues: Array.isArray(d.favoriteLeagues)
              ? d.favoriteLeagues
              : DEFAULT_PREFS.favoriteLeagues,
            bankroll: typeof d.bankroll === 'number' ? d.bankroll : DEFAULT_PREFS.bankroll,
            pushAlertsEnabled:
              typeof d.pushAlertsEnabled === 'boolean' ? d.pushAlertsEnabled : true,
            // Strict server-side entitlement: never inherit unverified local tier
            subscriptionTier: nextTier,
          };
          setPrefs(syncedPrefs);
          offlineCache.savePrefs(syncedPrefs);

          if (Array.isArray(d.followedMatchIds)) {
            const cleanFollowed = d.followedMatchIds
              .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64)
              .slice(0, 30);
            setFollowedMatchIds(cleanFollowed);
            offlineCache.saveFollowedMatchIds(cleanFollowed);
          }

          const todayIsoNow = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Paris',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());
          if (typeof d.dailyQuotaDate === 'string') {
            cloudQuotaDateRef.current = d.dailyQuotaDate;
          }
          if (d.dailyQuotaDate === todayIsoNow && Array.isArray(d.dailyUnlockedMatchIds)) {
            const cloudIds = d.dailyUnlockedMatchIds
              .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64)
              .slice(0, FREE_DAILY_AI_LIMIT);
            cloudQuotaIdsRef.current = cloudIds;
            const mergedIds = offlineCache.syncDailyUnlockedMatchIds(cloudIds, todayIsoNow);
            const effectiveIds = mergedIds.slice(0, FREE_DAILY_AI_LIMIT);
            setUnlockedMatchIds(effectiveIds);
            setSaasQuota({
              plan: nextTier,
              dailyLimit: nextTier === 'premium' ? null : FREE_DAILY_AI_LIMIT,
              usedToday: effectiveIds.length,
              remainingToday:
                nextTier === 'premium'
                  ? null
                  : Math.max(0, FREE_DAILY_AI_LIMIT - effectiveIds.length),
              resetDateParis: todayIsoNow,
              unlockedMatchIds: effectiveIds,
            });
            setQuotaExceeded(nextTier !== 'premium' && effectiveIds.length >= FREE_DAILY_AI_LIMIT);
          } else if (nextTier === 'premium') {
            setQuotaExceeded(false);
          }
        }
      },
      (err) => {
        if (isOfflineFirestoreError(err)) return;
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch {
          // Non-fatal listener recovery
        }
      },
    );

    const picksQuery = query(
      collection(db, `users/${uid}/picks`),
      where('userId', '==', uid),
      limit(50),
    );
    const unsubPicks = onSnapshot(
      picksQuery,
      (snapshot) => {
        const loaded = snapshot.docs
          .map((docSnap) => {
            const d = docSnap.data();
            const createdAtMs = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
            return {
              createdAtMs,
              item: {
                id: d.id,
                matchId: d.matchId,
                matchTitle: d.matchTitle,
                sport: d.sport,
                market: d.market,
                odds: d.odds,
                stake: d.stake,
                confidence: d.confidence,
                status: d.status,
                createdAtIso: d.createdAt?.toDate
                  ? d.createdAt.toDate().toISOString()
                  : new Date().toISOString(),
              } as SavedPickItem,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
          .map((entry) => entry.item);
        setPicks(loaded);
        offlineCache.savePicks(loaded);
      },
      (err) => {
        if (isOfflineFirestoreError(err)) return;
        try {
          handleFirestoreError(err, OperationType.LIST, `users/${uid}/picks`);
        } catch {
          // Non-fatal listener recovery
        }
      },
    );

    const alertsQuery = query(
      collection(db, `users/${uid}/alerts`),
      where('userId', '==', uid),
      limit(50),
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snapshot) => {
        const map: Record<string, AlertSubscriptionItem> = {};
        snapshot.docs.forEach((docSnap) => {
          const d = docSnap.data();
          map[d.matchId] = {
            matchId: d.matchId,
            matchTitle: d.matchTitle,
            triggers: d.triggers || ['goal', 'momentum'],
            enabled: Boolean(d.enabled),
          };
        });
        setAlertSubs(map);
        offlineCache.saveAlerts(map);
      },
      (err) => {
        if (isOfflineFirestoreError(err)) return;
        try {
          handleFirestoreError(err, OperationType.LIST, `users/${uid}/alerts`);
        } catch {
          // Non-fatal listener recovery
        }
      },
    );

    return () => {
      unsubUser();
      unsubPicks();
      unsubAlerts();
    };
  }, [authReady, user, profileReady]);

  const applyMatchesSnapshot = useCallback(
    (footballOnly: SportsMatch[], nextDate: string, serverTime: string, fingerprint: string) => {
      matchesFingerprintRef.current = fingerprint;
      setMatches(footballOnly);
      if (nextDate) setParisDate(nextDate);
      offlineCache.saveMatches(footballOnly, [], nextDate);
      setLastSync(serverTime || new Date().toISOString());
      setApiError(null);
    },
    [],
  );

  const schedulePendingMatchesFlush = useCallback(() => {
    if (flushMatchesTimerRef.current !== null) {
      window.clearTimeout(flushMatchesTimerRef.current);
      flushMatchesTimerRef.current = null;
    }
    flushMatchesTimerRef.current = window.setTimeout(() => {
      flushMatchesTimerRef.current = null;
      const pending = pendingMatchesRef.current;
      if (!pending) return;
      const recentlyScrolled = Date.now() - lastScrollAtRef.current < 3000;
      if (recentlyScrolled || selectedMatchIdRef.current !== null) {
        schedulePendingMatchesFlush();
        return;
      }
      pendingMatchesRef.current = null;
      applyMatchesSnapshot(
        pending.matches,
        pending.parisDate,
        pending.serverTime,
        pending.fingerprint,
      );
    }, 3100);
  }, [applyMatchesSnapshot]);

  // Track user scroll/touch activity so background polls never trigger scroll jumps
  useEffect(() => {
    const markScrolling = () => {
      lastScrollAtRef.current = Date.now();
    };
    window.addEventListener('scroll', markScrolling, { passive: true });
    window.addEventListener('touchstart', markScrolling, { passive: true });
    window.addEventListener('touchmove', markScrolling, { passive: true });
    window.addEventListener('wheel', markScrolling, { passive: true });
    return () => {
      window.removeEventListener('scroll', markScrolling);
      window.removeEventListener('touchstart', markScrolling);
      window.removeEventListener('touchmove', markScrolling);
      window.removeEventListener('wheel', markScrolling);
      if (flushMatchesTimerRef.current !== null) {
        window.clearTimeout(flushMatchesTimerRef.current);
      }
    };
  }, []);

  // Lock background page scroll cleanly while the match detail modal is open
  useEffect(() => {
    if (!selectedMatchId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [selectedMatchId]);

  // Real-time search-grounded match feed & live goal/status alerts
  const fetchMatches = useCallback(
    async (forceRefresh = false) => {
      if (!isOnline) {
        setMatches((prev) =>
          prev.length > 0 ? prev : INITIAL_MATCHES.filter((m) => m.sport === 'football'),
        );
        setIsMatchesLoading(false);
        return;
      }
      lastFetchAtRef.current = Date.now();
      if (forceRefresh) {
        setIsRefreshingMatches(true);
      } else {
        setIsMatchesLoading((prev) => prev || matchesCountRef.current === 0);
      }

      try {
        const resp = await fetch(forceRefresh ? '/api/matches/refresh' : '/api/matches', {
          method: forceRefresh ? 'POST' : 'GET',
          cache: 'no-store',
        });
        const data = await parseJsonSafe<Partial<MatchesFeedResponse> & { error?: string }>(resp);
        if (!resp.ok) {
          throw new Error(data.error || 'Impossible d’actualiser le calendrier des matchs.');
        }
        if (Array.isArray(data.matches) && data.matches.length > 0) {
          const footballOnly = data.matches.filter((m) => m.sport === 'football');
          const nextDate = data.parisDate || '';
          const serverTime = data.serverTime || new Date().toISOString();

          // Fallback diffing against poll snapshot (deduplicated with real-time WS/SSE stream)
          const prevMap = prevMatchesMapRef.current;
          const prevCount = Object.keys(prevMap).length;
          if (prevCount > 0 && pushEnabledRef.current) {
            let sentCount = 0;
            for (const m of footballOnly) {
              if (sentCount >= 2) break;
              const prev = prevMap[m.id];
              if (!prev) continue;
              const sub = alertSubsRef.current[m.id];
              if (sub && !sub.enabled) continue;
              const isSubscribed = Boolean(sub?.enabled);

              const scoreChanged =
                (m.homeScore > prev.homeScore || m.awayScore > prev.awayScore) &&
                (!isSubscribed || sub.triggers.includes('goal'));
              const kickedOff = prev.status === 'upcoming' && m.status === 'live';
              const finished =
                prev.status === 'live' &&
                m.status === 'finished' &&
                (!isSubscribed || sub.triggers.includes('final_whistle'));

              if (scoreChanged) {
                sentCount += 1;
                void dispatchAlert({
                  dedupId: `evt_${m.id}_goal_${m.homeScore}_${m.awayScore}`,
                  matchId: m.id,
                  title: `⚽ BUT ! ${m.homeShort} ${m.homeScore} – ${m.awayScore} ${m.awayShort}`,
                  body: `${m.league} · ${m.minuteOrTime} — Cliquez pour voir les buteurs et stats.`,
                  category: 'goal',
                });
              } else if (kickedOff) {
                sentCount += 1;
                void dispatchAlert({
                  dedupId: `evt_${m.id}_kickoff`,
                  matchId: m.id,
                  title: `▶ Coup d'envoi · ${m.homeTeam} vs ${m.awayTeam}`,
                  body: `${m.league} démarre en direct maintenant.`,
                  category: 'ai_signal',
                });
              } else if (finished) {
                sentCount += 1;
                void dispatchAlert({
                  dedupId: `evt_${m.id}_final_${m.homeScore}_${m.awayScore}`,
                  matchId: m.id,
                  title: `🏁 Score final · ${m.homeShort} ${m.homeScore} – ${m.awayScore} ${m.awayShort}`,
                  body: `${m.league} · Match terminé.`,
                  category: 'momentum',
                });
              }
            }
          }

          const nextPrevMap: Record<string, SportsMatch> = {};
          for (const m of footballOnly) nextPrevMap[m.id] = m;
          prevMatchesMapRef.current = nextPrevMap;

          const nextFingerprint = buildMatchesFingerprint(footballOnly);
          if (!forceRefresh && nextFingerprint === matchesFingerprintRef.current) {
            return;
          }

          const recentlyScrolled = Date.now() - lastScrollAtRef.current < 3000;
          if (!forceRefresh && (recentlyScrolled || selectedMatchIdRef.current !== null)) {
            pendingMatchesRef.current = {
              matches: footballOnly,
              parisDate: nextDate,
              serverTime,
              fingerprint: nextFingerprint,
            };
            schedulePendingMatchesFlush();
            return;
          }

          pendingMatchesRef.current = null;
          applyMatchesSnapshot(footballOnly, nextDate, serverTime, nextFingerprint);
        }
      } catch (err) {
        if (forceRefresh || matchesCountRef.current === 0) {
          setApiError(
            err instanceof Error
              ? err.message
              : 'Erreur lors de la synchronisation du calendrier sportif.',
          );
        }
      } finally {
        setIsMatchesLoading(false);
        setIsRefreshingMatches(false);
      }
    },
    [isOnline, dispatchAlert, applyMatchesSnapshot, schedulePendingMatchesFlush],
  );

  useEffect(() => {
    fetchMatches(false);
    if (!isOnline) return;
    const pollMs = 25000;
    const interval = window.setInterval(() => fetchMatches(false), pollMs);
    const onVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFetchAtRef.current > 15000
      ) {
        fetchMatches(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchMatches, isOnline]);

  // Sync SaaS quota status from server using verified Firebase Auth ID token
  const refreshSaasQuota = useCallback(async () => {
    if (!isOnline) {
      setSaasQuota((prev) => ({
        ...prev,
        plan: prefs.subscriptionTier === 'premium' ? 'premium' : 'free',
        dailyLimit: prefs.subscriptionTier === 'premium' ? null : FREE_DAILY_AI_LIMIT,
      }));
      return;
    }
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const resp = await fetch('/api/saas/quota', { headers, cache: 'no-store' });
      if (!resp.ok) return;
      const data = await parseJsonSafe<{ quota?: SaasQuotaStatus }>(resp);
      if (data.quota) {
        const q = data.quota;
        const resetDate = q.resetDateParis || getTodayParisIso();
        const syncedIds = offlineCache.syncDailyUnlockedMatchIds(
          q.unlockedMatchIds || [],
          resetDate,
        );
        const mergedUsed = Math.max(q.usedToday, syncedIds.length);
        setUnlockedMatchIds(syncedIds);
        setSaasQuota({
          ...q,
          usedToday: mergedUsed,
          remainingToday:
            q.dailyLimit != null ? Math.max(0, q.dailyLimit - mergedUsed) : null,
          unlockedMatchIds: syncedIds,
        });
        if (q.plan === 'premium') {
          setQuotaExceeded(false);
        } else if (q.dailyLimit != null && mergedUsed >= q.dailyLimit) {
          setQuotaExceeded(true);
        }
        if (syncedIds.length > 0) {
          void persistDailyQuotaToCloud(syncedIds, resetDate);
        }
      }
    } catch {
      // Non-fatal quota refresh
    }
  }, [isOnline, user, prefs.subscriptionTier, getTodayParisIso, persistDailyQuotaToCloud]);

  useEffect(() => {
    void refreshSaasQuota();
  }, [refreshSaasQuota]);

  const handleOpenMatch = useCallback(
    (matchId: string, fallbackMatch?: SportsMatch) => {
      if (fallbackMatch) {
        setExternalSelectedMatch(fallbackMatch);
      }
      if (prefs.subscriptionTier === 'premium') {
        setSelectedMatchId(matchId);
        return;
      }

      const today = getTodayParisIso();
      const serverIds = saasQuota.unlockedMatchIds || [];
      const combined = Array.from(
        new Set([...offlineCache.getDailyUnlockedMatchIds(today), ...unlockedMatchIds, ...serverIds]),
      );

      const alreadyUnlocked = combined.slice(0, FREE_DAILY_AI_LIMIT).includes(matchId);
      const effectiveUsed = Math.max(combined.length, saasQuota.usedToday);

      if (alreadyUnlocked) {
        setSelectedMatchId(matchId);
        return;
      }

      if (effectiveUsed >= FREE_DAILY_AI_LIMIT || quotaExceeded) {
        setQuotaExceeded(true);
        setSelectedMatchId(matchId);
        return;
      }

      // Immediately consume 1 of the 3 daily accesses on click
      const recorded = offlineCache.recordDailyUnlockedMatchId(
        matchId,
        today,
        FREE_DAILY_AI_LIMIT,
      );
      if (!recorded.allowed) {
        setQuotaExceeded(true);
        setSelectedMatchId(matchId);
        return;
      }

      const nextIds = recorded.matchIds;
      setUnlockedMatchIds(nextIds);
      setSaasQuota((prev) => ({
        ...prev,
        usedToday: Math.max(prev.usedToday, nextIds.length),
        remainingToday:
          prev.dailyLimit != null
            ? Math.max(0, prev.dailyLimit - Math.max(prev.usedToday, nextIds.length))
            : null,
        resetDateParis: today,
        unlockedMatchIds: nextIds,
      }));
      if (nextIds.length >= FREE_DAILY_AI_LIMIT) {
        setQuotaExceeded(true);
      }
      void persistDailyQuotaToCloud(nextIds, today);

      setSelectedMatchId(matchId);

      if (isOnline) {
        void (async () => {
          try {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (user) {
              try {
                const token = await user.getIdToken();
                headers.Authorization = `Bearer ${token}`;
              } catch {
                // IP-bound quota fallback
              }
            }
            const resp = await fetch('/api/saas/consume', {
              method: 'POST',
              headers,
              body: JSON.stringify({ matchId }),
            });
            const data = await parseJsonSafe<{ quota?: SaasQuotaStatus; code?: string }>(resp);
            if (data.quota) {
              const synced = offlineCache.syncDailyUnlockedMatchIds(
                data.quota.unlockedMatchIds || [],
                data.quota.resetDateParis || today,
              );
              setUnlockedMatchIds(synced);
              setSaasQuota({
                ...data.quota,
                usedToday: Math.max(data.quota.usedToday, synced.length),
                remainingToday:
                  data.quota.dailyLimit != null
                    ? Math.max(0, data.quota.dailyLimit - Math.max(data.quota.usedToday, synced.length))
                    : null,
                unlockedMatchIds: synced,
              });
              void persistDailyQuotaToCloud(synced, data.quota.resetDateParis || today);
            }
            if (resp.status === 402 || data.code === 'SAAS_QUOTA_EXCEEDED') {
              setQuotaExceeded(true);
            }
          } catch {
            // Non-fatal background sync
          }
        })();
      }
    },
    [
      prefs.subscriptionTier,
      getTodayParisIso,
      saasQuota.unlockedMatchIds,
      saasQuota.usedToday,
      unlockedMatchIds,
      quotaExceeded,
      isOnline,
      user,
      persistDailyQuotaToCloud,
    ],
  );

  const handleSignIn = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        logUserActivity({
          user: cred.user,
          action: 'auth_login',
          label: 'Connexion Google',
          details: `Connexion réussie (${cred.user.email || 'Google'})`,
        });
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Échec de la connexion Google.');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      cloudQuotaDateRef.current = '';
      cloudQuotaIdsRef.current = [];
      offlineCache.clearUserSessionData();
      setPicks([]);
      setAlertSubs({});
      setFollowedMatchIds([]);
      setUnlockedMatchIds([]);
      setQuotaExceeded(false);
      setProfileReady(false);
      setPrefs((prev) => {
        const next: LocalUserPreferences = { ...prev, subscriptionTier: 'free' };
        offlineCache.savePrefs(next);
        return next;
      });
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Erreur lors de la déconnexion.');
    }
  };

  const handleOpenRegistration = () => {
    void handleSignIn();
  };

  const handleVerifySubscription = useCallback(async (): Promise<boolean> => {
    if (!user || !user.emailVerified || !isOnline) {
      setPrefs((prev) => ({ ...prev, subscriptionTier: 'free' }));
      return false;
    }
    try {
      const snap = await getDocFromServer(doc(db, 'users', user.uid));
      const verified = snap.exists() && snap.data()?.subscriptionTier === 'premium';
      setPrefs((prev) => ({
        ...prev,
        subscriptionTier: verified ? 'premium' : 'free',
      }));
      return verified;
    } catch {
      return false;
    }
  }, [user, isOnline]);

  const handleUpdatePrefs = async (patch: Partial<LocalUserPreferences>) => {
    // Strip subscriptionTier from client updates; premium requires verified server payment
    const { subscriptionTier: _ignoredTier, ...safePatch } = patch;
    const cleanLeagues = (safePatch.favoriteLeagues ?? prefs.favoriteLeagues)
      .slice(0, 10)
      .map((l) => String(l).slice(0, 80))
      .filter(Boolean);

    const next: LocalUserPreferences = {
      ...prefs,
      ...safePatch,
      favoriteSports: (safePatch.favoriteSports ?? prefs.favoriteSports).filter(
        (s) => s === 'football',
      ),
      favoriteLeagues: cleanLeagues,
      subscriptionTier: user ? prefs.subscriptionTier : 'free',
    };
    setPrefs(next);
    offlineCache.savePrefs(next);

    if (user && user.emailVerified && profileReady && isOnline) {
      const userPath = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: ((displayName || user.displayName || 'Parieur Apex').trim() || 'Parieur Apex').slice(
            0,
            80,
          ),
          riskProfile: next.riskProfile,
          favoriteSports: next.favoriteSports.slice(0, 4),
          favoriteLeagues: cleanLeagues,
          bankroll: Math.max(1, Math.min(10000000, next.bankroll)),
          pushAlertsEnabled: next.pushAlertsEnabled,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setApiError('Préférences enregistrées localement ; synchronisation cloud en attente.');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, userPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const handleRunDecision = useCallback(
    async (match: SportsMatch) => {
      if (!isOnline) {
        setApiError('Mode hors-ligne actif : reconnexion requise pour lancer un nouveau calcul IA.');
        return;
      }
      setIsEvaluating(true);
      setApiError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          try {
            const token = await user.getIdToken();
            headers.Authorization = `Bearer ${token}`;
          } catch {
            // Proceed with IP-bound free quota
          }
        }
        const resp = await fetch('/api/decisions/evaluate', {
          method: 'POST',
          headers,
          body: JSON.stringify({ match, userProfile: prefs }),
        });
        const data = await parseJsonSafe<{
          evaluation?: DecisionEvaluation;
          quota?: SaasQuotaStatus;
          code?: string;
          error?: string;
        }>(resp);

        if (data.quota) {
          const synced = offlineCache.syncDailyUnlockedMatchIds(
            data.quota.unlockedMatchIds || [],
            data.quota.resetDateParis || getTodayParisIso(),
          );
          setUnlockedMatchIds(synced);
          setSaasQuota({
            ...data.quota,
            usedToday: Math.max(data.quota.usedToday, synced.length),
            remainingToday:
              data.quota.dailyLimit != null
                ? Math.max(0, data.quota.dailyLimit - Math.max(data.quota.usedToday, synced.length))
                : null,
            unlockedMatchIds: synced,
          });
        }

        if (resp.status === 402 || data.code === 'SAAS_QUOTA_EXCEEDED') {
          setQuotaExceeded(true);
          return;
        }

        if (!resp.ok || !data.evaluation) {
          throw new Error(data.error || 'Erreur lors de l’évaluation IA.');
        }

        const today = getTodayParisIso();
        const recorded = offlineCache.recordDailyUnlockedMatchId(
          match.id,
          today,
          FREE_DAILY_AI_LIMIT,
        );
        setUnlockedMatchIds(recorded.matchIds);
        void persistDailyQuotaToCloud(recorded.matchIds, today);
        if (
          prefs.subscriptionTier !== 'premium' &&
          recorded.matchIds.length >= FREE_DAILY_AI_LIMIT
        ) {
          setQuotaExceeded(true);
        } else {
          setQuotaExceeded(false);
        }
        const evalItem = data.evaluation;
        setEvaluations((prev) => ({ ...prev, [evalItem.matchId]: evalItem }));
        offlineCache.saveEvaluation(evalItem);
        logUserActivity({
          user,
          action: 'ai_decision',
          label: `${match.homeShort} vs ${match.awayShort} · ${evalItem.recommendedMarketLabel}`,
          matchId: match.id,
          details: `Confiance ${Math.round(evalItem.confidenceNormalized)}% · Mise ${evalItem.kellyStakePct}%`,
        });
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Impossible de joindre le moteur IA.');
      } finally {
        setIsEvaluating(false);
      }
    },
    [isOnline, prefs, user, getTodayParisIso, persistDailyQuotaToCloud],
  );

  const handleRunDeepAnalysis = useCallback(
    async (match: SportsMatch) => {
      if (!isOnline) {
        setApiError('Mode hors-ligne actif : impossible de générer une nouvelle analyse.');
        return;
      }
      setIsAnalyzing(true);
      setApiError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (user) {
          try {
            const token = await user.getIdToken();
            headers.Authorization = `Bearer ${token}`;
          } catch {
            // Proceed as free unauthenticated quota
          }
        }
        const resp = await fetch('/api/predictions/analyze', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            match,
            userProfile: prefs,
          }),
        });
        const data = await parseJsonSafe<{
          analysis?: DeepAnalysisResult;
          quota?: SaasQuotaStatus;
          code?: string;
          error?: string;
        }>(resp);

        if (data.quota) {
          const synced = offlineCache.syncDailyUnlockedMatchIds(
            data.quota.unlockedMatchIds || [],
            data.quota.resetDateParis || getTodayParisIso(),
          );
          setUnlockedMatchIds(synced);
          setSaasQuota({
            ...data.quota,
            usedToday: Math.max(data.quota.usedToday, synced.length),
            remainingToday:
              data.quota.dailyLimit != null
                ? Math.max(0, data.quota.dailyLimit - Math.max(data.quota.usedToday, synced.length))
                : null,
            unlockedMatchIds: synced,
          });
        }

        if (resp.status === 402 || data.code === 'SAAS_QUOTA_EXCEEDED') {
          setQuotaExceeded(true);
          return;
        }

        if (!resp.ok || !data.analysis) {
          throw new Error(data.error || 'Erreur lors de l’analyse tactique.');
        }

        const today = getTodayParisIso();
        const recorded = offlineCache.recordDailyUnlockedMatchId(
          match.id,
          today,
          FREE_DAILY_AI_LIMIT,
        );
        setUnlockedMatchIds(recorded.matchIds);
        void persistDailyQuotaToCloud(recorded.matchIds, today);
        if (
          prefs.subscriptionTier !== 'premium' &&
          recorded.matchIds.length >= FREE_DAILY_AI_LIMIT
        ) {
          setQuotaExceeded(true);
        } else {
          setQuotaExceeded(false);
        }
        const analysisItem = data.analysis;
        setAnalyses((prev) => ({ ...prev, [analysisItem.matchId]: analysisItem }));
        offlineCache.saveAnalysis(analysisItem);
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Erreur d’analyse IA.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [isOnline, prefs, user, getTodayParisIso, persistDailyQuotaToCloud],
  );

  const handleSavePick = async (
    match: SportsMatch,
    market: string,
    odds: number,
    stake: number,
    confidence: number,
  ) => {
    const safeMatchId = sanitizeFirestoreId(match.id, 64);
    const pickId = sanitizeFirestoreId(`pick_${safeMatchId}_${Date.now()}`, 96);
    const titleRaw = `${match.homeTeam} vs ${match.awayTeam}`.trim();
    const safeTitle = (titleRaw.length >= 3 ? titleRaw : 'Match Football').slice(0, 120);
    const safeMarket = (market.trim().length >= 2 ? market.trim() : '1X2').slice(0, 80);

    const newPick: SavedPickItem = {
      id: pickId,
      matchId: safeMatchId,
      matchTitle: safeTitle,
      sport: match.sport,
      market: safeMarket,
      odds: Math.max(1.01, Math.min(500, Number(odds.toFixed(2)))),
      stake: Math.max(1, Math.min(1000000, Math.round(stake))),
      confidence: Math.max(0, Math.min(100, Math.round(confidence))),
      status: 'pending',
      createdAtIso: new Date().toISOString(),
    };

    const nextLocal = [newPick, ...picks];
    setPicks(nextLocal);
    offlineCache.savePicks(nextLocal);
    logUserActivity({
      user,
      action: 'save_pick',
      label: `${safeTitle} · ${safeMarket}`,
      matchId: safeMatchId,
      details: `Cote ${newPick.odds.toFixed(2)} · Mise ${newPick.stake} € · Confiance ${newPick.confidence}%`,
    });

    if (user && user.emailVerified && profileReady && isOnline) {
      const pickPath = `users/${user.uid}/picks/${pickId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'picks', pickId), {
          id: pickId,
          userId: user.uid,
          matchId: safeMatchId,
          matchTitle: newPick.matchTitle,
          sport: newPick.sport,
          market: newPick.market,
          odds: newPick.odds,
          stake: newPick.stake,
          confidence: newPick.confidence,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setApiError('Pronostic enregistré localement ; synchronisation cloud différée.');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.CREATE, pickPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const handleSettlePick = async (pickId: string, status: 'won' | 'lost') => {
    const next = picks.map((p) => (p.id === pickId ? { ...p, status } : p));
    setPicks(next);
    offlineCache.savePicks(next);

    if (user && user.emailVerified && profileReady && isOnline) {
      const safePickId = sanitizeFirestoreId(pickId, 96);
      const pickPath = `users/${user.uid}/picks/${safePickId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'picks', safePickId), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, pickPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const autoSettledPickIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (matches.length === 0 || picks.length === 0) return;
    for (const pick of picks) {
      if (pick.status !== 'pending' || autoSettledPickIdsRef.current.has(pick.id)) continue;
      const linked = matches.find((m) => m.id === pick.matchId);
      if (!linked || linked.status !== 'finished') continue;
      const outcome = evaluatePickOutcome(pick.market, linked);
      if (outcome) {
        autoSettledPickIdsRef.current.add(pick.id);
        void handleSettlePick(pick.id, outcome);
      }
    }
  }, [matches, picks]);

  const handleDeletePick = async (pickId: string) => {
    const next = picks.filter((p) => p.id !== pickId);
    setPicks(next);
    offlineCache.savePicks(next);

    if (user && user.emailVerified && profileReady && isOnline) {
      const safePickId = sanitizeFirestoreId(pickId, 96);
      const pickPath = `users/${user.uid}/picks/${safePickId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'picks', safePickId));
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.DELETE, pickPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const handleToggleAlert = async (match: SportsMatch) => {
    const existing = alertSubs[match.id];
    const nextEnabled = !existing?.enabled;
    const rawTriggers = existing?.triggers?.length
      ? existing.triggers
      : (['goal', 'momentum'] as ('goal' | 'momentum' | 'odds_shift' | 'final_whistle')[]);
    const triggers = rawTriggers.filter((tr) => VALID_ALERT_TRIGGERS.has(tr)).slice(0, 6);
    if (triggers.length === 0) triggers.push('goal');

    const titleRaw = `${match.homeTeam} vs ${match.awayTeam}`.trim();
    const safeTitle = (titleRaw.length >= 3 ? titleRaw : 'Match Football').slice(0, 120);

    const updatedItem: AlertSubscriptionItem = {
      matchId: match.id,
      matchTitle: safeTitle,
      triggers,
      enabled: nextEnabled,
    };

    const nextMap = { ...alertSubs, [match.id]: updatedItem };
    setAlertSubs(nextMap);
    offlineCache.saveAlerts(nextMap);
    logUserActivity({
      user,
      action: 'toggle_alert',
      label: `${nextEnabled ? 'Alerte activée' : 'Alerte désactivée'} · ${match.homeShort} vs ${match.awayShort}`,
      matchId: match.id,
      details: `Déclencheurs : ${triggers.join(', ')}`,
    });

    if (nextEnabled) {
      await requestPushPermission();
      await dispatchAlert({
        matchId: match.id,
        title: `Alerte activée · ${match.homeShort} vs ${match.awayShort}`,
        body: `Suivi en direct activé (${triggers.join(', ')}).`,
        category: 'ai_signal',
      });
    }

    if (user && user.emailVerified && profileReady && isOnline) {
      const safeAlertId = sanitizeFirestoreId(match.id, 64);
      const alertPath = `users/${user.uid}/alerts/${safeAlertId}`;
      try {
        const ref = doc(db, 'users', user.uid, 'alerts', safeAlertId);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            triggers,
            enabled: nextEnabled,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            matchId: safeAlertId,
            userId: user.uid,
            matchTitle: safeTitle,
            triggers,
            enabled: nextEnabled,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.WRITE, alertPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const handleToggleFollowMatch = useCallback(
    (match: SportsMatch) => {
      const prev = followedMatchIdsRef.current;
      const exists = prev.includes(match.id);
      const next = (exists ? prev.filter((id) => id !== match.id) : [match.id, ...prev]).slice(0, 30);
      setFollowedMatchIds(next);
      offlineCache.saveFollowedMatchIds(next);
      if (user && user.emailVerified && profileReady && isOnline) {
        void updateDoc(doc(db, 'users', user.uid), {
          followedMatchIds: next,
          updatedAt: serverTimestamp(),
        }).catch(() => {
          // Non-fatal cloud follow sync
        });
      }
    },
    [user, profileReady, isOnline],
  );

  const handleUpdateAlertTrigger = async (
    match: SportsMatch,
    trigger: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle',
  ) => {
    const current = alertSubs[match.id];
    if (!current) return;
    const has = current.triggers.includes(trigger);
    if (has && current.triggers.length === 1) return;
    const nextTriggers = (
      has ? current.triggers.filter((tr) => tr !== trigger) : [...current.triggers, trigger]
    ).filter((tr) => VALID_ALERT_TRIGGERS.has(tr));

    const updatedItem: AlertSubscriptionItem = { ...current, triggers: nextTriggers };
    const nextMap = { ...alertSubs, [match.id]: updatedItem };
    setAlertSubs(nextMap);
    offlineCache.saveAlerts(nextMap);

    if (user && user.emailVerified && profileReady && isOnline) {
      const safeAlertId = sanitizeFirestoreId(match.id, 64);
      const alertPath = `users/${user.uid}/alerts/${safeAlertId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'alerts', safeAlertId), {
          triggers: nextTriggers,
          enabled: updatedItem.enabled,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.UPDATE, alertPath);
          } catch {
            // Non-fatal UI surface
          }
        }
      }
    }
  };

  const handleSendTestAlert = async (match: SportsMatch) => {
    if (permission === 'default') {
      void requestPushPermission();
    }
    await dispatchAlert({
      matchId: match.id,
      title: `⚽ Alerte Direct · ${match.homeShort} ${match.homeScore}-${match.awayScore} ${match.awayShort}`,
      body: `${match.league} · Pression offensive (${match.stats.possessionHome}% poss. · xG ${match.stats.xgHome}).`,
      category: 'goal',
    });
  };

  const handleEnableAllLiveAlerts = useCallback(async () => {
    const liveOnes = matches.filter((m) => m.status === 'live');
    if (liveOnes.length === 0) return;
    if (permission === 'default') {
      void requestPushPermission();
    }
    const nextMap = { ...alertSubs };
    for (const m of liveOnes) {
      nextMap[m.id] = {
        matchId: m.id,
        matchTitle: `${m.homeTeam} vs ${m.awayTeam}`.slice(0, 120),
        triggers: ['goal', 'momentum', 'final_whistle'],
        enabled: true,
      };
    }
    setAlertSubs(nextMap);
    offlineCache.saveAlerts(nextMap);
    await dispatchAlert({
      matchId: liveOnes[0].id,
      title: `Alertes live activées (${liveOnes.length} matchs)`,
      body: 'Vous recevrez instantanément chaque but, carton et fin de match.',
      category: 'ai_signal',
    });
  }, [matches, alertSubs, permission, requestPushPermission, dispatchAlert]);

  // Upcoming football matches only
  const upcomingMatchesList = useMemo(
    () => matches.filter((m) => m.sport === 'football' && m.status === 'upcoming'),
    [matches],
  );

  const { todayIso, tomorrowIso, todayCount, tomorrowCount } = useMemo(() => {
    const baseToday =
      parisDate && /^\d{4}-\d{2}-\d{2}$/.test(parisDate)
        ? parisDate
        : new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Paris',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date());
    const [y, m, d] = baseToday.split('-').map(Number);
    const tomorrowUtc = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + 1));
    const baseTomorrow = tomorrowUtc.toISOString().slice(0, 10);
    return {
      todayIso: baseToday,
      tomorrowIso: baseTomorrow,
      todayCount: upcomingMatchesList.filter((item) => item.matchDate === baseToday).length,
      tomorrowCount: upcomingMatchesList.filter((item) => item.matchDate === baseTomorrow).length,
    };
  }, [parisDate, upcomingMatchesList]);

  const filteredMatches = useMemo(() => {
    const getFavScore = (m: SportsMatch) =>
      (prefs.favoriteLeagues.includes(m.league) ? 2 : 0) +
      (prefs.favoriteSports.includes(m.sport) ? 1 : 0);

    const targetDateIso = dateFilter === 'today' ? todayIso : tomorrowIso;

    const list = upcomingMatchesList.filter((m) => {
      if (m.matchDate !== targetDateIso) return false;
      const safety = computeMatchSafetyProfile(m);
      if (tierFilter === 'priority_safe') {
        return safety.priorityTier === 'priority_safe';
      }
      return safety.priorityTier !== 'priority_safe';
    });

    if (tierFilter === 'priority_safe') {
      return [...list].sort((a, b) => {
        const safeA = computeMatchSafetyProfile(a).safetyScore + getFavScore(a) * 2;
        const safeB = computeMatchSafetyProfile(b).safetyScore + getFavScore(b) * 2;
        if (safeB !== safeA) return safeB - safeA;
        const rankA = rankings[a.id]?.personalizationScore ?? -1;
        const rankB = rankings[b.id]?.personalizationScore ?? -1;
        if (rankA !== rankB) return rankB - rankA;
        return a.minuteOrTime.localeCompare(b.minuteOrTime);
      });
    }

    return [...list].sort((a, b) => {
      const scoreA =
        (isMajorLeagueName(a.league) ? 18 : 0) +
        (a.stats.xgHome + a.stats.xgAway) * 5 +
        (a.trendingScore ?? 0) * 0.05 +
        computeMatchSafetyProfile(a).safetyScore * 0.5 +
        getFavScore(a) * 2;
      const scoreB =
        (isMajorLeagueName(b.league) ? 18 : 0) +
        (b.stats.xgHome + b.stats.xgAway) * 5 +
        (b.trendingScore ?? 0) * 0.05 +
        computeMatchSafetyProfile(b).safetyScore * 0.5 +
        getFavScore(b) * 2;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.minuteOrTime.localeCompare(b.minuteOrTime);
    });
  }, [
    upcomingMatchesList,
    tierFilter,
    dateFilter,
    todayIso,
    tomorrowIso,
    rankings,
    prefs.favoriteLeagues,
    prefs.favoriteSports,
  ]);

  const featuredMatch = useMemo(() => {
    const footballList = matches.filter((m) => m.sport === 'football');
    const liveSorted = [...footballList]
      .filter((m) => m.status === 'live')
      .sort(
        (a, b) =>
          computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore,
      );
    if (liveSorted[0]) return liveSorted[0];
    const upcomingSorted = [...footballList]
      .filter((m) => m.status !== 'finished')
      .sort(
        (a, b) =>
          computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore ||
          (b.trendingScore ?? 0) - (a.trendingScore ?? 0),
      );
    return upcomingSorted[0] || footballList[0];
  }, [matches]);

  // Live-only football matches strictly matching saved configuration
  const liveTickerMatches = useMemo(() => {
    const liveOnly = matches.filter((m) => m.sport === 'football' && m.status === 'live');
    const configured = liveOnly.filter((m) => {
      if (prefs.favoriteLeagues.length > 0 && !prefs.favoriteLeagues.includes(m.league)) {
        return false;
      }
      return true;
    });
    return [...configured].sort(
      (a, b) =>
        computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore ||
        (b.trendingScore ?? 0) - (a.trendingScore ?? 0),
    );
  }, [matches, prefs.favoriteLeagues]);
  const liveTickerIsLive = liveTickerMatches.length > 0;

  const selectedMatch = useMemo(
    () =>
      matches.find((m) => m.id === selectedMatchId) ||
      (externalSelectedMatch?.id === selectedMatchId ? externalSelectedMatch : null),
    [matches, selectedMatchId, externalSelectedMatch],
  );

  const isMarketMovementsLocked =
    prefs.subscriptionTier !== 'premium' &&
    (quotaExceeded ||
      unlockedMatchIds.length >= FREE_DAILY_AI_LIMIT ||
      (saasQuota.dailyLimit != null && saasQuota.usedToday >= saasQuota.dailyLimit));

  const renderMatchCard = (match: SportsMatch) => {
    const evalItem = evaluations[match.id];
    const rankItem = rankings[match.id];
    const safety = computeMatchSafetyProfile(match);
    const alertActive = alertSubs[match.id]?.enabled;
    const isFavoriteLeague = prefs.favoriteLeagues.includes(match.league);
    const isFavoriteSport = prefs.favoriteSports.includes(match.sport);
    const isFavorite = isFavoriteLeague || isFavoriteSport;

    const isCardQuotaLocked =
      prefs.subscriptionTier !== 'premium' &&
      (quotaExceeded || unlockedMatchIds.length >= FREE_DAILY_AI_LIMIT) &&
      !unlockedMatchIds.slice(0, FREE_DAILY_AI_LIMIT).includes(match.id);

    return (
      <article
        key={match.id}
        role="button"
        tabIndex={0}
        onClick={() => handleOpenMatch(match.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenMatch(match.id);
          }
        }}
        className={`bg-[#131a26] border rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-emerald-500/50 hover:bg-[#161f2d] transition-colors min-w-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/50 ${
          safety.priorityTier === 'priority_safe' ? 'border-emerald-500/35' : 'border-white/10'
        }`}
      >
        <div className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
              {match.status === 'live' && (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                    <Radio className="w-3 h-3" />
                    {t.liveBadge}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {safety.priorityTier === 'priority_safe' && (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Priorité Sûre
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.isTrending && (
                <>
                  <span className="inline-flex items-center gap-1 text-amber-300 font-semibold shrink-0">
                    <Flame className="w-3 h-3 text-amber-400" />
                    {t.trendingBadge}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {isFavorite && (
                <>
                  <span className="inline-flex items-center gap-1 text-amber-300 font-semibold shrink-0">
                    <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.status === 'finished' && (
                <>
                  <span className="text-slate-300 font-semibold shrink-0">{t.finishedBadge}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.category === 'friendly' && (
                <>
                  <span className="text-sky-300 font-semibold shrink-0">{t.friendlyBadge}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.category === 'international' && (
                <>
                  <span className="text-amber-300 font-semibold shrink-0">Intl.</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="truncate min-w-0">{match.league}</span>
              <span aria-hidden="true" className="shrink-0">·</span>
              <span className="shrink-0">{match.matchDateLabel}</span>
            </div>

            <span
              className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 inline-flex items-center gap-1 ${
                safety.priorityTier === 'priority_safe'
                  ? 'text-emerald-400'
                  : 'text-slate-300'
              }`}
            >
              {rankItem
                ? `Match ${rankItem.fitNormalized}%`
                : `Sûreté ${safety.safetyScore}%`}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-base font-semibold text-white truncate">{match.homeTeam}</div>
              <div className="text-base font-semibold text-slate-300 truncate">{match.awayTeam}</div>
            </div>

            {match.status === 'live' || match.status === 'finished' ? (
              <div className="text-right shrink-0 space-y-1">
                <div className="font-display text-3xl font-bold text-white tabular-nums leading-none space-y-1">
                  <div>{match.homeScore}</div>
                  <div className="text-slate-400">{match.awayScore}</div>
                </div>
                <div className="font-mono text-[11px] text-slate-400">{match.minuteOrTime}</div>
              </div>
            ) : (
              <div className="font-mono text-xs text-slate-300 text-right shrink-0">
                <div>{match.minuteOrTime}</div>
                <div className="text-[11px] text-slate-500">{t.parisTime}</div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10 text-xs">
            <div>
              <div className="text-[11px] text-slate-400">xG</div>
              <div className="font-mono font-semibold text-slate-200 tabular-nums">
                {match.stats.xgHome} – {match.stats.xgAway}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Possession</div>
              <div className="font-mono font-semibold text-slate-200 tabular-nums">
                {match.stats.possessionHome}% – {match.stats.possessionAway}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Fiabilité IA</div>
              <div className="font-mono font-semibold text-emerald-400 tabular-nums">
                {evalItem
                  ? `${Math.round(evalItem.confidenceNormalized)}%`
                  : `${safety.safetyScore}%`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div className="px-2.5 py-2 rounded-xl bg-[#0b0f17] border border-white/5 flex justify-between">
              <span className="text-slate-400">1</span>
              <span className="font-semibold text-white">{match.odds.home.toFixed(2)}</span>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-[#0b0f17] border border-white/5 flex justify-between">
              <span className="text-slate-400">{match.odds.draw ? 'X' : 'O/U'}</span>
              <span className="font-semibold text-white">
                {match.odds.draw ? match.odds.draw.toFixed(2) : match.odds.overOdds.toFixed(2)}
              </span>
            </div>
            <div className="px-2.5 py-2 rounded-xl bg-[#0b0f17] border border-white/5 flex justify-between">
              <span className="text-slate-400">2</span>
              <span className="font-semibold text-white">{match.odds.away.toFixed(2)}</span>
            </div>
          </div>

          {prefs.subscriptionTier === 'premium' && (
            <div className="text-xs text-emerald-300 font-medium truncate">
              {evalItem
                ? `IA : ${evalItem.recommendedMarketLabel} · Mise ${evalItem.kellyStakePct}%`
                : safety.priorityTier === 'priority_safe'
                  ? `Option Sûre : ${safety.safeMarketLabel} (~${safety.doubleChanceProb}%)`
                  : `Analyse Tactique : xG ${(match.stats.xgHome + match.stats.xgAway).toFixed(2)} · ${safety.safeMarketLabel}`}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenMatch(match.id);
            }}
            className={`flex-1 min-h-[44px] px-3.5 py-2 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 ${
              isCardQuotaLocked
                ? 'bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {isCardQuotaLocked && <Lock className="w-3.5 h-3.5 shrink-0" />}
            <span>{isCardQuotaLocked ? 'Verrouillé · Pro Élite' : t.statsAndAi}</span>
            {!isCardQuotaLocked && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleAlert(match);
            }}
            aria-label={`Activer alerte pour ${match.homeTeam} vs ${match.awayTeam}`}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors ${
              alertActive
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Bell className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  };

  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#0b0f17] text-slate-100 flex flex-col no-scroll-anchor">
      {showSplash && (
        <StartupSplash
          subtitle={t.splashSubtitle}
          developedBy={t.developedByTogettech}
          onFinish={handleSplashFinish}
        />
      )}
      {/* Desktop Top Bar (Strict 3-Zone Contract) */}
      <header className="hidden md:block sticky top-0 z-30 bg-[#0b0f17]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('pronostics')}
            className="inline-flex items-center gap-2.5 font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <img
              src={APEX_LOGO_DATA_URL}
              alt="Logo ApexProno"
              decoding="sync"
              fetchPriority="high"
              className="w-9 h-9 rounded-xl object-cover border border-white/10 shrink-0"
            />
            <span>
              Apex<span className="text-emerald-400">Prono</span>
            </span>
          </button>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('pronostics')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'pronostics'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.navPredictions}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analyses')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'analyses'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.navPremium}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('alertes')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'alertes'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.navAlerts} {unreadCount > 0 ? `(${unreadCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profil')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'profil'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.navOffline}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`whitespace-nowrap shrink-0 transition-colors inline-flex items-center gap-1.5 ${
                  activeTab === 'admin'
                    ? 'text-emerald-400 underline underline-offset-8'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Admin</span>
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label={t.languageLabel}
              className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#131a26] border border-white/10 shrink-0"
            >
              <Globe className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5 shrink-0" />
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleChangeLanguage(opt.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    language === opt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.short}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => (user ? setActiveTab('profil') : handleSignIn())}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
            >
              {user ? displayName.split(' ')[0] || t.navProfile : t.navSignIn}
            </button>
          </div>
        </div>
      </header>

      {/* Compact Mobile Top Bar with iOS Safe-Area Top */}
      <header className="md:hidden sticky top-0 z-30 pt-safe bg-[#0b0f17]/95 backdrop-blur-md border-b border-white/10">
        <div className="h-12 px-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('pronostics')}
            className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <img
              src={APEX_LOGO_DATA_URL}
              alt="Logo ApexProno"
              decoding="sync"
              fetchPriority="high"
              className="w-7 h-7 rounded-lg object-cover border border-white/10 shrink-0"
            />
            <span>
              Apex<span className="text-emerald-400">Prono</span>
            </span>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label={t.languageLabel}
              className="inline-flex items-center p-0.5 rounded-lg bg-[#131a26] border border-white/10 shrink-0"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleChangeLanguage(opt.id)}
                  className={`min-h-[30px] px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    language === opt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.short}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab(isOnline ? 'alertes' : 'profil')}
              className="min-h-[44px] px-1.5 flex items-center gap-1 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
            >
              {!isOnline ? (
                <>
                  <WifiOff className="w-4 h-4 text-amber-400" />
                  <span className="text-amber-300">{t.offlineLabel}</span>
                </>
              ) : (
                <>
                  <Bell className="w-4 h-4 text-emerald-400" />
                  <span className="font-mono tabular-nums">{unreadCount}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 pt-4 sm:pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-5 min-w-0 no-scroll-anchor">
        {needRefresh && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-200">
            <div className="flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{t.updateAvailable}</span>
            </div>
            <button
              type="button"
              disabled={isUpdating}
              onClick={checkAndForceUpdate}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold whitespace-nowrap shrink-0 hover:bg-emerald-400 transition-colors"
            >
              {isUpdating ? t.updating : t.updateNow}
            </button>
          </div>
        )}

        {!isOnline && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2.5">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{t.offlineBanner}</span>
            </div>
            {manualOfflineMode && (
              <button
                type="button"
                onClick={() => setManualOfflineMode(false)}
                className="underline font-semibold text-amber-300 whitespace-nowrap shrink-0"
              >
                {t.restoreNetwork}
              </button>
            )}
          </div>
        )}

        {apiError && !selectedMatch && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => setApiError(null)}
              className="underline text-rose-300 shrink-0"
            >
              ×
            </button>
          </div>
        )}

        {activeTab === 'pronostics' && (
          <div className="space-y-6">
            <div className="space-y-4">
              {featuredMatch ? (
                <section
                  role="button"
                  tabIndex={0}
                  onClick={() => handleOpenMatch(featuredMatch.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenMatch(featuredMatch.id);
                    }
                  }}
                  className="relative rounded-3xl overflow-hidden border border-white/10 hover:border-emerald-500/40 bg-[#131a26] h-[268px] sm:h-[292px] flex flex-col justify-end cursor-pointer transition-colors text-left"
                >
                  {!heroImgError ? (
                    <img
                      src="/src/assets/images/hero_stadium_night_1796682501846.jpg"
                      alt="Stade européen illuminé en nocturne"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-emerald-950/60 via-[#131a26] to-[#0b0f17]" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f17] via-[#0b0f17]/75 to-transparent" />

                  <div className="relative p-5 sm:p-7 space-y-3 sm:space-y-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                      {featuredMatch.status === 'live' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                          <Radio className="w-3.5 h-3.5" />
                          {t.liveBadge}
                        </span>
                      ) : featuredMatch.status === 'finished' ? (
                        <span className="inline-flex items-center gap-1 text-slate-200 font-semibold">
                          {t.finishedBadge} · {featuredMatch.matchDateLabel}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                          <Calendar className="w-3.5 h-3.5" />
                          {featuredMatch.matchDateLabel}
                        </span>
                      )}
                      {featuredMatch.isTrending && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                            <Flame className="w-3.5 h-3.5 text-amber-400" />
                            {t.trendingBadge}
                          </span>
                        </>
                      )}
                      {featuredMatch.category === 'friendly' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-300 font-semibold">{t.friendlyBadge}</span>
                        </>
                      )}
                      {featuredMatch.category === 'international' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300 font-semibold">{t.internationalBadge}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{featuredMatch.league}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{featuredMatch.minuteOrTime}</span>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <h1
                          className="font-display text-3xl sm:text-5xl font-bold text-white tracking-tight line-clamp-2"
                          style={{ textWrap: 'balance' }}
                        >
                          {featuredMatch.status === 'upcoming'
                            ? `${featuredMatch.homeTeam} vs ${featuredMatch.awayTeam}`
                            : `${featuredMatch.homeTeam} ${featuredMatch.homeScore} – ${featuredMatch.awayScore} ${featuredMatch.awayTeam}`}
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-xl line-clamp-2">
                          {featuredMatch.tacticalContext}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenMatch(featuredMatch.id);
                          }}
                          className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm flex items-center gap-2 hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>{t.statsAndAi}</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="rounded-3xl border border-white/10 bg-[#131a26] h-[268px] sm:h-[292px] p-6 sm:p-8 flex flex-col justify-center gap-3 animate-pulse">
                  <div className="text-xs font-semibold text-emerald-400">{t.syncingCalendar}</div>
                  <div className="h-9 w-3/4 rounded-xl bg-white/5" />
                  <div className="h-4 w-2/3 rounded-lg bg-white/5" />
                </section>
              )}

              {/* Image 4: Frameless Live Matches Row Only (matching saved configuration) */}
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-semibold text-white min-w-0 truncate">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        liveTickerIsLive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                      }`}
                    />
                    <span className="truncate">
                      {`${t.liveTickerTitle} (${liveTickerMatches.length})`}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {liveTickerIsLive ? t.scrollHintLabel : '25 s'}
                  </span>
                </div>

                {liveTickerMatches.length === 0 ? (
                  <div className="min-h-[64px] flex items-center text-xs text-slate-400 py-1">
                    {t.liveTickerEmptyConfigured}
                  </div>
                ) : (
                  <div className="w-full max-w-full min-w-0 min-h-[64px] flex flex-nowrap items-stretch gap-2.5 overflow-x-auto no-scrollbar touch-pan-x pb-0.5">
                    {liveTickerMatches.map((lm) => (
                      <button
                        key={lm.id}
                        type="button"
                        onClick={() => handleOpenMatch(lm.id)}
                        className="shrink-0 min-w-[172px] max-w-[205px] p-3 rounded-xl bg-[#131a26] border border-white/10 hover:border-emerald-400/60 transition-colors text-left flex flex-col justify-between gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="font-semibold truncate text-emerald-400">
                            {`● ${lm.minuteOrTime}`}
                          </span>
                          <span className="text-slate-500 truncate max-w-[90px]">{lm.league}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
                          <span className="truncate">
                            {lm.homeShort} – {lm.awayShort}
                          </span>
                          <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                            {`${lm.homeScore}-${lm.awayScore}`}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Calendrier (Aujourd’hui & Demain) & Priorité Analyses */}
            <div className="space-y-3">
              {/* Section 2: Uniquement Aujourd'hui et Demain */}
              <div className="w-full max-w-full min-w-0 grid grid-cols-2 gap-1.5 p-1 bg-[#131a26] border border-white/10 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDateFilter('today')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                    dateFilter === 'today'
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t.todayLabel} ({todayCount})
                </button>
                <button
                  type="button"
                  onClick={() => setDateFilter('tomorrow')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                    dateFilter === 'tomorrow'
                      ? 'bg-emerald-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {t.tomorrowLabel} ({tomorrowCount})
                </button>
              </div>

              {/* Section 3: Priorité Gains Sûrs, Fortes Analyses & Mouvements de Cotes */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="w-full sm:w-auto max-w-full min-w-0 grid grid-cols-2 sm:inline-grid gap-1.5 p-1 bg-[#131a26] border border-white/10 rounded-xl">
                  {TIER_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTierFilter(f.id)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate ${
                        tierFilter === f.id
                          ? 'bg-emerald-500 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowMarketMovements(true)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                    isMarketMovementsLocked
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                      : 'bg-[#131a26] border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15'
                  }`}
                >
                  {isMarketMovementsLocked ? (
                    <Lock className="w-4 h-4 shrink-0" />
                  ) : (
                    <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span>Mouvements de Cotes · Top 5</span>
                </button>
              </div>
            </div>

            {isMatchesLoading && matches.length === 0 ? (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="bg-[#131a26] border border-white/10 rounded-2xl p-5 space-y-4 animate-pulse"
                  >
                    <div className="h-4 w-2/3 rounded bg-white/5" />
                    <div className="h-12 w-full rounded bg-white/5" />
                    <div className="h-10 w-full rounded bg-white/5" />
                  </div>
                ))}
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="bg-[#131a26] border border-white/10 rounded-2xl p-6 sm:p-8 text-center space-y-3">
                <ShieldCheck className="w-7 h-7 text-emerald-400 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">{t.emptyTitle}</h3>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">{t.emptyFilterDesc}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setTierFilter(tierFilter === 'priority_safe' ? 'high_prob' : 'priority_safe')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 transition-colors inline-flex items-center gap-1.5"
                  >
                    <span>
                      {tierFilter === 'priority_safe' ? 'Voir Fortes Analyses' : 'Voir Priorité Gains Sûrs'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateFilter(dateFilter === 'today' ? 'tomorrow' : 'today')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-xs font-semibold hover:bg-white/10 transition-colors"
                  >
                    {dateFilter === 'today' ? `${t.tomorrowLabel} (${tomorrowCount})` : `${t.todayLabel} (${todayCount})`}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 no-scroll-anchor">
                {filteredMatches.map((match) => renderMatchCard(match))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'analyses' && (
          <PremiumExpertView
            matches={matches}
            prefs={prefs}
            saasQuota={saasQuota}
            quotaExceeded={quotaExceeded}
            isAuthenticated={Boolean(user)}
            isOnline={isOnline}
            onSignIn={handleSignIn}
            onVerifySubscription={handleVerifySubscription}
            onSelectMatch={(m) => handleOpenMatch(m.id)}
          />
        )}

        {activeTab === 'alertes' && (
          <AlertsCenterView
            matches={matches}
            alertSubs={alertSubs}
            notifications={notifications}
            permission={permission}
            pushAlertsEnabled={prefs.pushAlertsEnabled}
            onToggleGlobalPush={(enabled) => handleUpdatePrefs({ pushAlertsEnabled: enabled })}
            onRequestPermission={requestPushPermission}
            onToggleMatchAlert={handleToggleAlert}
            onEnableAllLiveAlerts={handleEnableAllLiveAlerts}
            onUpdateTrigger={handleUpdateAlertTrigger}
            onSendTestAlert={handleSendTestAlert}
            onMarkAllRead={markAllRead}
            onSelectMatch={(m) => handleOpenMatch(m.id)}
          />
        )}

        {activeTab === 'profil' && (
          <ProfileAndOfflineView
            user={user}
            authReady={authReady}
            prefs={prefs}
            saasQuota={saasQuota}
            picks={picks}
            matches={matches}
            isOnline={isOnline}
            manualOfflineMode={manualOfflineMode}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onSettlePick={handleSettlePick}
            onDeletePick={handleDeletePick}
            onToggleManualOffline={setManualOfflineMode}
            onOpenPremium={() => setActiveTab('analyses')}
          />
        )}
        {activeTab === 'admin' && isAdmin && (
          <AdminDashboardView
            currentUser={user}
            isAdmin={isAdmin}
            isOnline={isOnline}
          />
        )}

        <footer className="pt-6 pb-2 border-t border-white/10 text-center space-y-1">
          <p className="text-[11px] text-slate-400 italic leading-relaxed max-w-3xl mx-auto">
            {t.footerGamblingNotice}
          </p>
        </footer>
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navigation principale mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0b0f17]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className={`grid ${isAdmin ? 'grid-cols-5' : 'grid-cols-4'} items-center h-15`}>
          {(
            [
              { key: 'pronostics', label: t.mobilePronos, icon: Activity },
              { key: 'analyses', label: t.mobilePremium, icon: Crown },
              { key: 'alertes', label: t.mobileAlerts, icon: Bell },
              { key: 'profil', label: t.mobileProfile, icon: UserIcon },
              ...(isAdmin ? [{ key: 'admin', label: 'Admin', icon: Shield }] : []),
            ] as { key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Live In-App Toast Banner */}
      {latestToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 md:top-20 left-3 right-3 sm:left-auto sm:right-5 sm:w-96 z-50 rounded-2xl bg-[#131a26]/95 backdrop-blur-md border border-emerald-500/50 p-3.5 shadow-2xl flex items-start justify-between gap-3"
        >
          <button
            type="button"
            onClick={() => {
              if (latestToast.matchId) handleOpenMatch(latestToast.matchId);
              dismissToast();
            }}
            className="flex items-start gap-2.5 text-left min-w-0 flex-1"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-white truncate">{latestToast.title}</div>
              <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                {latestToast.body}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Fermer la notification"
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Match Detail Bottom Sheet / Modal */}
      <MatchDetailSheet
        match={selectedMatch}
        onClose={() => {
          setSelectedMatchId(null);
          setExternalSelectedMatch(null);
          setApiError(null);
        }}
        evaluation={selectedMatch ? evaluations[selectedMatch.id] : undefined}
        analysis={selectedMatch ? analyses[selectedMatch.id] : undefined}
        ranking={selectedMatch ? rankings[selectedMatch.id] : undefined}
        prefs={prefs}
        saasQuota={saasQuota}
        unlockedMatchIds={unlockedMatchIds}
        quotaExceeded={quotaExceeded}
        language={language}
        isOnline={isOnline}
        isEvaluating={isEvaluating}
        isAnalyzing={isAnalyzing}
        apiError={apiError}
        alertSub={selectedMatch ? alertSubs[selectedMatch.id] : undefined}
        isFollowingMatch={selectedMatch ? followedMatchIds.includes(selectedMatch.id) : false}
        onToggleFollowMatch={handleToggleFollowMatch}
        onRunDecision={handleRunDecision}
        onRunDeepAnalysis={handleRunDeepAnalysis}
        onSavePick={handleSavePick}
        onToggleAlert={handleToggleAlert}
        onOpenPremium={() => {
          setSelectedMatchId(null);
          setExternalSelectedMatch(null);
          setActiveTab('analyses');
        }}
      />

      <MarketMovementsModal
        isOpen={showMarketMovements}
        onClose={() => setShowMarketMovements(false)}
        isPremium={prefs.subscriptionTier === 'premium'}
        isQuotaExhausted={isMarketMovementsLocked}
        saasQuota={saasQuota}
        unlockedMatchIds={unlockedMatchIds}
        isOnline={isOnline}
        onSelectMatch={(m) => handleOpenMatch(m.id, m)}
        onOpenPremium={() => setActiveTab('analyses')}
      />
    </div>
  );
}
