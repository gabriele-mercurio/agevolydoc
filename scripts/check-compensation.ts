// Collaudo dei compensi (vedi src/utils/compensation.ts).   npm run check:compensation
import { computeCompensation, formatStatementNumber, ORGANIZATION_ID, planFor, resolveBeneficiary, splitAmount, validateShares, variableFee } from '../src/utils/compensation';
import type { AppUser, CompensationPlan, ContractRecord, ProjectRecord } from '../src/types';

let ok = 0, ko = 0;
const expect = (label: string, cond: boolean, extra = '') => { cond ? ok++ : ko++; console.log(`${cond ? 'OK ' : 'KO!'} ${label}${extra ? ' — ' + extra : ''}`); };
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

const user = (id: string, isEmployee?: boolean): AppUser => ({ id, email: `${id}@x.it`, name: id, role: 'consulente', createdAt: '', ...(isEmployee !== undefined ? { isEmployee } : {}) });
const users = [user('comm', false), user('tec', false), user('tec2', false), user('dip', true), user('nd')];

const contract = (over: Partial<ContractRecord> = {}): ContractRecord => ({
  id: 'c1', number: 'A00126', type: 'bando_singolo', status: 'firmato', date: '2026-01-10',
  companyId: 'co', companyVat: '1', companyName: 'Alfa', recipient: { name: '' } as any, contact: { name: 'x' },
  salesUserId: 'comm', salesName: 'comm', bandoTitle: 'Bando', module1Fee: 1000,
  module23Rules: [{ base: 'fondo_perduto', tiers: [{ percent: 10 }] }],
  conditions: { validity: '', payment: '', exclusions: '' }, billing: { name: '' } as any, signature: 'autografa',
  events: [], visibleToUserIds: [], createdAt: '', createdById: '', createdByName: '', updatedAt: '2026-01-10',
  ...over,
} as ContractRecord);

const phase = (id: string, type: any, closedAt?: string, number?: number) => ({ id, type, label: id, number, openedAt: '2026-01-01', openedById: '', openedByName: '', ...(closedAt ? { closedAt } : {}) });
const project = (over: Partial<ProjectRecord> = {}): ProjectRecord => ({
  id: 'p1', title: 'Progetto', contractId: 'c1', companyVat: '1', companyName: 'Alfa', createdAt: '', createdById: '', createdByName: '',
  status: 'elaborazione_domanda', phases: [phase('dom', 'domanda')], events: [], visibleToUserIds: [], updatedAt: '',
  ...over,
} as ProjectRecord);
const assignees: Record<string, string> = { dom: 'tec', r1: 'tec2', rf: 'tec2' };
const run = (c: ContractRecord, p?: ProjectRecord, u = users) =>
  computeCompensation({ contracts: [c], projects: p ? [p] : [], users: u, phaseAssignee: id => assignees[id] });

// utilità
expect('split 30/30/25/15 di 100', splitAmount(100, [30, 30, 25, 15]).join() === '30,30,25,15');
expect('split: i centesimi vanno alla prima quota', sum(splitAmount(0.07, [30, 30, 25, 15])) === 0.07, splitAmount(0.07, [30, 30, 25, 15]).join());
expect('dipendente → organizzazione', resolveBeneficiary('dip', users).beneficiaryId === ORGANIZATION_ID);
expect('dipendente non indicato → organizzazione', resolveBeneficiary('nd', users).redirect === 'dipendente');
expect('utente mancante → organizzazione', resolveBeneficiary(undefined, users).redirect === 'mancante');
expect('non dipendente → a lui', resolveBeneficiary('comm', users).beneficiaryId === 'comm');
expect('variabile: 10% del contributo ammesso', variableFee(contract(), { contribution: 50000 }) === 5000);
expect('variabile: senza approvazione non c\'è', variableFee(contract(), undefined) === undefined);
expect('numero estratto', formatStatementNumber(7, 2026) === 'EC007/2026');

