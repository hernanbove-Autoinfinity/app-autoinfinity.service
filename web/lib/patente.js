// Patente (impuesto automotor): cuándo vence la próxima cuota de cada auto.
//
// De dónde sale la fecha, en este orden:
//   1. Lo que cargó la persona a mano (próximo vencimiento + cada cuánto se paga). Sirve para municipios y otras provincias.
//   2. El calendario oficial del lugar donde está radicado el auto (CALENDARIOS, más abajo).
//
// IMPORTANTE, para quien mantenga esto: los calendarios cambian TODOS los años y cada lugar publica el suyo.
// Una fecha solo se carga acá si se leyó de la norma oficial (resolución o sitio del organismo), nunca de una nota periodística.
// Si no hay calendario cargado, la app lo dice ("todavía no están las fechas") y no inventa nada.

// ---------- Calendarios oficiales ----------
// Forma:  CALENDARIOS[lugar][año] = { fuente: 'norma', cuotas: [ { n: 1, fecha: 'AAAA-MM-DD' }, ... ] }
// Si la fecha depende de en qué número termina la patente:  { n: 1, porTerminacion: [ ['0123', 'AAAA-MM-DD'], ['456', '...'], ['789', '...'] ] }
export const CALENDARIOS = {
  // Ciudad de Buenos Aires (AGIP). Seis cuotas bimestrales.
  // 2027: lo fijó la Resolución 584/AGIP/26 (Boletín Oficial del 30/12/2026). FALTA CARGARLO: todavía no se pudo leer el Anexo I oficial.
  capital: {},
  // Provincia de Buenos Aires (ARBA). En 2026 fueron diez cuotas mensuales, de marzo a diciembre (Resolución Normativa 6/2026).
  // 2027: al 2/1/2027 ARBA no publicó el calendario (el de 2026 se firmó el 23 de enero).
  provincia: {}
};

// Provincia de Buenos Aires: los autos más viejos los cobra cada municipio, con su propio calendario.
// Año fiscal -> último modelo-año que cobra el municipio. 2026: Ley 15.558 art. 34 (1990 a 2015). 2027: Ley 15.762 (1990 a 2016).
export const PBA_MUNICIPAL_HASTA = { 2026: 2015, 2027: 2016 };
export function esMunicipalPBA(anioModelo, anioFiscal) {
  const m = Number(anioModelo); if (!m) return false;
  const tope = PBA_MUNICIPAL_HASTA[anioFiscal] != null ? PBA_MUNICIPAL_HASTA[anioFiscal] : anioFiscal - 11; // cada año se suma un modelo más
  return m <= tope;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const aDia = iso => new Date(iso + 'T12:00:00Z');
export const diasEntre = (desdeIso, hastaIso) => Math.round((aDia(hastaIso) - aDia(desdeIso)) / 864e5);
export function sumarMeses(iso, meses) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + meses, 1, 12));
  const ultimo = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); // si el día no existe (31 de febrero), el último del mes
  t.setUTCDate(Math.min(d, ultimo));
  return t.toISOString().slice(0, 10);
}
// El último número de la patente (AB123CD -> 3, ABC123 -> 3). '' si no tiene números.
export function terminacion(patente) { const m = String(patente || '').match(/\d(?=\D*$)/); return m ? m[0] : ''; }

// Las cuotas del año para ese auto, según el calendario oficial. [] si no hay calendario (o hace falta la patente y no está).
export function cuotasOficiales(lugar, anio, patente, cal = CALENDARIOS) {
  const c = cal[lugar] && cal[lugar][anio]; if (!c) return [];
  const t = terminacion(patente), total = c.cuotas.length, out = [];
  for (const q of c.cuotas) {
    let fecha = q.fecha;
    if (!fecha && q.porTerminacion) { const g = t && q.porTerminacion.find(([digs]) => digs.includes(t)); fecha = g ? g[1] : ''; }
    if (fecha && ISO.test(fecha)) out.push({ n: q.n, total, vence: fecha });
  }
  return out;
}

// Cuántos días después de vencida se sigue mostrando una cuota (por si todavía no la pagó)
export const GRACIA_DIAS = 15;

// La próxima cuota de un auto.
//   a: { radicacion, patente, anio, patente_prox, patente_cada, patente_paga_hasta, patente_aviso }   hoy: 'AAAA-MM-DD'
// Devuelve { modo, avisar, cuota }:
//   modo: 'mano' | 'calendario' | 'municipio' (PBA, lo cobra el municipio: hay que cargarlo a mano) | 'sinFechas' (el organismo no publicó o falta cargar)
//         | 'faltaPatente' (el calendario depende del número y el auto no tiene patente) | 'otro' (otro lugar: a mano) | '' (no dijo dónde está radicado)
//   cuota: { n, total, vence, dias } o null.   n y total son 0 en el modo a mano (no se sabe el número de cuota).
export function proximaPatente(a, hoy, cal = CALENDARIOS) {
  const avisar = a.patente_aviso !== 'no', paga = a.patente_paga_hasta ? String(a.patente_paga_hasta).slice(0, 10) : '';
  const sirve = v => v > paga && diasEntre(hoy, v) >= -GRACIA_DIAS;
  // 1) A mano
  const cada = Number(a.patente_cada) || 0, prox0 = a.patente_prox ? String(a.patente_prox).slice(0, 10) : '';
  if (cada > 0 && ISO.test(prox0)) {
    let v = prox0, vueltas = 0;
    while (!sirve(v) && vueltas++ < 240) v = sumarMeses(v, cada);
    return { modo: 'mano', avisar, cuota: { n: 0, total: 0, vence: v, dias: diasEntre(hoy, v) } };
  }
  const lugar = a.radicacion || '';
  if (!lugar) return { modo: '', avisar, cuota: null };
  if (lugar === 'otro') return { modo: 'otro', avisar, cuota: null };
  const anio = Number(hoy.slice(0, 4));
  if (lugar === 'provincia' && esMunicipalPBA(a.anio, anio)) return { modo: 'municipio', avisar, cuota: null };
  // 2) Calendario oficial: lo que queda de este año y, si ya no queda nada, el que viene
  const hay = y => !!(cal[lugar] && cal[lugar][y]);
  for (const y of [anio, anio + 1]) {
    if (!hay(y)) continue;
    if (y > anio && lugar === 'provincia' && esMunicipalPBA(a.anio, y)) return { modo: 'municipio', avisar, cuota: null };
    const cs = cuotasOficiales(lugar, y, a.patente, cal);
    if (!cs.length) return { modo: 'faltaPatente', avisar, cuota: null };
    const c = cs.find(x => sirve(x.vence));
    if (c) return { modo: 'calendario', avisar, cuota: Object.assign({}, c, { dias: diasEntre(hoy, c.vence) }) };
  }
  return { modo: 'sinFechas', avisar, cuota: null };
}
