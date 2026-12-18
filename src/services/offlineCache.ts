import type {
  AppLanguage,
  DeepAnalysisResult,
  DecisionEvaluation,
  GroundingSource,
  MatchDetailsPayload,
  RiskProfile,
  SportId,
  SportsMatch,
} from '../shared/sportsData';

export interface LocalUserPreferences {
  riskProfile: RiskProfile;
  favoriteSports: SportId[];
  favoriteLeagues: string[];
  bankroll: number;
  pushAlertsEnabled: boolean;
  subscriptionTier: 'free' | 'premium';
}

export interface SavedPickItem {
  id: string;
  matchId: string;
  matchTitle: string;
  sport: SportId;
  market: string;
  odds: number;
  stake: number;
  confidence: number;
  status: 'pending' | 'won' | 'lost' | 'void';
  createdAtIso: string;
}

export interface AlertSubscriptionItem {
  matchId: string;
  matchTitle: string;
  triggers: ('goal' | 'momentum' | 'odds_shift' | 'final_whistle')[];
  enabled: boolean;
}

const LEGACY_KEYS = [
  'apexprono_cached_matches_v1',
  'apexprono_cached_matches_v2',
  'apexprono_cached_matches_v3',
  'apexprono_cached_sources_v3',
  'apexprono_cached_paris_date_v3',
  'apexprono_cached_evals_v1',
  'apexprono_cached_evals_v2',
  'apexprono_cached_analyses_v1',
  'apexprono_cached_analyses_v2',
  'apexprono_cached_rankings_v1',
  'apexprono_last_sync_v1',
  'apexprono_last_sync_v2',
  'apexprono_last_sync_v3',
];

try {
  LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
  // Uncheck legacy pre-selected default favorites once on upgrade
  if (!localStorage.getItem('apexprono_prefs_fav_unchecked_v1')) {
    const rawPrefs = localStorage.getItem('apexprono_user_prefs_v1');
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs) as Partial<LocalUserPreferences>;
      parsed.favoriteSports = [];
      parsed.favoriteLeagues = [];
      localStorage.setItem('apexprono_user_prefs_v1', JSON.stringify(parsed));
    }
    localStorage.setItem('apexprono_prefs_fav_unchecked_v1', '1');
  }
} catch {
  // ignore
}

const KEYS = {
  MATCHES: 'apexprono_cached_matches_v4',
  SOURCES: 'apexprono_cached_sources_v4',
  PARIS_DATE: 'apexprono_cached_paris_date_v4',
  EVALUATIONS: 'apexprono_cached_evals_v3',
  ANALYSES: 'apexprono_cached_analyses_v3',
  MATCH_DETAILS: 'apexprono_cached_match_details_v1',
  RANKINGS: 'apexprono_cached_rankings_v2',
  PREFS: 'apexprono_user_prefs_v1',
  PICKS: 'apexprono_saved_picks_v1',
  ALERTS: 'apexprono_alert_subs_v1',
  ALERTS_LOG: 'apexprono_alerts_feed_v2',
  FOLLOWED_MATCHES: 'apexprono_followed_matches_v1',
  UNLOCKED_MATCHES: 'apexprono_daily_unlocked_v1',
  LAST_SYNC: 'apexprono_last_sync_v4',
  LANGUAGE: 'apexprono_lang_v1',
  OWNER_UID: 'apexprono_owner_uid_v1',
  DAILY_REMINDER: 'apexprono_daily_reminder_v1',
};

export interface DailyReminderState {
  enabled: boolean;
  lastSentDate: string;
}

