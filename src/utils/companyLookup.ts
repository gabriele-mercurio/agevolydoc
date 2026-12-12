import { EnterpriseEntity } from '../types';
import { throttledApiRequest } from './securityAndThrottling';
import { auth } from '../firebase';

// Le interrogazioni dei registri richiedono l'accesso: il server rifiuta le chiamate senza token.
async function authHeaders(): Promise<Record<string, string>> {
  const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
  return idToken ? { Authorization: `Bearer ${idToken}` } : {};
}

/**
 * "COMUNE (XX)": la sigla si aggiunge solo se il comune non la porta già. Toglie anche le sigle
 * ripetute ("MILANO (MI) (MI)") lasciate dai salvataggi precedenti.
 */
export function cityWithProvince(city?: string, province?: string): string {
  let c = (city || '').trim().replace(/(\s*\([A-Za-z]{2}\))+$/, m => m.match(/\s*\([A-Za-z]{2}\)/)![0]);
  const p = (province || '').trim().toUpperCase();
  if (!c) return '';
  if (p && !/\([A-Za-z]{2}\)$/.test(c)) c = `${c} (${p})`;
  return c;
}

/**
 * Cerca denominazione, sede e (se disponibile) ATECO di un'azienda dalla P.IVA o dal codice
 * fiscale tramite il server (VIES). Se l'azienda non si trova restituisce null; l'ATECO resta
 * vuoto se non è noto, mai un'ipotesi.
 */
export async function lookupCompanyOnly(fiscalCodeOrVatOrName: string): Promise<EnterpriseEntity | null> {
  const natural = fiscalCodeOrVatOrName.trim();
  const clean = natural.toUpperCase().replace(/[\s-]/g, '').replace(/^IT/, '');
  if (!clean || clean.length < 3) return null;

  try {
    const data = await throttledApiRequest<any>(
      `/api/lookup-company:${clean}`,
      async () => fetch('/api/lookup-company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ fiscalCode: clean, vatNumber: clean, query: natural }),
      }),
      { minIntervalMs: 250 }
    );

    if (data && data.success && data.company && data.company.companyName) {
      const comp = data.company;
      const name = (comp.companyName || '').trim();
      if (name && !name.toLowerCase().includes('non trovat') && !name.startsWith('Impresa Partita IVA') && !name.startsWith('Impresa P.IVA')) {
        return {
          id: 'ent_' + (comp.vatNumber || clean),
          companyName: name,
          vatNumber: comp.vatNumber || clean,
          atecoCode: comp.atecoCode || '',
          city: cityWithProvince(comp.city, comp.province),
          relationship: 'richiedente',
          isMainApplicant: true,
        };
      }
    }
  } catch (err) {
    console.warn('Lookup company error:', err);
  }

  return null;
}
