export type SportId = 'football' | 'basketball' | 'tennis' | 'rugby';
export type RiskProfile = 'prudent' | 'equilibre' | 'audacieux';
export type MatchCategory = 'club' | 'international' | 'friendly';
export type AppLanguage = 'fr' | 'en' | 'es';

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
