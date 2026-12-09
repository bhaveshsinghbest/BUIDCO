/**
 * The one-page PDFs the demo seeders attach as Pre-Tender BOQ documents.
 *
 * Shared by seedPreTenderDemo.ts (which writes them) and
 * seedDemoEnvironment.ts --restore-files (which rebuilds a missing file).
 * The output must stay byte-for-byte stable: a rebuilt file is only written
 * when its SHA-256 equals the one recorded at upload, because document rows
 * are immutable (drizzle/0023).
 *
 * Development and demo databases only; left out of the production build
 * (tsconfig.build.json).
 */

/** Valid single-page PDF so View / Download open a real document. */
export function demoPdf(title: string, lines: string[]): Buffer {
  const esc = (s: string): string => s.replace(/[^\x20-\x7e]/g, '-').replace(/[\\()]/g, (m) => `\\${m}`);
  const content = [
    'BT', '/F1 16 Tf', '50 790 Td', `(${esc(title)}) Tj`, '/F1 11 Tf',
    ...lines.flatMap((l) => ['0 -22 Td', `(${esc(l)}) Tj`]),
    '0 -40 Td', '(DEMO DOCUMENT - sample data for the BUIDCO Pre-Tender Dashboard.) Tj', 'ET',
  ].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/**
 * The BOQ document for one version. Every input is stored in the database
 * (project name, division, BOQ amount, TS number), which is what lets
 * --restore-files rebuild a lost file exactly.
 */
export function demoBoqPdf(doc: {
  version: number;
  projectName: string;
  divisionName: string;
  boqAmountCr: string | number;
  tsNumber: string | null;
}): Buffer {
  return demoPdf(`Bill of Quantities (BOQ) - v${doc.version}`, [
    `Project: ${doc.projectName}`,
    `Division: ${doc.divisionName}`,
    `BOQ amount: Rs. ${doc.boqAmountCr} Cr`,
    `TS number: ${doc.tsNumber ?? '-'}`,
  ]);
}
