/**
 * Protezione unica contro il browser pieno (QuotaExceededError, circa 5 MB per sito).
 * Il localStorage qui è solo una copia locale: se una scrittura non ci sta, si liberano le copie
 * più grandi che si ricaricano da Firestore (aziende e check-list) e si riprova; se ancora non
 * basta la scrittura si salta con un avviso in console, senza mai interrompere la pagina
 * (un errore non gestito dentro React la lascia bianca).
 */

const RECOVERABLE_CACHE = (key: string) =>
  key === 'fa_suite_managed_companies_v1' || key.startsWith('fa_suite_company_checklists_');

const isQuotaError = (e: unknown) =>
  e instanceof DOMException &&
  (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);

export function installSafeStorage() {
  if (typeof Storage === 'undefined') return;
  const proto = Storage.prototype as Storage & { __safeSetItem?: boolean };
  if (proto.__safeSetItem) return;
  const original = proto.setItem;

  proto.setItem = function (this: Storage, key: string, value: string) {
    try {
      original.call(this, key, value);
      return;
    } catch (e) {
      if (!isQuotaError(e)) throw e;
    }
    try {
      Object.keys(this).filter(k => k !== key && RECOVERABLE_CACHE(k)).forEach(k => this.removeItem(k));
      original.call(this, key, value);
    } catch {
      console.warn(`Copia locale "${key}" non salvata: spazio del browser esaurito.`);
    }
  };
  proto.__safeSetItem = true;
}

installSafeStorage();
