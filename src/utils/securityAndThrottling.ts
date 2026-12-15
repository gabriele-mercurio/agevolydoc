/**
 * Security, Anti-Bot Honeypot, Auth Rate-Limiter & API Request Throttler
 * for Agevoly Platform
 */

// =========================================================================
// 1. HONEYPOT & BOT DETECTION
// =========================================================================

export interface HoneypotValidationResult {
  isBot: boolean;
  reason?: string;
}

/**
 * Validates honeypot fields and completion timing.
 * Real humans take several seconds to fill out forms; automated bots submit in milliseconds
 * and automatically populate hidden input fields.
 */
export function validateHoneypot(
  honeypotValue: string | undefined | null,
  formStartTimeMs: number,
  minCompletionTimeMs: number = 1000
): HoneypotValidationResult {
  // Check 1: Invisible honeypot trap field filled
  if (honeypotValue && honeypotValue.trim().length > 0) {
    return {
      isBot: true,
      reason: 'Rilevato campo trappola invisibile compilato (Honeypot Trap).',
    };
  }

  // Check 2: Unnaturally fast submission (Time-based honeypot)
  if (formStartTimeMs > 0) {
    const elapsed = Date.now() - formStartTimeMs;
    if (elapsed < minCompletionTimeMs) {
      return {
        isBot: true,
        reason: `Tempo di compilazione non umano (${Math.round(elapsed)}ms). Rilevato bot automatizzato.`,
      };
    }
  }

  return { isBot: false };
}

// =========================================================================
// 2. AUTH RATE LIMITER & BRUTE-FORCE PROTECTION
// =========================================================================

const AUTH_RATE_LIMIT_STORAGE_KEY = 'agevoly_auth_rate_limits_v1';

export interface AuthRateLimitStatus {
  isLocked: boolean;
  attemptsCount: number;
  remainingAttempts: number;
  lockoutSecondsRemaining: number;
  maxAttempts: number;
  totalLockoutDurationSeconds: number;
}

interface StoredAuthLimiterRecord {
  attempts: number;
  lockoutUntil: number; // timestamp
  lastAttempt: number;
}

