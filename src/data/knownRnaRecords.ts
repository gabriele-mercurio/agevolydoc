import { DeMinimisAid, EnterpriseEntity } from '../types';

export interface RnaAidRecord {
  concessionDate: string;
  grantor: string;
  measureTitle: string;
  corCode?: string;
  rnaCode?: string;
  nominalAmount: number;
  eslAmount: number;
  notes?: string;
}

export interface KnownCompanyRecord {
  companyName: string;
  vatNumber: string;
  atecoCode: string;
  atecoDescription: string;
  city: string;
  province: string;
  legalForm: string;
  status: string;
  registrationDate: string;
  source: string;
  registeredAids: RnaAidRecord[];
}

export const KNOWN_RNA_COMPANIES: Record<string, KnownCompanyRecord> = {};

export function getRnaAidsForEntity(_entity: EnterpriseEntity): DeMinimisAid[] {
  return [];
}
