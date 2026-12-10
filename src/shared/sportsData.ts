export type SportId = 'football' | 'basketball' | 'tennis' | 'rugby';
export type RiskProfile = 'prudent' | 'equilibre' | 'audacieux';
export type MatchCategory = 'club' | 'international' | 'friendly';
export type AppLanguage = 'fr' | 'en' | 'es';
export type SaaSPlanTier = 'free' | 'premium';
export const FREE_DAILY_AI_LIMIT = 3;

export interface SaasQuotaStatus {
  plan: SaaSPlanTier;
  dailyLimit: number | null;
  usedToday: number;
  remainingToday: number | null;
  resetDateParis: string;
  unlockedMatchIds?: string[];
}

export type MatchPriorityTier = 'priority_safe' | 'high_edge' | 'standard';

export interface MatchSafetyProfile {
  safetyScore: number;
  priorityTier: MatchPriorityTier;
  dominantSide: 'home' | 'away';
  dominantTeam: string;
  dominantWinProb: number;
  doubleChanceProb: number;
  safeMarketLabel: string;
  safeMarketOddsEstimate: number;
  formEdgeLabel: string;
  isMajorLeague: boolean;
  reasonSummary: string;
}

export interface MomentumPoint {
  minute: string;
  home: number;
  away: number;
}

export interface MatchStats {
  possessionHome: number;
  possessionAway: number;
  xgHome: number;
  xgAway: number;
  shotsOnTargetHome: number;
  shotsOnTargetAway: number;
  dangerAttacksHome: number;
  dangerAttacksAway: number;
  efficiencyIndexHome: number;
  efficiencyIndexAway: number;
}