function getStoredRateLimitMap(): Record<string, StoredAuthLimiterRecord> {
  try {
    const raw = localStorage.getItem(AUTH_RATE_LIMIT_STORAGE_KEY) || sessionStorage.getItem(AUTH_RATE_LIMIT_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn('Could not read auth rate limit storage:', e);
  }
  return {};
}

function saveStoredRateLimitMap(data: Record<string, StoredAuthLimiterRecord>) {
  try {
    const serialized = JSON.stringify(data);
    localStorage.setItem(AUTH_RATE_LIMIT_STORAGE_KEY, serialized);
    sessionStorage.setItem(AUTH_RATE_LIMIT_STORAGE_KEY, serialized);
  } catch (e) {
    console.warn('Could not save auth rate limit storage:', e);
  }
}

// Rate Limiter Rules
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const BASE_LOCKOUT_SECONDS = 60; // 60 seconds initial lockout

const MAX_REGISTER_ATTEMPTS = 4;
const REGISTER_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const REGISTER_LOCKOUT_SECONDS = 120; // 2 minutes lockout

/**
 * Gets the current rate-limit and brute-force lockout status for an action/account.
 */
export function getAuthRateLimitStatus(
  action: 'login' | 'register',
  identifier: string = 'global'
): AuthRateLimitStatus {
  const key = `${action}_${identifier.toLowerCase().trim() || 'anon'}`;
  const map = getStoredRateLimitMap();
  const record = map[key];
  const now = Date.now();
  const maxAttempts = action === 'login' ? MAX_LOGIN_ATTEMPTS : MAX_REGISTER_ATTEMPTS;
  const defaultLockout = action === 'login' ? BASE_LOCKOUT_SECONDS : REGISTER_LOCKOUT_SECONDS;
  const windowMs = action === 'login' ? LOGIN_WINDOW_MS : REGISTER_WINDOW_MS;

  if (!record) {
    return {
      isLocked: false,
      attemptsCount: 0,
      remainingAttempts: maxAttempts,
      lockoutSecondsRemaining: 0,
      maxAttempts,
      totalLockoutDurationSeconds: defaultLockout,
    };
  }

  // Check if active lockout exists
  if (record.lockoutUntil > now) {
    const secondsRemaining = Math.max(1, Math.ceil((record.lockoutUntil - now) / 1000));
    return {
      isLocked: true,
      attemptsCount: record.attempts,
      remainingAttempts: 0,
      lockoutSecondsRemaining: secondsRemaining,
      maxAttempts,
      totalLockoutDurationSeconds: defaultLockout,
    };
  }

  // If a previous lockout has expired (lockoutUntil <= now), release the lockout completely
  if (record.lockoutUntil > 0 && record.lockoutUntil <= now) {
    delete map[key];
    saveStoredRateLimitMap(map);
    return {
      isLocked: false,
      attemptsCount: 0,
      remainingAttempts: maxAttempts,
      lockoutSecondsRemaining: 0,
      maxAttempts,
      totalLockoutDurationSeconds: defaultLockout,
    };
  }

  // Check if window has expired to reset counter
  if (now - record.lastAttempt > windowMs) {
    delete map[key];
    saveStoredRateLimitMap(map);
    return {
      isLocked: false,
      attemptsCount: 0,
      remainingAttempts: maxAttempts,
      lockoutSecondsRemaining: 0,
      maxAttempts,
      totalLockoutDurationSeconds: defaultLockout,
    };
  }

  const remaining = Math.max(0, maxAttempts - record.attempts);
  return {
    isLocked: false,
    attemptsCount: record.attempts,
    remainingAttempts: Math.max(1, remaining),
    lockoutSecondsRemaining: 0,
    maxAttempts,
    totalLockoutDurationSeconds: defaultLockout,
  };
}

/**
 * Manually or automatically resets the rate-limit lockout for an action/account.
 */
export function resetAuthRateLimit(action?: 'login' | 'register', identifier?: string) {
  const map = getStoredRateLimitMap();
  if (action && identifier) {
    const key = `${action}_${identifier.toLowerCase().trim() || 'anon'}`;
    delete map[key];
  } else if (action) {
    Object.keys(map).forEach(k => {
      if (k.startsWith(`${action}_`)) delete map[k];
    });
  } else {
    Object.keys(map).forEach(k => delete map[k]);
  }
  saveStoredRateLimitMap(map);
}

/**
 * Records a failed attempt (e.g. wrong password, invalid auth, or honeypot trigger).
 * If max attempts reached, activates a lockout timer.
 */
export function recordFailedAuthAttempt(
  action: 'login' | 'register',
  identifier: string = 'global',
  multiplier: number = 1
): AuthRateLimitStatus {
  const key = `${action}_${identifier.toLowerCase().trim() || 'anon'}`;
  const map = getStoredRateLimitMap();
  const now = Date.now();
  const maxAttempts = action === 'login' ? MAX_LOGIN_ATTEMPTS : MAX_REGISTER_ATTEMPTS;
  const baseLockout = action === 'login' ? BASE_LOCKOUT_SECONDS : REGISTER_LOCKOUT_SECONDS;
  const windowMs = action === 'login' ? LOGIN_WINDOW_MS : REGISTER_WINDOW_MS;

  let current = map[key];
  if (!current || (now - current.lastAttempt > windowMs && current.lockoutUntil <= now)) {
    current = {
      attempts: 0,
      lockoutUntil: 0,
      lastAttempt: now,
    };
  }

  current.attempts += multiplier;
  current.lastAttempt = now;

  let isLocked = false;
  let lockoutSeconds = 0;

  if (current.attempts >= maxAttempts) {
    // Calculate progressive exponential lockout: 60s, 120s, 300s
    const penaltyLevel = Math.floor(current.attempts / maxAttempts);
    lockoutSeconds = Math.min(300, baseLockout * Math.max(1, penaltyLevel));
    current.lockoutUntil = now + (lockoutSeconds * 1000);
    isLocked = true;
  }

  map[key] = current;
  saveStoredRateLimitMap(map);

  return {
    isLocked,
    attemptsCount: current.attempts,
    remainingAttempts: Math.max(0, maxAttempts - current.attempts),
    lockoutSecondsRemaining: lockoutSeconds,
    maxAttempts,
    totalLockoutDurationSeconds: lockoutSeconds || baseLockout,
  };
}

/**
 * Resets the attempt counter on successful login or registration.
 */
export function recordSuccessfulAuth(action: 'login' | 'register', identifier: string = 'global') {
  const key = `${action}_${identifier.toLowerCase().trim() || 'anon'}`;
  const map = getStoredRateLimitMap();
  if (map[key]) {
    delete map[key];
    saveStoredRateLimitMap(map);
  }
}

// =========================================================================
// 3. CLIENT-SIDE API REQUEST THROTTLER & IN-FLIGHT COALESCING
// =========================================================================

interface CachedApiResponse<T = any> {
  timestamp: number;
  data: T;
}

const apiResponseCache = new Map<string, CachedApiResponse>();
const inFlightPromises = new Map<string, Promise<any>>();
const lastRequestTimestamps = new Map<string, number>();

// Rate limit event listeners (e.g. to show notification toast on 429)
type RateLimitListener = (info: { endpoint: string; message: string; retryAfterSeconds?: number }) => void;
const rateLimitListeners: Set<RateLimitListener> = new Set();

export function subscribeToRateLimitEvents(listener: RateLimitListener): () => void {
  rateLimitListeners.add(listener);
  return () => {
    rateLimitListeners.delete(listener);
  };
}

function notifyRateLimit(endpoint: string, message: string, retryAfterSeconds?: number) {
  rateLimitListeners.forEach(fn => {
    try {
      fn({ endpoint, message, retryAfterSeconds });
    } catch (e) {
      console.warn('Error in rate limit listener:', e);
    }
  });
}

export interface ThrottleRequestOptions {
  minIntervalMs?: number; // Minimum gap between repeated requests to same key (default: 300ms)
  cacheTtlMs?: number;    // Cache successful response in memory (default: 3 minutes)
  bypassCache?: boolean;
}

/**
 * Safely executes an API request with:
 * 1. Concurrent in-flight request deduplication (coalescing)
 * 2. Rapid-fire throttling (delays back-to-back spam)
 * 3. Short-term memory caching to reduce redundant network hits
 * 4. Automatic detection and handling of HTTP 429 Too Many Requests
 */
export async function throttledApiRequest<T>(
  requestKey: string,
  fetchFnOrInit?: (() => Promise<Response>) | RequestInit,
  options: ThrottleRequestOptions = {}
): Promise<T> {
  const {
    minIntervalMs = 300,
    cacheTtlMs = 3 * 60 * 1000,
    bypassCache = false
  } = options;

  const now = Date.now();

  // 1. Check in-memory cache
  if (!bypassCache && apiResponseCache.has(requestKey)) {
    const cached = apiResponseCache.get(requestKey)!;
    if (now - cached.timestamp < cacheTtlMs) {
      return cached.data as T;
    }
    apiResponseCache.delete(requestKey);
  }

  // 2. Check if identical request is currently in-flight (coalescing)
  if (inFlightPromises.has(requestKey)) {
    return inFlightPromises.get(requestKey)! as Promise<T>;
  }

  // 3. Enforce client-side rate throttling delay if called too rapidly
  const lastTime = lastRequestTimestamps.get(requestKey) || 0;
  const elapsed = now - lastTime;
  if (elapsed < minIntervalMs) {
    const wait = minIntervalMs - elapsed;
    await new Promise(resolve => setTimeout(resolve, wait));
  }

  lastRequestTimestamps.set(requestKey, Date.now());

  // 4. Execute request and store promise in flight
  const executePromise = (async () => {
    try {
      let response: Response;
      if (typeof fetchFnOrInit === 'function') {
        response = await fetchFnOrInit();
      } else if (fetchFnOrInit && typeof fetchFnOrInit === 'object') {
        response = await fetch(requestKey, fetchFnOrInit);
      } else {
        response = await fetch(requestKey);
      }

      // Check HTTP 429 Too Many Requests
      if (response.status === 429) {
        let retrySec = 5;
        const retryHeader = response.headers.get('Retry-After');
        if (retryHeader) {
          const parsed = parseInt(retryHeader, 10);
          if (!isNaN(parsed) && parsed > 0) retrySec = parsed;
        }

        let errMsg = `Frequenza richieste elevata. Riprova tra ${retrySec} secondi.`;
        try {
          const errJson = await response.clone().json();
          if (errJson.message) errMsg = errJson.message;
        } catch {
          // ignore
        }

        notifyRateLimit(requestKey, errMsg, retrySec);
        throw new Error(`[429 Rate Limit] ${errMsg}`);
      }

      if (!response.ok) {
        // Il messaggio del server (es. dati RNA incompleti) vale più del codice HTTP.
        let errMsg = `Errore di rete HTTP ${response.status}: ${response.statusText}`;
        try {
          const errJson = await response.clone().json();
          if (typeof errJson?.error === 'string' && errJson.error) errMsg = errJson.error;
        } catch {
          // ignore
        }
        throw new Error(errMsg);
      }

      const data = await response.json();

      // Cache solo le risposte riuscite: una risposta "success: false" (es. ricerca azienda non
      // trovata per un guasto transitorio del registro) non va memorizzata, altrimenti ogni
      // nuovo tentativo nei 3 minuti successivi riceve lo stesso fallimento senza interrogare il server.
      const isFailureBody = data && typeof data === 'object' && (data as any).success === false;
      if (cacheTtlMs > 0 && !isFailureBody) {
        apiResponseCache.set(requestKey, {
          timestamp: Date.now(),
          data
        });
      }

      return data as T;
    } finally {
      inFlightPromises.delete(requestKey);
    }
  })();

  inFlightPromises.set(requestKey, executePromise);
  return executePromise;
}

// =========================================================================
// 4. CALCULATION THROTTLING & DEBOUNCING UTILITIES
// =========================================================================

/**
 * Creates a debounced function that delays execution until after `waitMs` milliseconds
 * have elapsed since the last time it was invoked.
 */
export function debounce<TArgs extends any[]>(
  fn: (...args: TArgs) => void,
  waitMs: number
): { (...args: TArgs): void; cancel: () => void } {
  let timer: NodeJS.Timeout | null = null;

  const debounced = (...args: TArgs) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  };

  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return debounced;
}

/**
 * Creates a throttled function that only invokes the provided callback
 * at most once per every `waitMs` milliseconds.
 */
export function throttle<TArgs extends any[]>(
  fn: (...args: TArgs) => void,
  waitMs: number
): { (...args: TArgs): void; cancel: () => void } {
  let inThrottle = false;
  let lastArgs: TArgs | null = null;
  let timer: NodeJS.Timeout | null = null;

  const throttled = (...args: TArgs) => {
    if (!inThrottle) {
      fn(...args);
      inThrottle = true;
      timer = setTimeout(() => {
        inThrottle = false;
        if (lastArgs) {
          throttled(...lastArgs);
          lastArgs = null;
        }
      }, waitMs);
    } else {
      lastArgs = args;
    }
  };

  throttled.cancel = () => {
    inThrottle = false;
    lastArgs = null;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return throttled;
}
