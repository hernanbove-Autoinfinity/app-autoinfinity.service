// Prueba completa de la app, sin internet: base de datos de mentira y servicios de afuera simulados.
// Correr con:  node scripts/prueba/flujo.mjs
import assert from 'node:assert/strict';
import { crearDbFalsa } from './db-falsa.mjs';
import { pdfFalso } from './pdf-falso.mjs';

Object.assign(process.env, {
  SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'k', PLACES_API_KEY: 'k',
  ADMIN_EMAILS: 'admin@autoinfinity.com.ar', SECRETO: 'secreto-de-prueba', APP_URL: 'https://service.autoinfinity.com.ar',
  RESEND_API_KEY: 'k', MAIL_FROM: 'Autoinfinity <service@autoinfinity.com.ar>',
  WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123', WHATSAPP_PRUEBA_A: '11 6457 7267'
});

const enviados = { mails: [], wa: [] };
let iaLlamadas = 0, lecturaSeguro = null, fichaIA = { motor: '1.6 16v', anioDesde: 2010, anioHasta: 2020, distribucion: 'correa', distKm: 0, distMeses: 0, serviceKm: 0, serviceMeses: 0, nota: '' }, infiIA = null;
const tool = input => ({ ok: true, json: async () => ({ content: [{ type: 'tool_use', name: 'responder', input }] }), text: async () => JSON.stringify({ content: [{ type: 'tool_use', name: 'responder', input }] }) });
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  const body = o.body ? JSON.parse(o.body) : {};
  if (url.includes('anthropic.com')) {
    iaLlamadas++;
    const s = body.system;
    if (s.includes('presupuesto de seguro')) { if (lecturaSeguro === 'falla') return tool({ opciones: [] }); return tool(lecturaSeguro); }
    if (s.includes('Filtrás negocios')) return tool({ sirven: [0, 1, 2, 3] });
    if (s.includes('Leés el tablero')) return tool({ km: 132450, esTotal: true, nota: '' });
    if (s.includes('correa de distribución o cadena')) return tool({ tipo: 'correa' });
    if (s.includes('conocés los manuales')) return tool(fichaIA);
    if (infiIA && s.includes('"clase"')) return tool(typeof infiIA === 'function' ? infiIA(body) : infiIA);
    if (s.includes('Leé la respuesta')) return tool({ cotiza: true, precio: 450000, cuando: 'Miércoles 18', incluye: 'Mano de obra y balanceo', disponible: '2026-12-02' });
    if (JSON.stringify(body.messages).includes('ruido raro')) return tool({ titulo: 'Ruido en el motor', explicacion: 'Puede ser una correa o un rodamiento.', queHacer: 'Que lo revise un mecánico pronto.', urgencia: 'media', tipoTaller: 'mecánica', cotizable: false, trabajoTaller: 'Revisar ruido en el motor', resumenCliente: 'Cuando freno escucho un ruido raro y me preocupa' });
    if (body.messages.length === 1) return tool({ pregunta: '¿Qué marca preferís?', opciones: ['Michelin', 'La más barata'] });
    return tool({ titulo: 'Cambio de 4 cubiertas', detalle: '4 cubiertas Michelin 225/55 R18', tipoTaller: 'gomería', trabajoTaller: '4 cubiertas Michelin 225/55 R18' });
  }
  if (url.includes('geocode/json?region')) return { json: async () => ({ results: [{ geometry: { location: { lat: -34.53, lng: -58.48 } } }] }) };
  if (url.includes('geocode/json?language')) return { json: async () => ({ results: [{ address_components: [{ long_name: 'Villa Adelina', types: ['locality'] }] }] }) };
  if (url.includes('places:searchText')) return { json: async () => ({ places: [
    { id: 'G1', displayName: { text: 'Gomería El Rulo' }, formattedAddress: 'Av. Maipú 100', location: { latitude: -34.52, longitude: -58.49 }, rating: 4.7, userRatingCount: 210, internationalPhoneNumber: '+54 9 11 5555-0001', websiteUri: 'https://elrulo.com.ar' },
    { id: 'G2', displayName: { text: 'Neumáticos Sur' }, formattedAddress: 'Calle 2', location: { latitude: -34.525, longitude: -58.485 }, rating: 4.5, userRatingCount: 80, internationalPhoneNumber: '+54 11 4799-0002' },
    { id: 'G3', displayName: { text: 'Gomería 24 hs' }, formattedAddress: 'Calle 3', location: { latitude: -34.535, longitude: -58.475 }, rating: 4.2, userRatingCount: 30, internationalPhoneNumber: '+54 9 11 5555-0003' },
    { id: 'G4', displayName: { text: 'Cubiertas Ya' }, formattedAddress: 'Calle 4', location: { latitude: -34.54, longitude: -58.47 }, rating: 4.9, userRatingCount: 15, internationalPhoneNumber: '+54 9 11 5555-0004' },
    { id: 'G5', displayName: { text: 'Taller Lejano' }, formattedAddress: 'Lejos', location: { latitude: -35.5, longitude: -58.48 }, rating: 5, userRatingCount: 99, internationalPhoneNumber: '+54 9 11 5555-0005' }
  ] }) };
  if (url.includes('resend.com')) { enviados.mails.push(body); return { ok: true, text: async () => '' }; }
  if (url.includes('graph.facebook.com')) { enviados.wa.push(body); return { ok: true, json: async () => ({}) }; }
  if (url.includes('elrulo.com.ar')) return { text: async () => '<a href="mailto:ventas@elrulo.com.ar">mail</a> <img src="logo@2x.png">' };
  throw new Error('fetch no simulado: ' + url);
};

const base = await import('../../lib/base.js');
const dbf = crearDbFalsa();
base._usarDb(dbf);
const app = await import('../../lib/app.js');
const U = 'cliente@gmail.com', A = 'admin@autoinfinity.com.ar', OTRO = 'esposa@gmail.com';
const ok = m => console.log('✓ ' + m);
const tiraAviso = async (p, m) => { await assert.rejects(p, e => e instanceof base.Aviso); ok(m); };

// 1. Primera entrada
let d = await app.inicio(U);
assert.equal(d.autos.length, 0); assert.equal(d.admin, false); ok('inicio vacío, no es admin');
d = await app.guardarPerfil(U, { nombre: 'Laura Pérez' }); assert.equal(d.perfil.nombre, 'Laura Pérez'); ok('perfil');

// 2. Auto + zona
d = await app.agregarAuto(U, { marca: 'PEUGEOT', modelo: '3008', anio: '2019', patente: 'AB123CD', km: 132000, direccion: 'Av. Santa Fe 1000, Villa Adelina' });
assert.equal(d.autos.length, 1); const auto = d.autos[0];
assert.equal(auto.kmEstimado, 132000); assert.equal(auto.proximoService, 140000); assert.equal(auto.mostrarService, false);
assert.equal(dbf.T.zonas.length, 1); assert.equal(dbf.T.zonas[0].nombre, 'Villa Adelina'); ok('auto agregado, zona "Villa Adelina" creada');
await tiraAviso(app.agregarAuto(U, { marca: 'X' }), 'faltan datos del auto → aviso');

// 3. Kilómetros: menor, salto raro, confirmado, foto
await tiraAviso(app.cargarKm(U, auto.id, 100), 'km menor al último → aviso');
const r1 = await app.cargarKm(U, auto.id, 190000);
assert.ok(r1.revisar); ok('salto de 58.000 km en 1 día → pide confirmación: "' + r1.revisar.slice(0, 40) + '…"');
d = await app.cargarKm(U, auto.id, 138700, 'foto', true);
assert.equal(d.autos[0].kmUltimo, 138700); assert.equal(d.autos[0].mostrarService, true); ok('km cargado; ahora aparece "Cotizar service" (faltan 1.300 km)');
const t1 = await app.leerTablero(U, auto.id, 'AAAA');
assert.equal(t1.km, 132450); assert.equal(Object.keys(dbf.archivos).length, 0); ok('foto del tablero: leyó 132.450 y NO guardó la foto');

// 4. Seguridad: otro usuario no ve ni toca el auto; un cliente no entra al panel
await tiraAviso(app.cargarKm('intruso@x.com', auto.id, 140000), 'otro usuario no puede cargar km en mi auto');
await tiraAviso(app.panelAdmin(U), 'cliente no entra al panel');

// 5. Fini: pregunta y después resultado
let r = await app.hablarInfi(U, auto.id, 'presupuesto', [{ rol: 'cliente', texto: 'Quiero cambiar las 4 cubiertas' }], 'BBBB');
assert.ok(r.pregunta); ok('Fini pregunta: ' + r.pregunta);
r = await app.hablarInfi(U, auto.id, 'presupuesto', [{ rol: 'cliente', texto: 'Quiero cambiar las 4 cubiertas' }, { rol: 'infi', texto: r.pregunta }, { rol: 'cliente', texto: 'Michelin' }], 'BBBB');
assert.ok(r.final); const casoId = r.caso.id;
assert.equal(dbf.T.casos[0].tipo_taller, 'gomería'); assert.ok(dbf.archivos['fotos/' + casoId + '.jpg']); ok('caso creado (gomería) y foto del problema guardada en privado');

// 6. Pedir cotizaciones: busca en Google, filtra por IA y manda WhatsApp (modo prueba: a Hernán, máximo 3)
let c = await app.pedirCotizaciones(U, casoId, 'normal');
assert.equal(c.estado, 'cotizando'); assert.equal(c.consultados, 4); assert.equal(c.cotizaciones.length, 0);
assert.equal(dbf.T.talleres.length, 4, 'el taller lejano no se guarda'); ok('4 gomerías encontradas (la de 100 km quedó afuera)');
assert.equal(enviados.wa.length, 3); assert.ok(enviados.wa.every(w => w.to === '5491164577267'));
assert.ok(enviados.wa[0].text.body.startsWith('🧪 PRUEBA')); assert.ok(enviados.wa[0].text.body.includes('Tengo un cliente cerca tuyo'));
assert.ok(!/app|lista|intermediarios/i.test(enviados.wa[0].text.body.split('\n').slice(1).join(' ')), 'sin promesas en etapa de prueba');
const msg0 = enviados.wa[0].text.body;
assert.ok(msg0.includes('agencia de autos usados en Olivos') && msg0.includes('patente AB123CD') && msg0.includes('Hernán Bové de Autoinfinity'));
assert.ok(!/necesita esto|Respuesta hasta/.test(msg0), 'mensaje natural, sin plazo ni "necesita esto:"');
ok('3 WhatsApp de prueba a tu número, solo con el pedido (sin hablar de la app), redactados como persona y con la patente');
await tiraAviso(app.pedirCotizaciones(U, casoId, 'normal'), 'no se puede pedir dos veces');

// 7. Panel: carga respuesta de un taller
let p = await app.panelAdmin(A);
assert.equal(p.pedidos.length, 1); const env1 = p.pedidos[0].envios.find(e => e.nombre === 'Gomería El Rulo');
assert.equal(env1.estado, 'enviado'); assert.equal(env1.primeraVez, true); assert.equal(env1.celular, true);
assert.equal(p.base.zonas.length, 1); ok('panel: pedido con talleres, el primero ya "enviado" por WhatsApp');
p = await app.cargarRespuesta(A, casoId, env1.placeId, 'Te lo hago a $450.000 el miércoles 18, incluye balanceo');
c = await app.verCaso(U, casoId); assert.equal(c.respondieron, 1);
c = await app.verCaso(U, casoId);
assert.equal(c.estado, 'cotizando'); assert.equal(c.cotizaciones.length, 1); assert.equal(c.cotizaciones[0].precio, 450000);
ok('informe en vivo: la cotización se ve apenas llega, aunque el pedido siga abierto (48 h)');

// 8. Informe ya (prueba), elegir, calificar
c = await app.forzarInforme(A, casoId);
assert.equal(c.estado, 'listo'); assert.equal(c.cotizaciones.length, 1); assert.equal(c.cotizaciones[0].precio, 450000);
assert.equal(c.cotizaciones[0].interna.faltan, 5); ok('informe listo: 1 cotización de $450.000, "faltan reseñas"');
assert.ok(enviados.mails.some(m => m.subject.startsWith('Ya tenés tu informe'))); ok('mail al cliente: "Ya tenés tu informe"');
const waAntes = enviados.wa.length;
c = await app.elegirTaller(U, casoId, env1.placeId);
assert.equal(c.estado, 'elegido'); assert.equal(c.elegido.nombre, 'Gomería El Rulo');
assert.equal(enviados.wa.length, waAntes); ok('eligió taller; a los talleres que nunca respondieron no se les escribe de nuevo');
await tiraAviso(app.calificar(U, casoId, 0, ''), 'calificar sin estrellas → aviso');
c = await app.calificar(U, casoId, 5, 'Rápidos y honestos', 'CCCC');
assert.equal(c.calificacion, 5); assert.ok(dbf.archivos['resenas/' + casoId + '.jpg']); ok('calificación con foto pública');

// 9. Compartir el auto
await tiraAviso(app.compartir(U, auto.id, U), 'compartir con uno mismo → aviso');
const mComp = enviados.mails.length;
d = await app.compartir(U, auto.id, OTRO);
assert.equal(d.compartido.email, OTRO); assert.equal(d.compartido.mail, true); assert.equal(d.compartido.yaEstaba, false);
assert.equal(enviados.mails.length, mComp + 1);
{ const m = enviados.mails[enviados.mails.length - 1];
  assert.deepEqual(m.to, [OTRO]); assert.match(m.subject, /te compartió su/); assert.ok(m.text.includes('https://service.autoinfinity.com.ar')); assert.ok(m.text.includes(OTRO)); assert.equal(m.reply_to, U);
  assert.match(m.text, /Todavía no usás la app/); assert.match(m.text, /1\. Entrá acá: https:\/\/service\.autoinfinity\.com\.ar/); ok('compartir con alguien que no tiene la app: el mail lo guía paso a paso'); }
