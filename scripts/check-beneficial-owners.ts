/**
 * Collaudo dell'elenco dei titolari effettivi (src/utils/beneficialOwners.ts).
 * Esegue: npm run check:beneficial-owners
 */
import type { BeneficialOwner } from '../src/types';
import { cleanBeneficialOwners, idDocumentState, newBeneficialOwner, parsePercent, totalShare } from '../src/utils/beneficialOwners';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log('OK  ' + name); } else { failed++; console.log('KO  ' + name, detail ?? ''); }
}

const NOW = '2026-06-15';
const o = (p: Partial<BeneficialOwner>): BeneficialOwner => ({ ...newBeneficialOwner('x' + Math.random().toString(36).slice(2, 6)), ...p });

// ---- percentuali
check('percentuale con virgola', parsePercent('12,5') === 12.5);
check('percentuale con punto', parsePercent('40.25') === 40.25);
check('percentuale vuota o non valida', parsePercent('') === undefined && parsePercent('abc') === undefined && parsePercent(' ') === undefined);

// ---- riga vuota e pulizia
const empty = cleanBeneficialOwners([newBeneficialOwner('a'), o({ name: '  ' })], NOW);
check('righe vuote scartate', !empty.error && empty.owners.length === 0, empty);

const ok = cleanBeneficialOwners([o({
  name: '  Mario   Rossi ', fiscalCode: 'rssmra80a01h501u', sharePercent: 60, role: ' Socio ', birthDate: '1980-01-01',
  idDocType: 'carta_identita', idDocNumber: 'ca12345ab', idDocExpiry: '2030-01-01', residence: ' Via Roma 1, 00100 Roma (RM) ',
})], NOW);
check('dati puliti e normalizzati', !ok.error && ok.owners[0].name === 'Mario Rossi' && ok.owners[0].fiscalCode === 'RSSMRA80A01H501U'
  && ok.owners[0].role === 'Socio' && ok.owners[0].idDocNumber === 'CA12345AB' && ok.owners[0].residence === 'Via Roma 1, 00100 Roma (RM)', ok);

// ---- errori
check('nome obbligatorio', !!cleanBeneficialOwners([o({ fiscalCode: 'RSSMRA80A01H501U' })], NOW).error);
check('codice fiscale di 16 caratteri', /16 caratteri/.test(cleanBeneficialOwners([o({ name: 'A B', fiscalCode: '12345' })], NOW).error || ''));
check('quota oltre 100 rifiutata', !!cleanBeneficialOwners([o({ name: 'A B', sharePercent: 101 })], NOW).error);
check('quota negativa rifiutata', !!cleanBeneficialOwners([o({ name: 'A B', sharePercent: -1 })], NOW).error);
check('quota 0 e 100 accettate', !cleanBeneficialOwners([o({ name: 'A B', sharePercent: 0 }), o({ name: 'C D', sharePercent: 100 })], NOW).error);
check('nascita nel futuro rifiutata', !!cleanBeneficialOwners([o({ name: 'A B', birthDate: '2027-01-01' })], NOW).error);
check('numero del documento senza tipo rifiutato', !!cleanBeneficialOwners([o({ name: 'A B', idDocNumber: 'X1' })], NOW).error);
check('tipo documento senza numero né scadenza non resta salvato', cleanBeneficialOwners([o({ name: 'A B', idDocType: 'passaporto' })], NOW).owners[0].idDocType === undefined);
const dup = cleanBeneficialOwners([o({ name: 'A B', fiscalCode: 'RSSMRA80A01H501U' }), o({ name: 'C D', fiscalCode: 'rssmra80a01h501u' })], NOW);
check('stesso codice fiscale due volte rifiutato', /due volte/.test(dup.error || ''), dup.error);
check('riga con sola quota non è vuota: manca il nome', !!cleanBeneficialOwners([o({ sharePercent: 30 })], NOW).error);

// ---- somma quote e documenti
check('somma delle quote', totalShare([o({ sharePercent: 40 }), o({ sharePercent: 35.5 }), o({})]) === 75.5);
check('somma senza quote', totalShare([o({})]) === 0);
check('documento scaduto', idDocumentState('2026-06-14', NOW) === 'scaduto');
check('documento in scadenza (60 giorni)', idDocumentState('2026-08-14', NOW) === 'in_scadenza');
check('documento valido', idDocumentState('2026-08-15', NOW) === 'valido');
check('documento senza scadenza', idDocumentState(undefined, NOW) === 'non_indicato');

console.log(`\n${passed} controlli superati, ${failed} falliti.`);
process.exit(failed ? 1 : 0);
