import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  BookmarkPlus,
  Check,
  Crown,
  Globe,
  LogIn,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, isOfflineFirestoreError, OperationType } from '../firebase';
import {
  MARKET_LABELS_FR,
  type DecisionEvaluation,
  type SportsMatch,
} from '../shared/sportsData';
import type { LocalUserPreferences } from '../services/offlineCache';

export type ChatRoomId = 'general' | 'football' | 'basketball' | 'tennis' | 'rugby';

export interface ChatMessageDoc {
  id: string;
  room: ChatRoomId;
  authorId: string;
  authorName: string;
  authorTier: 'free' | 'premium';
  text: string;
  matchId: string;
  matchTitle: string;
  market: string;
  odds: number;
  confidence: number;
  createdAtIso: string;
}

interface ChatRoomViewProps {
  user: User | null;
  authReady: boolean;
  profileReady: boolean;
  displayName: string;
  prefs: LocalUserPreferences;
  matches: SportsMatch[];
  evaluations: Record<string, DecisionEvaluation>;
  isOnline: boolean;
  preselectedMatchToShare: SportsMatch | null;
  onClearPreselectedShare: () => void;
  onOpenRegistration: () => void;
  onCopyPick: (match: SportsMatch, market: string, odds: number, confidence: number) => void;
  onSelectMatch: (match: SportsMatch) => void;
}

const ROOMS: { id: ChatRoomId; label: string }[] = [
  { id: 'general', label: 'Salon Général' },
  { id: 'football', label: 'Football · Grands Championnats' },
];

