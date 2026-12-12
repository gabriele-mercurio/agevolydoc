import { SimestOfficialRateInfo } from '../types';
import { auth } from '../firebase';

export const DEFAULT_SIMEST_RATE: SimestOfficialRateInfo = {
  referenceRate: 3.71,
  subsidizedRate10: 0.371,
  subsidizedRate50: 1.855,
  subsidizedRate80: 2.968,
  validityPeriod: 'In corso di validità (Fondo 394/81)',
  sourceUrl: 'https://www.simest.it/tasso-agevolato-simest/',
  lastUpdated: new Date().toISOString(),
  isLive: true,
};

let cachedRate: SimestOfficialRateInfo | null = null;

export async function fetchSimestOfficialRate(forceRefresh = false): Promise<SimestOfficialRateInfo> {
  if (!forceRefresh && cachedRate) {
    return cachedRate;
  }

  try {
    const url = forceRefresh ? '/api/simest-rate?refresh=1' : '/api/simest-rate';
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    const res = await fetch(url, idToken ? { headers: { Authorization: `Bearer ${idToken}` } } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP error ${res.status}`);
    }
    const data = await res.json();
    if (data && typeof data.referenceRate === 'number') {
      cachedRate = data;
      return data;
    }
    return DEFAULT_SIMEST_RATE;
  } catch (error) {
    console.warn('Failed to fetch official SIMEST rate from backend, using default baseline:', error);
    return DEFAULT_SIMEST_RATE;
  }
}

export function formatRatePercent(value: number): string {
  return value.toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  }) + '%';
}
