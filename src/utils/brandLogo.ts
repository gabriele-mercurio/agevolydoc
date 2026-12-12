import logoEdiDataUrl from '../assets/logo-edi.png?inline';

// Logo EDI Consulting (blu su trasparente) come data URL, così i generatori PDF, che sono
// sincroni, possono usarlo senza scaricarlo. Proporzioni del file originale LogoEdi.png (1815×610).
export const EDI_LOGO = {
  dataUrl: logoEdiDataUrl,
  format: 'PNG' as const,
  aspectRatio: 1815 / 610,
};
