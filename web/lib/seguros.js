// =====================================================================
// Cotizaciones de seguro: la IA lee el PDF del productor y un control automático
// compara cada precio leído contra el texto del propio PDF (sin IA).
// =====================================================================
import { ia, MODELO_BUENO } from './externos.js';

export const TIPOS_SEGURO = ['responsabilidad civil', 'terceros básico', 'terceros completo', 'todo riesgo', 'otro'];
const PERIODOS = ['mes', 'trimestre', 'semestre', 'año'];

const txt = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
// Acepta un número o un texto escrito a mano: "87.346,46", "87346,46", "87346.46" o "87346"
const num = v => {
  if (typeof v === 'string') {
    let t = v.replace(/[^\d.,]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (!/^\d+\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '');
    v = t;
  }
  const x = Number(v); return isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0;
};

// Deja cada opción con campos prolijos y descarta las que no tienen compañía o precio
export function limpiarOpciones(arr) {
  return (Array.isArray(arr) ? arr : []).slice(0, 80).map(o => {
    o = o || {};
    const tipo = TIPOS_SEGURO.includes(o.tipo) ? o.tipo : 'otro';
    return {
      compania: txt(o.compania, 40), tipo, plan: txt(o.plan, 90), precio: num(o.precio),
      periodo: PERIODOS.includes(o.periodo) ? o.periodo : 'mes', franquicia: txt(o.franquicia, 70), suma: num(o.suma),
      cubre: (Array.isArray(o.cubre) ? o.cubre : []).map(c => txt(c, 70)).filter(Boolean).slice(0, 5)
    };
  }).filter(o => o.compania && o.precio > 0 && o.precio < 1e9);
}

const ESQUEMA = {
  type: 'object',
  properties: {
    broker: { type: 'string', description: 'Nombre del productor o broker que emite el presupuesto' },
    fecha: { type: 'string', description: 'Fecha del presupuesto, AAAA-MM-DD. Vacío si no figura' },
    opciones: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          compania: { type: 'string', description: 'Compañía de seguros (suele estar como logo). Nombre corto: Sancor, Zurich, etc.' },
          tipo: { type: 'string', enum: TIPOS_SEGURO },
          plan: { type: 'string', description: 'Nombre de la cobertura EXACTO como figura en la tabla de precios' },
          precio: { type: 'number', description: 'Costo en pesos, con decimales, tal cual figura. Ej: 87346.46' },
          periodo: { type: 'string', enum: PERIODOS, description: 'Cada cuánto se paga ese precio' },
          franquicia: { type: 'string', description: 'Solo todo riesgo. Ej: "3%, mínimo $450.000". Vacío si no tiene' },
          suma: { type: 'number', description: 'Suma asegurada de esa compañía, en pesos' },
          cubre: { type: 'array', items: { type: 'string' }, description: 'Hasta 4 cosas que la distinguen, de 6 palabras como mucho cada una' }
        },
        required: ['compania', 'tipo', 'plan', 'precio']
      }
    }
  },
  required: ['opciones']
};

const SISTEMA = 'Leés un presupuesto de seguro de auto de Argentina (PDF de un productor de seguros) y pasás en limpio TODAS las opciones que cotiza: ' +
  'una por cada fila de las tablas de precios, de todas las compañías. No inventes ni redondees: copiá el nombre del plan y el precio exactos. ' +
  'La compañía suele figurar solo como logo arriba de cada tabla: leé el logo. ' +
  'tipo: "todo riesgo" si cubre daños parciales por accidente (con o sin franquicia); "terceros completo" si cubre robo e incendio total y parcial pero no daños parciales por accidente; ' +
  '"terceros básico" si solo cubre totales (robo, incendio, destrucción total); "responsabilidad civil" si solo cubre daños a terceros; "otro" si no queda claro. ' +
  'La franquicia y qué cubre suelen estar en las páginas de detalle, después de las tablas. En "cubre" poné lo que distingue a esa opción (granizo, cristales, auxilio, auto sustituto), muy corto.';

// La IA lee el PDF. Devuelve { broker, fecha, opciones }
export async function leerPdfSeguro(buf) {
  const r = await ia(MODELO_BUENO(), SISTEMA, [{ role: 'user', content: [
    { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } },
    { type: 'text', text: 'Pasá en limpio todas las opciones de este presupuesto.' }
  ] }], 6000, ESQUEMA, { tiempo: 52000 });
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(r.fecha || '')) ? r.fecha : '';
  return { broker: txt(r.broker, 60), fecha, opciones: limpiarOpciones(r.opciones) };
}