export const DEFAULT_PREFS: LocalUserPreferences = {
  riskProfile: 'equilibre',
  favoriteSports: [],
  favoriteLeagues: [],
  bankroll: 500,
  pushAlertsEnabled: true,
  subscriptionTier: 'free',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export const offlineCache = {
  getMatches: (): SportsMatch[] => {
    const list = readJson<SportsMatch[]>(KEYS.MATCHES, []);
    return Array.isArray(list)
      ? list.filter((m) => Boolean(m && m.matchDate && m.sport === 'football'))
      : [];
  },
  saveMatches: (matches: SportsMatch[], sources: GroundingSource[] = [], parisDate = '') => {
    writeJson(
      KEYS.MATCHES,
      matches.filter((m) => m.sport === 'football'),
    );
    writeJson(KEYS.SOURCES, sources);
    if (parisDate) writeJson(KEYS.PARIS_DATE, parisDate);
    writeJson(KEYS.LAST_SYNC, new Date().toISOString());
  },
  getSources: (): GroundingSource[] => readJson<GroundingSource[]>(KEYS.SOURCES, []),
  getParisDate: (): string => readJson<string>(KEYS.PARIS_DATE, ''),
  getLastSync: (): string | null => readJson<string | null>(KEYS.LAST_SYNC, null),
  clearMatchesCache: () => {
    try {
      localStorage.removeItem(KEYS.MATCHES);
      localStorage.removeItem(KEYS.SOURCES);
      localStorage.removeItem(KEYS.PARIS_DATE);
      localStorage.removeItem(KEYS.LAST_SYNC);
    } catch {
      // ignore
    }
  },

  getEvaluations: (): Record<string, DecisionEvaluation> => readJson(KEYS.EVALUATIONS, {}),
  saveEvaluation: (evalItem: DecisionEvaluation) => {
    const all = readJson<Record<string, DecisionEvaluation>>(KEYS.EVALUATIONS, {});
    all[evalItem.matchId] = evalItem;
    writeJson(KEYS.EVALUATIONS, all);
  },

  getAnalyses: (): Record<string, DeepAnalysisResult> => readJson(KEYS.ANALYSES, {}),
  saveAnalysis: (analysis: DeepAnalysisResult) => {
    const all = readJson<Record<string, DeepAnalysisResult>>(KEYS.ANALYSES, {});
    all[analysis.matchId] = analysis;
    writeJson(KEYS.ANALYSES, all);
  },

  getMatchDetails: (matchId: string): MatchDetailsPayload | undefined => {
    const all = readJson<Record<string, MatchDetailsPayload>>(KEYS.MATCH_DETAILS, {});
    return all[matchId];
  },
  saveMatchDetails: (details: MatchDetailsPayload) => {
    const all = readJson<Record<string, MatchDetailsPayload>>(KEYS.MATCH_DETAILS, {});
    all[details.matchId] = details;
    writeJson(KEYS.MATCH_DETAILS, all);
  },

  getRankings: (): Record<string, { personalizationScore: number; fitNormalized: number }> =>
    readJson(KEYS.RANKINGS, {}),
  saveRankings: (rankings: Record<string, { personalizationScore: number; fitNormalized: number }>) =>
    writeJson(KEYS.RANKINGS, rankings),

  getPrefs: (): LocalUserPreferences => {
    const raw = readJson<Partial<LocalUserPreferences>>(KEYS.PREFS, DEFAULT_PREFS);
    const favSports = Array.isArray(raw.favoriteSports)
      ? raw.favoriteSports.filter((s): s is SportId => s === 'football')
      : [];
    return {
      ...DEFAULT_PREFS,
      ...raw,
      favoriteSports: favSports,
      favoriteLeagues: Array.isArray(raw.favoriteLeagues) ? raw.favoriteLeagues : [],
      // Never trust local storage for paid premium access
      subscriptionTier: 'free',
    };
  },
  savePrefs: (prefs: LocalUserPreferences) =>
    writeJson(KEYS.PREFS, {
      ...prefs,
      subscriptionTier: 'free',
    }),

  getLanguage: (): AppLanguage => {
    const raw = readJson<string>(KEYS.LANGUAGE, 'fr');
    return raw === 'en' || raw === 'es' ? raw : 'fr';
  },
  saveLanguage: (lang: AppLanguage) => writeJson(KEYS.LANGUAGE, lang),

  getPicks: (): SavedPickItem[] => readJson(KEYS.PICKS, []),
  savePicks: (picks: SavedPickItem[]) => writeJson(KEYS.PICKS, picks),

  getAlerts: (): Record<string, AlertSubscriptionItem> => readJson(KEYS.ALERTS, {}),
  saveAlerts: (alerts: Record<string, AlertSubscriptionItem>) => writeJson(KEYS.ALERTS, alerts),

  getAlertsLog: (): Array<{
    id: string;
    matchId: string;
    title: string;
    body: string;
    timestamp: string;
    category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
    read: boolean;
  }> => {
    const list = readJson<
      Array<{
        id: string;
        matchId: string;
        title: string;
        body: string;
        timestamp: string;
        category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
        read: boolean;
      }>
    >(KEYS.ALERTS_LOG, []);
    return Array.isArray(list) ? list : [];
  },
  saveAlertsLog: (
    logs: Array<{
      id: string;
      matchId: string;
      title: string;
      body: string;
      timestamp: string;
      category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
      read: boolean;
    }>,
  ) => writeJson(KEYS.ALERTS_LOG, logs.slice(0, 30)),

  getFollowedMatchIds: (): string[] => {
    const raw = readJson<string[]>(KEYS.FOLLOWED_MATCHES, []);
    return Array.isArray(raw) ? raw : [];
  },
  saveFollowedMatchIds: (ids: string[]) => writeJson(KEYS.FOLLOWED_MATCHES, ids),

  getDailyUnlockedMatchIds: (parisDate: string): string[] => {
    const data = readJson<{ parisDate?: string; matchIds?: string[] }>(KEYS.UNLOCKED_MATCHES, {});
    if (data.parisDate !== parisDate || !Array.isArray(data.matchIds)) return [];
    return data.matchIds.filter((id) => typeof id === 'string' && id.length > 0);
  },
  recordDailyUnlockedMatchId: (
    matchId: string,
    parisDate: string,
    maxLimit: number,
  ): { allowed: boolean; matchIds: string[] } => {
    const current = offlineCache.getDailyUnlockedMatchIds(parisDate);
    if (current.includes(matchId)) {
      return { allowed: true, matchIds: current };
    }
    if (current.length >= maxLimit) {
      return { allowed: false, matchIds: current };
    }
    const next = [...current, matchId];
    writeJson(KEYS.UNLOCKED_MATCHES, { parisDate, matchIds: next });
    return { allowed: true, matchIds: next };
  },
  syncDailyUnlockedMatchIds: (serverIds: string[], parisDate: string): string[] => {
    const current = offlineCache.getDailyUnlockedMatchIds(parisDate);
    const merged = Array.from(new Set([...serverIds, ...current])).filter(Boolean);
    writeJson(KEYS.UNLOCKED_MATCHES, { parisDate, matchIds: merged });
    return merged;
  },

  getOwnerUid: (): string | null => readJson<string | null>(KEYS.OWNER_UID, null),
  setOwnerUid: (uid: string | null) => {
    try {
      if (!uid) {
        localStorage.removeItem(KEYS.OWNER_UID);
      } else {
        writeJson(KEYS.OWNER_UID, uid);
      }
    } catch {
      // ignore
    }
  },
  getDailyReminderState: (): DailyReminderState => {
    const raw = readJson<Partial<DailyReminderState>>(KEYS.DAILY_REMINDER, {});
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
      lastSentDate: typeof raw.lastSentDate === 'string' ? raw.lastSentDate : '',
    };
  },
  saveDailyReminderState: (state: DailyReminderState) =>
    writeJson(KEYS.DAILY_REMINDER, {
      enabled: Boolean(state.enabled),
      lastSentDate: typeof state.lastSentDate === 'string' ? state.lastSentDate : '',
    }),

  clearUserSessionData: () => {
    try {
      localStorage.removeItem(KEYS.PICKS);
      localStorage.removeItem(KEYS.ALERTS);
      localStorage.removeItem(KEYS.FOLLOWED_MATCHES);
      localStorage.removeItem(KEYS.UNLOCKED_MATCHES);
      localStorage.removeItem(KEYS.OWNER_UID);
    } catch {
      // ignore
    }
  },
};