assert.deepEqual(d.autos[0].compartidoCon, [{ email: OTRO, puedoQuitar: true }]);
ok('compartir: a la otra persona le llega un mail con el link y queda a la vista con quién está compartido');
d = await app.compartir(U, auto.id, OTRO);
assert.equal(enviados.mails.length, mComp + 1); assert.equal(d.compartido.recien, true); assert.equal(d.compartido.yaEstaba, true); ok('compartir dos veces seguidas no manda otro mail');
dbf.T.auto_usuarios.find(r => r.email === OTRO).creado = new Date(Date.now() - 11 * 60e3).toISOString();
d = await app.compartir(U, auto.id, OTRO);
assert.equal(enviados.mails.length, mComp + 2); assert.equal(d.compartido.mail, true); ok('compartir de nuevo pasados 10 minutos: reenvía el mail');
d = await app.inicio(OTRO); assert.equal(d.autos.length, 1); assert.deepEqual(d.autos[0].compartidoCon, [{ email: U, puedoQuitar: false }]); ok('auto compartido: la otra persona lo ve');
await tiraAviso(app.dejarDeCompartir(OTRO, auto.id, U), 'el invitado no puede quitar a quien le compartió → aviso');
await tiraAviso(app.dejarDeCompartir(U, auto.id, U), 'quitarse a uno mismo → aviso');
d = await app.dejarDeCompartir(U, auto.id, OTRO); assert.equal(d.autos[0].compartidoCon.length, 0);
d = await app.inicio(OTRO); assert.equal(d.autos.length, 0); ok('dejar de compartir: la otra persona deja de verlo');
d = await app.compartir(U, auto.id, OTRO); assert.equal(d.compartido.yaEstaba, false); assert.equal(enviados.mails.length, mComp + 3);
{ const m = enviados.mails[enviados.mails.length - 1]; assert.deepEqual(m.to, [OTRO]); assert.match(m.text, /Ya te aparece en la app/); assert.doesNotMatch(m.text, /Todavía no usás/); ok('compartir con alguien que ya usa la app: mail corto'); }
assert.equal(d.compartido.tieneApp, undefined); assert.equal(d.compartido.link, 'https://service.autoinfinity.com.ar');
d = await app.inicio(OTRO); assert.equal(d.autos.length, 1); ok('se puede volver a compartir');
const h = await app.historial(OTRO); assert.equal(h.length, 1); ok('historial compartido');

// 9b. Foto de la persona (opcional)
d = await app.inicio(U); assert.equal(d.perfil.fotoUrl, ''); ok('sin foto de usuario: viene vacía');
await tiraAviso(app.subirFotoUsuario(U, ''), 'foto de usuario vacía → aviso');
{ const jpgU = Buffer.from('y'.repeat(400)).toString('base64');
  d = await app.subirFotoUsuario(U, jpgU);
  assert.match(d.perfil.fotoUrl, /^https:\/\/firmado\/fotos\/usuarios\/[\w-]+\.jpg$/); assert.ok(!d.perfil.fotoUrl.includes('@'));
  const rutas = Object.keys(dbf.archivos).filter(k => k.startsWith('fotos/usuarios/')); assert.equal(rutas.length, 1);
  ok('foto de usuario guardada, privada y sin el mail en el nombre del archivo');
  d = await app.inicio(OTRO); assert.equal(d.perfil.fotoUrl, ''); ok('la foto de un usuario no la ve otro');
  d = await app.quitarFotoUsuario(U); assert.equal(d.perfil.fotoUrl, '');
  assert.equal(Object.keys(dbf.archivos).filter(k => k.startsWith('fotos/usuarios/')).length, 0); ok('quitar la foto de usuario'); }

// 9a. Primera vez: solo el nombre y lo mínimo del auto; patente y dirección quedan para después
{ const N = 'nuevo-minimo@x.com';
  await tiraAviso(app.empezar(N, { nombre: '', marca: 'Fiat', modelo: 'Cronos', anio: '2022', km: 30000 }), 'empezar sin nombre → aviso');
  await tiraAviso(app.empezar(N, { nombre: 'Lucía', marca: 'Fiat', modelo: '', anio: '2022', km: 30000 }), 'empezar con el auto incompleto → aviso');
  let dn = await app.empezar(N, { nombre: 'Lucía', marca: 'Fiat', modelo: 'Cronos', anio: '2022', km: 30000 });
  assert.equal(dn.perfil.nombre, 'Lucía'); assert.equal(dn.autos.length, 1); assert.equal(dn.autoNuevo, dn.autos[0].id);
  assert.equal(dn.autos[0].patente, ''); assert.ok(!dn.autos[0].direccion);
  ok('empezar: con nombre, marca, modelo, año y km ya queda el auto cargado (sin patente ni dirección)');
  const idN = dn.autos[0].id;
  // cargar solo la patente no obliga a poner la dirección, y al revés
  dn = await app.editarAuto(N, idN, { patente: 'af 222 cc', motor: '', direccion: '' }); assert.equal(dn.autos[0].patente, 'AF222CC'); assert.ok(!dn.autos[0].direccion);
  ok('después se puede cargar solo la patente');
  // pedir presupuestos sin dirección: la pide ahí y la guarda
  const cs = await app.casoService(N, idN, 'service');
  await tiraAviso(app.pedirCotizaciones(N, cs.id, ''), 'pedir presupuestos sin decir dónde está el auto → aviso');
  await app.pedirCotizaciones(N, cs.id, '', 'Av. Maipú 700, Olivos');
  const fa = dbf.T.autos.find(x => x.id === idN); assert.equal(fa.direccion, 'Av. Maipú 700, Olivos'); assert.ok(fa.lat);
  ok('al pedir presupuestos se pide la dirección que faltaba y queda guardada');
  const N2 = 'nuevo-sin-auto@x.com';
  dn = await app.empezar(N2, { nombre: 'Tomás', sinAuto: true }); assert.equal(dn.perfil.nombre, 'Tomás'); assert.equal(dn.autos.length, 0); ok('empezar sin auto: guarda solo el nombre');
  dn = await app.agregarAuto(N2, { marca: 'Ford', modelo: 'Ka', anio: '2018', km: 55000 }); assert.equal(dn.autos.length, 1); ok('agregar auto: alcanza con marca, modelo, año y km'); }

// 9c. Tuve un accidente: contacto de confianza y pendientes
d = await app.inicio(U); assert.equal(d.accOk, true); assert.equal(d.accidente, null); assert.equal(d.perfil.contactoOk, true); assert.equal(d.perfil.contactoTel, '');
await tiraAviso(app.guardarContacto(U, { nombre: 'Ana', tel: '123' }), 'contacto de confianza con teléfono corto → aviso');
await tiraAviso(app.guardarContacto(U, { nombre: '', tel: '11 5555 5555' }), 'contacto de confianza sin nombre → aviso');
d = await app.guardarContacto(U, { nombre: 'Ana', tel: '11 5555 5555' }); assert.equal(d.perfil.contactoNombre, 'Ana'); assert.equal(d.perfil.contactoTel, '11 5555 5555'); ok('contacto de confianza guardado');
{ const p = d.perfil; d = await app.guardarPerfil(U, { nombre: p.nombre, mecanicoNombre: p.mecanicoNombre, mecanicoTel: p.mecanicoTel, seguroNombre: p.seguroNombre, seguroTel: p.seguroTel });
  assert.equal(d.perfil.contactoNombre, 'Ana'); ok('guardar el perfil sin tocar el contacto no lo borra');
  d = await app.guardarPerfil(U, { nombre: p.nombre, mecanicoNombre: p.mecanicoNombre, mecanicoTel: p.mecanicoTel, seguroNombre: p.seguroNombre, seguroTel: p.seguroTel, contactoNombre: 'Beto', contactoTel: '11 4444 4444' });
  assert.equal(d.perfil.contactoNombre, 'Beto'); assert.equal(d.perfil.contactoTel, '11 4444 4444'); ok('el contacto también se cambia desde Mis datos'); }
{ let r2 = await app.anotarAccidente(U); assert.equal(r2.anotado, true);
  r2 = await app.anotarAccidente(U); assert.equal(dbf.T.accidentes.length, 1); ok('anotar el accidente dos veces deja uno solo');
  d = await app.inicio(U); const idAcc = d.accidente.id;
  assert.equal(d.accidente.denuncia, true); assert.equal(d.accidente.arreglo, false); assert.equal(d.accidente.quedan, 72);
  if (d.autos.length === 1) assert.equal(d.accidente.autoId, d.autos[0].id);
  ok('accidente recién anotado: pendiente la denuncia (quedan 72 horas), todavía no se ofrece el arreglo');
  d = await app.inicio(OTRO); assert.equal(d.accidente, null); ok('el accidente lo ve solo quien lo anotó');
  dbf.T.accidentes[0].creado = new Date(Date.now() - 5.1 * 864e5).toISOString();
  d = await app.inicio(U); assert.equal(d.accidente.arreglo, true); assert.equal(d.accidente.denuncia, true); assert.equal(d.accidente.quedan, 0); ok('a los 5 días: se ofrece arreglar el auto');
  await app.resolverAccidente(OTRO, idAcc, 'no'); d = await app.inicio(U); assert.ok(d.accidente && d.accidente.denuncia); ok('otra persona no puede tocar mi accidente');
  await tiraAviso(app.resolverAccidente(U, idAcc, 'cualquiera'), 'resolver con algo raro → aviso');
  d = await app.resolverAccidente(U, idAcc, 'denuncia'); assert.equal(d.accidente.denuncia, false); assert.equal(d.accidente.arreglo, true); ok('"Ya hice la denuncia": deja de estar pendiente');
  d = await app.resolverAccidente(U, idAcc, 'sinArreglo'); assert.equal(d.accidente.arreglo, false); ok('"No hace falta arreglarlo": deja de estar pendiente');
  await app.anotarAccidente(U); assert.equal(dbf.T.accidentes.length, 1); ok('dentro de la misma semana es el mismo accidente');
  dbf.T.accidentes[0].creado = new Date(Date.now() - 8 * 864e5).toISOString();
  await app.anotarAccidente(U); assert.equal(dbf.T.accidentes.length, 2); d = await app.inicio(U); assert.notEqual(d.accidente.id, idAcc); assert.equal(d.accidente.denuncia, true); ok('otro accidente, más de una semana después: se anota aparte');
  d = await app.resolverAccidente(U, d.accidente.id, 'no'); assert.ok(!d.accidente || (!d.accidente.denuncia && !d.accidente.arreglo)); ok('"No tuve un accidente": se descarta y no queda nada pendiente');
  dbf.T.accidentes.length = 0; }

// 10. Modificar y cerrar otro pedido
r = await app.hablarInfi(U, auto.id, 'presupuesto', [{ rol: 'cliente', texto: 'cubiertas' }, { rol: 'infi', texto: '?' }, { rol: 'cliente', texto: 'Michelin' }]);
const caso2 = r.caso.id;
c = await app.pedirCotizaciones(U, caso2, 'urgente'); // el modo ya no existe: siempre son 48 horas
assert.equal(c.modo, 'normal'); assert.ok(Math.abs(c.venceMs - app.cierreHabil(Date.now(), 48)) < 60e3 && c.venceMs >= Date.now() + 48 * 36e5 - 60e3, '48 horas hábiles');
const waAntes2 = enviados.wa.length;
c = await app.modificarPedido(U, caso2, '2 cubiertas Michelin');
assert.equal(c.pedido, '2 cubiertas Michelin'); assert.ok(enviados.wa.length > waAntes2);
assert.ok(enviados.wa[enviados.wa.length - 1].text.body.includes('cambió el pedido')); ok('pedido modificado y reenviado: "el cliente cambió el pedido"');
await tiraAviso(app.modificarPedido(U, caso2, '1 cubierta'), 'modificar dos veces seguidas → aviso (no molestar a los talleres)');
c = await app.cortarCaso(U, caso2); assert.equal(c.estado, 'cerrado'); ok('pedido cerrado por el cliente');

// 11. Service
const s = await app.casoService(U, auto.id);
c = await app.verCaso(U, s.id); assert.equal(c.titulo, 'Service de los 140.000 km'); assert.equal(c.pedido, 'hacer el service de los 140.000 km'); ok('caso de service sin plan detallado');
c = await app.pedirCotizaciones(U, s.id, 'normal');
const tiposService = dbf.T.envios.filter(e => e.caso_id === s.id).map(e => dbf.T.talleres.find(t => t.id === e.taller_id).tipo);
assert.equal(tiposService.filter(t => t === 'oficial peugeot').length, 4); assert.equal(tiposService.filter(t => t === 'lubricentro').length, 4);
ok('service: pidió a 4 oficiales Peugeot + 4 lubricentros (los que hay cerca)');
const ofi = dbf.T.envios.find(e => e.caso_id === s.id && dbf.T.talleres.find(t => t.id === e.taller_id).tipo === 'oficial peugeot');
await app.cargarRespuesta(A, s.id, ofi.taller_id, 'El service sale 380 mil, te lo hacemos el martes 2');
c = await app.forzarInforme(A, s.id);
assert.equal(c.cotizaciones[0].oficial, true); assert.equal(c.cotizaciones[0].disponible, '2026-12-02'); assert.equal(c.cotizaciones[0].rubro, 'Oficial Peugeot');
ok('cotización con fecha de disponibilidad (2026-12-02) y marcada como oficial');

// 11b. Tope de pedidos por persona por día
process.env.TOPE_PEDIDOS_DIA = '3';
const extra = await app.casoService(U, auto.id);
await tiraAviso(app.pedirCotizaciones(U, extra.id, 'normal'), 'tope de pedidos por día → aviso');
c = await app.pedirCotizaciones(A, extra.id, 'normal'); assert.equal(c.estado, 'cotizando'); // el admin no tiene tope
delete process.env.TOPE_PEDIDOS_DIA;
ok('tope de pedidos por persona por día (el admin no tiene)');

// 11c. Problema que hay que diagnosticar: no se cotiza, no se contacta a nadie, se muestra la lista de talleres
const waAntesL = enviados.wa.length, mailsAntesL = enviados.mails.length;
r = await app.hablarInfi(U, auto.id, 'problema', [{ rol: 'cliente', texto: 'Hace un ruido raro en el motor' }]);
assert.equal(r.caso.cotizable, false);
const casoL = r.caso.id;
await tiraAviso(app.pedirCotizaciones(U, casoL, 'normal'), 'un caso a diagnosticar no se cotiza por mensaje');
c = await app.verTalleres(U, casoL);
assert.equal(c.lista, true); assert.equal(c.estado, 'listo'); assert.ok(c.talleres.length >= 1);
assert.ok(c.talleres.every(t => t.nombre && t.direccion != null && 'rating' in t && 'interna' in t));
assert.equal(enviados.wa.length, waAntesL); assert.ok(!enviados.mails.slice(mailsAntesL).some(m => m.to.includes('@el-taller')));
assert.ok(dbf.T.envios.filter(e => e.caso_id === casoL).every(e => e.estado === 'lista'));
const pdL = await app.panelDatos(A);
assert.equal(pdL.pedidos.find(x => x.id === casoL).enviados, 0);
ok('problema a diagnosticar: lista de ' + c.talleres.length + ' talleres con sus datos, sin contactar a ninguno');
c = await app.elegirTaller(U, casoL, c.talleres[0].placeId);
assert.equal(c.estado, 'elegido'); assert.equal(c.elegido.nombre, dbf.T.talleres.find(t => t.id === c.elegido.placeId).nombre);
assert.equal(enviados.wa.length, waAntesL);
{ // Eligió y todavía no fue: queda para calificar después (pendiente en el inicio). Si al final no va, el pedido se cierra sin calificar a nadie
  const act = (await app.inicio(U)).activos.find(x => x.id === casoL);
  assert.equal(act.grupo, 'calificar', 'elegido sin calificar: queda entre los activos, para calificar después');
  const tallerL = c.elegido.placeId, m0 = enviados.mails.length;
  let cn = await app.cortarCaso(U, casoL);
  assert.equal(cn.estado, 'cerrado'); assert.ok(!cn.elegido, 'ese taller ya no figura como elegido');
  assert.equal(dbf.T.casos.find(x => x.id === casoL).taller_elegido, null);
  assert.ok(!(await app.inicio(U)).activos.some(x => x.id === casoL), 'sale de los pendientes');
  assert.ok(enviados.mails.slice(m0).some(m => /no fue al taller que había elegido/.test(m.subject)), 'aviso al administrador');
  assert.equal(enviados.wa.length, waAntesL, 'no se le escribe a ningún taller');
  await tiraAviso(app.calificar(U, casoL, 5, 'x'), 'pedido cerrado: ya no se puede calificar');
  await tiraAviso(app.cortarCaso(U, casoL), 'no se cierra dos veces');
  // para seguir con las pruebas: vuelve a quedar elegido
  Object.assign(dbf.T.casos.find(x => x.id === casoL), { estado: 'listo' });
  c = await app.elegirTaller(U, casoL, tallerL);
  ok('eligió taller y al final no fue: se cierra el pedido y sale de los pendientes'); }
