// Collaudo dei contratti: numero, condizioni economiche e stati.   npm run check:contracts
import {
  canDoContractStep, canManageContract, computeProgressiveFee, describeFeeRule, describeFeeRules, formatContractNumber, isContractEditable,
  nextContractProgressive, nextContractStep, STEP_TARGET, validateFeeRule,
} from '../src/utils/contracts';
import type { AppUser, ContractFeeRule } from '../src/types';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };

// numero
expect('A07226', formatContractNumber(72, 2026) === 'A07226', formatContractNumber(72, 2026));
expect('A00127', formatContractNumber(1, 2027) === 'A00127');
expect('dopo il 71 del 2026 viene il 72', nextContractProgressive({ year: 2026, last: 71 }, 2026) === 72);
expect('anno nuovo: riparte da 1', nextContractProgressive({ year: 2026, last: 140 }, 2027) === 1);
expect('senza contatore: 1', nextContractProgressive(undefined, 2026) === 1);

// condizioni
const single: ContractFeeRule = { base: 'fondo_perduto', tiers: [{ percent: 7 }] };
expect('percentuale unica come nel contratto', describeFeeRule(single) === "7% dell'importo del contributo a fondo perduto", describeFeeRule(single));
const tiered: ContractFeeRule = { base: 'importo_progetto', tiers: [{ percent: 3 }, { upTo: 100000, percent: 5 }, { upTo: 300000, percent: 4 }] };
expect('scaglioni in ordine', describeFeeRule(tiered) === "5% fino a 100.000 €, 4% da 100.000 € a 300.000 €, 3% oltre 300.000 € dell'importo del progetto (scaglioni progressivi)", describeFeeRule(tiered));
expect('più basi', describeFeeRules([single, { base: 'finanziamento', tiers: [{ percent: 2 }] }]).includes(' più 2% '));
expect('progressivo: 150.000 = 5% di 100.000 + 4% di 50.000', computeProgressiveFee(tiered, 150000) === 7000, String(computeProgressiveFee(tiered, 150000)));
expect('progressivo: 400.000', computeProgressiveFee(tiered, 400000) === 5000 + 8000 + 3000, String(computeProgressiveFee(tiered, 400000)));
expect('percentuale unica: 7% di 50.000', computeProgressiveFee(single, 50000) === 3500);
expect('valida', validateFeeRule(single) === null && validateFeeRule(tiered) === null);
expect('senza percentuali: errore', validateFeeRule({ base: 'esl', tiers: [] }) !== null);
expect('due scaglioni aperti: errore', validateFeeRule({ base: 'esl', tiers: [{ percent: 3 }, { percent: 4 }] }) !== null);
expect('percentuale oltre 100: errore', validateFeeRule({ base: 'esl', tiers: [{ percent: 120 }] }) !== null);
expect('limiti uguali: errore', validateFeeRule({ base: 'esl', tiers: [{ upTo: 10, percent: 1 }, { upTo: 10, percent: 2 }, { percent: 3 }] }) !== null);

// stati e permessi
const admin = { id: 'a', role: 'admin' } as AppUser;
const sales = { id: 's', role: 'consulente' } as AppUser;
const other = { id: 'o', role: 'consulente' } as AppUser;
const tech = { id: 't', role: 'collaboratore' } as AppUser;
expect('admin e commerciale gestiscono', canManageContract({ salesUserId: 's' }, admin) && canManageContract({ salesUserId: 's' }, sales));
expect('altro consulente e tecnico no', !canManageContract({ salesUserId: 's' }, other) && !canManageContract({ salesUserId: 's' }, tech));
expect('verifica e PDF del cliente: admin e commerciale', canDoContractStep('verify', { salesUserId: 's' }, sales) && canDoContractStep('client_signed', { salesUserId: 's' }, sales) && canDoContractStep('client_signed', { salesUserId: 's' }, admin));
expect('PDF firmato da EDI e pagato: solo admin', canDoContractStep('fully_signed', { salesUserId: 's' }, admin) && canDoContractStep('paid', { salesUserId: 's' }, admin)
  && !canDoContractStep('fully_signed', { salesUserId: 's' }, sales) && !canDoContractStep('paid', { salesUserId: 's' }, sales));
expect('modificabile solo da Creato', isContractEditable({ status: 'creato' }) && !isContractEditable({ status: 'proposta' }));
expect('sequenza degli stati', nextContractStep('creato') === 'verify' && STEP_TARGET.verify === 'proposta'
  && nextContractStep('proposta') === 'client_signed' && STEP_TARGET.client_signed === 'accettato'
  && nextContractStep('accettato') === 'fully_signed' && STEP_TARGET.fully_signed === 'firmato'
  && nextContractStep('firmato') === 'paid' && STEP_TARGET.paid === 'pagato' && nextContractStep('pagato') === null);

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko > 0) process.exit(1);
