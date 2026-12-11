import fs from 'fs';
import http from 'http';
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import {
  FREE_DAILY_AI_LIMIT,
  MARKET_LABELS_FR,
  computeMatchSafetyProfile,
  computePoissonExactScores,
  type DeepAnalysisResult,
  type DecisionEvaluation,
  type GroundingSource,
  type H2HMeeting,
  type MarketMovementMatch,
  type MatchCategory,
  type MatchComparisonStat,
  type MatchDetailsPayload,
  type MatchKeyEvent,
  type OddsMovementItem,
  type RealtimeAlertEvent,
  type RealtimeMatchPatch,
  type RecentTeamMatch,
  type RiskProfile,
  type SaaSPlanTier,
  type SaasQuotaStatus,
  type SportId,
  type SportsMatch,
  type TeamIndividualProfile,
  type TeamLineup,
  type TeamLineupPlayer,
  type TeamStatLine,
} from './src/shared/sportsData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY est manquante sur le serveur.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getInteractionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY est manquante sur le serveur.');
  }
  return new GoogleGenAI({ apiKey });
}

const CONFIDENCE_RUBRIC = [
  'Signal très faible : forte incertitude statistique, à éviter.',
  'Signal faible : léger déséquilibre mais variance trop élevée.',
  'Signal modéré : tendance favorable cohérente avec la cote.',
  'Signal fort : avantage statistique net et momentum aligné.',
  'Signal très fort : convergence xG, forme et cotes à haute fiabilité.',
];

const VOLATILITY_RUBRIC = [
  'Faible : scénario maîtrisé et écart de niveau stable.',
  'Modérée : quelques phases de bascule possibles.',
  'Élevée : match ouvert ou dépendant de faits de jeu.',
  'Critique : variance extrême ou retournement probable en direct.',
];

function computeKellyStake(prob: number, odds: number, riskProfile: RiskProfile): number {
  const b = Math.max(0.05, odds - 1);
  const q = 1 - prob;
  const rawKelly = (b * prob - q) / b;
  const multiplier = riskProfile === 'prudent' ? 0.25 : riskProfile === 'equilibre' ? 0.45 : 0.7;
  const pct = Math.max(0.5, Math.min(8, rawKelly * 100 * multiplier));
  return Number(pct.toFixed(1));
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    return { status: 500, message: msg };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED')) {
    return { status: 403, message: 'Clé API Gemini refusée ou permissions insuffisantes.' };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'Quota Gemini dépassé temporairement. Réessayez dans un instant.' };
  }
  if (msg.includes('400')) {
    return { status: 400, message: `Requête invalide auprès du modèle Gemini : ${msg}` };
  }
  return { status: 502, message: `Erreur serveur Gemini : ${msg}` };
}

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

const MATCHES_CACHE_TTL_MS = 8 * 1000; // 8s live scoreboard & finished results cache
const MATCH_DETAILS_CACHE_TTL_MS = 8 * 1000; // 8s live stats, lineups & events cache

function loadFirebaseServerTarget(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
    return {
      projectId: parsed.projectId || 'resounding-shield-3v0ns',
      firestoreDatabaseId: parsed.firestoreDatabaseId || 'ai-studio-dc1a9e37-68d8-4c0e-950e-c84871e1ac00',
    };
  } catch {
    return {
      projectId: 'resounding-shield-3v0ns',
      firestoreDatabaseId: 'ai-studio-dc1a9e37-68d8-4c0e-950e-c84871e1ac00',
    };
  }
}

const FB_TARGET = loadFirebaseServerTarget();
const QUOTA_STORE_PATH = '/tmp/apexprono_daily_quota_v1.json';
const dailyAnalysisUsage = new Map<string, { parisDate: string; matchIds: Set<string> }>();

function loadPersistedQuotaStore() {
  try {
    if (!fs.existsSync(QUOTA_STORE_PATH)) return;
    const raw = fs.readFileSync(QUOTA_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, { parisDate?: string; matchIds?: string[] }>;
    const todayIso = getParisDateInfo(0).isoDate;
    for (const [k, v] of Object.entries(parsed || {})) {
      if (v && v.parisDate === todayIso && Array.isArray(v.matchIds)) {
        dailyAnalysisUsage.set(k, {
          parisDate: todayIso,
          matchIds: new Set(v.matchIds.filter((id) => typeof id === 'string' && id.length > 0)),
        });
      }
    }
  } catch {
    // ignore corrupt quota store
  }
}

function persistQuotaStore() {
  try {
    const todayIso = getParisDateInfo(0).isoDate;
    const out: Record<string, { parisDate: string; matchIds: string[] }> = {};
    for (const [k, v] of dailyAnalysisUsage.entries()) {
      if (v.parisDate === todayIso) {
        out[k] = { parisDate: v.parisDate, matchIds: Array.from(v.matchIds) };
      }
    }
    fs.writeFileSync(QUOTA_STORE_PATH, JSON.stringify(out), 'utf8');
  } catch {
    // non-fatal
  }
}

loadPersistedQuotaStore();

function decodeJwtUid(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr) as { user_id?: string; sub?: string; exp?: number };
    const uid = payload.user_id || payload.sub;
    if (!uid || !/^[a-zA-Z0-9_-]{8,128}$/.test(uid)) return null;
    if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now() - 60000) return null;
    return uid;
  } catch {
    return null;
  }
}

async function resolveVerifiedUserSaaSStatus(req: express.Request): Promise<{
  subjectKey: string;
  uid: string | null;
  plan: SaaSPlanTier;
}> {
  const ipKey = `ip:${String(req.ip || req.socket?.remoteAddress || 'anon').slice(0, 64)}`;
  const authHeader = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = match?.[1]?.trim();
  if (!token) {
    return { subjectKey: ipKey, uid: null, plan: 'free' };
  }

  const uid = decodeJwtUid(token);
  if (!uid) {
    return { subjectKey: ipKey, uid: null, plan: 'free' };
  }

  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${FB_TARGET.projectId}/databases/${FB_TARGET.firestoreDatabaseId}/documents/users/${uid}`;
    const resp = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      return { subjectKey: `uid:${uid}`, uid, plan: 'free' };
    }
    const data = (await resp.json()) as {
      fields?: {
        subscriptionTier?: { stringValue?: string };
        dailyQuotaDate?: { stringValue?: string };
        dailyUnlockedMatchIds?: {
          arrayValue?: { values?: Array<{ stringValue?: string }> };
        };
      };
    };
    const tierVal = data.fields?.subscriptionTier?.stringValue;
    const firestoreQuotaDate = data.fields?.dailyQuotaDate?.stringValue;
    const todayIso = getParisDateInfo(0).isoDate;
    if (firestoreQuotaDate === todayIso) {
      const firestoreUnlocked = (data.fields?.dailyUnlockedMatchIds?.arrayValue?.values || [])
        .map((v) => v.stringValue)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
        .slice(0, FREE_DAILY_AI_LIMIT);
      for (const matchId of firestoreUnlocked) {
        recordQuotaUsage(`uid:${uid}`, matchId);
      }
    }
    return {
      subjectKey: `uid:${uid}`,
      uid,
      plan: tierVal === 'premium' ? 'premium' : 'free',
    };
  } catch {
    return { subjectKey: `uid:${uid}`, uid, plan: 'free' };
  }
}

function getQuotaSnapshot(subjectKey: string, plan: SaaSPlanTier): {
  record: { parisDate: string; matchIds: Set<string> };
  quota: SaasQuotaStatus;
} {
  const parisDate = getParisDateInfo(0).isoDate;
  let record = dailyAnalysisUsage.get(subjectKey);
  if (!record || record.parisDate !== parisDate) {
    record = { parisDate, matchIds: new Set<string>() };
    dailyAnalysisUsage.set(subjectKey, record);
  }
  const unlockedMatchIds = Array.from(record.matchIds);
  const usedToday = unlockedMatchIds.length;
  const quota: SaasQuotaStatus =
    plan === 'premium'
      ? {
          plan: 'premium',
          dailyLimit: null,
          usedToday,
          remainingToday: null,
          resetDateParis: parisDate,
          unlockedMatchIds,
        }
      : {
          plan: 'free',
          dailyLimit: FREE_DAILY_AI_LIMIT,
          usedToday,
          remainingToday: Math.max(0, FREE_DAILY_AI_LIMIT - usedToday),
          resetDateParis: parisDate,
          unlockedMatchIds,
        };
  return { record, quota };
}

function recordQuotaUsage(subjectKey: string, matchId: string) {
  const parisDate = getParisDateInfo(0).isoDate;
  let record = dailyAnalysisUsage.get(subjectKey);
  if (!record || record.parisDate !== parisDate) {
    record = { parisDate, matchIds: new Set<string>() };
    dailyAnalysisUsage.set(subjectKey, record);
  }
  if (!record.matchIds.has(matchId)) {
    record.matchIds.add(matchId);
    persistQuotaStore();
  }
}

function getParisDateInfo(offsetDays = 0): {
  isoDate: string;
  espnDate: string;
  labelFr: string;
  timeStr: string;
} {
  const target = new Date(Date.now() + offsetDays * 86400000);
  const isoDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
  const espnDate = isoDate.replace(/-/g, '');
  const timeStr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  }).format(target);
  const shortLabel = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(target);

  const labelFr =
    offsetDays === 0
      ? `Aujourd’hui · ${shortLabel}`
      : offsetDays === 1
        ? `Demain · ${shortLabel}`
        : shortLabel.charAt(0).toUpperCase() + shortLabel.slice(1);

  return { isoDate, espnDate, labelFr, timeStr };
}

function getParisIsoAndTimeFromUtc(
  utcIso: string,
  todayIso: string,
  tomorrowIso: string,
): { matchDate: string; matchDateLabel: string; kickoffTime: string } {
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) {
    return {
      matchDate: todayIso,
      matchDateLabel: formatDateLabelFr(todayIso, todayIso, tomorrowIso),
      kickoffTime: '21:00',
    };
  }
  const matchDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  const kickoffTime = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
  return {
    matchDate,
    matchDateLabel: formatDateLabelFr(matchDate, todayIso, tomorrowIso),
    kickoffTime,
  };
}

function formatDateLabelFr(isoDate: string, todayIso: string, tomorrowIso: string): string {
  if (isoDate === todayIso) {
    return `Aujourd’hui · ${new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${isoDate}T12:00:00Z`))}`;
  }
  if (isoDate === tomorrowIso) {
    return `Demain · ${new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${isoDate}T12:00:00Z`))}`;
  }
  try {
    const raw = new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${isoDate}T12:00:00Z`));
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  } catch {
    return isoDate;
  }
}

function americanToDecimal(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const str = String(raw).trim().toUpperCase();
  if (str === 'EVEN') return 2.0;
  const val = Number(str);
  if (!Number.isFinite(val) || val === 0) return null;
  if (val > 0) return Number((1 + val / 100).toFixed(2));
  return Number((1 + 100 / Math.abs(val)).toFixed(2));
}

function parseFormArray(formStr: unknown, recordSummary?: string): ('W' | 'D' | 'L')[] {
  if (typeof formStr === 'string' && formStr.trim().length > 0) {
    const parsed = formStr
      .trim()
      .toUpperCase()
      .split('')
      .filter((c): c is 'W' | 'D' | 'L' => c === 'W' || c === 'D' || c === 'L')
      .slice(-5);
    if (parsed.length > 0) return parsed;
  }
  if (typeof recordSummary === 'string' && recordSummary.includes('-')) {
    const [wRaw, lRaw] = recordSummary.split('-').map((n) => Number(n));
    if (Number.isFinite(wRaw) && Number.isFinite(lRaw) && wRaw + lRaw > 0) {
      const ratio = wRaw / (wRaw + lRaw);
      if (ratio >= 0.65) return ['W', 'W', 'W', 'L', 'W'];
      if (ratio >= 0.5) return ['W', 'L', 'W', 'W', 'L'];
      return ['L', 'W', 'L', 'L', 'W'];
    }
  }
  return ['W', 'D', 'W', 'L', 'W'];
}

interface EspnFeedConfig {
  url: string;
  espnPath: string;
  sport: SportId;
  category: MatchCategory;
  leagueFr: string;
  country: string;
}

function buildEspnFeedList(): EspnFeedConfig[] {
  const yesterday = getParisDateInfo(-1).espnDate;
  const days = [0, 1, 2, 3, 4].map((d) => getParisDateInfo(d).espnDate);
  const today = days[0];
  const tomorrow = days[1];
  const dayPlus2 = days[2];
  const dayPlus3 = days[3];
  const dayPlus4 = days[4];

  return [
    // Coupes d'Europe (J0..J+4)
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard?dates=${today}`,
      espnPath: 'soccer/uefa.champions',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue des Champions',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard?dates=${tomorrow}`,
      espnPath: 'soccer/uefa.champions',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue des Champions',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard?dates=${today}`,
      espnPath: 'soccer/uefa.europa',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Europa',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard?dates=${tomorrow}`,
      espnPath: 'soccer/uefa.europa',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Europa',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard?dates=${dayPlus2}`,
      espnPath: 'soccer/uefa.europa',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Europa',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa.conf/scoreboard?dates=${today}`,
      espnPath: 'soccer/uefa.europa.conf',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Conférence',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa.conf/scoreboard?dates=${dayPlus2}`,
      espnPath: 'soccer/uefa.europa.conf',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Conférence',
      country: 'Europe',
    },

    // Top 5 Championnats Européens (direct + calendrier J-1..J+4)
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard',
      espnPath: 'soccer/fra.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue 1 McDonald’s',
      country: 'France',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard?dates=${dayPlus3}`,
      espnPath: 'soccer/fra.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue 1 McDonald’s',
      country: 'France',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/fra.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue 1 McDonald’s',
      country: 'France',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',
      espnPath: 'soccer/eng.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Premier League',
      country: 'Angleterre',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=${dayPlus3}`,
      espnPath: 'soccer/eng.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Premier League',
      country: 'Angleterre',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/eng.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Premier League',
      country: 'Angleterre',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard',
      espnPath: 'soccer/esp.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'LaLiga',
      country: 'Espagne',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/esp.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'LaLiga',
      country: 'Espagne',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard',
      espnPath: 'soccer/ita.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Serie A',
      country: 'Italie',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/ita.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Serie A',
      country: 'Italie',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard',
      espnPath: 'soccer/ger.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Bundesliga',
      country: 'Allemagne',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/ger.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Bundesliga',
      country: 'Allemagne',
    },

    // Autres Grands Championnats Européens & Mondiaux
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/por.1/scoreboard',
      espnPath: 'soccer/por.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Liga Portugal',
      country: 'Portugal',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ned.1/scoreboard',
      espnPath: 'soccer/ned.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Eredivisie',
      country: 'Pays-Bas',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.2/scoreboard',
      espnPath: 'soccer/eng.2',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championship',
      country: 'Angleterre',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.2/scoreboard',
      espnPath: 'soccer/fra.2',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue 2 BKT',
      country: 'France',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.2/scoreboard',
      espnPath: 'soccer/ita.2',
      sport: 'football',
      category: 'club',
      leagueFr: 'Serie B',
      country: 'Italie',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/tur.1/scoreboard',
      espnPath: 'soccer/tur.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Süper Lig',
      country: 'Turquie',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/sau.1/scoreboard',
      espnPath: 'soccer/sau.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Saudi Pro League',
      country: 'Arabie Saoudite',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/afc.champions/scoreboard',
      espnPath: 'soccer/afc.champions',
      sport: 'football',
      category: 'club',
      leagueFr: 'AFC Champions League',
      country: 'Asie',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/aus.1/scoreboard',
      espnPath: 'soccer/aus.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'A-League Men',
      country: 'Australie',
    },

    // Football — Matchs Amicaux & Internationaux
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.friendly/scoreboard',
      espnPath: 'soccer/fifa.friendly',
      sport: 'football',
      category: 'friendly',
      leagueFr: 'Matchs Amicaux Internationaux',
      country: 'International',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.nations/scoreboard',
      espnPath: 'soccer/uefa.nations',
      sport: 'football',
      category: 'international',
      leagueFr: 'UEFA Nations League',
      country: 'Europe',
    },

    // Football — Flux Mondiaux Multi-Championnats (J-1..J+4)
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${yesterday}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${today}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${tomorrow}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${dayPlus2}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${dayPlus3}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${dayPlus4}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
  ];
}

function resolveSoccerLeagueMeta(
  seasonSlug: string,
  eventUid: string,
  fallbackLeague: string,
  fallbackCountry: string,
  fallbackCategory: MatchCategory,
): { leagueFr: string; country: string; category: MatchCategory } {
  const s = seasonSlug.toLowerCase();
  const uidMatch = eventUid.match(/~l:(\d+)/);
  const lid = uidMatch ? uidMatch[1] : '';

  if (s.includes('champions-league') || lid === '2' || lid === '775') {
    return { leagueFr: 'Ligue des Champions', country: 'Europe', category: 'club' };
  }
  if (s.includes('europa-league') || lid === '2310' || lid === '776') {
    return { leagueFr: 'Ligue Europa', country: 'Europe', category: 'club' };
  }
  if (s.includes('conference-league') || lid === '20296' || lid === '777') {
    return { leagueFr: 'Ligue Conférence', country: 'Europe', category: 'club' };
  }
  if (s.includes('ligue-1') || lid === '710') {
    return { leagueFr: 'Ligue 1 McDonald’s', country: 'France', category: 'club' };
  }
  if (s.includes('ligue-2') || lid === '711') {
    return { leagueFr: 'Ligue 2 BKT', country: 'France', category: 'club' };
  }
  if (
    (s.includes('premier-league') && !s.includes('egypt') && !s.includes('russian') && !s.includes('ukrain')) ||
    lid === '700'
  ) {
    return { leagueFr: 'Premier League', country: 'Angleterre', category: 'club' };
  }
  if (s.includes('championship') || lid === '24') {
    return { leagueFr: 'Championship', country: 'Angleterre', category: 'club' };
  }
  if (s.includes('laliga') || lid === '740') {
    return { leagueFr: 'LaLiga', country: 'Espagne', category: 'club' };
  }
  if (s.includes('italian-serie-a') || s === '2026-27-serie-a' || lid === '730') {
    return { leagueFr: 'Serie A', country: 'Italie', category: 'club' };
  }
  if ((s.includes('bundesliga') && !s.includes('austria')) || lid === '720') {
    return { leagueFr: 'Bundesliga', country: 'Allemagne', category: 'club' };
  }
  if (s.includes('portuguese-primeira-liga')) {
    return { leagueFr: 'Liga Portugal', country: 'Portugal', category: 'club' };
  }
  if (s.includes('eredivisie')) {
    return { leagueFr: 'Eredivisie', country: 'Pays-Bas', category: 'club' };
  }
  if (s.includes('saudi-pro-league')) {
    return { leagueFr: 'Saudi Pro League', country: 'Arabie Saoudite', category: 'club' };
  }
  if (s.includes('turkish-super-lig')) {
    return { leagueFr: 'Süper Lig', country: 'Turquie', category: 'club' };
  }
  if (s.includes('friendly')) {
    return { leagueFr: 'Matchs Amicaux Internationaux', country: 'International', category: 'friendly' };
  }
  if (
    s.includes('nations-league') ||
    s.includes('world-cup') ||
    s.includes('africa-cup') ||
    s.includes('copa-america')
  ) {
    return { leagueFr: 'Compétitions Internationales', country: 'International', category: 'international' };
  }
  // Ignore generic phase/round slugs
  if (
    fallbackLeague === 'Championnats Mondiaux' &&
    s &&
    !/^(league-stage|league-phase|group-stage|first-phase|second-round|round-of-|regular-season|quarterfinals|semifinals|final|playoff|apertura|clausura)/i.test(
      s,
    ) &&
    !/(playoff|semifinals|apertura|clausura|group-stage|league-phase|round-of)/i.test(s)
  ) {
    const cleaned = s
      .replace(/^\d{4}(?:-\d{2})?-/, '')
      .split('-')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 3) {
      return { leagueFr: cleaned, country: fallbackCountry, category: fallbackCategory };
    }
  }
  return { leagueFr: fallbackLeague, country: fallbackCountry, category: fallbackCategory };
}

const MARQUEE_TEAMS = [
  'paris saint-germain',
  'psg',
  'real madrid',
  'barcelona',
  'manchester city',
  'manchester united',
  'arsenal',
  'liverpool',
  'chelsea',
  'bayern munich',
  'inter milan',
  'juventus',
  'ac milan',
  'napoli',
  'atletico madrid',
  'borussia dortmund',
  'bayer leverkusen',
  'marseille',
  'lyon',
  'monaco',
  'lille',
  'as roma',
  'sporting cp',
  'villarreal',
  'tottenham',
  'aston villa',
  'feyenoord',
  'galatasaray',
  'benfica',
  'porto',
  'lakers',
  'celtics',
  'nuggets',
  'warriors',
  'knicks',
  'bucks',
  'thunder',
  'heat',
  'toulouse',
  'rochelais',
  'france',
  'brazil',
  'argentina',
  'spain',
  'england',
  'germany',
];

