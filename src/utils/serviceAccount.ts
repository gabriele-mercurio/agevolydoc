/**
 * Legge il JSON del service account da FIREBASE_SERVICE_ACCOUNT_KEY.
 *
 * Tollera i modi in cui il valore finisce di solito in una variabile d'ambiente:
 * - virgolette esterne rimaste (es. copiando la riga del .env `'{...}'` nel pannello di Render,
 *   che a differenza di dotenv non le toglie);
 * - "\n" della chiave privata diventati veri a capo (dotenv con virgolette doppie): il JSON non
 *   sarebbe valido ("Bad control character in string literal"), qui si rimettono al loro posto;
 * - JSON codificato in base64.
 */
export function parseServiceAccountKey(raw: string): Record<string, any> {
  let value = raw.trim();
  const quote = value[0];
  if ((quote === "'" || quote === '"' || quote === '`') && value.endsWith(quote) && value.length > 1) {
    value = value.slice(1, -1).trim();
  }
  if (!value.startsWith('{')) {
    const decoded = Buffer.from(value, 'base64').toString('utf8').trim();
    if (decoded.startsWith('{')) value = decoded;
  }
  try {
    return JSON.parse(value);
  } catch {
    return JSON.parse(value.replace(/\r?\n/g, '\\n'));
  }
}