c = await app.calificar(U, casoL, 4, 'Me atendieron bien', null, 'normal', 'enplazo');
await tiraAviso(app.cortarCaso(U, casoL), 'ya calificado: no se puede cerrar como "no fui"');
assert.equal(c.calificacion, 4); assert.equal(dbf.T.casos.find(x => x.id === casoL).precio_opinion, 'normal');
ok('fue al taller de la lista y lo calificó con precio y tiempos');

// 11d. Reputación propia: con 5 reseñas aparecen precio y tiempos
const tElegido = dbf.T.casos.find(x => x.id === casoL).taller_elegido;
const modelo = dbf.T.casos.find(x => x.id === casoL);
['barato', 'normal', 'normal', 'caro'].forEach((pr, k) => dbf.T.casos.push({ ...modelo, id: 'resena' + k, calificacion: 5 - (k % 2), precio_opinion: pr, tiempo_opinion: k === 3 ? 'tardo' : 'enplazo', fecha_resena: new Date().toISOString() }));
c = await app.verTalleres(U, casoL);
const rep = c.talleres.find(t => t.placeId === tElegido).interna;
assert.equal(rep.n, 5); assert.equal(rep.precio, 'normal'); assert.equal(rep.tiempo, 'cumple');
dbf.T.casos = dbf.T.casos.filter(x => !String(x.id).startsWith('resena'));
ok('reputación propia con 5 reseñas: precio "normal" y "cumple los plazos"');

// 11e. GNC: los talleres de GNC solo aparecen en el rubro gnc, nunca en mecánica
const baseT = dbf.T.talleres.find(t => t.id === tElegido);
dbf.T.talleres.push({ ...baseT, id: 'gnc1', google_id: 'g-gnc1', tipo: 'mecánica', nombre: 'GNC Flores Instalaciones', en_lista: 'si' });
dbf.T.talleres.push({ ...baseT, id: 'gnc2', google_id: 'g-gnc2', tipo: 'gnc', nombre: 'GNC Flores Instalaciones', en_lista: 'si' });
const lGnc = await app.verTalleres(U, casoL);
assert.ok(!lGnc.talleres.some(t => /GNC/.test(t.nombre)), 'un taller solo de GNC no entra en la lista de mecánica');
dbf.T.talleres = dbf.T.talleres.filter(t => !String(t.id).startsWith('gnc'));
ok('GNC aparte: los talleres solo de GNC no aparecen en otros rubros');

// 11f. Recordatorio para calificar: a los 3 días, una vez; a los 10, otra; después no más
const cRec = dbf.T.casos.find(x => x.id === casoL);
Object.assign(cRec, { calificacion: null, estado: 'elegido', elegido_en: new Date(Date.now() - 4 * 864e5).toISOString(), recordatorios: 0 });
let m0 = enviados.mails.length;
await app.avisos();
const recs = enviados.mails.slice(m0).filter(m => /\?caso=/.test(m.text || ''));
assert.equal(recs.length, 1); assert.ok(/calific/i.test(recs[0].text));
await app.avisos(); assert.equal(enviados.mails.slice(m0).filter(m => /\?caso=/.test(m.text || '')).length, 1);
cRec.elegido_en = new Date(Date.now() - 11 * 864e5).toISOString();
await app.avisos(); assert.equal(enviados.mails.slice(m0).filter(m => /\?caso=/.test(m.text || '')).length, 2);
await app.avisos(); assert.equal(enviados.mails.slice(m0).filter(m => /\?caso=/.test(m.text || '')).length, 2);
Object.assign(cRec, { calificacion: 4, estado: 'elegido' });
ok('recordatorio para calificar: a los 3 y a los 10 días, y nunca más');

// 12a. Reclutar con invitaciones apagadas (por defecto): arma la base pero no le escribe a ningún taller
const copiaBase = JSON.parse(JSON.stringify(dbf.T));
let mailsAntes = enviados.mails.length;
await app.reclutar();
let nuevosMails = enviados.mails.slice(mailsAntes);
assert.ok(!nuevosMails.some(m => m.subject && m.subject.startsWith('Clientes para')), 'no invita con el interruptor apagado');
ok('invitaciones apagadas: no le escribe a ningún taller');
delete process.env.INVITAR_TALLERES; mailsAntes = enviados.mails.length;
await app.resumenTalleresNuevos(new Date(0).toISOString(), 0);
const resumen = enviados.mails.slice(mailsAntes).find(m => m.subject && m.subject.startsWith('Talleres nuevos'));
assert.ok(resumen && resumen.to.includes(A) && resumen.html.includes('El Rulo') && resumen.html.includes('apagadas'), 'resumen al admin');
mailsAntes = enviados.mails.length; await app.resumenTalleresNuevos(new Date(Date.now() + 864e5).toISOString(), 0);
assert.equal(enviados.mails.length, mailsAntes); ok('resumen de talleres nuevos al admin (y nada si no hay nuevos)');
for (const k of Object.keys(dbf.T)) dbf.T[k] = copiaBase[k];

// 12b. Con INVITAR_TALLERES=si: busca mail en la web y manda invitación con link firmado
process.env.INVITAR_TALLERES = 'si';
mailsAntes = enviados.mails.length;
await app.reclutar();
const inv = enviados.mails.slice(mailsAntes).find(m => m.subject && m.subject.startsWith('Clientes para'));
assert.ok(inv, 'mandó invitación');
 assert.equal(inv.to[0], 'ventas@elrulo.com.ar');
ok('invitación por mail a ventas@elrulo.com.ar (sacado de su web)');
const link = inv.html.match(/href="([^"]+taller\.html[^"]+)"/)[1].replace(/&amp;/g, '&');
const u = new URL(link), tid = u.searchParams.get('id'), tok = u.searchParams.get('t');
await tiraAviso(app.datosTaller(tid, 'falso'), 'link de taller falsificado → rechazado');
assert.equal((await app.datosTaller(tid, tok)).nombre, 'Gomería El Rulo');
await app.altaTaller(tid, tok, { nombre: 'Rulo', whatsapp: '11 5555 0001' });
assert.equal(dbf.T.talleres.find(t => t.id === tid).en_lista, 'si'); ok('el taller se anotó solo con el link: queda "en la lista"');

// 13. Avisos diarios: 15 días sin cargar km
dbf.T.autos[0].fecha_ultima = new Date(Date.now() - 15.2 * 864e5).toISOString();
const n = await app.avisos(); assert.equal(n, 1);
assert.ok(enviados.mails.some(m => m.subject.startsWith('Actualizá los kilómetros') && m.to.includes(OTRO))); ok('aviso de 15 días a los dos dueños del auto');
// Pasados los 2 primeros meses del auto, se pregunta cada 2 meses (no cada 15 días)
{ const a0 = dbf.T.autos[0], guard = { p: a0.fecha_primera, u: a0.fecha_ultima, s: a0.aviso_service, m: a0.aviso_mant }, hace = d => new Date(Date.now() - d * 864e5).toISOString();
  const kmMails = () => enviados.mails.filter(m => m.subject.startsWith('Actualizá los kilómetros')).length;
  a0.fecha_primera = hace(100); let k0 = kmMails();
  for (const d of [15.2, 30.2, 45.2]) { a0.fecha_ultima = hace(d); await app.avisos(); }
  assert.equal(kmMails(), k0, 'auto de más de 2 meses: a los 15, 30 y 45 días sin cargar no se manda nada');
  assert.equal((await app.inicio(U)).autos[0].pedirLectura, false, 'ni se le muestra el aviso en el inicio');
  a0.fecha_ultima = hace(60.2); await app.avisos();
  assert.ok(kmMails() > k0, 'a los 60 días sí'); assert.equal((await app.inicio(U)).autos[0].pedirLectura, true);
  Object.assign(a0, { fecha_primera: guard.p, fecha_ultima: guard.u, aviso_service: guard.s, aviso_mant: guard.m }); ok('km: cada 15 días los primeros 2 meses, después cada 2 meses'); }

// 13b. Aviso de service: sale una sola vez, aunque el cliente haya cargado km hace poco (antes se salteaba)
Object.assign(dbf.T.autos[0], { km_ultima: 139800, fecha_ultima: new Date(Date.now() - 864e5).toISOString() });
const mailsSv = enviados.mails.length;
assert.equal(await app.avisos(), 1);
const sv = enviados.mails.slice(mailsSv).find(m => m.subject.startsWith('Se acerca el service'));
assert.ok(sv && sv.to.includes(OTRO) && sv.to.includes(U));
assert.equal(await app.avisos(), 0); assert.equal(enviados.mails.length, mailsSv + 1);
ok('aviso de service: sale una sola vez, también si faltan menos de 15 días');

// 14. Contacto y tope de IA
await app.enviarContacto(U, 'Reclamo', 'No me llegó el informe');
assert.ok(enviados.mails.some(m => m.reply_to === U)); ok('Contactanos: mail a admins con respuesta directa al cliente');
for (let i = 0; i < 45; i++) dbf.T.uso_ia.push({ email: 'abusador@x.com', fecha: new Date().toISOString() });
await app.agregarAuto('abusador@x.com', { marca: 'Fiat', modelo: 'Uno', anio: '2010', patente: 'ABC123', km: 1000, direccion: 'x' });
const aid = dbf.T.auto_usuarios.find(x => x.email === 'abusador@x.com').auto_id;
await tiraAviso(app.leerTablero('abusador@x.com', aid, 'AAAA'), 'tope diario de IA por persona');

// 15. Panel de administrador completo y avisos de movimientos
const pd = await app.panelDatos(A); if (process.env.VOLCAR) { const fs = await import('node:fs'); fs.writeFileSync(process.env.VOLCAR, JSON.stringify({ x: pd, a: await app.panelAdmin(A) })); }
assert.ok(pd.numeros.usuarios >= 2 && pd.numeros.autos >= 1 && pd.talleres.length > 0 && pd.pedidos.length > 0 && pd.actividad.length > 0);
assert.ok(pd.pedidos.some(p => p.elegido && p.calificacion), 'pedido con taller elegido y calificación');
assert.ok(pd.talleres.some(t => t.califN > 0 && t.opiniones.length), 'taller con calificación nuestra');
assert.equal(pd.contactos.length, 1);
await tiraAviso(app.panelDatos(U), 'cliente no ve el panel completo');
ok('panel completo: ' + pd.numeros.usuarios + ' usuarios, ' + pd.pedidos.length + ' pedidos, ' + pd.talleres.length + ' talleres, ' + pd.actividad.length + ' movimientos');
const avisos = enviados.mails.filter(m => m.to.includes(A)).map(m => m.subject);
for (const x of ['Auto nuevo', 'Consulta a Fini', 'Calificación ★']) assert.ok(avisos.some(a => a.startsWith(x)), 'aviso: ' + x);
ok('avisos al admin: auto nuevo, consulta a Fini y calificación');

// 16. Aviso de errores al admin (con freno para no repetir)
const mErr = enviados.mails.length;
await app.avisarError('prueba', new Error('algo se rompió'));
await app.avisarError('prueba', new Error('algo se rompió'));
const errs = enviados.mails.slice(mErr).filter(m => m.subject.startsWith('⚠️'));
assert.equal(errs.length, 1); assert.ok(errs[0].to.includes(A) && errs[0].text.includes('algo se rompió'));
ok('error del servidor: llega un mail al admin, y no se repite en 30 minutos');

// 17. Mantenimiento (service, distribución, cubiertas), patente y bitácora
await tiraAviso(app.agregarAuto(U, { marca: 'Toyota', modelo: 'Etios', anio: '2020', km: 60000, direccion: 'x', patente: 'XX' }), 'patente inválida → aviso');
await tiraAviso(app.agregarAuto(U, { marca: 'Toyota', modelo: 'Etios', anio: '20', km: 60000, direccion: 'x', patente: 'AC456DE' }), 'año inválido → aviso');
d = await app.agregarAuto(U, { marca: 'Toyota', modelo: 'Etios', anio: '2020', km: 60000, patente: 'ac 456 de', direccion: 'Av. Maipú 500, Olivos' });
const et = d.autos.find(x => x.modelo === 'Etios');
assert.equal(et.patente, 'AC456DE'); assert.equal(d.autoNuevo, et.id); assert.equal(et.preguntar, true);
ok('auto con patente (normalizada) y año; la app sabe que hay que hacerle las preguntas');
assert.equal((await app.preguntasAuto(U, et.id)).distribucion, 'correa');
const mesesAtras = n => { const x = new Date(); x.setUTCMonth(x.getUTCMonth() - n); return x.toISOString().slice(0, 7); };
await tiraAviso(app.guardarMantenimientos(U, et.id, { items: { service: { fecha: mesesAtras(2), km: 99999 } } }), 'km del service mayor al actual → aviso');
d = await app.guardarMantenimientos(U, et.id, { distribucion: 'correa', items: { service: { fecha: mesesAtras(8), km: 51000 }, distribucion: { nose: true }, cubiertas: { fecha: mesesAtras(1), km: 59000 } } });
let e2 = d.autos.find(x => x.id === et.id);
assert.equal(e2.preguntar, false); assert.equal(e2.mant.service.proximoKm, 61000); assert.equal(e2.mant.service.estado, 'pronto');
assert.equal(e2.proximoService, 61000); assert.equal(e2.mostrarService, true);
assert.equal(e2.mant.distribucion.estado, 'nose'); assert.equal(e2.mant.cubiertas.estado, 'ok');
assert.deepEqual(e2.recs.map(r => r.tipo + ':' + r.nivel).sort(), ['distribucion:ya', 'service:pronto']);
ok('contadores: service pronto (51.000 + 10.000), distribución "no sé" con 60.000 km → recomendación fuerte, cubiertas al día');