function isMajorFootballLeague(leagueName: string): boolean {
  const lg = leagueName.toLowerCase();
  return (
    lg.includes('champions') ||
    lg.includes('europa') ||
    lg.includes('conférence') ||
    lg.includes('conference') ||
    lg.includes('premier league') ||
    lg.includes('ligue 1') ||
    lg.includes('laliga') ||
    lg.includes('serie a') ||
    lg.includes('bundesliga') ||
    lg.includes('liga portugal') ||
    lg.includes('eredivisie') ||
    lg.includes('championship') ||
    lg.includes('ligue 2') ||
    lg.includes('serie b') ||
    lg.includes('süper lig') ||
    lg.includes('super lig') ||
    lg.includes('saudi pro league') ||
    lg.includes('nations league') ||
    lg.includes('world cup') ||
    lg.includes('coupe du monde') ||
    lg.includes('euro ') ||
    lg.includes('amicaux') ||
    lg.includes('internationales') ||
    lg.includes('libertadores') ||
    lg.includes('afc champions')
  );
}

function isLowAnalyzabilityFixture(homeTeam: string, awayTeam: string, leagueName: string): boolean {
  const txt = `${homeTeam} ${awayTeam} ${leagueName}`.toLowerCase();
  return /\b(u17|u18|u19|u20|u21|u23|reserve|reserves|amateur|regional|women's u|academy|youth)\b/i.test(
    txt,
  );
}

function computeMatchTrendingScore(params: {
  status: SportsMatch['status'];
  leagueName: string;
  homeTeam: string;
  awayTeam: string;
  hasRealOdds: boolean;
  oddsSpread?: number;
  matchDate: string;
  todayIso: string;
  tomorrowIso: string;
  category: MatchCategory;
}): number {
  let score = 0;
  if (params.status === 'live') score += 1000;
  else if (params.status === 'upcoming') score += 25;

  const lg = params.leagueName.toLowerCase();
  if (lg.includes('champions')) score += 90;
  else if (lg.includes('europa') || lg.includes('conférence') || lg.includes('conference')) score += 78;
  else if (
    lg.includes('premier league') ||
    lg.includes('ligue 1') ||
    lg.includes('laliga') ||
    lg.includes('serie a') ||
    lg.includes('bundesliga')
  ) {
    score += 72;
  } else if (
    lg.includes('liga portugal') ||
    lg.includes('eredivisie') ||
    lg.includes('championship') ||
    lg.includes('süper lig') ||
    lg.includes('saudi pro league') ||
    lg.includes('amicaux') ||
    lg.includes('nations') ||
    lg.includes('internationales')
  ) {
    score += 48;
  } else if (isMajorFootballLeague(params.leagueName)) {
    score += 36;
  }

  const pair = `${params.homeTeam} ${params.awayTeam}`.toLowerCase();
  const marqueeHits = MARQUEE_TEAMS.filter((t) => pair.includes(t)).length;
  score += Math.min(60, marqueeHits * 24);

  if (params.hasRealOdds) score += 22;
  if ((params.oddsSpread ?? 0) >= 12) score += 14;
  if (params.category === 'friendly' || params.category === 'international') score += 12;

  if (params.status === 'upcoming') {
    if (params.matchDate === params.todayIso) score += 18;
    else if (params.matchDate === params.tomorrowIso) score += 12;
  }

  return score;
}

function readStatNum(statsArr: unknown, names: string[]): number | null {
  if (!Array.isArray(statsArr)) return null;
  for (const item of statsArr as Record<string, unknown>[]) {
    const n = String(item.name || '').toLowerCase();
    if (names.some((target) => n === target.toLowerCase())) {
      const val = Number(item.displayValue);
      if (Number.isFinite(val)) return val;
    }
  }
  return null;
}

function mapEspnCompetitionToMatch(
  comp: Record<string, unknown>,
  event: Record<string, unknown>,
  cfg: EspnFeedConfig,
  yesterdayIso: string,
  todayIso: string,
  tomorrowIso: string,
  tournamentName?: string,
): SportsMatch | null {
  const competitors = Array.isArray(comp.competitors)
    ? (comp.competitors as Record<string, unknown>[])
    : [];
  if (competitors.length < 2) return null;

  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];

  const homeEntity = (homeComp.team || homeComp.athlete || {}) as Record<string, unknown>;
  const awayEntity = (awayComp.team || awayComp.athlete || {}) as Record<string, unknown>;

  const homeTeam =
    (typeof homeEntity.displayName === 'string' && homeEntity.displayName.trim()) ||
    (typeof homeEntity.shortDisplayName === 'string' && homeEntity.shortDisplayName.trim()) ||
    '';
  const awayTeam =
    (typeof awayEntity.displayName === 'string' && awayEntity.displayName.trim()) ||
    (typeof awayEntity.shortDisplayName === 'string' && awayEntity.shortDisplayName.trim()) ||
    '';

  if (!homeTeam || !awayTeam || homeTeam === 'TBD' || awayTeam === 'TBD') return null;

  const rawEventId = String(event.id || comp.id || '');
  const compId = String(comp.id || event.id || `${homeTeam}_${awayTeam}`).replace(
    /[^a-zA-Z0-9_-]/g,
    '_',
  );
  const id = `${cfg.sport}_${compId}`.slice(0, 64);

  const statusObj = (comp.status || event.status || {}) as Record<string, unknown>;
  const statusType = (statusObj.type || {}) as Record<string, unknown>;
  const state = typeof statusType.state === 'string' ? statusType.state : 'pre';

  const status: SportsMatch['status'] =
    state === 'in' ? 'live' : state === 'post' ? 'finished' : 'upcoming';

  const utcDateStr =
    (typeof comp.date === 'string' && comp.date) ||
    (typeof event.date === 'string' && event.date) ||
    new Date().toISOString();

  const { matchDate, matchDateLabel, kickoffTime } = getParisIsoAndTimeFromUtc(
    utcDateStr,
    todayIso,
    tomorrowIso,
  );

  const seasonObj = (event.season || {}) as Record<string, unknown>;
  const seasonSlug = typeof seasonObj.slug === 'string' ? seasonObj.slug : '';
  const eventUid = typeof event.uid === 'string' ? event.uid : '';

  const resolvedMeta =
    cfg.sport === 'football'
      ? resolveSoccerLeagueMeta(
          seasonSlug,
          eventUid,
          cfg.leagueFr,
          cfg.country,
          cfg.category,
        )
      : { leagueFr: cfg.leagueFr, country: cfg.country, category: cfg.category };

  // Keep today's AND yesterday's finished matches (up to 4 days back for international/friendly)
  const cutoffIso =
    resolvedMeta.category === 'friendly' || resolvedMeta.category === 'international'
      ? getParisDateInfo(-4).isoDate
      : yesterdayIso;
  if (status === 'finished' && matchDate < cutoffIso) {
    return null;
  }

  let minuteOrTime = kickoffTime;
  if (status === 'live') {
    const clock = typeof statusObj.displayClock === 'string' ? statusObj.displayClock.trim() : '';
    const detail =
      typeof statusType.shortDetail === 'string' ? statusType.shortDetail.trim() : '';
    minuteOrTime = detail || clock || 'En direct';
  } else if (status === 'finished') {
    const detail =
      typeof statusType.shortDetail === 'string' ? statusType.shortDetail.trim() : '';
    minuteOrTime =
      detail === 'FT' || detail === 'Final' || !detail ? 'Terminé' : `Terminé · ${detail}`;
  }

  const homeScore = Math.max(0, Math.round(Number(homeComp.score) || 0));
  const awayScore = Math.max(0, Math.round(Number(awayComp.score) || 0));

  const homeRecords = Array.isArray(homeComp.records)
    ? (homeComp.records as Record<string, unknown>[])
    : [];
  const awayRecords = Array.isArray(awayComp.records)
    ? (awayComp.records as Record<string, unknown>[])
    : [];
  const homeRecordSummary =
    typeof homeRecords[0]?.summary === 'string' ? homeRecords[0].summary : undefined;
  const awayRecordSummary =
    typeof awayRecords[0]?.summary === 'string' ? awayRecords[0].summary : undefined;

  const homeForm = parseFormArray(homeComp.form, homeRecordSummary);
  const awayForm = parseFormArray(awayComp.form, awayRecordSummary);

  const category: MatchCategory = resolvedMeta.category;

  // Real ESPN/DraftKings odds extraction when available
  const oddsList = Array.isArray(comp.odds) ? (comp.odds as Record<string, unknown>[]) : [];
  const primaryOdds = oddsList[0] || {};
  const moneyline = (primaryOdds.moneyline || {}) as Record<string, unknown>;
  const mlHome = ((moneyline.home as Record<string, unknown> | undefined)?.close || {}) as Record<
    string,
    unknown
  >;
  const mlAway = ((moneyline.away as Record<string, unknown> | undefined)?.close || {}) as Record<
    string,
    unknown
  >;
  const mlDraw = ((moneyline.draw as Record<string, unknown> | undefined)?.close || {}) as Record<
    string,
    unknown
  >;
  const totalObj = (primaryOdds.total || {}) as Record<string, unknown>;
  const totalOver = ((totalObj.over as Record<string, unknown> | undefined)?.close || {}) as Record<
    string,
    unknown
  >;

  const realHomeDec =
    americanToDecimal(mlHome.odds) ||
    americanToDecimal((primaryOdds.homeTeamOdds as Record<string, unknown> | undefined)?.moneyLine);
  const realAwayDec =
    americanToDecimal(mlAway.odds) ||
    americanToDecimal((primaryOdds.awayTeamOdds as Record<string, unknown> | undefined)?.moneyLine);
  const realDrawDec =
    cfg.sport === 'tennis' || cfg.sport === 'basketball'
      ? null
      : americanToDecimal(mlDraw.odds) || (cfg.sport === 'rugby' ? 19.0 : 3.45);
  const realOverDec = americanToDecimal(totalOver.odds) || 1.88;
  const rawOverLine = typeof totalOver.line === 'string' ? totalOver.line.replace(/^o/i, '') : '';

  const seedHash = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const fallbackHomeOdds = Number((1.65 + (seedHash % 14) * 0.08).toFixed(2));
  const fallbackAwayOdds = Number((2.2 + ((seedHash + 5) % 16) * 0.12).toFixed(2));

  const homeOdds = realHomeDec || fallbackHomeOdds;
  const awayOdds = realAwayDec || fallbackAwayOdds;

  const invHome = 1 / homeOdds;
  const invAway = 1 / awayOdds;
  const invDraw = realDrawDec ? 1 / realDrawDec : 0;
  const invSum = invHome + invAway + invDraw || 1;
  const pHome = Math.round((invHome / invSum) * 100);
  const pDraw = realDrawDec ? Math.round((invDraw / invSum) * 100) : 0;
  const pAway = Math.max(5, 100 - pHome - pDraw);

  // Pull real scoreboard live/finished statistics if provided by ESPN
  const realPossHome = readStatNum(homeComp.statistics, ['possessionPct']);
  const realPossAway = readStatNum(awayComp.statistics, ['possessionPct']);
  const realShotsHome = readStatNum(homeComp.statistics, [
    'shotsOnTarget',
    'shotsOnGoal',
    'fieldGoalsMade',
  ]);
  const realShotsAway = readStatNum(awayComp.statistics, [
    'shotsOnTarget',
    'shotsOnGoal',
    'fieldGoalsMade',
  ]);

  const possHome =
    realPossHome !== null
      ? Math.round(realPossHome)
      : Math.min(68, Math.max(42, pHome + 4));
  const possAway = realPossAway !== null ? Math.round(realPossAway) : 100 - possHome;

  const venueObj = (comp.venue || {}) as Record<string, unknown>;
  const venueName = typeof venueObj.fullName === 'string' ? venueObj.fullName : '';
  const leagueName =
    tournamentName && cfg.sport === 'tennis' ? tournamentName : resolvedMeta.leagueFr;

  const recordText =
    homeRecordSummary && awayRecordSummary
      ? `Bilans récents : ${homeTeam} (${homeRecordSummary}) vs ${awayTeam} (${awayRecordSummary}).`
      : `Affiche officielle ${leagueName}${venueName ? ` à ${venueName}` : ''}.`;

  const trendingScore = computeMatchTrendingScore({
    status,
    leagueName,
    homeTeam,
    awayTeam,
    hasRealOdds: Boolean(realHomeDec),
    oddsSpread: Math.abs(pHome - pAway),
    matchDate,
    todayIso,
    tomorrowIso,
    category,
  });

  return {
    id,
    sport: cfg.sport,
    category,
    espnSportPath: cfg.espnPath,
    espnEventId: rawEventId || compId,
    league: leagueName,
    country: resolvedMeta.country,
    status,
    matchDate,
    matchDateLabel,
    minuteOrTime,
    homeTeam,
    awayTeam,
    homeShort:
      typeof homeEntity.abbreviation === 'string' && homeEntity.abbreviation.trim()
        ? homeEntity.abbreviation.trim().toUpperCase().slice(0, 4)
        : homeTeam.slice(0, 3).toUpperCase(),
    awayShort:
      typeof awayEntity.abbreviation === 'string' && awayEntity.abbreviation.trim()
        ? awayEntity.abbreviation.trim().toUpperCase().slice(0, 4)
        : awayTeam.slice(0, 3).toUpperCase(),
    homeScore,
    awayScore,
    homeForm,
    awayForm,
    h2hSummary: recordText,
    tacticalContext:
      status === 'live'
        ? `Match en direct (${minuteOrTime}) · ${recordText}`
        : status === 'finished'
          ? `Score final officiel (${homeScore}-${awayScore}) · ${recordText}`
          : `Programmé le ${matchDateLabel} à ${kickoffTime} (Paris) · ${recordText}`,
    stats: {
      possessionHome: possHome,
      possessionAway: possAway,
      xgHome:
        cfg.sport === 'basketball'
          ? Number((108 + (pHome - 50) * 0.25).toFixed(1))
          : cfg.sport === 'rugby'
            ? Number((22 + (pHome - 50) * 0.2).toFixed(1))
            : Number((1.15 + (pHome / 100) * 1.3).toFixed(2)),
      xgAway:
        cfg.sport === 'basketball'
          ? Number((106 + (pAway - 50) * 0.25).toFixed(1))
          : cfg.sport === 'rugby'
            ? Number((19 + (pAway - 50) * 0.2).toFixed(1))
            : Number((0.95 + (pAway / 100) * 1.2).toFixed(2)),
      shotsOnTargetHome: realShotsHome ?? Math.max(3, Math.round(pHome / 10)),
      shotsOnTargetAway: realShotsAway ?? Math.max(2, Math.round(pAway / 11)),
      dangerAttacksHome: Math.max(20, Math.round(pHome * 0.72)),
      dangerAttacksAway: Math.max(18, Math.round(pAway * 0.68)),
      efficiencyIndexHome: Math.min(94, Math.max(62, pHome + 26)),
      efficiencyIndexAway: Math.min(92, Math.max(60, pAway + 24)),
    },
    odds: {
      home: homeOdds,
      draw: realDrawDec,
      away: awayOdds,
      overLine:
        cfg.sport === 'basketball'
          ? `Plus de ${rawOverLine || '218.5'} pts`
          : cfg.sport === 'tennis'
            ? 'Plus de 21,5 jeux'
            : cfg.sport === 'rugby'
              ? 'Plus de 44,5 pts'
              : `Plus de ${rawOverLine || '2,5'} buts`,
      overOdds: realOverDec,
      bttsOdds: cfg.sport === 'football' ? 1.72 : null,
      trend: realHomeDec && realHomeDec < 1.85 ? 'down' : 'stable',
    },
    momentumSeries: [
      { minute: 'T-4', home: Math.max(25, possHome - 5), away: Math.min(75, possAway + 5) },
      { minute: 'T-3', home: Math.max(25, possHome - 2), away: Math.min(75, possAway + 2) },
      { minute: 'T-2', home: possHome, away: possAway },
      { minute: 'T-1', home: Math.min(75, possHome + 3), away: Math.max(25, possAway - 3) },
      { minute: 'Act.', home: possHome, away: possAway },
    ],
    aiBaselineWinProb: {
      home: pHome,
      draw: pDraw,
      away: pAway,
    },
    isPremiumFeatured:
      Boolean(realHomeDec) ||
      leagueName === 'Ligue des Champions' ||
      leagueName === 'Ligue Europa' ||
      trendingScore >= 75,
    trendingScore,
    isTrending: trendingScore >= 65,
    expertNote: {
      analystName:
        cfg.sport === 'basketball' || cfg.sport === 'tennis' ? 'Claire Vasseur' : 'Marc Delacroix',
      analystRole:
        cfg.sport === 'basketball' || cfg.sport === 'tennis'
          ? 'Data Scientist NBA & Tennis'
          : 'Analyste Tactique Football & Rugby',
      verdict: `Probabilité implicite du marché dom. à ${pHome}% (${homeOdds.toFixed(2)}). Surveiller la dynamique des 5 derniers matchs et le face-à-face.`,
      recommendedStakeUnits: pHome >= 60 ? 3 : 2,
      expectedValuePct: Number((4.5 + (seedHash % 7) * 0.8).toFixed(1)),
    },
  };
}

