// Estrae il testo di un PDF nel browser, una riga per riga di testo del documento (i pezzi di testo
// sono raggruppati per posizione verticale). La libreria (pdf.js) si carica solo quando serve.

export async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    const rows: Array<{ y: number; parts: Array<{ x: number; s: string }> }> = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5]);
      let row = rows.find(r => Math.abs(r.y - y) <= 2);
      if (!row) rows.push(row = { y, parts: [] });
      row.parts.push({ x: item.transform[4], s: item.str });
    }
    pages.push(
      rows
        .sort((a, b) => b.y - a.y)
        .map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s).join(' ').replace(/\s+/g, ' ').trim())
        .join('\n')
    );
  }
  return pages.join('\n');
}