// Service hecho con la app: se anota solo y el contador arranca de nuevo
const svc = await app.casoService(U, et.id);
let cs = await app.verCaso(U, svc.id);
assert.equal(cs.titulo, 'Service de los 61.000 km'); assert.equal(cs.pedido, 'hacer el service de los 61.000 km'); assert.equal(cs.mantenimiento, 'service'); assert.equal(cs.sinPatente, false);
// Con el pedido de service en marcha, ya no se le recomienda "pedí presupuestos" para el service (la distribución sigue)
{ const recsDe = async () => (await app.inicio(U)).autos.find(a => a.id === et.id).recs.map(r => r.tipo).sort();
  const filaSvc = dbf.T.casos.find(x => x.id === svc.id), estadoAntes = filaSvc.estado;
  filaSvc.estado = 'cotizando';
  assert.deepEqual(await recsDe(), ['distribucion'], 'pedido en marcha: se va el aviso del service');
  filaSvc.estado = 'cerrado';
  assert.deepEqual(await recsDe(), ['distribucion', 'service'], 'si el pedido se cerró sin hacerse, el aviso vuelve');
  filaSvc.estado = estadoAntes; ok('el aviso de mantenimiento desaparece mientras hay un pedido en marcha'); }
const tallerId = dbf.T.talleres[0].id;
Object.assign(dbf.T.casos.find(x => x.id === svc.id), { estado: 'elegido', taller_elegido: tallerId });
await tiraAviso(app.calificar(U, svc.id, 5, 'Bien', null, 'normal', 'enplazo', true, 90000), 'km del service muy por encima del último → aviso');
await app.calificar(U, svc.id, 5, 'Muy bien', null, 'normal', 'enplazo', true, 60000);
await app.calificar(U, svc.id, 5, 'Muy bien', null, 'normal', 'enplazo', true, 60000);   // dos veces: no duplica
const filasSvc = dbf.T.mantenimientos.filter(x => x.caso_id === svc.id);
assert.equal(filasSvc.length, 1); assert.equal(filasSvc[0].tipo, 'service'); assert.equal(filasSvc[0].km, 60000); assert.equal(filasSvc[0].fuente, 'app');
e2 = (await app.inicio(U)).autos.find(x => x.id === et.id);
assert.equal(e2.mant.service.proximoKm, 70000); assert.equal(e2.mant.service.estado, 'ok'); assert.equal(e2.proximoService, 70000);
ok('calificar un service: queda en la bitácora y el próximo es a los 70.000 km o al año');
// Si no lo hizo, no se anota
const svc2 = await app.casoService(U, et.id);
Object.assign(dbf.T.casos.find(x => x.id === svc2.id), { estado: 'elegido', taller_elegido: tallerId });
await app.calificar(U, svc2.id, 4, '', null, '', '', false, '');
assert.equal(dbf.T.mantenimientos.filter(x => x.caso_id === svc2.id).length, 0); ok('si todavía no lo hizo, no se reinicia nada');

// Bitácora
await tiraAviso(app.agregarBitacora(U, et.id, { tipo: 'otro', nota: '' }), 'anotación vacía → aviso');
let bit = await app.agregarBitacora(U, et.id, { tipo: 'otro', nota: 'Cambié las pastillas de freno', fecha: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), km: 59000 });
const nota = bit.find(x => x.nota === 'Cambié las pastillas de freno');
assert.ok(nota && nota.borrable && nota.km === 59000);
assert.ok(bit.some(x => x.kind === 'mant' && x.casoId === svc.id), 'el service hecho aparece en la bitácora');
assert.ok(!bit.some(x => x.kind === 'caso' && x.id === svc.id), 'sin repetir el pedido');
const filaApp = dbf.T.mantenimientos.find(x => x.fuente === 'app');
await tiraAviso(app.borrarBitacora(U, filaApp.id), 'lo anotado por la app no se borra');
await tiraAviso(app.borrarBitacora('otro@x.com', nota.mid), 'nadie borra la bitácora de otro auto');
bit = await app.borrarBitacora(U, nota.mid); assert.ok(!bit.some(x => x.nota === 'Cambié las pastillas de freno'));
ok('bitácora: se anota a mano, se borra lo propio, el service aparece una sola vez');

// Aviso de distribución (una sola vez) para autos con correa
dbf.T.mantenimientos = dbf.T.mantenimientos.filter(x => x.tipo !== 'distribucion');
dbf.T.mantenimientos.push({ id: 'dist1', auto_id: et.id, tipo: 'distribucion', fecha: '2019-01-01', km: 5000, nota: '', fuente: 'pregunta' });
e2 = (await app.inicio(U)).autos.find(x => x.id === et.id); assert.equal(e2.mant.distribucion.estado, 'vencido');
assert.ok(e2.recs.some(r => r.tipo === 'distribucion' && r.nivel === 'ya'));
const mD = enviados.mails.length;
await app.avisos(); await app.avisos();
assert.equal(enviados.mails.slice(mD).filter(m => /distribución/.test(m.subject)).length, 1);
ok('distribución vencida: recomendación fuerte y un solo mail de aviso');

// Patente en autos viejos: se pide al pedir cotizaciones y viaja en el mensaje
const dist = await app.casoService(U, et.id, 'distribucion');
const cd = await app.verCaso(U, dist.id);
assert.equal(cd.titulo, 'Cambio de distribución'); assert.equal(cd.mantenimiento, 'distribucion');
dbf.T.autos.find(x => x.id === et.id).patente = '';
assert.equal((await app.verCaso(U, dist.id)).sinPatente, true);
await tiraAviso(app.pedirCotizaciones(A, dist.id, 'XX'), 'patente inválida al pedir → aviso');
const waAntesP = enviados.wa.length;
await app.pedirCotizaciones(A, dist.id, 'ac456de');
assert.equal(dbf.T.autos.find(x => x.id === et.id).patente, 'AC456DE');
assert.ok(enviados.wa.slice(waAntesP).length > 0 && enviados.wa.slice(waAntesP).every(w => w.text.body.includes('patente AC456DE') && w.text.body.includes('cambiar el kit de distribución')));
ok('patente pedida al cotizar un auto viejo y enviada a los talleres');

// 18. "No sé": service ahora, distribución según km, cubiertas a la gomería; revisión; bitácora por auto
d = await app.agregarAuto(U, { marca: 'Fiat', modelo: 'Cronos', anio: String(new Date().getFullYear() - 8), km: 30400, patente: 'AF111BB', direccion: 'Av. Maipú 900, Olivos' });
const cr = d.autos.find(x => x.modelo === 'Cronos');
await app.guardarMantenimientos(U, cr.id, { distribucion: 'correa', items: { service: { nose: true }, distribucion: { nose: true }, cubiertas: { nose: true } } });
let c3 = (await app.inicio(U)).autos.find(x => x.id === cr.id);
assert.equal(c3.proximoService, 30000, 'service "no sé": se cotiza con el km de hoy (al millar)');
assert.equal(c3.mostrarService, true);
const rr = Object.fromEntries(c3.recs.map(r => [r.tipo, r]));
assert.equal(rr.service.nivel, 'pronto'); assert.ok(/ahora/.test(rr.service.texto));
assert.equal(rr.distribucion.nivel, 'suave', 'menos de 60.000 km: suave');
assert.ok(/por los años/.test(rr.distribucion.texto), 'pocos km pero más de 5 años: se le explica que también vence por tiempo');
{ // Auto nuevo con correa (año pasado, 15.000 km): sigue con la de fábrica. No se le pregunta ni se lo manda a revisar
  const anioN = new Date().getFullYear() - 1;
  d = await app.agregarAuto(U, { marca: 'Fiat', modelo: 'Argo', anio: String(anioN), km: 15000 });
  const nv = d.autos.find(x => x.modelo === 'Argo');
  dbf.T.autos.find(x => x.id === nv.id).distribucion = 'correa';
  let n1 = (await app.inicio(U)).autos.find(x => x.id === nv.id);
  assert.equal(n1.mant.distribucion.estado, 'ok', 'sin ningún dato cargado ya está al día');
  assert.equal(n1.mant.distribucion.original, true); assert.equal(n1.mant.distribucion.proximoKm, 60000);
  assert.equal(n1.mant.distribucion.cambioAnio, anioN + 5); assert.equal(n1.mant.distribucion.ultimaFecha, null);
  assert.ok(!n1.recs.some(r => r.tipo === 'distribucion'), 'no se le recomienda nada de la correa');
  await app.guardarMantenimientos(U, nv.id, { distribucion: 'correa', items: { distribucion: { nose: true } } });
  n1 = (await app.inicio(U)).autos.find(x => x.id === nv.id);
  assert.equal(n1.mant.distribucion.estado, 'ok', 'aunque conteste "no sé": es la de fábrica'); assert.ok(!n1.recs.some(r => r.tipo === 'distribucion'));
  // Cuando se acerca a los 60.000 km, avisa; si anotó un cambio, manda lo anotado
  const fa = dbf.T.autos.find(x => x.id === nv.id), kmAntes = fa.km_ultima;
  fa.km_ultima = 58000; n1 = (await app.inicio(U)).autos.find(x => x.id === nv.id);
  assert.equal(n1.mant.distribucion.estado, 'pronto'); assert.ok(n1.recs.some(r => r.tipo === 'distribucion' && r.nivel === 'pronto' && /de fábrica/.test(r.texto)));
  fa.km_ultima = 61000; n1 = (await app.inicio(U)).autos.find(x => x.id === nv.id);
  assert.equal(n1.mant.distribucion.estado, 'nose', 'pasó los 60.000 sin dato: ya no se da por original'); assert.ok(n1.recs.some(r => r.tipo === 'distribucion' && r.nivel === 'ya'));
  fa.km_ultima = kmAntes;
  await app.archivarAuto(U, nv.id, 'vendido').catch(() => {});
  ok('correa de fábrica: a un auto nuevo no se le pregunta ni se lo manda a revisar');
}
assert.equal(rr.cubiertas.accion, 'revisar'); assert.ok(/gomería/.test(rr.cubiertas.texto));
assert.equal((await app.casoService(U, cr.id)).id && (await app.verCaso(U, (await app.casoService(U, cr.id)).id)).titulo, 'Service de los 30.000 km');
ok('"no sé": service con el km de hoy, distribución suave con pocos km, cubiertas → gomería');

const gom = await app.casoGomerias(U, cr.id);
const cg = await app.verCaso(U, gom.id);
assert.equal(cg.lista, true); assert.equal(cg.estado, 'listo'); assert.ok(cg.talleres.length > 0 && cg.talleres.every(t => /gomer|neum|cubiert/i.test(t.nombre)));
ok('gomerías cerca para revisar las cubiertas (lista, sin contactar)');

await tiraAviso(app.cargarRevision(U, cr.id, 'cubiertas', {}), 'revisión sin dato → aviso');
await tiraAviso(app.cargarRevision(U, cr.id, 'service', { proximoKm: 40000 }), 'solo cubiertas → aviso');
d = await app.cargarRevision(U, cr.id, 'cubiertas', { proximoKm: 31000, cuales: 'delanteras', detalle: 'la derecha más gastada' });
{ const ar = d.autos.find(a => a.id === cr.id);
  assert.equal(ar.mant.cubiertas.cuales, 'los 2 neumáticos de adelante', 'queda guardado cuáles hay que cambiar');
  assert.ok(dbf.T.mantenimientos.some(m => m.auto_id === cr.id && m.nota === 'Revisión: cambiar los 2 neumáticos de adelante (la derecha más gastada)')); }
c3 = d.autos.find(x => x.id === cr.id);
assert.equal(c3.mant.cubiertas.revision, true); assert.equal(c3.mant.cubiertas.proximoKm, 31000); assert.equal(c3.mant.cubiertas.estado, 'pronto');
assert.ok(c3.recs.some(r => r.tipo === 'cubiertas' && r.nivel === 'pronto'));
await new Promise(r => setTimeout(r, 15));
d = await app.cargarRevision(U, cr.id, 'cubiertas', { proximoKm: 60000, proximaFecha: '2030-01' });
c3 = d.autos.find(x => x.id === cr.id); assert.equal(c3.mant.cubiertas.estado, 'ok'); assert.equal(c3.mant.cubiertas.proximoKm, 60000);
ok('revisión de la gomería: lo que dijeron manda para el aviso de cubiertas');

// Bitácora por auto, con taller y comprobante
let b1 = await app.historial(U, cr.id);
assert.ok(b1.length > 0 && b1.every(x => x.auto === 'Fiat Cronos'), 'solo ese auto');
await tiraAviso(app.historial('otro@x.com', cr.id), 'no se ve la bitácora de un auto ajeno');
b1 = await app.agregarBitacora(U, cr.id, { tipo: 'otro', nota: 'Cambié batería', km: 30000, taller: 'Batería Express', foto: Buffer.from('foto-de-prueba').toString('base64') });
const eb = b1.find(x => x.nota === 'Cambié batería');
assert.equal(eb.taller, 'Batería Express'); assert.equal(eb.comprobante, true); assert.ok(b1.every(x => x.auto === 'Fiat Cronos'));
ok('bitácora de un solo auto, con taller y comprobante opcional');
await tiraAviso(app.verComprobante('otro@x.com', eb.mid), 'comprobante privado: solo el dueño');
b1 = await app.agregarBitacora(U, cr.id, { tipo: 'otro', nota: 'Lavado' });
assert.equal(b1.find(x => x.nota === 'Lavado').comprobante, false); ok('comprobante opcional');

// WhatsApp natural: Fini deja el resumen en primera persona
const dr = await app.hablarInfi(U, cr.id, 'problema', [{ rol: 'cliente', texto: 'Tengo un ruido raro al frenar' }]);
const cr2 = await app.verCaso(U, dr.caso.id);
assert.ok(cr2.resumenCliente && /\bmi\b|\bme\b|\bel auto\b/i.test(cr2.resumenCliente), 'resumen en primera persona');
ok('el problema queda resumido en primera persona para el mensaje del cliente al taller');

// Panel: rubro y contacto a mano
const AD = 'admin@autoinfinity.com.ar', tx = dbf.T.talleres[0];
await app.editarContactoTaller(AD, tx.id, { email: 'Taller@Mail.com', telefono: '4799-1111', whatsapp: '11 5555 6666' });
assert.equal(dbf.T.talleres.find(t => t.id === tx.id).email, 'taller@mail.com'); assert.equal(dbf.T.talleres.find(t => t.id === tx.id).whatsapp, '11 5555 6666');
await tiraAviso(app.editarContactoTaller(AD, tx.id, { email: 'malmail' }), 'mail inválido rechazado');
await tiraAviso(app.cambiarRubroTaller(AD, tx.id, 'inventado'), 'rubro inválido rechazado');
await app.cambiarRubroTaller(AD, tx.id, 'casa de repuestos');
assert.equal(dbf.T.talleres.find(t => t.id === tx.id).tipo, 'casa de repuestos'); ok('contacto y rubro "casa de repuestos" cargados a mano desde el panel');
await assert.rejects(app.cambiarRubroTaller(U, tx.id, 'mecánica'));