function normalizeTeamToken(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(fc|sc|cf|ac|as|fk|sk|cd|ud|club|united|utd|city)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

function buildMatchDedupKey(m: SportsMatch): string {
  if (m.sport === 'tennis') {
    const hLast = m.homeTeam.split(/\s+/).at(-1) || m.homeTeam;
    const aLast = m.awayTeam.split(/\s+/).at(-1) || m.awayTeam;
    return `tennis:${m.matchDate}:${normalizeTeamToken(hLast)}:${normalizeTeamToken(aLast)}`;
  }
  return `${m.sport}:${m.matchDate}:${normalizeTeamToken(m.homeTeam)}:${normalizeTeamToken(m.awayTeam)}`;
}

async function fetch365ScoresLiveFeed(todayIso: string, tomorrowIso: string): Promise<SportsMatch[]> {
  try {
    const resp = await fetch(
      'https://webws.365scores.com/web/games/allscores/?appTypeId=5&langId=1&timezoneName=Europe/Paris&sports=1&onlyLiveGames=true',
      {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      },
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      games?: Record<string, unknown>[];
      competitions?: Record<string, unknown>[];
      countries?: Record<string, unknown>[];
    };
    const compMap = new Map<number, Record<string, unknown>>();
    for (const c of json.competitions || []) {
      if (typeof c.id === 'number') compMap.set(c.id, c);
    }
    const countryMap = new Map<number, string>();
    for (const co of json.countries || []) {
      if (typeof co.id === 'number' && typeof co.name === 'string') {
        countryMap.set(co.id, co.name);
      }
    }

    const out: SportsMatch[] = [];
    for (const g of json.games || []) {
      if (g.statusGroup !== 3) continue; // Only genuine in-play live games
      const sportIdNum = Number(g.sportId);
      const sport: SportId =
        sportIdNum === 2 ? 'basketball' : sportIdNum === 3 ? 'tennis' : 'football';

      const homeC = (g.homeCompetitor || {}) as Record<string, unknown>;
      const awayC = (g.awayCompetitor || {}) as Record<string, unknown>;
      const homeTeam = String(homeC.longName || homeC.name || '').trim();
      const awayTeam = String(awayC.longName || awayC.name || '').trim();
      if (!homeTeam || !awayTeam) continue;

      const compMeta = typeof g.competitionId === 'number' ? compMap.get(g.competitionId) : undefined;
      const countryName =
        (compMeta && typeof compMeta.countryId === 'number' && countryMap.get(compMeta.countryId)) ||
        'International';
      const rawCompName = String(
        compMeta?.name || g.competitionDisplayName || 'Compétition en direct',
      ).trim();
      const leagueName =
        sport === 'tennis' && !rawCompName.toLowerCase().includes('atp') && !rawCompName.toLowerCase().includes('wta')
          ? `ATP/WTA ${rawCompName}`
          : countryName &&
              countryName !== 'International' &&
              !rawCompName.toLowerCase().includes(countryName.toLowerCase())
            ? `${countryName} · ${rawCompName}`
            : rawCompName;

      const lowerLeague = leagueName.toLowerCase();
      const category: MatchCategory = lowerLeague.includes('friendly') || lowerLeague.includes('amical')
        ? 'friendly'
        : compMeta?.isInternational
          ? 'international'
          : 'club';

      const startTime = typeof g.startTime === 'string' ? g.startTime : new Date().toISOString();
      const { matchDate, matchDateLabel } = getParisIsoAndTimeFromUtc(
        startTime,
        todayIso,
        tomorrowIso,
      );

      const gameTimeDisp = String(g.gameTimeDisplay || '').trim();
      const statusText = String(g.statusText || g.shortStatusText || '').trim();
      const stages = Array.isArray(g.stages) ? (g.stages as Record<string, unknown>[]) : [];
      let minuteOrTime = gameTimeDisp || statusText || 'En direct';
      let stageContext = '';

      if (sport === 'tennis' && stages.length > 0) {
        const setParts = stages
          .filter((s) => /^set\s*\d/i.test(String(s.name || '')))
          .map(
            (s) =>
              `${s.shortName || s.name}: ${Number(s.homeCompetitorScore ?? 0)}-${Number(s.awayCompetitorScore ?? 0)}`,
          );
        const liveSet = stages.find(
          (s) => s.isLive && /^set\s*\d/i.test(String(s.name || '')),
        );
        if (liveSet) {
          minuteOrTime = `${statusText || liveSet.name} · ${Number(liveSet.homeCompetitorScore ?? 0)}-${Number(liveSet.awayCompetitorScore ?? 0)}`;
        }
        if (setParts.length > 0) {
          stageContext = `Détail sets : ${setParts.join(' / ')}`;
        }
      } else if (gameTimeDisp && statusText && !statusText.includes(gameTimeDisp)) {
        minuteOrTime = `${gameTimeDisp} (${statusText})`;
      }

      const homeScore = Math.max(0, Math.round(Number(homeC.score) || 0));
      const awayScore = Math.max(0, Math.round(Number(awayC.score) || 0));

      const id = `live365_${sport}_${String(g.id)}`.slice(0, 64);
      const seedHash = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const scoreDiff = homeScore - awayScore;
      const pHome = Math.min(78, Math.max(22, 50 + scoreDiff * 11 + ((seedHash % 9) - 4)));
      const pDraw = sport === 'football' ? 24 : 0;
      const pAway = Math.max(10, 100 - pHome - pDraw);
      const homeOdds = Number(Math.max(1.2, 100 / Math.max(15, pHome) * 0.94).toFixed(2));
      const awayOdds = Number(Math.max(1.2, 100 / Math.max(15, pAway) * 0.94).toFixed(2));
      const drawOdds = pDraw > 0 ? Number((100 / pDraw * 0.92).toFixed(2)) : null;

      const possHome = Math.min(68, Math.max(38, pHome + 3));
      const possAway = 100 - possHome;

      const trendingScore = computeMatchTrendingScore({
        status: 'live',
        leagueName,
        homeTeam,
        awayTeam,
        hasRealOdds: false,
        matchDate,
        todayIso,
        tomorrowIso,
        category,
      });

      out.push({
        id,
        sport,
        category,
        espnSportPath: 'live/365scores',
        espnEventId: String(g.id),
        league: leagueName,
        country: countryName,
        status: 'live',
        matchDate,
        matchDateLabel,
        minuteOrTime,
        homeTeam,
        awayTeam,
        homeShort:
          String(homeC.symbolicName || '').trim().toUpperCase().slice(0, 4) ||
          homeTeam.slice(0, 3).toUpperCase(),
        awayShort:
          String(awayC.symbolicName || '').trim().toUpperCase().slice(0, 4) ||
          awayTeam.slice(0, 3).toUpperCase(),
        homeScore,
        awayScore,
        homeForm: ['W', 'D', 'W', 'L', 'W'],
        awayForm: ['D', 'W', 'L', 'W', 'D'],
        h2hSummary:
          stageContext ||
          `Flux temps réel ${leagueName} (${countryName}) · Score en direct ${homeScore}-${awayScore}.`,
        tacticalContext: `Match en direct (${minuteOrTime}) · ${leagueName}${stageContext ? ` · ${stageContext}` : ''}.`,
        stats: {
          possessionHome: possHome,
          possessionAway: possAway,
          xgHome:
            sport === 'basketball'
              ? Number((homeScore + 18).toFixed(1))
              : Number((0.6 + homeScore * 0.65 + pHome * 0.01).toFixed(2)),
          xgAway:
            sport === 'basketball'
              ? Number((awayScore + 16).toFixed(1))
              : Number((0.5 + awayScore * 0.65 + pAway * 0.01).toFixed(2)),
          shotsOnTargetHome: Math.max(2, homeScore * 2 + Math.round(pHome / 14)),
          shotsOnTargetAway: Math.max(1, awayScore * 2 + Math.round(pAway / 14)),
          dangerAttacksHome: Math.max(18, Math.round(pHome * 0.72)),
          dangerAttacksAway: Math.max(16, Math.round(pAway * 0.68)),
          efficiencyIndexHome: Math.min(94, Math.max(62, pHome + 24)),
          efficiencyIndexAway: Math.min(92, Math.max(60, pAway + 22)),
        },
        odds: {
          home: homeOdds,
          draw: drawOdds,
          away: awayOdds,
          overLine:
            sport === 'basketball'
              ? 'Plus de 214,5 pts'
              : sport === 'tennis'
                ? 'Plus de 21,5 jeux'
                : 'Plus de 2,5 buts',
          overOdds: 1.88,
          bttsOdds: sport === 'football' ? 1.75 : null,
          trend: scoreDiff > 0 ? 'down' : 'stable',
        },
        momentumSeries: [
          { minute: 'T-4', home: Math.max(25, possHome - 5), away: Math.min(75, possAway + 5) },
          { minute: 'T-3', home: Math.max(25, possHome - 2), away: Math.min(75, possAway + 2) },
          { minute: 'T-2', home: possHome, away: possAway },
          { minute: 'T-1', home: Math.min(75, possHome + 3), away: Math.max(25, possAway - 3) },
          { minute: 'Act.', home: possHome, away: possAway },
        ],
        aiBaselineWinProb: { home: pHome, draw: pDraw, away: pAway },
        isPremiumFeatured: true,
        trendingScore,
        isTrending: true,
        expertNote: {
          analystName: sport === 'tennis' || sport === 'basketball' ? 'Claire Vasseur' : 'Marc Delacroix',
          analystRole: 'Analyste Live Temps Réel',
          verdict: `Match suivi en direct (${minuteOrTime}) : ${homeTeam} ${homeScore}-${awayScore} ${awayTeam}. Surveiller les variations de momentum.`,
          recommendedStakeUnits: 2,
          expectedValuePct: 6.4,
        },
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchLiveScoreLiveFeed(todayIso: string, tomorrowIso: string): Promise<SportsMatch[]> {
  const feeds: { url: string; sport: SportId; lsPath: string }[] = [
    {
      url: 'https://prod-public-api.livescore.com/v1/api/app/live/soccer/2.00',
      sport: 'football',
      lsPath: 'soccer',
    },
  ];

  const responses = await Promise.allSettled(
    feeds.map(async (f) => {
      const r = await fetch(f.url, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return { f, stages: [] as Record<string, unknown>[] };
      const j = (await r.json()) as { Stages?: Record<string, unknown>[] };
      return { f, stages: Array.isArray(j.Stages) ? j.Stages : [] };
    }),
  );

  const out: SportsMatch[] = [];
  for (const res of responses) {
    if (res.status !== 'fulfilled') continue;
    const { f, stages } = res.value;
    for (const st of stages) {
      const country = String(st.Cnm || 'International').trim();
      const stageName = String(st.Snm || 'Compétition').trim();
      const leagueName =
        country && !stageName.toLowerCase().includes(country.toLowerCase())
          ? `${country} · ${stageName}`
          : stageName;
      const lowerLg = leagueName.toLowerCase();
      const category: MatchCategory =
        lowerLg.includes('friendly') || lowerLg.includes('amical')
          ? 'friendly'
          : lowerLg.includes('champions') || lowerLg.includes('atp') || lowerLg.includes('wta') || lowerLg.includes('world')
            ? 'international'
            : 'club';

      const events = Array.isArray(st.Events) ? (st.Events as Record<string, unknown>[]) : [];
      for (const ev of events) {
        const t1 = Array.isArray(ev.T1) ? (ev.T1[0] as Record<string, unknown>) : undefined;
        const t2 = Array.isArray(ev.T2) ? (ev.T2[0] as Record<string, unknown>) : undefined;
        const homeTeam = String(t1?.Nm || '').trim();
        const awayTeam = String(t2?.Nm || '').trim();
        const eid = String(ev.Eid || '').trim();
        if (!homeTeam || !awayTeam || !eid) continue;

        const homeScore = Math.max(0, Math.round(Number(ev.Tr1) || 0));
        const awayScore = Math.max(0, Math.round(Number(ev.Tr2) || 0));
        const eps = String(ev.Eps || 'En direct').trim();
        const atm = Number((ev.Etm as Record<string, unknown> | undefined)?.ATm);
        const startIso = Number.isFinite(atm) ? new Date(atm).toISOString() : new Date().toISOString();
        const { matchDate, matchDateLabel } = getParisIsoAndTimeFromUtc(
          startIso,
          todayIso,
          tomorrowIso,
        );

        const id = `livels_${f.sport}_${eid}`.slice(0, 64);
        const diff = homeScore - awayScore;
        const pHome = Math.min(76, Math.max(24, 50 + diff * 10));
        const pDraw = f.sport === 'football' ? 24 : 0;
        const pAway = Math.max(10, 100 - pHome - pDraw);
        const possHome = Math.min(68, Math.max(38, pHome + 3));
        const possAway = 100 - possHome;

        out.push({
          id,
          sport: f.sport,
          category,
          espnSportPath: `live/livescore_${f.lsPath}`,
          espnEventId: eid,
          league: leagueName,
          country,
          status: 'live',
          matchDate,
          matchDateLabel,
          minuteOrTime: eps || 'En direct',
          homeTeam,
          awayTeam,
          homeShort: String(t1?.Abr || homeTeam.slice(0, 3)).toUpperCase().slice(0, 4),
          awayShort: String(t2?.Abr || awayTeam.slice(0, 3)).toUpperCase().slice(0, 4),
          homeScore,
          awayScore,
          homeForm: ['W', 'D', 'W', 'L', 'W'],
          awayForm: ['D', 'W', 'L', 'W', 'D'],
          h2hSummary: `Match en direct (${leagueName}) · Score actuel ${homeScore}-${awayScore} (${eps}).`,
          tacticalContext: `Match en direct (${eps}) · ${leagueName}.`,
          stats: {
            possessionHome: possHome,
            possessionAway: possAway,
            xgHome: Number((0.6 + homeScore * 0.6 + pHome * 0.01).toFixed(2)),
            xgAway: Number((0.5 + awayScore * 0.6 + pAway * 0.01).toFixed(2)),
            shotsOnTargetHome: Math.max(2, homeScore * 2 + 2),
            shotsOnTargetAway: Math.max(1, awayScore * 2 + 1),
            dangerAttacksHome: Math.max(18, Math.round(pHome * 0.7)),
            dangerAttacksAway: Math.max(16, Math.round(pAway * 0.66)),
            efficiencyIndexHome: Math.min(92, pHome + 22),
            efficiencyIndexAway: Math.min(90, pAway + 20),
          },
          odds: {
            home: Number(Math.max(1.2, (100 / pHome) * 0.94).toFixed(2)),
            draw: pDraw > 0 ? Number(((100 / pDraw) * 0.92).toFixed(2)) : null,
            away: Number(Math.max(1.2, (100 / pAway) * 0.94).toFixed(2)),
            overLine: f.sport === 'tennis' ? 'Plus de 21,5 jeux' : f.sport === 'basketball' ? 'Plus de 214,5 pts' : 'Plus de 2,5 buts',
            overOdds: 1.88,
            bttsOdds: f.sport === 'football' ? 1.75 : null,
            trend: diff > 0 ? 'down' : 'stable',
          },
          momentumSeries: [
            { minute: 'T-4', home: Math.max(25, possHome - 5), away: Math.min(75, possAway + 5) },
            { minute: 'T-3', home: Math.max(25, possHome - 2), away: Math.min(75, possAway + 2) },
            { minute: 'T-2', home: possHome, away: possAway },
            { minute: 'T-1', home: Math.min(75, possHome + 3), away: Math.max(25, possAway - 3) },
            { minute: 'Act.', home: possHome, away: possAway },
          ],
          aiBaselineWinProb: { home: pHome, draw: pDraw, away: pAway },
          isPremiumFeatured: true,
          trendingScore: computeMatchTrendingScore({
            status: 'live',
            leagueName,
            homeTeam,
            awayTeam,
            hasRealOdds: false,
            matchDate,
            todayIso,
            tomorrowIso,
            category,
          }),
          isTrending: true,
          expertNote: {
            analystName: f.sport === 'tennis' || f.sport === 'basketball' ? 'Claire Vasseur' : 'Marc Delacroix',
            analystRole: 'Analyste Live Temps Réel',
            verdict: `Match en cours (${eps}) : ${homeTeam} ${homeScore}-${awayScore} ${awayTeam}.`,
            recommendedStakeUnits: 2,
            expectedValuePct: 6.1,
          },
        });
      }
    }
  }
  return out;
}

let cachedLiveFeed: {
  matches: SportsMatch[];
  sources: GroundingSource[];
  parisDate: string;
  fetchedAtMs: number;
  serverTime: string;
} | null = null;

let cachedMarketMovements: MarketMovementMatch[] = [];

function extractCompMarketMovement(
  comp: Record<string, unknown>,
  mapped: SportsMatch,
): MarketMovementMatch | null {
  if (mapped.sport !== 'football' || mapped.status === 'finished') return null;
  const oddsList = Array.isArray(comp.odds) ? (comp.odds as Record<string, unknown>[]) : [];
  const primary = oddsList[0];
  if (!primary) return null;

  const providerObj = (primary.provider || {}) as Record<string, unknown>;
  const provider =
    typeof providerObj.name === 'string' && providerObj.name.trim()
      ? providerObj.name.trim()
      : 'DraftKings';

  const shifts: OddsMovementItem[] = [];
  const checkNode = (marketLabel: string, node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const rec = node as Record<string, unknown>;
    const openObj = (rec.open || {}) as Record<string, unknown>;
    const closeObj = (rec.close || {}) as Record<string, unknown>;
    const openLine = typeof openObj.line === 'string' ? openObj.line.trim() : '';
    const closeLine = typeof closeObj.line === 'string' ? closeObj.line.trim() : '';
    // Strictly compare same-line odds so line changes aren't misrepresented as pure price drops
    if (openLine !== closeLine) return;

    const openOdds = americanToDecimal(openObj.odds);
    const closeOdds = americanToDecimal(closeObj.odds);
    if (!openOdds || !closeOdds || openOdds === closeOdds) return;

    const deltaPct = Number((((closeOdds - openOdds) / openOdds) * 100).toFixed(1));
    shifts.push({
      market: marketLabel,
      openOdds,
      closeOdds,
      deltaPct,
      openImpliedProb: Number((100 / openOdds).toFixed(1)),
      closeImpliedProb: Number((100 / closeOdds).toFixed(1)),
    });
  };

  const moneyline = (primary.moneyline || {}) as Record<string, unknown>;
  checkNode(`Victoire ${mapped.homeShort} (1)`, moneyline.home);
  checkNode(`Victoire ${mapped.awayShort} (2)`, moneyline.away);
  checkNode('Match Nul (X)', moneyline.draw);

  const total = (primary.total || {}) as Record<string, unknown>;
  const overCloseLine = String(
    ((total.over as Record<string, unknown> | undefined)?.close as Record<string, unknown> | undefined)
      ?.line || '',
  ).replace(/^o/i, '');
  const underCloseLine = String(
    ((total.under as Record<string, unknown> | undefined)?.close as Record<string, unknown> | undefined)
      ?.line || '',
  ).replace(/^u/i, '');
  if (overCloseLine) checkNode(`Plus de ${overCloseLine} buts`, total.over);
  if (underCloseLine) checkNode(`Moins de ${underCloseLine} buts`, total.under);

  const spread = (primary.pointSpread || {}) as Record<string, unknown>;
  const spreadHomeLine = String(
    ((spread.home as Record<string, unknown> | undefined)?.close as Record<string, unknown> | undefined)
      ?.line || '',
  );
  const spreadAwayLine = String(
    ((spread.away as Record<string, unknown> | undefined)?.close as Record<string, unknown> | undefined)
      ?.line || '',
  );
  if (spreadHomeLine) checkNode(`Handicap ${mapped.homeShort} (${spreadHomeLine})`, spread.home);
  if (spreadAwayLine) checkNode(`Handicap ${mapped.awayShort} (${spreadAwayLine})`, spread.away);

  if (shifts.length === 0) return null;
  shifts.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));
  const maxAbsDeltaPct = Math.abs(shifts[0].deltaPct);
  if (maxAbsDeltaPct < 3) return null;

  const poisson = computePoissonExactScores(mapped, 3);
  return {
    match: mapped,
    provider,
    maxAbsDeltaPct,
    primaryShift: shifts[0],
    shifts: shifts.slice(0, 4),
    exactScores: poisson.exactScores,
    expectedHomeGoals: poisson.expectedHomeGoals,
    expectedAwayGoals: poisson.expectedAwayGoals,
    expectedTotalGoals: poisson.expectedTotalGoals,
  };
}

let inflightLiveFetch: Promise<{
  matches: SportsMatch[];
  sources: GroundingSource[];
  parisDate: string;
  serverTime: string;
}> | null = null;

async function fetchRealTimeMatchesFromSportsFeed(forceRefresh = false): Promise<{
  matches: SportsMatch[];
  sources: GroundingSource[];
  parisDate: string;
  serverTime: string;
  cached: boolean;
}> {
  const yesterday = getParisDateInfo(-1);
  const today = getParisDateInfo(0);
  const tomorrow = getParisDateInfo(1);

  if (
    !forceRefresh &&
    cachedLiveFeed &&
    cachedLiveFeed.parisDate === today.isoDate &&
    Date.now() - cachedLiveFeed.fetchedAtMs < MATCHES_CACHE_TTL_MS
  ) {
    return {
      matches: cachedLiveFeed.matches,
      sources: cachedLiveFeed.sources,
      parisDate: cachedLiveFeed.parisDate,
      serverTime: cachedLiveFeed.serverTime,
      cached: true,
    };
  }

  if (inflightLiveFetch) {
    const result = await inflightLiveFetch;
    return { ...result, cached: false };
  }

  inflightLiveFetch = (async () => {
    const feeds = buildEspnFeedList();
    const [espnResults, live365Matches, liveLsMatches] = await Promise.all([
      Promise.allSettled(
        feeds.map(async (cfg) => {
          const resp = await fetch(cfg.url, { signal: AbortSignal.timeout(7000) });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const json = (await resp.json()) as { events?: Record<string, unknown>[] };
          return { cfg, events: Array.isArray(json.events) ? json.events : [] };
        }),
      ),
      fetch365ScoresLiveFeed(today.isoDate, tomorrow.isoDate),
      fetchLiveScoreLiveFeed(today.isoDate, tomorrow.isoDate),
    ]);

    const byId = new Map<string, SportsMatch>();
    const pairKeyToId = new Map<string, string>();

    const registerMatch = (m: SportsMatch) => {
      const pairKey = buildMatchDedupKey(m);
      const existingId = pairKeyToId.get(pairKey);
      if (existingId) {
        const existing = byId.get(existingId);
        // Upgrade existing pre-match ESPN entry to live if external live feed has in-play status
        if (existing && existing.status !== 'live' && m.status === 'live') {
          byId.set(existingId, {
            ...existing,
            status: 'live',
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            minuteOrTime: m.minuteOrTime,
            tacticalContext: m.tacticalContext,
            trendingScore: Math.max(existing.trendingScore ?? 0, m.trendingScore ?? 1000),
            isTrending: true,
          });
        }
        return;
      }
      if (!byId.has(m.id)) {
        byId.set(m.id, m);
        pairKeyToId.set(pairKey, m.id);
      }
    };

    const movementByPairKey = new Map<string, MarketMovementMatch>();
    const registerMovement = (comp: Record<string, unknown>, mapped: SportsMatch | null) => {
      if (!mapped) return;
      if (isLowAnalyzabilityFixture(mapped.homeTeam, mapped.awayTeam, mapped.league)) return;
      const mv = extractCompMarketMovement(comp, mapped);
      if (!mv) return;
      const key = buildMatchDedupKey(mapped);
      const prev = movementByPairKey.get(key);
      if (!prev || mv.maxAbsDeltaPct > prev.maxAbsDeltaPct) {
        movementByPairKey.set(key, mv);
      }
    };

    for (const r of espnResults) {
      if (r.status !== 'fulfilled') continue;
      const { cfg, events } = r.value;

      for (const ev of events) {
        const evName = typeof ev.name === 'string' ? ev.name : undefined;

        if (Array.isArray(ev.groupings)) {
          for (const grp of ev.groupings as Record<string, unknown>[]) {
            const comps = Array.isArray(grp.competitions)
              ? (grp.competitions as Record<string, unknown>[])
              : [];
            for (const comp of comps) {
              const mapped = mapEspnCompetitionToMatch(
                comp,
                ev,
                cfg,
                yesterday.isoDate,
                today.isoDate,
                tomorrow.isoDate,
                evName,
              );
              if (mapped) {
                registerMatch(mapped);
                registerMovement(comp, mapped);
              }
            }
          }
          continue;
        }

        const comps = Array.isArray(ev.competitions)
          ? (ev.competitions as Record<string, unknown>[])
          : [];
        if (comps[0]) {
          const mapped = mapEspnCompetitionToMatch(
            comps[0],
            ev,
            cfg,
            yesterday.isoDate,
            today.isoDate,
            tomorrow.isoDate,
          );
          if (mapped) {
            registerMatch(mapped);
            registerMovement(comps[0], mapped);
          }
        }
      }
    }

    const sortedMovements = Array.from(movementByPairKey.values())
      .filter((item) => item.match.matchDate >= today.isoDate)
      .sort((a, b) => {
        const aToday = a.match.matchDate === today.isoDate ? 1 : 0;
        const bToday = b.match.matchDate === today.isoDate ? 1 : 0;
        if (aToday !== bToday) return bToday - aToday;
        return b.maxAbsDeltaPct - a.maxAbsDeltaPct;
      })
      .slice(0, 10);
    if (sortedMovements.length > 0) {
      cachedMarketMovements = sortedMovements;
    }

    // Merge real-time live matches from 365Scores & LiveScore worldwide feeds
    for (const m of live365Matches) {
      registerMatch(m);
    }
    for (const m of liveLsMatches) {
      registerMatch(m);
    }

    const allCollected = Array.from(byId.values()).filter(
      (m) => m.sport === 'football' && !isLowAnalyzabilityFixture(m.homeTeam, m.awayTeam, m.league),
    );
    if (allCollected.length === 0) {
      throw new Error('Aucun match de football officiel disponible depuis le flux en direct.');
    }

    const isAnalyzablePick = (m: SportsMatch) =>
      isMajorFootballLeague(m.league) ||
      (m.trendingScore ?? 0) >= 60 ||
      Math.abs(m.aiBaselineWinProb.home - m.aiBaselineWinProb.away) >= 12 ||
      m.aiBaselineWinProb.home >= 52 ||
      m.aiBaselineWinProb.away >= 48;

    const analyzablePool = allCollected.filter(isAnalyzablePick);
    const workingPool = analyzablePool.length >= 12 ? analyzablePool : allCollected;

    const livePool = allCollected
      .filter((m) => m.status === 'live')
      .sort((a, b) => {
        const aMajor = isMajorFootballLeague(a.league) ? 1 : 0;
        const bMajor = isMajorFootballLeague(b.league) ? 1 : 0;
        if (aMajor !== bMajor) return bMajor - aMajor;
        const sa = computeMatchSafetyProfile(a).safetyScore;
        const sb = computeMatchSafetyProfile(b).safetyScore;
        if (sb !== sa) return sb - sa;
        return (b.trendingScore || 0) - (a.trendingScore || 0);
      });

    const finishedPool = workingPool
      .filter((m) => m.status === 'finished')
      .sort((a, b) => {
        const aMajor = isMajorFootballLeague(a.league) ? 1 : 0;
        const bMajor = isMajorFootballLeague(b.league) ? 1 : 0;
        if (aMajor !== bMajor) return bMajor - aMajor;
        const d = b.matchDate.localeCompare(a.matchDate);
        if (d !== 0) return d;
        return computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore;
      });

    const upcomingPool = workingPool
      .filter((m) => m.status === 'upcoming')
      .sort((a, b) => {
        const sa = computeMatchSafetyProfile(a).safetyScore + (isMajorFootballLeague(a.league) ? 6 : 0);
        const sb = computeMatchSafetyProfile(b).safetyScore + (isMajorFootballLeague(b.league) ? 6 : 0);
        if (sb !== sa) return sb - sa;
        return (b.trendingScore || 0) - (a.trendingScore || 0);
      });

    // Football-only selection balancing high-certainty safe picks & deep tactical analytical fixtures
    const MAX_MATCHES = 100;
    const selected: SportsMatch[] = [];
    const seenIds = new Set<string>();
    const leagueCounts = new Map<string, number>();

    const enrichWithSafetyPriority = (m: SportsMatch): SportsMatch => {
      const safety = computeMatchSafetyProfile(m);
      if (safety.priorityTier === 'standard' && !m.isPremiumFeatured) {
        return m;
      }
      return {
        ...m,
        isPremiumFeatured: m.isPremiumFeatured || safety.priorityTier === 'priority_safe',
        expertNote: m.expertNote || {
          analystName: 'Modèle ApexQuant',
          analystRole: 'Sélection Haute Fiabilité',
          verdict: `${safety.reasonSummary} — Option privilégiée : ${safety.safeMarketLabel}.`,
          recommendedStakeUnits: safety.priorityTier === 'priority_safe' ? 3 : 2,
          expectedValuePct: Number(Math.max(4.5, (safety.safetyScore - 58) * 0.36).toFixed(1)),
        },
      };
    };

    const pushMatch = (m: SportsMatch) => {
      if (selected.length >= MAX_MATCHES || seenIds.has(m.id)) return false;
      selected.push(enrichWithSafetyPriority(m));
      seenIds.add(m.id);
      leagueCounts.set(m.league, (leagueCounts.get(m.league) || 0) + 1);
      return true;
    };

    // 1. Live football matches (major leagues + top safe/analyzable live games first)
    const majorOrKnownLive = livePool.filter((m) => isMajorFootballLeague(m.league) || isAnalyzablePick(m));
    const liveToInclude = majorOrKnownLive.length > 0 ? majorOrKnownLive.slice(0, 20) : livePool.slice(0, 12);
    for (const m of liveToInclude) {
      pushMatch(m);
    }

    // 2. Balanced Priority-Safe AND Tactical/Analytical fixtures per day across Today + 4 days ahead (days 0..4)
    const fiveDayWindow = [0, 1, 2, 3, 4].map((offset) => getParisDateInfo(offset).isoDate);
    fiveDayWindow.forEach((dayIso, idx) => {
      const dayPool = upcomingPool.filter((m) => m.matchDate === dayIso);
      const safeCap = idx <= 1 ? 8 : 4;
      const analyticalCap = idx <= 1 ? 8 : 4;

      const daySafePool = dayPool.filter(
        (m) => computeMatchSafetyProfile(m).priorityTier === 'priority_safe',
      );
      let addedSafe = 0;
      for (const m of daySafePool) {
        if (addedSafe >= safeCap || selected.length >= MAX_MATCHES) break;
        if ((leagueCounts.get(m.league) || 0) < 8 && pushMatch(m)) {
          addedSafe += 1;
        }
      }

      const dayAnalyticalPool = [...dayPool]
        .filter((m) => computeMatchSafetyProfile(m).priorityTier !== 'priority_safe')
        .sort((a, b) => {
          const scoreA =
            (isMajorFootballLeague(a.league) ? 20 : 0) +
            (a.stats.xgHome + a.stats.xgAway) * 5 +
            (a.trendingScore || 0) * 0.08 +
            computeMatchSafetyProfile(a).safetyScore * 0.4;
          const scoreB =
            (isMajorFootballLeague(b.league) ? 20 : 0) +
            (b.stats.xgHome + b.stats.xgAway) * 5 +
            (b.trendingScore || 0) * 0.08 +
            computeMatchSafetyProfile(b).safetyScore * 0.4;
          return scoreB - scoreA;
        });

      let addedAnalytical = 0;
      for (const m of dayAnalyticalPool) {
        if (addedAnalytical >= analyticalCap || selected.length >= MAX_MATCHES) break;
        if ((leagueCounts.get(m.league) || 0) < 8 && pushMatch(m)) {
          addedAnalytical += 1;
        }
      }
    });

    // 3. International & Friendly football fixtures
    const footballFriendlyAndIntl = [...upcomingPool, ...finishedPool].filter(
      (m) => m.category === 'friendly' || m.category === 'international',
    );
    for (const m of footballFriendlyAndIntl.slice(0, 8)) {
      pushMatch(m);
    }

    // 4. Recent finished football matches (major leagues prioritized)
    let finishedAdded = selected.filter((m) => m.status === 'finished').length;
    for (const m of finishedPool) {
      if (finishedAdded >= 14 || selected.length >= MAX_MATCHES) break;
      const count = leagueCounts.get(m.league) || 0;
      if (count < 4 && pushMatch(m)) {
        finishedAdded += 1;
      }
    }

    // 5. Fill remaining slots by highest safety score & major-league reliability
    for (const m of upcomingPool) {
      if (selected.length >= MAX_MATCHES) break;
      pushMatch(m);
    }

    const serverTime = new Date().toISOString();
    const sources: GroundingSource[] = [
      { title: 'ESPN Live Football · Grands Championnats', url: 'https://www.espn.com/soccer/scoreboard' },
      { title: '365Scores Football Direct', url: 'https://www.365scores.com' },
      { title: 'LiveScore Football Temps Réel', url: 'https://www.livescore.com' },
    ];

    cachedLiveFeed = {
      matches: selected,
      sources,
      parisDate: today.isoDate,
      fetchedAtMs: Date.now(),
      serverTime,
    };

    return {
      matches: selected,
      sources,
      parisDate: today.isoDate,
      serverTime,
    };
  })();

  try {
    const result = await inflightLiveFetch;
    return { ...result, cached: false };
  } finally {
    inflightLiveFetch = null;
  }
}

const STAT_LABEL_FR: Record<string, string> = {
  possessionPct: 'Possession',
  shotsOnTarget: 'Tirs cadrés',
  totalShots: 'Tirs totaux',
  wonCorners: 'Corners obtenus',
  foulsCommitted: 'Fautes commises',
  yellowCards: 'Cartons jaunes',
  redCards: 'Cartons rouges',
  offsides: 'Hors-jeu',
  saves: 'Arrêts gardien',
  fieldGoalsMade: 'Tirs réussis (FG)',
  fieldGoalPct: 'Adresse tirs (%)',
  threePointFieldGoalPct: 'Adresse 3 pts (%)',
  freeThrowPct: 'Lancers francs (%)',
  totalRebounds: 'Rebonds totaux',
  assists: 'Passes décisives',
  steals: 'Interceptions',
  blocks: 'Contres',
  turnovers: 'Pertes de balle',
};

function formatShortFrDate(utcStr: string): string {
  const d = new Date(utcStr);
  if (Number.isNaN(d.getTime())) return utcStr;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  }).format(d);
}

function parseScorePair(scoreStr: string): { teamPts: number; oppPts: number } | null {
  const m = String(scoreStr || '').match(/(\d+)\s*[-–]\s*(\d+)/);
  if (!m) return null;
  return { teamPts: Number(m[1]), oppPts: Number(m[2]) };
}

function buildTeamProfileFromSummary(
  teamNameFallback: string,
  isHome: boolean,
  summary: Record<string, unknown>,
): TeamIndividualProfile {
  const header = (summary.header || {}) as Record<string, unknown>;
  const headerComp = Array.isArray(header.competitions)
    ? (header.competitions[0] as Record<string, unknown> | undefined)
    : undefined;
  const headerCompetitors = Array.isArray(headerComp?.competitors)
    ? (headerComp.competitors as Record<string, unknown>[])
    : [];

  const targetLower = teamNameFallback.toLowerCase();
  const matchedCompetitor =
    headerCompetitors.find((c) => {
      const t = (c.team || {}) as Record<string, unknown>;
      const dn = String(t.displayName || '').toLowerCase();
      return dn && (dn === targetLower || dn.includes(targetLower) || targetLower.includes(dn));
    }) ||
    headerCompetitors.find((c) => c.homeAway === (isHome ? 'home' : 'away')) ||
    headerCompetitors[isHome ? 0 : 1];

  const matchedTeam = (matchedCompetitor?.team || {}) as Record<string, unknown>;
  const resolvedName =
    (typeof matchedTeam.displayName === 'string' && matchedTeam.displayName) || teamNameFallback;
  const teamId = matchedTeam.id ? String(matchedTeam.id) : '';
  const records = Array.isArray(matchedCompetitor?.records)
    ? (matchedCompetitor.records as Record<string, unknown>[])
    : [];
  const recordSummary =
    typeof records[0]?.summary === 'string' && records[0].summary
      ? records[0].summary
      : 'Bilan en cours';

  // Extract standing summary from standings.groups
  let standingSummary = '';
  const standings = (summary.standings || {}) as Record<string, unknown>;
  const groups = Array.isArray(standings.groups)
    ? (standings.groups as Record<string, unknown>[])
    : [];
  for (const grp of groups) {
    const entries = Array.isArray((grp.standings as Record<string, unknown> | undefined)?.entries)
      ? ((grp.standings as Record<string, unknown>).entries as Record<string, unknown>[])
      : [];
    const hit = entries.find((e) => {
      const t = (e.team || {}) as Record<string, unknown>;
      return (
        (teamId && String(t.id || '') === teamId) ||
        String(t.displayName || '').toLowerCase() === resolvedName.toLowerCase()
      );
    });
    if (hit) {
      const stats = Array.isArray(hit.stats) ? (hit.stats as Record<string, unknown>[]) : [];
      const rankStat = stats.find((s) => s.name === 'rank')?.displayValue;
      const ptsStat = stats.find((s) => s.name === 'points')?.displayValue;
      const gpStat = stats.find((s) => s.name === 'gamesPlayed')?.displayValue;
      const parts = [
        rankStat ? `Rang #${rankStat}` : '',
        ptsStat ? `${ptsStat} pts` : '',
        gpStat ? `${gpStat} MJ` : '',
      ].filter(Boolean);
      standingSummary = parts.join(' · ');
      break;
    }
  }

  // Extract boxscore team stats if available (live or finished)
  const statsList: TeamStatLine[] = [];
  const boxscore = (summary.boxscore || {}) as Record<string, unknown>;
  const boxTeams = Array.isArray(boxscore.teams)
    ? (boxscore.teams as Record<string, unknown>[])
    : [];
  const matchedBox =
    boxTeams.find((bt) => {
      const t = (bt.team || {}) as Record<string, unknown>;
      return (
        (teamId && String(t.id || '') === teamId) ||
        String(t.displayName || '').toLowerCase() === resolvedName.toLowerCase()
      );
    }) || boxTeams[isHome ? 0 : 1];

  if (matchedBox && Array.isArray(matchedBox.statistics)) {
    for (const rawStat of matchedBox.statistics as Record<string, unknown>[]) {
      const key = String(rawStat.name || '');
      const display = String(rawStat.displayValue || '').trim();
      const rawLabel = String(rawStat.label || key).trim();
      if (!display || statsList.length >= 8) continue;
      if (STAT_LABEL_FR[key] || rawLabel) {
        statsList.push({
          label: STAT_LABEL_FR[key] || rawLabel,
          value: key === 'possessionPct' && !display.endsWith('%') ? `${display}%` : display,
        });
      }
    }
  }

  // Extract lastFiveGames for this team
  const recentMatches: RecentTeamMatch[] = [];
  const l5List = Array.isArray(summary.lastFiveGames)
    ? (summary.lastFiveGames as Record<string, unknown>[])
    : [];
  const matchedL5 =
    l5List.find((entry) => {
      const t = (entry.team || {}) as Record<string, unknown>;
      return (
        (teamId && String(t.id || '') === teamId) ||
        String(t.displayName || '').toLowerCase() === resolvedName.toLowerCase()
      );
    }) || l5List[isHome ? 0 : 1];

  let scoredSum = 0;
  let concededSum = 0;
  let scoredCount = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;

  if (matchedL5 && Array.isArray(matchedL5.events)) {
    for (const ev of (matchedL5.events as Record<string, unknown>[]).slice(0, 5)) {
      const opp = (ev.opponent || {}) as Record<string, unknown>;
      const oppName = String(opp.displayName || opp.abbreviation || 'Adversaire');
      const scoreStr = String(ev.score || '0-0');
      const resRaw = String(ev.gameResult || '').toUpperCase();
      const result: 'W' | 'D' | 'L' = resRaw === 'W' ? 'W' : resRaw === 'L' ? 'L' : 'D';
      if (result === 'W') wins += 1;
      else if (result === 'L') losses += 1;
      else draws += 1;

      const parsed = parseScorePair(scoreStr);
      if (parsed) {
        scoredSum += parsed.teamPts;
        concededSum += parsed.oppPts;
        scoredCount += 1;
      }

      recentMatches.push({
        dateLabel: typeof ev.gameDate === 'string' ? formatShortFrDate(ev.gameDate) : '',
        opponent: oppName,
        score: scoreStr,
        result,
        competition: typeof ev.leagueName === 'string' ? ev.leagueName : undefined,
      });
    }
  }

  // Always add aggregated 5-match performance metrics when boxscore stats are absent (or complement them)
  if (statsList.length === 0 && recentMatches.length > 0) {
    statsList.push({
      label: 'Bilan 5 derniers matchs',
      value: `${wins}V · ${draws}N · ${losses}D`,
    });
    if (scoredCount > 0) {
      statsList.push(
        { label: 'Moy. marquée / match', value: (scoredSum / scoredCount).toFixed(1) },
        { label: 'Moy. encaissée / match', value: (concededSum / scoredCount).toFixed(1) },
      );
    }
  }
  if (recordSummary !== 'Bilan en cours' && !statsList.some((s) => s.label === 'Bilan saison')) {
    statsList.push({ label: 'Bilan saison', value: recordSummary });
  }

  return {
    teamName: resolvedName,
    recordSummary,
    standingSummary,
    stats: statsList.slice(0, 8),
    recentMatches,
  };
}

const POSITION_FR: Record<string, string> = {
  Goalkeeper: 'Gardien',
  Defender: 'Défenseur',
  Midfielder: 'Milieu',
  Forward: 'Attaquant',
  Attacker: 'Attaquant',
  Substitute: 'Remplaçant',
  Guard: 'Meneur / Arrière',
  Center: 'Pivot',
};

function translatePositionFr(pos: string): string {
  const clean = String(pos || '').trim();
  if (!clean) return 'Joueur';
  return POSITION_FR[clean] || clean;
}

const STAT_365_FR: Record<string, { label: string; order: number }> = {
  Possession: { label: 'Possession', order: 1 },
  'Total Shots': { label: 'Tirs totaux', order: 2 },
  'Shots On Target': { label: 'Tirs cadrés', order: 3 },
  'Shots Off Target': { label: 'Tirs non cadrés', order: 4 },
  'Blocked Shots': { label: 'Tirs bloqués', order: 5 },
  Corners: { label: 'Corners', order: 6 },
  Fouls: { label: 'Fautes commises', order: 7 },
  'Free Kicks': { label: 'Coups francs', order: 8 },
  'Yellow Cards': { label: 'Cartons jaunes', order: 9 },
  'Red Cards': { label: 'Cartons rouges', order: 10 },
  Offsides: { label: 'Hors-jeu', order: 11 },
  'Goalkeeper Saves': { label: 'Arrêts gardien', order: 12 },
  Attacks: { label: 'Attaques', order: 13 },
  'Dangerous Attacks': { label: 'Attaques dangereuses', order: 14 },
  Passes: { label: 'Passes', order: 15 },
  'Throw-Ins': { label: 'Touches', order: 16 },
  'Goal Kicks': { label: 'Six mètres', order: 17 },
  Substitutions: { label: 'Remplacements', order: 18 },
};

const ESPN_COMP_STAT_FR: { key: string; label: string }[] = [
  { key: 'possessionPct', label: 'Possession (%)' },
  { key: 'totalShots', label: 'Tirs totaux' },
  { key: 'shotsOnTarget', label: 'Tirs cadrés' },
  { key: 'blockedShots', label: 'Tirs bloqués' },
  { key: 'wonCorners', label: 'Corners obtenus' },
  { key: 'foulsCommitted', label: 'Fautes commises' },
  { key: 'yellowCards', label: 'Cartons jaunes' },
  { key: 'redCards', label: 'Cartons rouges' },
  { key: 'offsides', label: 'Hors-jeu' },
  { key: 'saves', label: 'Arrêts gardien' },
  { key: 'accuratePasses', label: 'Passes réussies' },
  { key: 'totalPasses', label: 'Passes totales' },
  { key: 'effectiveTackles', label: 'Tacles réussis' },
  { key: 'interceptions', label: 'Interceptions' },
  { key: 'effectiveClearance', label: 'Dégagements' },
  { key: 'totalCrosses', label: 'Centres' },
  { key: 'fieldGoalsMade', label: 'Tirs réussis (FG)' },
  { key: 'fieldGoalPct', label: 'Adresse tirs (%)' },
  { key: 'threePointFieldGoalPct', label: 'Adresse 3 pts (%)' },
  { key: 'freeThrowPct', label: 'Lancers francs (%)' },
  { key: 'totalRebounds', label: 'Rebonds totaux' },
  { key: 'assists', label: 'Passes décisives' },
  { key: 'steals', label: 'Interceptions' },
  { key: 'blocks', label: 'Contres' },
  { key: 'turnovers', label: 'Pertes de balle' },
  // Pre-match season totals
  { key: 'totalGoals', label: 'Buts marqués (saison)' },
  { key: 'goalsConceded', label: 'Buts encaissés (saison)' },
  { key: 'goalAssists', label: 'Passes décisives (saison)' },
];

function computeStatPct(homeRaw: string, awayRaw: string): number {
  const h = parseFloat(String(homeRaw).replace(/[^0-9.-]/g, ''));
  const a = parseFloat(String(awayRaw).replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(h) || !Number.isFinite(a) || h + a <= 0) return 50;
  return Math.max(10, Math.min(90, Math.round((h / (h + a)) * 100)));
}

const cachedLiveScoreEidMap = new Map<string, { eid: string; fetchedAtMs: number }>();

async function findLiveScoreEid(
  lsSport: 'soccer' | 'basketball' | 'tennis',
  homeTeam: string,
  awayTeam: string,
  espnDateStr: string,
): Promise<string | null> {
  const pairKey = `${lsSport}:${normalizeTeamToken(homeTeam)}:${normalizeTeamToken(awayTeam)}`;
  const cached = cachedLiveScoreEidMap.get(pairKey);
  if (cached && Date.now() - cached.fetchedAtMs < 60 * 1000) {
    return cached.eid;
  }

  const hTok = normalizeTeamToken(homeTeam);
  const aTok = normalizeTeamToken(awayTeam);
  const hLast = normalizeTeamToken(homeTeam.split(/\s+/).at(-1) || homeTeam);
  const aLast = normalizeTeamToken(awayTeam.split(/\s+/).at(-1) || awayTeam);

  const urls = [
    `https://prod-public-api.livescore.com/v1/api/app/live/${lsSport}/2.00`,
    `https://prod-public-api.livescore.com/v1/api/app/date/${lsSport}/${espnDateStr}/1.00`,
  ];

  for (const url of urls) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) continue;
      const j = (await r.json()) as { Stages?: Record<string, unknown>[] };
      for (const st of j.Stages || []) {
        for (const ev of (st.Events as Record<string, unknown>[]) || []) {
          const t1 = Array.isArray(ev.T1) ? String((ev.T1[0] as Record<string, unknown>)?.Nm || '') : '';
          const t2 = Array.isArray(ev.T2) ? String((ev.T2[0] as Record<string, unknown>)?.Nm || '') : '';
          const n1 = normalizeTeamToken(t1);
          const n2 = normalizeTeamToken(t2);
          const match =
            (n1 === hTok && n2 === aTok) ||
            (n1.includes(hLast) && n2.includes(aLast) && hLast.length >= 4 && aLast.length >= 4);
          if (match && ev.Eid) {
            const eid = String(ev.Eid);
            cachedLiveScoreEidMap.set(pairKey, { eid, fetchedAtMs: Date.now() });
            return eid;
          }
        }
      }
    } catch {
      // ignore fallback probe failure
    }
  }
  return null;
}