// Modulo 1
let r = run(contract());
expect('non pagato, nessun progetto: nessun compenso', r.credits.length === 0);
r = run(contract({ status: 'pagato', events: [{ at: '2026-02-01', byId: '', byName: '', text: 'Pagato' }] }));
expect('pagato: quote organizzazione e commerciale', r.credits.length === 2 && sum(r.credits.map(c => c.amount)) === 666.67, r.credits.map(c => c.amount).join());
expect('pagato: data dalla cronologia', r.credits.every(c => c.at === '2026-02-01'));
expect('commerciale non dipendente: a lui', r.credits.some(c => c.role === 'commerciale' && c.beneficiaryId === 'comm' && c.amount === 333.33));
r = run(contract({ status: 'pagato', salesUserId: 'dip' }));
expect('commerciale dipendente: all\'organizzazione', r.credits.every(c => c.beneficiaryId === ORGANIZATION_ID));
r = run(contract(), project({ phases: [phase('dom', 'domanda', '2026-03-01')], status: 'attesa_esito_domanda' }));
expect('domanda presentata: quota tecnico al tecnico della domanda', r.credits.length === 1 && r.credits[0].beneficiaryId === 'tec' && r.credits[0].amount === 333.33);
r = run(contract({ status: 'pagato' }), project({ phases: [phase('dom', 'domanda', '2026-03-01')] }));
expect('fisso completo = 1000', sum(r.credits.map(c => c.amount)) === 1000);
r = computeCompensation({ contracts: [contract()], projects: [project({ phases: [phase('dom', 'domanda', '2026-03-01')] })], users, phaseAssignee: () => undefined });
expect('domanda senza assegnatario: all\'organizzazione', r.credits[0].beneficiaryId === ORGANIZATION_ID && r.credits[0].redirect === 'mancante');

// variabile
const approved = { at: '', byId: '', byName: '', investment: 100000, contribution: 50000 };
r = run(contract(), project({ approved, phases: [phase('dom', 'domanda', '2026-03-01')] }));
expect('approvata: variabile consolidato 5000, niente accreditato', r.summaries[0].variable === 5000 && r.credits.every(c => c.kind === 'fisso'));
const withR1 = project({
  approved,
  phases: [phase('dom', 'domanda', '2026-03-01'), phase('r1', 'rendicontazione_intermedia', '2026-05-01', 1)],
  reportRequests: { '1': { at: '', byId: '', byName: '', investment: 40000 } },
});
r = run(contract(), withR1);
const var1 = r.credits.filter(c => c.kind === 'variabile');
expect('1ª rendicontazione al 40%: 2000 di variabile', sum(var1.map(c => c.amount)) === 2000, String(sum(var1.map(c => c.amount))));
const byRole = (role: string) => var1.find(c => c.role === role)?.amount;
expect('quote 600 org / 600 tecnico / 500 commerciale / 300 tecnico domanda',
  byRole('organizzazione') === 600 && byRole('tecnico') === 600 && byRole('commerciale') === 500 && byRole('tecnico_domanda') === 300);
expect('tecnico della rendicontazione e tecnico della domanda', var1.some(c => c.role === 'tecnico' && c.beneficiaryId === 'tec2') && var1.some(c => c.role === 'tecnico_domanda' && c.beneficiaryId === 'tec'));
const withFinal = project({
  ...withR1,
  phases: [...withR1.phases, phase('rf', 'rendicontazione_finale', '2026-08-01')],
  reportRequests: { ...withR1.reportRequests, finale: { at: '', byId: '', byName: '', investment: 50000 } },
});
r = run(contract(), withFinal);
const varAll = r.credits.filter(c => c.kind === 'variabile');
expect('finale: si arriva al 100% (5000)', sum(varAll.map(c => c.amount)) === 5000, String(sum(varAll.map(c => c.amount))));
expect('finale: quota 3000', sum(varAll.filter(c => c.id.includes('finale')).map(c => c.amount)) === 3000);
const over = project({ ...withR1, reportRequests: { '1': { at: '', byId: '', byName: '', investment: 150000 } } });
r = run(contract(), over);
expect('rendicontato oltre l\'approvato: al massimo il 100%', sum(r.credits.filter(c => c.kind === 'variabile').map(c => c.amount)) === 5000);
const reopened = project({ ...withR1, phases: [phase('dom', 'domanda', '2026-03-01'), phase('r1', 'rendicontazione_intermedia', undefined, 1)], reportRequests: {} });
r = run(contract(), reopened);
expect('rendicontazione riaperta (passo indietro): niente variabile', r.credits.every(c => c.kind === 'fisso'));
r = run(contract(), withR1, users.map(u => u.id === 'tec2' ? { ...u, isEmployee: true } : u));
expect('tecnico dipendente: la sua quota all\'organizzazione', r.credits.some(c => c.role === 'tecnico' && c.kind === 'variabile' && c.beneficiaryId === ORGANIZATION_ID && c.intendedUserId === 'tec2'));
expect('id stabili', run(contract(), withR1).credits.map(c => c.id).join() === run(contract(), withR1).credits.map(c => c.id).join());
r = run(contract(), project({ ...withR1, contractId: undefined }));
expect('progetto non collegato al contratto: niente', r.credits.length === 0);

