import { EnterpriseEntity, DeMinimisAid, SimestVerificationInput } from '../types';

export interface PresetProfile {
  id: string;
  name: string;
  badge: string;
  description: string;
  applicant: EnterpriseEntity;
  relatedEntities: EnterpriseEntity[];
  aids: DeMinimisAid[];
  simestInput: SimestVerificationInput;
}

export const SAMPLE_PROFILES: PresetProfile[] = [];