async function fetchLiveScoreLineupsAndIncidents(
  lsSport: 'soccer' | 'basketball' | 'tennis',
  eid: string,
  homeTeam: string,
  awayTeam: string,
): Promise<{
  homeLineup?: TeamLineup;
  awayLineup?: TeamLineup;
  keyEvents: MatchKeyEvent[];
}> {
  const [luRes, incRes] = await Promise.allSettled([
    fetch(`https://prod-public-api.livescore.com/v1/api/app/lineups/${lsSport}/${eid}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(`https://prod-public-api.livescore.com/v1/api/app/incidents/${lsSport}/${eid}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4500),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  let homeLineup: TeamLineup | undefined;
  let awayLineup: TeamLineup | undefined;
  const luData = luRes.status === 'fulfilled' ? (luRes.value as { Lu?: Record<string, unknown>[] } | null) : null;

  if (luData && Array.isArray(luData.Lu)) {
    for (const side of luData.Lu) {
      const tnb = Number(side.Tnb);
      const isHomeSide = tnb === 1;
      const foArr = Array.isArray(side.Fo) ? (side.Fo as number[]) : [];
      const formation = foArr.length > 0 ? foArr.join('-') : undefined;
      const players = Array.isArray(side.Ps) ? (side.Ps as Record<string, unknown>[]) : [];

      const starters: TeamLineupPlayer[] = [];
      const substitutes: TeamLineupPlayer[] = [];
      let coach: string | undefined;

      for (const p of players) {
        const fullName =
          String(p.Snm || `${String(p.Fn || '').trim()} ${String(p.Ln || '').trim()}`).trim();
        if (!fullName) continue;
        const posNum = Number(p.Pos);
        const pon = String(p.Pon || '');
        const num = p.Snu !== undefined && p.Snu !== null ? String(p.Snu) : undefined;

        if (posNum === 10 || pon.toUpperCase() === 'COACH') {
          coach = fullName;
          continue;
        }
        if (posNum === 5 || pon === 'Substitute') {
          substitutes.push({
            name: fullName,
            number: num,
            position: translatePositionFr(pon),
            isStarter: false,
          });
        } else {
          starters.push({
            name: fullName,
            number: num,
            position: translatePositionFr(pon),
            isStarter: true,
          });
        }
      }

      if (starters.length > 0 || substitutes.length > 0) {
        const lineup: TeamLineup = {
          teamName: isHomeSide ? homeTeam : awayTeam,
          status: 'official',
          formation,
          coach,
          starters,
          substitutes,
        };
        if (isHomeSide) homeLineup = lineup;
        else awayLineup = lineup;
      }
    }
  }

  const keyEvents: MatchKeyEvent[] = [];
  const incData =
    incRes.status === 'fulfilled'
      ? (incRes.value as { Incs?: Record<string, Record<string, unknown>[]> } | null)
      : null;

  if (incData?.Incs && typeof incData.Incs === 'object') {
    for (const halfEvents of Object.values(incData.Incs)) {
      if (!Array.isArray(halfEvents)) continue;
      for (const ev of halfEvents) {
        const nm = Number(ev.Nm);
        const side: 'home' | 'away' | 'neutral' = nm === 1 ? 'home' : nm === 2 ? 'away' : 'neutral';
        const minute = ev.Min ? `${ev.Min}'` : '';

        // Handle grouped LiveScore sub-incidents (e.g. Goal IT:36 + Assist IT:63 in ev.Incs[])
        if (Array.isArray(ev.Incs) && ev.Incs.length > 0) {
          const subIncs = ev.Incs as Record<string, unknown>[];
          const goalSub = subIncs.find((s) => {
            const sit = Number(s.IT);
            return sit === 36 || sit === 37 || sit === 39 || sit === 41;
          });
          if (goalSub) {
            const scorer = String(goalSub.Pn || ev.Pn || '').trim();
            const assistSub = subIncs.find((s) => Number(s.IT) === 63);
            const assistName = String(assistSub?.Pn || '').trim();
            const git = Number(goalSub.IT);
            const goalTag = git === 37 ? ' (Pén.)' : git === 39 ? ' (CSC)' : '';
            const detail = `But${scorer ? ` · ${scorer}` : ''}${goalTag}${assistName ? ` (Passe : ${assistName})` : ''}`;
            keyEvents.push({
              minute: goalSub.Min ? `${goalSub.Min}'` : minute,
              type: 'goal',
              teamSide:
                Number(goalSub.Nm) === 1 ? 'home' : Number(goalSub.Nm) === 2 ? 'away' : side,
              playerName: scorer || undefined,
              detail,
            });
            continue;
          }

          for (const sub of subIncs) {
            const sit = Number(sub.IT);
            const subSide: 'home' | 'away' | 'neutral' =
              Number(sub.Nm) === 1 ? 'home' : Number(sub.Nm) === 2 ? 'away' : side;
            const subMin = sub.Min ? `${sub.Min}'` : minute;
            const subPlayer = String(sub.Pn || '').trim();
            if (sit === 43) {
              keyEvents.push({
                minute: subMin,
                type: 'yellow',
                teamSide: subSide,
                playerName: subPlayer || undefined,
                detail: `Carton jaune${subPlayer ? ` · ${subPlayer}` : ''}`,
              });
            } else if (sit === 44 || sit === 45) {
              keyEvents.push({
                minute: subMin,
                type: 'red',
                teamSide: subSide,
                playerName: subPlayer || undefined,
                detail: `Carton rouge${subPlayer ? ` · ${subPlayer}` : ''}`,
              });
            } else if (sit === 62 || sit === 64 || sit === 65) {
              const evInList = Array.isArray(sub.In) ? (sub.In as Record<string, unknown>[]) : [];
              const inName = String(evInList[0]?.Pn || subPlayer || '').trim();
              if (inName) {
                keyEvents.push({
                  minute: subMin,
                  type: 'sub',
                  teamSide: subSide,
                  playerName: inName,
                  detail: `Remplacement · ${inName}`,
                });
              }
            }
          }
          continue;
        }

        const it = Number(ev.IT);
        const playerName = String(ev.Pn || '').trim();
        if (it === 36 || it === 37 || it === 39 || it === 41) {
          const goalTag = it === 37 ? ' (Pén.)' : it === 39 ? ' (CSC)' : '';
          keyEvents.push({
            minute,
            type: 'goal',
            teamSide: side,
            playerName: playerName || undefined,
            detail: `But${playerName ? ` · ${playerName}` : ''}${goalTag}`,
          });
        } else if (it === 43) {
          keyEvents.push({
            minute,
            type: 'yellow',
            teamSide: side,
            playerName: playerName || undefined,
            detail: `Carton jaune${playerName ? ` · ${playerName}` : ''}`,
          });
        } else if (it === 44 || it === 45) {
          keyEvents.push({
            minute,
            type: 'red',
            teamSide: side,
            playerName: playerName || undefined,
            detail: `Carton rouge${playerName ? ` · ${playerName}` : ''}`,
          });
        } else if (it === 62 || it === 64 || it === 65) {
          const evInList = Array.isArray(ev.In) ? (ev.In as Record<string, unknown>[]) : [];
          const inName = String(evInList[0]?.Pn || playerName || '').trim();
          keyEvents.push({
            minute,
            type: 'sub',
            teamSide: side,
            playerName: inName || undefined,
            detail: `Remplacement${inName ? ` · ${inName}` : ''}`,
          });
        }
      }
    }
  }

  return { homeLineup, awayLineup, keyEvents };
}

async function fetchLiveScoreStatistics(
  lsSport: 'soccer' | 'basketball' | 'tennis',
  eid: string,
): Promise<MatchComparisonStat[]> {
  if (!eid) return [];
  try {
    const r = await fetch(
      `https://prod-public-api.livescore.com/v1/api/app/statistics/${lsSport}/${eid}`,
      { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(4000) },
    );
    if (!r.ok) return [];
    const j = (await r.json()) as { Stat?: Record<string, unknown>[] };
    const arr = Array.isArray(j.Stat) ? j.Stat : [];
    const h = arr.find((x) => Number(x.Tnb) === 1);
    const a = arr.find((x) => Number(x.Tnb) === 2);
    if (!h || !a) return [];

    const defs: { key: string; label: string; suffix?: string }[] = [
      { key: 'Pss', label: 'Possession (%)', suffix: '%' },
      { key: 'Xg', label: 'Expected Goals (xG)' },
      { key: 'Shon', label: 'Tirs cadrés' },
      { key: 'Shof', label: 'Tirs non cadrés' },
      { key: 'Shbl', label: 'Tirs bloqués' },
      { key: 'Cos', label: 'Corners obtenus' },
      { key: 'Fls', label: 'Fautes commises' },
      { key: 'Ycs', label: 'Cartons jaunes' },
      { key: 'Rcs', label: 'Cartons rouges' },
      { key: 'Ofs', label: 'Hors-jeu' },
      { key: 'Gks', label: 'Arrêts du gardien' },
      { key: 'Crs', label: 'Centres' },
    ];

    const out: MatchComparisonStat[] = [];
    const hTotal = Number(h.Shon || 0) + Number(h.Shof || 0) + Number(h.Shbl || 0);
    const aTotal = Number(a.Shon || 0) + Number(a.Shof || 0) + Number(a.Shbl || 0);
    if (hTotal > 0 || aTotal > 0) {
      out.push({
        key: 'totalShots',
        label: 'Tirs totaux',
        homeValue: String(hTotal),
        awayValue: String(aTotal),
        homePct: computeStatPct(String(hTotal), String(aTotal)),
      });
    }

    for (const d of defs) {
      if (h[d.key] === undefined && a[d.key] === undefined) continue;
      const hv = `${h[d.key] ?? 0}${d.suffix || ''}`;
      const av = `${a[d.key] ?? 0}${d.suffix || ''}`;
      out.push({
        key: d.key,
        label: d.label,
        homeValue: hv,
        awayValue: av,
        homePct: computeStatPct(hv, av),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchEspnTeamSquadLineup(
  sportPath: string,
  teamId: string,
  teamName: string,
): Promise<TeamLineup | undefined> {
  if (!teamId) return undefined;
  const sportCategory = sportPath.split('/')[0] || 'soccer';
  const urls = [
    `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams/${teamId}?enable=roster`,
    `https://site.api.espn.com/apis/site/v2/sports/${sportCategory}/all/teams/${teamId}?enable=roster`,
  ];

  for (const url of urls) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) continue;
      const j = (await r.json()) as {
        team?: {
          displayName?: string;
          coach?: { firstName?: string; lastName?: string }[];
          athletes?: Record<string, unknown>[];
        };
      };
      const athletes = Array.isArray(j.team?.athletes) ? j.team.athletes : [];
      if (athletes.length === 0) continue;

      const gk: TeamLineupPlayer[] = [];
      const def: TeamLineupPlayer[] = [];
      const mid: TeamLineupPlayer[] = [];
      const fwd: TeamLineupPlayer[] = [];
      const other: TeamLineupPlayer[] = [];

      for (const a of athletes) {
        const name = String(a.displayName || a.fullName || '').trim();
        if (!name) continue;
        const rawPos = String(
          ((a.position as Record<string, unknown> | undefined)?.displayName) ||
            ((a.position as Record<string, unknown> | undefined)?.name) ||
            'Joueur',
        );
        const number = a.jersey ? String(a.jersey) : undefined;
        const posFr = translatePositionFr(rawPos);
        const pl: TeamLineupPlayer = { name, number, position: posFr, isStarter: true };
        const low = rawPos.toLowerCase();
        if (low.includes('goal') || low === 'g') gk.push(pl);
        else if (low.includes('def') || low.includes('back')) def.push(pl);
        else if (low.includes('mid')) mid.push(pl);
        else if (low.includes('for') || low.includes('att') || low.includes('wing')) fwd.push(pl);
        else other.push(pl);
      }

      const ordered = [...gk.slice(0, 1), ...def.slice(0, 4), ...mid.slice(0, 3), ...fwd.slice(0, 3), ...other];
      const starters = ordered.slice(0, Math.min(11, ordered.length));
      const starterNames = new Set(starters.map((s) => s.name));
      const allPlayers = [...gk, ...def, ...mid, ...fwd, ...other]
        .filter((p) => !starterNames.has(p.name))
        .slice(0, 9)
        .map((p) => ({ ...p, isStarter: false }));

      return {
        teamName: j.team?.displayName || teamName,
        status: 'prematch_squad',
        starters,
        substitutes: allPlayers,
      };
    } catch {
      // try next url
    }
  }
  return undefined;
}

const cachedMatchDetails = new Map<string, { payload: MatchDetailsPayload; fetchedAtMs: number }>();

async function fetchAndCacheMatchDetails(params: {
  matchId: string;
  sportPath: string;
  eventId: string;
  homeTeam: string;
  awayTeam: string;
}): Promise<MatchDetailsPayload> {
  const { matchId, sportPath, eventId, homeTeam, awayTeam } = params;
  const cacheKey = `${sportPath}:${eventId}`;
  const hit = cachedMatchDetails.get(cacheKey);
  if (hit && Date.now() - hit.fetchedAtMs < MATCH_DETAILS_CACHE_TTL_MS) {
    return hit.payload;
  }

  const todayEspn = getParisDateInfo(0).espnDate;

  if (sportPath === 'live/365scores') {
    const [gameRes, statsRes] = await Promise.allSettled([
      fetch(
        `https://webws.365scores.com/web/game/?appTypeId=5&langId=1&timezoneName=Europe/Paris&gameId=${eventId}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) },
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `https://webws.365scores.com/web/game/stats/?appTypeId=5&langId=1&timezoneName=Europe/Paris&games=${eventId}`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) },
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    const json = (gameRes.status === 'fulfilled' ? gameRes.value : null) as {
      game?: Record<string, unknown>;
    } | null;
    if (!json?.game) {
      throw new Error('Flux live détaillé indisponible.');
    }

    const game = json.game;
    const sportIdNum = Number(game.sportId);
    const lsSport: 'soccer' | 'basketball' | 'tennis' =
      sportIdNum === 2 ? 'basketball' : sportIdNum === 3 ? 'tennis' : 'soccer';
    const homeC = (game.homeCompetitor || {}) as Record<string, unknown>;
    const awayC = (game.awayCompetitor || {}) as Record<string, unknown>;
    const homeId = Number(homeC.id);
    const awayId = Number(awayC.id);
    const resolvedHome = String(homeC.longName || homeC.name || homeTeam);
    const resolvedAway = String(awayC.longName || awayC.name || awayTeam);

    // Cross-enrich official starting lineups & incidents from LiveScore if available
    const lsEid = await findLiveScoreEid(lsSport, resolvedHome, resolvedAway, todayEspn);
    const lsExtra = lsEid
      ? await fetchLiveScoreLineupsAndIncidents(lsSport, lsEid, resolvedHome, resolvedAway)
      : { homeLineup: undefined, awayLineup: undefined, keyEvents: [] };

    // Build complete live comparison stats (Possession, Shots, On target, Corners, Fouls, Cards, Offsides, Attacks...)
    const statsJson = (statsRes.status === 'fulfilled' ? statsRes.value : null) as {
      statistics?: Record<string, unknown>[];
    } | null;
    const groupedStats = new Map<string, { homeVal: string; awayVal: string; order: number }>();
    for (const item of statsJson?.statistics || []) {
      const nameEn = String(item.name || '').trim();
      const val = String(item.value ?? '').trim();
      const cid = Number(item.competitorId);
      if (!nameEn || !val) continue;
      const mappedMeta = STAT_365_FR[nameEn] || { label: nameEn, order: Number(item.order || 50) };
      const existing = groupedStats.get(mappedMeta.label) || {
        homeVal: '0',
        awayVal: '0',
        order: mappedMeta.order,
      };
      if (cid === homeId) existing.homeVal = val;
      else if (cid === awayId) existing.awayVal = val;
      groupedStats.set(mappedMeta.label, existing);
    }

    const matchStatsComparison: MatchComparisonStat[] = Array.from(groupedStats.entries())
      .sort((a, b) => a[1].order - b[1].order)
      .slice(0, 14)
      .map(([label, pair]) => ({
        key: label,
        label,
        homeValue: pair.homeVal,
        awayValue: pair.awayVal,
        homePct: computeStatPct(pair.homeVal, pair.awayVal),
      }));

    const stages = Array.isArray(game.stages) ? (game.stages as Record<string, unknown>[]) : [];
    const stageStats: TeamStatLine[] = stages
      .filter((s) => s.homeCompetitorScore !== undefined && s.awayCompetitorScore !== undefined)
      .slice(0, 6)
      .map((s) => ({
        label: String(s.name || s.shortName || 'Période'),
        value: `${Number(s.homeCompetitorScore ?? 0)}`,
      }));
    const awayStageStats: TeamStatLine[] = stages
      .filter((s) => s.homeCompetitorScore !== undefined && s.awayCompetitorScore !== undefined)
      .slice(0, 6)
      .map((s) => ({
        label: String(s.name || s.shortName || 'Période'),
        value: `${Number(s.awayCompetitorScore ?? 0)}`,
      }));

    // Merge key live match stats into team profiles
    for (const row of matchStatsComparison.slice(0, 6)) {
      stageStats.push({ label: row.label, value: row.homeValue });
      awayStageStats.push({ label: row.label, value: row.awayValue });
    }

    const preds = ((game.promotedPredictions as Record<string, unknown> | undefined)?.predictions ||
      []) as Record<string, unknown>[];
    const winPred = preds[0];
    const predOptions = Array.isArray(winPred?.options)
      ? (winPred.options as Record<string, unknown>[])
      : [];
    const predSummary = predOptions
      .map((o) => {
        const pct = (o.vote as Record<string, unknown> | undefined)?.percentage;
        return pct !== undefined ? `${o.name}: ${pct}%` : '';
      })
      .filter(Boolean)
      .join(' · ');

    const gameTimeDisp = String(game.gameTimeDisplay || '').trim();
    const statusTxt = String(game.statusText || 'En direct').trim();
    const liveStatusLabel = gameTimeDisp && !statusTxt.includes(gameTimeDisp)
      ? `${gameTimeDisp} (${statusTxt})`
      : gameTimeDisp || statusTxt;

    // Build key events (Goals, Yellow/Red Cards, Subs): prioritize LiveScore incidents, fallback to 365Scores game.events
    const extracted365Events: MatchKeyEvent[] = [];
    const memberNameById = new Map<number, string>();
    for (const mem of (game.members as Record<string, unknown>[]) || []) {
      if (typeof mem.id === 'number' && typeof mem.name === 'string') {
        memberNameById.set(mem.id, mem.name.trim());
      }
    }
    for (const ev of (game.events as Record<string, unknown>[]) || []) {
      const evTypeObj = (ev.eventType || {}) as Record<string, unknown>;
      const evTypeName = String(evTypeObj.name || evTypeObj.shortName || '').toLowerCase();
      const evTypeId = Number(evTypeObj.id || 0);
      const pid = Number(ev.playerId || 0);
      const playerName = memberNameById.get(pid) || String(ev.playerName || '').trim();
      const cid = Number(ev.competitorId || 0);
      const side: 'home' | 'away' | 'neutral' =
        cid === homeId ? 'home' : cid === awayId ? 'away' : 'neutral';
      const minDisp = ev.gameTimeDisplay
        ? String(ev.gameTimeDisplay)
        : ev.gameTime
          ? `${ev.gameTime}'`
          : '';
      let type: MatchKeyEvent['type'] = 'info';
      let detail = playerName || evTypeName || 'Fait de jeu';
      if (evTypeId === 1 || evTypeName.includes('goal') || evTypeName.includes('penalty scored')) {
        type = 'goal';
        detail = `But${playerName ? ` · ${playerName}` : ''}`;
      } else if (evTypeId === 2 || evTypeName.includes('yellow')) {
        type = 'yellow';
        detail = `Carton jaune${playerName ? ` · ${playerName}` : ''}`;
      } else if (evTypeId === 3 || evTypeName.includes('red')) {
        type = 'red';
        detail = `Carton rouge${playerName ? ` · ${playerName}` : ''}`;
      } else if (evTypeId === 1000 || evTypeName.includes('substit')) {
        type = 'sub';
        detail = `Remplacement${playerName ? ` · ${playerName}` : ''}`;
      } else {
        continue;
      }
      extracted365Events.push({
        minute: minDisp,
        type,
        teamSide: side,
        playerName: playerName || undefined,
        detail,
      });
    }

    const finalKeyEvents = lsExtra.keyEvents.length > 0 ? lsExtra.keyEvents : extracted365Events;

    const payload: MatchDetailsPayload = {
      matchId: matchId || eventId,
      liveStatusLabel,
      liveHomeScore: Math.max(0, Math.round(Number(homeC.score) || 0)),
      liveAwayScore: Math.max(0, Math.round(Number(awayC.score) || 0)),
      matchStatsComparison,
      keyEvents: finalKeyEvents,
      homeLineup: lsExtra.homeLineup,
      awayLineup: lsExtra.awayLineup,
      h2hSummary: predSummary
        ? `Match en direct (${liveStatusLabel}) · Consensus marché : ${predSummary}.`
        : `Flux temps réel ${game.competitionDisplayName || ''} · Score actuel ${homeC.score ?? 0}-${awayC.score ?? 0}.`,
      h2hMeetings: [],
      homeProfile: {
        teamName: resolvedHome,
        recordSummary: `Score en direct : ${homeC.score ?? 0}`,
        standingSummary: liveStatusLabel,
        stats: stageStats.slice(0, 8),
        recentMatches: [],
      },
      awayProfile: {
        teamName: resolvedAway,
        recordSummary: `Score en direct : ${awayC.score ?? 0}`,
        standingSummary: liveStatusLabel,
        stats: awayStageStats.slice(0, 8),
        recentMatches: [],
      },
      fetchedAt: new Date().toISOString(),
    };
    cachedMatchDetails.set(cacheKey, { payload, fetchedAtMs: Date.now() });
    return payload;
  }

  if (sportPath.startsWith('live/livescore_')) {
    const lsSport = sportPath.replace('live/livescore_', '') as 'soccer' | 'basketball' | 'tennis';
    const [sbRes, luIncRes, lsStats] = await Promise.all([
      fetch(`https://prod-public-api.livescore.com/v1/api/app/scoreboard/${lsSport}/${eventId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5000),
      }),
      fetchLiveScoreLineupsAndIncidents(lsSport, eventId, homeTeam, awayTeam),
      fetchLiveScoreStatistics(lsSport, eventId),
    ]);
    if (!sbRes.ok) {
      throw new Error(`Flux LiveScore détaillé indisponible (HTTP ${sbRes.status}).`);
    }
    const ev = (await sbRes.json()) as Record<string, unknown>;
    const liveStatusLabel = String(ev.Eps || 'En direct');
    const homeStats: TeamStatLine[] = [
      { label: 'Score en direct', value: String(ev.Tr1 ?? 0) },
      ...lsStats.slice(0, 6).map((s) => ({ label: s.label, value: s.homeValue })),
    ];
    const awayStats: TeamStatLine[] = [
      { label: 'Score en direct', value: String(ev.Tr2 ?? 0) },
      ...lsStats.slice(0, 6).map((s) => ({ label: s.label, value: s.awayValue })),
    ];
    const payload: MatchDetailsPayload = {
      matchId: matchId || eventId,
      liveStatusLabel,
      liveHomeScore: Math.max(0, Math.round(Number(ev.Tr1) || 0)),
      liveAwayScore: Math.max(0, Math.round(Number(ev.Tr2) || 0)),
      matchStatsComparison: lsStats,
      keyEvents: luIncRes.keyEvents,
      homeLineup: luIncRes.homeLineup,
      awayLineup: luIncRes.awayLineup,
      h2hSummary: `Match en direct (${liveStatusLabel}) · Score ${ev.Tr1 ?? 0}-${ev.Tr2 ?? 0}${ev.Trh1 !== undefined ? ` (Mi-temps ${ev.Trh1}-${ev.Trh2})` : ''}.`,
      h2hMeetings: [],
      homeProfile: {
        teamName: homeTeam,
        recordSummary: `Score en direct : ${ev.Tr1 ?? 0}`,
        standingSummary: liveStatusLabel,
        stats: homeStats,
        recentMatches: [],
      },
      awayProfile: {
        teamName: awayTeam,
        recordSummary: `Score en direct : ${ev.Tr2 ?? 0}`,
        standingSummary: liveStatusLabel,
        stats: awayStats,
        recentMatches: [],
      },
      fetchedAt: new Date().toISOString(),
    };
    cachedMatchDetails.set(cacheKey, { payload, fetchedAtMs: Date.now() });
    return payload;
  }

  const resp = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/summary?event=${eventId}`,
    { signal: AbortSignal.timeout(7500) },
  );
  if (!resp.ok) {
    throw new Error(`Flux détaillé indisponible (HTTP ${resp.status}).`);
  }

  const summary = (await resp.json()) as Record<string, unknown>;

  // Extract live status & live score directly from summary header
  const header = (summary.header || {}) as Record<string, unknown>;
  const headerComp = Array.isArray(header.competitions)
    ? (header.competitions[0] as Record<string, unknown> | undefined)
    : undefined;
  const headerComps = Array.isArray(headerComp?.competitors)
    ? (headerComp.competitors as Record<string, unknown>[])
    : [];
  const hCompHeader = headerComps.find((c) => c.homeAway === 'home') || headerComps[0];
  const aCompHeader = headerComps.find((c) => c.homeAway === 'away') || headerComps[1];
  const hTeamId = String((hCompHeader?.team as Record<string, unknown> | undefined)?.id || hCompHeader?.id || '');
  const aTeamId = String((aCompHeader?.team as Record<string, unknown> | undefined)?.id || aCompHeader?.id || '');
  const headerStatus = (headerComp?.status || {}) as Record<string, unknown>;
  const headerStatusType = (headerStatus.type || {}) as Record<string, unknown>;
  const liveStatusLabel =
    typeof headerStatusType.shortDetail === 'string' && headerStatusType.shortDetail.trim()
      ? headerStatusType.shortDetail.trim()
      : undefined;

  // Build full side-by-side comparison stats from boxscore.teams
  const matchStatsComparison: MatchComparisonStat[] = [];
  const boxscore = (summary.boxscore || {}) as Record<string, unknown>;
  const boxTeams = Array.isArray(boxscore.teams)
    ? (boxscore.teams as Record<string, unknown>[])
    : [];
  const homeBox =
    boxTeams.find((bt) => String((bt.team as Record<string, unknown> | undefined)?.id || '') === hTeamId) ||
    boxTeams[0];
  const awayBox =
    boxTeams.find((bt) => String((bt.team as Record<string, unknown> | undefined)?.id || '') === aTeamId) ||
    boxTeams[1];

  const homeStatMap = new Map<string, string>();
  const awayStatMap = new Map<string, string>();
  for (const s of (homeBox?.statistics as Record<string, unknown>[]) || []) {
    if (s.name && s.displayValue !== undefined) homeStatMap.set(String(s.name), String(s.displayValue));
  }
  for (const s of (awayBox?.statistics as Record<string, unknown>[]) || []) {
    if (s.name && s.displayValue !== undefined) awayStatMap.set(String(s.name), String(s.displayValue));
  }

  for (const def of ESPN_COMP_STAT_FR) {
    const hv = homeStatMap.get(def.key);
    const av = awayStatMap.get(def.key);
    if (hv === undefined && av === undefined) continue;
    const hFmt = def.key === 'possessionPct' && hv && !hv.endsWith('%') ? `${hv}%` : hv || '0';
    const aFmt = def.key === 'possessionPct' && av && !av.endsWith('%') ? `${av}%` : av || '0';
    matchStatsComparison.push({
      key: def.key,
      label: def.label,
      homeValue: hFmt,
      awayValue: aFmt,
      homePct: computeStatPct(hFmt, aFmt),
    });
  }

  // Extract official lineups from ESPN rosters when available
  let homeLineup: TeamLineup | undefined;
  let awayLineup: TeamLineup | undefined;
  const rosters = Array.isArray(summary.rosters) ? (summary.rosters as Record<string, unknown>[]) : [];

  for (const r of rosters) {
    const rTeam = (r.team || {}) as Record<string, unknown>;
    const rTeamId = String(rTeam.id || '');
    const isHomeSide =
      (hTeamId && rTeamId === hTeamId) ||
      String(rTeam.displayName || '').toLowerCase() === homeTeam.toLowerCase();
    const rawRoster = Array.isArray(r.roster) ? (r.roster as Record<string, unknown>[]) : [];
    if (rawRoster.length === 0) continue;

    const starters: TeamLineupPlayer[] = [];
    const substitutes: TeamLineupPlayer[] = [];
    for (const p of rawRoster) {
      const ath = (p.athlete || {}) as Record<string, unknown>;
      const name = String(ath.displayName || ath.fullName || '').trim();
      if (!name) continue;
      const posObj = (p.position || {}) as Record<string, unknown>;
      const posFr = translatePositionFr(String(posObj.displayName || posObj.name || 'Joueur'));
      const num = p.jersey ? String(p.jersey) : undefined;
      const isStarter = Boolean(p.starter);
      const pl: TeamLineupPlayer = { name, number: num, position: posFr, isStarter };
      if (isStarter) starters.push(pl);
      else substitutes.push(pl);
    }

    if (starters.length > 0 || substitutes.length > 0) {
      const lineup: TeamLineup = {
        teamName: String(rTeam.displayName || (isHomeSide ? homeTeam : awayTeam)),
        status: 'official',
        formation: typeof r.formation === 'string' && r.formation ? r.formation : undefined,
        starters,
        substitutes,
      };
      if (isHomeSide) homeLineup = lineup;
      else awayLineup = lineup;
    }
  }

  // Pre-match or cross-source lineup & key events enrichment (LiveScore confirmed XI + incidents OR ESPN roster squad)
  const isFootballPath = sportPath.startsWith('soccer/');
  let lsCrossKeyEvents: MatchKeyEvent[] = [];
  if (isFootballPath) {
    const hasSummaryEvents = Array.isArray(summary.keyEvents) && summary.keyEvents.length > 0;
    if (!homeLineup || !awayLineup || !hasSummaryEvents) {
      const lsEid = await findLiveScoreEid('soccer', homeTeam, awayTeam, todayEspn);
      if (lsEid) {
        const lsExtra = await fetchLiveScoreLineupsAndIncidents('soccer', lsEid, homeTeam, awayTeam);
        if (!homeLineup && lsExtra.homeLineup) homeLineup = lsExtra.homeLineup;
        if (!awayLineup && lsExtra.awayLineup) awayLineup = lsExtra.awayLineup;
        lsCrossKeyEvents = lsExtra.keyEvents;
      }
    }
    if (!homeLineup || !awayLineup) {
      const [hSquad, aSquad] = await Promise.all([
        !homeLineup ? fetchEspnTeamSquadLineup(sportPath, hTeamId, homeTeam) : Promise.resolve(undefined),
        !awayLineup ? fetchEspnTeamSquadLineup(sportPath, aTeamId, awayTeam) : Promise.resolve(undefined),
      ]);
      if (!homeLineup && hSquad) homeLineup = hSquad;
      if (!awayLineup && aSquad) awayLineup = aSquad;
    }
  }

  // Extract Key Events (Goals, Yellow/Red Cards, Substitutions)
  const keyEvents: MatchKeyEvent[] = [];
  if (Array.isArray(summary.keyEvents)) {
    for (const ev of (summary.keyEvents as Record<string, unknown>[]).slice(0, 32)) {
      const evType = String((ev.type as Record<string, unknown> | undefined)?.text || '').toLowerCase();
      const clock = String((ev.clock as Record<string, unknown> | undefined)?.displayValue || '').trim();
      const text = String(ev.text || '').trim();
      if (!text && !evType) continue;
      const evTeamId = String((ev.team as Record<string, unknown> | undefined)?.id || '');
      const side: 'home' | 'away' | 'neutral' =
        hTeamId && evTeamId === hTeamId ? 'home' : aTeamId && evTeamId === aTeamId ? 'away' : 'neutral';

      let type: MatchKeyEvent['type'] = 'info';
      if (evType.includes('goal') || evType.includes('penalty - scored')) type = 'goal';
      else if (evType.includes('yellow')) type = 'yellow';
      else if (evType.includes('red')) type = 'red';
      else if (evType.includes('substitution')) type = 'sub';

      const parts = Array.isArray(ev.participants) ? (ev.participants as Record<string, unknown>[]) : [];
      let athName = String((parts[0]?.athlete as Record<string, unknown> | undefined)?.displayName || '').trim();
      if (!athName && text) {
        const dotMatch = text.match(/\.\s*([^(]+?)\s*\(/);
        const cardMatch = text.match(/^([^()]+?)\s*\([^)]+\)\s*(?:is shown|yellow|red)/i);
        athName = (dotMatch?.[1] || cardMatch?.[1] || '').trim();
      }
      keyEvents.push({
        minute: clock,
        type,
        teamSide: side,
        playerName: athName || undefined,
        detail: text || evType,
      });
    }
  }
  if (keyEvents.length === 0 && lsCrossKeyEvents.length > 0) {
    keyEvents.push(...lsCrossKeyEvents);
  }

  // Extract H2H meetings from seasonseries or headToHeadGames
  const h2hMeetings: H2HMeeting[] = [];
  let h2hSummary = '';

  const seasonSeries = Array.isArray(summary.seasonseries)
    ? (summary.seasonseries as Record<string, unknown>[])
    : [];
  if (seasonSeries[0]) {
    if (typeof seasonSeries[0].summary === 'string' && seasonSeries[0].summary.trim()) {
      h2hSummary = seasonSeries[0].summary.trim();
    }
    const events = Array.isArray(seasonSeries[0].events)
      ? (seasonSeries[0].events as Record<string, unknown>[])
      : [];
    for (const ev of events) {
      const comps = Array.isArray(ev.competitors)
        ? (ev.competitors as Record<string, unknown>[])
        : [];
      if (comps.length < 2) continue;
      const h = comps.find((c) => c.homeAway === 'home') || comps[0];
      const a = comps.find((c) => c.homeAway === 'away') || comps[1];
      const hTeamObj = (h.team || {}) as Record<string, unknown>;
      const aTeamObj = (a.team || {}) as Record<string, unknown>;
      const statusObj = (ev.statusType || ev.status || {}) as Record<string, unknown>;
      if (String(statusObj.state || '') === 'pre') continue;
      h2hMeetings.push({
        dateLabel: typeof ev.date === 'string' ? formatShortFrDate(ev.date) : '',
        competition:
          typeof seasonSeries[0].title === 'string' ? seasonSeries[0].title : 'Confrontation directe',
        homeTeam: String(hTeamObj.displayName || hTeamObj.abbreviation || homeTeam),
        awayTeam: String(aTeamObj.displayName || aTeamObj.abbreviation || awayTeam),
        homeScore: String(h.score ?? '0'),
        awayScore: String(a.score ?? '0'),
      });
    }
  }

  // Fallback check for headToHeadGames (used by rugby & some football cups)
  if (h2hMeetings.length === 0 && Array.isArray(summary.headToHeadGames)) {
    for (const grp of summary.headToHeadGames as Record<string, unknown>[]) {
      const evList = Array.isArray(grp.events)
        ? (grp.events as Record<string, unknown>[])
        : [grp];
      for (const ev of evList) {
        if (!ev) continue;
        const opp = (ev.opponent || {}) as Record<string, unknown>;
        const scoreStr = String(ev.score || '');
        if (!opp.displayName && !scoreStr) continue;
        const parsed = parseScorePair(scoreStr);
        h2hMeetings.push({
          dateLabel: typeof ev.gameDate === 'string' ? formatShortFrDate(ev.gameDate) : '',
          competition: typeof ev.leagueName === 'string' ? ev.leagueName : 'Face-à-face',
          homeTeam: String(((grp.team as Record<string, unknown> | undefined)?.displayName) || homeTeam),
          awayTeam: String(opp.displayName || awayTeam),
          homeScore: parsed ? String(parsed.teamPts) : scoreStr || '-',
          awayScore: parsed ? String(parsed.oppPts) : '-',
        });
      }
    }
  }

  const homeProfile = buildTeamProfileFromSummary(homeTeam, true, summary);
  const awayProfile = buildTeamProfileFromSummary(awayTeam, false, summary);

  const payload: MatchDetailsPayload = {
    matchId: matchId || eventId,
    liveStatusLabel,
    liveHomeScore: hCompHeader?.score !== undefined ? Number(hCompHeader.score) : undefined,
    liveAwayScore: aCompHeader?.score !== undefined ? Number(aCompHeader.score) : undefined,
    matchStatsComparison,
    keyEvents,
    homeLineup,
    awayLineup,
    h2hSummary:
      h2hSummary ||
      (h2hMeetings.length > 0
        ? `${h2hMeetings.length} confrontation(s) directe(s) récente(s) enregistrée(s).`
        : 'Aucune confrontation directe récente enregistrée cette saison ; formules 5 derniers matchs disponibles ci-dessous.'),
    h2hMeetings: h2hMeetings.slice(0, 6),
    homeProfile,
    awayProfile,
    fetchedAt: new Date().toISOString(),
  };

  cachedMatchDetails.set(cacheKey, { payload, fetchedAtMs: Date.now() });
  return payload;
}

const wsAlertClients = new Set<WebSocket>();
const sseAlertClients = new Set<express.Response>();
const emittedRealtimeAlertIds = new Set<string>();
const liveAlertSnapshot = new Map<string, SportsMatch>();
let liveAlertWatcherSeeded = false;
let liveAlertTickInFlight = false;

function rememberAlertId(eventId: string): boolean {
  if (emittedRealtimeAlertIds.has(eventId)) return false;
  emittedRealtimeAlertIds.add(eventId);
  if (emittedRealtimeAlertIds.size > 600) {
    const first = emittedRealtimeAlertIds.values().next().value;
    if (first) emittedRealtimeAlertIds.delete(first);
  }
  return true;
}

function broadcastRealtimePayload(payload: {
  type: 'alert:live' | 'match:patch';
  event?: RealtimeAlertEvent;
  patch?: RealtimeMatchPatch;
}) {
  const serialized = JSON.stringify(payload);

  for (const client of wsAlertClients) {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(serialized);
      } catch {
        wsAlertClients.delete(client);
      }
    } else if (client.readyState === WebSocket.CLOSED || client.readyState === WebSocket.CLOSING) {
      wsAlertClients.delete(client);
    }
  }

  const sseEventName = payload.type === 'alert:live' ? 'alert' : 'patch';
  const sseFrame = `event: ${sseEventName}\ndata: ${serialized}\n\n`;
  for (const res of sseAlertClients) {
    try {
      res.write(sseFrame);
    } catch {
      sseAlertClients.delete(res);
    }
  }
}

async function fetchFastLiveFootballSnapshot(): Promise<SportsMatch[]> {
  const yesterday = getParisDateInfo(-1);
  const today = getParisDateInfo(0);
  const tomorrow = getParisDateInfo(1);

  const liveEspnEndpoints: EspnFeedConfig[] = [
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard?dates=${today.espnDate}`,
      espnPath: 'soccer/uefa.champions',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue des Champions',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa/scoreboard?dates=${today.espnDate}`,
      espnPath: 'soccer/uefa.europa',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Europa',
      country: 'Europe',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.europa.conf/scoreboard?dates=${today.espnDate}`,
      espnPath: 'soccer/uefa.europa.conf',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue Conférence',
      country: 'Europe',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',
      espnPath: 'soccer/eng.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Premier League',
      country: 'Angleterre',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard',
      espnPath: 'soccer/fra.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Ligue 1 McDonald’s',
      country: 'France',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard',
      espnPath: 'soccer/esp.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'LaLiga',
      country: 'Espagne',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard',
      espnPath: 'soccer/ita.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Serie A',
      country: 'Italie',
    },
    {
      url: 'https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard',
      espnPath: 'soccer/ger.1',
      sport: 'football',
      category: 'club',
      leagueFr: 'Bundesliga',
      country: 'Allemagne',
    },
    {
      url: `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${today.espnDate}`,
      espnPath: 'soccer/all',
      sport: 'football',
      category: 'club',
      leagueFr: 'Championnats Mondiaux',
      country: 'International',
    },
  ];

  const [espnRes, live365, liveLs] = await Promise.all([
    Promise.allSettled(
      liveEspnEndpoints.map(async (cfg) => {
        const resp = await fetch(cfg.url, { signal: AbortSignal.timeout(3500) });
        if (!resp.ok) return { cfg, events: [] as Record<string, unknown>[] };
        const json = (await resp.json()) as { events?: Record<string, unknown>[] };
        return { cfg, events: Array.isArray(json.events) ? json.events : [] };
      }),
    ),
    fetch365ScoresLiveFeed(today.isoDate, tomorrow.isoDate),
    fetchLiveScoreLiveFeed(today.isoDate, tomorrow.isoDate),
  ]);

  const byId = new Map<string, SportsMatch>();
  const pairKeyToId = new Map<string, string>();

  // Pre-seed canonical IDs from cachedLiveFeed so alert matchIds always match client cards
  if (cachedLiveFeed?.matches?.length) {
    for (const cm of cachedLiveFeed.matches) {
      pairKeyToId.set(buildMatchDedupKey(cm), cm.id);
    }
  }

  const pushOrMerge = (m: SportsMatch) => {
    if (m.sport !== 'football' || isLowAnalyzabilityFixture(m.homeTeam, m.awayTeam, m.league)) {
      return;
    }
    const pairKey = buildMatchDedupKey(m);
    const canonicalId = pairKeyToId.get(pairKey) || m.id;
    const normalized: SportsMatch = canonicalId === m.id ? m : { ...m, id: canonicalId };

    const existing = byId.get(canonicalId);
    if (!existing) {
      byId.set(canonicalId, normalized);
      pairKeyToId.set(pairKey, canonicalId);
      return;
    }
    // Prefer live state or higher/fresher score
    if (
      (existing.status !== 'live' && normalized.status === 'live') ||
      normalized.homeScore > existing.homeScore ||
      normalized.awayScore > existing.awayScore ||
      (normalized.status === 'finished' && existing.status === 'live') ||
      (normalized.minuteOrTime && normalized.minuteOrTime !== existing.minuteOrTime)
    ) {
      byId.set(canonicalId, {
        ...existing,
        status: normalized.status,
        homeScore: Math.max(existing.homeScore, normalized.homeScore),
        awayScore: Math.max(existing.awayScore, normalized.awayScore),
        minuteOrTime: normalized.minuteOrTime || existing.minuteOrTime,
      });
    }
  };

  for (const r of espnRes) {
    if (r.status !== 'fulfilled') continue;
    const { cfg, events } = r.value;
    for (const ev of events) {
      const evName = typeof ev.name === 'string' ? ev.name : undefined;
      if (Array.isArray(ev.groupings)) {
        for (const grp of ev.groupings as Record<string, unknown>[]) {
          const comps = Array.isArray(grp.competitions)
            ? (grp.competitions as Record<string, unknown>[])
            : [];
          for (const comp of comps) {
            const mapped = mapEspnCompetitionToMatch(
              comp,
              ev,
              cfg,
              yesterday.isoDate,
              today.isoDate,
              tomorrow.isoDate,
              evName,
            );
            if (mapped) pushOrMerge(mapped);
          }
        }
        continue;
      }
      const comps = Array.isArray(ev.competitions)
        ? (ev.competitions as Record<string, unknown>[])
        : [];
      if (comps[0]) {
        const mapped = mapEspnCompetitionToMatch(
          comps[0],
          ev,
          cfg,
          yesterday.isoDate,
          today.isoDate,
          tomorrow.isoDate,
        );
        if (mapped) pushOrMerge(mapped);
      }
    }
  }

  for (const m of live365) pushOrMerge(m);
  for (const m of liveLs) pushOrMerge(m);

  return Array.from(byId.values());
}

async function runLiveAlertsTick() {
  if (liveAlertTickInFlight) return;
  liveAlertTickInFlight = true;

  try {
    const freshMatches = await fetchFastLiveFootballSnapshot();
    if (freshMatches.length === 0) return;

    const freshMap = new Map<string, SportsMatch>();
    for (const m of freshMatches) {
      freshMap.set(m.id, m);
    }

    if (!liveAlertWatcherSeeded) {
      if (cachedLiveFeed?.matches) {
        for (const cm of cachedLiveFeed.matches) {
          liveAlertSnapshot.set(cm.id, cm);
        }
      }
      for (const m of freshMatches) {
        liveAlertSnapshot.set(m.id, m);
      }
      liveAlertWatcherSeeded = true;
      return;
    }

    // Keep cachedLiveFeed patched in-place so /api/matches stays instantaneously consistent
    const cachedById = new Map<string, SportsMatch>();
    if (cachedLiveFeed?.matches) {
      for (const cm of cachedLiveFeed.matches) {
        cachedById.set(cm.id, cm);
      }
    }

    for (const m of freshMatches) {
      const prev = liveAlertSnapshot.get(m.id);
      const patch: RealtimeMatchPatch = {
        id: m.id,
        status: m.status,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        minuteOrTime: m.minuteOrTime,
      };

      const cachedItem = cachedById.get(m.id);
      if (cachedItem) {
        cachedItem.status = m.status;
        cachedItem.homeScore = m.homeScore;
        cachedItem.awayScore = m.awayScore;
        cachedItem.minuteOrTime = m.minuteOrTime;
      }

      if (!prev) {
        liveAlertSnapshot.set(m.id, m);
        // Newly appearing live match -> broadcast kickoff if live
        if (m.status === 'live') {
          const eventId = `evt_${m.id}_kickoff`;
          if (rememberAlertId(eventId)) {
            const event: RealtimeAlertEvent = {
              id: eventId,
              matchId: m.id,
              league: m.league,
              homeTeam: m.homeTeam,
              awayTeam: m.awayTeam,
              homeShort: m.homeShort,
              awayShort: m.awayShort,
              homeScore: m.homeScore,
              awayScore: m.awayScore,
              minuteOrTime: m.minuteOrTime,
              status: m.status,
              category: 'ai_signal',
              triggerType: 'kickoff',
              title: `▶ En direct · ${m.homeTeam} vs ${m.awayTeam}`,
              body: `${m.league} · ${m.minuteOrTime} (${m.homeScore}-${m.awayScore}).`,
              isMajor: isMajorFootballLeague(m.league),
              createdAt: new Date().toISOString(),
              matchPatch: patch,
            };
            broadcastRealtimePayload({ type: 'alert:live', event });
          }
        }
        continue;
      }

      const goalScored = m.homeScore > prev.homeScore || m.awayScore > prev.awayScore;
      const kickedOff = prev.status === 'upcoming' && m.status === 'live';
      const finished = prev.status === 'live' && m.status === 'finished';
      const patchChanged =
        goalScored ||
        kickedOff ||
        finished ||
        m.homeScore !== prev.homeScore ||
        m.awayScore !== prev.awayScore ||
        m.status !== prev.status ||
        m.minuteOrTime !== prev.minuteOrTime;

      liveAlertSnapshot.set(m.id, m);

      if (goalScored) {
        const homeScored = m.homeScore > prev.homeScore;
        const scoringTeam = homeScored ? m.homeTeam : m.awayTeam;
        const eventId = `evt_${m.id}_goal_${m.homeScore}_${m.awayScore}`;
        if (rememberAlertId(eventId)) {
          const event: RealtimeAlertEvent = {
            id: eventId,
            matchId: m.id,
            league: m.league,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeShort: m.homeShort,
            awayShort: m.awayShort,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            minuteOrTime: m.minuteOrTime,
            status: m.status,
            category: 'goal',
            triggerType: 'goal',
            title: `⚽ BUT ! ${m.homeShort} ${m.homeScore} – ${m.awayScore} ${m.awayShort}`,
            body: `${scoringTeam} marque (${m.minuteOrTime}) · ${m.league}`,
            isMajor: isMajorFootballLeague(m.league),
            createdAt: new Date().toISOString(),
            matchPatch: patch,
          };
          broadcastRealtimePayload({ type: 'alert:live', event });
          continue;
        }
      } else if (kickedOff) {
        const eventId = `evt_${m.id}_kickoff`;
        if (rememberAlertId(eventId)) {
          const event: RealtimeAlertEvent = {
            id: eventId,
            matchId: m.id,
            league: m.league,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeShort: m.homeShort,
            awayShort: m.awayShort,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            minuteOrTime: m.minuteOrTime,
            status: m.status,
            category: 'ai_signal',
            triggerType: 'kickoff',
            title: `▶ Coup d'envoi · ${m.homeTeam} vs ${m.awayTeam}`,
            body: `${m.league} démarre en direct (${m.minuteOrTime}).`,
            isMajor: isMajorFootballLeague(m.league),
            createdAt: new Date().toISOString(),
            matchPatch: patch,
          };
          broadcastRealtimePayload({ type: 'alert:live', event });
          continue;
        }
      } else if (finished) {
        const eventId = `evt_${m.id}_final_${m.homeScore}_${m.awayScore}`;
        if (rememberAlertId(eventId)) {
          const event: RealtimeAlertEvent = {
            id: eventId,
            matchId: m.id,
            league: m.league,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            homeShort: m.homeShort,
            awayShort: m.awayShort,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            minuteOrTime: m.minuteOrTime,
            status: m.status,
            category: 'momentum',
            triggerType: 'final_whistle',
            title: `🏁 Score final · ${m.homeShort} ${m.homeScore} – ${m.awayScore} ${m.awayShort}`,
            body: `${m.league} · Match terminé.`,
            isMajor: isMajorFootballLeague(m.league),
            createdAt: new Date().toISOString(),
            matchPatch: patch,
          };
          broadcastRealtimePayload({ type: 'alert:live', event });
          continue;
        }
      }

      if (patchChanged && (wsAlertClients.size > 0 || sseAlertClients.size > 0)) {
        broadcastRealtimePayload({ type: 'match:patch', patch });
      }
    }

    // Check if a previously live 365Scores/LiveScore match disappeared (finished)
    for (const [prevId, prev] of liveAlertSnapshot.entries()) {
      if (
        prev.status === 'live' &&
        (prevId.startsWith('live365_') || prevId.startsWith('livels_')) &&
        !freshMap.has(prevId)
      ) {
        const updatedFinished: SportsMatch = {
          ...prev,
          status: 'finished',
          minuteOrTime: 'Terminé',
        };
        liveAlertSnapshot.set(prevId, updatedFinished);
        const cachedItem = cachedById.get(prevId);
        if (cachedItem) {
          cachedItem.status = 'finished';
          cachedItem.minuteOrTime = 'Terminé';
        }
        const eventId = `evt_${prevId}_final_${prev.homeScore}_${prev.awayScore}`;
        if (rememberAlertId(eventId)) {
          const patch: RealtimeMatchPatch = {
            id: prevId,
            status: 'finished',
            homeScore: prev.homeScore,
            awayScore: prev.awayScore,
            minuteOrTime: 'Terminé',
          };
          const event: RealtimeAlertEvent = {
            id: eventId,
            matchId: prevId,
            league: prev.league,
            homeTeam: prev.homeTeam,
            awayTeam: prev.awayTeam,
            homeShort: prev.homeShort,
            awayShort: prev.awayShort,
            homeScore: prev.homeScore,
            awayScore: prev.awayScore,
            minuteOrTime: 'Terminé',
            status: 'finished',
            category: 'momentum',
            triggerType: 'final_whistle',
            title: `🏁 Score final · ${prev.homeShort} ${prev.homeScore} – ${prev.awayScore} ${prev.awayShort}`,
            body: `${prev.league} · Match terminé.`,
            isMajor: isMajorFootballLeague(prev.league),
            createdAt: new Date().toISOString(),
            matchPatch: patch,
          };
          broadcastRealtimePayload({ type: 'alert:live', event });
        }
      }
    }
  } catch {
    // Non-fatal fast watcher tick failure
  } finally {
    liveAlertTickInFlight = false;
  }
}

app.get('/api/alerts/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  sseAlertClients.add(res);
  res.write(
    `event: connected\ndata: ${JSON.stringify({ type: 'connected', serverTime: new Date().toISOString() })}\n\n`,
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseAlertClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseAlertClients.delete(res);
  });
});

app.get('/api/matches', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const data = await fetchRealTimeMatchesFromSportsFeed(force);
    return res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur lors du chargement du calendrier.';
    return res.status(502).json({ error: message });
  }
});

app.post('/api/matches/refresh', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const data = await fetchRealTimeMatchesFromSportsFeed(true);
    return res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erreur lors de l’actualisation.';
    return res.status(502).json({ error: message });
  }
});

