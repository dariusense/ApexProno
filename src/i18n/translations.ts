import type { AppLanguage } from '../shared/sportsData';

export const LANGUAGE_OPTIONS: { id: AppLanguage; short: string; label: string }[] = [
  { id: 'fr', short: 'FR', label: 'Français' },
  { id: 'en', short: 'EN', label: 'English' },
  { id: 'es', short: 'ES', label: 'Español' },
];

export interface UiStrings {
  navPredictions: string;
  navChat: string;
  navPremium: string;
  navAlerts: string;
  navOffline: string;
  navSignIn: string;
  navProfile: string;
  offlineLabel: string;
  offlineBanner: string;
  restoreNetwork: string;
  updateAvailable: string;
  updateNow: string;
  updating: string;
  liveBadge: string;
  finishedBadge: string;
  trendingBadge: string;
  friendlyBadge: string;
  internationalBadge: string;
  seeAiAnalysis: string;
  syncingCalendar: string;
  adaptiveAlgorithmTitle: string;
  liveMatchesStat: string;
  trackedPicksStat: string;
  rankForProfile: string;
  rankingInProgress: string;
  refreshShort: string;
  refreshingShort: string;
  favoritesCount: string;
  calendarTitle: string;
  updatedAt: string;
  refreshCalendar: string;
  refreshingCalendar: string;
  allCalendar: string;
  sportAll: string;
  statusAll: string;
  statusTrending: string;
  statusLive: string;
  statusUpcoming: string;
  statusFinished: string;
  statusFavorites: string;
  catAll: string;
  catClubs: string;
  catInternational: string;
  catFriendly: string;
  allLeagues: string;
  parisTime: string;
  statsAndAi: string;
  emptyTitle: string;
  emptyLiveDesc: string;
  emptyFilterDesc: string;
  showTrendingBtn: string;
  showAllCalendarBtn: string;
  sourcesLabel: string;
  mobilePronos: string;
  mobileChat: string;
  mobilePremium: string;
  mobileAlerts: string;
  mobileProfile: string;
  languageLabel: string;
  uncheckAllFavorites: string;
  liveWindowStatus: string;
  liveUpcomingQueueTitle: string;
  splashSubtitle: string;
  developedByTogettech: string;
  followMatch: string;
  followingMatch: string;
  followedMatchesTitle: string;
  tabLiveStats: string;
  tabLineups: string;
  tabFormH2H: string;
  tabAiDecision: string;
  officialLineup: string;
  prematchLineup: string;
  startersLabel: string;
  substitutesLabel: string;
  keyEventsTitle: string;
  autoRefreshLive: string;
  fullMatchStatsTitle: string;
  noLineupYet: string;
  tabAllSections: string;
  scorersAndCardsTitle: string;
  scorersLabel: string;
  bookedPlayersLabel: string;
  noGoalsYet: string;
  noCardsYet: string;
  liveTickerTitle: string;
  liveTickerUpcomingFallback: string;
  liveTickerEmptyConfigured: string;
  scrollHintLabel: string;
  todayLabel: string;
  tomorrowLabel: string;
  footerGamblingNotice: string;
}