// Texto del PDF, sin IA (para el control). Si el PDF es una imagen escaneada devuelve ''
export async function textoPdf(buf) {
  try {
    const { extractText } = await import('unpdf');
    const r = await extractText(new Uint8Array(buf), { mergePages: true });
    return String(Array.isArray(r.text) ? r.text.join('\n') : r.text || '');
  } catch (e) { console.error('Texto del PDF', e); return ''; }
}

const plano = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9%]+/g, ' ').trim();
const RE_PLATA = /\$\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/g;
const montos = linea => [...linea.matchAll(RE_PLATA)].map(m => Number(m[1].replace(/\./g, '') + '.' + (m[2] || '0')));
const igual = (a, b) => Math.abs(a - b) < 0.6;

// Control automático: cada precio leído tiene que figurar en el PDF, en el mismo renglón que el nombre del plan.
// Devuelve las opciones marcadas (v: true/false, nota) y un resumen { ok, verificadas, total, avisos }.
export function controlarOpciones(opciones, texto) {
  const avisos = [];
  if (!opciones.length) return { opciones, control: { ok: false, verificadas: 0, total: 0, avisos: ['No se leyó ninguna opción'] } };
  if (String(texto || '').replace(/\s/g, '').length < 200) {
    return { opciones: opciones.map(o => ({ ...o, v: false, nota: 'sin verificar' })),
      control: { ok: false, verificadas: 0, total: opciones.length, avisos: ['El PDF no tiene texto (es una imagen): no se pudo verificar ningún precio. Revisalos a mano.'] } };
  }
  const lineas = texto.split(/\n/).map(l => ({ l, m: montos(l), p: plano(l) })).filter(x => x.m.length);
  const todos = lineas.flatMap(x => x.m);
  const marcadas = opciones.map(o => {
    const conPrecio = lineas.filter(x => x.m.some(v => igual(v, o.precio)));
    if (!conPrecio.length) return { ...o, v: false, nota: 'ese precio no figura en el PDF' };
    const pl = plano(o.plan);
    const fila = conPrecio.find(x => !pl || x.p.includes(pl));
    if (!fila) return { ...o, v: false, nota: 'el precio figura, pero no al lado de ese plan' };
    if (o.suma && !todos.some(v => igual(v, o.suma))) return { ...o, v: false, nota: 'la suma asegurada no figura en el PDF' };
    // La tabla de cada compañía arranca con su "suma asegurada": la del renglón de arriba tiene que ser la de esta opción
    let bloque = -1;
    for (let k = lineas.indexOf(fila) - 1; k >= 0; k--) if (/SUMA ASEGURADA/.test(lineas[k].p)) { bloque = k; break; }
    if (bloque >= 0 && o.suma && !lineas[bloque].m.some(v => igual(v, o.suma))) return { ...o, v: false, nota: 'esa suma asegurada es de otra compañía' };
    return { ...o, v: true, nota: '', bloque };
  });
  // Cada tabla del PDF es de una sola compañía
  const porBloque = {};
  marcadas.forEach(o => { if (o.v && o.bloque >= 0) (porBloque[o.bloque] = porBloque[o.bloque] || new Set()).add(plano(o.compania)); });
  const mezcladas = Object.values(porBloque).some(c => c.size > 1);
  marcadas.forEach(o => { delete o.bloque; });
  const verificadas = marcadas.filter(o => o.v).length;
  if (verificadas < marcadas.length) avisos.push((marcadas.length - verificadas) + ' de ' + marcadas.length + ' opciones no coinciden con el PDF');
  if (mezcladas) avisos.push('Una misma tabla del PDF quedó repartida entre dos compañías');
  const claves = marcadas.map(o => plano(o.compania) + '|' + plano(o.plan) + '|' + o.precio);
  if (new Set(claves).size < claves.length) avisos.push('Hay opciones repetidas');
  // Renglones del PDF que terminan en un precio con centavos (los de las tablas), sin contar "suma asegurada"
  const filas = lineas.filter(x => /\$\s?[\d.]+,\d{2}\s*\*?\s*$/.test(x.l) && !/SUMA ASEGURADA/.test(x.p)).length;
  if (filas && filas !== marcadas.length) avisos.push('El PDF tiene ' + filas + ' precios en las tablas y se leyeron ' + marcadas.length);
  return { opciones: marcadas, control: { ok: !avisos.length, verificadas, total: marcadas.length, avisos } };
}

// Lo que ve el cliente: sin las marcas del control
export const opcionesPublicas = ops => (ops || []).map((o, i) => ({ i, compania: o.compania, tipo: o.tipo, plan: o.plan, precio: o.precio, periodo: o.periodo, franquicia: o.franquicia, suma: o.suma, cubre: o.cubre || [] }));

export const plata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
export const textoOpcion = o => o.compania + ' · ' + o.plan + ' · ' + plata(o.precio) + ' por ' + (o.periodo || 'mes') + (o.franquicia ? ' · franquicia ' + o.franquicia : '');