app.get('/api/market-movements', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const feed = await fetchRealTimeMatchesFromSportsFeed(force);
    const movements = cachedMarketMovements.slice(0, 5).map((item) => {
      const liveMatch = feed.matches.find((m) => m.id === item.match.id);
      const effectiveMatch = liveMatch || item.match;
      const poisson = computePoissonExactScores(effectiveMatch, 3);
      return {
        ...item,
        match: effectiveMatch,
        exactScores: poisson.exactScores,
        expectedHomeGoals: poisson.expectedHomeGoals,
        expectedAwayGoals: poisson.expectedAwayGoals,
        expectedTotalGoals: poisson.expectedTotalGoals,
      };
    });
    return res.json({
      movements,
      serverTime: feed.serverTime,
      parisDate: feed.parisDate,
      cached: feed.cached,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erreur lors du chargement des mouvements de cotes.';
    return res.status(502).json({ error: message });
  }
});

app.get('/api/matches/details', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const matchId = String(req.query.matchId || '').slice(0, 80);
    const sportPath = String(req.query.sportPath || '').trim();
    const eventId = String(req.query.eventId || '').trim();
    const homeTeam = String(req.query.homeTeam || 'Domicile').slice(0, 100);
    const awayTeam = String(req.query.awayTeam || 'Extérieur').slice(0, 100);

    // Strict SSRF validation: allow only official ESPN or whitelisted live sport paths
    const isAllowedPath =
      /^(soccer|basketball|tennis|rugby)\/[a-zA-Z0-9._-]+$/.test(sportPath) ||
      /^live\/(365scores|livescore_soccer|livescore_basketball|livescore_tennis)$/.test(sportPath);
    if (!isAllowedPath) {
      return res.status(400).json({ error: 'Paramètre sportPath invalide.' });
    }
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(eventId)) {
      return res.status(400).json({ error: 'Paramètre eventId invalide.' });
    }

    const payload = await fetchAndCacheMatchDetails({
      matchId,
      sportPath,
      eventId,
      homeTeam,
      awayTeam,
    });
    return res.json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erreur lors du chargement des statistiques face-à-face.';
    return res.status(502).json({ error: message });
  }
});

