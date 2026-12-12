// Collaudo del ciclo di vita dei progetti (src/utils/projectLifecycle.ts): npm run check:lifecycle
import * as L from '../src/utils/projectLifecycle';
import { ProjectRecord } from '../src/types';

const actor = { id: 'u1', name: 'Anna' };
const admin = { id: 'a1', name: 'Admin', isAdmin: true };
let t = 0;
const now = () => `2026-10-${String(++t).padStart(2, '0')}T10:00:00.000Z`;
let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };
const must = (r: L.LifecycleResult, label: string): ProjectRecord => {
  expect(label, r.ok, 'error' in r ? r.error : '');
  if ('error' in r) throw new Error(r.error);
  if (!('project' in r)) throw new Error('?');
  return r.project;
};
const refuse = (r: L.LifecycleResult, label: string) => expect(label, !r.ok, 'error' in r ? r.error : 'accettata!');
const st = (p: ProjectRecord) => L.statusLabel(p.status, p.statusNumber);

let p = L.createProject({ id: 'p1', title: 'Bando SI4.0', companyVat: '123', companyName: 'Acme', domandaPhaseId: 'ph1' }, actor, now());
expect('creazione → Elaborazione domanda', st(p) === 'Elaborazione domanda');
expect('in domanda nessuna fase apribile', L.openablePhases(p).length === 0);
refuse(L.approveAction(p, { investment: 1, contribution: 1 }, actor, now()), 'approvazione rifiutata durante la domanda');
refuse(L.closePhaseAction(p, 'ph1', { contribution: 1000 }, actor, now()), 'chiusura domanda senza investimento rifiutata');
refuse(L.closePhaseAction(p, 'ph1', { investment: 1000 }, actor, now()), 'chiusura domanda senza contributo/finanziamento rifiutata');
p = must(L.closePhaseAction(p, 'ph1', { investment: 100000, contribution: 40000 }, actor, now()), 'domanda presentata');
expect('→ Attesa esito domanda', st(p) === 'Attesa esito domanda');
expect('in attesa esito si apre solo Altro', JSON.stringify(L.openablePhases(p)) === '["altro"]');
refuse(L.openPhaseAction(p, 'altro', 'ph2', actor, now(), '  '), 'Altro senza nome rifiutata');
p = must(L.openPhaseAction(p, 'altro', 'ph2', actor, now(), 'Integrazioni'), 'aperta Integrazioni');
expect('Altro non cambia stato', st(p) === 'Attesa esito domanda');
expect('con Altro aperta non si apre altro', L.openablePhases(p).length === 0);
expect("con Altro aperta l'approvazione è disponibile", L.availableEvent(p)?.type === 'approve');
p = must(L.closePhaseAction(p, 'ph2', undefined, actor, now()), 'chiusa Integrazioni senza importi');
expect('stato invariato dopo Altro', st(p) === 'Attesa esito domanda');
p = must(L.approveAction(p, { investment: 90000, contribution: 36000, financing: 20000 }, actor, now()), 'domanda approvata');
expect('→ Domanda approvata', st(p) === 'Domanda approvata');
expect('importi ammessi bloccati', !L.isApprovedEditable(p));
expect('aperte rendicontazioni e Altro', JSON.stringify(L.openablePhases(p)) === '["rendicontazione_intermedia","rendicontazione_finale","altro"]');
p = must(L.openPhaseAction(p, 'rendicontazione_intermedia', 'ph3', actor, now()), 'aperta 1ª rendicontazione');
expect('→ Elaborazione prima rendicontazione', st(p) === 'Elaborazione prima rendicontazione', st(p));
expect('etichetta fase', p.phases[2].label === 'Prima rendicontazione');
expect('niente eventi durante la rendicontazione', L.availableEvent(p) === null);
refuse(L.closePhaseAction(p, 'ph3', {}, actor, now()), 'rendicontazione senza importi rifiutata');
refuse(L.closePhaseAction(p, 'ph3', { contribution: 12000 }, actor, now()), 'rendicontazione senza importo rendicontato rifiutata');
p = must(L.closePhaseAction(p, 'ph3', { investment: 45000, contribution: 12000 }, actor, now()), 'chiusa 1ª rendicontazione');
expect('rendicontato registrato', p.reportRequests?.['1'].investment === 45000);
expect("cronologia: rendicontato e percentuale sull'approvato", p.events[p.events.length - 1].text.includes('rendicontati') && p.events[p.events.length - 1].text.includes("50% dell'approvato"), p.events[p.events.length - 1].text);
expect('→ In attesa prima erogazione', st(p) === 'In attesa prima erogazione', st(p));
expect('evento prima erogazione', JSON.stringify(L.availableEvent(p)) === '{"type":"disburse","key":"1"}');
p = must(L.disburseAction(p, { contribution: 11500 }, actor, now()), 'prima erogazione');
expect('→ Parzialmente erogato', st(p) === 'Parzialmente erogato');
expect('erogazione 1 bloccata', !L.isDisbursementEditable(p, '1'));
p = must(L.openPhaseAction(p, 'rendicontazione_intermedia', 'ph4', actor, now()), 'aperta 2ª rendicontazione');
expect('→ Elaborazione seconda rendicontazione', st(p) === 'Elaborazione seconda rendicontazione', st(p));
p = must(L.closePhaseAction(p, 'ph4', { investment: 25000, contribution: 10000, financing: 5000 }, actor, now()), 'chiusa 2ª');
p = must(L.disburseAction(p, { contribution: 10000, financing: 5000 }, actor, now()), 'seconda erogazione');
p = must(L.openPhaseAction(p, 'rendicontazione_finale', 'ph5', actor, now()), 'aperta rendicontazione finale');
expect('→ Elaborazione rendicontazione finale', st(p) === 'Elaborazione rendicontazione finale');
p = must(L.closePhaseAction(p, 'ph5', { investment: 20000, contribution: 14500, financing: 15000 }, actor, now()), 'chiusa finale');
expect('→ In attesa erogazione finale', st(p) === 'In attesa erogazione finale');
p = must(L.disburseAction(p, { contribution: 14500, financing: 15000 }, actor, now()), 'erogazione finale');
expect('→ Chiuso con esito positivo', st(p) === 'Chiuso con esito positivo' && p.closure?.outcome === 'positivo');
refuse(L.closeProjectAction(p, 'x', actor, now()), 'progetto chiuso non si richiude');
expect('percentuale', L.percentOf(12000, 36000) === '33,3%', L.percentOf(12000, 36000));