export const UI_TRANSLATIONS: Record<AppLanguage, UiStrings> = {
  fr: {
    navPredictions: 'Pronostics',
    navChat: 'Chat',
    navPremium: 'Premium',
    navAlerts: 'Alertes',
    navOffline: 'Hors-Ligne',
    navSignIn: 'Connexion',
    navProfile: 'Profil',
    offlineLabel: 'Hors-ligne',
    offlineBanner: 'Mode hors-ligne actif — Consultation des données et pronostics en cache local.',
    restoreNetwork: 'Rétablir réseau',
    updateAvailable: 'Une nouvelle version d’ApexProno est disponible pour votre application installée.',
    updateNow: 'Mettre à jour',
    updating: 'Mise à jour...',
    liveBadge: 'EN DIRECT',
    finishedBadge: 'TERMINÉ',
    trendingBadge: 'Tendance',
    friendlyBadge: 'Amical',
    internationalBadge: 'International',
    seeAiAnalysis: 'Voir l’analyse IA',
    syncingCalendar: 'Synchronisation du calendrier sportif en direct...',
    adaptiveAlgorithmTitle: 'Algorithme Adaptatif',
    liveMatchesStat: 'Matchs en direct',
    trackedPicksStat: 'Pronostics suivis',
    rankForProfile: 'Trier par pertinence IA',
    rankingInProgress: 'Optimisation en cours...',
    refreshShort: 'Actualiser',
    refreshingShort: 'Mise à jour...',
    favoritesCount: 'Favoris',
    calendarTitle: 'Calendrier (4+ jours)',
    updatedAt: 'Mis à jour à',
    refreshCalendar: 'Actualiser calendrier & scores',
    refreshingCalendar: 'Recherche du calendrier...',
    allCalendar: 'Tout le calendrier',
    sportAll: 'Tous',
    statusAll: 'Tous',
    statusTrending: 'Tendances',
    statusLive: 'En direct',
    statusUpcoming: 'À venir',
    statusFinished: 'Terminés',
    statusFavorites: 'Favoris',
    catAll: 'Toutes catégories',
    catClubs: 'Clubs & Championnats',
    catInternational: 'Internationaux',
    catFriendly: 'Amicaux',
    allLeagues: 'Tous les championnats',
    parisTime: 'Heure Paris',
    statsAndAi: 'Stats & Décision IA',
    emptyTitle: 'Aucun match trouvé pour ce filtre',
    emptyLiveDesc:
      'Aucun match n’est en cours à cette heure exacte. Les coups d’envoi européens et internationaux débutent dans l’après-midi et la soirée (heure de Paris).',
    emptyFilterDesc:
      'Ajustez la date, la catégorie ou réinitialisez les filtres pour afficher les 4 prochains jours.',
    showTrendingBtn: 'Voir les matchs tendances',
    showAllCalendarBtn: 'Afficher tout le calendrier',
    sourcesLabel: 'Sources calendrier en direct :',
    mobilePronos: 'Pronos',
    mobileChat: 'Chat',
    mobilePremium: 'Premium',
    mobileAlerts: 'Alertes',
    mobileProfile: 'Profil',
    languageLabel: 'Langue',
    uncheckAllFavorites: 'Tout décocher',
    liveWindowStatus: '0 match en jeu à cette heure exacte · Actualisation auto 10 s',
    liveUpcomingQueueTitle: 'Prochains coups d’envoi en direct aujourd’hui',
    splashSubtitle: 'Pronostics & Scores en Temps Réel',
    developedByTogettech: 'Application développée par TOGETTECH',
    followMatch: 'Suivre le match',
    followingMatch: 'Match suivi',
    followedMatchesTitle: 'Matchs suivis en direct',
    tabLiveStats: 'Stats & Direct',
    tabLineups: 'Alignements',
    tabFormH2H: 'Forme & H2H',
    tabAiDecision: 'Décision IA',
    officialLineup: 'Alignement officiel',
    prematchLineup: 'Effectif d’avant-match',
    startersLabel: 'Titulaires',
    substitutesLabel: 'Remplaçants',
    keyEventsTitle: 'Faits de jeu & Chronologie',
    autoRefreshLive: 'Suivi temps réel · 8 s',
    fullMatchStatsTitle: 'Statistiques complètes du match',
    noLineupYet: 'Les compositions officielles et effectifs complets sont publiés avant le coup d’envoi pour les compétitions couvertes.',
    tabAllSections: 'Tout voir',
    scorersAndCardsTitle: 'Buteurs & Joueurs avertis',
    scorersLabel: 'Buteurs',
    bookedPlayersLabel: 'Avertissements (Cartons)',
    noGoalsYet: 'Aucun but marqué pour le moment.',
    noCardsYet: 'Aucun joueur averti pour le moment.',
    liveTickerTitle: 'Matchs en direct',
    liveTickerUpcomingFallback: 'Matchs en direct (0)',
    liveTickerEmptyConfigured: 'Aucun match en direct selon votre configuration enregistrée.',
    scrollHintLabel: 'Glisser ↔',
    todayLabel: 'Aujourd’hui',
    tomorrowLabel: 'Demain',
    footerGamblingNotice:
      'Conformément à la réglementation sur les paris sportifs, les analyses statistiques ne constituent pas une incitation au jeu. Jouer comporte des risques (endettement, dépendance) : appelez le 09 74 75 13 13. Accès strictement réservé aux personnes âgées de 18 ans et plus (+18).',
  },
  en: {
    navPredictions: 'Predictions',
    navChat: 'Chat',
    navPremium: 'Premium',
    navAlerts: 'Alerts',
    navOffline: 'Offline',
    navSignIn: 'Sign in',
    navProfile: 'Profile',
    offlineLabel: 'Offline',
    offlineBanner: 'Offline mode active — Browsing locally cached matches and predictions.',
    restoreNetwork: 'Restore network',
    updateAvailable: 'A new version of ApexProno is ready for your installed app.',
    updateNow: 'Update now',
    updating: 'Updating...',
    liveBadge: 'LIVE',
    finishedBadge: 'FINISHED',
    trendingBadge: 'Trending',
    friendlyBadge: 'Friendly',
    internationalBadge: 'International',
    seeAiAnalysis: 'Open AI analysis',
    syncingCalendar: 'Syncing live sports schedule...',
    adaptiveAlgorithmTitle: 'Adaptive Engine',
    liveMatchesStat: 'Live matches',
    trackedPicksStat: 'Tracked picks',
    rankForProfile: 'Rank by AI edge',
    rankingInProgress: 'Optimizing...',
    refreshShort: 'Refresh',
    refreshingShort: 'Updating...',
    favoritesCount: 'Favorites',
    calendarTitle: 'Schedule (4+ days)',
    updatedAt: 'Updated at',
    refreshCalendar: 'Refresh schedule & scores',
    refreshingCalendar: 'Fetching schedule...',
    allCalendar: 'Full schedule',
    sportAll: 'All',
    statusAll: 'All',
    statusTrending: 'Trending',
    statusLive: 'Live',
    statusUpcoming: 'Upcoming',
    statusFinished: 'Finished',
    statusFavorites: 'Favorites',
    catAll: 'All categories',
    catClubs: 'Clubs & Leagues',
    catInternational: 'International',
    catFriendly: 'Friendlies',
    allLeagues: 'All championships',
    parisTime: 'Paris time',
    statsAndAi: 'Stats & AI Decision',
    emptyTitle: 'No matches match the active filter',
    emptyLiveDesc:
      'No official matches are currently in play at this exact hour. Upcoming European and international kickoffs start later today (Paris time).',
    emptyFilterDesc:
      'Adjust the date, category, or reset filters to browse the next 4 days.',
    showTrendingBtn: 'Show trending matches',
    showAllCalendarBtn: 'Show full schedule',
    sourcesLabel: 'Live schedule sources:',
    mobilePronos: 'Picks',
    mobileChat: 'Chat',
    mobilePremium: 'Premium',
    mobileAlerts: 'Alerts',
    mobileProfile: 'Profile',
    languageLabel: 'Language',
    uncheckAllFavorites: 'Uncheck all',
    liveWindowStatus: '0 matches in play right now · Auto-refreshing every 10s',
    liveUpcomingQueueTitle: 'Next live kickoffs today',
    splashSubtitle: 'Real-Time Picks & Live Scores',
    developedByTogettech: 'Application developed by TOGETTECH',
    followMatch: 'Follow match',
    followingMatch: 'Following',
    followedMatchesTitle: 'Followed Live Matches',
    tabLiveStats: 'Live & Stats',
    tabLineups: 'Lineups',
    tabFormH2H: 'Form & H2H',
    tabAiDecision: 'AI Decision',
    officialLineup: 'Confirmed XI',
    prematchLineup: 'Pre-match Squad',
    startersLabel: 'Starters',
    substitutesLabel: 'Substitutes',
    keyEventsTitle: 'Match Timeline',
    autoRefreshLive: 'Live tracker · 8s',
    fullMatchStatsTitle: 'Full Match Statistics',
    noLineupYet: 'Official starting lineups and pre-match squads appear ahead of kickoff when published by the competition.',
    tabAllSections: 'Full Match Hub',
    scorersAndCardsTitle: 'Goalscorers & Cautioned Players',
    scorersLabel: 'Scorers',
    bookedPlayersLabel: 'Bookings (Cards)',
    noGoalsYet: 'No goals scored yet.',
    noCardsYet: 'No players booked yet.',
    liveTickerTitle: 'Live Matches',
    liveTickerUpcomingFallback: 'Live Matches (0)',
    liveTickerEmptyConfigured: 'No live matches matching your saved configuration right now.',
    scrollHintLabel: 'Swipe ↔',
    todayLabel: 'Today',
    tomorrowLabel: 'Tomorrow',
    footerGamblingNotice:
      'In accordance with sports betting regulations, statistical insights are informational only. Gambling involves financial risk and addiction. Strictly restricted to individuals aged 18 years and older (18+).',
  },
  es: {
    navPredictions: 'Pronósticos',
    navChat: 'Chat',
    navPremium: 'Premium',
    navAlerts: 'Alertas',
    navOffline: 'Sin red',
    navSignIn: 'Conectar',
    navProfile: 'Perfil',
    offlineLabel: 'Sin red',
    offlineBanner: 'Modo sin conexión activo — Consultando partidos y pronósticos en caché local.',
    restoreNetwork: 'Restablecer red',
    updateAvailable: 'Hay una nueva versión de ApexProno disponible para tu aplicación instalada.',
    updateNow: 'Actualizar',
    updating: 'Actualizando...',
    liveBadge: 'EN VIVO',
    finishedBadge: 'FINALIZADO',
    trendingBadge: 'Tendencia',
    friendlyBadge: 'Amistoso',
    internationalBadge: 'Internacional',
    seeAiAnalysis: 'Ver análisis IA',
    syncingCalendar: 'Sincronizando calendario deportivo en vivo...',
    adaptiveAlgorithmTitle: 'Motor Adaptativo',
    liveMatchesStat: 'Partidos en vivo',
    trackedPicksStat: 'Pronósticos seguidos',
    rankForProfile: 'Ordenar por IA',
    rankingInProgress: 'Optimizando...',
    refreshShort: 'Actualizar',
    refreshingShort: 'Actualizando...',
    favoritesCount: 'Favoritos',
    calendarTitle: 'Calendario (4+ días)',
    updatedAt: 'Actualizado a las',
    refreshCalendar: 'Actualizar calendario y marcadores',
    refreshingCalendar: 'Buscando calendario...',
    allCalendar: 'Todo el calendario',
    sportAll: 'Todos',
    statusAll: 'Todos',
    statusTrending: 'Tendencias',
    statusLive: 'En vivo',
    statusUpcoming: 'Próximos',
    statusFinished: 'Finalizados',
    statusFavorites: 'Favoritos',
    catAll: 'Todas categorías',
    catClubs: 'Clubes y Ligas',
    catInternational: 'Internacionales',
    catFriendly: 'Amistosos',
    allLeagues: 'Todas las competiciones',
    parisTime: 'Hora París',
    statsAndAi: 'Stats y Decisión IA',
    emptyTitle: 'Ningún partido coincide con el filtro',
    emptyLiveDesc:
      'No hay partidos oficiales en juego a esta hora exacta. Los próximos encuentros comienzan más tarde hoy (hora de París).',
    emptyFilterDesc:
      'Ajusta la fecha o categoría, o restablece los filtros para ver los próximos 4 días.',
    showTrendingBtn: 'Ver partidos en tendencia',
    showAllCalendarBtn: 'Ver todo el calendario',
    sourcesLabel: 'Fuentes en directo:',
    mobilePronos: 'Pronos',
    mobileChat: 'Chat',
    mobilePremium: 'Premium',
    mobileAlerts: 'Alertas',
    mobileProfile: 'Perfil',
    languageLabel: 'Idioma',
    uncheckAllFavorites: 'Desmarcar todo',
    liveWindowStatus: '0 partidos en juego ahora mismo · Actualización cada 10 s',
    liveUpcomingQueueTitle: 'Próximos inicios en vivo hoy',
    splashSubtitle: 'Pronósticos y Marcadores en Vivo',
    developedByTogettech: 'Aplicación desarrollada por TOGETTECH',
    followMatch: 'Seguir partido',
    followingMatch: 'Siguiendo',
    followedMatchesTitle: 'Partidos seguidos en vivo',
    tabLiveStats: 'Directo & Stats',
    tabLineups: 'Alineaciones',
    tabFormH2H: 'Forma & H2H',
    tabAiDecision: 'Decisión IA',
    officialLineup: 'Alineación oficial',
    prematchLineup: 'Plantilla previa',
    startersLabel: 'Titulares',
    substitutesLabel: 'Suplentes',
    keyEventsTitle: 'Cronología del partido',
    autoRefreshLive: 'Seguimiento en vivo · 8s',
    fullMatchStatsTitle: 'Estadísticas completas',
    noLineupYet: 'Las alineaciones oficiales y convocatorias previas se publican antes del inicio.',
    tabAllSections: 'Vista completa',
    scorersAndCardsTitle: 'Goleadores y Amonestados',
    scorersLabel: 'Goleadores',
    bookedPlayersLabel: 'Amonestaciones (Tarjetas)',
    noGoalsYet: 'Sin goles por el momento.',
    noCardsYet: 'Ningún jugador amonestado.',
    liveTickerTitle: 'Partidos en vivo',
    liveTickerUpcomingFallback: 'Partidos en vivo (0)',
    liveTickerEmptyConfigured: 'Ningún partido en vivo según tu configuración guardada.',
    scrollHintLabel: 'Deslizar ↔',
    todayLabel: 'Hoy',
    tomorrowLabel: 'Mañana',
    footerGamblingNotice:
      'De acuerdo con la normativa sobre apuestas deportivas, los análisis estadísticos son meramente informativos. El juego conlleva riesgos financieros y de adicción. Uso estrictamente reservado a mayores de 18 años (+18).',
  },
};