app.post('/api/decisions/evaluate', async (req, res) => {
  try {
    const { match, userProfile } = req.body as {
      match?: SportsMatch;
      userProfile?: {
        riskProfile?: RiskProfile;
        favoriteSports?: string[];
        favoriteLeagues?: string[];
        bankroll?: number;
      };
    };

    if (!match || !match.id || !match.homeTeam || !match.awayTeam) {
      return res.status(400).json({ error: 'Données du match manquantes ou invalides.' });
    }

    // Strict server-side verification of daily SaaS quota for the Calibrated Decision Engine
    const entitlement = await resolveVerifiedUserSaaSStatus(req);
    const verifiedPremium = entitlement.plan === 'premium';
    const { record, quota } = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan);
    const alreadyEvaluatedToday = record.matchIds.has(match.id);
    if (!verifiedPremium && !alreadyEvaluatedToday && record.matchIds.size >= FREE_DAILY_AI_LIMIT) {
      return res.status(402).json({
        error: `Quota quotidien Starter atteint (${FREE_DAILY_AI_LIMIT}/${FREE_DAILY_AI_LIMIT} analyses IA gratuites aujourd’hui). Passez à Pro Élite pour un accès illimité.`,
        code: 'SAAS_QUOTA_EXCEEDED',
        quota,
      });
    }

    if (!verifiedPremium && !alreadyEvaluatedToday) {
      recordQuotaUsage(entitlement.subjectKey, match.id);
    }

    const riskProfile: RiskProfile = userProfile?.riskProfile || 'equilibre';
    const decisionsAi = getDecisionsClient();

    const safetyProfile = computeMatchSafetyProfile(match);
    const payloadSummary = {
      match: {
        id: match.id,
        sport: match.sport,
        league: match.league,
        status: match.status,
        score: `${match.homeScore}-${match.awayScore}`,
        time: match.minuteOrTime,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeForm: match.homeForm.join('-'),
        awayForm: match.awayForm.join('-'),
        tacticalContext: match.tacticalContext,
        stats: match.stats,
        odds: match.odds,
        aiBaselineWinProb: match.aiBaselineWinProb,
        safetyScore: safetyProfile.safetyScore,
        priorityTier: safetyProfile.priorityTier,
        safeMarketSuggestion: safetyProfile.safeMarketLabel,
      },
      userPreferences: {
        riskProfile,
        favoriteSports: userProfile?.favoriteSports ?? [match.sport],
        favoriteLeagues: userProfile?.favoriteLeagues ?? [],
        bankrollEur: userProfile?.bankroll ?? 500,
      },
    };

    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [
        {
          type: 'text',
          text:
            'Analyse statistique et probabiliste sportive priorisant les sélections à plus haute fiabilité et maîtrise du risque.\n' +
            JSON.stringify(payloadSummary),
        },
      ],
      questions: {
        is_value_bet: {
          type: 'noul',
          instructions:
            'Compte tenu des statistiques (xG, forme, écart de niveau, safetyScore) et des cotes proposées, ce match offre-t-il une opportunité fiable à espérance positive adaptée au profil de risque de l’utilisateur ?',
          criteria: {
            true_description: 'La probabilité estimée par les données offre une solidité statistique élevée avec un profil de risque maîtrisé.',
            false_description: 'La cote est trop basse ou le match présente trop de variance par rapport aux statistiques.',
          },
        },
        recommended_market: {
          type: 'choice',
          instructions:
            'Quel marché de pari offre la meilleure sécurité statistique et le meilleur ratio fiabilité / cote pour ce match ?',
          criteria: {
            home_win: 'Victoire directe de l’équipe à domicile.',
            draw: 'Match nul à la fin du temps réglementaire.',
            away_win: 'Victoire directe de l’équipe à l’extérieur.',
            over_2_5: 'Match offensif à score élevé (Plus de 2,5 buts ou total points haut).',
            btts_yes: 'Les deux équipes marquent (adapté aux matchs ouverts).',
            handicap_home: 'Victoire avec écart de l’équipe à domicile.',
          },
        },
        confidence_rubric: {
          type: 'score',
          instructions:
            'Quel est le niveau de fiabilité statistique du pronostic principal sur ce match ?',
          criteria: CONFIDENCE_RUBRIC,
        },
        upset_volatility: {
          type: 'score',
          instructions:
            'Quel est le niveau de volatilité et de risque de renversement de situation sur ce match ?',
          criteria: VOLATILITY_RUBRIC,
        },
      },
    });

    if (!result.answers) {
      return res.status(400).json({
        error: 'Évaluation bloquée par les filtres de sécurité du modèle.',
        feedback: result.prompt_feedback,
      });
    }

    const valueAnswer = result.answers.is_value_bet;
    const marketAnswer = result.answers.recommended_market;
    const confidenceAnswer = result.answers.confidence_rubric;
    const volatilityAnswer = result.answers.upset_volatility;

    const isValueBet = valueAnswer?.type === 'noul' ? valueAnswer.noul >= 0.55 : false;
    const valueBetProb = valueAnswer?.type === 'noul' ? valueAnswer.noul : 0.5;
    const marketKey = marketAnswer?.type === 'choice' ? marketAnswer.choice : 'home_win';
    const marketProbs = marketAnswer?.type === 'choice' ? marketAnswer.probabilities : {};

    const confScore = confidenceAnswer?.type === 'score' ? confidenceAnswer.score : 2;
    const confNorm = confScore / (CONFIDENCE_RUBRIC.length - 1);
    const confTopIdx =
      confidenceAnswer?.type === 'score'
        ? Object.entries(confidenceAnswer.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0]
        : undefined;
    const confLabel =
      confidenceAnswer?.type === 'score' && confTopIdx
        ? confidenceAnswer.legend[confTopIdx] || CONFIDENCE_RUBRIC[Math.round(confScore)]
        : CONFIDENCE_RUBRIC[Math.round(confScore)];

    const volScore = volatilityAnswer?.type === 'score' ? volatilityAnswer.score : 1;
    const volNorm = volScore / (VOLATILITY_RUBRIC.length - 1);
    const volTopIdx =
      volatilityAnswer?.type === 'score'
        ? Object.entries(volatilityAnswer.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0]
        : undefined;
    const volLabel =
      volatilityAnswer?.type === 'score' && volTopIdx
        ? volatilityAnswer.legend[volTopIdx] || VOLATILITY_RUBRIC[Math.round(volScore)]
        : VOLATILITY_RUBRIC[Math.round(volScore)];

    const chosenOdds =
      marketKey === 'home_win'
        ? match.odds.home
        : marketKey === 'away_win'
          ? match.odds.away
          : marketKey === 'draw' && match.odds.draw
            ? match.odds.draw
            : marketKey === 'btts_yes' && match.odds.bttsOdds
              ? match.odds.bttsOdds
              : match.odds.overOdds;

    const marketWinProb = marketProbs[marketKey] ?? Math.max(0.45, confNorm);

    const evaluation: DecisionEvaluation = {
      matchId: match.id,
      isValueBet,
      valueBetProb: Number((valueBetProb * 100).toFixed(1)),
      recommendedMarketKey: marketKey,
      recommendedMarketLabel: MARKET_LABELS_FR[marketKey] || marketKey,
      marketProbabilities: marketProbs,
      confidenceScore: Number(confScore.toFixed(2)),
      confidenceNormalized: Number((confNorm * 100).toFixed(1)),
      confidenceLabel: confLabel,
      volatilityScore: Number(volScore.toFixed(2)),
      volatilityNormalized: Number((volNorm * 100).toFixed(1)),
      volatilityLabel: volLabel,
      kellyStakePct: computeKellyStake(marketWinProb, chosenOdds, riskProfile),
      evaluatedAt: new Date().toISOString(),
    };

    recordQuotaUsage(entitlement.subjectKey, match.id);
    const updatedQuota = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan).quota;

    return res.json({ evaluation, quota: updatedQuota });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    return res.status(status).json({ error: message });
  }
});