// Sblocchi
refuse(L.unlockAction(p, 'approved', actor, now()), 'sblocco rifiutato a chi non è admin');
p = must(L.unlockAction(p, 'approved', admin, now()), 'sblocco admin importi ammessi');
expect('ammessi modificabili dopo sblocco', L.isApprovedEditable(p));
p = must(L.correctAmountsAction(p, 'approved', { investment: 95000, contribution: 38000, financing: 20000 }, admin, now()), 'correzione ammessi');
expect('ammessi di nuovo bloccati', !L.isApprovedEditable(p) && p.approved?.investment === 95000);
p = must(L.unlockAction(p, '1', admin, now()), 'sblocco erogazione 1');
p = must(L.correctAmountsAction(p, '1', { contribution: 12000 }, admin, now()), 'correzione erogazione 1');
expect('erogazione 1 di nuovo bloccata', !L.isDisbursementEditable(p, '1') && p.disbursements?.['1'].contribution === 12000);

// Chiusura anticipata
let q = L.createProject({ id: 'p2', title: 'B', companyVat: '1', companyName: 'X', domandaPhaseId: 'q1' }, actor, now());
refuse(L.closeProjectAction(q, ' ', actor, now()), 'chiusura senza motivazione rifiutata');
q = must(L.closeProjectAction(q, 'Rinuncia del cliente', actor, now()), 'chiusura anticipata');
expect('→ Chiuso con esito negativo, fasi chiuse', L.statusLabel(q.status) === 'Chiuso con esito negativo' && q.phases.every(ph => ph.closedAt));
expect('niente da aprire dopo la chiusura', L.openablePhases(q).length === 0 && L.availableEvent(q) === null);
expect('decima e oltre', L.statusLabel('attesa_erogazione', 11) === 'In attesa 11ª erogazione' && L.phaseLabel('rendicontazione_intermedia', 3) === 'Terza rendicontazione');
// Progetto migrato: Domanda chiusa senza importi, da completare prima dell'approvazione.
let m: ProjectRecord = {
  ...L.createProject({ id: 'p3', title: 'M', companyVat: '1', companyName: 'X', domandaPhaseId: 'm1' }, actor, now()),
  status: 'attesa_esito_domanda',
};
m = { ...m, phases: m.phases.map(ph => ({ ...ph, closedAt: now(), closedById: 'u1', closedByName: 'Anna' })) };
expect('migrato: importi della domanda da completare', L.needsSubmittedAmounts(m));
refuse(L.completeSubmittedAction(m, { contribution: 5 }, actor, now()), 'completamento senza investimento rifiutato');
m = must(L.completeSubmittedAction(m, { investment: 50000, financing: 20000 }, actor, now()), 'importi della domanda inseriti');
expect('stato invariato e nulla più da completare', L.statusLabel(m.status) === 'Attesa esito domanda' && !L.needsSubmittedAmounts(m));
refuse(L.completeSubmittedAction(m, { investment: 1, contribution: 1 }, actor, now()), 'secondo completamento rifiutato');