// Bitácora: cada usuario ve solo lo de sus autos
const V1 = 'vecino1@gmail.com', V2 = 'vecino2@gmail.com';
const av1 = await app.agregarAuto(V1, { marca: 'Fiat', modelo: 'Cronos', patente: 'AA111AA', anio: 2021, km: 20000, direccion: 'Libertador 1500, Olivos' });
const av2 = await app.agregarAuto(V2, { marca: 'Ford', modelo: 'Ka', patente: 'BB222BB', anio: 2018, km: 60000, direccion: 'Libertador 1500, Olivos' });
const id1 = (av1.autos || [])[0].id;
await app.agregarBitacora(V1, id1, { tipo: 'otro', nota: 'nota privada del vecino 1', fecha: '2026-11-01', km: 20000 });
const h2 = await app.historial(V2), h1 = await app.historial(V1);
assert.ok(h1.some(f => f.nota === 'nota privada del vecino 1') && h1.every(f => !/Ka\b/.test(f.auto)), 'vecino 1 ve lo suyo');
assert.ok(h2.every(f => f.nota !== 'nota privada del vecino 1' && !/Cronos/.test(f.auto)), 'vecino 2 no ve lo del 1');
await assert.rejects(app.historial(V2, id1)); await assert.rejects(app.agregarBitacora(V2, id1, { tipo: 'otro', nota: 'x', fecha: '2026-11-02', km: 1 }));
assert.deepEqual((await app.inicio(V2)).autos.map(a => a.modelo), ['Ka']); ok('bitácora y autos: cada usuario ve solo los suyos (aunque vivan en la misma dirección)');

// Vencimientos: VTV (auto) y licencia (persona), aviso a los 30 y a los 7 días, una sola vez cada uno
const dEn = n => new Date(Date.now() + n * 864e5 - 3 * 3600e3).toISOString().slice(0, 10);
const dv = await app.inicio(V1); const idV = dv.autos[0].id;
await tiraAviso(app.guardarVencimiento(V1, { tipo: 'vtv', autoId: idV, fecha: '31/12/2026' }), 'fecha mal escrita rechazada');
await assert.rejects(app.guardarVencimiento(V2, { tipo: 'vtv', autoId: idV, fecha: dEn(20) }));
let dv2 = await app.guardarVencimiento(V1, { tipo: 'vtv', autoId: idV, fecha: dEn(20) });
assert.equal(dv2.autos[0].vtvDias, 20);
dv2 = await app.guardarVencimiento(V1, { tipo: 'licencia', fecha: dEn(5) }); assert.equal(dv2.perfil.licenciaDias, 5);
let mv = enviados.mails.length; await app.avisos();
const nuevos = enviados.mails.slice(mv).filter(m => /VTV|licencia/.test(m.subject));
assert.equal(nuevos.length, 2, 'un aviso de VTV y uno de licencia'); await app.avisos();
const mVtv = nuevos.find(m => /VTV/.test(m.subject));
assert.ok(/suvtv\.com\.ar\/turnos/.test(mVtv.text) && /vtv\.gba\.gob\.ar/.test(mVtv.text), 'sin radicación cargada, el mail lleva los dos links de turno');
assert.equal(enviados.mails.slice(mv).filter(m => /VTV|licencia/.test(m.subject)).length, 2, 'no se repiten');
// Con el auto radicado en Provincia, el aviso de los 7 días lleva solo el link de Provincia
await app.guardarRadicacion(V1, { autoId: idV, radicacion: 'provincia' });
await app.guardarVencimiento(V1, { tipo: 'vtv', autoId: idV, fecha: dEn(5) }); let mv7 = enviados.mails.length; await app.avisos();
const m7 = enviados.mails.slice(mv7).find(m => /VTV/.test(m.subject));
assert.ok(m7 && /vtv\.gba\.gob\.ar/.test(m7.text) && !/suvtv\.com\.ar/.test(m7.text), 'radicado en Provincia: link de turno de Provincia');
await app.guardarRadicacion(V1, { autoId: idV, radicacion: '' });
dv2 = await app.guardarVencimiento(V1, { tipo: 'vtv', autoId: idV, fecha: '' }); assert.equal(dv2.autos[0].vtvVence, '');
ok('vencimientos: VTV y licencia se guardan, avisan una vez (30 y 7 días) y se pueden borrar');

// Seguro: vigencia con aviso a 7 días, patente (radicación) y pedir precio al productor
const seg = await app.inicio(V1); const idS = seg.autos[0].id;
let svg = await app.guardarVencimiento(V1, { tipo: 'seguro', autoId: idS, fecha: dEn(20) }); assert.equal(svg.autos[0].seguroDias, 20);
mv = enviados.mails.length; await app.avisos(); assert.equal(enviados.mails.slice(mv).filter(m => /seguro de tu/.test(m.subject)).length, 0, 'a 20 días no avisa');
await app.guardarVencimiento(V1, { tipo: 'seguro', autoId: idS, fecha: dEn(6) });
await app.avisos(); await app.avisos();
assert.equal(enviados.mails.slice(mv).filter(m => /seguro de tu/.test(m.subject)).length, 1, 'avisa una sola vez a 7 días');
svg = await app.guardarRadicacion(V1, { autoId: idS, radicacion: 'capital' }); assert.equal(svg.autos[0].radicacion, 'capital');
await assert.rejects(app.guardarRadicacion(V2, { autoId: idS, radicacion: 'provincia' }));
process.env.SEGURO_BROKER_EMAIL = 'broker@seguros.com';
await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', aceptado: false }), 'sin permiso no se manda');
await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura', aceptado: true }), 'titular sin apellido no se manda');
await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', cp: '1636', aceptado: true }), 'sin ciudad no se manda');
await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', ciudad: 'Olivos', cp: 'abc', aceptado: true }), 'código postal inválido no se manda');
mv = enviados.mails.length;
await app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', nacimiento: '1985-04-12', ciudad: 'Olivos', cp: '1636', aceptado: true });
const mb = enviados.mails.slice(mv).find(m => [].concat(m.to).includes('broker@seguros.com'));
assert.ok(mb && /Olivos/.test(mb.text) && /Código postal: 1636/.test(mb.text) && /AA111AA/.test(mb.text) && /todas las coberturas/.test(mb.text) && /Laura Perez/.test(mb.text), 'el productor recibe titular, auto y patente');
assert.ok(!/vecino1@gmail\.com|11 5555/.test(mb.text), 'el primer mail NO lleva el contacto del cliente');
assert.ok(enviados.mails.slice(mv).some(m => [].concat(m.to).includes(V1)), 'el cliente recibe confirmación');
await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', ciudad: 'Olivos', cp: '1636', aceptado: true }), 'no se repite mientras espera');
await assert.rejects(app.pedirCotizacionSeguro(V2, { autoId: idS, titular: 'Pepe Gomez', ciudad: 'Olivos', cp: '1636', aceptado: true }));
const adm = await app.panelAdmin(AD); assert.equal(adm.seguros.length, 1); const pid = adm.seguros[0].id;
await tiraAviso(app.verCotizacionSeguro(V1, pid), 'sin PDF no hay nada para ver');
await tiraAviso(app.pedirMasInfoSeguro(V1, { id: pid, telefono: '11 5555 6666', aceptado: true }), 'no se puede pedir contacto antes de la cotización');
await assert.rejects(app.subirCotizacionSeguro(V1, pid, 'JVBERi0='));
await tiraAviso(app.subirCotizacionSeguro(AD, pid, Buffer.from('no soy un pdf '.repeat(20)).toString('base64')), 'solo PDF');
// El PDF del productor: dos compañías, cada una con su suma asegurada y sus precios
const pdfSeg = pdfFalso(['Presupuesto Automotor - Productor: QUICK', 'Refacturacion: Mensual Plan de pago: 1 CUOTA Suma asegurada: $20.550.000,00',
  'TERCEROS COMPLETO PREMIUM (PREMIUM MAX) $87.346,46', 'TODO RIESGO FRANQUICIA 3% $147.613,60',
  'Refacturacion: Mensual Plan de pago: 1 CUOTA Suma asegurada: $21.147.000,00', 'TODO RIESGO FRANQUICIA 4% (DV) Sin rastreo Zurich Go $218.895,48',
  'Daños parciales por accidente con una franquicia del 3% con un minimo de 450.000. Auxilio mecanico y remolque las 24hs. Granizo sin limite.'.repeat(2)]).toString('base64');
const opsOk = [
  { compania: 'Sancor', tipo: 'terceros completo', plan: 'TERCEROS COMPLETO PREMIUM (PREMIUM MAX)', precio: 87346.46, periodo: 'mes', suma: 20550000, cubre: ['Granizo sin límite', 'Cristales'] },
  { compania: 'Sancor', tipo: 'todo riesgo', plan: 'TODO RIESGO FRANQUICIA 3%', precio: 147613.6, periodo: 'mes', franquicia: '3%, mínimo $450.000', suma: 20550000 },
  { compania: 'Zurich', tipo: 'todo riesgo', plan: 'TODO RIESGO FRANQUICIA 4% (DV)', precio: 218895.48, periodo: 'mes', franquicia: '4%', suma: 21147000 }];
// 1) La IA lee mal un precio: el control lo detecta y queda para revisar; el cliente no ve nada todavía
lecturaSeguro = { broker: 'Quick', fecha: '2026-12-17', opciones: opsOk.map((o, i) => i === 1 ? { ...o, precio: 147618.6 } : o) };
mv = enviados.mails.length;
let pa = await app.subirCotizacionSeguro(AD, pid, pdfSeg);
let sr = pa.seguros.find(x => x.id === pid);
assert.equal(sr.estado, 'revision'); assert.equal(sr.lectura.opciones.length, 3);
assert.equal(sr.lectura.control.ok, false); assert.equal(sr.lectura.control.verificadas, 2);
assert.ok(sr.lectura.opciones[1].v === false && /no figura/.test(sr.lectura.opciones[1].nota), 'el precio mal leído queda marcado');
assert.equal(enviados.mails.length, mv, 'en revisión no se le avisa al cliente');
assert.equal((await app.inicio(V1)).autos[0].seguroPedido.estado, 'pedido', 'el cliente sigue viendo "pedido enviado"');
await tiraAviso(app.verCotizacionSeguro(V1, pid), 'en revisión el cliente no ve la cotización');
await tiraAviso(app.pedirMasInfoSeguro(V1, { id: pid, telefono: '11 5555 6666', aceptado: true }), 'ni puede pedir contacto');
await assert.rejects(app.publicarCotizacionSeguro(V1, pid, { opciones: opsOk })); await assert.rejects(app.releerCotizacionSeguro(V1, pid)); await assert.rejects(app.verPdfSeguroAdmin(V1, pid));
assert.ok((await app.verPdfSeguroAdmin(AD, pid)).url.includes('seguros/'), 'Hernán puede abrir el PDF para comparar');
// 2) Leer de nuevo: ahora la IA lee bien y el control da todo verificado
lecturaSeguro = { broker: 'Quick', fecha: '2026-12-17', opciones: opsOk };
pa = await app.releerCotizacionSeguro(AD, pid); sr = pa.seguros.find(x => x.id === pid);
assert.deepEqual([sr.lectura.control.ok, sr.lectura.control.verificadas, sr.lectura.control.total], [true, 3, 3]);
assert.equal(sr.estado, 'revision', 'sin SEGURO_PUBLICAR_SOLO espera a Hernán aunque esté todo verificado');
// 3) Hernán corrige un precio y publica
await tiraAviso(app.publicarCotizacionSeguro(AD, pid, { opciones: [{ compania: '', precio: 10 }] }), 'no se publica sin opciones válidas');
mv = enviados.mails.length;
pa = await app.publicarCotizacionSeguro(AD, pid, { opciones: sr.lectura.opciones.map((o, i) => i === 2 ? { ...o, precio: '218.900,00' } : o) });
assert.ok(enviados.mails.slice(mv).some(m => [].concat(m.to).includes(V1) && /cotizaciones de seguro/.test(m.subject)), 'se avisa al cliente');
assert.equal(pa.seguros.length, 0, 'sale de pendientes del panel');
await tiraAviso(app.publicarCotizacionSeguro(AD, pid, { opciones: opsOk }), 'no se publica dos veces');
const iv = await app.inicio(V1); assert.equal(iv.autos[0].seguroPedido.estado, 'cotizado');
const vc = await app.verCotizacionSeguro(V1, pid); await assert.rejects(app.verCotizacionSeguro(V2, pid));
assert.equal(vc.url, undefined, 'con el comparador el cliente NO recibe el PDF'); assert.equal(vc.opciones.length, 3);
assert.equal(vc.opciones[2].precio, 218900, 'vale el precio corregido por Hernán'); assert.equal(vc.opciones[0].v, undefined, 'las marcas del control no van al cliente');
assert.equal(vc.opciones[1].franquicia, '3%, mínimo $450.000');
await tiraAviso(app.pedirMasInfoSeguro(V1, { id: pid, telefono: '12', aceptado: true }), 'teléfono obligatorio');
await tiraAviso(app.pedirMasInfoSeguro(V1, { id: pid, telefono: '11 5555 6666', opcion: 9, aceptado: true }), 'opción inexistente');
mv = enviados.mails.length;
await app.pedirMasInfoSeguro(V1, { id: pid, telefono: '11 5555 6666', opcion: 1, aceptado: true });
const mc = enviados.mails.slice(mv).find(m => [].concat(m.to).includes('broker@seguros.com'));
assert.ok(mc && /de parte de Autoinfinity/.test(mc.text) && /11 5555 6666/.test(mc.text) && /comisión/.test(mc.text) && mc.reply_to === V1, 'ahora sí el productor recibe el contacto, de parte de Autoinfinity, y puede responderle al cliente');
assert.ok(/Le interesa: Sancor · TODO RIESGO FRANQUICIA 3% · \$147\.614 por mes/.test(mc.text), 'el productor sabe qué opción eligió');
assert.equal((await app.verCotizacionSeguro(V1, pid)).elegida, 1);
await tiraAviso(app.pedirMasInfoSeguro(V1, { id: pid, telefono: '11 5555 6666', aceptado: true }), 'no se manda dos veces');
ok('seguro: la IA lee el PDF, el control marca el precio mal leído, Hernán corrige y publica, el cliente compara sin ver el PDF');