app.post('/api/decisions/rank-matches', async (req, res) => {
  try {
    const { matches, userProfile } = req.body as {
      matches?: SportsMatch[];
      userProfile?: {
        riskProfile?: RiskProfile;
        favoriteSports?: string[];
        favoriteLeagues?: string[];
      };
    };

    if (!Array.isArray(matches) || matches.length === 0) {
      return res.status(400).json({ error: 'Liste de matchs requise pour le classement IA.' });
    }

    const decisionsAi = getDecisionsClient();
    const riskProfile: RiskProfile = userProfile?.riskProfile || 'equilibre';
    const favoriteSports = userProfile?.favoriteSports || ['football', 'basketball'];
    const favoriteLeagues = userProfile?.favoriteLeagues || [];

    const compactMatches = matches.map((m) => ({
      id: m.id,
      sport: m.sport,
      status: m.status,
      teams: `${m.homeTeam} vs ${m.awayTeam}`,
      score: `${m.homeScore}-${m.awayScore}`,
      xg: `${m.stats.xgHome}-${m.stats.xgAway}`,
      odds: m.odds,
      winProb: m.aiBaselineWinProb,
      tactical: m.tacticalContext,
    }));

    const questions: Record<
      string,
      { type: 'score'; instructions: string; criteria: string[] }
    > = {};

    for (const m of matches) {
      questions[`fit_${m.id}`] = {
        type: 'score',
        instructions: `Évalue la pertinence personnalisée du match "${m.homeTeam} vs ${m.awayTeam}" (${m.sport}, ${m.league}) pour un parieur au profil "${riskProfile}" dont les sports favoris sont ${favoriteSports.join(', ')} et les ligues favorites sont ${favoriteLeagues.length ? favoriteLeagues.join(', ') : 'aucune ligue spécifique'}.`,
        criteria: [
          'Faible adéquation ou risque excessif pour ce profil.',
          'Adéquation moyenne : opportunité secondaire.',
          'Bonne adéquation : statistiques solides et cotes équilibrées.',
          'Adéquation maximale : priorité recommandée pour ce profil utilisateur.',
        ],
      };
    }

    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [
        {
          type: 'text',
          text: JSON.stringify({
            userProfile: { riskProfile, favoriteSports, favoriteLeagues },
            matches: compactMatches,
          }),
        },
      ],
      questions,
    });

    if (!result.answers) {
      return res.status(400).json({ error: 'Classement IA bloqué par les filtres de sécurité.' });
    }

    const rankings: Record<string, { personalizationScore: number; fitNormalized: number }> = {};
    for (const m of matches) {
      const ans = result.answers[`fit_${m.id}`];
      if (ans?.type === 'score') {
        rankings[m.id] = {
          personalizationScore: Number(ans.score.toFixed(2)),
          fitNormalized: Number(((ans.score / 3) * 100).toFixed(0)),
        };
      }
    }

    return res.json({ rankings });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    return res.status(status).json({ error: message });
  }
});

