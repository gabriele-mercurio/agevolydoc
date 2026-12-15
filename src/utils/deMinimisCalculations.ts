import { 
  DeMinimisAid, 
  DeMinimisRegulation, 
  EnterpriseEntity, 
  DeMinimisCalculationResult 
} from '../types';
import { parseRnaDate } from './rnaFetcher';

export function parseDateOnly(dateStr?: string | number): Date {
  if (!dateStr) return new Date();
  const d = parseRnaDate(dateStr);
  return isNaN(d.getTime()) || d.getTime() === 0 ? new Date() : d;
}

export function calculateDeMinimis(
  aids: DeMinimisAid[],
  entities: EnterpriseEntity[],
  regulation: DeMinimisRegulation,
  referenceDateStr?: string,
  simulatedAidEsl?: number
): DeMinimisCalculationResult {
  const refDate = referenceDateStr ? parseDateOnly(referenceDateStr) : new Date();
  
  // Calculate 3 years start and end date (inclusive boundaries)
  let trienniumStartDate: Date;
  let trienniumEndDate: Date;
  
  if (regulation.periodType === 'rolling_3_years') {
    // Reg. UE 2023/2831: 3 anni su base mobile continua (es. dal 2021-08-20 al 2024-08-20)
    trienniumStartDate = new Date(refDate.getFullYear() - 3, refDate.getMonth(), refDate.getDate(), 0, 0, 0, 0);
    trienniumEndDate = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 23, 59, 59, 999);
  } else {
    // 3 Esercizi finanziari (anno in corso e 2 precedenti: 1 gennaio di N-2 fino a 31 dicembre di N)
    const refYear = refDate.getFullYear();
    trienniumStartDate = new Date(refYear - 2, 0, 1, 0, 0, 0, 0); // 1 Gennaio anno N-2
    trienniumEndDate = new Date(refYear, 11, 31, 23, 59, 59, 999); // 31 Dicembre anno N
  }

  const validEntityIds = new Set(entities.map(e => e.id));
  const mainApplicant = entities.find(e => e.isMainApplicant) || entities[0];

  const aidsInTriennium: DeMinimisAid[] = [];
  const aidsOutsideTriennium: DeMinimisAid[] = [];

  let totalEslUsed = 0;
  let totalNominalUsed = 0;
  const eslByYear: { [year: string]: number } = {};
  const entityEslMap: { [entityId: string]: number } = {};

  entities.forEach(ent => {
    entityEslMap[ent.id] = 0;
  });

  // Process all aids
  for (const aid of aids) {
    // Resolve effective entity ID
    let effectiveEntityId = aid.beneficiaryEntityId;
    if (!validEntityIds.has(effectiveEntityId)) {
      if (mainApplicant) {
        effectiveEntityId = mainApplicant.id;
      } else if (entities.length > 0) {
        effectiveEntityId = entities[0].id;
      } else {
        effectiveEntityId = 'default_entity';
      }
    }

    const aidDate = parseDateOnly(aid.concessionDate);
    const isInWindow = aidDate.getTime() >= trienniumStartDate.getTime() && aidDate.getTime() <= trienniumEndDate.getTime();
    
    // An aid is considered active for calculation if isSelected is true (or undefined if isDeMinimis !== false)
    const isIncluded = aid.isSelected !== undefined ? aid.isSelected : (aid.isDeMinimis !== false);

    if (isInWindow) {
      aidsInTriennium.push(aid);
      if (isIncluded) {
        totalEslUsed += (Number(aid.eslAmount) || 0);
        totalNominalUsed += (Number(aid.nominalAmount) || Number(aid.eslAmount) || 0);

        const year = aidDate.getFullYear().toString();
        eslByYear[year] = (eslByYear[year] || 0) + (Number(aid.eslAmount) || 0);

        if (effectiveEntityId) {
          entityEslMap[effectiveEntityId] = (entityEslMap[effectiveEntityId] || 0) + (Number(aid.eslAmount) || 0);
        }
      }
    } else {
      aidsOutsideTriennium.push(aid);
    }
  }

  // Round currency sums to 2 decimal places to avoid IEEE-754 precision issues
  totalEslUsed = Math.round(totalEslUsed * 100) / 100;
  totalNominalUsed = Math.round(totalNominalUsed * 100) / 100;

  const totalCeiling = regulation.ceiling;
  const remainingCapacity = Math.max(0, Math.round((totalCeiling - totalEslUsed) * 100) / 100);
  const isOverLimit = totalEslUsed > totalCeiling;
  const overLimitAmount = isOverLimit ? Math.round((totalEslUsed - totalCeiling) * 100) / 100 : 0;
  const usagePercentage = Math.min(100, Math.round((totalEslUsed / totalCeiling) * 1000) / 10);

  // Entities breakdown
  const eslByEntity = entities.map(ent => {
    const esl = entityEslMap[ent.id] || 0;
    return {
      entityId: ent.id,
      entityName: ent.companyName,
      esl,
      percentage: totalEslUsed > 0 ? Math.round((esl / totalEslUsed) * 1000) / 10 : 0,
    };
  });

  // Simulated aid feasibility check
  let simulatedRemainingCapacity: number | undefined;
  let isSimulatedAidFeasible: boolean | undefined;

  if (simulatedAidEsl !== undefined && simulatedAidEsl >= 0) {
    const projectedTotalEsl = totalEslUsed + simulatedAidEsl;
    simulatedRemainingCapacity = Math.max(0, totalCeiling - projectedTotalEsl);
    isSimulatedAidFeasible = projectedTotalEsl <= totalCeiling;
  }

  const formatDate = (d: Date) => d.toISOString().split('T')[0];

  return {
    regulation,
    totalCeiling,
    referenceDate: formatDate(refDate),
    trienniumStartDate: formatDate(trienniumStartDate),
    trienniumEndDate: formatDate(trienniumEndDate),
    totalEslUsed,
    totalNominalUsed,
    remainingCapacity,
    usagePercentage,
    isOverLimit,
    overLimitAmount,
    aidsInTriennium,
    aidsOutsideTriennium,
    eslByYear,
    eslByEntity,
    simulatedAidEsl,
    simulatedRemainingCapacity,
    isSimulatedAidFeasible,
  };
}

export function formatEuro(amount: number): string {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPercent(value: number): string {
  return new Intl.NumberFormat('it-IT', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(value / 100);
}