await tiraAviso(app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', ciudad: 'Olivos', cp: '1636', aceptado: true }), 'un cliente no puede pedir de nuevo dentro de los 30 días');
{ dbf.T.seguro_pedidos.forEach(x => { x.cotizado_en = '2026-01-01T00:00:00Z'; }); const m0 = enviados.mails.length;
  await app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', ciudad: 'Olivos', cp: '1636', aceptado: true, prueba: true });
  assert.ok(enviados.mails.slice(m0).some(m => [].concat(m.to).includes('broker@seguros.com')), 'un cliente no puede marcar "prueba": su pedido va al productor');
  dbf.T.seguro_pedidos.pop(); dbf.T.seguro_pedidos.forEach(x => { if (x.auto_id === idS) x.cotizado_en = new Date().toISOString(); }); }
// El administrador sí puede repetir el pedido aunque tenga una cotización reciente (para probar)
{ const da = await app.agregarAuto(AD, { marca: 'TOYOTA', modelo: 'ETIOS', anio: '2020', patente: 'AC333DD', km: 40000, direccion: 'Av. Maipú 100, Olivos' });
  const ida = da.autos.at(-1).id, pide = () => app.pedirCotizacionSeguro(AD, { autoId: ida, titular: 'Admin Prueba', ciudad: 'Olivos', cp: '1636', aceptado: true });
  await pide(); const fa = dbf.T.seguro_pedidos.find(x => x.auto_id === ida); fa.estado = 'cotizado'; fa.cotizado_en = new Date().toISOString(); fa.pdf = 'seguros/x.pdf'; fa.creado = '2026-12-01T00:00:00Z';   // el primero es de antes (si no, los dos nacen en el mismo milisegundo)
  assert.equal((await pide()).autos.find(x => x.id === ida).seguroPedido.estado, 'pedido', 'el admin pide de nuevo sin esperar 30 días');
  await tiraAviso(pide(), 'pero no mientras hay uno esperando');
  // Pedido de prueba: al productor no le llega nada, ni el pedido ni el contacto
  dbf.T.seguro_pedidos = dbf.T.seguro_pedidos.filter(x => x.auto_id !== ida); let m0 = enviados.mails.length;
  await app.pedirCotizacionSeguro(AD, { autoId: ida, titular: 'Admin Prueba', ciudad: 'Olivos', cp: '1636', aceptado: true, prueba: true });
  const fp = dbf.T.seguro_pedidos.find(x => x.auto_id === ida);
  assert.ok((await app.panelAdmin(AD)).seguros.find(x => x.id === fp.id).prueba);
  fp.estado = 'cotizado'; fp.cotizado_en = new Date().toISOString(); fp.pdf = 'seguros/x.pdf';
  await app.pedirMasInfoSeguro(AD, { id: fp.id, telefono: '11 5555 6666', aceptado: true });
  const mp = enviados.mails.slice(m0);
  assert.ok(!mp.some(m => [].concat(m.to).includes('broker@seguros.com')), 'en una prueba al productor no le llega ningún mail');
  assert.equal(mp.filter(m => /PRUEBA/.test(m.subject) && [].concat(m.to).includes(AD)).length, 2, 'los dos mails del productor le llegan al administrador, marcados PRUEBA');
  dbf.T.seguro_pedidos = dbf.T.seguro_pedidos.filter(x => x.auto_id !== ida); }
// 4) Publicación sola: con SEGURO_PUBLICAR_SOLO=si y todo verificado, no espera a Hernán. Si algo no coincide, sí.
const pedidoNuevo = async () => { dbf.T.seguro_pedidos.forEach(x => { x.cotizado_en = '2026-01-01T00:00:00Z'; });
  await app.pedirCotizacionSeguro(V1, { autoId: idS, titular: 'Laura Perez', ciudad: 'Olivos', cp: '1636', aceptado: true });
  return (await app.panelAdmin(AD)).seguros.at(-1).id; };
process.env.SEGURO_PUBLICAR_SOLO = 'si';
let p2 = await pedidoNuevo();
lecturaSeguro = { opciones: opsOk.slice(0, 2) };   // falta una opción del PDF
pa = await app.subirCotizacionSeguro(AD, p2, pdfSeg);
assert.equal(pa.seguros.find(x => x.id === p2).estado, 'revision', 'si faltan opciones no se publica sola');
assert.ok(pa.seguros.find(x => x.id === p2).lectura.control.avisos.some(t => /tiene 3 precios/.test(t)));
lecturaSeguro = { opciones: opsOk.map((o, i) => i === 2 ? { ...o, suma: 20550000 } : o) };   // Zurich con la suma de Sancor
pa = await app.releerCotizacionSeguro(AD, p2);
assert.ok(/otra compañía/.test(pa.seguros.find(x => x.id === p2).lectura.opciones[2].nota), 'detecta una opción pegada a la tabla de otra compañía');
lecturaSeguro = { opciones: opsOk }; mv = enviados.mails.length;
pa = await app.releerCotizacionSeguro(AD, p2);
assert.ok(!pa.seguros.some(x => x.id === p2), 'todo verificado: se publica sola');
assert.ok(enviados.mails.slice(mv).some(m => [].concat(m.to).includes(V1)) && enviados.mails.slice(mv).some(m => [].concat(m.to).includes(AD) && /publicada sola/.test(m.subject)), 'avisa al cliente y le deja copia a Hernán');
assert.equal((await app.verCotizacionSeguro(V1, p2)).opciones.length, 3);
// 5) La IA no puede leer: queda en revisión con el error; se puede publicar solo el PDF
p2 = await pedidoNuevo(); lecturaSeguro = 'falla';
pa = await app.subirCotizacionSeguro(AD, p2, pdfSeg); sr = pa.seguros.find(x => x.id === p2);
assert.equal(sr.estado, 'revision'); assert.equal(sr.lectura.opciones.length, 0);
await app.publicarCotizacionSeguro(AD, p2, { opciones: [], soloPdf: true });
assert.ok((await app.verCotizacionSeguro(V1, p2)).url.includes('seguros/'), 'sin opciones, el cliente ve el PDF');
delete process.env.SEGURO_PUBLICAR_SOLO;
// 6) Sin el SQL nuevo (falta la columna lectura): funciona como antes, con el PDF
p2 = await pedidoNuevo(); dbf.sinColumna.seguro_pedidos = ['lectura']; lecturaSeguro = { opciones: opsOk };
pa = await app.subirCotizacionSeguro(AD, p2, pdfSeg);
assert.ok(/SQL/.test(pa.avisoSeguro)); assert.ok((await app.verCotizacionSeguro(V1, p2)).url.includes('seguros/'));
delete dbf.sinColumna.seguro_pedidos;
ok('seguro: publicación sola solo si todo coincide con el PDF; sin lectura o sin el SQL nuevo, se muestra el PDF');
delete process.env.SEGURO_BROKER_EMAIL; ok('seguro: vigencia con aviso a 7 días, patente y pedido de cotización al productor');

// ===== Archivar y transferir =====
{ const C = 'comprador@x.com';
  let d = await app.agregarAuto(V1, { marca: 'VOLKSWAGEN', modelo: 'GOL', anio: '2017', patente: 'AB987CD', km: 80000, direccion: 'Av. Maipú 3000, Olivos' });
  const idG = d.autos.at(-1).id;
  await app.agregarBitacora(V1, idG, { tipo: 'service', nota: 'Aceite y filtros', fecha: dEn(-30), km: 79000 });
  await app.guardarVencimiento(V1, { tipo: 'vtv', autoId: idG, fecha: dEn(200) });
  await app.guardarVencimiento(V1, { tipo: 'seguro', autoId: idG, fecha: dEn(100) });
  const jpg = Buffer.from('x'.repeat(400)).toString('base64'); await app.subirFotoAuto(V1, idG, jpg);
  // Archivar: sale del inicio, queda en archivados, no se puede usar, no recibe avisos; volver a activar
  await assert.rejects(app.archivarAuto(V2, idG), 'otro no archiva un auto ajeno');
  d = await app.archivarAuto(V1, idG);
  assert.ok(!d.autos.some(a => a.id === idG) && d.archivados.some(a => a.id === idG && a.estado === 'archivado'), 'archivado: fuera del inicio, en archivados');
  await tiraAviso(app.cargarKm(V1, idG, 81000), 'archivado: no se cargan km');
  await tiraAviso(app.crearTraspaso(V1, idG, {}), 'archivado: tampoco se transfiere sin activarlo');
  assert.ok((await app.historial(V1, idG)).length >= 1, 'pero la bitácora se puede ver');
  { const g = dbf.T.autos.find(a => a.id === idG); g.fecha_ultima = new Date(Date.now() - 20 * 864e5).toISOString(); g.vtv_vence = dEn(5); g.aviso_vtv = '';
    const m0 = enviados.mails.length; await app.avisos();
    assert.ok(!enviados.mails.slice(m0).some(m => [].concat(m.to).includes(V1) && /GOL/i.test(m.subject)), 'archivado: ningún mail del auto');
    g.vtv_vence = dEn(200); }
  d = await app.activarAuto(V1, idG);
  assert.ok(d.autos.some(a => a.id === idG && a.estado === 'activo'), 'vuelve al inicio');
  // Traspaso con todo, a un mail puntual
  await tiraAviso(app.crearTraspaso(V1, idG, { paraEmail: 'malo' }), 'mail inválido');
  await tiraAviso(app.crearTraspaso(V1, idG, { paraEmail: V1 }), 'no a uno mismo');
  let m0 = enviados.mails.length;
  d = await app.crearTraspaso(V1, idG, { paraEmail: C, incluye: { bitacora: true, vtv: true, foto: true } });
  assert.ok(/\?traspaso=/.test(d.traspasoLink), 'devuelve el link');
  const tok = d.traspasoLink.split('traspaso=')[1];
  assert.ok(enviados.mails.slice(m0).some(m => [].concat(m.to).includes(C) && m.text.includes(tok)), 'al comprador le llega el link');
  assert.ok(d.autos.find(a => a.id === idG).traspaso && d.autos.find(a => a.id === idG).traspaso.paraEmail === C, 'el vendedor ve el traspaso pendiente');
  await tiraAviso(app.crearTraspaso(V1, idG, {}), 'no se arma otro mientras hay uno pendiente');
  await tiraAviso(app.verTraspaso(V2, tok), 'otro mail no puede ver un traspaso dirigido');
  await tiraAviso(app.verTraspaso(V1, tok), 'el vendedor no se lo acepta a sí mismo');
  await tiraAviso(app.verTraspaso(C, 'noexiste'), 'token inválido');
  const vt = await app.verTraspaso(C, tok);
  assert.deepEqual([vt.de, vt.patente, vt.km, vt.incluye.bitacora], [V1, 'AB987CD', 80000, true]);
  await tiraAviso(app.aceptarTraspaso(C, tok, { km: 70000, direccion: 'Calle Falsa 123, Tigre', aceptado: true }), 'km menores a los del vendedor');
  await tiraAviso(app.aceptarTraspaso(C, tok, { km: 82000, direccion: 'x', aceptado: true }), 'sin dirección');
  await tiraAviso(app.aceptarTraspaso(C, tok, { km: 82000, direccion: 'Calle Falsa 123, Tigre' }), 'sin permiso');
  m0 = enviados.mails.length;
  const dc = await app.aceptarTraspaso(C, tok, { km: 82000, direccion: 'Calle Falsa 123, Tigre', aceptado: true });
  const nuevo = dc.autos.find(a => a.patente === 'AB987CD');
  assert.ok(nuevo && nuevo.id !== idG, 'el comprador tiene un auto nuevo con la misma patente');
  assert.equal(nuevo.kmEstimado, 82000); assert.equal(nuevo.direccion, 'Calle Falsa 123, Tigre'); assert.equal(nuevo.vtvVence, dEn(200), 'viaja la VTV');
  assert.equal(nuevo.seguroVence, '', 'NO viaja el seguro'); assert.equal(nuevo.preguntar, false, 'con bitácora no se le vuelve a preguntar');
  assert.equal(dc.autoNuevo, '', 'con bitácora no hay preguntas');
  assert.ok(nuevo.fotoUrl.includes(nuevo.id), 'viaja la foto');
  assert.ok(dbf.T.mantenimientos.some(m => m.auto_id === nuevo.id && m.tipo === 'service' && m.km === 79000), 'viaja la bitácora');
  assert.equal(nuevo.mant.service.estado, 'ok', 'el service viajó y cuenta');
  const hv = await app.historial(C, nuevo.id); assert.ok(hv.some(x => /Aceite/.test(x.nota || '')), 'el comprador ve la historia');
  assert.ok(!(await app.inicio(C)).autos.some(a => a.id === idG), 'el comprador NO ve el auto del vendedor');
  // El vendedor: archivado como transferido, congelado, sin avisos, sin poder tocarlo
  const dv = await app.inicio(V1);
  assert.ok(!dv.autos.some(a => a.id === idG) && dv.archivados.some(a => a.id === idG && a.estado === 'transferido'), 'vendedor: quedó como transferido');
  await tiraAviso(app.activarAuto(V1, idG), 'transferido no se reactiva');
  await tiraAviso(app.cargarKm(V1, idG, 90000), 'transferido no se modifica');
  assert.ok(enviados.mails.slice(m0).some(m => [].concat(m.to).includes(V1) && /transferiste/.test(m.subject)), 'al vendedor le llega el aviso');
  await tiraAviso(app.verTraspaso(C, tok), 'el link no se usa dos veces');
  { const g = dbf.T.autos.find(a => a.id === idG); const antes = g.km_ultima; g.fecha_ultima = new Date(Date.now() - 100 * 864e5).toISOString();
    assert.equal((await app.historial(V1, idG)).length >= 1, true); const arch = (await app.inicio(V1)).archivados.find(a => a.id === idG);
    assert.equal(arch.kmUltimo, antes, 'congelado: los km no avanzan'); }
  // Traspaso por link (sin mail), sin bitácora: al comprador se le hacen las preguntas
  d = await app.agregarAuto(V1, { marca: 'FIAT', modelo: 'UNO', anio: '2012', patente: 'LMN456', km: 150000, direccion: 'Av. Maipú 3000, Olivos' });
  const idU = d.autos.at(-1).id; m0 = enviados.mails.length;
  d = await app.crearTraspaso(V1, idU, { incluye: { bitacora: false, vtv: false, foto: false } });
  assert.equal(enviados.mails.length, m0, 'sin mail no se manda nada: el vendedor comparte el link');
  const tok2 = d.traspasoLink.split('traspaso=')[1];
  const dc2 = await app.aceptarTraspaso(V2, tok2, { km: 150500, direccion: 'Av. Santa Fe 1000, CABA', aceptado: true });
  const n2 = dc2.autos.find(a => a.patente === 'LMN456'); assert.ok(n2 && dc2.autoNuevo === n2.id, 'sin bitácora: se le preguntan los mantenimientos');
  assert.equal(dbf.T.mantenimientos.filter(m => m.auto_id === n2.id).length, 0);
  // Cancelar
  d = await app.agregarAuto(V1, { marca: 'FORD', modelo: 'FIESTA', anio: '2015', patente: 'OPQ789', km: 90000, direccion: 'Av. Maipú 3000, Olivos' });
  const idF = d.autos.at(-1).id; d = await app.crearTraspaso(V1, idF, {}); const tr = d.autos.find(a => a.id === idF).traspaso;
  await assert.rejects(app.cancelarTraspaso(V2, tr.id)); d = await app.cancelarTraspaso(V1, tr.id);
  assert.equal(d.autos.find(a => a.id === idF).traspaso, null); await tiraAviso(app.verTraspaso(V2, tr.token), 'cancelado no se acepta');
  ok('archivar y transferir: archivado congelado y reactivable; traspaso con lo elegido, el vendedor queda con el registro'); }

// Editar patente y dirección del auto
{ await assert.rejects(app.editarAuto(V2, idS, { patente: 'AC111DD' }), 'otro usuario no edita un auto ajeno');
  await tiraAviso(app.editarAuto(V1, idS, { patente: '12' }), 'patente inválida');
  await tiraAviso(app.editarAuto(V1, idS, { direccion: 'x' }), 'dirección muy corta');
  const de = await app.editarAuto(V1, idS, { patente: 'ac 111 dd', direccion: 'Av. Maipú 2500, Olivos' });
  const ae = de.autos.find(a => a.id === idS); assert.equal(ae.patente, 'AC111DD'); assert.equal(ae.direccion, 'Av. Maipú 2500, Olivos');
  ok('editar auto: patente y dirección'); }

// Foto del auto: la sube quien tiene el auto, la ven solo sus dueños, se puede quitar
{ const jpg = Buffer.from('x'.repeat(400)).toString('base64');
  assert.equal((await app.inicio(V1)).autos.find(a => a.id === idS).fotoUrl, '', 'sin foto no hay link');
  await assert.rejects(app.subirFotoAuto(V2, idS, jpg), 'otro usuario no puede ponerle foto a un auto ajeno');
  let df = await app.subirFotoAuto(V1, idS, jpg);
  assert.ok(df.autos.find(a => a.id === idS).fotoUrl.includes('autos/' + idS + '.jpg'));
  assert.ok(!(await app.inicio(V2)).autos.some(a => a.fotoUrl && a.fotoUrl.includes(idS)), 'el otro usuario no recibe esa foto');
  await assert.rejects(app.quitarFotoAuto(V2, idS));
  df = await app.quitarFotoAuto(V1, idS); assert.equal(df.autos.find(a => a.id === idS).fotoUrl, '');
  ok('foto del auto: subir, ver solo los dueños, quitar'); }

// Borrar un auto: solo el administrador y solo uno de su cuenta; se lleva todo lo del auto y no toca los de otros
{ const antes = { autos: dbf.T.autos.length, casos: dbf.T.casos.length };
  let da = await app.agregarAuto(AD, { marca: 'FORD', modelo: 'KA', anio: '2019', patente: 'AD444EE', km: 30000, direccion: 'Av. Maipú 200, Olivos' });
  const idb = da.autos.at(-1).id;
  await app.agregarBitacora(AD, idb, { tipo: 'otro', nota: 'Prueba' });
  await app.guardarVencimiento(AD, { tipo: 'vtv', autoId: idb, fecha: dEn(40) });
  await app.pedirCotizacionSeguro(AD, { autoId: idb, titular: 'Admin Prueba', ciudad: 'Olivos', cp: '1636', aceptado: true, prueba: true });
  const ps = dbf.T.seguro_pedidos.find(x => x.auto_id === idb); lecturaSeguro = { opciones: [] };
  await app.subirCotizacionSeguro(AD, ps.id, pdfFalso(['x']).toString('base64'));
  const pdfRuta = 'fotos/' + dbf.T.seguro_pedidos.find(x => x.auto_id === idb).pdf; assert.ok(dbf.archivos[pdfRuta]);
  await assert.rejects(app.borrarAuto(V1, idS), 'un cliente no puede borrar autos');
  await tiraAviso(app.borrarAuto(AD, idS), 'el admin no puede borrar el auto de otra persona');
  da = await app.borrarAuto(AD, idb);
  assert.ok(!da.autos.some(x => x.id === idb));
  for (const t of ['lecturas', 'mantenimientos', 'seguro_pedidos', 'auto_usuarios', 'casos']) assert.equal(dbf.T[t].filter(x => x.auto_id === idb).length, 0, t + ' del auto borrado');
  assert.equal(dbf.archivos[pdfRuta], undefined, 'también se borra el PDF guardado');
  assert.equal(dbf.T.casos.length, antes.casos); assert.ok(dbf.T.autos.some(x => x.id === idS), 'los autos de otros siguen');
  ok('borrar auto: solo administrador, solo los suyos, con todo lo del auto'); }

// ===== Fini única + fotos para el taller =====
{ const W = 'fotos@x.com';
  let d = await app.agregarAuto(W, { marca: 'CHEVROLET', modelo: 'ONIX', anio: '2019', patente: 'AC111BB', km: 40000, direccion: 'Av. Maipú 3000, Olivos' });
  const id = d.autos.at(-1).id;
  infiIA = { clase: 'presupuesto', titulo: 'Arreglar el paragolpe', explicacion: 'Golpe en el paragolpe delantero, cotizar reparación y pintura.', tipoTaller: 'chapa y pintura',
    cotizable: true, trabajoTaller: 'arreglar y pintar el paragolpe delantero', urgencia: 'alta', seguridad: 'x', fotos: 'Una de frente al paragolpe y otra de cerca del golpe' };
  const r = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'me chocaron el paragolpe' }]);
  assert.equal(r.caso.tipo, 'presupuesto', 'Fini decide que es un presupuesto'); assert.equal(r.caso.urgencia, 'baja'); assert.equal(r.caso.seguridad, '');
  assert.ok(/paragolpe/.test(r.caso.fotos), 'Fini dice qué fotos sacar');
  const casoId = r.caso.id, jpg = Buffer.from('y'.repeat(500)).toString('base64');
  await assert.rejects(app.subirFotosCaso('otro@x.com', casoId, [jpg]), 'otro no sube fotos a un pedido ajeno');
  let f = await app.subirFotosCaso(W, casoId, [jpg]); f = await app.subirFotosCaso(W, casoId, [jpg]);
  assert.equal(f.nFotos, 2); assert.equal((await app.verCaso(W, casoId)).nFotos, 2);
  await tiraAviso(app.subirFotosCaso(W, casoId, [jpg, jpg, jpg, jpg, jpg]), 'máximo 6 fotos por pedido');
  const w0 = enviados.wa.length;
  await app.pedirCotizaciones(W, casoId);
  const msg = JSON.stringify(enviados.wa.slice(w0));
  assert.ok(msg.includes('fotos.html?id=' + casoId), 'al taller le llega el link a las fotos');
  const link = app.linkFotosCaso(casoId), t = new URL(link).searchParams.get('t');
  const fp = await app.fotosPedido(casoId, t);
  assert.equal(fp.fotos.length, 2); assert.ok(/paragolpe/.test(fp.pedido)); assert.ok(/Onix/.test(fp.auto));
  await tiraAviso(app.fotosPedido(casoId, 'falso123falso123'), 'link de fotos falso no abre');
  // Un problema sigue siendo problema, con su urgencia
  infiIA = { clase: 'problema', titulo: 'Pierde agua', explicacion: 'Puede ser una manguera.', queHacer: 'No andes lejos.', urgencia: 'media', tipoTaller: 'mecánica', cotizable: false, trabajoTaller: 'revisar una pérdida de agua', fotos: '' };
  const r2 = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'deja un charco abajo' }]);
  assert.equal(r2.caso.tipo, 'problema'); assert.equal(r2.caso.urgencia, 'media'); assert.equal(r2.caso.fotos, '');
  infiIA = { pregunta: '¡Qué bueno! En Autoinfinity compramos, vendemos y tomamos autos en consignación. Escribinos y te ayudamos.', agencia: true };
  process.env.AGENCIA_WHATSAPP = '+54 9 11 1234-5678'; const m0 = enviados.mails.length;
  const r3 = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'quiero comprar un auto nuevo' }]);
  assert.ok(r3.agencia && r3.agencia.whatsapp.startsWith('https://wa.me/5491112345678') && /autoinfinity\.com\.ar/.test(r3.agencia.web), 'botones de la agencia');
  assert.ok(!r3.caso, 'no se crea un pedido');
  assert.ok(enviados.mails.slice(m0).some(m => /comprar o vender/.test(m.subject) && m.text.includes(W)), 'a Hernán le llega el interesado');
  assert.deepEqual(r3.agencia.canales.map(x => x.c), ['catalogo'], 'sin nada elegido: el catálogo'); assert.ok(/autoinfinity\.com\.ar\/autos-en-venta\/$/.test(r3.agencia.canales[0].url));
  // Fini elige qué mostrar: Conecta y el mail de los viernes (lo que no existe se descarta, y no se repite)
  infiIA = { pregunta: 'Podés anotarlo en Autoinfinity Conecta y seguir usándolo.', agencia: true, canales: ['conecta', 'mail', 'tiktok', 'conecta'] };
  const m1 = enviados.mails.length, r4 = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'quiero vender mi auto pero lo uso todos los días' }]);
  assert.deepEqual(r4.agencia.canales.map(x => x.c), ['conecta', 'mail']);
  assert.equal(r4.agencia.canales[0].url, 'https://www.autoinfinity.com.ar/conecta/');
  assert.ok(r4.agencia.canales[1].url.startsWith('https://wa.me/5491112345678?text=') && decodeURIComponent(r4.agencia.canales[1].url).includes('mail de los viernes') && decodeURIComponent(r4.agencia.canales[1].url).includes('Mi mail es ' + W), 'el mail de los viernes se pide por WhatsApp, con su mail ya escrito');
  assert.ok(enviados.mails.slice(m1).some(m => /Fini le mostró: WhatsApp, Autoinfinity Conecta, mail de los viernes/.test(m.text)), 'a Hernán le llega qué le recomendó Fini');
  infiIA = { pregunta: 'Sí, estamos en Instagram.', agencia: true, canales: ['instagram'] };
  const r5 = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'tienen instagram?' }]);
  assert.deepEqual(r5.agencia.canales, [{ c: 'instagram', url: 'https://www.instagram.com/autoinfinity.ar/' }]);
  delete process.env.AGENCIA_WHATSAPP; infiIA = { pregunta: 'Sumate al mail.', agencia: true, canales: ['mail'] };
  const r6 = await app.hablarInfi(W, id, 'infi', [{ rol: 'cliente', texto: 'avisame cuando entre algo' }]);
  assert.deepEqual(r6.agencia.canales, [], 'sin el WhatsApp de la agencia cargado no hay cómo pedir el mail: no se muestra un botón roto');
  process.env.AGENCIA_WHATSAPP = '+54 9 11 1234-5678';
  ok('Fini recomienda catálogo, mail de los viernes, Instagram y Conecta, y la app muestra esos botones');
  delete process.env.AGENCIA_WHATSAPP;
  infiIA = null;
  ok('Fini única: decide problema o presupuesto; pide fotos, se suben y le llegan al taller por un link firmado'); }

