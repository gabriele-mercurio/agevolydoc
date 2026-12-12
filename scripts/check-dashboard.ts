// Collaudo della Dashboard Cliente: righe dei progetti e totali.   npm run check:dashboard
import * as L from '../src/utils/projectLifecycle';
import { dashboardRows, dashboardTotals } from '../src/utils/clientDashboard';
import type { ProjectRecord } from '../src/types';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };
const actor = { id: 'u', name: 'U' };
let t = 0;
const now = () => `2026-10-${String(++t).padStart(2, '0')}T10:00:00.000Z`;
const must = (r: L.LifecycleResult): ProjectRecord => { if ('error' in r) throw new Error(r.error); return r.project; };

// A: approvato 40.000 contributo + 20.000 finanziamento, prima erogazione 10.000 + 5.000
let a = L.createProject({ id: 'a', title: 'A', companyVat: '1', companyName: 'X', domandaPhaseId: 'a1' }, actor, now());
a = must(L.closePhaseAction(a, 'a1', { investment: 100000, contribution: 40000, financing: 20000 }, actor, now()));
a = must(L.approveAction(a, { investment: 100000, contribution: 40000, financing: 20000, esl: 30000 }, actor, now()));
a = must(L.openPhaseAction(a, 'rendicontazione_intermedia', 'a2', actor, now()));
a = must(L.closePhaseAction(a, 'a2', { investment: 50000, contribution: 10000, financing: 5000 }, actor, now()));
a = must(L.disburseAction(a, { contribution: 10000, financing: 5000, esl: 7000 }, actor, now()));
// B: in attesa di esito, presentati 15.000 di contributo
let b = L.createProject({ id: 'b', title: 'B', companyVat: '1', companyName: 'X', domandaPhaseId: 'b1' }, actor, now());
b = must(L.closePhaseAction(b, 'b1', { investment: 30000, contribution: 15000 }, actor, now()));
// C: chiuso con esito positivo, tutto erogato (8.000 contributo)
let c = L.createProject({ id: 'c', title: 'C', companyVat: '1', companyName: 'X', domandaPhaseId: 'c1' }, actor, now());
c = must(L.closePhaseAction(c, 'c1', { investment: 10000, contribution: 8000 }, actor, now()));
c = must(L.approveAction(c, { investment: 10000, contribution: 8000 }, actor, now()));
c = must(L.openPhaseAction(c, 'rendicontazione_finale', 'c2', actor, now()));
c = must(L.closePhaseAction(c, 'c2', { investment: 10000, contribution: 8000 }, actor, now()));
c = must(L.disburseAction(c, { contribution: 8000 }, actor, now()));
// D: chiuso con esito negativo dopo l'approvazione (niente più in attesa)
let d = L.createProject({ id: 'd', title: 'D', companyVat: '1', companyName: 'X', domandaPhaseId: 'd1' }, actor, now());
d = must(L.closePhaseAction(d, 'd1', { investment: 5000, contribution: 3000 }, actor, now()));
d = must(L.approveAction(d, { investment: 5000, contribution: 3000 }, actor, now()));
d = must(L.closeProjectAction(d, 'Rinuncia', actor, now()));

const rows = dashboardRows([a, b, c, d]);
expect('dal più recente', rows.map(r => r.id).join('') === 'dcba', rows.map(r => r.id).join(''));
const ra = rows.find(r => r.id === 'a')!;
expect('A: rendicontato 50.000', ra.reported === 50000);
expect('A: erogati contributo, finanziamento ed ESL', ra.disbursed.contribution === 10000 && ra.disbursed.financing === 5000 && ra.disbursed.esl === 7000);
expect('D: data di chiusura', Boolean(rows.find(r => r.id === 'd')!.closedAt));

const tot = dashboardTotals(rows);
expect('erogati: 18.000 contributo (A+C), 5.000 finanziamento', tot.disbursed.contribution === 18000 && tot.disbursed.financing === 5000, JSON.stringify(tot.disbursed));
expect('in attesa di erogazione: solo A aperto (30.000 + 15.000)', tot.awaitingDisbursement.contribution === 30000 && tot.awaitingDisbursement.financing === 15000, JSON.stringify(tot.awaitingDisbursement));
expect('in attesa di approvazione: B (15.000 contributo)', tot.awaitingApproval.contribution === 15000 && tot.awaitingApproval.financing === 0, JSON.stringify(tot.awaitingApproval));
expect('nessun progetto: totali a zero', JSON.stringify(dashboardTotals([])) === JSON.stringify({ disbursed: { contribution: 0, financing: 0 }, awaitingDisbursement: { contribution: 0, financing: 0 }, awaitingApproval: { contribution: 0, financing: 0 } }));

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko > 0) process.exit(1);
