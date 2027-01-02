// Pruebas de la cuenta de la patente (sin base ni red). Correr: node patente.mjs
import assert from 'node:assert/strict';
import { proximaPatente, cuotasOficiales, terminacion, esMunicipalPBA, sumarMeses, diasEntre, CALENDARIOS } from '../../lib/patente.js';
let n = 0; const ok = t => { n++; console.log('✓ ' + t); };

// Un calendario inventado, solo para probar la cuenta (NO son fechas reales)
const CAL = {
  capital: { 2027: { fuente: 'prueba', cuotas: [
    { n: 1, porTerminacion: [['0123', '2027-02-10'], ['456', '2027-02-17'], ['789', '2027-02-24']] },
    { n: 2, porTerminacion: [['0123', '2027-04-10'], ['456', '2027-04-17'], ['789', '2027-04-24']] },
    { n: 3, fecha: '2027-06-15' } ] } },
  provincia: { 2027: { fuente: 'prueba', cuotas: [{ n: 1, fecha: '2027-03-10' }, { n: 2, fecha: '2027-04-09' }, { n: 3, fecha: '2027-05-07' }] },
               2028: { fuente: 'prueba', cuotas: [{ n: 1, fecha: '2028-03-09' }] } }
};
const auto = o => Object.assign({ radicacion: 'capital', patente: 'AB123CD', anio: '2020', patente_aviso: '', patente_paga_hasta: null, patente_prox: null, patente_cada: 0 }, o);

assert.equal(terminacion('AB123CD'), '3'); assert.equal(terminacion('ABC127'), '7'); assert.equal(terminacion('A012BCD'), '2'); assert.equal(terminacion(''), ''); ok('último número de la patente (nueva, vieja y de moto)');
assert.equal(sumarMeses('2027-01-31', 1), '2027-02-28'); assert.equal(sumarMeses('2027-11-15', 2), '2028-01-15'); assert.equal(diasEntre('2027-02-05', '2027-02-10'), 5); ok('sumar meses y contar días');
assert.equal(esMunicipalPBA('2016', 2027), true); assert.equal(esMunicipalPBA('2017', 2027), false); assert.equal(esMunicipalPBA('2015', 2026), true); assert.equal(esMunicipalPBA('2016', 2026), false); assert.equal(esMunicipalPBA('2017', 2028), true); ok('Provincia: qué modelos cobra el municipio cada año');

assert.deepEqual(cuotasOficiales('capital', 2027, 'AB123CD', CAL).map(c => c.vence), ['2027-02-10', '2027-04-10', '2027-06-15']);
assert.deepEqual(cuotasOficiales('capital', 2027, 'AB128CD', CAL).map(c => c.vence), ['2027-02-24', '2027-04-24', '2027-06-15']);
assert.deepEqual(cuotasOficiales('capital', 2027, '', CAL).map(c => c.vence), ['2027-06-15']); ok('las fechas salen según en qué número termina la patente');

