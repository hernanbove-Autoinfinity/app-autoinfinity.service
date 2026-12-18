// Arma un PDF mínimo de verdad (una página, un renglón de texto por línea) para probar la lectura de cotizaciones.
export function pdfFalso(renglones) {
  const esc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\\()]/g, '\\$&');
  const cont = 'BT /F1 9 Tf 40 800 Td 12 TL\n' + renglones.map(r => '(' + esc(r) + ') Tj T*').join('\n') + '\nET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + cont.length + ' >>\nstream\n' + cont + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let out = '%PDF-1.4\n'; const pos = [];
  objs.forEach((o, i) => { pos.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}