// ===== Fichas por modelo y motor =====
{ const F = 'fichas@x.com';
  fichaIA = { motor: '1.6 8v', anioDesde: 2012, anioHasta: 2019, distribucion: 'correa', distKm: 40000, distMeses: 48, serviceKm: 15000, serviceMeses: 12, nota: 'manual' };
  let ia0 = iaLlamadas, m0 = enviados.mails.length;
  let d = await app.agregarAuto(F, { marca: 'RENAULT', modelo: 'SANDERO', anio: '2015', patente: 'NOP123', km: 90000, direccion: 'Av. Maipú 3000, Olivos' });
  const id1 = d.autos.at(-1).id;
  const pq = await app.preguntasAuto(F, id1);
  assert.equal(pq.faltaFicha, true, 'las preguntas no esperan a la ficha: se arma por atrás');
  assert.equal(dbf.T.fichas.filter(x => x.modelo === 'SANDERO').length, 0);
  ia0 = iaLlamadas; await app.armarFicha(F, id1);
  assert.equal(iaLlamadas, ia0 + 1, 'una consulta a Fini para armar la ficha');
  assert.ok(enviados.mails.slice(m0).some(m => /Ficha nueva para revisar/.test(m.subject)), 'a Hernán le llega la ficha para revisar');
  const fi = dbf.T.fichas.find(x => x.modelo === 'SANDERO'); assert.equal(fi.estado, 'revisar'); assert.equal(fi.motor, '1.6 8v');
  d = await app.inicio(F); let a1 = d.autos.find(x => x.id === id1);
  assert.equal(a1.distribucion, 'correa'); assert.equal(a1.mant.distribucion.ivKm, 40000, 'sin aprobar: lo más prudente (40.000 < 60.000)');
  assert.equal(a1.mant.service.ivKm, 10000, 'sin aprobar: el service no se estira (15.000 > 10.000)');
  // Otro cliente con el mismo modelo: no se consulta de nuevo
  ia0 = iaLlamadas;
  d = await app.agregarAuto('otrofichas@x.com', { marca: 'Renault', modelo: 'Sandero', anio: '2017', patente: 'NOP124', km: 50000, direccion: 'Av. Maipú 3000, Olivos' });
  const pq2 = await app.preguntasAuto('otrofichas@x.com', d.autos.at(-1).id);
  assert.equal(pq2.faltaFicha, false); assert.equal(pq2.distribucion, 'correa', 'la ficha ya dice que es a correa');
  assert.equal(iaLlamadas, ia0, 'la ficha ya existía: no se gasta ninguna consulta');
  assert.equal(dbf.T.autos.find(x => x.id === d.autos.at(-1).id).ficha_id, fi.id);
  // Hernán la aprueba corrigiendo números
  await assert.rejects(app.panelFichas(F), 'solo el admin ve las fichas');
  let pf = await app.panelFichas(A); const fp = pf.lista.find(x => x.id === fi.id); assert.equal(fp.autos, 2); assert.equal(fp.estado, 'revisar');
  await tiraAviso(app.guardarFicha(A, fi.id, { ...fp, distKm: 5 }), 'números imposibles no se guardan');
  pf = await app.guardarFicha(A, fi.id, { ...fp, distKm: 80000, distMeses: 60, serviceKm: 15000, serviceMeses: 12 });
  assert.equal(pf.lista.find(x => x.id === fi.id).estado, 'aprobada');
  a1 = (await app.inicio(F)).autos.find(x => x.id === id1);
  assert.equal(a1.mant.distribucion.ivKm, 80000, 'aprobada: se usa lo de la ficha'); assert.equal(a1.mant.service.ivKm, 15000);
  // Con motor distinto, ficha propia
  fichaIA = { ...fichaIA, motor: '1.6 16v', distribucion: 'cadena' };
  d = await app.editarAuto(F, id1, { motor: '1.6 16V' }); await app.armarFicha(F, id1);
  assert.notEqual(dbf.T.autos.find(x => x.id === id1).ficha_id, fi.id, 'otro motor: otra ficha');
  assert.equal(dbf.T.fichas.filter(x => x.modelo === 'SANDERO').length, 2);
  fichaIA = { motor: '1.6 16v', anioDesde: 2010, anioHasta: 2020, distribucion: 'correa', distKm: 0, distMeses: 0, serviceKm: 0, serviceMeses: 0, nota: '' };
  ok('fichas: Fini arma la ficha una vez por modelo y motor, prudente hasta que Hernán la aprueba, y sirve para todos'); }