// piani dei compensi
const plan = (validFrom: string, fixed: number[], variable: number[], createdAt = validFrom): CompensationPlan => ({
  id: validFrom, validFrom, createdAt, createdById: '', createdByName: '',
  fixed: { organization: fixed[0], sales: fixed[1], technician: fixed[2], applicationTechnician: fixed[3] },
  variable: { organization: variable[0], sales: variable[1], technician: variable[2], applicationTechnician: variable[3] },
});
const p2026 = plan('2026-04-01', [50, 25, 25, 0], [40, 20, 30, 10]);
expect('prima del piano: piano iniziale', planFor([p2026], '2026-03-31T12:00:00').id === 'iniziale');
expect('dal giorno del piano: nuovo piano', planFor([p2026], '2026-04-01T08:00:00').id === '2026-04-01');
expect('vale il più recente', planFor([p2026, plan('2026-06-01', [100, 0, 0, 0], [100, 0, 0, 0])], '2026-07-01T10:00:00').id === '2026-06-01');
expect('percentuali: somma 100', validateShares({ organization: 50, sales: 25, technician: 25, applicationTechnician: 0 }, 'Fisso') === null);
expect('percentuali: somma diversa da 100 rifiutata', validateShares({ organization: 50, sales: 25, technician: 20, applicationTechnician: 0 }, 'Fisso') !== null);
const runP = (c: ContractRecord, p: ProjectRecord | undefined, plans: CompensationPlan[]) =>
  computeCompensation({ contracts: [c], projects: p ? [p] : [], users, plans, phaseAssignee: id => assignees[id] });
r = runP(contract({ status: 'pagato', events: [{ at: '2026-02-01T10:00:00', byId: '', byName: '', text: 'Pagato' }] }),
  project({ phases: [phase('dom', 'domanda', '2026-05-01T10:00:00')] }), [p2026]);
const fx = (role: string) => r.credits.find(c => c.role === role && c.kind === 'fisso')?.amount;
expect('fisso pagato prima del piano: terzi', fx('organizzazione') === 333.33 && fx('commerciale') === 333.33, `${fx('organizzazione')} / ${fx('commerciale')}`);
expect('fisso: domanda dopo il piano, tecnico al 25%', fx('tecnico') === 250, String(fx('tecnico')));
r = runP(contract({ status: 'pagato', events: [{ at: '2026-04-02T10:00:00', byId: '', byName: '', text: 'Pagato' }] }),
  project({ phases: [phase('dom', 'domanda', '2026-05-01T10:00:00')] }), [p2026]);
expect('fisso tutto col nuovo piano: 500/250/250', fx('organizzazione') === 500 && fx('commerciale') === 250 && fx('tecnico') === 250);
const withTecDom = plan('2026-04-01', [40, 20, 20, 20], [30, 30, 25, 15]);
r = runP(contract({ status: 'pagato', events: [{ at: '2026-04-02T10:00:00', byId: '', byName: '', text: 'Pagato' }] }),
  project({ phases: [phase('dom', 'domanda', '2026-05-01T10:00:00')] }), [withTecDom]);
expect('fisso con quota tecnico della domanda', fx('tecnico_domanda') === 200 && sum(r.credits.map(c => c.amount)) === 1000);
r = runP(contract(), withR1, [plan('2026-04-15', [100 / 3, 100 / 3, 100 / 3, 0], [40, 20, 30, 10])]);
const vr = (role: string) => r.credits.find(c => c.role === role && c.kind === 'variabile')?.amount;
expect('variabile dopo il piano: 800/400/600/200', vr('organizzazione') === 800 && vr('commerciale') === 400 && vr('tecnico') === 600 && vr('tecnico_domanda') === 200,
  [vr('organizzazione'), vr('commerciale'), vr('tecnico'), vr('tecnico_domanda')].join());

console.log(`\n${ok} controlli superati, ${ko} falliti.`);
if (ko) process.exit(1);
