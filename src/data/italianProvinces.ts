// Sigla della provincia → regione. Serve a compilare la regione di una sede a partire dalla sigla
// letta da un documento ufficiale (visura, VIES): è una corrispondenza fissa, non una stima.
// Una sigla non presente qui lascia la regione vuota.
const BY_REGION: Record<string, string[]> = {
  'Piemonte': ['TO', 'VC', 'NO', 'CN', 'AT', 'AL', 'BI', 'VB'],
  "Valle d'Aosta": ['AO'],
  'Lombardia': ['VA', 'CO', 'SO', 'MI', 'BG', 'BS', 'PV', 'CR', 'MN', 'LC', 'LO', 'MB'],
  'Trentino-Alto Adige': ['BZ', 'TN'],
  'Veneto': ['VR', 'VI', 'BL', 'TV', 'VE', 'PD', 'RO'],
  'Friuli-Venezia Giulia': ['UD', 'GO', 'TS', 'PN'],
  'Liguria': ['IM', 'SV', 'GE', 'SP'],
  'Emilia-Romagna': ['PC', 'PR', 'RE', 'MO', 'BO', 'FE', 'RA', 'FC', 'RN'],
  'Toscana': ['MS', 'LU', 'PT', 'FI', 'LI', 'PI', 'AR', 'SI', 'GR', 'PO'],
  'Umbria': ['PG', 'TR'],
  'Marche': ['PU', 'AN', 'MC', 'AP', 'FM'],
  'Lazio': ['VT', 'RI', 'RM', 'LT', 'FR'],
  'Abruzzo': ['AQ', 'TE', 'PE', 'CH'],
  'Molise': ['CB', 'IS'],
  'Campania': ['CE', 'BN', 'NA', 'AV', 'SA'],
  'Puglia': ['FG', 'BA', 'TA', 'BR', 'LE', 'BT'],
  'Basilicata': ['PZ', 'MT'],
  'Calabria': ['CS', 'CZ', 'RC', 'KR', 'VV'],
  'Sicilia': ['TP', 'PA', 'ME', 'AG', 'CL', 'EN', 'CT', 'RG', 'SR'],
  // Comprese le sigle delle province sarde soppresse o istituite negli ultimi anni.
  'Sardegna': ['SS', 'NU', 'CA', 'OR', 'SU', 'OT', 'OG', 'CI', 'VS'],
};

const REGION_BY_PROVINCE: Record<string, string> = Object.fromEntries(
  Object.entries(BY_REGION).flatMap(([region, codes]) => codes.map(code => [code, region]))
);

export function regionFromProvince(province?: string): string {
  return REGION_BY_PROVINCE[(province || '').trim().toUpperCase()] || '';
}
