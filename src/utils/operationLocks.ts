import { AppUser, CompanyOperationLock } from '../types';

export function buildOperationLock(user: AppUser): CompanyOperationLock {
  return {
    byUserId: user.id,
    byUserEmail: user.email,
    byUserName: user.name,
    startedAt: new Date().toISOString(),
  };
}

/** True se il blocco esiste e appartiene a un utente diverso da quello corrente. */
export function isLockHeldByOther(lock: CompanyOperationLock | undefined, currentUser: AppUser): boolean {
  return Boolean(lock && lock.byUserId !== currentUser.id);
}