// ===== Neumáticos cambiados en parte =====
{ const N = 'neum@x.com';
  let d = await app.agregarAuto(N, { marca: 'FIAT', modelo: 'CRONOS', anio: '2021', patente: 'AE222CC', km: 30000, direccion: 'Av. Maipú 3000, Olivos' });
  const id = d.autos.at(-1).id;
  await tiraAviso(app.guardarMantenimientos(N, id, { items: { cubiertas: { parcial: 'delanteras', fecha: mesesAtras(3), otros: 'raro' } } }), 'hay que decir cómo están los otros');
  await tiraAviso(app.guardarMantenimientos(N, id, { items: { cubiertas: { parcial: 'delanteras', otros: 'bien' } } }), 'hay que poner la fecha');
  d = await app.guardarMantenimientos(N, id, { items: { cubiertas: { parcial: 'delanteras', fecha: mesesAtras(3), km: 27000, otros: 'pronto' } } });
  let m = d.autos.find(x => x.id === id).mant.cubiertas, rec = d.autos.find(x => x.id === id).recs.find(r => r.tipo === 'cubiertas');
  assert.equal(m.estado, 'pronto'); assert.equal(m.cuales, 'los 2 neumáticos de atrás'); assert.ok(/los 2 neumáticos de atrás/.test(rec.texto));
  d = await app.guardarMantenimientos(N, id, { items: { cubiertas: { parcial: '1', fecha: mesesAtras(2), otros: 'nose' } } });
  m = d.autos.find(x => x.id === id).mant.cubiertas; rec = d.autos.find(x => x.id === id).recs.find(r => r.tipo === 'cubiertas');
  assert.equal(m.estado, 'nose'); assert.ok(/Cambiaste 1 neumático/.test(rec.texto) && /los otros 3 neumáticos/.test(rec.texto) && rec.accion === 'revisar');
  d = await app.guardarMantenimientos(N, id, { items: { cubiertas: { parcial: 'traseras', fecha: mesesAtras(1), otros: 'bien' } } });
  m = d.autos.find(x => x.id === id).mant.cubiertas; assert.equal(m.estado, 'ok'); assert.equal(m.ivKm, 20000, 'los viejos se controlan antes');
  assert.equal(dbf.T.mantenimientos.filter(x => x.auto_id === id && x.tipo === 'cubiertas').length, 1, 'se reemplaza la respuesta anterior');
  ok('neumáticos en parte: cuáles se cambiaron y cómo están los otros; el aviso va por los más gastados');
  // Lo mismo anotándolo a mano en la bitácora
  const hoyB = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), mc = async () => (await app.inicio(N)).autos.find(x => x.id === id), borrarN = () => { dbf.T.mantenimientos = dbf.T.mantenimientos.filter(x => !(x.auto_id === id && x.tipo === 'cubiertas')); };
  await tiraAviso(app.agregarBitacora(N, id, { tipo: 'cubiertas', parcial: 'las de costado', otros: 'bien' }), 'bitácora: cuáles, mal');
  await tiraAviso(app.agregarBitacora(N, id, { tipo: 'cubiertas', parcial: 'delanteras' }), 'bitácora: falta cómo están los otros');
  borrarN(); await app.agregarBitacora(N, id, { tipo: 'cubiertas', fecha: hoyB, km: 30000, nota: 'Pirelli 195/55' });
  let a4 = await mc(); assert.equal(a4.mant.cubiertas.estado, 'ok'); assert.equal(a4.mant.cubiertas.ivKm, 40000, 'los 4: contador completo'); assert.ok(!a4.mant.cubiertas.parcial);
  assert.ok(!a4.recs.some(r => r.tipo === 'cubiertas'));
  borrarN(); let lb = await app.agregarBitacora(N, id, { tipo: 'cubiertas', fecha: hoyB, km: 30000, nota: 'Pirelli 195/55', parcial: 'delanteras', otros: 'nose' });
  assert.equal(dbf.T.mantenimientos.find(x => x.auto_id === id && x.tipo === 'cubiertas').nota, 'Cambio de los 2 neumáticos de adelante; los otros: no sé · Pirelli 195/55', 'se guarda cuáles y el detalle que escribió');
  a4 = await mc(); assert.equal(a4.mant.cubiertas.estado, 'nose'); assert.equal(a4.mant.cubiertas.cuales, 'los 2 neumáticos de atrás');
  assert.ok(a4.recs.some(r => r.tipo === 'cubiertas' && /los 2 neumáticos de atrás/.test(r.texto) && /gomería/.test(r.texto)), 'solo 2 y no sabe de los otros: se le pide que los haga revisar');
  borrarN(); await app.agregarBitacora(N, id, { tipo: 'cubiertas', fecha: hoyB, parcial: '1', otros: 'bien' });
  a4 = await mc(); assert.equal(a4.mant.cubiertas.estado, 'ok'); assert.equal(a4.mant.cubiertas.ivKm, 20000, 'uno solo y los otros bien: se vuelve a preguntar antes');
  assert.equal(a4.mant.cubiertas.cuales, 'los otros 3 neumáticos');
  borrarN(); await app.agregarBitacora(N, id, { tipo: 'cubiertas', fecha: hoyB, parcial: 'traseras', otros: 'pronto', nota: 'usados' });
  a4 = await mc(); assert.equal(a4.mant.cubiertas.estado, 'pronto'); assert.equal(a4.mant.cubiertas.cuales, 'los 2 neumáticos de adelante');
  await app.agregarBitacora(N, id, { tipo: 'service', fecha: hoyB, parcial: 'delanteras', otros: 'bien', nota: 'solo aceite' });
  assert.equal(dbf.T.mantenimientos.filter(x => x.auto_id === id && x.tipo === 'service').at(-1).nota, 'solo aceite', 'en un service lo de los neumáticos no se mezcla');
  ok('bitácora: neumáticos con cuáles se cambiaron (los 4, 2 o 1) y cómo están los otros'); }

// ===== Plazo de los pedidos: 48 horas hábiles (no cuentan sábados, domingos ni feriados) =====
{ const ar = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h + 3, mi), c48 = t => app.cierreHabil(t, 48);
  assert.equal(c48(ar(2027, 1, 11, 10, 30)), ar(2027, 1, 13, 10, 30), 'lunes → miércoles a la misma hora');
  assert.equal(c48(ar(2027, 1, 15, 15)), ar(2027, 1, 19, 15), 'viernes 15 hs → martes 15 hs');
  assert.equal(c48(ar(2027, 1, 14, 18)), ar(2027, 1, 18, 18), 'jueves → lunes');
  assert.equal(c48(ar(2027, 1, 16, 11)), ar(2027, 1, 20, 11), 'sábado 11 hs → arranca el lunes → miércoles 11 hs');
  assert.equal(c48(ar(2027, 1, 17, 23, 50)), ar(2027, 1, 20, 23, 50), 'domingo → miércoles');
  assert.equal(c48(ar(2026, 12, 30, 10)), ar(2027, 1, 5, 10), 'miércoles 30/12: el 31 y el 1° no cuentan → martes 5/1');
  assert.equal(c48(ar(2027, 2, 5, 15)), ar(2027, 2, 11, 15), 'viernes antes de carnaval → jueves');
  assert.equal(c48(ar(2027, 3, 23, 12)), ar(2027, 3, 30, 12), 'Semana Santa: martes → martes siguiente');
  assert.equal(app.esDiaHabil(ar(2027, 5, 25, 12)), false); assert.equal(app.esDiaHabil(ar(2027, 5, 26, 0, 5)), true, 'el día se corta a la medianoche de Argentina');
  process.env.FERIADOS_EXTRA = '2027-05-24, 2027-11-22';
  assert.equal(app.esDiaHabil(ar(2027, 5, 24, 12)), false, 'feriado puente cargado en Vercel'); assert.equal(c48(ar(2027, 5, 21, 9)), ar(2027, 5, 27, 9));
  delete process.env.FERIADOS_EXTRA;
  // y el pedido real usa ese plazo
  const cz = dbf.T.casos.filter(c => c.vence).at(-1);
  assert.ok(cz && app.esDiaHabil(new Date(cz.vence).getTime()), 'un pedido nunca cierra en sábado, domingo ni feriado');
  ok('plazo: 48 horas hábiles, sin sábados, domingos ni feriados'); }

// ===== Patente: cargada a mano, "ya la pagué", débito automático y el mail 5 días antes =====
{ const P = 'patente@x.com', enDias = n => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
  let d = await app.agregarAuto(P, { marca: 'Toyota', modelo: 'Etios', anio: '2018', patente: 'AC333DD', km: 90000 });
  const id = d.autos.at(-1).id, fila = () => dbf.T.autos.find(x => x.id === id), ver = async () => (await app.inicio(P)).autos.find(x => x.id === id).imp;
  assert.equal((await ver()).ok, true); assert.equal((await ver()).cuota, null, 'sin radicación no hay nada que avisar');
  await app.guardarRadicacion(P, { autoId: id, radicacion: 'otro' });
  assert.equal((await ver()).modo, 'otro');
  await tiraAviso(app.patentePagada(P, id), 'no hay cuota para marcar');
  await tiraAviso(app.patenteMano(P, id, { prox: enDias(4), cada: 5 }), 'cada cuánto: solo 1, 2, 3, 6 o 12');
  await tiraAviso(app.patenteMano(P, id, { prox: 'mañana', cada: 2 }), 'fecha mal');
  await tiraAviso(app.patenteMano(P, id, { prox: enDias(800), cada: 2 }), 'fecha demasiado lejos');
  d = await app.patenteMano(P, id, { prox: enDias(4), cada: 2 });
  let imp = d.autos.find(x => x.id === id).imp;
  assert.equal(imp.modo, 'mano'); assert.equal(imp.cuota.vence, enDias(4)); assert.equal(imp.cuota.dias, 4); assert.equal(imp.cada, 2); assert.equal(imp.avisar, true);
  // El mail sale una sola vez por cuota
  let m0 = enviados.mails.length; await app.avisos();
  let mp = enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject));
  assert.equal(mp.length, 1); assert.ok(/vence en 4 días/.test(mp[0].subject) && /Etios/.test(mp[0].subject)); assert.deepEqual([].concat(mp[0].to), [P]);
  assert.ok(/Tu auto al día, siempre\./.test(mp[0].text) && !/agip|arba/i.test(mp[0].text), 'fuera de Capital y Provincia no se manda link de pago');
  m0 = enviados.mails.length; await app.avisos();
  assert.equal(enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject)).length, 0, 'no se repite');
  // "Ya la pagué": pasa a la cuota siguiente (dos meses después) y no avisa hasta que se acerque
  d = await app.patentePagada(P, id); imp = d.autos.find(x => x.id === id).imp;
  assert.ok(imp.cuota.dias > 50 && imp.cuota.dias < 70, 'la próxima es a los dos meses'); assert.equal(fila().patente_paga_hasta, enDias(4));
  m0 = enviados.mails.length; await app.avisos();
  assert.equal(enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject)).length, 0);
  // Débito automático: no se le avisa aunque esté por vencer; y se puede volver a prender
  d = await app.patenteMano(P, id, { prox: enDias(2), cada: 12 });
  d = await app.patenteAviso(P, id, false); imp = d.autos.find(x => x.id === id).imp;
  assert.equal(imp.avisar, false); assert.equal(imp.cuota.dias, 2, 'la fecha se sigue mostrando');
  m0 = enviados.mails.length; await app.avisos();
  assert.equal(enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject)).length, 0, 'con débito automático no se manda nada');
  d = await app.patenteAviso(P, id, true);
  m0 = enviados.mails.length; await app.avisos();
  mp = enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject));
  assert.equal(mp.length, 1); assert.ok(/^La patente de tu /.test(mp[0].subject), 'una sola vez por año: sin número de cuota');
  // En Provincia el mail lleva el link oficial y la patente
  await app.guardarRadicacion(P, { autoId: id, radicacion: 'provincia' });
  d = await app.patenteMano(P, id, { prox: enDias(1), cada: 1 });
  m0 = enviados.mails.length; await app.avisos();
  mp = enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject));
  assert.equal(mp.length, 1); assert.ok(/vence mañana/.test(mp[0].subject) && /app\.arba\.gov\.ar/.test(mp[0].text) && /AC333DD/.test(mp[0].text));
  // Borrar lo cargado a mano
  d = await app.patenteMano(P, id, { cada: 0 }); imp = d.autos.find(x => x.id === id).imp;
  assert.equal(imp.cuota, null); assert.notEqual(imp.modo, 'mano');
  // Un auto vendido no recibe avisos
  await app.patenteMano(P, id, { prox: enDias(3), cada: 2 });
  fila().estado = 'vendido'; fila().archivado_en = new Date().toISOString();
  m0 = enviados.mails.length; await app.avisos();
  assert.equal(enviados.mails.slice(m0).filter(m => /patente/i.test(m.subject)).length, 0);
  assert.equal((await app.inicio(P)).archivados.length >= 0, true);
  // Mientras no se corra el SQL nuevo, todo sigue como antes
  const f2 = { ...fila(), id: 'sin-sql', estado: 'activo', archivado_en: null }; delete f2.patente_aviso; dbf.T.autos.push(f2); dbf.T.auto_usuarios.push({ auto_id: 'sin-sql', email: P });
  assert.equal((await app.inicio(P)).autos.find(x => x.id === 'sin-sql').imp.ok, false);
  await tiraAviso(app.patentePagada(P, 'sin-sql'), 'sin las columnas: aviso amable');
  dbf.T.autos = dbf.T.autos.filter(x => x.id !== 'sin-sql'); dbf.T.auto_usuarios = dbf.T.auto_usuarios.filter(x => x.auto_id !== 'sin-sql');
  ok('patente: a mano, ya la pagué, débito automático y un solo mail 5 días antes'); }

console.log('\nTodo OK · llamadas a la IA: ' + iaLlamadas + ' · mails: ' + enviados.mails.length + ' · WhatsApp: ' + enviados.wa.length);