const cachedDeepAnalyses = new Map<string, { payload: DeepAnalysisResult; fetchedAtMs: number }>();

function buildQuantitativeAnalysisFromRealData(params: {
  match: SportsMatch;
  details: MatchDetailsPayload | null;
  riskProfile: RiskProfile;
  bankroll: number;
  isPremium: boolean;
}): DeepAnalysisResult {
  const { match, details, riskProfile, bankroll, isPremium } = params;
  const favHome = match.aiBaselineWinProb.home >= match.aiBaselineWinProb.away;
  const favTeam = favHome ? match.homeTeam : match.awayTeam;
  const favProb = favHome ? match.aiBaselineWinProb.home : match.aiBaselineWinProb.away;
  const favOdds = favHome ? match.odds.home : match.odds.away;
  const kelly = computeKellyStake(favProb / 100, favOdds, riskProfile);
  const stakeEur = Math.max(5, Math.round((kelly / 100) * bankroll));

  const homeRec = details?.homeProfile?.standingSummary || details?.homeProfile?.recordSummary || `forme ${match.homeForm.join('-')}`;
  const awayRec = details?.awayProfile?.standingSummary || details?.awayProfile?.recordSummary || `forme ${match.awayForm.join('-')}`;

  return {
    matchId: match.id,
    headline: `${favTeam} favori statistique (${favProb}%) · ${match.league}`,
    tacticalSummary: `${match.homeTeam} (${homeRec}) reçoit ${match.awayTeam} (${awayRec}) avec un différentiel d'efficacité de ${match.stats.efficiencyIndexHome} contre ${match.stats.efficiencyIndexAway}. ${details?.h2hSummary || match.h2hSummary}`,
    keyStatisticalDrivers: [
      `${match.sport === 'football' ? 'xG projetés' : 'Projection offensive'} : ${match.homeTeam} ${match.stats.xgHome} vs ${match.awayTeam} ${match.stats.xgAway}.`,
      `Contrôle & pression : ${match.stats.possessionHome}%/${match.stats.possessionAway}% possession · ${match.stats.shotsOnTargetHome} vs ${match.stats.shotsOnTargetAway} actions cadrées.`,
      `Cotes marché officielles : ${match.odds.home.toFixed(2)}${match.odds.draw ? ` / ${match.odds.draw.toFixed(2)}` : ''} / ${match.odds.away.toFixed(2)} (${match.odds.overLine} @ ${match.odds.overOdds.toFixed(2)}).`,
    ],
    liveTriggerWatch:
      match.status === 'live'
        ? `Surveiller l'évolution des attaques dangereuses (${match.stats.dangerAttacksHome}-${match.stats.dangerAttacksAway}) et le momentum en direct.`
        : `Valider la composition officielle 45 min avant le coup d'envoi (${match.minuteOrTime} Paris) et suivre l'ouverture de la ligne ${match.odds.overLine}.`,
    riskAdjustedRecommendation: `Profil ${riskProfile} : exposition conseillée de ${kelly}% (${stakeEur} € sur ${bankroll} €) sur ${favTeam} (${favOdds.toFixed(2)}).`,
    premiumExpertStrategy: isPremium
      ? `Stratégie Pro Élite : couvrir le scénario serré via ${match.odds.overLine} @ ${match.odds.overOdds.toFixed(2)} ou double chance en cas d'ouverture tardive.`
      : undefined,
    generatedAt: new Date().toISOString(),
  };
}

app.get('/api/saas/quota', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const entitlement = await resolveVerifiedUserSaaSStatus(req);
  const { quota } = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan);
  return res.json({ quota });
});

app.post('/api/saas/consume', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const { matchId } = (req.body || {}) as { matchId?: string };
  const cleanId = typeof matchId === 'string' ? matchId.trim().slice(0, 80) : '';
  if (!cleanId) {
    return res.status(400).json({ error: 'Identifiant du match requis.' });
  }
  const entitlement = await resolveVerifiedUserSaaSStatus(req);
  const verifiedPremium = entitlement.plan === 'premium';
  const { record, quota } = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan);
  const alreadyUnlocked = record.matchIds.has(cleanId);
  if (!verifiedPremium && !alreadyUnlocked && record.matchIds.size >= FREE_DAILY_AI_LIMIT) {
    return res.status(402).json({
      allowed: false,
      code: 'SAAS_QUOTA_EXCEEDED',
      error: `Quota quotidien Starter atteint (${FREE_DAILY_AI_LIMIT}/${FREE_DAILY_AI_LIMIT}). Passez à Pro Élite pour continuer.`,
      quota,
    });
  }
  if (!verifiedPremium && !alreadyUnlocked) {
    recordQuotaUsage(entitlement.subjectKey, cleanId);
  }
  const updatedQuota = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan).quota;
  return res.json({ allowed: true, quota: updatedQuota });
});

app.post('/api/predictions/analyze', async (req, res) => {
  try {
    const { match, userProfile } = req.body as {
      match?: SportsMatch;
      userProfile?: { riskProfile?: RiskProfile; bankroll?: number };
    };

    if (!match || !match.id) {
      return res.status(400).json({ error: 'Match invalide pour l’analyse approfondie.' });
    }

    // Strict server-side verification via Firebase Auth Bearer token + Firestore users/{uid}
    const entitlement = await resolveVerifiedUserSaaSStatus(req);
    const verifiedPremium = entitlement.plan === 'premium';
    const { record, quota } = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan);

    const alreadyAnalyzedToday = record.matchIds.has(match.id);
    if (!verifiedPremium && !alreadyAnalyzedToday && record.matchIds.size >= FREE_DAILY_AI_LIMIT) {
      return res.status(402).json({
        error: `Quota quotidien Starter atteint (${FREE_DAILY_AI_LIMIT}/${FREE_DAILY_AI_LIMIT} analyses IA gratuites aujourd’hui). Passez à Pro Élite pour un accès illimité.`,
        code: 'SAAS_QUOTA_EXCEEDED',
        quota,
      });
    }

    if (!verifiedPremium && !alreadyAnalyzedToday) {
      recordQuotaUsage(entitlement.subjectKey, match.id);
    }

    const riskProfile: RiskProfile = userProfile?.riskProfile || 'equilibre';
    const bankroll = userProfile?.bankroll ?? 500;
    const cacheKey = `${match.id}:${riskProfile}:${verifiedPremium}:${match.status}`;
    const cached = cachedDeepAnalyses.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAtMs < 5 * 60 * 1000) {
      const updated = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan).quota;
      return res.json({ analysis: cached.payload, quota: updated });
    }

    // Fetch real H2H + 5-match form + team stats if available
    let details: MatchDetailsPayload | null = null;
    if (
      match.espnSportPath &&
      match.espnEventId &&
      (/^(soccer|basketball|tennis|rugby)\/[a-zA-Z0-9._-]+$/.test(match.espnSportPath) ||
        /^live\/(365scores|livescore_soccer|livescore_basketball|livescore_tennis)$/.test(
          match.espnSportPath,
        )) &&
      /^[a-zA-Z0-9_-]{1,32}$/.test(match.espnEventId)
    ) {
      try {
        details = await fetchAndCacheMatchDetails({
          matchId: match.id,
          sportPath: match.espnSportPath,
          eventId: match.espnEventId,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
        });
      } catch {
        details = null;
      }
    }

    const h2hLine = details?.h2hSummary || match.h2hSummary;
    const homeRecent = details?.homeProfile?.recentMatches
      ?.slice(0, 5)
      .map((r) => `${r.result}:${r.score} vs ${r.opponent}`)
      .join(', ');
    const awayRecent = details?.awayProfile?.recentMatches
      ?.slice(0, 5)
      .map((r) => `${r.result}:${r.score} vs ${r.opponent}`)
      .join(', ');

    const safetyProfile = computeMatchSafetyProfile(match);
    const promptText = `Analyse ce match sportif en français en donnant la priorité aux issues les plus fiables statistiquement (protection du capital).
Match : ${match.homeTeam} vs ${match.awayTeam} (${match.league}, ${match.sport}, statut: ${match.status}, temps: ${match.minuteOrTime}, score: ${match.homeScore}-${match.awayScore}).
Indice de sûreté interne : ${safetyProfile.safetyScore}/100 (${safetyProfile.priorityTier}), Option prudente : ${safetyProfile.safeMarketLabel} (~${safetyProfile.doubleChanceProb}% couverture).
Stats : Possession ${match.stats.possessionHome}%-${match.stats.possessionAway}%, xG/Projection ${match.stats.xgHome}-${match.stats.xgAway}, Tirs/Actions cadrées ${match.stats.shotsOnTargetHome}-${match.stats.shotsOnTargetAway}, Indice d'efficacité ${match.stats.efficiencyIndexHome}-${match.stats.efficiencyIndexAway}.
Forme : Domicile ${match.homeForm.join('-')} (${homeRecent || 'non précisé'}), Extérieur ${match.awayForm.join('-')} (${awayRecent || 'non précisé'}).
Face-à-face (H2H) : ${h2hLine}
Cotes : Domicile ${match.odds.home}, Nul ${match.odds.draw ?? 'N/A'}, Extérieur ${match.odds.away}, Ligne ${match.odds.overLine} @ ${match.odds.overOdds}.
Contexte tactique : ${match.tacticalContext}
Profil utilisateur : Risque ${riskProfile}, Bankroll ${bankroll} EUR, Abonnement Pro Élite vérifié : ${verifiedPremium ? 'Oui' : 'Non'}.`;

    const schema = {
      type: Type.OBJECT,
      properties: {
        headline: {
          type: Type.STRING,
          description: 'Titre court et percutant du pronostic personnalisé (max 12 mots).',
        },
        tacticalSummary: {
          type: Type.STRING,
          description: 'Synthèse tactique et algorithmique en 2 à 3 phrases précises.',
        },
        keyStatisticalDrivers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3 indicateurs statistiques clés qui orientent la prédiction.',
        },
        liveTriggerWatch: {
          type: Type.STRING,
          description: 'Signal en direct à surveiller pour déclencher une alerte ou ajuster la mise.',
        },
        riskAdjustedRecommendation: {
          type: Type.STRING,
          description: 'Recommandation de marché et gestion de mise adaptée au profil utilisateur.',
        },
        premiumExpertStrategy: {
          type: Type.STRING,
          description: 'Stratégie avancée exclusive (couverture ou combiné optimisé) si abonnement premium actif.',
        },
      },
      required: [
        'headline',
        'tacticalSummary',
        'keyStatisticalDrivers',
        'liveTriggerWatch',
        'riskAdjustedRecommendation',
      ],
    };

    const sysPrompt =
      'Tu es un analyste sportif quantitatif senior francophone. Fournis des analyses factuelles, concises et directement exploitables sans jamais promettre de gain garanti.';

    let parsed: Omit<DeepAnalysisResult, 'matchId' | 'generatedAt'> | null = null;
    const ai = getInteractionsClient();

    // 1. Primary Gemini 4 Hydrogen via Interactions API
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: sysPrompt,
        input: promptText,
        response_format: schema,
      });

      const lastStep = interaction.steps?.at(-1);
      let rawJson = '';
      if (lastStep?.type === 'model_output') {
        const textContent = lastStep.content?.find((c) => c.type === 'text');
        if (textContent && 'text' in textContent && textContent.text) {
          rawJson = textContent.text.trim();
        }
      }
      if (!rawJson && interaction.output_text) {
        rawJson = interaction.output_text.trim();
      }
      if (rawJson) {
        parsed = JSON.parse(rawJson) as Omit<DeepAnalysisResult, 'matchId' | 'generatedAt'>;
      }
    } catch {
      parsed = null;
    }

    // 2. Automatic failover to Gemini 3.1 Flash Lite if gemini-4-hydrogen is overloaded (503)
    if (!parsed) {
      try {
        const genRes = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: promptText,
          config: {
            systemInstruction: sysPrompt,
            responseMimeType: 'application/json',
            responseSchema: schema,
          },
        });
        if (genRes.text) {
          parsed = JSON.parse(genRes.text.trim()) as Omit<DeepAnalysisResult, 'matchId' | 'generatedAt'>;
        }
      } catch {
        parsed = null;
      }
    }

    const analysis: DeepAnalysisResult = parsed
      ? {
          matchId: match.id,
          headline: parsed.headline,
          tacticalSummary: parsed.tacticalSummary,
          keyStatisticalDrivers: (parsed.keyStatisticalDrivers || []).slice(0, 4),
          liveTriggerWatch: parsed.liveTriggerWatch,
          riskAdjustedRecommendation: parsed.riskAdjustedRecommendation,
          premiumExpertStrategy: verifiedPremium ? parsed.premiumExpertStrategy : undefined,
          generatedAt: new Date().toISOString(),
        }
      : buildQuantitativeAnalysisFromRealData({
          match,
          details,
          riskProfile,
          bankroll,
          isPremium: verifiedPremium,
        });

    recordQuotaUsage(entitlement.subjectKey, match.id);
    cachedDeepAnalyses.set(cacheKey, { payload: analysis, fetchedAtMs: Date.now() });
    const updatedQuota = getQuotaSnapshot(entitlement.subjectKey, entitlement.plan).quota;
    return res.json({ analysis, quota: updatedQuota });
  } catch (err) {
    const { status, message } = extractGeminiError(err);
    return res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  const alertWss = new WebSocketServer({ noServer: true });
  alertWss.on('connection', (ws) => {
    wsAlertClients.add(ws);
    try {
      ws.send(JSON.stringify({ type: 'connected', serverTime: new Date().toISOString() }));
    } catch {
      // ignore initial write error
    }
    ws.on('close', () => {
      wsAlertClients.delete(ws);
    });
    ws.on('error', () => {
      wsAlertClients.delete(ws);
    });
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const client of wsAlertClients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.ping();
        } catch {
          wsAlertClients.delete(client);
        }
      }
    }
  }, 20000);
  wsHeartbeatTimer.unref();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            res.setHeader(
              'Cache-Control',
              'no-store, no-cache, must-revalidate, proxy-revalidate',
            );
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (reqPath === '/ws/alerts') {
      alertWss.handleUpgrade(req, socket, head, (ws) => {
        alertWss.emit('connection', ws, req);
      });
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ApexProno server running on http://0.0.0.0:${PORT}`);
    void runLiveAlertsTick();
    const liveTimer = setInterval(() => {
      void runLiveAlertsTick();
    }, 4000);
    liveTimer.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
