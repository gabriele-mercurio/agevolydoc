import { MccRatingInput } from '../types';

export interface SampleMccPreset {
  id: string;
  name: string;
  sector: 'INDUSTRIA' | 'EDILIZIA' | 'COMMERCIO' | 'SERVIZI' | 'IMMOBILIARE';
  atecoCode: string;
  description: string;
  expectedClass: string;
  input: MccRatingInput;
}

export const SAMPLE_MCC_PRESETS: SampleMccPreset[] = [];
