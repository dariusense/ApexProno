import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { CheckCircle2, LifeBuoy, LogIn, MessageSquare, Send, ShieldCheck, WifiOff } from 'lucide-react';
import { db, handleFirestoreError, isOfflineFirestoreError, OperationType } from '../firebase';

interface SupportContactCardProps {
  user: User | null;
  isOnline: boolean;
  onSignIn: () => void;
}

interface UserSupportTicket {
  id: string;
  subject: string;
  message: string;
  status: 'nouveau' | 'traite';
  adminReply?: string;
  replySenderName?: string;
  createdAtMs: number;
  createdAtIso: string;
  repliedAtIso?: string;
}

const SUBJECT_MIN = 3;
const SUBJECT_MAX = 120;
const MESSAGE_MIN = 5;
const MESSAGE_MAX = 1500;

export const SupportContactCard: React.FC<SupportContactCardProps> = ({
  user,
  isOnline,
  onSignIn,
}) => {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sentOk, setSentOk] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tickets, setTickets] = useState<UserSupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  useEffect(() => {
    if (!user || !user.emailVerified) {
      setTickets([]);
      setLoadingTickets(false);
      return;
    }

    setLoadingTickets(true);
    const userTicketsQuery = query(
      collection(db, 'supportMessages'),
      where('userId', '==', user.uid),
      limit(50),
    );

    const unsub = onSnapshot(
      userTicketsQuery,
      (snapshot) => {
        const parsed: UserSupportTicket[] = snapshot.docs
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
              subject: typeof d.subject === 'string' ? d.subject : '(Sans objet)',
              message: typeof d.message === 'string' ? d.message : '',
              status: (d.status === 'traite' ? 'traite' : 'nouveau') as 'nouveau' | 'traite',
              adminReply: typeof d.adminReply === 'string' ? d.adminReply : undefined,
              replySenderName:
                typeof d.replySenderName === 'string' ? d.replySenderName : 'ApexProno Support',
              createdAtMs,
              createdAtIso,
              repliedAtIso,
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setTickets(parsed);
        setLoadingTickets(false);
      },
      (err) => {
        setLoadingTickets(false);
        if (!isOfflineFirestoreError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, 'supportMessages');
          } catch {
            // Non-fatal UI surface
          }
        }
      },
    );

    return () => unsub();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setErrorMsg('Veuillez vous connecter avec votre compte Google pour contacter le support.');
      return;
    }
    if (!isOnline) {
      setErrorMsg('Connexion Internet requise pour envoyer un message au support.');
      return;
    }

    const cleanSubject = subject.trim().slice(0, SUBJECT_MAX);
    const cleanMessage = message.trim().slice(0, MESSAGE_MAX);

    if (cleanSubject.length < SUBJECT_MIN) {
      setErrorMsg(`L’objet doit contenir au moins ${SUBJECT_MIN} caractères.`);
      return;
    }
    if (cleanMessage.length < MESSAGE_MIN) {
      setErrorMsg(`Le message doit contenir au moins ${MESSAGE_MIN} caractères.`);
      return;
    }

    const rawEmail = (user.email || 'utilisateur@apexprono.app').trim();
    const userEmail = (rawEmail.length >= 3 ? rawEmail : 'utilisateur@apexprono.app').slice(0, 160);
    const userName = ((user.displayName || 'Parieur Apex').trim() || 'Parieur Apex').slice(0, 80);

    setIsSending(true);
    setErrorMsg(null);
    setSentOk(false);

    try {
      await addDoc(collection(db, 'supportMessages'), {
        userId: user.uid,
        userEmail,
        userName,
        subject: cleanSubject,
        message: cleanMessage,
        status: 'nouveau',
        createdAt: serverTimestamp(),
      });
      setSubject('');
      setMessage('');
      setSentOk(true);
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        setErrorMsg('Réseau indisponible : impossible de transmettre le message pour le moment.');
      } else {
        setErrorMsg('Impossible d’envoyer votre message. Veuillez réessayer dans un instant.');
        try {
          handleFirestoreError(err, OperationType.CREATE, 'supportMessages');
        } catch {
          // Non-fatal UI surface
        }
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section
      id="support-contact"
      className="bg-[#131a26] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h3 className="font-display text-2xl font-bold text-white">Support & Assistance</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Besoin d’aide sur un abonnement Pro Élite, un pronostic ou votre compte ? Écrivez directement à{' '}
            <span className="text-emerald-300 font-medium">ApexProno Support</span>.
          </p>
        </div>
        <LifeBuoy className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
      </div>

      {!user || !user.emailVerified ? (
        <div className="rounded-xl bg-[#0b0f17] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-300 leading-relaxed">
            Connectez-vous avec Google afin d’envoyer un message au support et suivre les réponses de{' '}
            <span className="text-white font-medium">ApexProno Support</span>.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-emerald-400 transition-colors shrink-0 whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span>Connexion Google</span>
          </button>
        </div>
      ) : (
        <>
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {!isOnline && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-200">
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Hors-ligne : reconnectez-vous à Internet pour envoyer votre message.</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="support-subject" className="font-medium text-slate-300">
                  Objet
                </label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {subject.length}/{SUBJECT_MAX}
                </span>
              </div>
              <input
                id="support-subject"
                type="text"
                value={subject}
                maxLength={SUBJECT_MAX}
                onChange={(e) => {
                  setSubject(e.target.value);
                  if (sentOk) setSentOk(false);
                }}
                placeholder="Ex : Question sur l’accès Pro Élite ou un match"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="support-message" className="font-medium text-slate-300">
                  Message
                </label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {message.length}/{MESSAGE_MAX}
                </span>
              </div>
              <textarea
                id="support-message"
                rows={4}
                value={message}
                maxLength={MESSAGE_MAX}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (sentOk) setSentOk(false);
                }}
                placeholder="Décrivez votre demande avec un maximum de précisions..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0f17] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 transition-colors resize-y min-h-[104px]"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            {sentOk && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Message transmis à <span className="font-semibold text-white">ApexProno Support</span>. La réponse apparaîtra directement ci-dessous.
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-400">
                Destinataire : <span className="text-emerald-300 font-medium">ApexProno Support</span>
              </span>
              <button
                type="submit"
                disabled={isSending || !isOnline}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>{isSending ? 'Envoi en cours...' : 'Envoyer au support'}</span>
              </button>
            </div>
          </form>

          {/* User's Support Conversation History & Replies from ApexProno Support */}
          {(loadingTickets || tickets.length > 0) && (
            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Vos échanges avec ApexProno Support ({tickets.length})</span>
                </span>
              </div>

              {loadingTickets ? (
                <div className="h-20 rounded-xl bg-[#0b0f17] border border-white/5 animate-pulse" />
              ) : (
                <div className="space-y-2.5">
                  {tickets.map((t) => (
                    <article
                      key={t.id}
                      className="rounded-xl bg-[#0b0f17] border border-white/10 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-semibold text-white truncate">{t.subject}</div>
                          <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {new Date(t.createdAtIso).toLocaleString('fr-FR', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            t.adminReply || t.status === 'traite'
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {t.adminReply ? 'Répondu' : t.status === 'traite' ? 'Traité' : 'En attente'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {t.message}
                      </p>

                      {t.adminReply && (
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-emerald-300 inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{t.replySenderName || 'ApexProno Support'}</span>
                            </span>
                            {t.repliedAtIso && (
                              <span className="font-mono text-slate-400 tabular-nums">
                                {new Date(t.repliedAtIso).toLocaleString('fr-FR', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-wrap">
                            {t.adminReply}
                          </p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
