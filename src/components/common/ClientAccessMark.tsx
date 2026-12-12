import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { AppUser } from '../../types';

/** Utente cliente con questa email (o undefined). */
export function findClientByEmail(users: AppUser[], email?: string): AppUser | undefined {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return undefined;
  return users.find(u => u.role === 'client' && (u.email || '').trim().toLowerCase() === clean);
}

/** Il cliente è entrato almeno una volta (ha impostato la password e fatto l'accesso). */
export const hasClientAccessed = (user?: AppUser | null) => Boolean(user?.lastLoginAt);

/**
 * Spunta verde accanto a un cliente invitato che ha già fatto il primo accesso (lastLoginAt, scritto
 * dall'app a ogni accesso). Nulla finché non è mai entrato.
 */
export const ClientAccessMark: React.FC<{ user?: AppUser | null; className?: string }> = ({ user, className = 'w-3.5 h-3.5' }) => {
  if (!hasClientAccessed(user)) return null;
  const when = new Date(user!.lastLoginAt!).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
  return (
    <span title={`Ha effettuato l'accesso (ultimo il ${when})`} aria-label="Ha effettuato l'accesso" className="inline-flex shrink-0">
      <CheckCircle2 className={`${className} text-[#3C6E47]`} />
    </span>
  );
};

/** Email del cliente seguita dalla spunta, se è già entrato. */
export const ClientEmailWithAccess: React.FC<{ email: string; users: AppUser[] }> = ({ email, users }) => (
  <span className="inline-flex items-center gap-1">
    <span>{email}</span>
    <ClientAccessMark user={findClientByEmail(users, email)} />
  </span>
);