let p = proximaPatente(auto({}), '2027-02-05', CAL);
assert.deepEqual(p, { modo: 'calendario', avisar: true, cuota: { n: 1, total: 3, vence: '2027-02-10', dias: 5 } }); ok('próxima cuota por calendario, con los días que faltan');
p = proximaPatente(auto({}), '2027-02-20', CAL); assert.equal(p.cuota.n, 1); assert.equal(p.cuota.dias, -10); ok('vencida hace poco: sigue mostrándose (puede no haberla pagado)');
p = proximaPatente(auto({}), '2027-03-01', CAL); assert.equal(p.cuota.n, 2); ok('pasados 15 días de vencida, pasa a la siguiente');
p = proximaPatente(auto({ patente_paga_hasta: '2027-02-10' }), '2027-02-05', CAL); assert.equal(p.cuota.n, 2); assert.equal(p.cuota.vence, '2027-04-10'); ok('"ya la pagué": pasa a la siguiente');
p = proximaPatente(auto({ patente_aviso: 'no' }), '2027-02-05', CAL); assert.equal(p.avisar, false); assert.equal(p.cuota.n, 1); ok('débito automático: la fecha se sigue viendo, pero sin avisar');
p = proximaPatente(auto({ patente: '' }), '2027-02-05', CAL); assert.equal(p.modo, 'calendario'); assert.equal(p.cuota.n, 3);
p = proximaPatente(auto({ patente: '' }), '2027-02-05', { capital: { 2027: { cuotas: [CAL.capital[2027].cuotas[0]] } } }); assert.equal(p.modo, 'faltaPatente'); assert.equal(p.cuota, null); ok('si la fecha depende del número y el auto no tiene patente cargada, lo dice');
p = proximaPatente(auto({}), '2027-08-01', CAL); assert.equal(p.modo, 'sinFechas'); assert.equal(p.cuota, null); ok('terminó el año y el que viene no está publicado: sin fechas, no inventa');
p = proximaPatente(auto({ radicacion: 'provincia' }), '2027-12-20', CAL); assert.equal(p.cuota.vence, '2028-03-09'); ok('fin de año: toma la primera cuota del calendario siguiente');
p = proximaPatente(auto({ radicacion: 'provincia', anio: '2014' }), '2027-03-01', CAL); assert.equal(p.modo, 'municipio'); assert.equal(p.cuota, null); ok('Provincia, auto viejo: lo cobra el municipio, hay que cargarlo a mano');
p = proximaPatente(auto({ radicacion: 'provincia', anio: '2017' }), '2027-12-20', CAL); assert.equal(p.modo, 'municipio'); ok('el auto que al año siguiente pasa al municipio');
p = proximaPatente(auto({ radicacion: 'otro' }), '2027-03-01', CAL); assert.equal(p.modo, 'otro');
p = proximaPatente(auto({ radicacion: '' }), '2027-03-01', CAL); assert.equal(p.modo, ''); ok('otro lugar o sin radicación: no hay fechas');

// A mano: manda sobre el calendario y se repite sola
p = proximaPatente(auto({ radicacion: 'provincia', anio: '2014', patente_prox: '2027-03-15', patente_cada: 1 }), '2027-03-10', CAL);
assert.deepEqual(p, { modo: 'mano', avisar: true, cuota: { n: 0, total: 0, vence: '2027-03-15', dias: 5 } }); ok('a mano: próximo vencimiento cargado por la persona');
p = proximaPatente(auto({ patente_prox: '2027-03-15', patente_cada: 2 }), '2027-04-10', CAL); assert.equal(p.cuota.vence, '2027-05-15'); ok('a mano, cada dos meses: se corre sola a la siguiente');
p = proximaPatente(auto({ patente_prox: '2027-03-15', patente_cada: 1, patente_paga_hasta: '2027-03-15' }), '2027-03-12', CAL); assert.equal(p.cuota.vence, '2027-04-15'); ok('a mano + "ya la pagué": la del mes que viene');
p = proximaPatente(auto({ patente_prox: '2025-01-10', patente_cada: 12 }), '2027-03-01', CAL); assert.equal(p.cuota.vence, '2028-01-10'); ok('a mano, una vez por año y fecha vieja: la próxima que corresponde');

// Lo que hay cargado de verdad: que tenga buena forma
for (const lugar of Object.keys(CALENDARIOS)) for (const y of Object.keys(CALENDARIOS[lugar])) {
  const c = CALENDARIOS[lugar][y]; assert.ok(c.fuente && c.cuotas.length, lugar + ' ' + y + ': falta la fuente o las cuotas');
  let ant = '';
  for (const q of c.cuotas) {
    const fs = q.fecha ? [q.fecha] : q.porTerminacion.map(x => x[1]);
    if (q.porTerminacion) assert.equal(q.porTerminacion.map(x => x[0]).join('').split('').sort().join(''), '0123456789', lugar + ' ' + y + ' cuota ' + q.n + ': faltan terminaciones');
    for (const f of fs) { assert.match(f, new RegExp('^' + y + '-\\d{2}-\\d{2}$')); assert.ok(!isNaN(new Date(f + 'T12:00:00Z'))); assert.ok(f > ant || q.porTerminacion, 'fechas desordenadas'); }
    ant = fs[0];
  }
}
ok('los calendarios cargados tienen fuente, fechas válidas, del año que dicen y todas las terminaciones');
console.log('Todo OK · ' + n + ' pruebas de patente');
