import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { signInWithPopup, signOut, onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
  BookmarkCheck,
  Calendar,
  ChevronRight,
  Cpu,
  Crown,
  ExternalLink,
  Eye,
  Flame,
  Globe,
  MessageSquare,
  Radio,
  RefreshCw,
  Sparkles,
  Star,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  INITIAL_MATCHES,
  type AppLanguage,
  type DeepAnalysisResult,
  type DecisionEvaluation,
  type GroundingSource,
  type MatchCategory,
  type MatchesFeedResponse,
  type SportId,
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
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { MatchDetailSheet } from './components/MatchDetailSheet';
import { PremiumExpertView } from './components/PremiumExpertView';
import { AlertsCenterView } from './components/AlertsCenterView';
import { ProfileAndOfflineView } from './components/ProfileAndOfflineView';
import { ChatRoomView } from './components/ChatRoomView';
import { StartupSplash } from './components/StartupSplash';

type TabKey = 'pronostics' | 'chat' | 'analyses' | 'alertes' | 'profil';

const SPORT_FILTERS: { id: 'all' | SportId; label: string }[] = [
  { id: 'all', label: 'Tous' },
  { id: 'football', label: 'Football' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'rugby', label: 'Rugby' },
];

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('pronostics');
  const [language, setLanguage] = useState<AppLanguage>(() => offlineCache.getLanguage());
  const t = UI_TRANSLATIONS[language];
  const [sportFilter, setSportFilter] = useState<'all' | SportId>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MatchCategory>('all');
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'trending' | 'live' | 'upcoming' | 'finished' | 'favorites'
  >('all');

  const [matches, setMatches] = useState<SportsMatch[]>(() => offlineCache.getMatches());
  const [matchesSources, setMatchesSources] = useState<GroundingSource[]>(() =>
    offlineCache.getSources(),
  );
  const [parisDate, setParisDate] = useState<string>(() => offlineCache.getParisDate());
  const [isMatchesLoading, setIsMatchesLoading] = useState<boolean>(
    () => offlineCache.getMatches().length === 0,
  );
  const [isRefreshingMatches, setIsRefreshingMatches] = useState(false);

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [shareMatchToChat, setShareMatchToChat] = useState<SportsMatch | null>(null);

  const [evaluations, setEvaluations] = useState<Record<string, DecisionEvaluation>>(() =>
    offlineCache.getEvaluations(),
  );
  const [analyses, setAnalyses] = useState<Record<string, DeepAnalysisResult>>(() =>
    offlineCache.getAnalyses(),
  );
  const [rankings, setRankings] = useState<
    Record<string, { personalizationScore: number; fitNormalized: number }>
  >(() => offlineCache.getRankings());

  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRanking, setIsRanking] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [heroImgError, setHeroImgError] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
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
    requestPushPermission,
    dispatchAlert,
    markAllRead,
  } = usePushAlerts(prefs.pushAlertsEnabled);

  // Firebase Auth listener & automatic profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setProfileReady(false);
        return;
      }

      const userPath = `users/${currentUser.uid}`;
      try {
        const userRef = doc(db, 'users', currentUser.uid);
        const snap = await getDoc(userRef);

        if (!snap.exists()) {
          const localPrefs = offlineCache.getPrefs();
          const chosenName = (currentUser.displayName || 'Parieur Apex').slice(0, 80);

          await setDoc(userRef, {
            uid: currentUser.uid,
            displayName: chosenName,
            email: (currentUser.email || 'utilisateur@apexprono.app').slice(0, 160),
            riskProfile: localPrefs.riskProfile,
            favoriteSports: (localPrefs.favoriteSports || []).slice(0, 4),
            favoriteLeagues: (localPrefs.favoriteLeagues || []).slice(0, 10),
            bankroll: Math.max(1, Math.min(10000000, localPrefs.bankroll)),
            pushAlertsEnabled: localPrefs.pushAlertsEnabled,
            subscriptionTier: localPrefs.subscriptionTier,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setDisplayName(chosenName);
        } else if (!Array.isArray(snap.data().favoriteLeagues)) {
          await updateDoc(userRef, {
            favoriteLeagues: offlineCache.getPrefs().favoriteLeagues.slice(0, 10),
            updatedAt: serverTimestamp(),
          });
        }
        setProfileReady(true);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, userPath);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time listeners (strictly gated on authReady && user && profileReady)
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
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
          const syncedPrefs: LocalUserPreferences = {
            riskProfile: d.riskProfile || DEFAULT_PREFS.riskProfile,
            favoriteSports: Array.isArray(d.favoriteSports)
              ? d.favoriteSports
              : DEFAULT_PREFS.favoriteSports,
            favoriteLeagues: Array.isArray(d.favoriteLeagues)
              ? d.favoriteLeagues
              : DEFAULT_PREFS.favoriteLeagues,
            bankroll: typeof d.bankroll === 'number' ? d.bankroll : DEFAULT_PREFS.bankroll,
            pushAlertsEnabled:
              typeof d.pushAlertsEnabled === 'boolean' ? d.pushAlertsEnabled : true,
            subscriptionTier: d.subscriptionTier === 'premium' ? 'premium' : 'free',
          };
          setPrefs(syncedPrefs);
          offlineCache.savePrefs(syncedPrefs);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );

    const picksQuery = query(
      collection(db, `users/${uid}/picks`),
      where('userId', '==', uid),
      limit(50),
    );
    const unsubPicks = onSnapshot(
      picksQuery,
      (snapshot) => {
        const loaded: SavedPickItem[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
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
          };
        });
        setPicks(loaded);
        offlineCache.savePicks(loaded);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/picks`),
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
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/alerts`),
    );

    return () => {
      unsubUser();
      unsubPicks();
      unsubAlerts();
    };
  }, [authReady, user, profileReady]);

  // Real-time search-grounded match feed & calendar sync
  const fetchMatches = useCallback(
    async (forceRefresh = false) => {
      if (!isOnline) {
        setMatches((prev) => (prev.length > 0 ? prev : INITIAL_MATCHES));
        setIsMatchesLoading(false);
        return;
      }
      if (forceRefresh) {
        setIsRefreshingMatches(true);
      } else {
        setIsMatchesLoading((prev) => prev || matches.length === 0);
      }

      try {
        const resp = await fetch(forceRefresh ? '/api/matches/refresh' : '/api/matches', {
          method: forceRefresh ? 'POST' : 'GET',
          cache: 'no-store',
        });
        const data = (await resp.json()) as Partial<MatchesFeedResponse> & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || 'Impossible d’actualiser le calendrier des matchs.');
        }
        if (Array.isArray(data.matches) && data.matches.length > 0) {
          const sources = Array.isArray(data.sources) ? data.sources : [];
          const nextDate = data.parisDate || '';
          setMatches(data.matches);
          setMatchesSources(sources);
          if (nextDate) setParisDate(nextDate);
          offlineCache.saveMatches(data.matches, sources, nextDate);
          setLastSync(data.serverTime || new Date().toISOString());
          setApiError(null);
        }
      } catch (err) {
        setApiError(
          err instanceof Error
            ? err.message
            : 'Erreur lors de la synchronisation du calendrier sportif.',
        );
      } finally {
        setIsMatchesLoading(false);
        setIsRefreshingMatches(false);
      }
    },
    [isOnline, matches.length],
  );

  useEffect(() => {
    fetchMatches(false);
    if (!isOnline) return;
    const pollMs = statusFilter === 'live' || followedMatchIds.length > 0 ? 8000 : 10000;
    const interval = setInterval(() => fetchMatches(false), pollMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchMatches(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchMatches, isOnline, statusFilter, followedMatchIds.length]);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Échec de la connexion Google.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleOpenRegistration = () => {
    void handleSignIn();
  };

  const handleUpdatePrefs = async (patch: Partial<LocalUserPreferences>) => {
    const next: LocalUserPreferences = { ...prefs, ...patch };
    setPrefs(next);
    offlineCache.savePrefs(next);

    if (user && isOnline) {
      const userPath = `users/${user.uid}`;
      try {
        const isOnlyTier = Object.keys(patch).length === 1 && 'subscriptionTier' in patch;
        if (isOnlyTier) {
          await updateDoc(doc(db, 'users', user.uid), {
            subscriptionTier: next.subscriptionTier,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(doc(db, 'users', user.uid), {
            displayName: (displayName || user.displayName || 'Parieur Apex').slice(0, 80),
            riskProfile: next.riskProfile,
            favoriteSports: next.favoriteSports.slice(0, 4),
            favoriteLeagues: next.favoriteLeagues.slice(0, 10),
            bankroll: Math.max(1, Math.min(10000000, next.bankroll)),
            pushAlertsEnabled: next.pushAlertsEnabled,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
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
        const resp = await fetch('/api/decisions/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ match, userProfile: prefs }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Erreur lors de l’évaluation IA.');
        }
        const evalItem = data.evaluation as DecisionEvaluation;
        setEvaluations((prev) => ({ ...prev, [evalItem.matchId]: evalItem }));
        offlineCache.saveEvaluation(evalItem);
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Impossible de joindre le moteur IA.');
      } finally {
        setIsEvaluating(false);
      }
    },
    [isOnline, prefs],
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
        const resp = await fetch('/api/predictions/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            match,
            userProfile: prefs,
            isPremium: prefs.subscriptionTier === 'premium',
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Erreur lors de l’analyse tactique.');
        }
        const analysisItem = data.analysis as DeepAnalysisResult;
        setAnalyses((prev) => ({ ...prev, [analysisItem.matchId]: analysisItem }));
        offlineCache.saveAnalysis(analysisItem);
      } catch (err) {
        setApiError(err instanceof Error ? err.message : 'Erreur d’analyse IA.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [isOnline, prefs],
  );

  const handleRankMatches = async () => {
    if (!isOnline) {
      setApiError('Mode hors-ligne actif : classement IA indisponible sans réseau.');
      return;
    }
    setIsRanking(true);
    setApiError(null);
    try {
      const resp = await fetch('/api/decisions/rank-matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matches, userProfile: prefs }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Erreur lors du classement personnalisé.');
      }
      setRankings(data.rankings);
      offlineCache.saveRankings(data.rankings);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Erreur lors du tri IA.');
    } finally {
      setIsRanking(false);
    }
  };

  const handleSavePick = async (
    match: SportsMatch,
    market: string,
    odds: number,
    stake: number,
    confidence: number,
  ) => {
    const pickId = `pick_${match.id}_${Date.now()}`;
    const newPick: SavedPickItem = {
      id: pickId,
      matchId: match.id,
      matchTitle: `${match.homeTeam} vs ${match.awayTeam}`.slice(0, 120),
      sport: match.sport,
      market: market.slice(0, 80),
      odds: Number(odds.toFixed(2)),
      stake: Math.max(1, Math.round(stake)),
      confidence: Math.max(0, Math.min(100, Math.round(confidence))),
      status: 'pending',
      createdAtIso: new Date().toISOString(),
    };

    const nextLocal = [newPick, ...picks];
    setPicks(nextLocal);
    offlineCache.savePicks(nextLocal);

    if (user && isOnline) {
      const pickPath = `users/${user.uid}/picks/${pickId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'picks', pickId), {
          id: pickId,
          userId: user.uid,
          matchId: match.id,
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
        handleFirestoreError(err, OperationType.CREATE, pickPath);
      }
    }
  };

  const handleSettlePick = async (pickId: string, status: 'won' | 'lost') => {
    const next = picks.map((p) => (p.id === pickId ? { ...p, status } : p));
    setPicks(next);
    offlineCache.savePicks(next);

    if (user && isOnline) {
      const pickPath = `users/${user.uid}/picks/${pickId}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'picks', pickId), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, pickPath);
      }
    }
  };

  const handleDeletePick = async (pickId: string) => {
    const next = picks.filter((p) => p.id !== pickId);
    setPicks(next);
    offlineCache.savePicks(next);

    if (user && isOnline) {
      const pickPath = `users/${user.uid}/picks/${pickId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'picks', pickId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, pickPath);
      }
    }
  };

  const handleToggleAlert = async (match: SportsMatch) => {
    const existing = alertSubs[match.id];
    const nextEnabled = !existing?.enabled;
    const triggers = existing?.triggers?.length
      ? existing.triggers
      : (['goal', 'momentum'] as ('goal' | 'momentum' | 'odds_shift' | 'final_whistle')[]);

    const updatedItem: AlertSubscriptionItem = {
      matchId: match.id,
      matchTitle: `${match.homeTeam} vs ${match.awayTeam}`.slice(0, 120),
      triggers,
      enabled: nextEnabled,
    };

    const nextMap = { ...alertSubs, [match.id]: updatedItem };
    setAlertSubs(nextMap);
    offlineCache.saveAlerts(nextMap);

    if (nextEnabled) {
      await requestPushPermission();
      await dispatchAlert({
        matchId: match.id,
        title: `Alerte activée · ${match.homeShort} vs ${match.awayShort}`,
        body: `Suivi en direct activé (${triggers.join(', ')}).`,
        category: 'ai_signal',
      });
    }

    if (user && isOnline) {
      const alertPath = `users/${user.uid}/alerts/${match.id}`;
      try {
        const ref = doc(db, 'users', user.uid, 'alerts', match.id);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            triggers,
            enabled: nextEnabled,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            matchId: match.id,
            userId: user.uid,
            matchTitle: updatedItem.matchTitle,
            triggers,
            enabled: nextEnabled,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, alertPath);
      }
    }
  };

  const handleToggleFollowMatch = useCallback((match: SportsMatch) => {
    setFollowedMatchIds((prev) => {
      const exists = prev.includes(match.id);
      const next = exists ? prev.filter((id) => id !== match.id) : [match.id, ...prev];
      offlineCache.saveFollowedMatchIds(next);
      return next;
    });
  }, []);

  const handleUpdateAlertTrigger = async (
    match: SportsMatch,
    trigger: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle',
  ) => {
    const current = alertSubs[match.id];
    if (!current) return;
    const has = current.triggers.includes(trigger);
    if (has && current.triggers.length === 1) return;
    const nextTriggers = has
      ? current.triggers.filter((t) => t !== trigger)
      : [...current.triggers, trigger];

    const updatedItem: AlertSubscriptionItem = { ...current, triggers: nextTriggers };
    const nextMap = { ...alertSubs, [match.id]: updatedItem };
    setAlertSubs(nextMap);
    offlineCache.saveAlerts(nextMap);

    if (user && isOnline) {
      const alertPath = `users/${user.uid}/alerts/${match.id}`;
      try {
        await updateDoc(doc(db, 'users', user.uid, 'alerts', match.id), {
          triggers: nextTriggers,
          enabled: updatedItem.enabled,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, alertPath);
      }
    }
  };

  const handleSendTestAlert = async (match: SportsMatch) => {
    if (permission === 'default') {
      await requestPushPermission();
    }
    await dispatchAlert({
      matchId: match.id,
      title: `Alerte Direct · ${match.homeTeam} ${match.homeScore}-${match.awayScore} ${match.awayTeam}`,
      body: `Pression offensive en hausse (${match.stats.possessionHome}% possession · xG ${match.stats.xgHome}).`,
      category: 'goal',
    });
  };

  const calendarDates = useMemo(() => {
    const map = new Map<string, { date: string; label: string; count: number }>();
    for (const m of matches) {
      if (!m.matchDate) continue;
      const existing = map.get(m.matchDate);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(m.matchDate, {
          date: m.matchDate,
          label: m.matchDateLabel || m.matchDate,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [matches]);

  const availableLeagues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of matches) {
      if (sportFilter !== 'all' && m.sport !== sportFilter) continue;
      if (categoryFilter !== 'all' && (m.category || 'club') !== categoryFilter) continue;
      counts.set(m.league, (counts.get(m.league) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [matches, sportFilter, categoryFilter]);

  const filteredMatches = useMemo(() => {
    const getFavScore = (m: SportsMatch) =>
      (prefs.favoriteLeagues.includes(m.league) ? 2 : 0) +
      (prefs.favoriteSports.includes(m.sport) ? 1 : 0);

    const statusOrder: Record<SportsMatch['status'], number> = {
      live: 0,
      upcoming: 1,
      finished: 2,
    };

    const list = matches.filter((m) => {
      if (sportFilter !== 'all' && m.sport !== sportFilter) return false;
      if (categoryFilter !== 'all' && (m.category || 'club') !== categoryFilter) return false;
      if (leagueFilter !== 'all' && m.league !== leagueFilter) return false;
      if (dateFilter !== 'all' && m.matchDate !== dateFilter) return false;
      if (statusFilter === 'trending') {
        return Boolean(m.isTrending || (m.trendingScore ?? 0) >= 65);
      }
      if (statusFilter === 'favorites') {
        return prefs.favoriteLeagues.includes(m.league) || prefs.favoriteSports.includes(m.sport);
      }
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.status !== b.status) return statusOrder[a.status] - statusOrder[b.status];
      const rankA = rankings[a.id]?.personalizationScore ?? -1;
      const rankB = rankings[b.id]?.personalizationScore ?? -1;
      if (rankA !== rankB) return rankB - rankA;
      const trendDiff = (b.trendingScore ?? 0) - (a.trendingScore ?? 0);
      if (trendDiff !== 0) return trendDiff;
      const favDiff = getFavScore(b) - getFavScore(a);
      if (favDiff !== 0) return favDiff;
      if (a.status === 'finished' && b.status === 'finished') {
        const finDateCmp = b.matchDate.localeCompare(a.matchDate);
        if (finDateCmp !== 0) return finDateCmp;
      }
      const dateCmp = a.matchDate.localeCompare(b.matchDate);
      if (dateCmp !== 0) return dateCmp;
      return a.minuteOrTime.localeCompare(b.minuteOrTime);
    });
  }, [
    matches,
    sportFilter,
    categoryFilter,
    leagueFilter,
    dateFilter,
    statusFilter,
    rankings,
    prefs.favoriteLeagues,
    prefs.favoriteSports,
  ]);

  const featuredMatch = useMemo(() => {
    const live = matches.find((m) => m.status === 'live');
    if (live) return live;
    const upcomingSorted = [...matches]
      .filter((m) => m.status !== 'finished')
      .sort((a, b) => (b.trendingScore ?? 0) - (a.trendingScore ?? 0));
    return upcomingSorted[0] || matches[0];
  }, [matches]);

  const liveMatchCount = useMemo(
    () => matches.filter((m) => m.status === 'live').length,
    [matches],
  );

  const imminentTodayMatches = useMemo(() => {
    const base = matches.filter((m) => {
      if (m.status !== 'upcoming') return false;
      if (sportFilter !== 'all' && m.sport !== sportFilter) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (leagueFilter !== 'all' && m.league !== leagueFilter) return false;
      return true;
    });
    const todayOnly = parisDate ? base.filter((m) => m.matchDate === parisDate) : base;
    const pool = todayOnly.length > 0 ? todayOnly : base;
    return [...pool]
      .sort((a, b) => {
        const dateCmp = a.matchDate.localeCompare(b.matchDate);
        if (dateCmp !== 0) return dateCmp;
        const timeCmp = a.minuteOrTime.localeCompare(b.minuteOrTime);
        if (timeCmp !== 0) return timeCmp;
        return (b.trendingScore ?? 0) - (a.trendingScore ?? 0);
      })
      .slice(0, 9);
  }, [matches, parisDate, sportFilter, categoryFilter, leagueFilter]);

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) || null,
    [matches, selectedMatchId],
  );

  const followedMatches = useMemo(
    () =>
      followedMatchIds
        .map((id) => matches.find((m) => m.id === id))
        .filter((m): m is SportsMatch => Boolean(m)),
    [followedMatchIds, matches],
  );

  const renderMatchCard = (match: SportsMatch) => {
    const evalItem = evaluations[match.id];
    const rankItem = rankings[match.id];
    const alertActive = alertSubs[match.id]?.enabled;
    const isFollowed = followedMatchIds.includes(match.id);
    const isFavoriteLeague = prefs.favoriteLeagues.includes(match.league);
    const isFavoriteSport = prefs.favoriteSports.includes(match.sport);
    const isFavorite = isFavoriteLeague || isFavoriteSport;

    return (
      <article
        key={match.id}
        className="bg-[#131a26] border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-emerald-500/40 transition-colors min-w-0"
      >
        <div className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              {match.status === 'live' && (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                    <Radio className="w-3 h-3" />
                    {t.liveBadge}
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
              <span className="truncate">{match.league}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate shrink-0">{match.matchDateLabel}</span>
            </div>

            {rankItem && (
              <span className="font-mono text-[11px] text-emerald-400 font-semibold tabular-nums shrink-0">
                Match {rankItem.fitNormalized}%
              </span>
            )}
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
              <div className="text-[11px] text-slate-400">
                {match.sport === 'football' ? 'xG' : 'Proj.'}
              </div>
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
              <div className="text-[11px] text-slate-400">Prob. IA</div>
              <div className="font-mono font-semibold text-emerald-400 tabular-nums">
                {evalItem
                  ? `${Math.round(evalItem.confidenceNormalized)}%`
                  : `${match.aiBaselineWinProb.home}%`}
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

          {evalItem && (
            <div className="text-xs text-emerald-300 font-medium truncate">
              IA : {evalItem.recommendedMarketLabel} · Mise {evalItem.kellyStakePct}%
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => setSelectedMatchId(match.id)}
            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 transition-colors"
          >
            {t.statsAndAi}
          </button>
          <button
            type="button"
            onClick={() => handleToggleFollowMatch(match)}
            aria-label={`${isFollowed ? t.followingMatch : t.followMatch} · ${match.homeTeam} vs ${match.awayTeam}`}
            className={`min-h-[44px] min-w-[44px] px-2.5 flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition-colors shrink-0 ${
              isFollowed
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
            }`}
          >
            {isFollowed ? <BookmarkCheck className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setShareMatchToChat(match);
              setActiveTab('chat');
            }}
            aria-label={`Partager ${match.homeTeam} vs ${match.awayTeam} dans le chat`}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleToggleAlert(match)}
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
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[#0b0f17] text-slate-100 flex flex-col">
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
            className="font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            ApexProno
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
              onClick={() => setActiveTab('chat')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'chat'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.navChat}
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
          <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            ApexProno
          </span>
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
      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 pt-4 sm:pt-5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-10 space-y-5 min-w-0">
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
            <div className="grid lg:grid-cols-12 gap-6 items-stretch">
              {featuredMatch ? (
                <section className="lg:col-span-8 relative rounded-3xl overflow-hidden border border-white/10 bg-[#131a26] min-h-[270px] flex flex-col justify-end">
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

                  <div className="relative p-5 sm:p-7 space-y-4">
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
                      <div>
                        <h1
                          className="font-display text-3xl sm:text-5xl font-bold text-white tracking-tight"
                          style={{ textWrap: 'balance' }}
                        >
                          {featuredMatch.status === 'upcoming'
                            ? `${featuredMatch.homeTeam} vs ${featuredMatch.awayTeam}`
                            : `${featuredMatch.homeTeam} ${featuredMatch.homeScore} – ${featuredMatch.awayScore} ${featuredMatch.awayTeam}`}
                        </h1>
                        <p className="text-xs sm:text-sm text-slate-300 mt-1.5 max-w-xl">
                          {featuredMatch.tacticalContext}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleFollowMatch(featuredMatch)}
                          className={`min-h-[48px] px-4 py-2.5 rounded-xl border font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                            followedMatchIds.includes(featuredMatch.id)
                              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                              : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                          }`}
                        >
                          {followedMatchIds.includes(featuredMatch.id) ? (
                            <BookmarkCheck className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Eye className="w-4 h-4 text-emerald-400" />
                          )}
                          <span>
                            {followedMatchIds.includes(featuredMatch.id)
                              ? t.followingMatch
                              : t.followMatch}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedMatchId(featuredMatch.id)}
                          className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm flex items-center gap-2 hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
                        >
                          <span>{t.seeAiAnalysis}</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="lg:col-span-8 rounded-3xl border border-white/10 bg-[#131a26] min-h-[270px] p-6 sm:p-8 flex flex-col justify-center gap-3 animate-pulse">
                  <div className="text-xs font-semibold text-emerald-400">{t.syncingCalendar}</div>
                  <div className="h-9 w-3/4 rounded-xl bg-white/5" />
                  <div className="h-4 w-2/3 rounded-lg bg-white/5" />
                </section>
              )}

              <aside className="lg:col-span-4 bg-[#131a26] border border-white/10 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-2xl font-bold text-white">
                      {t.adaptiveAlgorithmTitle}
                    </h2>
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Gemini Decision 1 ·{' '}
                    <strong className="text-white">{prefs.riskProfile}</strong> ·{' '}
                    <strong className="font-mono text-emerald-400 tabular-nums">
                      {prefs.bankroll} €
                    </strong>
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 py-3 border-y border-white/10">
                  <div>
                    <div className="text-[11px] text-slate-400">{t.liveMatchesStat}</div>
                    <div className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
                      {matches.filter((m) => m.status === 'live').length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t.trackedPicksStat}</div>
                    <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-0.5">
                      {picks.length}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isRanking || !isOnline || matches.length === 0}
                    onClick={handleRankMatches}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-2 hover:bg-white/10 disabled:opacity-50 transition-colors"
                  >
                    <Cpu className="w-4 h-4 text-emerald-400" />
                    <span>{isRanking ? t.rankingInProgress : t.rankForProfile}</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!isOnline || isRefreshingMatches}
                      onClick={() => fetchMatches(true)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isRefreshingMatches ? 'animate-spin' : ''}`}
                      />
                      <span>{isRefreshingMatches ? t.refreshingShort : t.refreshShort}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('profil')}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs text-amber-300 hover:text-amber-200 hover:bg-white/5 flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          prefs.favoriteSports.length + prefs.favoriteLeagues.length > 0
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-400'
                        }`}
                      />
                      <span>
                        {t.favoritesCount} (
                        {prefs.favoriteSports.length + prefs.favoriteLeagues.length})
                      </span>
                    </button>
                  </div>
                </div>
              </aside>
            </div>

            {/* Calendrier & Filtres */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-semibold text-white">{t.calendarTitle}</span>
                  {parisDate && (
                    <span className="text-slate-400 font-mono tabular-nums">· {parisDate}</span>
                  )}
                  {lastSync && (
                    <span className="text-slate-400">
                      · {t.updatedAt}{' '}
                      <span className="font-mono text-slate-200 tabular-nums">
                        {new Date(lastSync).toLocaleTimeString(
                          language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR',
                          {
                            hour: '2-digit',
                            minute: '2-digit',
                          },
                        )}
                      </span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!isOnline || isRefreshingMatches}
                  onClick={() => fetchMatches(true)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#131a26] border border-white/10 text-xs font-medium text-emerald-300 hover:bg-white/5 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingMatches ? 'animate-spin' : ''}`} />
                  <span>{isRefreshingMatches ? t.refreshingCalendar : t.refreshCalendar}</span>
                </button>
              </div>

              {calendarDates.length > 0 && (
                <div className="w-full max-w-full min-w-0 flex items-center gap-1.5 p-1 bg-[#131a26] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setDateFilter('all')}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      dateFilter === 'all'
                        ? 'bg-emerald-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t.allCalendar} ({matches.length})
                  </button>
                  {calendarDates.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      onClick={() => setDateFilter(d.date)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        dateFilter === d.date
                          ? 'bg-white/15 text-white font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {d.label} ({d.count})
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                <div className="w-full sm:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-[#131a26] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                  {SPORT_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSportFilter(f.id);
                        setLeagueFilter('all');
                      }}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        sportFilter === f.id
                          ? 'bg-emerald-500 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.id === 'all' ? t.sportAll : f.label}
                    </button>
                  ))}
                </div>

                <div className="w-full sm:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-[#131a26] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'all', label: t.statusAll },
                      { id: 'trending', label: t.statusTrending },
                      {
                        id: 'live',
                        label: liveMatchCount > 0 ? `${t.statusLive} (${liveMatchCount})` : t.statusLive,
                      },
                      { id: 'upcoming', label: t.statusUpcoming },
                      { id: 'finished', label: t.statusFinished },
                      { id: 'favorites', label: t.statusFavorites },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(st.id);
                        if (st.id === 'live') fetchMatches(true);
                      }}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                        statusFilter === st.id
                          ? 'bg-white/15 text-white font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {st.id === 'live' && <Radio className="w-3.5 h-3.5 text-emerald-400" />}
                      {st.id === 'trending' && <Flame className="w-3.5 h-3.5 text-amber-400" />}
                      {st.id === 'favorites' && <Star className="w-3.5 h-3.5 text-amber-400" />}
                      <span>{st.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Catégories & Championnats */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                <div className="w-full sm:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-[#131a26] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'all', label: t.catAll },
                      { id: 'club', label: t.catClubs },
                      { id: 'international', label: t.catInternational },
                      { id: 'friendly', label: t.catFriendly },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(cat.id);
                        setLeagueFilter('all');
                      }}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        categoryFilter === cat.id
                          ? 'bg-white/15 text-white font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label={t.allLeagues}
                  value={leagueFilter}
                  onChange={(e) => setLeagueFilter(e.target.value)}
                  className="w-full sm:w-auto min-h-[42px] px-3.5 py-2 rounded-xl bg-[#131a26] border border-white/10 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 sm:min-w-[230px]"
                >
                  <option value="all">
                    {t.allLeagues} ({availableLeagues.length})
                  </option>
                  {availableLeagues.map((lg) => (
                    <option key={lg.name} value={lg.name}>
                      {lg.name} ({lg.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {followedMatches.length > 0 && (
              <div className="bg-[#131a26] border border-emerald-500/25 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-emerald-300">
                    <Eye className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      {t.followedMatchesTitle} ({followedMatches.length})
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">{t.autoRefreshLive}</span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {followedMatches.map((fm) => (
                    <button
                      key={fm.id}
                      type="button"
                      onClick={() => setSelectedMatchId(fm.id)}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0b0f17] border border-white/10 hover:border-emerald-500/40 flex items-center gap-3 text-left shrink-0 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white whitespace-nowrap">
                          {fm.homeShort} vs {fm.awayShort}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {fm.status === 'live'
                            ? `${fm.homeScore}-${fm.awayScore} · ${fm.minuteOrTime}`
                            : `${fm.matchDateLabel} · ${fm.minuteOrTime}`}
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}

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
            ) : filteredMatches.length === 0 && statusFilter === 'live' && imminentTodayMatches.length > 0 ? (
              <div className="space-y-4">
                <div className="bg-[#131a26] border border-emerald-500/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <Radio className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-white">
                        {t.liveUpcomingQueueTitle}
                      </div>
                      <div className="text-[11px] text-slate-400">{t.liveWindowStatus}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isOnline || isRefreshingMatches}
                    onClick={() => fetchMatches(true)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshingMatches ? 'animate-spin' : ''}`}
                    />
                    <span>{isRefreshingMatches ? t.refreshingShort : t.refreshShort}</span>
                  </button>
                </div>

                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {imminentTodayMatches.map((match) => renderMatchCard(match))}
                </div>
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="bg-[#131a26] border border-white/10 rounded-2xl p-6 sm:p-8 text-center space-y-3">
                {statusFilter === 'live' ? (
                  <Radio className="w-7 h-7 text-emerald-400 mx-auto" />
                ) : (
                  <Flame className="w-7 h-7 text-amber-400 mx-auto" />
                )}
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">{t.emptyTitle}</h3>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    {statusFilter === 'live' ? t.emptyLiveDesc : t.emptyFilterDesc}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSportFilter('all');
                      setCategoryFilter('all');
                      setLeagueFilter('all');
                      setDateFilter('all');
                      setStatusFilter('trending');
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold hover:bg-amber-500/25 transition-colors inline-flex items-center gap-1.5"
                  >
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t.showTrendingBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSportFilter('all');
                      setCategoryFilter('all');
                      setLeagueFilter('all');
                      setDateFilter('all');
                      setStatusFilter('all');
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-xs font-semibold hover:bg-white/10 transition-colors"
                  >
                    {t.showAllCalendarBtn}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredMatches.map((match) => renderMatchCard(match))}
              </div>
            )}

            {matchesSources.length > 0 && (
              <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
                <span className="font-semibold text-slate-300">{t.sourcesLabel}</span>
                {matchesSources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 underline underline-offset-2 truncate max-w-[240px]"
                  >
                    <span className="truncate">{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'chat' && (
          <ChatRoomView
            user={user}
            authReady={authReady}
            profileReady={profileReady}
            displayName={displayName}
            prefs={prefs}
            matches={matches}
            evaluations={evaluations}
            isOnline={isOnline}
            preselectedMatchToShare={shareMatchToChat}
            onClearPreselectedShare={() => setShareMatchToChat(null)}
            onOpenRegistration={handleOpenRegistration}
            onCopyPick={(m, market, odds, confidence) => {
              const stakeEur = Math.max(5, Math.round(0.02 * prefs.bankroll));
              handleSavePick(m, market, odds, stakeEur, confidence);
            }}
            onSelectMatch={(m) => setSelectedMatchId(m.id)}
          />
        )}

        {activeTab === 'analyses' && (
          <PremiumExpertView
            matches={matches}
            prefs={prefs}
            onToggleSubscription={(tier) => handleUpdatePrefs({ subscriptionTier: tier })}
            onSelectMatch={(m) => setSelectedMatchId(m.id)}
          />
        )}

        {activeTab === 'alertes' && (
          <AlertsCenterView
            matches={matches}
            alertSubs={alertSubs}
            notifications={notifications}
            permission={permission}
            onRequestPermission={requestPushPermission}
            onToggleMatchAlert={handleToggleAlert}
            onUpdateTrigger={handleUpdateAlertTrigger}
            onSendTestAlert={handleSendTestAlert}
            onMarkAllRead={markAllRead}
          />
        )}

        {activeTab === 'profil' && (
          <ProfileAndOfflineView
            user={user}
            authReady={authReady}
            prefs={prefs}
            picks={picks}
            isOnline={isOnline}
            manualOfflineMode={manualOfflineMode}
            lastSync={lastSync}
            needAppRefresh={needRefresh}
            isUpdatingApp={isUpdating}
            isRefreshingMatches={isRefreshingMatches}
            language={language}
            onChangeLanguage={handleChangeLanguage}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onUpdatePrefs={handleUpdatePrefs}
            onSettlePick={handleSettlePick}
            onDeletePick={handleDeletePick}
            onToggleManualOffline={setManualOfflineMode}
            onForceAppUpdate={checkAndForceUpdate}
            onRefreshMatches={() => fetchMatches(true)}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (5 Thumb-Zone Destinations) */}
      <nav
        aria-label="Navigation principale mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0b0f17]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-15">
          {(
            [
              { key: 'pronostics', label: t.mobilePronos, icon: Activity },
              { key: 'chat', label: t.mobileChat, icon: MessageSquare },
              { key: 'analyses', label: t.mobilePremium, icon: Crown },
              { key: 'alertes', label: t.mobileAlerts, icon: Bell },
              { key: 'profil', label: t.mobileProfile, icon: UserIcon },
            ] as const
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

      {/* Match Detail Bottom Sheet / Modal */}
      <MatchDetailSheet
        match={selectedMatch}
        onClose={() => {
          setSelectedMatchId(null);
          setApiError(null);
        }}
        evaluation={selectedMatch ? evaluations[selectedMatch.id] : undefined}
        analysis={selectedMatch ? analyses[selectedMatch.id] : undefined}
        ranking={selectedMatch ? rankings[selectedMatch.id] : undefined}
        prefs={prefs}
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
          setActiveTab('analyses');
        }}
        onShareToChat={(m) => {
          setSelectedMatchId(null);
          setShareMatchToChat(m);
          setActiveTab('chat');
        }}
      />
    </div>
  );
}
