// Capienza De Minimis per la simulazione Toscana (a parte: il calcolo De Minimis dipende da Firebase).
import { DE_MINIMIS_REGULATIONS } from '../data/deMinimisRegulations';
import { calculateDeMinimis } from './deMinimisCalculations';
import type { EnterpriseEntity, ManagedCompany } from '../types';

/**
 * Capienza De Minimis residua dell'ultimo calcolo dell'azienda (regime generale, Reg. UE 2023/2831, alla data
 * di oggi), come nella simulazione SIMEST. undefined se il De Minimis non è mai stato calcolato.
 */
export function deMinimisCapacityOf(company: ManagedCompany | null | undefined, today = new Date().toISOString().split('T')[0]): number | undefined {
  if (!company) return undefined;
  const aids = company.aids || [];
  const calculated = Boolean(company.deMinimisCalculatedAt || company.lastAnalysisDate || aids.length > 0);
  if (!calculated) return undefined;
  const applicant: EnterpriseEntity = company.applicant || {
    id: 'ent_' + company.vatNumber, companyName: company.companyName, vatNumber: company.vatNumber,
    relationship: 'richiedente', isMainApplicant: true,
  };
  const result = calculateDeMinimis(aids, [applicant, ...(company.relatedEntities || [])], DE_MINIMIS_REGULATIONS.reg_2023_2831_generale, today);
  return typeof result.remainingCapacity === 'number' ? Math.max(0, result.remainingCapacity) : undefined;
}