// Passo indietro dell'amministratore
refuse(L.undoLastStepAction(p, actor, now()), 'passo indietro rifiutato a chi non è admin');
expect("correzione: data della registrazione conservata", p.disbursements?.['1'].at !== p.disbursements?.['1'].correctedAt && !!p.disbursements?.['1'].correctedAt);
let u = must(L.undoLastStepAction(p, admin, now()), 'annullata erogazione finale');
expect('→ In attesa erogazione finale, chiusura tolta', st(u) === 'In attesa erogazione finale' && !u.closure && !u.disbursements?.finale && !!u.reportRequests?.finale);
u = must(L.undoLastStepAction(u, admin, now()), 'riaperta rendicontazione finale');
expect('→ Elaborazione rendicontazione finale, richiesto tolto', st(u) === 'Elaborazione rendicontazione finale' && !u.reportRequests?.finale && !u.phases[4].closedAt);
expect("con l'ultima fase aperta si può annullarne l'apertura", L.undoableStep(u)?.kind === 'cancel_phase');
let c = must(L.undoLastStepAction(u, admin, now()), 'annullata apertura rendicontazione finale');
expect('→ Parzialmente erogato, fase tolta', st(c) === 'Parzialmente erogato' && !c.phases.some(ph => ph.type === 'rendicontazione_finale'), st(c));
c = must(L.undoLastStepAction(c, admin, now()), 'annullata seconda erogazione');
expect('→ In attesa seconda erogazione', st(c) === 'In attesa seconda erogazione', st(c));
let d = L.createProject({ id: 'p6', title: 'D', companyVat: '1', companyName: 'X', domandaPhaseId: 'd1' }, actor, now());
expect("l'apertura della Domanda non si annulla", L.undoableStep(d) === null);
refuse(L.undoLastStepAction(d, admin, now()), 'passo indietro rifiutato sulla sola Domanda aperta');
q = must(L.undoLastStepAction(q, admin, now()), 'riaperto progetto chiuso con esito negativo');
expect('→ Elaborazione domanda, fase riaperta', st(q) === 'Elaborazione domanda' && !q.closure && !q.phases[0].closedAt);