export interface MatchOdds {
  home: number;
  draw: number | null;
  away: number;
  overLine: string;
  overOdds: number;
  bttsOdds: number | null;
  trend: 'up' | 'down' | 'stable';
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface TeamStatLine {
  label: string;
  value: string;
}

export interface RecentTeamMatch {
  dateLabel: string;
  opponent: string;
  score: string;
  result: 'W' | 'D' | 'L';
  competition?: string;
}

export interface H2HMeeting {
  dateLabel: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: string;
  awayScore: string;
}

export interface MatchComparisonStat {
  key: string;
  label: string;
  homeValue: string;
  awayValue: string;
  homePct: number;
}

export interface MatchKeyEvent {
  minute: string;
  type: 'goal' | 'yellow' | 'red' | 'sub' | 'info';
  teamSide: 'home' | 'away' | 'neutral';
  playerName?: string;
  detail: string;
}

export interface TeamLineupPlayer {
  name: string;
  number?: string;
  position: string;
  isStarter: boolean;
}

export interface TeamLineup {
  teamName: string;
  status: 'official' | 'prematch_squad';
  formation?: string;
  coach?: string;
  starters: TeamLineupPlayer[];
  substitutes: TeamLineupPlayer[];
}

export interface TeamIndividualProfile {
  teamName: string;
  recordSummary: string;
  standingSummary: string;
  stats: TeamStatLine[];
  recentMatches: RecentTeamMatch[];
}

export interface MatchDetailsPayload {
  matchId: string;
  liveStatusLabel?: string;
  liveHomeScore?: number;
  liveAwayScore?: number;
  matchStatsComparison?: MatchComparisonStat[];
  keyEvents?: MatchKeyEvent[];
  homeLineup?: TeamLineup;
  awayLineup?: TeamLineup;
  h2hSummary: string;
  h2hMeetings: H2HMeeting[];
  homeProfile: TeamIndividualProfile;
  awayProfile: TeamIndividualProfile;
  fetchedAt: string;
}

export interface SportsMatch {
  id: string;
  sport: SportId;
  category?: MatchCategory;
  espnSportPath?: string;
  espnEventId?: string;
  league: string;
  country: string;
  status: 'live' | 'upcoming' | 'finished';
  matchDate: string; // YYYY-MM-DD (Europe/Paris)
  matchDateLabel: string; // Ex: "Aujourd’hui · 8 déc."
  minuteOrTime: string;
  homeTeam: string;
  awayTeam: string;
  homeShort: string;
  awayShort: string;
  homeScore: number;
  awayScore: number;
  homeForm: ('W' | 'D' | 'L')[];
  awayForm: ('W' | 'D' | 'L')[];
  h2hSummary: string;
  tacticalContext: string;
  stats: MatchStats;
  odds: MatchOdds;
  momentumSeries: MomentumPoint[];
  aiBaselineWinProb: {
    home: number;
    draw: number;
    away: number;
  };
  isPremiumFeatured: boolean;
  trendingScore?: number;
  isTrending?: boolean;
  expertNote?: {
    analystName: string;
    analystRole: string;
    verdict: string;
    recommendedStakeUnits: number;
    expectedValuePct: number;
  };
}

export interface MatchesFeedResponse {
  matches: SportsMatch[];
  serverTime: string;
  parisDate: string;
  sources: GroundingSource[];
  cached?: boolean;
}

export interface DecisionEvaluation {
  matchId: string;
  isValueBet: boolean;
  valueBetProb: number;
  recommendedMarketKey: string;
  recommendedMarketLabel: string;
  marketProbabilities: Record<string, number>;
  confidenceScore: number;
  confidenceNormalized: number;
  confidenceLabel: string;
  volatilityScore: number;
  volatilityNormalized: number;
  volatilityLabel: string;
  kellyStakePct: number;
  evaluatedAt: string;
}

export interface DeepAnalysisResult {
  matchId: string;
  headline: string;
  tacticalSummary: string;
  keyStatisticalDrivers: string[];
  liveTriggerWatch: string;
  riskAdjustedRecommendation: string;
  premiumExpertStrategy?: string;
  generatedAt: string;
}

export const MARKET_LABELS_FR: Record<string, string> = {
  home_win: 'Victoire Domicile (1)',
  draw: 'Match Nul (X)',
  away_win: 'Victoire Extérieur (2)',
  over_2_5: 'Plus de 2,5 buts / Points Hauts',
  btts_yes: 'Les deux équipes marquent',
  handicap_home: 'Handicap Domicile (-1 / -4.5)',
};

export function isMajorFootballLeagueShared(league: string): boolean {
  const n = String(league || '').toLowerCase();
  return (
    n.includes('champions league') ||
    n.includes('ligue des champions') ||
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
    n.includes('can ') ||
    n.includes('nations league') ||
    n.includes('copa') ||
    n.includes('eredivisie') ||
    n.includes('primeira') ||
    n.includes('liga portugal')
  );
}

function formPoints(form: ('W' | 'D' | 'L')[]): number {
  return form.reduce((acc, r) => acc + (r === 'W' ? 3 : r === 'D' ? 1 : 0), 0);
}

export function computeMatchSafetyProfile(match: SportsMatch): MatchSafetyProfile {
  const homeProb = match.aiBaselineWinProb?.home ?? 40;
  const awayProb = match.aiBaselineWinProb?.away ?? 30;
  const drawProb = match.aiBaselineWinProb?.draw ?? Math.max(10, 100 - homeProb - awayProb);

  const dominantSide: 'home' | 'away' = homeProb >= awayProb ? 'home' : 'away';
  const dominantTeam = dominantSide === 'home' ? match.homeTeam : match.awayTeam;
  const dominantShort =
    (dominantSide === 'home' ? match.homeShort : match.awayShort) || dominantTeam.slice(0, 3).toUpperCase();
  const dominantWinProb = Math.max(homeProb, awayProb);
  const doubleChanceProb = Math.min(95, Math.round(dominantWinProb + drawProb * 0.85));

  const favOdds = dominantSide === 'home' ? match.odds.home : match.odds.away;
  const oppOdds = dominantSide === 'home' ? match.odds.away : match.odds.home;
  const homeFormPts = formPoints(match.homeForm || []);
  const awayFormPts = formPoints(match.awayForm || []);
  const favFormPts = dominantSide === 'home' ? homeFormPts : awayFormPts;
  const oppFormPts = dominantSide === 'home' ? awayFormPts : homeFormPts;
  const formDiff = favFormPts - oppFormPts;

  const favXg = dominantSide === 'home' ? match.stats.xgHome : match.stats.xgAway;
  const oppXg = dominantSide === 'home' ? match.stats.xgAway : match.stats.xgHome;
  const xgDiff = Number((favXg - oppXg).toFixed(2));

  const favEff = dominantSide === 'home' ? match.stats.efficiencyIndexHome : match.stats.efficiencyIndexAway;
  const oppEff = dominantSide === 'home' ? match.stats.efficiencyIndexAway : match.stats.efficiencyIndexHome;
  const effDiff = favEff - oppEff;

  const isMajorLeague = isMajorFootballLeagueShared(match.league);

  let score = 40;
  score += Math.max(0, (dominantWinProb - 38) * 1.15);
  score += Math.max(0, (doubleChanceProb - 68) * 0.45);
  score += Math.max(-4, Math.min(9, formDiff * 0.85));
  score += Math.max(-4, Math.min(8, xgDiff * 5.5));
  score += Math.max(-3, Math.min(5, effDiff * 0.25));
  if (favOdds >= 1.15 && favOdds <= 1.65 && oppOdds >= 3.2) {
    score += 7;
  } else if (favOdds > 1.65 && favOdds <= 1.95) {
    score += 3;
  }
  if (isMajorLeague) score += 4;

  const safetyScore = Math.max(35, Math.min(97, Math.round(score)));
  const priorityTier: MatchPriorityTier =
    safetyScore >= 76 || (dominantWinProb >= 60 && doubleChanceProb >= 80)
      ? 'priority_safe'
      : safetyScore >= 64 || dominantWinProb >= 53
        ? 'high_edge'
        : 'standard';

  let safeMarketLabel = `${dominantShort} ou Nul (Double Chance)`;
  let safeMarketOddsEstimate = Math.max(
    1.12,
    Number((1 / Math.min(0.89, doubleChanceProb / 100)).toFixed(2)),
  );
  if (dominantWinProb >= 64 && favOdds <= 1.68) {
    safeMarketLabel = `${dominantShort} Victoire Directe`;
    safeMarketOddsEstimate = favOdds;
  } else if (doubleChanceProb < 74) {
    safeMarketLabel = `${match.odds.overLine} / ${dominantShort} ou Nul`;
    safeMarketOddsEstimate = Math.min(favOdds, match.odds.overOdds);
  }

  const formEdgeLabel =
    formDiff >= 4
      ? `Forme +${formDiff} pts`
      : xgDiff >= 0.4
        ? `xG +${xgDiff.toFixed(2)}`
        : `${favFormPts}/15 pts forme`;

  const reasonSummary = `Favori ${dominantTeam} (${dominantWinProb}% prob. · Double Chance ${doubleChanceProb}% · ${formEdgeLabel})`;

  return {
    safetyScore,
    priorityTier,
    dominantSide,
    dominantTeam,
    dominantWinProb,
    doubleChanceProb,
    safeMarketLabel,
    safeMarketOddsEstimate,
    formEdgeLabel,
    isMajorLeague,
    reasonSummary,
  };
}

export const AVAILABLE_LEAGUES: { name: string; sport: SportId; country: string }[] = [
  { name: 'Ligue des Champions', sport: 'football', country: 'Europe' },
  { name: 'Ligue Europa', sport: 'football', country: 'Europe' },
  { name: 'Ligue Conférence', sport: 'football', country: 'Europe' },
  { name: 'Ligue 1 McDonald’s', sport: 'football', country: 'France' },
  { name: 'Premier League', sport: 'football', country: 'Angleterre' },
  { name: 'LaLiga', sport: 'football', country: 'Espagne' },
  { name: 'Serie A', sport: 'football', country: 'Italie' },
  { name: 'Bundesliga', sport: 'football', country: 'Allemagne' },
  { name: 'Liga Portugal', sport: 'football', country: 'Portugal' },
  { name: 'Matchs Amicaux Internationaux', sport: 'football', country: 'International' },
];

export const INITIAL_MATCHES: SportsMatch[] = [
  {
    id: 'psg_bayern_ucl_01',
    sport: 'football',
    category: 'club',
    league: 'Ligue des Champions',
    country: 'Europe',
    status: 'live',
    matchDate: new Date().toISOString().slice(0, 10),
    matchDateLabel: 'Aujourd’hui',
    minuteOrTime: "64'",
    homeTeam: 'Paris SG',
    awayTeam: 'Bayern Munich',
    homeShort: 'PSG',
    awayShort: 'FCB',
    homeScore: 2,
    awayScore: 1,
    homeForm: ['W', 'W', 'D', 'W', 'W'],
    awayForm: ['W', 'L', 'W', 'W', 'D'],
    h2hSummary: '3 victoires PSG, 2 victoires Bayern sur les 5 derniers duels européens',
    tacticalContext:
      'Paris presse haut sur le couloir droit depuis la 52e minute (PPDA 7.4). Le Bayern a reculé son bloc mais reste dangereux en transition rapide.',
    stats: {
      possessionHome: 56,
      possessionAway: 44,
      xgHome: 2.18,
      xgAway: 1.34,
      shotsOnTargetHome: 7,
      shotsOnTargetAway: 4,
      dangerAttacksHome: 48,
      dangerAttacksAway: 31,
      efficiencyIndexHome: 84,
      efficiencyIndexAway: 71,
    },
    odds: {
      home: 1.62,
      draw: 4.1,
      away: 5.25,
      overLine: 'Plus de 3,5 buts',
      overOdds: 1.88,
      bttsOdds: 1.42,
      trend: 'down',
    },
    momentumSeries: [
      { minute: "10'", home: 52, away: 48 },
      { minute: "20'", home: 44, away: 56 },
      { minute: "30'", home: 61, away: 39 },
      { minute: "45'", home: 58, away: 42 },
      { minute: "55'", home: 69, away: 31 },
      { minute: "64'", home: 74, away: 26 },
    ],
    aiBaselineWinProb: { home: 64, draw: 21, away: 15 },
    isPremiumFeatured: true,
    isTrending: true,
    trendingScore: 1120,
    expertNote: {
      analystName: 'Marc Delacroix',
      analystRole: 'Analyste Tactique Football',
      verdict:
        'Le différentiel xG (+0.84) en faveur du PSG et la fatigue des latéraux bavarois ouvrent une fenêtre nette sur un 3e but parisien ou Plus de 3,5 buts.',
      recommendedStakeUnits: 3,
      expectedValuePct: 11.4,
    },
  },
  {
    id: 'om_lyon_l1_04',
    sport: 'football',
    category: 'club',
    league: 'Ligue 1 McDonald’s',
    country: 'France',
    status: 'upcoming',
    matchDate: new Date().toISOString().slice(0, 10),
    matchDateLabel: 'Aujourd’hui',
    minuteOrTime: '21:00',
    homeTeam: 'Olympique de Marseille',
    awayTeam: 'Olympique Lyonnais',
    homeShort: 'OM',
    awayShort: 'OL',
    homeScore: 0,
    awayScore: 0,
    homeForm: ['W', 'D', 'W', 'L', 'W'],
    awayForm: ['W', 'W', 'D', 'W', 'W'],
    h2hSummary: 'Plus de 2,5 buts validé lors de 4 des 5 dernières confrontations au Vélodrome',
    tacticalContext:
      'Deux équipes portées vers l’avant (2.1 buts marqués/match en moyenne). Défense centrale lyonnaise amoindrie par une suspension.',
    stats: {
      possessionHome: 54,
      possessionAway: 46,
      xgHome: 1.89,
      xgAway: 1.45,
      shotsOnTargetHome: 6,
      shotsOnTargetAway: 5,
      dangerAttacksHome: 42,
      dangerAttacksAway: 36,
      efficiencyIndexHome: 78,
      efficiencyIndexAway: 75,
    },
    odds: {
      home: 1.98,
      draw: 3.65,
      away: 3.7,
      overLine: 'Plus de 2,5 buts',
      overOdds: 1.68,
      bttsOdds: 1.58,
      trend: 'up',
    },
    momentumSeries: [
      { minute: 'J-5', home: 54, away: 46 },
      { minute: 'J-4', home: 60, away: 40 },
      { minute: 'J-3', home: 52, away: 48 },
      { minute: 'J-2', home: 58, away: 42 },
      { minute: 'J-1', home: 57, away: 43 },
    ],
    aiBaselineWinProb: { home: 49, draw: 25, away: 26 },
    isPremiumFeatured: true,
    isTrending: true,
    trendingScore: 115,
    expertNote: {
      analystName: 'Marc Delacroix',
      analystRole: 'Analyste Tactique Football',
      verdict:
        'Match ouvert attendu : l’indicateur combiné BTTS + Plus de 2,5 buts affiche un taux historique de 78% sur cette affiche.',
      recommendedStakeUnits: 2,
      expectedValuePct: 7.9,
    },
  },
  {
    id: 'arsenal_inter_ucl_06',
    sport: 'football',
    category: 'club',
    league: 'Ligue des Champions',
    country: 'Europe',
    status: 'upcoming',
    matchDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    matchDateLabel: 'Demain',
    minuteOrTime: '21:00',
    homeTeam: 'Arsenal',
    awayTeam: 'Inter Milan',
    homeShort: 'ARS',
    awayShort: 'INT',
    homeScore: 0,
    awayScore: 0,
    homeForm: ['W', 'W', 'D', 'W', 'W'],
    awayForm: ['W', 'W', 'W', 'D', 'W'],
    h2hSummary: 'Choc tactique très fermé, 0.85 xGA concédé en moyenne par l’Inter',
    tacticalContext:
      'Arsenal domine les coups de pied arrêtés (14 buts cette saison), mais l’Inter excelle dans la défense à 5 en bloc médian.',
    stats: {
      possessionHome: 58,
      possessionAway: 42,
      xgHome: 1.52,
      xgAway: 1.19,
      shotsOnTargetHome: 5,
      shotsOnTargetAway: 4,
      dangerAttacksHome: 39,
      dangerAttacksAway: 29,
      efficiencyIndexHome: 82,
      efficiencyIndexAway: 83,
    },
    odds: {
      home: 2.05,
      draw: 3.35,
      away: 3.85,
      overLine: 'Moins de 2,5 buts',
      overOdds: 1.79,
      bttsOdds: 1.85,
      trend: 'stable',
    },
    momentumSeries: [
      { minute: 'J-5', home: 51, away: 49 },
      { minute: 'J-4', home: 53, away: 47 },
      { minute: 'J-3', home: 50, away: 50 },
      { minute: 'J-2', home: 55, away: 45 },
      { minute: 'J-1', home: 54, away: 46 },
    ],
    aiBaselineWinProb: { home: 46, draw: 29, away: 25 },
    isPremiumFeatured: true,
    isTrending: true,
    trendingScore: 140,
    expertNote: {
      analystName: 'Claire Vasseur',
      analystRole: 'Data Scientist Football Européen',
      verdict:
        'Forte asymétrie sur le marché des corners et double chance Arsenal/Nul + Moins de 3,5 buts pour sécuriser la bankroll.',
      recommendedStakeUnits: 2,
      expectedValuePct: 6.8,
    },
  },
];

export interface RealtimeMatchPatch {
  id: string;
  status: 'live' | 'upcoming' | 'finished';
  homeScore: number;
  awayScore: number;
  minuteOrTime: string;
}

export interface RealtimeAlertEvent {
  id: string;
  matchId: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  homeShort: string;
  awayShort: string;
  homeScore: number;
  awayScore: number;
  minuteOrTime: string;
  status: 'live' | 'upcoming' | 'finished';
  category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
  triggerType: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle' | 'kickoff';
  title: string;
  body: string;
  isMajor: boolean;
  createdAt: string;
  matchPatch: RealtimeMatchPatch;
}

export function evaluatePickOutcome(
  market: string,
  match: SportsMatch,
): 'won' | 'lost' | null {
  if (match.status !== 'finished') return null;
  const home = Number(match.homeScore ?? 0);
  const away = Number(match.awayScore ?? 0);
  const m = String(market || '').toLowerCase().trim();

  if (m.includes('double chance') || m.includes('1x') || m.includes('x2') || m.includes('12')) {
    if (m.includes('1x')) return home >= away ? 'won' : 'lost';
    if (m.includes('x2')) return away >= home ? 'won' : 'lost';
    if (m.includes('12')) return home !== away ? 'won' : 'lost';
  }
  if (m.includes('victoire domicile') || m === 'home_win' || m.includes('(1)')) {
    return home > away ? 'won' : 'lost';
  }
  if (m.includes('victoire extérieur') || m.includes('victoire exterieur') || m === 'away_win' || m.includes('(2)')) {
    return away > home ? 'won' : 'lost';
  }
  if (m.includes('match nul') || m === 'draw' || m.includes('(x)')) {
    return home === away ? 'won' : 'lost';
  }
  if (m.includes('plus de 2,5') || m.includes('over 2.5') || m === 'over_2_5') {
    return home + away >= 3 ? 'won' : 'lost';
  }
  if (m.includes('moins de 2,5') || m.includes('under 2.5')) {
    return home + away <= 2 ? 'won' : 'lost';
  }
  if (m.includes('moins de 3,5') || m.includes('under 3.5')) {
    return home + away <= 3 ? 'won' : 'lost';
  }
  if (m.includes('deux équipes marquent') || m.includes('deux equipes marquent') || m === 'btts_yes') {
    return home >= 1 && away >= 1 ? 'won' : 'lost';
  }
  if (m.includes('handicap domicile') || m === 'handicap_home') {
    return home - away >= 2 ? 'won' : 'lost';
  }
  return null;
}