export const ChatRoomView: React.FC<ChatRoomViewProps> = ({
  user,
  authReady,
  profileReady,
  displayName,
  prefs,
  matches,
  evaluations,
  isOnline,
  preselectedMatchToShare,
  onClearPreselectedShare,
  onOpenRegistration,
  onCopyPick,
  onSelectMatch,
}) => {
  const [activeRoom, setActiveRoom] = useState<ChatRoomId>('football');
  const [messages, setMessages] = useState<ChatMessageDoc[]>([]);
  const [draftText, setDraftText] = useState('');
  const [attachedMatchId, setAttachedMatchId] = useState<string>('');
  const [showAttachPicker, setShowAttachPicker] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (preselectedMatchToShare) {
      setAttachedMatchId(preselectedMatchToShare.id);
      setActiveRoom(preselectedMatchToShare.sport === 'football' ? 'football' : 'general');
      onClearPreselectedShare();
    }
  }, [preselectedMatchToShare, onClearPreselectedShare]);

  useEffect(() => {
    if (!authReady || !user || !profileReady) {
      setMessages([]);
      return;
    }

    const roomPath = `chatRooms/${activeRoom}/messages`;
    const q = query(
      collection(db, 'chatRooms', activeRoom, 'messages'),
      where('room', '==', activeRoom),
      limit(100),
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs: (ChatMessageDoc & { sortMs: number })[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            const sortMs = data.createdAt?.toMillis
              ? data.createdAt.toMillis()
              : Date.now();
            return {
              id: data.id,
              room: data.room,
              authorId: data.authorId,
              authorName: data.authorName,
              authorTier: (data.authorTier === 'premium' ? 'premium' : 'free') as 'free' | 'premium',
              text: data.text,
              matchId: data.matchId || '',
              matchTitle: data.matchTitle || '',
              market: data.market || '',
              odds: typeof data.odds === 'number' ? data.odds : 0,
              confidence: typeof data.confidence === 'number' ? data.confidence : 0,
              createdAtIso: data.createdAt?.toDate
                ? data.createdAt.toDate().toISOString()
                : new Date().toISOString(),
              sortMs,
            };
          })
          .sort((a, b) => a.sortMs - b.sortMs);
        setMessages(docs);
        setSendError(null);
      },
      (err) => {
        setSendError('Connexion au salon momentanément interrompue.');
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, roomPath);
          } catch {
            // Non-fatal: already logged by handleFirestoreError
          }
        }
      },
    );

    return unsubscribe;
  }, [authReady, user, profileReady, activeRoom]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const attachedMatch = matches.find((m) => m.id === attachedMatchId) || null;

  const resolveAttachmentMeta = (m: SportsMatch) => {
    const evalItem = evaluations[m.id];
    const market = evalItem
      ? evalItem.recommendedMarketLabel
      : MARKET_LABELS_FR.home_win;
    const odds =
      evalItem?.recommendedMarketKey === 'away_win'
        ? m.odds.away
        : evalItem?.recommendedMarketKey === 'draw' && m.odds.draw
          ? m.odds.draw
          : evalItem?.recommendedMarketKey === 'over_2_5'
            ? m.odds.overOdds
            : evalItem?.recommendedMarketKey === 'btts_yes' && m.odds.bttsOdds
              ? m.odds.bttsOdds
              : m.odds.home;
    const confidence = evalItem
      ? Math.round(evalItem.confidenceNormalized)
      : m.aiBaselineWinProb.home;
    return { market, odds, confidence };
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setSendError('Veuillez vérifier votre adresse email avant de publier dans le chat.');
      return;
    }
    const text = draftText.trim();
    if (!text) return;
    if (!isOnline) {
      setSendError('Mode hors-ligne actif : reconnectez-vous pour publier dans le chat.');
      return;
    }

    setIsSending(true);
    setSendError(null);
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const msgPath = `chatRooms/${activeRoom}/messages/${msgId}`;

    let matchId = '';
    let matchTitle = '';
    let market = '';
    let odds = 0;
    let confidence = 0;

    if (attachedMatch) {
      const meta = resolveAttachmentMeta(attachedMatch);
      matchId = attachedMatch.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      matchTitle = `${attachedMatch.homeTeam} vs ${attachedMatch.awayTeam}`.slice(0, 120);
      market = meta.market.slice(0, 80);
      odds = Math.max(0, Math.min(500, Number(meta.odds.toFixed(2))));
      confidence = Math.max(0, Math.min(100, Math.round(meta.confidence)));
    }

    try {
      await setDoc(doc(db, 'chatRooms', activeRoom, 'messages', msgId), {
        id: msgId,
        room: activeRoom,
        authorId: user.uid,
        authorName: ((displayName || user.displayName || 'Membre Apex').trim() || 'Membre Apex').slice(0, 80),
        authorTier: prefs.subscriptionTier === 'premium' ? 'premium' : 'free',
        text: text.slice(0, 500),
        matchId,
        matchTitle,
        market,
        odds,
        confidence,
        createdAt: serverTimestamp(),
      });
      setDraftText('');
      setAttachedMatchId('');
      setShowAttachPicker(false);
    } catch (err) {
      setSendError('Impossible d’envoyer le message pour le moment.');
      if (!isOfflineFirestoreError(err)) {
        try {
          handleFirestoreError(err, OperationType.CREATE, msgPath);
        } catch {
          // Non-fatal UI surface
        }
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!user || !isOnline) return;
    const msgPath = `chatRooms/${activeRoom}/messages/${msgId}`;
    try {
      await deleteDoc(doc(db, 'chatRooms', activeRoom, 'messages', msgId));
    } catch (err) {
      setSendError('Impossible de supprimer ce message.');
      if (!isOfflineFirestoreError(err)) {
        try {
          handleFirestoreError(err, OperationType.DELETE, msgPath);
        } catch {
          // Non-fatal UI surface
        }
      }
    }
  };

  if (!user) {
    return (
      <div className="bg-[#131a26] border border-white/10 rounded-3xl p-6 sm:p-10 text-center max-w-xl mx-auto space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
          <MessageSquare className="w-6 h-6" />
        </div>
        <h2 className="font-display text-3xl font-bold text-white">
          Chat Communautaire des Pronostiqueurs
        </h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          Connectez-vous ou finalisez votre inscription pour échanger en temps réel et partager vos pronostics avec les autres membres, sans restriction géographique ni barrière VPN.
        </p>
        <button
          type="button"
          onClick={onOpenRegistration}
          className="min-h-[48px] px-6 py-3 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 hover:bg-emerald-400 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          <span>S’inscrire / Se connecter</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Room Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">
            Salon de Partage en Direct
          </h2>
          <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
            <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Accès international libre (compatible VPN) · Connecté en tant que {displayName}</span>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#131a26] border border-white/10 rounded-xl overflow-x-auto">
          {ROOMS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setActiveRoom(r.id)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeRoom === r.id
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Feed + Composer Container */}
      <div className="bg-[#131a26] border border-white/10 rounded-3xl flex flex-col h-[64vh] min-h-[420px] max-h-[680px] overflow-hidden">
        {!isOnline && (
          <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-200">
            <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Hors-ligne : les nouveaux messages seront disponibles dès le retour du réseau.</span>
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-600" />
              <div className="text-sm font-medium text-slate-300">
                Aucun message dans le salon {ROOMS.find((r) => r.id === activeRoom)?.label}
              </div>
              <p className="text-xs text-slate-400 max-w-sm">
                Soyez le premier à partager un pronostic ou une lecture tactique avec les utilisateurs connectés.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.authorId === user.uid;
              const linkedMatch = msg.matchId
                ? matches.find((m) => m.id === msg.matchId)
                : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[75%] rounded-2xl p-3.5 space-y-2 border ${
                      isMine
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-slate-100'
                        : 'bg-[#0b0f17] border-white/10 text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        <span>{msg.authorName}</span>
                        {msg.authorTier === 'premium' && (
                          <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="Membre Pro Élite" />
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                        <span>
                          {new Date(msg.createdAtIso).toLocaleTimeString('fr-FR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isMine && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg.id)}
                            aria-label="Supprimer ce message"
                            className="text-slate-400 hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>

                    {msg.matchTitle && (
                      <div className="mt-2 p-3 rounded-xl bg-[#131a26] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white truncate">
                            {msg.matchTitle}
                          </span>
                          <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                            Cote {msg.odds.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
                          <span className="truncate">{msg.market}</span>
                          <span className="font-mono tabular-nums shrink-0">
                            Confiance {msg.confidence}%
                          </span>
                        </div>

                        {linkedMatch && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                onCopyPick(linkedMatch, msg.market, msg.odds, msg.confidence);
                                setCopiedId(msg.id);
                                setTimeout(() => setCopiedId(null), 1600);
                              }}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium flex items-center gap-1.5 hover:bg-emerald-500/25 transition-colors"
                            >
                              {copiedId === msg.id ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedId === msg.id ? 'Ajouté' : 'Suivre ce prono'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectMatch(linkedMatch)}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-xs hover:text-white transition-colors"
                            >
                              Stats
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {/* Optional Match Attachment Picker */}
        {showAttachPicker && (
          <div className="px-4 py-3 border-t border-white/10 bg-[#0b0f17] space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-medium">Joindre un pronostic de match :</span>
              <button
                type="button"
                onClick={() => setShowAttachPicker(false)}
                className="text-slate-400 hover:text-white"
              >
                Fermer
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {matches.map((m) => {
                const selected = attachedMatchId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setAttachedMatchId(selected ? '' : m.id);
                      setShowAttachPicker(false);
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#131a26] border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {m.homeShort} vs {m.awayShort} ({m.odds.home.toFixed(2)})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSendMessage}
          className="p-3 sm:p-4 border-t border-white/10 bg-[#0b0f17] space-y-2"
        >
          {sendError && <div className="text-xs text-rose-400">{sendError}</div>}

          {attachedMatch && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#131a26] border border-emerald-500/30 text-xs">
              <span className="text-emerald-300 truncate">
                Prono joint : {attachedMatch.homeTeam} vs {attachedMatch.awayTeam} (
                {resolveAttachmentMeta(attachedMatch).market} @{' '}
                {resolveAttachmentMeta(attachedMatch).odds.toFixed(2)})
              </span>
              <button
                type="button"
                onClick={() => setAttachedMatchId('')}
                aria-label="Retirer le pronostic joint"
                className="text-slate-400 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAttachPicker((v) => !v)}
              aria-label="Joindre un pronostic"
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
                attachedMatch
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#131a26] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <input
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              maxLength={500}
              placeholder="Partagez un pronostic ou une analyse en direct..."
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#131a26] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />

            <button
              type="submit"
              disabled={isSending || !draftText.trim() || !isOnline}
              aria-label="Envoyer"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm flex items-center gap-1.5 hover:bg-emerald-400 disabled:opacity-50 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Envoyer</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