let r = L.createProject({ id: 'p4', title: 'R', companyVat: '1', companyName: 'X', domandaPhaseId: 'r1' }, actor, now());
r = must(L.closePhaseAction(r, 'r1', { investment: 1000, contribution: 400 }, actor, now()), 'R: domanda presentata');
r = must(L.openPhaseAction(r, 'altro', 'r2', actor, now(), 'Integrazioni'), 'R: aperta Integrazioni');
r = must(L.closePhaseAction(r, 'r2', undefined, actor, now()), 'R: chiusa Integrazioni');
r = must(L.approveAction(r, { investment: 1000, contribution: 400 }, actor, now()), 'R: approvata');
r = must(L.openPhaseAction(r, 'altro', 'r3', actor, now(), 'Variante'), 'R: aperta Variante');
r = must(L.closePhaseAction(r, 'r3', undefined, actor, now()), 'R: chiusa Variante');
expect('R: ultimo passo = chiusura Variante', L.undoableStep(r)?.kind === 'reopen_phase');
let r2 = must(L.undoLastStepAction(r, admin, now()), 'R: riaperta Variante');
expect('R: stato invariato (Altro)', st(r2) === 'Domanda approvata' && !r2.phases[2].closedAt && !!r2.approved);
// Senza la Variante l'ultimo passo è l'approvazione, successiva alla chiusura di Integrazioni.
r2 = { ...r, phases: r.phases.slice(0, 2) };
expect("R: ultimo passo = approvazione", L.undoableStep(r2)?.kind === 'approval');
r2 = must(L.undoLastStepAction(r2, admin, now()), "R: annullata l'approvazione");
expect('R: → Attesa esito domanda, ammessi tolti, presentati restano', st(r2) === 'Attesa esito domanda' && !r2.approved && !!r2.submitted);
r2 = must(L.undoLastStepAction(r2, admin, now()), 'R: riaperta Integrazioni');
r2 = must(L.closePhaseAction(r2, 'r2', undefined, actor, now()), 'R: richiusa Integrazioni');
// Senza Integrazioni: si riapre la Domanda e i presentati si tolgono.
r2 = { ...r2, phases: r2.phases.slice(0, 1) };
r2 = must(L.undoLastStepAction(r2, admin, now()), 'R: riaperta Domanda');
expect('R: → Elaborazione domanda, presentati tolti', st(r2) === 'Elaborazione domanda' && !r2.submitted);
// Dalla rendicontazione finale riaperta fino alla Domanda
let g = L.createProject({ id: 'p7', title: 'G', companyVat: '1', companyName: 'X', domandaPhaseId: 'g1' }, actor, now());
g = must(L.closePhaseAction(g, 'g1', { investment: 29800, contribution: 17880 }, actor, now()), 'G: domanda');
g = must(L.approveAction(g, { investment: 29800, contribution: 17880 }, actor, now()), 'G: approvata');
g = must(L.openPhaseAction(g, 'rendicontazione_finale', 'g2', actor, now()), 'G: aperta finale');
g = must(L.closePhaseAction(g, 'g2', { investment: 29800, contribution: 10000 }, actor, now()), 'G: chiusa finale');
g = must(L.undoLastStepAction(g, admin, now()), 'G: riaperta finale');
g = must(L.undoLastStepAction(g, admin, now()), 'G: annullata apertura finale');
g = must(L.undoLastStepAction(g, admin, now()), "G: annullata l'approvazione");
g = must(L.undoLastStepAction(g, admin, now()), 'G: riaperta la Domanda');
expect('G: → Elaborazione domanda, una sola fase', st(g) === 'Elaborazione domanda' && g.phases.length === 1 && !g.phases[0].closedAt, st(g));

// Erogazione intermedia
let e = L.createProject({ id: 'p5', title: 'E', companyVat: '1', companyName: 'X', domandaPhaseId: 'e1' }, actor, now());
e = must(L.closePhaseAction(e, 'e1', { investment: 1000, contribution: 400 }, actor, now()), 'E: domanda');
e = must(L.approveAction(e, { investment: 1000, contribution: 400 }, actor, now()), 'E: approvata');
e = must(L.openPhaseAction(e, 'rendicontazione_intermedia', 'e2', actor, now()), 'E: 1ª rendicontazione');
e = must(L.closePhaseAction(e, 'e2', { investment: 500, contribution: 200 }, actor, now()), 'E: chiusa 1ª');
e = must(L.disburseAction(e, { contribution: 200 }, actor, now()), 'E: prima erogazione');
e = must(L.undoLastStepAction(e, admin, now()), 'E: annullata prima erogazione');
expect('E: → In attesa prima erogazione, richiesto resta', st(e) === 'In attesa prima erogazione' && !e.disbursements && !!e.reportRequests?.['1']);
e = must(L.undoLastStepAction(e, admin, now()), 'E: riaperta 1ª rendicontazione');
expect('E: → Elaborazione prima rendicontazione', st(e) === 'Elaborazione prima rendicontazione' && !e.reportRequests);

// ESL: facoltativo, registrato con gli altri importi
let x = L.createProject({ id: 'p8', title: 'X', companyVat: '1', companyName: 'X', domandaPhaseId: 'x1' }, actor, now());
x = must(L.closePhaseAction(x, 'x1', { investment: 100000, contribution: 40000, esl: 38500.5 }, actor, now()), 'domanda con ESL');
expect('ESL registrato con la domanda', x.submitted?.esl === 38500.5 && x.events[x.events.length - 1].text.includes('ESL'), x.events[x.events.length - 1].text);
x = must(L.approveAction(x, { investment: 100000, contribution: 40000 }, actor, now()), 'approvazione senza ESL');
expect('ESL assente se non indicato', x.approved?.esl === undefined);
refuse(L.approveAction({ ...x, status: 'attesa_esito_domanda', approved: undefined }, { investment: 1, esl: 5 }, actor, now()), 'solo ESL senza contributo né finanziamento: rifiutato');
refuse(L.closePhaseAction({ ...x, phases: [{ ...x.phases[0], closedAt: undefined }], status: 'elaborazione_domanda' }, 'x1', { investment: 1, contribution: 1, esl: -3 }, actor, now()), 'ESL negativo rifiutato');

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko > 0) process.exit(1);
