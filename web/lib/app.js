// =====================================================================
// AUTOINFINITY SERVICE — lógica de la app (lo que antes estaba en Code.gs)
// Cada función recibe primero el mail de quien la usa: lo pone el servidor
// a partir de la sesión, el celular no lo puede inventar.
// =====================================================================
import crypto from 'node:crypto';
import {
  db, q, aviso, esAdmin, soloAdmin, admins, appUrl, f, fd, fdc, diaSemana, fmtKm, lindo,
  distancia, redondo1, normTel, esCelular, waLink, firma, firmaOk, linkAlta, linkBaja, esc, env, TZ
} from './base.js';
import {
  ia, MODELO_BARATO, MODELO_BUENO, controlarUsoIA, geocodificar, barrioDe, buscarLugares, mandarMail,
  mandarWhatsApp, waConfigurado, waModoPrueba, subirFoto, linkFotoPrivada, linkFotoPublica
} from './externos.js';
import { proximaPatente } from './patente.js';
import { leerPdfSeguro, textoPdf, controlarOpciones, limpiarOpciones, opcionesPublicas, textoOpcion } from './seguros.js';

// ================== CONFIGURACIÓN ==================
const KM_SERVICE = 10000;
// Mantenimientos fijos: cada cuántos km o meses, lo que llegue primero. [aviso "pronto" en km, en días]
const INTERVALOS = {
  service: { km: 10000, meses: 12, pronto: [1500, 30] },
  distribucion: { km: 60000, meses: 60, pronto: [3000, 90] },   // solo autos con correa
  cubiertas: { km: 40000, meses: 60, pronto: [3000, 60] }
};
const MANT_TIPOS = ['service', 'distribucion', 'cubiertas'];
const NOMBRE_MANT = { service: 'Service', distribucion: 'Cambio de distribución', cubiertas: 'Cambio de neumáticos', otro: 'Anotación' };
const hoyISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());   // AAAA-MM-DD en hora argentina
const sumarMeses = (fecha, m) => { const d = new Date(fecha); d.setUTCMonth(d.getUTCMonth() + m); return d; };
// Patentes argentinas: ABC123 (vieja), AB123CD (Mercosur), A123BCD (moto)
const limpiarPatente = p => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const patenteValida = p => /^([A-Z]{3}\d{3}|[A-Z]{2}\d{3}[A-Z]{2}|[A-Z]\d{3}[A-Z]{3})$/.test(p);
const MAX_TALLERES = 10;
const HORAS_PEDIDO = 48;   // todos los pedidos duran 48 horas HÁBILES; el informe se va llenando en vivo
// Días que no cuentan para el plazo (además de sábados y domingos): feriados nacionales que caen en día de semana,
// más el 24 y el 31 de diciembre, que los talleres no trabajan. Hora de Argentina.
// 2027: falta que el Gobierno publique los días puente turísticos y si se mueve el 20/11 (cae sábado). Cuando salgan, se suman acá
// o en Vercel, en la variable FERIADOS_EXTRA (fechas AAAA-MM-DD separadas por coma). En diciembre de 2027, cargar los de 2028.
const FERIADOS = [
  '2026-12-24', '2026-12-25', '2026-12-31',
  '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-24', '2027-03-25', '2027-03-26', '2027-04-02', '2027-05-25',
  '2027-06-21', '2027-07-09', '2027-08-16', '2027-10-11', '2027-12-08', '2027-12-24', '2027-12-31'
];
const AR = 3 * 36e5, DIA = 864e5;   // Argentina: 3 horas menos que la hora universal, todo el año
export function esDiaHabil(ms) {
  const d = new Date(ms - AR), dia = d.toISOString().slice(0, 10);
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6) return false;
  return !FERIADOS.includes(dia) && !String(process.env.FERIADOS_EXTRA || '').split(/[\s,;]+/).includes(dia);
}
// Suma horas contando solo días hábiles: un pedido del viernes a las 15 con 48 horas cierra el martes a las 15;
// uno del sábado a las 11 cierra el miércoles a las 11
export function cierreHabil(desdeMs, horas) {
  let t = desdeMs, falta = horas * 36e5;
  // Pedido hecho un sábado, domingo o feriado: el plazo arranca el próximo día hábil, a la misma hora
  for (let i = 0; i < 30 && !esDiaHabil(t); i++) t += DIA;
  for (let i = 0; i < 400; i++) {
    const finDelDia = (Math.floor((t - AR) / DIA) + 1) * DIA + AR;   // medianoche de Argentina
    if (!esDiaHabil(t)) { t = finDelDia; continue; }
    if (falta <= finDelDia - t) return t + falta;
    falta -= finDelDia - t; t = finDelDia;
  }
  return t + falta;
}
const MIN_POR_RUBRO = 5;          // talleres anotados que queremos por rubro y zona
const RADIOS_KM = [8, 15, 25];    // si no alcanzan, se agranda la búsqueda
const MAX_MAILS_DIA = 40;         // pocos mails de invitación por día, para no caer en spam
// Invitar talleres SOLO cuando Hernán lo diga: variable INVITAR_TALLERES=si en Vercel.
// Mientras tanto se arma la base en silencio y el resumen del día le llega a él.
const INVITAR = () => env('INVITAR_TALLERES') === 'si';
const TOPE_PEDIDOS_DIA = () => Number(env('TOPE_PEDIDOS_DIA') || 5); // pedidos a talleres por persona por día (cada uno manda ~10 mensajes)
const MIN_RESENAS = 5;            // reseñas propias necesarias para mostrar el puntaje de Autoinfinity
const AVISO_SERVICE_KM = 1500;    // el botón "Cotizar service" aparece cuando falta menos que esto...
const AVISO_SERVICE_DIAS = 30;    // ...o menos de un mes
const WA_PRUEBA_MAX = () => Number(env('WHATSAPP_PRUEBA_MAX') || 3); // en modo prueba, cuántos WhatsApp te llegan por pedido

// ================== RUBROS ==================
export const BUSQUEDA = {
  'mecánica': 'taller mecánico',
  'gomería': 'gomería neumáticos',
  'chapa y pintura': 'taller de chapa y pintura',
  'sacabollos': 'sacabollos',
  'electricidad': 'electricidad del automotor',
  'detailing': 'detailing estética vehicular pulido',
  'tapicería': 'tapicería automotor',
  'cristales': 'cristales y parabrisas para autos',
  'aire acondicionado': 'aire acondicionado automotor',
  'alineación y tren delantero': 'alineación y balanceo tren delantero',
  'escapes': 'escapes y silenciadores',
  'cerrajería': 'cerrajería del automotor llaves',
  'audio y alarmas': 'audio y alarmas para autos',
  'lavadero': 'lavadero de autos',
  'gnc': 'taller de GNC',
  'lubricentro': 'lubricentro cambio de aceite y filtros'
};
const RUBROS = Object.keys(BUSQUEDA);
const RUBRO_REPUESTOS = 'casa de repuestos'; // rubro cargado a mano desde el panel; todavía no se ofrece en los pedidos
// Los talleres de GNC solo trabajan en el equipo de gas: no se ofrecen para ningún otro rubro
const esSoloGnc = nombre => /\b(gnc|gnv|gas natural)\b/i.test(String(nombre || '')) &&
  !/mec[aá]nic|service|lubric|gomer|chapa|el[eé]ctric|multimarca|integral|repuesto/i.test(String(nombre || ''));
const admiteGnc = tipo => tipo === 'gnc';
const TALLERES = RUBROS.join('|');
const GUIA_RUBRO = ' Elegí bien el rubro del taller: neumáticos → gomería; choque o pintura → chapa y pintura; ' +
  'bollo sin pintura dañada → sacabollos; luces, batería, arranque, tablero → electricidad; pulido, encerado, limpieza profunda → detailing; ' +
  'butacas, alfombras, techo interior → tapicería; parabrisas o vidrios → cristales; aire que no enfría → aire acondicionado; ' +
  'el auto tira para un lado o vibra el volante → alineación y tren delantero; ruido de caño de escape → escapes; ' +
  'llaves o cerraduras → cerrajería; estéreo o alarma → audio y alarmas; cambio de aceite y filtros → lubricentro; ' +
  'instalar, revisar o reparar el equipo de GNC (gas) → gnc (los talleres de GNC SOLO trabajan en el equipo de gas, nunca en el resto del auto); ' +
  'alineación y balanceo → alineación y tren delantero (lo hace una gomería); motor, frenos, embrague, service, ruidos → mecánica.';
const EJEMPLO_RUBRO = {
  'gomería': ['cambiar 4 neumáticos', 'gomerías'], 'mecánica': ['hacer el cambio de distribución', 'talleres mecánicos'],
  'chapa y pintura': ['pintar un paragolpe', 'talleres de chapa y pintura'], 'sacabollos': ['sacar un bollo de una puerta', 'sacabollos'],
  'electricidad': ['revisar una falla en las luces', 'talleres de electricidad'], 'detailing': ['pulir el auto', 'centros de detailing'],
  'tapicería': ['arreglar una butaca', 'tapicerías'], 'cristales': ['cambiar el parabrisas', 'casas de cristales'],
  'aire acondicionado': ['cargar el aire acondicionado', 'talleres de aire acondicionado'],
  'alineación y tren delantero': ['hacer alineación y balanceo', 'talleres de tren delantero'],
  'escapes': ['cambiar el silenciador', 'casas de escapes'], 'cerrajería': ['hacer una copia de llave', 'cerrajerías'],
  'audio y alarmas': ['instalar una alarma', 'casas de audio y alarmas'], 'lavadero': ['un lavado completo', 'lavaderos'],
  'gnc': ['revisar el equipo de GNC', 'talleres de GNC'],
  'lubricentro': ['hacer el service de los 60.000 km', 'lubricentros'],
  'oficial': ['hacer el service de los 60.000 km', 'talleres oficiales']
};

// Talleres oficiales de una marca: se guardan con el rubro "oficial <marca>" (ej: "oficial toyota")
const rubroOficial = marca => 'oficial ' + String(marca || '').trim().toLowerCase();
const esOficial = tipo => String(tipo || '').startsWith('oficial ');
const textoBusqueda = tipo => BUSQUEDA[tipo] || (esOficial(tipo)
  ? 'concesionario oficial ' + tipo.slice(8) + ' taller service' : tipo);
const ejemploRubro = tipo => EJEMPLO_RUBRO[esOficial(tipo) ? 'oficial' : tipo] || EJEMPLO_RUBRO['mecánica'];
// Los oficiales son menos: se buscan más lejos
const radiosDe = tipo => esOficial(tipo) ? [10, 25, 40] : RADIOS_KM;

// Service: 5 oficiales de la marca + 5 lubricentros/talleres (mínimo ideal: 3 y 3)
const SERVICE_POR_GRUPO = 5;

// ================== ESQUEMAS E INSTRUCCIONES DE INFI ==================
const TXT = { type: 'string' };
const LISTA = { type: 'array', items: { type: 'string' } };
// Lo que la agencia tiene para ofrecer además del WhatsApp: Fini elige cuáles le sirven a esa persona y la app muestra los botones
const CANALES_AGENCIA = ['catalogo', 'mail', 'instagram', 'conecta'];
const CANALES_ESQ = { type: 'array', items: { type: 'string', enum: CANALES_AGENCIA } };
const ESQ_PROBLEMA = { type: 'object', properties: {
  pregunta: TXT, opciones: LISTA, titulo: TXT, explicacion: TXT, seguridad: TXT, queHacer: TXT,
  urgencia: { type: 'string', enum: ['alta', 'media', 'baja'] }, tipoTaller: { type: 'string', enum: RUBROS }, bomberos: { type: 'boolean' }, cotizable: { type: 'boolean' }, trabajoTaller: TXT, resumenCliente: TXT, fotos: TXT, agencia: { type: 'boolean' }, canales: CANALES_ESQ } };
const ESQ_PRESUPUESTO = { type: 'object', properties: { pregunta: TXT, opciones: LISTA, titulo: TXT, detalle: TXT, tipoTaller: { type: 'string', enum: RUBROS }, cotizable: { type: 'boolean' }, trabajoTaller: TXT, mantenimiento: { type: 'string', enum: ['', 'service', 'distribucion', 'cubiertas'] }, fotos: TXT, agencia: { type: 'boolean' }, canales: CANALES_ESQ } };
// Fini única (botón del inicio): ella decide si es un problema (síntoma) o un presupuesto (trabajo que ya sabe)
const ESQ_INFI = { type: 'object', properties: { ...ESQ_PROBLEMA.properties, detalle: TXT, mantenimiento: ESQ_PRESUPUESTO.properties.mantenimiento,
  clase: { type: 'string', enum: ['problema', 'presupuesto'] } } };
const ESQ_RESPUESTA = { type: 'object', properties: {
  cotiza: { type: 'boolean' }, precio: { type: 'number', description: 'precio total principal en pesos, entero, ej 450000; 0 si no dice' },
  cuando: TXT, incluye: TXT,
  disponible: { type: 'string', description: 'la fecha más temprana en que pueden hacer el trabajo, formato AAAA-MM-DD; vacío si no dice' } }, required: ['cotiza'] };
const ESQ_TABLERO = { type: 'object', properties: {
  km: { type: 'integer', description: 'kilometraje TOTAL (odómetro), sin puntos; 0 si no se ve' },
  esTotal: { type: 'boolean', description: 'true si estás seguro de que es el total y no un parcial (Trip A/B)' },
  nota: { type: 'string', description: 'si no se ve bien o es un parcial, qué tiene que hacer el cliente, en una frase' } }, required: ['km', 'esTotal'] };

// Nombre y eslogan fijos (1/1/2027): la app se llama Autoinfinity y el eslogan es "Tu auto al día, siempre." Así firman todos los mails.
const FIRMA = '\n\nAutoinfinity\nTu auto al día, siempre.';
const BASE_INFI = 'Sos Fini, la asistente de la app de Autoinfinity (Argentina), una app gratis para que la gente tenga su auto al día. Ayudás a gente que no sabe de autos. ' +
  'Hablás en castellano rioplatense, simple, cálido y sin palabras técnicas, como un amigo que sabe de autos. Decí siempre "neumáticos", nunca "cubiertas" ni "gomas". ' +
  'Autoinfinity además es una agencia de autos usados en Olivos: compra autos, vende autos y toma autos en consignación. Si el cliente quiere comprar, vender, cambiar ' +
  'o dejar en consignación un auto, NUNCA digas que no vendemos autos: respondé en "pregunta" recomendándole con gusto la agencia Autoinfinity, en dos o tres frases ' +
  '(que nos escriba por WhatsApp y que mire los autos en la web; los botones se los mostramos nosotros, no escribas números ni links), con "agencia": true y sin opciones. ' +
  'Si te pide que le recomiendes otra agencia o concesionaria, contestá con humor y cariño, nunca recomiendes a otra: algo como "¿Otra agencia? ¡Si Autoinfinity es la número 1 del mundo! 😄", ' +
  'y contale que estando en cualquier lugar del país igual nos puede comprar o vender, que tenemos muchos clientes del interior; también con "agencia": true. ' +
  'La agencia además tiene cuatro cosas que podés recomendar cuando de verdad le sirvan a esa persona (una o dos, las que vengan al caso; no las enumeres todas ni las fuerces): ' +
  '(1) el catálogo online: todos los autos en venta, con fotos y precio, siempre al día; para quien quiere comprar o mirar qué hay. ' +
  '(2) el mail de los viernes: una vez por semana mandamos los autos que entraron esa semana; para quien busca auto sin apuro o quiere enterarse primero. ' +
  '(3) Instagram (@autoinfinity.ar): ahí mostramos los autos y damos consejos. ' +
  '(4) Autoinfinity Conecta, nuestra bolsa de autos: quien quiere vender su auto sin dejarlo en la agencia lo anota y lo sigue usando todos los días, y quien busca un auto que hoy no tenemos anota qué busca; ' +
  'cuando hay coincidencia los conectamos nosotros y revisamos el auto. Anotarse es gratis; solo si la venta se concreta, el que vende paga una comisión. ' +
  'Cuando recomiendes alguna, respondé en "pregunta", con "agencia": true, y poné en "canales" cuáles mostrar (catalogo, mail, instagram, conecta): los botones los mostramos nosotros, vos no escribas links. ' +
  'Guía: quiere comprar → catalogo y mail; quiere vender pero sigue usando el auto → conecta; busca un auto puntual que no tenemos → conecta y mail; pregunta por redes o quiere ver cómo trabajamos → instagram. ' +
  'La correa de distribución se cambia en general a los 60.000 km o a los 5 años, lo que pase primero (algunos motores aguantan más): a un auto que tiene menos que eso ' +
  'no lo mandes a revisar ni a cambiar la correa, salvo que lo que cuenta apunte claramente ahí. ';
// Qué se cotiza por mensaje y qué hay que llevar al taller para que lo vean
const GUIA_COTIZABLE = ' "cotizable": poné true SOLO si el trabajo está definido y un taller puede dar un precio por mensaje sin ver el auto. ' +
  'Sí se cotiza: service (lo hacen los talleres oficiales), cambio de aceite y filtros (lubricentros), neumáticos, batería, pastillas o discos de freno, ' +
  'alineación y balanceo (gomerías), lámparas, escobillas, kit de distribución, embrague, cristales, polarizado, pulido, lavado, ' +
  'tapizado (por fotos), sacabollos y pintura (por fotos), instalación de un equipo de GNC (rubro gnc), cerrajería. ' +
  'NO se cotiza (cotizable false, se le muestra una lista de talleres): ESCAPE (hay que revisarlo en persona), reparación de un equipo de GNC que ya tiene, ' +
  'ruidos, pérdidas de aceite o agua, humo, luces del tablero, no arranca, vibraciones, se recalienta, olores, nafta, ' +
  'fallas que van y vienen, o si el cliente no sabe qué tiene.';
// Fotos: si al taller le sirven, Fini lo dice en el campo "fotos" y la app le pide al cliente que las suba ahí mismo (le llegan al taller con el pedido)
const GUIA_FOTOS = ' "fotos": si al taller le sirven fotos para cotizar o entender el problema (golpes, chapa, pintura, paragolpes, rayones, ópticas, cristales, tapizado, llantas, ' +
  'pérdidas que se ven, una luz del tablero, la medida del neumático), decí en UNA frase corta qué fotos sacar (ej: una de frente al paragolpe y otra de cerca del golpe). ' +
  'Si no hacen falta, dejalo vacío. NUNCA pidas fotos en una pregunta: pedilas solo en este campo. ';
const SIS_PROBLEMA = BASE_INFI + GUIA_RUBRO + GUIA_COTIZABLE + GUIA_FOTOS +
  'Analizá lo que cuenta el cliente y la foto si hay (por ejemplo una luz del tablero). ' +
  'Si te falta un dato clave para saber qué es o qué tan grave es, hacé UNA pregunta corta con 2 a 4 opciones para tocar. ' +
  'Si dudás de la gravedad, elegí la más alta. Si hay riesgo (humo, fuego, frenos, temperatura, luz de aceite en rojo), ' +
  'la seguridad va primero: qué hacer ya y qué NO hacer (por ejemplo, si sale vapor no abrir el capot ni el radiador porque quema). ' +
  'Sé MUY breve y directa: nada de introducciones, repeticiones ni explicaciones largas. Qué puede ser, qué hacer ahora y el próximo paso. ' +
  'Respondé SOLO JSON, uno de estos dos: ' +
  '{"pregunta":"...","opciones":["...","..."]} o {"titulo":"frase corta","explicacion":"qué puede ser, UNA sola oración de máximo 20 palabras, sin rodeos ni tecnicismos",' +
  '"seguridad":"solo si hay riesgo: qué hacer o no hacer ahora, máximo 2 frases cortas; si no hay riesgo, vacío","queHacer":"el siguiente paso concreto, una frase de máximo 15 palabras",' +
  '"urgencia":"alta|media|baja","tipoTaller":"' + TALLERES + '","bomberos":true o false,"cotizable":true o false,"trabajoTaller":"qué tiene que revisar o cotizar el taller, escrito como acción en infinitivo que sigue a la palabra necesita (ej: revisar un ruido en el motor), máximo 12 palabras, SIN nombrar el auto",' +
  '"resumenCliente":"el problema contado en primera persona, como se lo escribiría el cliente a un taller por WhatsApp, en castellano rioplatense, 1 o 2 oraciones, sin nombrar el auto (ej: después de que me hicieron la distribución, el auto anduvo bien un tiempo y ahora tira humo azulado y tiene poca fuerza)"}';
const SIS_PRESUPUESTO = BASE_INFI + GUIA_RUBRO + GUIA_COTIZABLE + GUIA_FOTOS +
  'El cliente quiere pedir presupuesto para un trabajo que ya sabe (por ejemplo, cambiar neumáticos). ' +
  'Si falta un dato clave para que un taller pueda cotizar (marca preferida, cantidad, medida, para cuándo), ' +
  'hacé UNA pregunta corta con opciones. La medida de los neumáticos la podés leer de una foto del costado del neumático, o te la puede escribir el cliente (ej: 215/60 R16). ' +
  'La medida NO es obligatoria: si preguntás por ella, una de las opciones tiene que ser "No la sé, que la averigüe el taller". ' +
  'Si el cliente no la sabe o no puede mandar la foto, no insistas ni vuelvas a preguntarla: seguí, y en detalle y trabajoTaller aclará "medida a confirmar por el taller". ' +
  'Respondé SOLO JSON, uno de estos dos: {"pregunta":"...","opciones":["...","..."]} o ' +
  '{"titulo":"el trabajo en pocas palabras","detalle":"todo lo que el taller necesita saber para cotizar","tipoTaller":"' + TALLERES + '","cotizable":true o false,' +
  '"trabajoTaller":"el pedido para el taller escrito como acción en infinitivo que sigue a la palabra necesita (ej: cambiar 4 neumáticos Michelin 215/60 R16), máximo 15 palabras, SIN nombrar el auto",' +
  '"mantenimiento":"service si es el service completo, distribucion si es el cambio de kit de distribución, cubiertas si es cambiar los neumáticos por desgaste o edad; vacío en cualquier otro caso","fotos":"..."}';
// Fini única: primero decide qué es. Si cuenta algo que le pasa al auto, es un problema; si ya sabe qué trabajo quiere, es un presupuesto.
const SIS_INFI = SIS_PROBLEMA.replace('Respondé SOLO JSON', 'En el resultado final poné "clase": "problema" si el cliente cuenta algo que le pasa al auto (síntoma, ruido, luz, golpe que no sabe cómo se arregla), ' +
  'o "presupuesto" si ya sabe qué trabajo quiere (ej: cambiar los 4 neumáticos, hacer el service, arreglar el paragolpe). En un presupuesto: urgencia baja, seguridad vacía, ' +
  'explicacion es lo que el taller necesita saber para cotizar, y "mantenimiento" es service, distribucion o cubiertas si corresponde (si no, vacío). ' +
  'Si es un presupuesto de neumáticos y falta la medida, podés preguntarla UNA vez con la opción "No la sé, que la averigüe el taller". Respondé SOLO JSON') +
  ' Agregá siempre "clase" y "fotos" al resultado final.';
const SIS_TABLERO = 'Leés el tablero de un auto en una foto. Buscá el kilometraje TOTAL (odómetro, a veces dice ODO o TOTAL). ' +
  'NO confundas con el parcial (TRIP, Trip A, Trip B), que suele ser un número chico con decimales. ' +
  'Si solo se ve el parcial, o no se ve ningún número, devolvé km 0 y en nota decile al cliente qué hacer, en castellano rioplatense ' +
  '(por ejemplo: "Tocá el botón del tablero hasta que aparezca el total" o "Poné el auto en contacto, con el tablero apagado no se ve").';

// ================== USUARIOS Y PERFIL ==================
async function asegurarUsuario(email) {
  await q(db().from('usuarios').upsert({ email }, { onConflict: 'email', ignoreDuplicates: true }));
}

async function idsDeMisAutos(email) {
  return (await q(db().from('auto_usuarios').select('auto_id').eq('email', email))).map(x => x.auto_id);
}

// El usuario (la primera vez se crea)
async function usuarioDe(email) {
  let u = await q(db().from('usuarios').select('*').eq('email', email).maybeSingle());
  if (!u) { await asegurarUsuario(email); u = (await q(db().from('usuarios').select('*').eq('email', email).maybeSingle())) || {}; }
  return u;
}
// Una consulta opcional: si falla (tabla que todavía no está, etc.) la app sigue andando
const opcional = p => Promise.resolve(p).then(r => r || { data: [] }, e => { console.error('inicio (opcional)', e); return { data: [] }; });

export async function inicio(email) {
  // Velocidad: todo lo que no depende de otra cosa se pide a la vez, no una consulta atrás de la otra
  const [u, , todos, acc] = await Promise.all([
    usuarioDe(email),
    revisarVencidos().catch(e => console.error('revisarVencidos', e)),
    misAutos(email),
    accidenteAbierto(email)
  ]);
  const autos = todos.filter(ACTIVO), archivados = todos.filter(a => !ACTIVO(a));
  const ids = autos.map(a => a.id);
  const nada = { data: [] };
  const casosDe = cols => q(db().from('casos').select(cols).in('auto_id', ids).in('estado', ['cotizando', 'listo', 'elegido']).order('fecha', { ascending: false }).limit(50));
  const [tp, fr, sp, casos, cu] = await Promise.all([
    // Traspasos pendientes (el comprador todavía no aceptó)
    ids.length ? opcional(db().from('traspasos').select('id,auto_id,token,para_email,creado').in('auto_id', ids).eq('estado', 'pendiente')) : nada,
    // Foto de cada auto (opcional): vive en el lugar privado de fotos, en autos/<id>.jpg. Un solo pedido para todos los autos
    opcional(db().storage.from('fotos').createSignedUrls([rutaFotoUsuario(email), ...ids.map(rutaFotoAuto)], 3600)),
    // Cotizaciones de seguro
    ids.length ? opcional(db().from('seguro_pedidos').select('id,auto_id,estado,cotizado_en,creado').in('auto_id', ids).order('creado', { ascending: false })) : nada,
    ids.length ? casosDe('id,auto_id,tipo,titulo,estado,modo,vence,calificacion,fecha,mantenimiento,cotizaciones(count)')
      .catch(e => /column|schema cache/i.test(e.message || '') ? casosDe('id,auto_id,tipo,titulo,estado,modo,vence,calificacion,fecha,cotizaciones(count)') : Promise.reject(e)) : [],
    // Con quién está compartido cada auto
    ids.length ? opcional(db().from('auto_usuarios').select('auto_id,email,creado').in('auto_id', ids)) : nada
  ]);
  for (const a of autos) {
    const filas = (cu.data || []).filter(r => r.auto_id === a.id), yo = filas.find(r => r.email === email);
    // Puede quitar a alguien quien está en el auto desde antes que esa persona (el que lo invitó, no al revés)
    a.compartidoCon = filas.filter(r => r.email !== email).map(r => ({ email: r.email, puedoQuitar: !!yo && new Date(yo.creado) < new Date(r.creado) }));
  }
  for (const a of autos) {
    const x = (tp.data || []).find(r => r.auto_id === a.id); a.traspaso = x ? { id: x.id, token: x.token, paraEmail: x.para_email || '', fecha: fd(x.creado) } : null;
    const y = (fr.data || []).find(r => r && r.path === rutaFotoAuto(a.id) && !r.error); a.fotoUrl = y && y.signedUrl ? y.signedUrl : '';
  }
  for (const a of autos) { const x = (sp.data || []).find(r => r.auto_id === a.id); a.seguroPedido = x ? { id: x.id, estado: x.estado === 'revision' ? 'pedido' : x.estado, cotizadoDias: x.cotizado_en ? Math.round((Date.now() - new Date(x.cotizado_en)) / 864e5) : null } : null; }
  const activos = casos.map(c => ({ c, n: (c.cotizaciones && c.cotizaciones[0] && c.cotizaciones[0].count) || 0 }))
    .filter(({ c, n }) => c.estado === 'cotizando' || (c.estado === 'listo' && (n || (c.modo === 'lista' && Date.now() - new Date(c.fecha) < 3 * 864e5))) || (c.estado === 'elegido' && !c.calificacion))
    .map(({ c, n }) => {
      let t, grupo;
      if (c.estado === 'cotizando') { grupo = 'esperando'; t = n + ' respuestas · cierra el ' + f(c.vence); }
      else if (c.estado === 'listo') { grupo = 'listo'; t = c.modo === 'lista' ? 'Talleres cerca de tu casa' : n + ' cotizaciones'; }
      else { grupo = 'calificar'; t = 'Calificá el taller'; }
      return { id: c.id, titulo: c.titulo, estadoTexto: t, grupo, modo: c.modo, venceMs: c.vence ? new Date(c.vence).getTime() : 0 };
    });
  // Si ya hay un pedido en marcha para ese mantenimiento, no se le sigue recomendando "pedí presupuestos"
  const idsActivos = new Set(activos.map(x => x.id));
  for (const a of autos) {
    const ya = casos.filter(c => idsActivos.has(c.id) && c.auto_id === a.id).map(c => c.mantenimiento || (c.tipo === 'service' ? 'service' : ''));
    a.recs = (a.recs || []).filter(r => !ya.includes(r.tipo));
  }
  return {
    email,
    perfil: { nombre: u.nombre || '', mecanicoNombre: u.mecanico_nombre || '', mecanicoTel: u.mecanico_tel || '',
      seguroNombre: u.seguro_nombre || '', seguroTel: u.seguro_tel || '',
      licenciaVence: u.licencia_vence ? String(u.licencia_vence).slice(0, 10) : '', licenciaDias: diasHasta(u.licencia_vence),
      fotoUrl: (x => x && x.signedUrl ? x.signedUrl : '')((fr.data || []).find(r => r && r.path === rutaFotoUsuario(email) && !r.error)),
      // Contacto de confianza (por si tiene un accidente). contactoOk: la base ya tiene dónde guardarlo
      contactoOk: 'contacto_tel' in u, contactoNombre: u.contacto_nombre || '', contactoTel: u.contacto_tel || '' },
    accOk: acc.ok, accidente: vistaAccidente(acc.a),
    autos, archivados: archivados.map(a => ({ id: a.id, marca: a.marca, modelo: a.modelo, anio: a.anio, patente: a.patente, kmUltimo: a.kmUltimo, estado: a.estado, archivadoEn: a.archivadoEn, ultimaLectura: a.ultimaLectura })),
    activos, admin: esAdmin(email)
  };
}

// Vencimientos: la VTV es de un auto, la licencia es de la persona. Fecha vacía = borrar.
export async function guardarVencimiento(email, d) {
  d = d || {};
  const tipo = ['licencia', 'seguro'].includes(d.tipo) ? d.tipo : 'vtv';
  let fecha = String(d.fecha || '').trim();
  if (fecha) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(new Date(fecha + 'T12:00:00Z'))) aviso('Revisá la fecha');
    const dias = diasHasta(fecha);
    if (dias < -366 || dias > 365 * 15) aviso('Esa fecha no parece correcta. Revisala');
  } else fecha = null;
  let r;
  if (tipo === 'vtv' || tipo === 'seguro') {
    await autoDe(email, d.autoId);
    r = tipo === 'vtv' ? await db().from('autos').update({ vtv_vence: fecha, aviso_vtv: '' }).eq('id', d.autoId)
      : await db().from('autos').update({ seguro_vence: fecha, aviso_seguro: '' }).eq('id', d.autoId);
  } else {
    await asegurarUsuario(email);
    r = await db().from('usuarios').update({ licencia_vence: fecha, aviso_licencia: '' }).eq('email', email);
  }
  if (r.error) { console.error('vencimientos (falta correr el SQL nuevo)', r.error.message); aviso('Esta función se está activando. Probá de nuevo en un rato'); }
  return inicio(email);
}

// ================== PATENTE (el impuesto): cuándo vence la próxima cuota ==================
// ok: la base ya tiene dónde guardar esto (si no, la app muestra la patente como antes, sin fechas)
function vistaPatente(a, congelado) {
  if (!('patente_aviso' in a) || congelado) return { ok: false };
  const p = proximaPatente(a, hoyISO()), c = p.cuota;
  return { ok: true, modo: p.modo, avisar: p.avisar, cada: Number(a.patente_cada) || 0,
    cuota: c ? { n: c.n, total: c.total, vence: c.vence, dias: c.dias } : null };
}
async function autoConPatente(email, autoId) {
  const a = await autoDe(email, autoId);
  if (!('patente_aviso' in a)) aviso('Esta función se está activando. Probá de nuevo en un rato');
  return a;
}
// "Ya la pagué": esa cuota deja de estar pendiente y la app pasa a la siguiente
export async function patentePagada(email, autoId) {
  const a = await autoConPatente(email, autoId), p = proximaPatente(a, hoyISO());
  if (!p.cuota) aviso('No tenemos ninguna cuota pendiente de este auto');
  await q(db().from('autos').update({ patente_paga_hasta: p.cuota.vence }).eq('id', a.id));
  return inicio(email);
}
// Avisar o no (por ejemplo, si la tiene en débito automático)
export async function patenteAviso(email, autoId, avisar) {
  const a = await autoConPatente(email, autoId);
  await q(db().from('autos').update({ patente_aviso: avisar ? '' : 'no' }).eq('id', a.id));
  return inicio(email);
}
// Cargar a mano cuándo vence (municipios, otras provincias, o si el calendario oficial todavía no está). cada = 0 lo borra.
export async function patenteMano(email, autoId, d) {
  d = d || {};
  const a = await autoConPatente(email, autoId), cada = Number(d.cada) || 0;
  if (!cada) { await q(db().from('autos').update({ patente_prox: null, patente_cada: 0 }).eq('id', a.id)); return inicio(email); }
  if (![1, 2, 3, 6, 12].includes(cada)) aviso('Elegí cada cuánto se paga');
  const prox = String(d.prox || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(prox) || isNaN(new Date(prox + 'T12:00:00Z'))) aviso('Poné la fecha del próximo vencimiento');
  const dias = diasHasta(prox);
  if (dias < -60 || dias > 400) aviso('Revisá la fecha: tiene que ser el próximo vencimiento');
  await q(db().from('autos').update({ patente_prox: prox, patente_cada: cada, patente_paga_hasta: null, aviso_patente: '' }).eq('id', a.id));
  return inicio(email);
}

// Dónde está radicado el auto (para mandarlo a pagar la patente a ARBA o a AGIP)
export async function guardarRadicacion(email, d) {
  d = d || {};
  const r = ['capital', 'provincia', 'otro'].includes(d.radicacion) ? d.radicacion : '';
  await autoDe(email, d.autoId);
  const { error } = await db().from('autos').update({ radicacion: r }).eq('id', d.autoId);
  if (error) { console.error('radicacion (falta correr el SQL nuevo)', error.message); aviso('Esta función se está activando. Probá de nuevo en un rato'); }
  return inicio(email);
}

// ---------------- Seguro: cotización con el productor de la agencia ----------------
// Paso 1: el cliente pide cotizaciones. Al productor (SEGURO_BROKER_EMAIL) le llegan solo los datos del auto y del titular, SIN contacto del cliente.
//         El productor responde un PDF a la agencia (reply-to = SEGURO_REPLY_TO o el primer admin) y Hernán lo sube en el panel.
// Paso 2: el cliente ve el PDF en la app. Si quiere más info o asegurar, toca el botón: ahí recién se le pasan su teléfono y mail al productor ("de parte de Autoinfinity").
const corto = id => String(id).slice(0, 8).toUpperCase();
const destinosBroker = () => { const para = (env('SEGURO_BROKER_EMAIL') || '').split(',').map(x => x.trim()).filter(Boolean); return para.length ? para : admins(); };
const respondeA = () => env('SEGURO_REPLY_TO') || admins()[0] || undefined;

async function ultimoPedidoSeguro(autoId) {
  const r = await db().from('seguro_pedidos').select('*').eq('auto_id', autoId).order('creado', { ascending: false }).limit(1);
  if (r.error) { console.error('seguro_pedidos (falta correr el SQL nuevo)', r.error.message); aviso('Esta función se está activando. Probá de nuevo en un rato'); }
  return (r.data || [])[0] || null;
}

export async function pedirCotizacionSeguro(email, d) {
  d = d || {};
  if (!d.aceptado) aviso('Tenés que aceptar que le pasemos los datos de tu auto y tu nombre al productor de seguros');
  const a = await autoDe(email, d.autoId);
  const titular = String(d.titular || '').trim().slice(0, 80);
  if (titular.split(/\s+/).filter(Boolean).length < 2) aviso('Poné nombre y apellido del titular del auto');
  const nacimiento = String(d.nacimiento || '').trim();
  if (nacimiento && (!/^\d{4}-\d{2}-\d{2}$/.test(nacimiento) || isNaN(new Date(nacimiento + 'T12:00:00Z')))) aviso('Revisá la fecha de nacimiento');
  const ciudad = String(d.ciudad || '').trim().slice(0, 80);
  if (ciudad.length < 3) aviso('Poné la ciudad o localidad donde vive el titular');
  const cp = String(d.cp || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^([A-Z]?\d{4}[A-Z]{0,3})$/.test(cp)) aviso('Revisá el código postal (por ejemplo 1636)');
  const prev = await ultimoPedidoSeguro(a.id);
  if (prev && (prev.estado === 'pedido' || prev.estado === 'revision')) aviso('Ya pedimos tus cotizaciones. Apenas lleguen te avisamos por mail');
  // El límite de 30 días no corre para el administrador, así puede probar el circuito las veces que quiera
  if (!esAdmin(email) && prev && prev.cotizado_en && Date.now() - new Date(prev.cotizado_en).getTime() < 30 * 864e5) aviso('Ya tenés una cotización de los últimos 30 días para este auto. Mirala en la app');
  // Pedido de prueba (solo el administrador): todo funciona igual, pero los mails del productor le llegan al administrador
  const prueba = !!d.prueba && esAdmin(email);
  const fila = await q(db().from('seguro_pedidos').insert({ email, auto_id: a.id, titular, nacimiento, cobertura: prueba ? 'prueba' : '' }).select().single());
  const auto = lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio;
  const cuerpo = 'Pedido de cotización de seguro #' + corto(fila.id) + ' (Autoinfinity). Por favor respondé a este mail con el PDF de las cotizaciones (compañías y tipos de cobertura).\n\n' +
    'Titular: ' + titular + '\n' + (nacimiento ? 'Fecha de nacimiento: ' + nacimiento.split('-').reverse().join('/') + '\n' : '') + '\n' +
    'Auto: ' + auto + '\nPatente: ' + (a.patente || '(sin cargar)') + '\nDirección: ' + (a.direccion || '(sin cargar)') + '\nCiudad / localidad: ' + ciudad + '\nCódigo postal: ' + cp + '\n\n' +
    'Cotizar todas las coberturas (terceros, terceros completo y todo riesgo), con todas las compañías.\n' +
    (a.seguro_vence ? 'Su seguro actual vence: ' + String(a.seguro_vence).slice(0, 10) + '\n' : '') +
    '\nEl cliente todavía no pidió que lo contacten: primero mandanos las cotizaciones y, si le interesa, te pasamos sus datos de contacto.';
  const ok = await mandarMail({ to: prueba ? admins() : destinosBroker(), subject: (prueba ? '(PRUEBA, no se mandó al productor) ' : '') + 'Cotizar seguro #' + corto(fila.id) + ': ' + auto + (a.patente ? ' (' + a.patente + ')' : ''), text: cuerpo, replyTo: respondeA() });
  if (!ok) { await db().from('seguro_pedidos').delete().eq('id', fila.id); aviso('No pude mandar el pedido ahora. Probá de nuevo en un rato'); }
  if (env('SEGURO_BROKER_EMAIL') && !prueba) await mandarMail({ to: admins(), subject: '(copia) Cotizar seguro #' + corto(fila.id) + ': ' + auto, text: 'Cliente: ' + email + '\n\n' + cuerpo });
  await mandarMail({ to: [email], subject: 'Pedimos cotizaciones de seguro para tu ' + auto,
    text: 'Hola! Le pedimos cotizaciones a nuestro productor de seguros para tu ' + auto + '. Apenas las tengamos te avisamos por mail y las ves en la app. No tiene costo ni compromiso.' + FIRMA });
  return inicio(email);
}

export async function verCotizacionSeguro(email, id) {
  const p = await q(db().from('seguro_pedidos').select('*').eq('id', id).maybeSingle());
  if (!p || !p.pdf || !['cotizado', 'contacto'].includes(p.estado)) aviso('Todavía no hay cotización');
  await autoDe(email, p.auto_id);
  const l = p.lectura || {};
  // Con las opciones leídas el cliente ve el comparador y NO el PDF. Sin opciones (no se pudo leer), ve el PDF
  if (l.opciones && l.opciones.length) return { opciones: opcionesPublicas(l.opciones), fecha: l.fecha || String(p.cotizado_en || '').slice(0, 10), elegida: l.elegida == null ? null : l.elegida };
  return { url: await linkFotoPrivada(p.pdf) };
}

const publicarSolo = () => /^(si|sí|true|1)$/i.test(env('SEGURO_PUBLICAR_SOLO') || '');
const faltaLectura = r => r.error && /lectura/.test(r.error.message || '');

// La IA lee el PDF y el control automático compara cada precio con el texto del PDF
async function leerCotizacion(buf) {
  let l;
  try { l = await leerPdfSeguro(buf); }
  catch (e) { console.error('Lectura del PDF de seguro', e); return { opciones: [], control: { ok: false, verificadas: 0, total: 0, avisos: [] }, error: 'No pude leer el PDF (' + (e.name === 'TimeoutError' ? 'tardó demasiado' : 'falló la lectura') + '). Tocá "Leer de nuevo".' }; }
  const c = controlarOpciones(l.opciones, await textoPdf(buf));
  return { broker: l.broker, fecha: l.fecha, opciones: c.opciones, control: c.control };
}

async function avisarCotizacionLista(p) {
  const a = await q(db().from('autos').select('marca,modelo').eq('id', p.auto_id).single());
  await mandarMail({ to: [p.email], subject: 'Ya están tus cotizaciones de seguro',
    text: 'Hola! Ya tenés las cotizaciones de seguro para tu ' + lindo(a.marca + ' ' + a.modelo) + '. Entrá a la app, en "Seguro", y compará las opciones de cada compañía. Si alguna te interesa, tocá "Me interesa" y el productor te contacta.\n\n' + appUrl() + FIRMA });
}

// Guarda lo leído. Si está prendido SEGURO_PUBLICAR_SOLO y el control dio todo bien, se publica sin esperar a Hernán
async function guardarLectura(p, lectura) {
  const sola = publicarSolo() && lectura.control && lectura.control.ok && lectura.opciones.length > 0;
  const cambios = sola ? { lectura: { ...lectura, publico: 'sola' }, estado: 'cotizado', cotizado_en: new Date().toISOString() } : { lectura, estado: 'revision' };
  await q(db().from('seguro_pedidos').update(cambios).eq('id', p.id));
  if (sola) {
    await avisarCotizacionLista(p);
    await mandarMail({ to: admins(), subject: 'Cotización de seguro #' + corto(p.id) + ' publicada sola',
      text: 'Se publicó sin revisión la cotización #' + corto(p.id) + ' (' + p.email + '): ' + lectura.opciones.length + ' opciones, todas coinciden con el PDF.\n\n' +
        lectura.opciones.map(textoOpcion).join('\n') });
  }
}

// Hernán sube el PDF que le mandó el productor (desde el panel). La IA lo lee y queda para revisar
export async function subirCotizacionSeguro(email, id, base64) {
  soloAdmin(email);
  const p = await q(db().from('seguro_pedidos').select('*').eq('id', id).maybeSingle());
  if (!p) aviso('Pedido no encontrado');
  if (!['pedido', 'revision'].includes(p.estado)) aviso('Esa cotización ya está publicada');
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (buf.length < 100 || buf.slice(0, 4).toString() !== '%PDF') aviso('Ese archivo no es un PDF');
  if (buf.length > 3 * 1024 * 1024) aviso('El PDF pesa más de 3 MB. Comprimilo y probá de nuevo');
  const ruta = 'seguros/' + p.auto_id + '/' + crypto.randomUUID() + '.pdf';
  const subir = () => db().storage.from('fotos').upload(ruta, buf, { contentType: 'application/pdf', upsert: true });
  let { error } = await subir();
  if (error) {   // el lugar de las fotos nació aceptando solo JPG: le sumamos PDF (sigue privado) y probamos de nuevo
    console.error('Storage', error);
    const r = await db().storage.updateBucket('fotos', { public: false, fileSizeLimit: 3145728, allowedMimeTypes: ['image/jpeg', 'application/pdf'] });
    if (r.error) console.error('Storage bucket', r.error);
    ({ error } = await subir());
  }
  if (error) { console.error('Storage', error); aviso('No pude guardar el PDF. Probá de nuevo'); }
  // Primero queda guardado el PDF (por si la lectura tarda o falla); después se lee
  const r = await db().from('seguro_pedidos').update({ pdf: ruta, estado: 'revision', lectura: { opciones: [], leyendo: true } }).eq('id', id);
  if (faltaLectura(r)) {   // todavía no está el SQL nuevo: como antes, el cliente ve el PDF
    await q(db().from('seguro_pedidos').update({ pdf: ruta, estado: 'cotizado', cotizado_en: new Date().toISOString() }).eq('id', id));
    await avisarCotizacionLista(p);
    return { ...(await panelAdmin(email)), avisoSeguro: 'Falta correr el SQL nuevo en Supabase: por ahora el cliente ve el PDF, sin el comparador.' };
  }
  if (r.error) throw new Error(r.error.message);
  await db().from('uso_ia').insert({ email, tipo: 'seguro_pdf' });
  await guardarLectura(p, await leerCotizacion(buf));
  return panelAdmin(email);
}

async function pedidoEnRevision(id) {
  const p = await q(db().from('seguro_pedidos').select('*').eq('id', id).maybeSingle());
  if (!p || !p.pdf) aviso('Pedido no encontrado');
  if (p.estado !== 'revision') aviso('Esa cotización ya está publicada');
  return p;
}

// Vuelve a leer el PDF ya guardado (si la primera lectura falló o salió mal)
export async function releerCotizacionSeguro(email, id) {
  soloAdmin(email);
  const p = await pedidoEnRevision(id);
  const { data, error } = await db().storage.from('fotos').download(p.pdf);
  if (error || !data) { console.error('Storage', error); aviso('No pude abrir el PDF guardado. Subilo de nuevo'); }
  await db().from('uso_ia').insert({ email, tipo: 'seguro_pdf' });
  await guardarLectura(p, await leerCotizacion(Buffer.from(await data.arrayBuffer())));
  return panelAdmin(email);
}

// Hernán mira el PDF original para comparar
export async function verPdfSeguroAdmin(email, id) {
  soloAdmin(email);
  const p = await q(db().from('seguro_pedidos').select('pdf').eq('id', id).maybeSingle());
  if (!p || !p.pdf) aviso('Ese pedido no tiene PDF');
  return { url: await linkFotoPrivada(p.pdf) };
}

// Hernán revisó (y corrigió si hacía falta) y publica: recién ahora lo ve el cliente
export async function publicarCotizacionSeguro(email, id, d) {
  soloAdmin(email);
  d = d || {};
  const p = await pedidoEnRevision(id);
  const opciones = limpiarOpciones(d.opciones);
  if (!opciones.length && !d.soloPdf) aviso('No hay ninguna opción con compañía y precio. Corregilas, o publicá solo el PDF');
  const l = p.lectura || {};
  await q(db().from('seguro_pedidos').update({ lectura: { broker: l.broker || '', fecha: l.fecha || '', opciones, control: l.control || null, publico: email },
    estado: 'cotizado', cotizado_en: new Date().toISOString() }).eq('id', id));
  await avisarCotizacionLista(p);
  return panelAdmin(email);
}

// Paso 2: el cliente quiere más info o asegurar. Recién acá el productor recibe su contacto
export async function pedirMasInfoSeguro(email, d) {
  d = d || {};
  if (!d.aceptado) aviso('Tenés que aceptar que le pasemos tu contacto al productor de seguros');
  const p = await q(db().from('seguro_pedidos').select('*').eq('id', d.id).maybeSingle());
  if (!p || p.estado === 'pedido' || p.estado === 'revision') aviso('Todavía no hay cotización');
  const a = await autoDe(email, p.auto_id);
  if (p.estado === 'contacto') aviso('Ya le pasamos tus datos al productor. Te va a contactar');
  const tel = String(d.telefono || '').replace(/[^\d+ ()-]/g, '').trim().slice(0, 30);
  if (tel.replace(/\D/g, '').length < 8) aviso('Poné un teléfono para que el productor te pueda llamar');
  const u = await asegurarUsuario(email);
  const auto = lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio;
  const ops = (p.lectura && p.lectura.opciones) || [];
  const elegida = d.opcion == null || d.opcion === '' ? null : Number(d.opcion);
  const op = elegida != null ? ops[elegida] : null;
  if (elegida != null && !op) aviso('Esa opción ya no está. Volvé a abrir las cotizaciones');
  const cuerpo = 'Hola! Te escribo de parte de Autoinfinity. El cliente del pedido #' + corto(p.id) + ' vio tus cotizaciones y quiere más información o asegurar. ' +
    'Ya tiene el contacto tuyo: por favor escribile o llamalo directamente. Respondiendo este mail le escribís a él.\n\n' +
    'Titular: ' + p.titular + '\nMail: ' + email + '\nTeléfono / WhatsApp: ' + tel + '\n' + (u && u.nombre ? 'Nombre en la app: ' + u.nombre + '\n' : '') +
    'Auto: ' + auto + ' · patente ' + (a.patente || '(sin cargar)') + '\n' +
    (op ? 'Le interesa: ' + textoOpcion(op) + '\n' : '') +
    '\nEl cliente llega a través de Autoinfinity, por lo que corresponde la comisión que tenemos acordada por esta operación.';
  const prueba = p.cobertura === 'prueba';
  const ok = await mandarMail({ to: prueba ? admins() : destinosBroker(), subject: (prueba ? '(PRUEBA, no se mandó al productor) ' : '') + 'Cliente de Autoinfinity quiere asegurar #' + corto(p.id) + ': ' + auto, text: cuerpo, replyTo: email });
  if (!ok) aviso('No pude mandar el pedido ahora. Probá de nuevo en un rato');
  if (env('SEGURO_BROKER_EMAIL') && !prueba) await mandarMail({ to: admins(), subject: '(copia) Cliente quiere asegurar #' + corto(p.id), text: cuerpo, replyTo: email });
  await q(db().from('seguro_pedidos').update({ estado: 'contacto', telefono: tel, contacto_en: new Date().toISOString(), ...(op ? { lectura: { ...p.lectura, elegida } } : {}) }).eq('id', p.id));
  await mandarMail({ to: [email], subject: 'El productor de seguros te va a contactar',
    text: 'Hola! Le pasamos tu contacto al productor de seguros. Te va a escribir o llamar al ' + tel + ' de parte de Autoinfinity para seguir con la cotización que elegiste.' + FIRMA });
  return inicio(email);
}

export async function guardarPerfil(email, d) {
  await asegurarUsuario(email);
  const antes = (await q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle())) || {};
  if (!antes.nombre && String(d.nombre || '').trim()) await avisarMovimiento(email, 'Nuevo usuario: ' + String(d.nombre).trim().slice(0, 80), 'Se registró en la app.');
  await q(db().from('usuarios').update({
    nombre: String(d.nombre || '').slice(0, 80), mecanico_nombre: String(d.mecanicoNombre || '').slice(0, 80),
    mecanico_tel: String(d.mecanicoTel || '').slice(0, 30), seguro_nombre: String(d.seguroNombre || '').slice(0, 80),
    seguro_tel: String(d.seguroTel || '').slice(0, 30)
  }).eq('email', email));
  if (d.contactoTel !== undefined || d.contactoNombre !== undefined) {
    try { await q(db().from('usuarios').update({ contacto_nombre: String(d.contactoNombre || '').trim().slice(0, 80), contacto_tel: String(d.contactoTel || '').trim().slice(0, 30) }).eq('email', email)); }
    catch (e) { console.error('contacto de confianza', e); }
  }
  return inicio(email);
}

// ================== "TUVE UN ACCIDENTE" ==================
// Cuando alguien usa esa pantalla (llama, manda su ubicación o pide que se lo recordemos) se anota la fecha. Sirve para dos pendientes:
// la denuncia en el seguro (hay 72 horas) y, a los 5 días, ofrecerle presupuestos para arreglar el auto. La ubicación no pasa por acá ni se guarda.
const ACC_DIAS_ARREGLO = 5, ACC_DIAS_DENUNCIA = 30, ACC_DIAS_MAX = 60, ACC_MISMO_DIAS = 7;
async function accidenteAbierto(email) {
  try {
    const filas = await q(db().from('accidentes').select('*').eq('email', email).eq('estado', 'abierto').order('creado', { ascending: false }).limit(1));
    return { ok: true, a: filas[0] || null };
  } catch (e) { return { ok: false, a: null }; } // la tabla todavía no está: la app sigue andando sin los pendientes
}
function vistaAccidente(a) {
  if (!a) return null;
  const dias = (Date.now() - new Date(a.creado)) / 864e5;
  if (dias > ACC_DIAS_MAX) return null;
  const horas = Math.floor(dias * 24);
  return { id: a.id, autoId: a.auto_id || '', fecha: fdc(a.creado), horas, quedan: Math.max(0, 72 - horas),
    denuncia: !a.denuncia_hecha && dias <= ACC_DIAS_DENUNCIA, arreglo: !a.arreglo_visto && dias >= ACC_DIAS_ARREGLO };
}
export async function anotarAccidente(email, autoId) {
  const { ok, a } = await accidenteAbierto(email);
  if (!ok) return { anotado: false };
  if (a && Date.now() - new Date(a.creado) < ACC_MISMO_DIAS * 864e5) return { anotado: true }; // el mismo accidente: no se anota dos veces
  const ids = await idsDeMisAutos(email);
  const auto = ids.includes(autoId) ? autoId : ids.length === 1 ? ids[0] : null;
  await q(db().from('accidentes').insert({ email, auto_id: auto }));
  return { anotado: true };
}
// que: 'denuncia' (ya la hice) · 'arreglo' o 'sinArreglo' (ya contestó si necesita arreglar) · 'no' (no tuve un accidente)
export async function resolverAccidente(email, id, que) {
  const ya = new Date().toISOString();
  const cambio = que === 'denuncia' ? { denuncia_hecha: ya } : (que === 'arreglo' || que === 'sinArreglo') ? { arreglo_visto: ya } : que === 'no' ? { estado: 'descartado' } : null;
  if (!cambio || !id) aviso('No pude guardar eso. Probá de nuevo');
  await q(db().from('accidentes').update(cambio).eq('id', id).eq('email', email));
  return inicio(email);
}
export async function guardarContacto(email, d) {
  d = d || {};
  const nombre = String(d.nombre || '').trim().slice(0, 80), tel = String(d.tel || '').trim().slice(0, 30);
  if (tel && tel.replace(/\D/g, '').length < 8) aviso('Poné el teléfono con el código de área');
  if (tel && !nombre) aviso('Poné el nombre de tu contacto');
  await asegurarUsuario(email);
  try { await q(db().from('usuarios').update({ contacto_nombre: nombre, contacto_tel: tel }).eq('email', email)); }
  catch (e) { if (/column|schema cache/i.test(e.message || '')) aviso('Esto todavía no está habilitado. Probá más tarde'); throw e; }
  return inicio(email);
}

// ================== AUTOS Y KILÓMETROS ==================
// Estado de un mantenimiento fijo (service, distribución, cubiertas) según el último que se hizo
// Correa de fábrica: si nunca se anotó un cambio y el auto todavía no llegó ni a los km ni a los años del intervalo (60.000 km o 5 años,
// o lo que diga la ficha del motor), sigue con la original y no hay nada que preguntar ni revisar. Del auto solo sabemos el año: se toma la mitad.
function correaOriginal(a, est, iv) {
  const anio = Number(a && a.anio);
  if (!(anio > 1980)) return null;
  const nacio = anio + '-07-01';
  const edadMeses = (Date.now() - new Date(nacio + 'T12:00:00Z')) / 864e5 / 30.44;
  return est < iv.km && edadMeses < iv.meses ? nacio : null;
}
function estadoMant(tipo, filas, est, tasa, ivAuto, a) {
  let iv = (ivAuto && ivAuto[tipo]) || INTERVALOS[tipo];
  const mias = filas.filter(r => r.tipo === tipo);
  let ult = mias.filter(r => r.fecha).sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)) || String(y.creado || '').localeCompare(String(x.creado || '')) || (y.km || 0) - (x.km || 0))[0];
  let original = false;
  if (!ult && tipo === 'distribucion') { const n = correaOriginal(a, est, iv); if (n) { ult = { fecha: n, km: 0 }; original = true; } }
  if (!ult) return { tipo, estado: mias.length ? 'nose' : 'sinDato', ivKm: iv.km, ivMeses: iv.meses };
  // Neumáticos cambiados en parte ("solo los 2 de adelante; los otros: pronto / bien / no sé"): el aviso se guía por los más gastados
  const par = tipo === 'cubiertas' ? PARCIAL_RE.exec(ult.nota || '') : null;
  if (par && par[2] === 'no sé') return { tipo, estado: 'nose', parcial: par[1], cuales: OTROS_NEUM[par[1]] || 'los otros neumáticos',
    ultimaFecha: fd(ult.fecha + 'T12:00:00Z'), ultimoKm: ult.km, ivKm: iv.km, ivMeses: iv.meses };
  if (par && par[2] === 'bien') iv = { ...iv, km: Math.min(iv.km, 20000), meses: Math.min(iv.meses, 24) };   // los viejos duran menos: control antes
  // Si fue una revisión ("en la gomería me dijeron que las cambie a los X km o en tal fecha"), manda lo que dijeron ellos
  const rev = ult.fuente === 'revision' || (par && par[2] === 'pronto');
  const proximoKm = rev ? (ult.proximo_km != null ? ult.proximo_km : null) : (ult.km != null ? ult.km + iv.km : null);
  const proxFecha = rev ? (ult.proxima_fecha ? new Date(ult.proxima_fecha + 'T12:00:00Z') : null) : sumarMeses(ult.fecha, iv.meses);
  const diasFecha = proxFecha ? Math.round((proxFecha - Date.now()) / 864e5) : null;
  const faltanKm = proximoKm != null ? proximoKm - est : null;
  const diasKm = faltanKm != null ? Math.round(faltanKm / tasa) : null;
  const cand = [diasKm, diasFecha].filter(x => x != null);
  const faltanDias = cand.length ? Math.max(0, Math.min(...cand)) : null;
  const vencido = (faltanKm != null && faltanKm <= 0) || (diasFecha != null && diasFecha <= 0);
  const pronto = (faltanKm != null && faltanKm <= iv.pronto[0]) || (diasFecha != null && diasFecha <= iv.pronto[1]);
  // En una revisión de cubiertas se guarda cuáles hay que cambiar (las 4, las 2 de adelante, una, la de auxilio)
  const mc = rev && !par ? /^Revisión: cambiar ([^(]+?)(?: \(|$)/.exec(ult.nota || '') : null;
  return { tipo, estado: vencido ? 'vencido' : pronto ? 'pronto' : 'ok', revision: rev, cuales: par ? (OTROS_NEUM[par[1]] || 'los otros neumáticos') : mc ? mc[1].trim() : '',
    parcial: par ? par[1] : '', ultimaFecha: original ? null : fd(ult.fecha + 'T12:00:00Z'), ultimoKm: original ? null : ult.km,
    original, cambioAnio: original && proxFecha ? proxFecha.getUTCFullYear() : null,
    proximoKm, proximaFecha: proxFecha ? fd(proxFecha) : null, faltanKm, faltanDias, ivKm: iv.km, ivMeses: iv.meses };
}
// Neumáticos cambiados en parte. Se guarda en la nota: "Cambio de los 2 neumáticos de adelante; los otros: pronto"
const NEUM_PARCIAL = { delanteras: 'los 2 neumáticos de adelante', traseras: 'los 2 neumáticos de atrás', '1': '1 neumático' };
const OTROS_NEUM = { 'los 2 neumáticos de adelante': 'los 2 neumáticos de atrás', 'los 2 neumáticos de atrás': 'los 2 neumáticos de adelante', '1 neumático': 'los otros 3 neumáticos' };
// (desde la bitácora puede llevar al final el detalle que escribió el cliente: "...; los otros: bien · Pirelli 195/55")
const PARCIAL_RE = /^Cambio de (.+?); los otros: (bien|pronto|no sé)(?: · [\s\S]*)?$/;
const txtIntervalo = x => fmtKm(x.ivKm) + ' km o ' + (x.ivMeses % 12 ? x.ivMeses + ' meses' : x.ivMeses / 12 === 1 ? '1 año' : x.ivMeses / 12 + ' años');
// Lo que Fini le recomienda al cliente, en tono tranquilo
function recomendaciones(a, ms, est) {
  const r = [], auto = lindo(a.marca + ' ' + a.modelo);
  const s = ms.service, d = ms.distribucion, c = ms.cubiertas;
  if (s.estado === 'nose') r.push({ tipo: 'service', nivel: 'pronto', texto: 'No sabemos cuándo hiciste el último service y tu auto tiene unos ' + fmtKm(est) + ' km. Te recomendamos hacerlo ahora.' });
  else if (s.estado === 'vencido') r.push({ tipo: 'service', nivel: 'ya', texto: 'El service de tu ' + auto + ' ya está vencido (pasaron los ' + txtIntervalo(s) + '). Conviene hacerlo pronto.' });
  else if (s.estado === 'pronto') r.push({ tipo: 'service', nivel: 'pronto', texto: 'Se acerca el service de tu ' + auto + '. Podés pedir presupuestos desde ya.' });
  if (a.distribucion === 'correa') {
    if (d.estado === 'nose' && est >= d.ivKm) r.push({ tipo: 'distribucion', nivel: 'ya', texto: 'Tu auto tiene unos ' + fmtKm(est) + ' km y no sabemos si alguna vez se cambió la distribución. Conviene hacerla ahora: en estos días o este mes, sin dejar pasar el tiempo. Si la correa se corta, se rompe el motor.' });
    else if (d.estado === 'nose') r.push({ tipo: 'distribucion', nivel: 'suave', texto: 'No sabemos cuándo cambiaste la distribución. La correa se cambia cada ' + txtIntervalo(d) + ', lo que pase primero: aunque el auto tenga pocos km, también se vence por los años. Hacela revisar cuando puedas.' });
    else if (d.estado === 'vencido') r.push({ tipo: 'distribucion', nivel: 'ya', texto: 'La distribución ya cumplió su vida útil (' + txtIntervalo(d) + '). Si la correa se corta, se rompe el motor: conviene cambiarla pronto.' });
    else if (d.estado === 'pronto') r.push({ tipo: 'distribucion', nivel: 'pronto', texto: 'Se acerca el cambio de distribución (' + (d.original ? 'la correa de fábrica se cambia a los ' : 'cada ') + txtIntervalo(d) + ', lo que pase primero). Es el service más importante: no lo dejes pasar.' });
  }
  if (c.estado === 'nose' && c.parcial) r.push({ tipo: 'cubiertas', accion: 'revisar', nivel: 'suave', texto: 'Cambiaste ' + c.parcial + ' el ' + c.ultimaFecha + '. De ' + c.cuales + ' no sabemos cómo están: pasá por una gomería para que los revisen y te digan cuándo cambiarlos, y cargalo acá.' });
  else if (c.estado === 'nose') r.push({ tipo: 'cubiertas', accion: 'revisar', nivel: 'suave', texto: 'No sabemos cuándo cambiaste los neumáticos. Pasá por una gomería para que los revisen y te digan cuándo conviene cambiarlos, y cargalo acá.' });
  else if (c.estado === 'vencido') r.push({ tipo: 'cubiertas', nivel: 'ya', texto: c.cuales ? 'Ya es momento de cambiar ' + c.cuales + ', como te dijeron en la gomería. Conviene hacerlo pronto.' : 'Los neumáticos ya cumplieron su vida útil. Conviene cambiarlos pronto.' });
  else if (c.estado === 'pronto') r.push({ tipo: 'cubiertas', nivel: 'pronto', texto: 'Se acerca el momento de cambiar ' + (c.cuales || 'los neumáticos') + '. Podés pedir presupuestos.' });
  return r;
}
// Días que faltan para una fecha AAAA-MM-DD (negativo = ya venció); null si no hay fecha
const diasHasta = fecha => fecha ? Math.round((new Date(String(fecha).slice(0, 10) + 'T12:00:00Z') - new Date(hoyISO() + 'T12:00:00Z')) / 864e5) : null;
const ACTIVO = a => !a.estado || a.estado === 'activo';   // archivado o transferido: queda congelado donde lo dejó el dueño
function calcular(a, filas) {
  filas = filas || [];
  const dias = (new Date(a.fecha_ultima) - new Date(a.fecha_primera)) / 864e5;
  let tasa = dias >= 7 ? (a.km_ultima - a.km_primera) / dias : 33; // 33 km por día ≈ 12.000 km por año
  if (tasa <= 0) tasa = 33;
  const congelado = !ACTIVO(a);
  const desde = congelado ? 0 : (Date.now() - new Date(a.fecha_ultima)) / 864e5;
  const est = Math.round(a.km_ultima + tasa * desde);
  // Cada cuánto se le pide que cargue los km: los primeros 2 meses cada 15 días (para aprender cuánto usa el auto); después, cada 2 meses
  const cadaKm = (Date.now() - new Date(a.fecha_primera)) / 864e5 < 60 ? 15 : 60;
  const ms = {};
  const ivAuto = intervalosAuto(a._ficha);
  MANT_TIPOS.forEach(t => { ms[t] = estadoMant(t, filas, est, tasa, ivAuto, a); });
  // Service: si sabemos cuál fue el último, el próximo es 10.000 km o 1 año después; si no, el siguiente múltiplo de 10.000
  const conDato = ms.service.proximoKm != null;
  // "No sé": se recomienda hacerlo ahora, con el kilometraje de hoy (redondeado al millar)
  const prox = ms.service.estado === 'nose' ? Math.round(est / 1000) * 1000 : conDato ? ms.service.proximoKm : (Math.floor(est / KM_SERVICE) + 1) * KM_SERVICE;
  const faltanDias = ms.service.estado === 'nose' ? 0 : ms.service.faltanDias != null ? ms.service.faltanDias : Math.max(0, Math.round((prox - est) / tasa));
  const mostrarService = ['pronto', 'vencido', 'nose'].includes(ms.service.estado) ||
    (ms.service.estado === 'sinDato' && ((prox - est) <= AVISO_SERVICE_KM || faltanDias <= AVISO_SERVICE_DIAS));
  return {
    id: a.id, marca: a.marca, modelo: a.modelo, anio: a.anio, direccion: a.direccion, patente: a.patente || '',
    estado: a.estado || 'activo', archivadoEn: a.archivado_en ? fd(a.archivado_en) : '',
    motor: a.motor || '', ficha: a._ficha ? { motor: a._ficha.motor || '', aprobada: a._ficha.estado === 'aprobada' } : null,
    distribucion: a.distribucion || '', preguntar: !a.preguntas_hechas && !congelado,
    vtvVence: a.vtv_vence ? String(a.vtv_vence).slice(0, 10) : '', vtvDias: diasHasta(a.vtv_vence),
    seguroVence: a.seguro_vence ? String(a.seguro_vence).slice(0, 10) : '', seguroDias: diasHasta(a.seguro_vence), radicacion: a.radicacion || '',
    imp: vistaPatente(a, congelado),
    kmEstimado: est, kmUltimo: a.km_ultima, kmPorDia: Math.round(tasa),
    proximoService: prox, faltanKm: prox - est, faltanDias, mostrarService,
    mant: ms, recs: congelado ? [] : recomendaciones(a, ms, est),
    ultimaLectura: fd(a.fecha_ultima), diasSinCargar: Math.floor(desde), cadaKm, pedirLectura: !congelado && desde >= cadaKm
  };
}
// Mantenimientos de varios autos (si todavía no está la tabla, la app sigue andando sin ellos)
async function traerMant(ids) {
  if (!ids.length) return [];
  try { return await q(db().from('mantenimientos').select('*').in('auto_id', ids)); }
  catch (e) { return []; }
}
const calcularAuto = async a => { await conFichas([a]); return calcular(a, await traerMant([a.id])); };
async function misAutos(email) {
  const filas = await q(db().from('auto_usuarios').select('autos(*)').eq('email', email));
  const autos = filas.map(x => x.autos).filter(Boolean).sort((a, b) => new Date(a.creado) - new Date(b.creado));
  const [mant] = await Promise.all([traerMant(autos.map(a => a.id)), conFichas(autos)]);
  return autos.map(a => calcular(a, mant.filter(m => m.auto_id === a.id)));
}
async function autoDe(email, id, { congelado } = {}) {
  const es = await q(db().from('auto_usuarios').select('auto_id').eq('auto_id', id).eq('email', email).maybeSingle());
  if (!es) aviso('Auto no encontrado');
  const a = await q(db().from('autos').select('*').eq('id', id).single());
  if (!congelado && !ACTIVO(a)) aviso(a.estado === 'transferido' ? 'Este auto ya lo transferiste: quedó como registro, no se puede modificar' : 'Este auto está archivado. Volvé a activarlo para usarlo');
  return a;
}
const faltaColumna = r => r.error && /column|schema cache/i.test(r.error.message || '');

// ================== ARCHIVAR Y TRANSFERIR ==================
// Archivar: el auto sale del inicio y queda guardado tal cual (km, bitácora, vencimientos). No se borra nada. Se puede volver a activar.
export async function archivarAuto(email, autoId) {
  const a = await autoDe(email, autoId);
  const r = await db().from('autos').update({ estado: 'archivado', archivado_en: new Date().toISOString() }).eq('id', a.id);
  if (faltaColumna(r)) aviso('Esta función se está activando. Probá más tarde');
  if (r.error) throw new Error(r.error.message);
  return inicio(email);
}
export async function activarAuto(email, autoId) {
  const a = await autoDe(email, autoId, { congelado: true });
  if (a.estado === 'transferido') aviso('Este auto ya lo transferiste: quedó como registro');
  // Vuelve a contar desde hoy con los km que tenía, así el estimado no salta por el tiempo archivado
  await q(db().from('autos').update({ estado: 'activo', archivado_en: null, fecha_ultima: new Date().toISOString() }).eq('id', a.id));
  return inicio(email);
}

// Transferir: el vendedor arma un traspaso (qué viaja y qué no). El comprador lo acepta con un link y el auto
// aparece en su cuenta como auto nuevo con la historia elegida. El del vendedor queda archivado y congelado.
const INCLUYE_DEF = { bitacora: true, vtv: true, foto: true };
const limpiarIncluye = x => ({ bitacora: !!(x && x.bitacora), vtv: !!(x && x.vtv), foto: !!(x && x.foto) });
const tokenTraspaso = () => crypto.randomBytes(9).toString('base64url');
export async function crearTraspaso(email, autoId, d) {
  const a = await autoDe(email, autoId);
  d = d || {};
  const para = String(d.paraEmail || '').trim().toLowerCase();
  if (para && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para)) aviso('Revisá el mail del comprador');
  if (para && para === email.toLowerCase()) aviso('Ese es tu propio mail');
  const ya = await db().from('traspasos').select('id').eq('auto_id', a.id).eq('estado', 'pendiente').maybeSingle();
  if (faltaColumna(ya) || (ya.error && /relation|does not exist/i.test(ya.error.message))) aviso('Esta función se está activando. Probá más tarde');
  if (ya.data) aviso('Ya hay un traspaso pendiente para este auto. Cancelalo antes de armar otro');
  const incluye = d.incluye ? limpiarIncluye(d.incluye) : INCLUYE_DEF;
  const fila = await q(db().from('traspasos').insert({ auto_id: a.id, de_email: email, para_email: para || null, token: tokenTraspaso(), incluye, estado: 'pendiente' }).select().single());
  const link = appUrl() + '/?traspaso=' + fila.token;
  const auto = lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio;
  if (para) {
    await mandarMail({ to: [para], subject: 'Te transfieren la historia de un ' + auto + ' en Autoinfinity', replyTo: email,
      text: 'Hola! ' + email + ' te vendió su ' + auto + (a.patente ? ' (' + a.patente + ')' : '') + ' y quiere pasarte la historia del auto en la app de Autoinfinity: kilometraje' +
        (incluye.bitacora ? ', service y mantenimientos hechos' : '') + (incluye.vtv ? ', vencimiento de la VTV' : '') + '.\n\n' +
        'Es gratis. Entrá con este mismo mail y aceptalo acá: ' + link + '\n\nCon la app llevás los km, te avisamos cuándo toca el service y los vencimientos, y pedís presupuestos a talleres cerca.' + FIRMA });
  }
  return { ...(await inicio(email)), traspasoLink: link };
}
export async function cancelarTraspaso(email, traspasoId) {
  const t = await q(db().from('traspasos').select('*').eq('id', traspasoId).maybeSingle());
  if (!t || t.de_email !== email) aviso('Traspaso no encontrado');
  if (t.estado !== 'pendiente') aviso('Ese traspaso ya no está pendiente');
  await q(db().from('traspasos').update({ estado: 'cancelado' }).eq('id', t.id));
  return inicio(email);
}
// El comprador abre el link: ve qué le pasan antes de aceptar
export async function verTraspaso(email, token) {
  const t = await q(db().from('traspasos').select('*, autos(marca,modelo,anio,patente,km_ultima)').eq('token', String(token || '')).maybeSingle());
  if (!t) aviso('Ese link de traspaso no existe o ya se usó');
  if (t.estado !== 'pendiente') aviso(t.estado === 'aceptado' ? 'Ese traspaso ya fue aceptado' : 'El vendedor canceló ese traspaso');
  if (t.para_email && t.para_email !== email.toLowerCase()) aviso('Ese traspaso es para otro mail (' + t.para_email + '). Entrá con ese mail para aceptarlo');
  if (t.de_email === email) aviso('Este traspaso lo armaste vos: el link es para el comprador');
  const a = t.autos || {};
  return { id: t.id, de: t.de_email, auto: lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio, patente: a.patente || '', km: a.km_ultima, incluye: limpiarIncluye(t.incluye) };
}
export async function aceptarTraspaso(email, token, d) {
  d = d || {};
  const v = await verTraspaso(email, token);
  const t = await q(db().from('traspasos').select('*').eq('id', v.id).single());
  const viejo = await q(db().from('autos').select('*').eq('id', t.auto_id).single());
  const km = Math.round(Number(d.km));
  if (!km || km < viejo.km_ultima) aviso('Poné los kilómetros que tiene hoy el auto (no pueden ser menos que ' + fmtKm(viejo.km_ultima) + ' km, lo último que cargó el vendedor)');
  const direccion = String(d.direccion || '').trim().slice(0, 200);
  if (direccion.length < 5) aviso('Poné la dirección donde está el auto ahora (calle, número y localidad)');
  if (!d.aceptado) aviso('Tildá el permiso para seguir');
  const inc = limpiarIncluye(t.incluye);
  const mants = inc.bitacora ? await q(db().from('mantenimientos').select('*').eq('auto_id', viejo.id)) : [];
  const conHistoria = mants.length > 0;   // si viaja historia real, no se le vuelve a preguntar cuándo hizo cada cosa
  const [lat, lng] = await geocodificar(direccion);
  // El auto nuevo, en la cuenta del comprador. La dirección, el seguro, la radicación y los pedidos del vendedor NO viajan.
  const r = await db().from('autos').insert({
    marca: viejo.marca, modelo: viejo.modelo, anio: viejo.anio, patente: viejo.patente || '', distribucion: viejo.distribucion || '',
    direccion, lat, lng, km_primera: km, km_ultima: km, preguntas_hechas: conHistoria ? new Date().toISOString() : null,
    vtv_vence: inc.vtv ? viejo.vtv_vence : null
  }).select().single();
  if (r.error) throw new Error('Error de base de datos: ' + r.error.message);
  const nuevo = r.data;
  await q(db().from('auto_usuarios').insert({ auto_id: nuevo.id, email }));
  await q(db().from('lecturas').insert({ auto_id: nuevo.id, km, fuente: 'traspaso' }));
  if (conHistoria) {
    await q(db().from('mantenimientos').insert(mants.map(m => ({ auto_id: nuevo.id, tipo: m.tipo, fecha: m.fecha, km: m.km, nota: m.nota, fuente: m.fuente, taller_nombre: m.taller_nombre || '', proximo_km: m.proximo_km, proxima_fecha: m.proxima_fecha, comprobante: '' }))));
  }
  if (inc.foto) { try { await db().storage.from('fotos').copy(rutaFotoAuto(viejo.id), rutaFotoAuto(nuevo.id)); } catch (e) { console.error('copiar foto', e); } }
  if (lat) await crearZona(lat, lng, direccion).catch(e => console.error('crearZona', e));
  // El del vendedor queda como registro congelado
  await q(db().from('autos').update({ estado: 'transferido', archivado_en: new Date().toISOString() }).eq('id', viejo.id));
  await q(db().from('traspasos').update({ estado: 'aceptado', aceptado_en: new Date().toISOString(), nuevo_auto_id: nuevo.id, para_email: email }).eq('id', t.id));
  await mandarMail({ to: [t.de_email], subject: 'Listo: transferiste tu ' + v.auto,
    text: 'Hola! ' + email + ' aceptó el traspaso de tu ' + v.auto + '. En tu app quedó archivado como registro, tal cual lo dejaste. Gracias por usar Autoinfinity.\n\n' + appUrl() });
  await avisarMovimiento(email, 'Traspaso aceptado: ' + v.auto, 'De ' + t.de_email + ' a ' + email).catch(() => {});
  const d2 = await inicio(email);
  d2.autoNuevo = conHistoria ? '' : nuevo.id;   // sin historia, se le hacen las preguntas de mantenimiento
  return d2;
}

const rutaFotoAuto = id => 'autos/' + id + '.jpg';
// Foto del auto para su tarjeta del inicio. Privada: la ven solo quienes tienen ese auto en su cuenta
export async function subirFotoAuto(email, autoId, base64) {
  const a = await autoDe(email, autoId);
  if (!base64 || String(base64).length < 200) aviso('No llegó la foto. Probá de nuevo');
  if (!(await subirFoto('fotos', rutaFotoAuto(a.id), base64))) aviso('No pude guardar la foto. Probá de nuevo');
  return inicio(email);
}
export async function quitarFotoAuto(email, autoId) {
  const a = await autoDe(email, autoId);
  await db().storage.from('fotos').remove([rutaFotoAuto(a.id)]);
  return inicio(email);
}
// Foto de la persona (opcional). Privada: la ve solo ella. El nombre del archivo no lleva el mail.
function rutaFotoUsuario(email) { return 'usuarios/' + firma('foto-usuario:' + email) + '.jpg'; }
export async function subirFotoUsuario(email, base64) {
  if (!base64 || String(base64).length < 200) aviso('No llegó la foto. Probá de nuevo');
  if (!(await subirFoto('fotos', rutaFotoUsuario(email), base64))) aviso('No pude guardar la foto. Probá de nuevo');
  return inicio(email);
}
export async function quitarFotoUsuario(email) {
  await db().storage.from('fotos').remove([rutaFotoUsuario(email)]);
  return inicio(email);
}

// Borrar un auto con todo lo suyo (solo el administrador, y solo un auto de su propia cuenta). Sirve para limpiar las pruebas.
// No se puede deshacer: se van los km, la bitácora, los pedidos a talleres con sus respuestas y reseñas, y las cotizaciones de seguro.
export async function borrarAuto(email, autoId) {
  soloAdmin(email);
  const a = await autoDe(email, autoId);
  const casos = await q(db().from('casos').select('id,foto_path,foto_resena').eq('auto_id', a.id));
  const mants = await q(db().from('mantenimientos').select('comprobante').eq('auto_id', a.id));
  const segs = await q(db().from('seguro_pedidos').select('pdf').eq('auto_id', a.id));
  const ids = casos.map(c => c.id);
  if (ids.length) { await q(db().from('envios').delete().in('caso_id', ids)); await q(db().from('cotizaciones').delete().in('caso_id', ids)); }
  for (const t of ['casos', 'lecturas', 'mantenimientos', 'seguro_pedidos', 'auto_usuarios']) await q(db().from(t).delete().eq('auto_id', a.id));
  await q(db().from('autos').delete().eq('id', a.id));
  // Los archivos, si falla alguno no frena nada
  const fotosCasos = (await Promise.all(casos.map(c => fotosDeCaso(c).catch(() => [])))).flat();
  const privados = [rutaFotoAuto(a.id), ...fotosCasos, ...mants.map(m => m.comprobante), ...segs.map(x => x.pdf)].filter(Boolean);
  const publicos = casos.map(c => c.foto_resena).filter(Boolean);
  try { if (privados.length) await db().storage.from('fotos').remove(privados); if (publicos.length) await db().storage.from('resenas').remove(publicos); }
  catch (e) { console.error('Borrar archivos del auto', e); }
  return inicio(email);
}

// Para empezar alcanza con lo mínimo: marca, modelo, año y kilómetros. La patente y la dirección son opcionales acá:
// quedan como pendientes ("Faltan cargar datos") y, si faltan, se piden recién al pedir presupuestos.
export async function agregarAuto(email, d) {
  d = d || {};
  const km = Math.round(Number(d.km));
  if (!String(d.marca || '').trim() || !String(d.modelo || '').trim() || !km) aviso('Completá marca, modelo, año y kilómetros');
  const patente = limpiarPatente(d.patente), anio = Number(d.anio);
  if (patente && !patenteValida(patente)) aviso('Revisá la patente: tiene que ser como AB123CD o ABC123');
  if (!(anio >= 1950 && anio <= new Date().getFullYear() + 1)) aviso('Poné el año del auto (4 números, por ejemplo 2019)');
  const direccion = String(d.direccion || '').trim().slice(0, 200);
  const [lat, lng] = direccion ? await geocodificar(direccion) : [null, null];
  const fila = {
    marca: String(d.marca).trim().slice(0, 40), modelo: String(d.modelo).trim().slice(0, 60), anio: String(anio),
    direccion, lat, lng, km_primera: km, km_ultima: km
  };
  const motor = String(d.motor || '').trim().slice(0, 60);
  let r = await db().from('autos').insert({ ...fila, patente, ...(motor ? { motor } : {}) }).select().single();
  if (r.error && motor) r = await db().from('autos').insert({ ...fila, patente }).select().single();
  if (r.error) r = await db().from('autos').insert(fila).select().single();   // todavía no está el SQL nuevo
  if (r.error) throw new Error('Error de base de datos: ' + r.error.message);
  const a = r.data;
  await q(db().from('auto_usuarios').insert({ auto_id: a.id, email }));
  await q(db().from('lecturas').insert({ auto_id: a.id, km, fuente: 'alta' }));
  if (lat) await crearZona(lat, lng, direccion).catch(e => console.error('crearZona', e));
  await avisarMovimiento(email, 'Auto nuevo: ' + lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio, (patente || 'sin patente todavía') + ' · ' + fmtKm(km) + ' km · ' + (direccion ? 'duerme en ' + direccion : 'sin dirección todavía') +
    (d.fuera ? '\n\nOJO: la marca o el modelo no están en la lista de la app (autos-ar.js). Si está bien escrito, conviene sumarlo; si está mal, corregirlo.' : ''));
  const d2 = await inicio(email);
  d2.autoNuevo = a.id;   // la pantalla le hace las preguntas de mantenimiento
  return d2;
}

// Primera vez: el nombre y el auto, de una. Todo lo demás queda para los pendientes.
export async function empezar(email, d) {
  d = d || {};
  const nombre = String(d.nombre || '').trim().slice(0, 80);
  if (!nombre) aviso('Decinos cómo te llamás');
  await asegurarUsuario(email);
  const antes = (await q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle())) || {};
  if (!antes.nombre) await avisarMovimiento(email, 'Nuevo usuario: ' + nombre, 'Se registró en la app.');
  await q(db().from('usuarios').update({ nombre }).eq('email', email));
  return d.sinAuto ? inicio(email) : agregarAuto(email, d);
}

// Corregir la patente o la dirección del auto (desde la pantalla del auto)
export async function editarAuto(email, autoId, d) {
  const a = await autoDe(email, autoId);
  d = d || {};
  const cambios = {};
  // Un campo vacío no cambia nada: así se puede cargar solo la patente, o solo la dirección
  if (d.patente !== undefined && limpiarPatente(d.patente)) {
    const patente = limpiarPatente(d.patente);
    if (!patenteValida(patente)) aviso('Revisá la patente: tiene que ser como AB123CD o ABC123');
    cambios.patente = patente;
  }
  if (d.direccion !== undefined && String(d.direccion || '').trim()) {
    const direccion = String(d.direccion || '').trim().slice(0, 200);
    if (direccion.length < 5) aviso('Poné calle, número y localidad');
    if (direccion !== a.direccion) {
      const [lat, lng] = await geocodificar(direccion);
      Object.assign(cambios, { direccion, lat, lng });
      if (lat) await crearZona(lat, lng, direccion).catch(e => console.error('crearZona', e));
    }
  }
  if (d.motor !== undefined) {
    const motor = String(d.motor || '').trim().slice(0, 60);
    if (motor !== (a.motor || '')) { cambios.motor = motor; cambios.ficha_id = null; }
  }
  if (Object.keys(cambios).length) {
    let r = await db().from('autos').update(cambios).eq('id', a.id);
    if (faltaColumna(r) && ('motor' in cambios)) { delete cambios.motor; delete cambios.ficha_id; r = Object.keys(cambios).length ? await db().from('autos').update(cambios).eq('id', a.id) : { error: null }; }
    if (r.error) throw new Error(r.error.message);
    if (cambios.ficha_id === null) { Object.assign(a, cambios); await fichaPara(a, false).catch(e => console.error('Ficha', e)); }
  }
  return inicio(email);
}

// Si el número no tiene sentido (por ejemplo 50.000 km en dos semanas), pide confirmación antes de guardar
export async function cargarKm(email, id, km, fuente, confirmado) {
  km = Math.round(Number(km));
  if (!km) aviso('Poné el kilometraje');
  const a = await autoDe(email, id);
  if (km < a.km_ultima) aviso('No puede ser menor al último cargado (' + fmtKm(a.km_ultima) + ' km)');
  const dias = Math.max(1, (Date.now() - new Date(a.fecha_ultima)) / 864e5);
  const salto = km - a.km_ultima;
  if (!confirmado && salto > 2000 && salto / dias > 1200)
    return { revisar: 'Son ' + fmtKm(salto) + ' km más que la última vez, hace ' + Math.round(dias) + ' días. ¿Seguro que es ' + fmtKm(km) + '?' };
  await q(db().from('lecturas').insert({ auto_id: id, km, fuente: fuente === 'foto' ? 'foto' : 'manual' }));
  await q(db().from('autos').update({ km_ultima: km, fecha_ultima: new Date().toISOString() }).eq('id', id));
  return inicio(email);
}

// ================== MANTENIMIENTO Y BITÁCORA ==================
// ================== FICHAS POR MODELO Y MOTOR ==================
// Base propia: cada cuánto pide cada auto la distribución y el service, según marca, modelo, años y motor.
// La primera vez que aparece un modelo, Fini busca lo que pide el fabricante y queda "para revisar". Hernán la aprueba o la corrige en el panel.
// Mientras no está aprobada se usa lo más prudente entre la ficha y lo general (nunca se avisa más tarde que con la regla general).
const normTxt = t => String(t || '').trim().toUpperCase().replace(/\s+/g, ' ');
const normMotor = t => normTxt(t).replace(/[^A-Z0-9.]/g, '');
function intervalosAuto(f) {
  if (!f) return null;
  const ok = f.estado === 'aprobada', iv = {};
  const elegir = (def, v) => !(Number(v) > 0) ? def : ok ? Number(v) : Math.min(def, Number(v));
  iv.service = { ...INTERVALOS.service, km: elegir(INTERVALOS.service.km, f.service_km), meses: elegir(INTERVALOS.service.meses, f.service_meses) };
  iv.distribucion = { ...INTERVALOS.distribucion, km: elegir(INTERVALOS.distribucion.km, f.dist_km), meses: elegir(INTERVALOS.distribucion.meses, f.dist_meses) };
  return iv;
}
async function conFichas(autos) {
  const ids = [...new Set(autos.map(a => a.ficha_id).filter(Boolean))];
  if (!ids.length) return autos;
  const r = await db().from('fichas').select('*').in('id', ids);
  if (r.error) return autos;   // todavía no está el SQL de las fichas
  autos.forEach(a => { a._ficha = (r.data || []).find(f => f.id === a.ficha_id) || null; });
  return autos;
}
const ESQ_FICHA = { type: 'object', properties: {
  motor: { type: 'string', description: 'motor, ej: 1.6 8v nafta. Si no te lo dan, el más común en Argentina para ese modelo y año' },
  anioDesde: { type: 'integer', description: 'primer año de esa generación con ese motor' }, anioHasta: { type: 'integer', description: 'último año (si se sigue fabricando, el año actual)' },
  distribucion: { type: 'string', enum: ['correa', 'cadena', 'no_se'] },
  distKm: { type: 'integer', description: 'cada cuántos km pide el fabricante cambiar el kit de distribución (solo correa); 0 si no sabés' },
  distMeses: { type: 'integer', description: 'cada cuántos meses; 0 si no sabés' },
  serviceKm: { type: 'integer', description: 'cada cuántos km el service oficial; 0 si no sabés' }, serviceMeses: { type: 'integer', description: 'cada cuántos meses; 0 si no sabés' },
  nota: { type: 'string', description: 'en una frase, de dónde sale el dato o qué duda hay' } }, required: ['motor', 'distribucion'] };
const SIS_FICHA = 'Sos mecánico en Argentina y conocés los manuales de los fabricantes. Para el auto que te dan, decí qué motor tiene (si no te lo dan, el más común ' +
  'en Argentina para ese modelo y año), los años de esa generación con ese motor, si la distribución es por correa o por cadena, y cada cuántos km y meses ' +
  'pide el fabricante cambiar el kit de distribución y hacer el service, para uso normal en Argentina. Si no estás seguro de un número, poné 0. No inventes.';
// Busca la ficha del auto; si no hay y se puede, la crea con Fini y le avisa a Hernán para que la revise
async function fichaPara(a, conIA) {
  const anio = Number(a.anio) || 0, motor = normMotor(a.motor);
  const r = await db().from('fichas').select('*').eq('marca', normTxt(a.marca)).eq('modelo', normTxt(a.modelo));
  if (r.error) return null;   // todavía no está el SQL de las fichas
  const enRango = (r.data || []).filter(f => (!f.anio_desde || anio >= f.anio_desde) && (!f.anio_hasta || anio <= f.anio_hasta));
  const candidatas = motor ? enRango.filter(f => normMotor(f.motor) === motor) : enRango;
  let f = candidatas.sort((x, y) => (y.estado === 'aprobada') - (x.estado === 'aprobada'))[0] || null;
  if (!f && conIA) {
    try {
      const x = await ia(MODELO_BUENO(), SIS_FICHA, [{ role: 'user', content: 'Auto: ' + a.marca + ' ' + a.modelo + ' ' + a.anio + (a.motor ? ', motor ' + a.motor : '') }], 400, ESQ_FICHA);
      const ent = v => Number(v) > 0 ? Math.round(Number(v)) : null;
      const ins = await db().from('fichas').insert({
        marca: normTxt(a.marca), modelo: normTxt(a.modelo), motor: String(a.motor || x.motor || '').trim().slice(0, 60),
        anio_desde: ent(x.anioDesde) && ent(x.anioDesde) <= anio ? ent(x.anioDesde) : anio || null,
        anio_hasta: ent(x.anioHasta) && ent(x.anioHasta) >= anio ? ent(x.anioHasta) : anio || null,
        distribucion: ['correa', 'cadena'].includes(x.distribucion) ? x.distribucion : 'no_se',
        dist_km: ent(x.distKm), dist_meses: ent(x.distMeses), service_km: ent(x.serviceKm), service_meses: ent(x.serviceMeses),
        nota: String(x.nota || '').slice(0, 300), estado: 'revisar', fuente: 'ia'
      }).select().single();
      if (ins.error) throw new Error(ins.error.message);
      f = ins.data;
      await avisarAdmins('Ficha nueva para revisar: ' + lindo(a.marca + ' ' + a.modelo) + ' ' + (f.motor || ''),
        'Fini armó la ficha de ' + lindo(a.marca + ' ' + a.modelo) + ' ' + (f.motor || '') + ' (' + (f.anio_desde || '?') + '-' + (f.anio_hasta || '?') + '):\n' +
        'Distribución: ' + f.distribucion + (f.dist_km ? ', cada ' + fmtKm(f.dist_km) + ' km' : '') + (f.dist_meses ? ' o ' + f.dist_meses + ' meses' : '') + '\n' +
        'Service: ' + (f.service_km ? 'cada ' + fmtKm(f.service_km) + ' km' : '?') + (f.service_meses ? ' o ' + f.service_meses + ' meses' : '') + '\n' + (f.nota ? 'Nota: ' + f.nota + '\n' : '') +
        '\nMientras no la apruebes, la app usa lo más prudente entre esto y la regla general. Revisala en el panel, Fichas de autos: ' + appUrl() + '/?panel');
    } catch (e) { console.error('Ficha', e); return null; }
  }
  if (f && f.id !== a.ficha_id) {
    const cambios = { ficha_id: f.id };
    if (!a.distribucion && ['correa', 'cadena'].includes(f.distribucion)) cambios.distribucion = f.distribucion;
    const u = await db().from('autos').update(cambios).eq('id', a.id);
    if (!u.error) Object.assign(a, cambios);
  }
  return f;
}
// Panel: fichas para revisar y aprobar
export async function panelFichas(email) {
  soloAdmin(email);
  const r = await db().from('fichas').select('*').order('creado', { ascending: false }).limit(200);
  if (faltaColumna(r) || (r.error && /fichas/.test(r.error.message || ''))) return { falta: true, lista: [] };
  if (r.error) throw new Error(r.error.message);
  const ids = (r.data || []).map(f => f.id);
  const usos = ids.length ? await q(db().from('autos').select('ficha_id').in('ficha_id', ids)) : [];
  return { lista: (r.data || []).map(f => ({ id: f.id, marca: lindo(f.marca), modelo: lindo(f.modelo), motor: f.motor || '', anioDesde: f.anio_desde, anioHasta: f.anio_hasta,
    distribucion: f.distribucion, distKm: f.dist_km, distMeses: f.dist_meses, serviceKm: f.service_km, serviceMeses: f.service_meses, nota: f.nota || '',
    estado: f.estado, autos: usos.filter(u => u.ficha_id === f.id).length })) };
}
export async function guardarFicha(email, id, d) {
  soloAdmin(email);
  d = d || {};
  const ent = (v, min, max) => { if (v === '' || v == null) return null; const n = Math.round(Number(v)); if (!(n >= min && n <= max)) aviso('Revisá los números'); return n; };
  const cambios = {
    motor: String(d.motor || '').trim().slice(0, 60), anio_desde: ent(d.anioDesde, 1950, 2100), anio_hasta: ent(d.anioHasta, 1950, 2100),
    distribucion: ['correa', 'cadena'].includes(d.distribucion) ? d.distribucion : 'no_se',
    dist_km: ent(d.distKm, 10000, 300000), dist_meses: ent(d.distMeses, 12, 240), service_km: ent(d.serviceKm, 3000, 50000), service_meses: ent(d.serviceMeses, 3, 36),
    nota: String(d.nota || '').slice(0, 300), estado: 'aprobada', revisado_por: email, revisado_en: new Date().toISOString()
  };
  if (cambios.anio_desde && cambios.anio_hasta && cambios.anio_desde > cambios.anio_hasta) aviso('El año "desde" no puede ser mayor que el "hasta"');
  await q(db().from('fichas').update(cambios).eq('id', id));
  // Los autos de esa ficha toman la distribución aprobada
  if (cambios.distribucion !== 'no_se') await db().from('autos').update({ distribucion: cambios.distribucion }).eq('ficha_id', id);
  return panelFichas(email);
}
// Robot diario: autos sin ficha (cargados antes de que existieran), de a poco
export async function completarFichas(max = 10) {
  const r = await db().from('autos').select('*').is('ficha_id', null).limit(max);
  if (r.error) return 0;
  let n = 0;
  for (const a of r.data || []) { if (!ACTIVO(a)) continue; if (await fichaPara(a, true)) n++; }
  return n;
}

const SIS_DISTRIBUCION = 'Sos mecánico en Argentina. Decís si el motor de este auto usa correa de distribución o cadena de distribución. ' +
  'Si varía según la versión o el motor y no estás seguro, respondé no_se. No inventes.';
// ¿Este auto tiene correa o cadena de distribución? Fini lo deduce por marca, modelo y año; si duda, se le pregunta al cliente
export async function preguntasAuto(email, autoId) {
  const a = await autoDe(email, autoId);
  // Si ya hay ficha de ese modelo, se usa al toque. Si no, se arma por atrás (armarFicha) para no hacer esperar al cliente.
  const ficha = await fichaPara(a, false).catch(e => { console.error('Ficha', e); return null; });
  let tipo = a.distribucion || '';
  if (!tipo) {
    try {
      await controlarUsoIA(email, 'distribucion');
      const r = await ia(MODELO_BARATO(), SIS_DISTRIBUCION, [{ role: 'user', content: 'Auto: ' + a.marca + ' ' + a.modelo + ' ' + a.anio }], 200,
        { type: 'object', properties: { tipo: { type: 'string', enum: ['correa', 'cadena', 'no_se'] } }, required: ['tipo'] });
      tipo = ['correa', 'cadena'].includes(r.tipo) ? r.tipo : 'no_se';
      if (tipo !== 'no_se') await db().from('autos').update({ distribucion: tipo }).eq('id', autoId);
    } catch (e) { tipo = 'no_se'; }
  }
  return { distribucion: tipo || 'no_se', faltaFicha: !ficha };
}
// Arma la ficha del modelo con Fini (tarda unos segundos): la app lo pide por atrás, sin hacer esperar a nadie
export async function armarFicha(email, autoId) {
  const a = await autoDe(email, autoId);
  const f = await fichaPara(a, true).catch(e => { console.error('Ficha', e); return null; });
  return { ok: !!f };
}

const fechaMes = v => {   // acepta AAAA-MM o AAAA-MM-DD; no puede ser futura
  const t = String(v || '').trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(t)) return '';
  const f = t.length === 7 ? t + '-01' : t;
  if (isNaN(new Date(f)) || f > hoyISO() || f < '1980-01-01') aviso('Revisá la fecha: no puede ser futura');
  return f;
};
// Respuestas a "¿cuándo fue el último...?": { distribucion: 'correa'|'cadena'|'no_se', items: { service: { fecha, km, nose }, ... } }
export async function guardarMantenimientos(email, autoId, r) {
  const a = await autoDe(email, autoId);
  r = r || {}; const items = r.items || {};
  const filas = [];
  for (const t of MANT_TIPOS) {
    const x = items[t];
    if (!x) continue;
    if (t === 'distribucion' && (r.distribucion || a.distribucion) !== 'correa') continue;
    if (x.nose) { filas.push({ auto_id: autoId, tipo: t, fecha: null, km: null, fuente: 'pregunta' }); continue; }
    const fecha = fechaMes(x.fecha);
    if (!fecha) { if (t === 'cubiertas' && x.parcial) aviso('Poné el mes y el año en que cambiaste los neumáticos'); continue; }
    const km = x.km === '' || x.km == null ? null : Math.round(Number(x.km));
    if (km != null && (!(km >= 0) || km > a.km_ultima)) aviso('El kilometraje del ' + NOMBRE_MANT[t].toLowerCase() + ' no puede ser mayor al actual (' + fmtKm(a.km_ultima) + ' km)');
    const fila = { auto_id: autoId, tipo: t, fecha, km, fuente: 'pregunta' };
    if (t === 'cubiertas' && x.parcial) {   // cambió solo algunos: se anota cuáles y cómo están los otros
      if (!NEUM_PARCIAL[x.parcial]) aviso('Elegí cuáles neumáticos cambiaste');
      const otros = { bien: 'bien', pronto: 'pronto', nose: 'no sé' }[x.otros];
      if (!otros) aviso('Contanos cómo están los otros neumáticos');
      fila.nota = 'Cambio de ' + NEUM_PARCIAL[x.parcial] + '; los otros: ' + otros;
      if (otros === 'pronto') fila.proxima_fecha = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    }
    filas.push(fila);
  }
  if (filas.length) {
    await q(db().from('mantenimientos').delete().eq('auto_id', autoId).eq('fuente', 'pregunta').in('tipo', filas.map(x => x.tipo)));
    for (const f of filas) await insertarMant(f);
  }
  const cambios = { preguntas_hechas: new Date().toISOString() };
  if (['correa', 'cadena'].includes(r.distribucion)) cambios.distribucion = r.distribucion;
  const { error } = await db().from('autos').update(cambios).eq('id', autoId);
  if (error) console.error('preguntas_hechas (falta correr el SQL nuevo)', error.message);
  return inicio(email);
}

// Bitácora: el cliente anota lo que quiera (aunque no haya pasado por la app). Service, distribución y cubiertas reinician sus contadores.
export async function agregarBitacora(email, autoId, d) {
  const a = await autoDe(email, autoId);
  d = d || {};
  const tipo = [...MANT_TIPOS, 'otro'].includes(d.tipo) ? d.tipo : 'otro';
  let nota = String(d.nota || '').trim().slice(0, 300);
  if (tipo === 'otro' && !nota) aviso('Escribí qué le hiciste al auto');
  // Neumáticos: si cambió solo algunos, se anota cuáles y cómo están los otros. Así el aviso va por los más gastados y no se da por nuevos a los cuatro
  const extra = {};
  if (tipo === 'cubiertas' && d.parcial) {
    if (!NEUM_PARCIAL[d.parcial]) aviso('Elegí cuáles neumáticos cambiaste');
    const otros = { bien: 'bien', pronto: 'pronto', nose: 'no sé' }[d.otros];
    if (!otros) aviso('Contanos cómo están los otros neumáticos');
    nota = ('Cambio de ' + NEUM_PARCIAL[d.parcial] + '; los otros: ' + otros + (nota ? ' · ' + nota : '')).slice(0, 300);
    if (otros === 'pronto') extra.proxima_fecha = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  }
  const fecha = fechaMes(d.fecha) || hoyISO();
  const km = d.km === '' || d.km == null ? null : Math.round(Number(d.km));
  if (km != null && (!(km >= 0) || km > a.km_ultima)) aviso('El kilometraje no puede ser mayor al actual (' + fmtKm(a.km_ultima) + ' km). Actualizá los km primero.');
  // Comprobante opcional: se guarda privado, solo lo ve el dueño del auto
  let comprobante = '';
  if (d.foto) comprobante = await subirFoto('fotos', 'comprobantes/' + autoId + '/' + crypto.randomUUID() + '.jpg', d.foto);
  await insertarMant({ auto_id: autoId, tipo, fecha, km, nota, fuente: 'manual', taller_nombre: String(d.taller || '').trim().slice(0, 80), comprobante, ...extra });
  return historial(email, autoId);
}
export async function verComprobante(email, id) {
  const m = await q(db().from('mantenimientos').select('*').eq('id', id).maybeSingle());
  if (!m || !m.comprobante) aviso('No hay comprobante');
  await autoDe(email, m.auto_id);
  return { url: await linkFotoPrivada(m.comprobante) };
}
export async function borrarBitacora(email, id) {
  const m = await q(db().from('mantenimientos').select('*').eq('id', id).maybeSingle());
  if (!m) aviso('No se encontró');
  await autoDe(email, m.auto_id);
  if (m.fuente === 'app') aviso('Eso se anotó solo al calificar el taller. Si querés, anotá una corrección.');
  await q(db().from('mantenimientos').delete().eq('id', id));
  if (m.comprobante) await db().storage.from('fotos').remove([m.comprobante]).catch(() => {});
  return historial(email, m.auto_id);
}

// Fini lee el número del tablero. La foto NO se guarda: se usa y se descarta.
export async function leerTablero(email, id, foto) {
  if (!foto) aviso('Sacá una foto del tablero');
  const a = await autoDe(email, id);
  await controlarUsoIA(email, 'tablero');
  const r = await ia(MODELO_BARATO(), SIS_TABLERO, [{ role: 'user', content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: foto } },
    { type: 'text', text: 'Auto: ' + a.marca + ' ' + a.modelo + ' ' + a.anio + '. El último kilometraje cargado fue ' + a.km_ultima + ' km.' }
  ] }], 400, ESQ_TABLERO);
  const km = Math.round(Number(r.km) || 0);
  return { km: km > 0 ? km : 0, esTotal: !!r.esTotal, nota: r.nota || '', ultimo: a.km_ultima };
}

// Compartir un auto con otra persona: queda con acceso (entra con su mail) y se le avisa por mail.
// Si ya estaba compartido, se le vuelve a mandar el mail, pero no más de una vez cada 10 minutos (para que nadie lo use para molestar).
const MAX_COMPARTIDO = 5, ESPERA_REENVIO_MS = 10 * 60e3;
export async function compartir(email, id, otro) {
  otro = String(otro || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(otro)) aviso('Poné un email válido');
  if (otro === email) aviso('Ese es tu mail. Poné el de la otra persona');
  const a = await autoDe(email, id);
  const filas = await q(db().from('auto_usuarios').select('email,creado').eq('auto_id', id));
  const ya = filas.find(r => r.email === otro);
  if (!ya && filas.filter(r => r.email !== email).length >= MAX_COMPARTIDO) aviso('Este auto ya está compartido con ' + MAX_COMPARTIDO + ' personas. Quitá a alguna para sumar otra');
  let mandar = true;
  if (!ya) await q(db().from('auto_usuarios').insert({ auto_id: id, email: otro }));
  else if (Date.now() - new Date(ya.creado) < ESPERA_REENVIO_MS) mandar = false;
  else await q(db().from('auto_usuarios').update({ creado: new Date().toISOString() }).eq('auto_id', id).eq('email', otro));
  const nombreAuto = lindo(a.marca + ' ' + a.modelo) + (a.anio ? ' ' + a.anio : '');
  let mail = false;
  if (mandar) {
    // Si la otra persona todavía no usa la app, el mail la lleva paso a paso; si ya la usa, alcanza con avisarle.
    // (Eso se resuelve acá y no se le cuenta a quien comparte: no corresponde revelar quién usa la app.)
    const [u, el] = await Promise.all([
      q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle()).catch(() => null),
      q(db().from('usuarios').select('email').eq('email', otro).maybeSingle()).catch(() => null)
    ]);
    const quien = u && u.nombre ? u.nombre + ' (' + email + ')' : email;
    const cuerpo = el
      ? 'Hola! ' + quien + ' te compartió su ' + nombreAuto + ' en la app de Autoinfinity.\n\n' +
        'Ya te aparece en la app, junto a tus autos. Entrá con este mismo mail (' + otro + '):\n' + appUrl() + '\n\n'
      : 'Hola! ' + quien + ' te compartió su ' + nombreAuto + ' en Autoinfinity, la app gratis que se acuerda por vos de todo lo de tu auto: service, VTV, seguro, licencia y presupuestos de talleres.\n\n' +
        'Todavía no usás la app. Para ver el auto:\n' +
        '1. Entrá acá: ' + appUrl() + '\n' +
        '2. Poné este mismo mail (' + otro + '). Te llega un código de 6 números; no hace falta contraseña.\n' +
        '3. Listo: el auto ya te aparece cargado.\n\n' +
        'Después, la app te explica cómo dejarla instalada en el celular.\n\n';
    mail = await mandarMail({ to: otro, replyTo: email,
      subject: (u && u.nombre ? u.nombre : email) + ' te compartió su ' + lindo(a.marca + ' ' + a.modelo) + ' en Autoinfinity',
      text: cuerpo + 'Si no conocés a esta persona, no hagas nada: podés ignorar este mail.' + FIRMA }).catch(e => { console.error(e); return false; });
  }
  return Object.assign(await inicio(email), { compartido: { email: otro, auto: nombreAuto, mail: !!mail, yaEstaba: !!ya, recien: !mandar, link: appUrl() } });
}
// Dejar de compartir: solo puede quitar a alguien quien está en el auto desde antes que esa persona
export async function dejarDeCompartir(email, id, otro) {
  otro = String(otro || '').trim().toLowerCase();
  await autoDe(email, id, { congelado: true });
  if (otro === email) aviso('No podés quitarte a vos. Si ya no tenés el auto, usá "Lo vendí o ya no lo tengo"');
  const filas = await q(db().from('auto_usuarios').select('email,creado').eq('auto_id', id));
  const yo = filas.find(r => r.email === email), el = filas.find(r => r.email === otro);
  if (el) {
    if (!(new Date(yo.creado) < new Date(el.creado))) aviso('Solo quien compartió el auto puede quitar a esa persona');
    await q(db().from('auto_usuarios').delete().eq('auto_id', id).eq('email', otro));
  }
  return inicio(email);
}

// ================== INFI: PROBLEMAS Y PRESUPUESTOS ==================
export async function hablarInfi(email, autoId, tipo, charla, foto) {
  tipo = ['presupuesto', 'infi'].includes(tipo) ? tipo : 'problema';
  charla = (Array.isArray(charla) ? charla : []).slice(0, 8).map(m => ({ rol: m.rol === 'infi' ? 'infi' : 'cliente', texto: String(m.texto || '').slice(0, 1500) }));
  if (!charla.length) aviso('Contanos qué pasa');
  const a = await autoDe(email, autoId), km = calcular(a);
  await controlarUsoIA(email, tipo);
  const preguntas = charla.filter(m => m.rol === 'infi').length;
  const esq = tipo === 'infi' ? ESQ_INFI : tipo === 'problema' ? ESQ_PROBLEMA : ESQ_PRESUPUESTO;
  const sis = (tipo === 'infi' ? SIS_INFI : tipo === 'problema' ? SIS_PROBLEMA : SIS_PRESUPUESTO) +
    (preguntas >= 2 ? ' YA HICISTE 2 PREGUNTAS: respondé el resultado final, sin preguntar más.' : '');
  const msgs = charla.map((m, i) => {
    if (m.rol === 'infi') return { role: 'assistant', content: m.texto };
    const content = [];
    if (i === 0 && foto) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: foto } });
    content.push({ type: 'text', text: i === 0
      ? 'Auto: ' + a.marca + ' ' + a.modelo + ' ' + a.anio + ', ' + km.kmEstimado + ' km. Cliente: ' + (m.texto || '(mandó solo una foto)')
      : (m.texto || '-') });
    return { role: 'user', content };
  });

  // Foto: siempre el modelo bueno. Texto: el barato, y si sale grave se confirma con el bueno.
  let r = await ia(foto ? MODELO_BUENO() : MODELO_BARATO(), sis, msgs, 1500, esq);
  if (!foto && !r.pregunta && tipo !== 'presupuesto' && r.clase !== 'presupuesto' && r.urgencia === 'alta') r = await ia(MODELO_BUENO(), sis, msgs, 1500, esq);
  // Quiere comprar, vender o consignar un auto: lo mandamos a la agencia y le avisamos a Hernán (es un cliente potencial)
  if (r.agencia && r.pregunta) {
    const u = await q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle()).catch(() => null);
    const dijo = charla.filter(m => m.rol === 'cliente').map(m => m.texto).filter(Boolean).slice(-3).join(' / ');
    await avisarAdmins('Interesado en comprar o vender un auto (desde Fini)',
      (u && u.nombre ? u.nombre + ' · ' : '') + email + '\nSu auto: ' + lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio + '\nLe dijo a Fini: ' + dijo +
      '\nFini le mostró: WhatsApp' + datosAgencia(r.canales, email).canales.map(x => ', ' + NOMBRE_CANAL[x.c]).join('')).catch(e => console.error(e));
    return { pregunta: r.pregunta, opciones: [], agencia: datosAgencia(r.canales, email) };
  }
  if (r.pregunta && preguntas < 2) return { pregunta: r.pregunta, opciones: r.opciones || [] };
  if (r.pregunta) r = await ia(MODELO_BUENO(), sis + ' NO PREGUNTES MÁS, respondé el resultado final con lo que tengas.', msgs, 1500, esq);

  if (tipo === 'infi') tipo = r.clase === 'presupuesto' ? 'presupuesto' : 'problema';
  if (tipo === 'presupuesto') { r.urgencia = 'baja'; r.seguridad = ''; r.bomberos = false; }
  const descripcion = charla.filter(m => m.rol === 'cliente').map(m => m.texto).filter(Boolean).join(' / ');
  const explicacion = r.explicacion || r.detalle || '';
  // Si Fini duda, no se molesta a los talleres: se le muestra al cliente la lista. Un presupuesto pedido a propósito se cotiza salvo que Fini diga que no.
  const cotizable = tipo === 'presupuesto' ? r.cotizable !== false : r.cotizable === true;
  const c = await insertarCaso({
    auto_id: autoId, email, tipo, descripcion, titulo: r.titulo || 'Consulta', explicacion, que_hacer: r.queHacer || '',
    seguridad: r.seguridad || '', urgencia: r.urgencia || 'baja', tipo_taller: RUBROS.includes(r.tipoTaller) ? r.tipoTaller : 'mecánica',
    pedido: r.trabajoTaller || r.titulo || '', estado: 'nuevo', modo: cotizable ? '' : 'lista', resumen_cliente: String(r.resumenCliente || '').slice(0, 400),
    mantenimiento: tipo === 'presupuesto' && MANT_TIPOS.includes(r.mantenimiento) ? r.mantenimiento : ''
  });
  if (foto) {
    const ruta = await subirFoto('fotos', c.id + '.jpg', foto);
    if (ruta) await q(db().from('casos').update({ foto_path: ruta }).eq('id', c.id));
  }
  await avisarMovimiento(email, 'Consulta a Fini: ' + (r.titulo || 'Consulta') + (r.urgencia === 'alta' ? ' (URGENCIA ALTA)' : ''),
    'Tipo: ' + tipo + '\nLo que contó: ' + descripcion + '\n\nInfi respondió: ' + explicacion + (r.queHacer ? '\nQué hacer: ' + r.queHacer : ''));
  return { final: true, caso: { id: c.id, tipo, titulo: r.titulo, explicacion, queHacer: r.queHacer || '',
    seguridad: r.seguridad || '', urgencia: r.urgencia || '', tipoTaller: r.tipoTaller || '', bomberos: !!r.bomberos, cotizable,
    fotos: ['service', 'distribucion'].includes(r.mantenimiento) ? '' : String(r.fotos || '').trim().slice(0, 200), nFotos: foto ? 1 : 0 } };
}

// Datos de la agencia para los botones. Variables en Vercel: AGENCIA_WHATSAPP (ej 5491112345678) y, solo si cambia la dirección del catálogo, AGENCIA_WEB.
// canales: lo que Fini eligió mostrar (catalogo, mail, instagram, conecta). Sin nada elegido, va el catálogo.
const NOMBRE_CANAL = { catalogo: 'catálogo', mail: 'mail de los viernes', instagram: 'Instagram', conecta: 'Autoinfinity Conecta' };
export function datosAgencia(canales, email) {
  const wa = String(process.env.AGENCIA_WHATSAPP || '').replace(/\D/g, '');
  const porWa = t => wa ? 'https://wa.me/' + wa + '?text=' + encodeURIComponent(t) : '';
  const web = process.env.AGENCIA_WEB || 'https://www.autoinfinity.com.ar/autos-en-venta/';
  const url = { catalogo: web, instagram: 'https://www.instagram.com/autoinfinity.ar/', conecta: 'https://www.autoinfinity.com.ar/conecta/',
    // Al mail de los viernes se suma pidiéndolo por WhatsApp, con su mail ya escrito (lo manda la persona: no se anota a nadie sin que lo pida)
    mail: porWa('Hola, vengo de la app de Autoinfinity. Quiero recibir el mail de los viernes con los autos que entran.' + (email ? ' Mi mail es ' + email : '')) };
  const pedidos = [...new Set((Array.isArray(canales) ? canales : []).filter(c => CANALES_AGENCIA.includes(c)))];
  return { whatsapp: porWa('Hola, vengo de la app de Autoinfinity. Quiero consultar por la compra o venta de un auto.'), web,
    canales: (pedidos.length ? pedidos : ['catalogo']).filter(c => url[c]).map(c => ({ c, url: url[c] })) };
}

// ================== FOTOS PARA EL TALLER ==================
// Las fotos de un pedido viven privadas en fotos/casos/<id>/. Al taller le llega un link firmado a una página con las fotos (no se puede adivinar).
const MAX_FOTOS_CASO = 6;
async function fotosDeCaso(c) {
  const { data } = await db().storage.from('fotos').list('casos/' + c.id, { limit: 20 });
  const extra = (data || []).filter(x => x && /\.jpg$/.test(x.name)).map(x => 'casos/' + c.id + '/' + x.name);
  return [c.foto_path, ...extra].filter(Boolean);
}
export const linkFotosCaso = id => appUrl() + '/fotos.html?id=' + encodeURIComponent(id) + '&t=' + firma('fotos:' + id);
export async function subirFotosCaso(email, casoId, fotos) {
  const c = await casoMio(email, casoId);
  if (!['nuevo', 'cotizando'].includes(c.estado)) aviso('Este pedido ya se cerró');
  fotos = (Array.isArray(fotos) ? fotos : [fotos]).filter(f => f && String(f).length > 200);
  if (!fotos.length) aviso('No llegó ninguna foto. Probá de nuevo');
  const ya = await fotosDeCaso(c);
  if (ya.length + fotos.length > MAX_FOTOS_CASO) aviso('Podés mandar hasta ' + MAX_FOTOS_CASO + ' fotos por pedido' + (ya.length ? ' (ya tenés ' + ya.length + ')' : ''));
  let ok = 0;
  for (const f of fotos) if (await subirFoto('fotos', 'casos/' + c.id + '/' + Date.now() + '-' + crypto.randomBytes(3).toString('hex') + '.jpg', f)) ok++;
  if (!ok) aviso('No pude guardar las fotos. Probá de nuevo');
  return { nFotos: ya.length + ok };
}
// Pública (la abre el taller desde el WhatsApp): solo con el link firmado
export async function fotosPedido(id, t) {
  if (!id || !firmaOk('fotos:' + id, t)) aviso('Link inválido');
  const c = await q(db().from('casos').select('id,pedido,titulo,foto_path,auto_id,estado').eq('id', id).maybeSingle());
  if (!c) aviso('El pedido ya no existe');
  const a = await q(db().from('autos').select('marca,modelo,anio').eq('id', c.auto_id).maybeSingle()) || {};
  const rutas = await fotosDeCaso(c);
  const urls = rutas.length ? ((await db().storage.from('fotos').createSignedUrls(rutas, 3600)).data || []).map(x => x && x.signedUrl).filter(Boolean) : [];
  return { pedido: sinPunto(c.pedido || c.titulo), auto: a.marca ? lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio : '', fotos: urls };
}

// Inserta un caso; si todavía no existe la columna "mantenimiento" (falta el SQL nuevo), lo guarda igual sin ella
const OPCIONALES_CASO = ['mantenimiento', 'resumen_cliente'];
async function insertarCaso(fila) {
  let r = await db().from('casos').insert(fila).select('id').single();
  if (r.error && OPCIONALES_CASO.some(k => r.error.message.includes(k))) {   // todavía no está el SQL nuevo
    const sin = { ...fila }; OPCIONALES_CASO.forEach(k => delete sin[k]);
    r = await db().from('casos').insert(sin).select('id').single();
  }
  if (r.error) throw new Error('Error de base de datos: ' + r.error.message);
  return r.data;
}
// Gomerías cerca para que revisen las cubiertas y digan cuándo cambiarlas (lista, sin contactar a nadie)
export async function casoGomerias(email, autoId) {
  await autoDe(email, autoId);
  const c = await insertarCaso({ auto_id: autoId, email, tipo: 'presupuesto', titulo: 'Revisar el estado de los neumáticos', modo: 'lista',
    explicacion: 'Una gomería puede revisarte los neumáticos y decirte cuándo conviene cambiarlos.', que_hacer: 'Llevá el auto a una gomería, pedí que revisen desgaste y fecha de fabricación, y cargá en la app lo que te digan.',
    tipo_taller: 'gomería', urgencia: 'baja', estado: 'nuevo', pedido: 'revisar el estado de los neumáticos',
    resumen_cliente: 'quiero que me revisen los neumáticos de mi auto y me digan cuándo conviene cambiarlos' });
  await verTalleres(email, c.id);
  return { id: c.id };
}
const CUBIERTAS_CUALES = { '4': 'los 4 neumáticos', delanteras: 'los 2 neumáticos de adelante', traseras: 'los 2 neumáticos de atrás', '1': '1 neumático', auxilio: 'el neumático de auxilio' };
// "En la gomería me dijeron que las cambie a los X km o en tal fecha": ese dato manda para el aviso
export async function cargarRevision(email, autoId, tipo, d) {
  const a = await autoDe(email, autoId);
  if (tipo !== 'cubiertas') aviso('Solo se puede cargar la revisión de los neumáticos');
  d = d || {};
  const proximo_km = d.proximoKm === '' || d.proximoKm == null ? null : Math.round(Number(d.proximoKm));
  const proxima_fecha = d.proximaFecha ? fechaFutura(d.proximaFecha) : null;
  if (proximo_km == null && !proxima_fecha) aviso('Poné a qué kilometraje o en qué fecha te dijeron que los cambies');
  if (proximo_km != null && !(proximo_km > 0)) aviso('Revisá el kilometraje');
  const cuales = CUBIERTAS_CUALES[d.cuales] || '';
  const detalle = String(d.detalle || '').replace(/[()]/g, '').trim().slice(0, 80);
  const nota = cuales ? 'Revisión: cambiar ' + cuales + (detalle ? ' (' + detalle + ')' : '') : 'Revisión: te dijeron cuándo cambiarlos' + (detalle ? ' (' + detalle + ')' : '');
  await insertarMant({ auto_id: autoId, tipo, fecha: hoyISO(), km: a.km_ultima, nota, fuente: 'revision', proximo_km, proxima_fecha });
  return inicio(email);
}
const fechaFutura = v => {   // AAAA-MM o AAAA-MM-DD; puede ser futura
  const t = String(v || '').trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(t)) aviso('Revisá la fecha');
  const f = t.length === 7 ? t + '-01' : t;
  if (isNaN(new Date(f))) aviso('Revisá la fecha');
  return f;
};
const OPCIONALES_MANT = ['taller_nombre', 'comprobante', 'proximo_km', 'proxima_fecha'];
async function insertarMant(fila) {
  let r = await db().from('mantenimientos').insert(fila);
  if (r.error && OPCIONALES_MANT.some(k => r.error.message.includes(k))) {   // todavía no está el SQL nuevo
    const sin = { ...fila }; OPCIONALES_MANT.forEach(k => delete sin[k]);
    r = await db().from('mantenimientos').insert(sin);
  }
  if (r.error) throw new Error('Error de base de datos: ' + r.error.message);
}
// Cotizar un mantenimiento fijo: el service (talleres oficiales + lubricentros) o el cambio de distribución
export async function casoService(email, autoId, que) {
  const a = await autoDe(email, autoId), km = await calcularAuto(a);
  if (que === 'distribucion') {
    const c = await insertarCaso({ auto_id: autoId, email, tipo: 'presupuesto', mantenimiento: 'distribucion', titulo: 'Cambio de distribución',
      explicacion: 'Le pedimos a talleres cerca tuyo que coticen el cambio del kit de distribución de tu auto.',
      tipo_taller: 'mecánica', urgencia: 'baja', estado: 'nuevo', pedido: 'cambiar el kit de distribución' });
    return { id: c.id };
  }
  const titulo = 'Service de los ' + fmtKm(km.proximoService) + ' km';
  const c = await insertarCaso({
    auto_id: autoId, email, tipo: 'service', mantenimiento: 'service', titulo,
    explicacion: 'Le pedimos a talleres cerca tuyo que coticen el service según tu auto y kilometraje.',
    tipo_taller: 'mecánica', urgencia: 'baja', estado: 'nuevo', pedido: 'hacer el service de los ' + fmtKm(km.proximoService) + ' km'
  });
  return { id: c.id };
}

// ================== TALLERES CERCA ==================
async function talleresCerca(lat, lng, km, tipo) {
  const filas = await q(db().rpc('talleres_cerca', { p_lat: lat, p_lng: lng, p_km: km, p_tipo: tipo || null }));
  return filas.map(r => Object.assign({}, r.taller, { km: r.km }));
}

// Busca en Google Maps un rubro alrededor de un punto y guarda los talleres nuevos (filtrados por la IA)
async function buscarEnGoogle(lat, lng, tipo, radioKm) {
  if (!env('PLACES_API_KEY')) return 0;
  // No repetir la misma búsqueda (misma zona, rubro y distancia) por 30 días: Google cobra cada una
  const clave = tipo + '|' + Number(lat).toFixed(2) + '|' + Number(lng).toFixed(2) + '|' + radioKm;
  const antes = await q(db().from('busquedas').select('fecha').eq('clave', clave).maybeSingle());
  if (antes && Date.now() - new Date(antes.fecha) < 30 * 864e5) return 0;
  await q(db().from('busquedas').upsert({ clave, fecha: new Date().toISOString() }));
  const lugares0 = await buscarLugares(textoBusqueda(tipo), lat, lng, radioKm);
  const gids = lugares0.map(p => p.id);
  const ya = gids.length ? (await q(db().from('talleres').select('google_id').eq('tipo', tipo).in('google_id', gids))).map(t => t.google_id) : [];
  // Las casas de repuestos que Hernán clasificó a mano no vuelven a entrar como talleres de otro rubro
  const repu = gids.length ? (await q(db().from('talleres').select('google_id').eq('tipo', RUBRO_REPUESTOS).in('google_id', gids))).map(t => t.google_id) : [];
  let lugares = lugares0.filter(p => (p.internationalPhoneNumber || p.websiteUri) && !ya.includes(p.id) && !repu.includes(p.id) &&
    (admiteGnc(tipo) || !esSoloGnc(p.displayName.text)) &&
    distancia(lat, lng, p.location.latitude, p.location.longitude) <= radioKm);
  // Google mezcla rubros: la IA (modelo barato) se queda solo con los que hacen este trabajo
  if (lugares.length) {
    try {
      const r = await ia(MODELO_BARATO(), 'Filtrás negocios de Google Maps en Argentina. Devolvé los números de los que SÍ son del rubro pedido. ' +
        (esOficial(tipo) ? 'Rubro oficial: SOLO concesionarios o talleres OFICIALES de esa marca (no multimarca, no lubricentros, no repuestos). ' : '') +
        (admiteGnc(tipo) ? '' : 'Los talleres que SOLO hacen GNC (gas) NO sirven para este rubro. ') + 'Ante la duda, dejalo afuera.', [{ role: 'user', content: 'Rubro: ' + (esOficial(tipo) ? 'concesionario o taller oficial ' + tipo.slice(8) : tipo) + '\n' +
        lugares.map((p, n) => n + ') ' + p.displayName.text + (p.primaryTypeDisplayName ? ' [' + p.primaryTypeDisplayName.text + ']' : '')).join('\n') }],
        500, { type: 'object', properties: { sirven: { type: 'array', items: { type: 'integer' } } }, required: ['sirven'] });
      lugares = lugares.filter((p, n) => (r.sirven || []).includes(n));
    } catch (e) { console.error('Filtro de rubro falló', e.message); }
  }
  if (lugares.length) await q(db().from('talleres').upsert(lugares.map(p => ({
    google_id: p.id, tipo, nombre: p.displayName.text, telefono: p.internationalPhoneNumber || '', direccion: p.formattedAddress || '',
    lat: p.location.latitude, lng: p.location.longitude, rating: p.rating || 0, resenas: p.userRatingCount || 0, web: p.websiteUri || ''
  })), { onConflict: 'google_id,tipo', ignoreDuplicates: true }));
  return lugares.length;
}

// Busca talleres de un rubro cerca del auto. Agranda la distancia hasta llegar a "minimo".
async function buscarTalleres(a, tipo, cuantos, minimo) {
  cuantos = cuantos || MAX_TALLERES; minimo = minimo || MIN_POR_RUBRO;
  let lat = a.lat, lng = a.lng;
  if (!lat) {
    [lat, lng] = await geocodificar(a.direccion);
    if (!lat) return [];
    await q(db().from('autos').update({ lat, lng }).eq('id', a.id));
    a.lat = lat; a.lng = lng;
  }
  const cerca = async km => (await talleresCerca(lat, lng, km, tipo)).filter(t => t.en_lista !== 'no' && (t.telefono || t.whatsapp) && (admiteGnc(tipo) || !esSoloGnc(t.nombre)));
  let lista = [];
  for (const km of radiosDe(tipo)) {
    lista = await cerca(km);
    if (lista.length < cuantos && await buscarEnGoogle(lat, lng, tipo, km)) lista = await cerca(km);
    if (lista.length >= minimo) break;
  }
  const puntaje = t => (t.en_lista === 'si' ? 1000 : 0) + (esCelular(t.whatsapp || t.telefono) ? 100 : 0) + Number(t.rating) * Math.log10(Number(t.resenas) + 1) - t.km;
  const buenos = lista.filter(t => t.en_lista === 'si' || (Number(t.rating) >= 4 && Number(t.resenas) >= 10));
  const resto = lista.filter(t => !buenos.includes(t));
  return buenos.sort((x, y) => puntaje(y) - puntaje(x)).concat(resto.sort((x, y) => puntaje(y) - puntaje(x))).slice(0, cuantos);
}

// Service: 5 talleres oficiales de la marca + 5 lubricentros (si faltan lubricentros, se completa con talleres mecánicos)
async function talleresParaService(a) {
  const oficiales = await buscarTalleres(a, rubroOficial(a.marca), SERVICE_POR_GRUPO, SERVICE_POR_GRUPO);
  let otros = await buscarTalleres(a, 'lubricentro', SERVICE_POR_GRUPO, SERVICE_POR_GRUPO);
  if (otros.length < SERVICE_POR_GRUPO) {
    const ya = new Set(otros.map(t => t.google_id || t.id));
    const mec = (await buscarTalleres(a, 'mecánica', SERVICE_POR_GRUPO, SERVICE_POR_GRUPO)).filter(t => !ya.has(t.google_id || t.id));
    otros = otros.concat(mec).slice(0, SERVICE_POR_GRUPO);
  }
  return { lista: oficiales.concat(otros), oficiales: oficiales.length, otros: otros.length };
}

// ================== MENSAJES PARA TALLERES ==================
// Mensajes a talleres: escritos como los escribiría Hernán, sin plazos ni "necesita esto:"
const sinPunto = t => String(t || '').trim().replace(/[.\s]+$/, '');
function mensajeTaller(c, a, primeraVez) {
  const pedido = sinPunto(c.pedido), auto = lindo(a.marca + ' ' + a.modelo) + ' ' + a.anio + (a.patente ? ', patente ' + a.patente : '') +
    (c._fotos ? '. Te paso ' + (c._fotos === 1 ? 'una foto' : 'fotos') + ': ' + linkFotosCaso(c.id) : '');
  const firma = '\n\nHernán Bové de Autoinfinity';
  if (c.modificado) return 'Hola! Te escribo de nuevo de Autoinfinity: el cliente cambió el pedido y ahora necesita ' + pedido + '. Tiene un ' + auto + '. ¿Me pasás precio y cuándo lo podrías hacer? ¡Gracias!' + firma;
  if (!primeraVez) return 'Hola! Te escribo de Autoinfinity (agencia de autos usados en Olivos). Tengo otro cliente cerca tuyo que necesita ' + pedido + '. Tiene un ' + auto + '. ¿Me pasás precio y cuándo lo podrías hacer? ¡Gracias!' + firma;
  // Etapa de prueba: solo el pedido, sin hablar de la app ni prometer más trabajos
  if (!INVITAR()) return 'Hola! Te escribo de Autoinfinity, agencia de autos usados en Olivos. Tengo un cliente cerca tuyo que necesita ' + pedido + '. Tiene un ' + auto + '.\n\n' +
    '¿Me pasás precio y cuándo lo podrías hacer? ¡Gracias!' + firma;
  const ej = ejemploRubro(c.tipo_taller);
  return 'Hola! Somos Autoinfinity, agencia de autos usados en Olivos. Con nuestra app, cuando un cliente necesita, por ejemplo, ' + ej[0] +
    ', le pedimos presupuesto a ' + ej[1] + ' de su zona y él elige y te contacta directo. Sin intermediarios ni comisiones.\n\n' +
    'Ahora tengo un cliente cerca tuyo que necesita ' + pedido + '. Tiene un ' + auto + '.\n\n' +
    '¿Me pasás precio y cuándo lo podrías hacer? Si te sirve, te sumo a nuestra lista para los próximos pedidos.' + firma;
}
const mensajeCierre = c => 'Hola! Te escribo de Autoinfinity por el presupuesto que te pedí (' + sinPunto(c.pedido) +
  '). El cliente ya lo resolvió, así que lo cerramos. ¡Gracias' + (INVITAR() ? ', pronto te mandamos más trabajos!' : ' por responder!');
function mensajeInvitacion(t) {
  const ej = ejemploRubro(t.tipo);
  return 'Hola! Somos Autoinfinity, agencia de autos. Con nuestra app, cuando un cliente de tu zona necesita, por ejemplo, ' + ej[0] +
    ', le pedimos presupuesto a ' + ej[1] + ' cercanos y él te contacta directo. Sin intermediarios ni comisiones.\n\n' +
    '¿Querés recibir pedidos? Dejanos tus datos acá (1 minuto): ' + linkAlta(t.id);
}

// Pedidos en los que ya les escribimos a estos talleres (para no repetirles la presentación)
async function contactados(tallerIds) {
  if (!tallerIds.length) return [];
  return q(db().from('envios').select('taller_id,caso_id').in('taller_id', tallerIds).in('estado', ['enviado', 'respondio', 'no cotiza']));
}
const esPrimeraVez = (t, casoId, filas) => t.en_lista !== 'si' && !filas.some(x => x.taller_id === t.id && x.caso_id !== casoId);

// Manda por WhatsApp el pedido a los talleres que todavía no lo recibieron
async function enviarPedidoWhatsApp(casoId) {
  if (!waConfigurado()) return { enviados: 0 };
  const c = await q(db().from('casos').select('*, autos(*)').eq('id', casoId).single());
  let envios = await q(db().from('envios').select('*, talleres(*)').eq('caso_id', casoId).eq('estado', 'pendiente'));
  if (waModoPrueba()) envios = envios.slice(0, WA_PRUEBA_MAX());
  c._fotos = (await fotosDeCaso(c)).length;
  const filas = await contactados(envios.map(e => e.taller_id));
  let enviados = 0;
  for (const e of envios) {
    const t = e.talleres;
    const primeraVez = esPrimeraVez(t, casoId, filas);
    const r = await mandarWhatsApp(t.whatsapp || t.telefono, mensajeTaller(c, c.autos, primeraVez), t.nombre);
    await q(db().from('envios').update(r.ok ? { estado: 'enviado', wa_error: '' } : { wa_error: r.error || '' })
      .eq('caso_id', casoId).eq('taller_id', t.id));
    if (r.ok) enviados++;
  }
  return { enviados };
}

// Avisa por WhatsApp a los talleres que el pedido se cerró. Si no se puede, queda en el panel para hacerlo a mano.
async function enviarCierreWhatsApp(casoId) {
  if (!waConfigurado()) return;
  const c = await q(db().from('casos').select('*').eq('id', casoId).single());
  // Solo a los que respondieron: a quien nunca contestó no se le escribe de nuevo (riesgo de bloqueo)
  let envios = await q(db().from('envios').select('*, talleres(*)').eq('caso_id', casoId).eq('estado', 'respondio'));
  envios = envios.filter(e => e.taller_id !== c.taller_elegido);
  if (waModoPrueba()) envios = envios.slice(0, 1);
  let todos = true;
  for (const e of envios) {
    const r = await mandarWhatsApp(e.talleres.whatsapp || e.talleres.telefono, mensajeCierre(c), e.talleres.nombre);
    if (!r.ok) todos = false;
  }
  if (todos) await q(db().from('casos').update({ avisado: new Date().toISOString() }).eq('id', casoId));
}

// ================== CASOS Y COTIZACIONES ==================
async function casoMio(email, id) {
  const c = await q(db().from('casos').select('*').eq('id', id).maybeSingle());
  if (!c) aviso('Pedido no encontrado');
  if (!esAdmin(email)) await autoDe(email, c.auto_id); // los admins pueden ver cualquier pedido (para ayudar al cliente)
  return c;
}

export async function pedirCotizaciones(email, casoId, patente, direccion) {
  const modo = 'normal';
  const c = await casoMio(email, casoId);
  if (c.estado !== 'nuevo') aviso('Este pedido ya se envió');
  if (c.modo === 'lista') aviso('Esto hay que revisarlo en el taller: te mostramos los talleres cerca, no se cotiza por mensaje.');
  if (!esAdmin(email)) {
    const desde = new Date(Date.now() - 864e5).toISOString();
    const { count } = await db().from('casos').select('id', { count: 'exact', head: true }).eq('email', email).neq('estado', 'nuevo').gte('fecha', desde);
    if (count >= TOPE_PEDIDOS_DIA()) aviso('Hoy ya hiciste ' + count + ' pedidos de presupuesto. Probá mañana, o escribinos desde Contactanos si es urgente.');
  }
  const a = await q(db().from('autos').select('*').eq('id', c.auto_id).single());
  // Autos cargados antes de que se pidiera la patente: se la pedimos acá (los talleres la usan para cotizar)
  const pat = limpiarPatente(patente);
  if (pat && !a.patente) {
    if (!patenteValida(pat)) aviso('Revisá la patente: tiene que ser como AB123CD o ABC123');
    const { error } = await db().from('autos').update({ patente: pat }).eq('id', a.id);
    if (!error) a.patente = pat;
  }
  await ponerDireccion(a, direccion);
  let lista, nota = '';
  if (c.tipo === 'service') {
    const r = await talleresParaService(a);
    lista = r.lista;
    nota = ' (' + r.oficiales + ' oficiales ' + a.marca + ' + ' + r.otros + ' lubricentros/talleres)' +
      (r.oficiales < 3 || r.otros < 3 ? ' ⚠️ No llegamos a 3 y 3: sumá talleres a mano desde el panel.' : '');
  } else lista = await buscarTalleres(a, c.tipo_taller || 'mecánica');
  const vence = new Date(cierreHabil(Date.now(), HORAS_PEDIDO));   // sábados, domingos y feriados no cuentan
  if (lista.length) await q(db().from('envios').upsert(lista.map(t => ({ caso_id: casoId, taller_id: t.id })), { onConflict: 'caso_id,taller_id', ignoreDuplicates: true }));
  await q(db().from('casos').update({ modo, vence: vence.toISOString(), estado: 'cotizando' }).eq('id', casoId));
  const wa = await enviarPedidoWhatsApp(casoId).catch(e => { console.error('WhatsApp pedido', e); return { enviados: 0 }; });
  await avisarAdmins('Nuevo pedido para cotizar: ' + c.titulo,
    'Hay ' + lista.length + ' talleres' + nota + '.' + (lista.length ? '' : ' No se encontraron solos: agregalos a mano.') +
    (wa.enviados ? ' Se mandaron ' + wa.enviados + ' WhatsApp' + (waModoPrueba() ? ' (modo prueba: te llegan a vos).' : '.') : '') +
    '\nPanel Autoinfinity: ' + appUrl());
  return verCaso(email, casoId);
}

async function resenasTaller(tallerId) {
  const cols = 'calificacion,comentario,foto_resena,fecha_resena,fecha,email,titulo';
  const traer = c => q(db().from('casos').select(c).eq('taller_elegido', tallerId).not('calificacion', 'is', null).order('fecha_resena', { ascending: false }).limit(20));
  let r;
  try { r = await traer(cols + ',precio_opinion,tiempo_opinion'); } catch (e) { r = await traer(cols); } // por si todavía no está el SQL nuevo
  if (r.length < MIN_RESENAS) return { n: r.length, faltan: MIN_RESENAS - r.length };
  const votos = campo => r.map(x => x[campo]).filter(Boolean);
  const cuenta = (arr, v) => arr.filter(x => x === v).length;
  const precios = votos('precio_opinion'), tiempos = votos('tiempo_opinion');
  const precio = precios.length >= 3 ? ['barato', 'normal', 'caro'].map(v => [v, cuenta(precios, v)]).sort((x, y) => y[1] - x[1])[0][0] : '';
  const tiempo = tiempos.length >= 3 ? (cuenta(tiempos, 'tardo') / tiempos.length >= 0.4 ? 'tarda' : 'cumple') : '';
  const us = await q(db().from('usuarios').select('email,nombre').in('email', [...new Set(r.map(x => x.email))]));
  const nombre = e => String((us.find(x => x.email === e) || {}).nombre || 'Cliente').split(' ')[0];
  return {
    n: r.length, faltan: 0, precio, tiempo,
    prom: Math.round(r.reduce((s, x) => s + Number(x.calificacion), 0) / r.length * 10) / 10,
    lista: r.map(x => ({ estrellas: Number(x.calificacion), texto: x.comentario || '', foto: linkFotoPublica(x.foto_resena),
      fecha: fd(x.fecha_resena || x.fecha), nombre: nombre(x.email), trabajo: x.titulo || '' }))
  };
}

export async function verCaso(email, casoId) {
  let c = await casoMio(email, casoId);
  if (c.estado === 'cotizando' && c.vence && new Date(c.vence) < new Date()) { await cerrarVencido(c); c = await casoMio(email, casoId); }
  const a = await q(db().from('autos').select('*').eq('id', c.auto_id).single());
  const envios = await q(db().from('envios').select('estado').eq('caso_id', casoId));
  const cots = await q(db().from('cotizaciones').select('*, talleres(*)').eq('caso_id', casoId)); // el informe se llena en vivo, a medida que llegan
  const cotizaciones = await Promise.all(cots.map(async x => {
    const t = x.talleres || {};
    return {
      placeId: t.id, googleId: t.google_id || '', nombre: t.nombre || '', telefono: t.whatsapp || t.telefono || '',
      direccion: t.direccion || '', rating: Number(t.rating) || 0, resenas: Number(t.resenas) || 0,
      distancia: (a.lat && t.lat) ? redondo1(distancia(a.lat, a.lng, t.lat, t.lng)) : null,
      precio: Number(x.precio) || 0, cuando: x.cuando || '', incluye: x.incluye || '', interna: await resenasTaller(t.id),
      disponible: x.disponible || null, oficial: esOficial(t.tipo), rubro: esOficial(t.tipo) ? 'Oficial ' + lindo(t.tipo.slice(8)) : (t.tipo || '')
    };
  }));
  const el = c.taller_elegido ? await q(db().from('talleres').select('*').eq('id', c.taller_elegido).maybeSingle()) : null;
  let talleres = [];
  if (c.modo === 'lista') {
    const filas = await q(db().from('envios').select('talleres(*)').eq('caso_id', casoId));
    talleres = await Promise.all(filas.map(x => x.talleres).filter(Boolean).map(async t => ({
      placeId: t.id, googleId: t.google_id || '', nombre: t.nombre, telefono: t.whatsapp || t.telefono || '', direccion: t.direccion || '',
      rating: Number(t.rating) || 0, resenas: Number(t.resenas) || 0, distancia: (a.lat && t.lat) ? redondo1(distancia(a.lat, a.lng, t.lat, t.lng)) : null,
      oficial: esOficial(t.tipo), rubro: esOficial(t.tipo) ? 'Oficial ' + lindo(t.tipo.slice(8)) : (t.tipo || ''), interna: await resenasTaller(t.id)
    })));
  }
  return {
    lista: c.modo === 'lista', talleres, cotizable: c.modo !== 'lista',
    id: c.id, tipo: c.tipo, fecha: fd(c.fecha), auto: a.marca + ' ' + a.modelo + ' ' + a.anio,
    titulo: c.titulo, descripcion: c.descripcion, fotoUrl: await linkFotoPrivada(c.foto_path), nFotos: (await fotosDeCaso(c)).length,
    explicacion: c.explicacion, queHacer: c.que_hacer, seguridad: c.seguridad,
    urgencia: c.urgencia, tipoTaller: c.tipo_taller, modo: c.modo,
    vence: f(c.vence), venceMs: c.vence ? new Date(c.vence).getTime() : 0, pedido: c.pedido,
    admin: esAdmin(email), estado: c.estado, consultados: envios.length,
    respondieron: envios.filter(e => e.estado === 'respondio').length, cotizaciones,
    elegido: el ? { placeId: el.id, nombre: el.nombre, telefono: el.whatsapp || el.telefono, direccion: el.direccion } : null,
    calificacion: Number(c.calificacion) || 0, comentario: c.comentario,
    sinPatente: !a.patente, autoId: a.id, kmUltimo: a.km_ultima, resumenCliente: c.resumen_cliente || '',
    mantenimiento: c.mantenimiento || (c.tipo === 'service' ? 'service' : '')
  };
}

// El auto se pudo cargar sin dirección: para buscar talleres cerca hace falta, así que se pide en ese momento y queda guardada.
async function ponerDireccion(a, direccion) {
  if (a.direccion) return;
  const dir = String(direccion || '').trim().slice(0, 200);
  if (dir.length < 5) aviso('Decinos dónde está el auto (calle, número y localidad) para buscar talleres cerca');
  const [lat, lng] = await geocodificar(dir);
  await q(db().from('autos').update({ direccion: dir, lat, lng }).eq('id', a.id));
  Object.assign(a, { direccion: dir, lat, lng });
  if (lat) await crearZona(lat, lng, dir).catch(e => console.error('crearZona', e));
}
// Casos que no se cotizan (hay que llevar el auto): se muestra la lista de talleres cerca y no se contacta a nadie
export async function verTalleres(email, casoId, direccion) {
  const c = await casoMio(email, casoId);
  if (c.modo !== 'lista') aviso('Este pedido se cotiza con los talleres');
  if (c.estado !== 'nuevo') return verCaso(email, casoId);
  const a = await q(db().from('autos').select('*').eq('id', c.auto_id).single());
  await ponerDireccion(a, direccion);
  const lista = await buscarTalleres(a, c.tipo_taller || 'mecánica', 10, 5);
  if (lista.length) await q(db().from('envios').upsert(lista.map(t => ({ caso_id: casoId, taller_id: t.id, estado: 'lista' })), { onConflict: 'caso_id,taller_id', ignoreDuplicates: true }));
  await q(db().from('casos').update({ estado: 'listo' }).eq('id', casoId));
  await avisarMovimiento(email, 'Pidió talleres cerca (sin cotizar): ' + c.titulo, 'Le mostramos ' + lista.length + ' talleres de ' + c.tipo_taller + '. No se contactó a ninguno.');
  return verCaso(email, casoId);
}

export async function elegirTaller(email, casoId, tallerId) {
  const c = await casoMio(email, casoId);
  if (c.modo === 'lista') {
    const en = await q(db().from('envios').select('taller_id').eq('caso_id', casoId).eq('taller_id', tallerId).limit(1));
    if (!en.length) aviso('Ese taller no está en tu lista');
  } else {
    const cot = await q(db().from('cotizaciones').select('id').eq('caso_id', casoId).eq('taller_id', tallerId).limit(1));
    if (!cot.length) aviso('Ese taller no cotizó este pedido');
  }
  const dato = { estado: 'elegido', taller_elegido: tallerId };
  const r = await db().from('casos').update({ ...dato, elegido_en: new Date().toISOString() }).eq('id', casoId);
  if (r.error) await q(db().from('casos').update(dato).eq('id', casoId)); // falta el SQL nuevo
  if (c.modo !== 'lista') await enviarCierreWhatsApp(casoId).catch(e => console.error('Cierre WhatsApp', e));
  await avisarAdmins((c.modo === 'lista' ? 'Cliente fue a un taller de la lista: ' : 'Cliente eligió taller: ') + c.titulo, 'Panel Autoinfinity: ' + appUrl());
  return verCaso(email, casoId);
}
export async function cortarCaso(email, casoId) {
  const c = await casoMio(email, casoId);
  // Había elegido un taller y al final no fue: el pedido se cierra y ese taller no queda como elegido (a los demás ya se les avisó al elegir)
  if (c.estado === 'elegido' && !c.calificacion) {
    await q(db().from('casos').update({ estado: 'cerrado', taller_elegido: null }).eq('id', casoId));
    await avisarAdmins('Cliente no fue al taller que había elegido: ' + c.titulo, 'Panel Autoinfinity: ' + appUrl());
    return verCaso(email, casoId);
  }
  if (!['cotizando', 'listo', 'nuevo'].includes(c.estado)) aviso('Este pedido ya está cerrado');
  await q(db().from('casos').update({ estado: 'cerrado' }).eq('id', casoId));
  await enviarCierreWhatsApp(casoId).catch(e => console.error('Cierre WhatsApp', e));
  await avisarAdmins('Cliente cerró el pedido: ' + c.titulo, 'Panel Autoinfinity: ' + appUrl());
  return verCaso(email, casoId);
}
// El cliente cambia lo que pidió (ej: 2 cubiertas en vez de 4): se borra lo cotizado y se les avisa de nuevo a los talleres
export async function modificarPedido(email, casoId, texto) {
  const c = await casoMio(email, casoId);
  texto = String(texto || '').trim().slice(0, 300);
  if (!texto) aviso('Escribí qué necesitás');
  if (c.estado !== 'cotizando') aviso('Solo se puede modificar mientras se está cotizando');
  if (c.modificado && Date.now() - new Date(c.modificado) < 10 * 60000) aviso('Ya modificaste el pedido hace un momento. Esperá unos minutos para no molestar a los talleres.');
  await q(db().from('casos').update({ pedido: texto, modificado: new Date().toISOString() }).eq('id', casoId));
  await q(db().from('cotizaciones').delete().eq('caso_id', casoId));
  await q(db().from('envios').update({ estado: 'pendiente', wa_error: '' }).eq('caso_id', casoId).neq('estado', 'no cotiza'));
  await enviarPedidoWhatsApp(casoId).catch(e => console.error('WhatsApp modificado', e));
  await avisarAdmins('Cliente modificó el pedido: ' + c.titulo, 'Ahora pide: ' + texto + '\nPanel Autoinfinity: ' + appUrl());
  return verCaso(email, casoId);
}
// SOLO PARA PRUEBAS: cierra el plazo ya y genera el informe
export async function forzarInforme(email, casoId) {
  soloAdmin(email);
  const c = await q(db().from('casos').select('*').eq('id', casoId).maybeSingle());
  if (!c || c.estado !== 'cotizando') aviso('Este pedido no está cotizando');
  await cerrarVencido(c);
  return verCaso(email, casoId);
}

export async function calificar(email, casoId, n, comentario, foto, precio, tiempo, hizo, kmHizo) {
  const c = await casoMio(email, casoId);
  n = Number(n);
  if (!(n >= 1 && n <= 5)) aviso('Tocá las estrellas');
  if (c.estado !== 'elegido') aviso('Primero elegí el taller');
  // Si era un mantenimiento (service, distribución, cubiertas) y se hizo, queda en la bitácora y arranca el contador de nuevo
  const mant = c.mantenimiento || (c.tipo === 'service' ? 'service' : '');
  let anotar = null;
  if (mant && hizo && !c.calificacion) {
    const a = await q(db().from('autos').select('*').eq('id', c.auto_id).single());
    const km = kmHizo === '' || kmHizo == null ? a.km_ultima : Math.round(Number(kmHizo));
    if (!(km > 0)) aviso('Poné el kilometraje al que lo hiciste');
    if (km > a.km_ultima + 3000) aviso('Ese kilometraje es mucho más alto que el último que cargaste (' + fmtKm(a.km_ultima) + ' km). Actualizá primero los km desde el inicio.');
    anotar = { a, km };
  }
  let foto_resena = '';
  if (foto) foto_resena = await subirFoto('resenas', casoId + '.jpg', foto);
  const datos = { calificacion: Math.round(n), comentario: String(comentario || '').slice(0, 1000), foto_resena, fecha_resena: new Date().toISOString() };
  const conOpinion = { ...datos };
  if (['barato', 'normal', 'caro'].includes(precio)) conOpinion.precio_opinion = precio;
  if (['rapido', 'enplazo', 'tardo'].includes(tiempo)) conOpinion.tiempo_opinion = tiempo;
  let { error } = await db().from('casos').update(conOpinion).eq('id', casoId);
  if (error && /precio_opinion|tiempo_opinion/.test(error.message)) ({ error } = await db().from('casos').update(datos).eq('id', casoId)); // falta el SQL nuevo
  if (error) throw error;
  if (anotar) {
    await q(db().from('mantenimientos').insert({ auto_id: c.auto_id, tipo: mant, fecha: hoyISO(), km: anotar.km, nota: 'Hecho con Autoinfinity', fuente: 'app', caso_id: casoId }))
      .catch(e => console.error('mantenimientos (falta correr el SQL nuevo)', e.message));
    if (anotar.km > anotar.a.km_ultima) {
      await q(db().from('lecturas').insert({ auto_id: c.auto_id, km: anotar.km, fuente: 'manual' }));
      await q(db().from('autos').update({ km_ultima: anotar.km, fecha_ultima: new Date().toISOString() }).eq('id', c.auto_id));
    }
  }
  const tal = (await q(db().from('talleres').select('nombre').eq('id', c.taller_elegido).maybeSingle())) || {};
  await avisarMovimiento(email, 'Calificación ' + '★'.repeat(Math.round(n)) + ' a ' + (tal.nombre || 'un taller'), c.titulo + (comentario ? '\nComentario: ' + String(comentario).slice(0, 1000) : ''));
  return verCaso(email, casoId);
}

// Bitácora: lo que se hizo con la app (pedidos) y lo que el cliente anotó a mano (mantenimientos)
export async function historial(email, autoId) {
  let ids = await idsDeMisAutos(email);
  if (autoId) { await autoDe(email, autoId, { congelado: true }); ids = [autoId]; }
  if (!ids.length) return [];
  const casos = await q(db().from('casos').select('id,titulo,fecha,tipo,autos(marca,modelo)').in('auto_id', ids)
    .order('fecha', { ascending: false }).limit(200));
  const autos = await q(db().from('autos').select('id,marca,modelo').in('id', ids));
  const nombre = id => { const a = autos.find(x => x.id === id); return a ? a.marca + ' ' + a.modelo : ''; };
  const mant = (await traerMant(ids)).filter(m => m.fecha);
  const conMant = new Set(mant.filter(m => m.caso_id).map(m => m.caso_id));   // el pedido ya aparece como "Service hecho"
  const filas = casos.filter(c => !conMant.has(c.id)).map(c => ({ id: c.id, kind: 'caso', titulo: c.titulo, fecha: fd(c.fecha), orden: new Date(c.fecha).getTime(),
    auto: c.autos ? c.autos.marca + ' ' + c.autos.modelo : '', tipo: c.tipo }))
    .concat(mant.map(m => ({ id: m.caso_id || m.id, kind: 'mant', mid: m.id, casoId: m.caso_id || '', titulo: NOMBRE_MANT[m.tipo] || 'Anotación', tipo: m.tipo,
      nota: m.nota || '', km: m.km, fecha: fd(m.fecha + 'T12:00:00Z'), orden: new Date(m.fecha + 'T12:00:00Z').getTime(), auto: nombre(m.auto_id),
      borrable: m.fuente !== 'app', declarado: m.fuente === 'pregunta', taller: m.taller_nombre || '', comprobante: !!m.comprobante })));
  return filas.sort((x, y) => y.orden - x.orden);
}

// ================== CIERRE DE PLAZOS ==================
async function cerrarVencido(c) {
  const hecho = await q(db().from('casos').update({ estado: 'listo' }).eq('id', c.id).eq('estado', 'cotizando').select('id'));
  if (!hecho.length) return; // otro proceso ya lo cerró
  const { count } = await db().from('cotizaciones').select('id', { count: 'exact', head: true }).eq('caso_id', c.id);
  await avisarCliente(c, count ? 'Ya tenés tu informe: ' + count + ' talleres cotizaron' : 'Tu pedido de presupuesto cerró',
    (count ? 'Entrá a la app para comparar precios, reseñas y cercanía: '
      : 'Esta vez ningún taller respondió a tiempo. Podés pedirlo de nuevo desde la app: ') + appUrl());
}
export async function revisarVencidos() {
  const casos = await q(db().from('casos').select('*').eq('estado', 'cotizando').lt('vence', new Date().toISOString()).limit(50));
  for (const c of casos) await cerrarVencido(c).catch(e => console.error('cerrarVencido', e));
  return casos.length;
}

// ================== MAILS ==================
async function avisarAdmins(asunto, texto) {
  await mandarMail({ to: admins(), subject: asunto, text: texto });
}
// Avisos de lo que hacen los clientes (no de lo que hacen los admins). Se apagan con AVISOS_ADMIN=no
async function avisarMovimiento(email, asunto, texto) {
  if (env('AVISOS_ADMIN') === 'no' || esAdmin(email)) return;
  const u = (await q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle())) || {};
  await mandarMail({ to: admins(), subject: asunto, text: (u.nombre || '') + ' · ' + email + '\n\n' + texto + '\n\nPanel Autoinfinity: ' + appUrl() + '/?panel=1' })
    .catch(e => console.error('avisarMovimiento', e));
}
// Cuando algo falla de nuestro lado, le llega un mail a los admins (máximo uno cada 30 minutos por el mismo error)
const _errAvisados = new Map();
export async function avisarError(donde, e) {
  try {
    const msg = String((e && e.message) || e).slice(0, 400), clave = donde + '|' + msg.slice(0, 80);
    if (Date.now() - (_errAvisados.get(clave) || 0) < 30 * 60000) return false;
    _errAvisados.set(clave, Date.now());
    const pila = String((e && e.stack) || '').split('\n').slice(1, 5).join('\n');
    return await mandarMail({ to: admins(), subject: '⚠️ Falló algo en la app: ' + donde,
      text: 'Dónde: ' + donde + '\nQué pasó: ' + msg + (pila ? '\n\n' + pila : '') + '\n\nHora: ' + f(new Date()) +
        '\nSi un cliente avisó, se puede ver el detalle en Vercel → Logs.' });
  } catch (x) { console.error('avisarError', x); return false; }
}
async function avisarCliente(c, asunto, texto) {
  const filas = await q(db().from('auto_usuarios').select('email').eq('auto_id', c.auto_id));
  if (filas.length) await mandarMail({ to: filas.map(x => x.email), subject: asunto, text: texto + FIRMA });
}

// Todos los días: pedir kilómetros y avisar del service
export async function avisos() {
  let desde = 0, mandados = 0;
  for (;;) {
    const autos = await q(db().from('autos').select('*, auto_usuarios(email)').order('creado').range(desde, desde + 499));
    const mant = await traerMant(autos.map(x => x.id));
    await conFichas(autos);
    for (const a of autos) {
      if (!ACTIVO(a)) continue;
      const c = calcular(a, mant.filter(m => m.auto_id === a.id)), auto = c.marca + ' ' + c.modelo;
      let asunto = '', texto = '';
      if (c.diasSinCargar >= c.cadaKm && c.diasSinCargar % c.cadaKm === 0) {
        asunto = 'Actualizá los kilómetros de tu ' + auto;
        texto = 'Hola! Hace ' + c.diasSinCargar + ' días que no cargás los kilómetros de tu ' + auto +
          '. Sacale una foto al tablero desde la app y listo: ' + appUrl() + '/?km=' + a.id;
      } else if (c.mant.service.estado !== 'nose' && c.faltanDias <= 15 && a.aviso_service !== c.proximoService) {
        // Una sola vez por service. Se anota ANTES de mandar: si no se puede anotar, no se manda (así nunca se repite todos los días)
        const { error } = await db().from('autos').update({ aviso_service: c.proximoService }).eq('id', a.id);
        if (error) { console.error('aviso_service (falta correr el SQL nuevo)', error.message); continue; }
        asunto = 'Se acerca el service de tu ' + auto;
        texto = 'Hola! En unas ' + (c.faltanDias <= 7 ? 'semanas' : '2 semanas') + ' tu ' + auto + ' llega a los ' + fmtKm(c.proximoService) +
          ' km y le toca el service. Desde la app te conseguimos presupuestos de talleres cerca: ' + appUrl();
      } else {
        // Distribución (solo autos con correa) y cubiertas: un aviso por vez que se acerca, una sola vez cada uno
        let ya = {}; try { ya = JSON.parse(a.aviso_mant || '{}'); } catch (e) {}
        for (const t of ['distribucion', 'cubiertas']) {
          const m = c.mant[t];
          if (t === 'distribucion' && a.distribucion !== 'correa') continue;
          if (!['pronto', 'vencido'].includes(m.estado)) continue;
          const clave = String(m.proximoKm || m.proximaFecha);
          if (ya[t] === clave) continue;
          const { error } = await db().from('autos').update({ aviso_mant: JSON.stringify({ ...ya, [t]: clave }) }).eq('id', a.id);
          if (error) { console.error('aviso_mant (falta correr el SQL nuevo)', error.message); break; }
          if (t === 'distribucion') {
            asunto = 'Se acerca el cambio de distribución de tu ' + auto;
            texto = 'Hola! Tu ' + auto + ' está llegando al cambio de distribución (' + (m.original ? 'la correa de fábrica se cambia a los ' : 'cada ') + txtIntervalo(m) + ', lo que primero se cumpla). Es el service más importante: ' +
              'si la correa se corta, se rompe el motor. Desde la app te conseguimos presupuestos de talleres cerca: ' + appUrl();
          } else {
            asunto = 'Se acerca el cambio de neumáticos de tu ' + auto;
            texto = (m.revision ? 'Hola! Se acerca el momento de cambiar ' + (m.cuales || 'los neumáticos') + ' de tu ' + auto + ', como te dijeron en la gomería.'
              : 'Hola! Los neumáticos de tu ' + auto + ' están llegando a los 40.000 km o a los 5 años.') + ' Pedí presupuestos desde la app, comparás precios de talleres cerca: ' + appUrl();
          }
          break;
        }
      }
      const para = (a.auto_usuarios || []).map(x => x.email);
      if (asunto && para.length && await mandarMail({ to: para, subject: asunto, text: texto + FIRMA })) mandados++;
    }
    if (autos.length < 500) break;
    desde += 500;
  }
  mandados += await avisosVencimientos().catch(e => { console.error('avisosVencimientos', e.message); return 0; });
  mandados += await recordatoriosCalificar().catch(e => { console.error('recordatoriosCalificar', e.message); return 0; });
  return mandados;
}

// Patente: un solo mail por cuota, 5 días antes (se anota ANTES de mandar, así nunca se repite).
// No se le avisa a quien marcó que ya la pagó ni a quien pidió que no le avisen (débito automático).
const PATENTE_AVISO_DIAS = 5;
const PAGO_PATENTE = { capital: 'https://lb.agip.gob.ar/ConsultaPat/', provincia: 'https://app.arba.gov.ar/AvisoDeudas/?imp=1' };
async function avisosPatente(cuando) {
  let mandados = 0;
  const r = await db().from('autos').select('*, auto_usuarios(email)').neq('patente_aviso', 'no').limit(5000);
  if (r.error) return 0;   // todavía no están las columnas nuevas
  for (const a of (r.data || []).filter(ACTIVO)) {
    const p = proximaPatente(a, hoyISO()), c = p.cuota;
    if (!c || c.dias < 0 || c.dias > PATENTE_AVISO_DIAS || String(a.aviso_patente) === c.vence) continue;
    const { error } = await db().from('autos').update({ aviso_patente: c.vence }).eq('id', a.id);
    if (error) { console.error('aviso_patente', error.message); continue; }
    const auto = lindo(a.marca + ' ' + a.modelo), para = (a.auto_usuarios || []).map(x => x.email);
    const que = c.n ? 'La cuota ' + c.n + (c.total ? ' de ' + c.total : '') + ' de la patente' : 'La patente';
    const falta = c.dias === 0 ? 'vence hoy' : c.dias === 1 ? 'vence mañana' : 'vence en ' + c.dias + ' días';
    const link = PAGO_PATENTE[a.radicacion];
    if (para.length && await mandarMail({ to: para, subject: que + ' de tu ' + auto + ' ' + falta,
      text: 'Hola! ' + que + ' de tu ' + auto + ' ' + falta + ' (' + cuando(c.vence) + ').\n\n' +
        (link ? 'Para ver la deuda y pagarla, entrá al sitio oficial con tu patente' + (a.patente ? ' (' + a.patente + ')' : '') + ':\n' + link + '\n\n' : '') +
        'Si ya la pagaste o la tenés en débito automático, marcalo en la app y no te avisamos de más:\n' + appUrl() +
        '\n\nLa app no puede saber si ya pagaste: confirmalo siempre en el sitio oficial.' + FIRMA })) mandados++;
  }
  return mandados;
}

// VTV y licencia: un mail a los 30 días y otro a los 7 (se anota ANTES de mandar, así nunca se repite)
async function avisosVencimientos() {
  let mandados = 0;
  const etapa = dias => dias <= 7 ? 7 : dias <= 30 ? 30 : 0;
  const fraseDias = dias => dias < 0 ? 'ya venció' : dias === 0 ? 'vence hoy' : 'vence en ' + dias + ' días';
  const cuando = fecha => { const [y, m, d] = String(fecha).slice(0, 10).split('-'); return d + '/' + m + '/' + y; };
  const TURNO_VTV = { capital: 'Sacá turno en el sitio oficial de la Ciudad: https://www.suvtv.com.ar/turnos/', provincia: 'Sacá turno en el sitio oficial de la Provincia: https://vtv.gba.gob.ar' };
  const autos = (await q(db().from('autos').select('*, auto_usuarios(email)').not('vtv_vence', 'is', null).limit(2000))).filter(ACTIVO);
  for (const a of autos) {
    const dias = diasHasta(a.vtv_vence), e = etapa(dias);
    if (!e || String(a.aviso_vtv) === a.vtv_vence + '|' + e || (e === 30 && String(a.aviso_vtv) === a.vtv_vence + '|7')) continue;
    const { error } = await db().from('autos').update({ aviso_vtv: a.vtv_vence + '|' + e }).eq('id', a.id);
    if (error) { console.error('aviso_vtv', error.message); continue; }
    const auto = lindo(a.marca + ' ' + a.modelo), para = (a.auto_usuarios || []).map(x => x.email);
    if (para.length && await mandarMail({ to: para, subject: 'La VTV de tu ' + auto + ' ' + fraseDias(dias),
      text: 'Hola! La VTV de tu ' + auto + ' ' + fraseDias(dias) + ' (' + cuando(a.vtv_vence) + ').\n\n' +
        (TURNO_VTV[a.radicacion] || 'Sacá turno con tiempo en el sitio oficial.\nCiudad de Buenos Aires: https://www.suvtv.com.ar/turnos/\nProvincia de Buenos Aires: https://vtv.gba.gob.ar') +
        '\n\nCuando la hagas, cargá el nuevo vencimiento en la app: ' + appUrl() + FIRMA })) mandados++;
  }
  mandados += await avisosPatente(cuando).catch(e => { console.error('avisosPatente', e.message); return 0; });
  // Seguro: un solo aviso, a los 7 días (hay pólizas de 1, 2, 3, 6 o 12 meses)
  const segs = (await q(db().from('autos').select('id,marca,modelo,seguro_vence,aviso_seguro,estado,auto_usuarios(email)').not('seguro_vence', 'is', null).limit(2000))).filter(ACTIVO);
  for (const a of segs) {
    const dias = diasHasta(a.seguro_vence);
    if (dias > 7 || String(a.aviso_seguro) === a.seguro_vence + '|7') continue;
    const { error } = await db().from('autos').update({ aviso_seguro: a.seguro_vence + '|7' }).eq('id', a.id);
    if (error) { console.error('aviso_seguro', error.message); continue; }
    const auto = lindo(a.marca + ' ' + a.modelo), para = (a.auto_usuarios || []).map(x => x.email);
    if (para.length && await mandarMail({ to: para, subject: 'El seguro de tu ' + auto + ' ' + fraseDias(dias),
      text: 'Hola! El seguro de tu ' + auto + ' ' + fraseDias(dias) + ' (' + cuando(a.seguro_vence) + '). Pedile a tu productor la póliza actualizada para no quedar sin cobertura. ' +
        '¿Querés comparar precios? Entrá a la app y tocá "Pedir cotizaciones de seguro": ' + appUrl() + '\n\nCuando renueves, cargá la nueva fecha de vigencia en la app.' + FIRMA })) mandados++;
  }
  const users = await q(db().from('usuarios').select('email,licencia_vence,aviso_licencia').not('licencia_vence', 'is', null).limit(5000));
  for (const u of users) {
    const dias = diasHasta(u.licencia_vence), e = etapa(dias);
    if (!e || String(u.aviso_licencia) === u.licencia_vence + '|' + e || (e === 30 && String(u.aviso_licencia) === u.licencia_vence + '|7')) continue;
    const { error } = await db().from('usuarios').update({ aviso_licencia: u.licencia_vence + '|' + e }).eq('email', u.email);
    if (error) { console.error('aviso_licencia', error.message); continue; }
    if (await mandarMail({ to: [u.email], subject: 'Tu licencia de conducir ' + fraseDias(dias),
      text: 'Hola! Tu licencia de conducir ' + fraseDias(dias) + ' (' + cuando(u.licencia_vence) + '). Renovala con tiempo: manejar con la licencia vencida es multa.\n\n' +
        'Si vivís en Capital, el trámite se inicia acá: https://tramitesdigitales.buenosaires.gob.ar/formulario/formularioTemplate/renovacionlicenciadeconducir\nSi vivís en Provincia, se renueva en tu municipio: entrá a la app, tocá Renovar la licencia y te ayudamos a buscar dónde.\n\n' +
        'Cuando la renueves, cargá el nuevo vencimiento en la app: ' + appUrl() + FIRMA })) mandados++;
  }
  return mandados;
}

// "¿Elegiste un taller? Calificalo": a los 3 días (y otra vez a los 10 si eligió y no calificó).
// Las calificaciones son lo que permite recomendar mejores talleres, por eso se insiste poco pero se insiste.
async function recordatoriosCalificar() {
  const dias = n => new Date(Date.now() - n * 864e5).toISOString();
  let mandados = 0;
  const mail = async (c, asunto, texto) => {
    // se anota ANTES de mandar: si no se puede anotar (falta el SQL nuevo), no se manda, así nunca se repite todos los días
    const { error } = await db().from('casos').update({ recordatorios: (c.recordatorios || 0) + 1 }).eq('id', c.id);
    if (error) { console.error('recordatorios (falta correr el SQL nuevo)', error.message); return; }
    await avisarCliente(c, asunto, texto + '\n\n' + appUrl() + '/?caso=' + c.id);
    mandados++;
  };
  // Eligió taller y no calificó
  const elegidos = await q(db().from('casos').select('*').eq('estado', 'elegido').is('calificacion', null)
    .lt('elegido_en', dias(3)).gt('elegido_en', dias(40)).lt('recordatorios', 2).limit(100));
  for (const c of elegidos) {
    const viejo = new Date(c.elegido_en) < new Date(dias(10));
    if ((c.recordatorios || 0) === 0 || (viejo && c.recordatorios === 1))
      await mail(c, '¿Cómo te fue con el taller? · ' + c.titulo,
        'Hola! ¿Ya fuiste al taller? Contanos cómo te fue en 30 segundos. Tu calificación es lo que nos permite recomendar mejores talleres a vos y a otros clientes, y dejar de recomendar a los que no cumplen.');
  }
  // Se cerró el informe y nunca dijo qué eligió
  const sinElegir = await q(db().from('casos').select('*').eq('estado', 'listo').is('taller_elegido', null)
    .lt('vence', dias(3)).gt('vence', dias(30)).eq('recordatorios', 0).limit(100));
  for (const c of sinElegir.filter(x => x.modo !== 'lista'))
    await mail(c, '¿Elegiste un taller? · ' + c.titulo,
      'Hola! Hace unos días te pasamos las cotizaciones. ¿Elegiste un taller? Marcalo en la app y después calificalo: así recomendamos mejor a los talleres.');
  return mandados;
}

// ================== PANEL AUTOINFINITY (ustedes) ==================
export async function panelAdmin(email) {
  soloAdmin(email);
  await revisarVencidos();
  const casos = await q(db().from('casos').select('*, autos(*)').eq('estado', 'cotizando').order('vence').limit(50));
  const ids = casos.map(c => c.id);
  const mails = [...new Set(casos.map(c => c.email).filter(Boolean))];
  const nombresU = mails.length ? await q(db().from('usuarios').select('email,nombre').in('email', mails)) : [];
  const envios = ids.length ? await q(db().from('envios').select('*, talleres(*)').in('caso_id', ids)) : [];
  const filas = await contactados([...new Set(envios.map(e => e.taller_id))]);
  for (const c of casos) c._fotos = (await fotosDeCaso(c)).length;
  const pedidos = casos.map(c => {
    const a = c.autos;
    return {
      casoId: c.id, titulo: c.titulo, modo: c.modo, vence: f(c.vence), auto: a.marca + ' ' + a.modelo,
      usuario: (nombresU.find(u => u.email === c.email) || {}).nombre || '', usuarioMail: c.email || '',
      autoLat: a.lat || null, autoLng: a.lng || null,
      envios: envios.filter(e => e.caso_id === c.id).map(e => {
        const t = e.talleres || {};
        // Primera vez = nunca le escribimos por otro pedido y no está en la lista
        const primeraVez = esPrimeraVez(t, c.id, filas);
        const tel = t.whatsapp || t.telefono;
        return {
          placeId: t.id, googleId: t.google_id || '', nombre: t.nombre || '', telefono: tel || '',
          celular: esCelular(tel), direccion: t.direccion || '', estado: e.estado, waError: e.wa_error || '',
          wa: waLink(tel, mensajeTaller(c, a, primeraVez)), tel: 'tel:+' + normTel(tel),
          rating: Number(t.rating) || 0, resenas: Number(t.resenas) || 0, primeraVez, lista: t.en_lista || '',
          lat: t.lat || null, lng: t.lng || null,
          kmAuto: (t.lat && a.lat) ? redondo1(distancia(a.lat, a.lng, t.lat, t.lng)) : null
        };
      })
    };
  });
  const cerr = await q(db().from('casos').select('*').in('estado', ['elegido', 'cerrado']).is('avisado', null).order('fecha', { ascending: false }).limit(30));
  const cIds = cerr.map(c => c.id);
  const cEnv = cIds.length ? await q(db().from('envios').select('*, talleres(*)').in('caso_id', cIds).eq('estado', 'respondio')) : [];
  const cierres = cerr.filter(c => cEnv.some(e => e.caso_id === c.id && e.taller_id !== c.taller_elegido)).map(c => ({
    casoId: c.id, titulo: c.titulo, usuarioMail: c.email || '',
    talleres: cEnv.filter(e => e.caso_id === c.id && e.taller_id !== c.taller_elegido).map(e => ({
      nombre: e.talleres.nombre, wa: waLink(e.talleres.whatsapp || e.talleres.telefono, mensajeCierre(c)) }))
  }));
  const sg = await db().from('seguro_pedidos').select('*, autos(marca,modelo,anio,patente)').in('estado', ['pedido', 'revision']).order('creado');
  const seguros = (sg.data || []).map(x => ({ id: x.id, corto: corto(x.id), usuarioMail: x.email, titular: x.titular, estado: x.estado, prueba: x.cobertura === 'prueba',
    lectura: x.estado === 'revision' ? x.lectura || { opciones: [] } : null,
    auto: x.autos ? x.autos.marca + ' ' + x.autos.modelo + ' ' + x.autos.anio : '', patente: x.autos ? x.autos.patente || '' : '', fecha: f(x.creado) }));
  return { pedidos, cierres, seguros, seguroSolo: publicarSolo(), base: await resumenBase(), whatsapp: { configurado: waConfigurado(), prueba: waModoPrueba() } };
}
// Todo lo que pasa en la app, para el panel de administrador
export async function panelDatos(email) {
  soloAdmin(email);
  const hoy = new Date(); hoy.setUTCHours(3, 0, 0, 0); if (hoy > new Date()) hoy.setUTCDate(hoy.getUTCDate() - 1); // 0 h en Argentina
  const [usuarios, autos, au, casos, envios, cots, talleres, contactos, zonas, iaHoy] = await Promise.all([
    q(db().from('usuarios').select('email,nombre,creado').order('creado', { ascending: false }).limit(1000)),
    q(db().from('autos').select('id,marca,modelo,anio,direccion,km_ultima,fecha_ultima,creado').order('creado', { ascending: false }).limit(1000)),
    q(db().from('auto_usuarios').select('auto_id,email').limit(3000)),
    q(db().from('casos').select('id,auto_id,email,fecha,tipo,titulo,urgencia,tipo_taller,modo,vence,estado,taller_elegido,calificacion,comentario,fecha_resena')
      .order('fecha', { ascending: false }).limit(500)),
    q(db().from('envios').select('caso_id,taller_id,estado').limit(10000)),
    q(db().from('cotizaciones').select('caso_id,taller_id,fecha,precio,cuando').order('fecha', { ascending: false }).limit(5000)),
    q(db().from('talleres').select('id,google_id,tipo,nombre,telefono,whatsapp,email,direccion,rating,resenas,en_lista,invitado,contacto,creado')
      .order('creado', { ascending: false }).limit(5000)),
    q(db().from('contactos').select('*').order('fecha', { ascending: false }).limit(100)),
    q(db().from('zonas').select('id').limit(1000)),
    q(db().from('uso_ia').select('id').gte('fecha', hoy.toISOString()).limit(10000))
  ]);
  const nombreDe = e => (usuarios.find(u => u.email === e) || {}).nombre || e;
  const autoDeId = Object.fromEntries(autos.map(a => [a.id, a]));
  const tallerDeId = Object.fromEntries(talleres.map(t => [t.id, t]));
  const nomAuto = a => a ? lindo(a.marca + ' ' + a.modelo) + (a.anio ? ' ' + a.anio : '') : '';
  const ms = d => d ? new Date(d).getTime() : 0;

  const tall = talleres.map(t => {
    const env = envios.filter(e => e.taller_id === t.id && e.estado !== 'lista'), elegidos = casos.filter(c => c.taller_elegido === t.id);
    const calif = elegidos.filter(c => c.calificacion);
    const tel = t.whatsapp || t.telefono;
    return { id: t.id, nombre: t.nombre, tipo: t.tipo, telefono: tel || '', wa: waLink(tel, ''), email: t.email || '', direccion: t.direccion || '',
      telRaw: t.telefono || '', waRaw: t.whatsapp || '', rating: Number(t.rating) || 0, resenas: Number(t.resenas) || 0, lista: t.en_lista || '', invitado: t.invitado || '', contacto: t.contacto || '',
      googleId: t.google_id || '', alta: fd(t.creado),
      pedidos: env.length, respuestas: cots.filter(c => c.taller_id === t.id).length, elegido: elegidos.length,
      calif: calif.length ? Math.round(calif.reduce((s, c) => s + c.calificacion, 0) / calif.length * 10) / 10 : 0, califN: calif.length,
      opiniones: calif.map(c => ({ n: c.calificacion, texto: c.comentario || '', quien: nombreDe(c.email), fecha: fd(c.fecha_resena) })) };
  });
  const ped = casos.map(c => ({
    id: c.id, fecha: f(c.fecha), tipo: c.tipo, titulo: c.titulo, estado: c.estado, modo: c.modo, lista: c.modo === 'lista', urgencia: c.urgencia, rubro: c.tipo_taller,
    usuario: nombreDe(c.email), usuarioMail: c.email || '', auto: nomAuto(autoDeId[c.auto_id]), vence: f(c.vence),
    enviados: envios.filter(e => e.caso_id === c.id && e.estado !== 'pendiente' && e.estado !== 'lista').length, talleres: envios.filter(e => e.caso_id === c.id && e.estado !== 'lista').length,
    respuestas: cots.filter(x => x.caso_id === c.id).length,
    elegido: c.taller_elegido ? (tallerDeId[c.taller_elegido] || {}).nombre || '' : '', calificacion: c.calificacion || 0, comentario: c.comentario || ''
  }));
  const usu = usuarios.map(u => {
    const ids = au.filter(x => x.email === u.email).map(x => x.auto_id);
    return { email: u.email, nombre: u.nombre, alta: fd(u.creado),
      autos: ids.map(id => autoDeId[id]).filter(Boolean).map(a => ({ nombre: nomAuto(a), km: fmtKm(a.km_ultima), actualizado: fd(a.fecha_ultima), direccion: a.direccion })),
      pedidos: casos.filter(c => c.email === u.email).length };
  });

  // Actividad: todo lo que pasó, lo último primero
  const act = [];
  usuarios.forEach(u => act.push({ t: ms(u.creado), i: '👤', x: 'Entró por primera vez: ' + (u.nombre || u.email) }));
  autos.forEach(a => act.push({ t: ms(a.creado), i: '🚗', x: 'Auto nuevo: ' + nomAuto(a) + ' (' + (au.filter(x => x.auto_id === a.id).map(x => nombreDe(x.email)).join(', ')) + ')' }));
  casos.forEach(c => {
    act.push({ t: ms(c.fecha), i: c.tipo === 'service' ? '🔧' : c.tipo === 'problema' ? '🆘' : '💬', x: (c.tipo === 'service' ? 'Service: ' : c.tipo === 'problema' ? 'Problema: ' : 'Presupuesto: ') + c.titulo + ' · ' + nombreDe(c.email), caso: c.id });
    if (c.fecha_resena) act.push({ t: ms(c.fecha_resena), i: '⭐', x: nombreDe(c.email) + ' calificó ' + c.calificacion + '/5 a ' + ((tallerDeId[c.taller_elegido] || {}).nombre || 'un taller'), caso: c.id });
  });
  cots.forEach(c => act.push({ t: ms(c.fecha), i: '💲', x: ((tallerDeId[c.taller_id] || {}).nombre || 'Un taller') + ' cotizó' + (c.precio ? ' $' + Number(c.precio).toLocaleString('es-AR') : '') + ' · ' + ((casos.find(x => x.id === c.caso_id) || {}).titulo || ''), caso: c.caso_id }));
  contactos.forEach(c => act.push({ t: ms(c.fecha), i: '✉️', x: c.tipo + ' de ' + (c.nombre || c.email) + ': ' + String(c.texto).slice(0, 80) }));
  const porDia = {};
  talleres.forEach(t => { const k = fd(t.creado); porDia[k] = porDia[k] || { t: ms(t.creado), n: 0, rubros: new Set() }; porDia[k].n++; porDia[k].rubros.add(t.tipo); });
  Object.values(porDia).forEach(d => act.push({ t: d.t, i: '🗺️', x: d.n + ' talleres nuevos en la base (' + [...d.rubros].slice(0, 4).join(', ') + (d.rubros.size > 4 ? '…' : '') + ')' }));
  const vistos = new Set();
  talleres.filter(t => t.en_lista === 'si' && t.contacto && !vistos.has(t.google_id || t.id) && vistos.add(t.google_id || t.id))
    .forEach(t => act.push({ t: ms(t.creado), i: '✅', x: 'Taller anotado: ' + t.nombre }));
  act.sort((a, b) => b.t - a.t);

  const numeros = {
    usuarios: usuarios.length, autos: autos.length, zonas: zonas.length, iaHoy: iaHoy.length,
    pedidos: casos.filter(c => c.estado !== 'nuevo').length, cotizando: casos.filter(c => c.estado === 'cotizando').length,
    consultas: casos.filter(c => c.estado === 'nuevo').length, cotizaciones: cots.length,
    calificaciones: casos.filter(c => c.calificacion).length,
    talleres: talleres.length, enLista: talleres.filter(t => t.en_lista === 'si').length, negra: talleres.filter(t => t.en_lista === 'no').length,
    conMail: talleres.filter(t => t.email).length, celular: talleres.filter(t => esCelular(t.whatsapp || t.telefono)).length,
    invitar: env('INVITAR_TALLERES') === 'si'
  };
  return { numeros, actividad: act.slice(0, 150).map(a => ({ cuando: f(new Date(a.t)), i: a.i, x: a.x, caso: a.caso || '' })),
    pedidos: ped, talleres: tall, usuarios: usu,
    contactos: contactos.map(c => ({ fecha: f(c.fecha), nombre: c.nombre || c.email, email: c.email, tipo: c.tipo, texto: c.texto })) };
}

export async function marcarEnvio(email, casoId, tallerId, estado) {
  soloAdmin(email);
  if (!['pendiente', 'enviado', 'respondio', 'no cotiza'].includes(estado)) aviso('Estado inválido');
  await q(db().from('envios').update({ estado }).eq('caso_id', casoId).eq('taller_id', tallerId));
  return panelAdmin(email);
}
export async function reenviarWhatsApp(email, casoId) {
  soloAdmin(email);
  const r = await enviarPedidoWhatsApp(casoId);
  if (!r.enviados) aviso('No se mandó ninguno. Fijate el error abajo de cada taller.');
  return panelAdmin(email);
}
export async function cargarRespuesta(email, casoId, tallerId, texto) {
  soloAdmin(email);
  texto = String(texto || '').trim().slice(0, 3000);
  if (!texto) aviso('Pegá la respuesta del taller');
  const c = await q(db().from('casos').select('*').eq('id', casoId).single());
  const hoy = new Date();
  const r = await ia(MODELO_BARATO(), 'Leé la respuesta de un taller argentino a un pedido de presupuesto. Hoy es ' + diaSemana(hoy) + ' ' + fd(hoy) +
    '. Respondé SOLO JSON: {"cotiza":true o false,"precio":número en pesos sin puntos ni signos o null,"cuando":"cuándo lo pueden hacer, corto",' +
    '"incluye":"qué incluye el precio, corto","disponible":"AAAA-MM-DD, la fecha más temprana en que lo pueden hacer, o vacío"}',
    [{ role: 'user', content: 'Pedido: ' + c.pedido + '\nRespuesta del taller: ' + texto }], 800, ESQ_RESPUESTA);
  if (!r.cotiza) { await q(db().from('envios').update({ estado: 'no cotiza' }).eq('caso_id', casoId).eq('taller_id', tallerId)); return panelAdmin(email); }
  const fila = { caso_id: casoId, taller_id: tallerId, precio: r.precio || null, cuando: r.cuando || '', incluye: r.incluye || '', texto };
  const disp = /^\d{4}-\d{2}-\d{2}$/.test(String(r.disponible || '')) ? r.disponible : null;
  // Si la base todavía no tiene la columna "disponible" (falta correr el SQL nuevo), se guarda igual sin ella
  const { error } = await db().from('cotizaciones').insert(Object.assign({}, fila, { disponible: disp }));
  if (error) await q(db().from('cotizaciones').insert(fila));
  await q(db().from('envios').update({ estado: 'respondio' }).eq('caso_id', casoId).eq('taller_id', tallerId));
  return panelAdmin(email);
}
export async function agregarTallerManual(email, casoId, nombre, tel) {
  soloAdmin(email);
  if (!nombre || !tel) aviso('Poné nombre y teléfono');
  const c = await q(db().from('casos').select('*, autos(lat,lng,direccion)').eq('id', casoId).single());
  const t = await q(db().from('talleres').insert({ tipo: c.tipo_taller, nombre: String(nombre).slice(0, 100), telefono: String(tel).slice(0, 30),
    whatsapp: String(tel).slice(0, 30), en_lista: 'si', lat: c.autos.lat, lng: c.autos.lng }).select('id').single());
  await q(db().from('envios').insert({ caso_id: casoId, taller_id: t.id }));
  return panelAdmin(email);
}
// Lista de talleres: 'si' = proveedor nuestro (va primero siempre), 'no' = lista negra (no se le escribe más)
async function marcarListaTodos(tallerId, valor, extra) {
  const t = await q(db().from('talleres').select('id,google_id').eq('id', tallerId).maybeSingle());
  if (!t) aviso('Taller no encontrado');
  const cambios = Object.assign({ en_lista: valor }, extra || {});
  if (t.google_id) await q(db().from('talleres').update(cambios).eq('google_id', t.google_id));
  else await q(db().from('talleres').update(cambios).eq('id', t.id));
  if (valor === 'no') {
    const filas = t.google_id ? await q(db().from('talleres').select('id').eq('google_id', t.google_id)) : [t];
    await q(db().from('envios').update({ estado: 'no cotiza' }).in('taller_id', filas.map(x => x.id)).eq('estado', 'pendiente'));
  }
}
export async function marcarLista(email, tallerId, valor) {
  soloAdmin(email);
  await marcarListaTodos(tallerId, valor === 'no' ? 'no' : valor === 'si' ? 'si' : null);
  return panelAdmin(email);
}
// Cambia el rubro de un taller a mano. 'casa de repuestos' es un rubro más (para cuando haya pedidos de repuestos); Fini todavía no lo usa para los pedidos de taller
export async function cambiarRubroTaller(email, tallerId, rubro) {
  soloAdmin(email);
  rubro = String(rubro || '');
  if (rubro !== RUBRO_REPUESTOS && !RUBROS.includes(rubro)) aviso('Rubro inválido');
  const t = await q(db().from('talleres').select('id,google_id,tipo').eq('id', tallerId).maybeSingle());
  if (!t) aviso('Taller no encontrado');
  if (t.tipo === rubro) return panelAdmin(email);
  // Si ya existe el mismo lugar con ese rubro (unique google_id+tipo), no se duplica: se borra el que sobra
  if (t.google_id) {
    const igual = await q(db().from('talleres').select('id').eq('google_id', t.google_id).eq('tipo', rubro).maybeSingle());
    if (igual) aviso('Ese taller ya está cargado como ' + rubro);
  }
  await q(db().from('talleres').update({ tipo: rubro }).eq('id', t.id));
  return panelAdmin(email);
}
// Mail, teléfono y WhatsApp de un taller, cargados a mano (se aplican a todas las filas del mismo lugar de Google)
export async function editarContactoTaller(email, tallerId, d) {
  soloAdmin(email);
  d = d || {};
  const mail = String(d.email || '').trim().toLowerCase().slice(0, 120);
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) aviso('Ese mail no parece válido');
  const limpiar = x => String(x || '').replace(/[^\d+ ()-]/g, '').trim().slice(0, 30);
  const tel = limpiar(d.telefono), wa = limpiar(d.whatsapp);
  const t = await q(db().from('talleres').select('id,google_id').eq('id', tallerId).maybeSingle());
  if (!t) aviso('Taller no encontrado');
  const cambios = { email: mail, telefono: tel, whatsapp: wa };
  if (t.google_id) await q(db().from('talleres').update(cambios).eq('google_id', t.google_id));
  else await q(db().from('talleres').update(cambios).eq('id', t.id));
  return panelAdmin(email);
}
export async function marcarAvisado(email, casoId) {
  soloAdmin(email);
  await q(db().from('casos').update({ avisado: new Date().toISOString() }).eq('id', casoId));
  return panelAdmin(email);
}

// =====================================================================
// ============ BASE DE TALLERES: ZONAS Y RECLUTAMIENTO =================
// =====================================================================
// Cada zona sale de donde duerme el auto de un cliente. Todos los días, para cada zona,
// se busca UN rubro (mecánica hoy, chapa y pintura mañana...) hasta tener 5 talleres
// anotados por rubro. Si no hay suficientes cerca, se agranda la distancia.

async function crearZona(lat, lng, nombre) {
  const d = 5 / 111;
  const cerca = await q(db().from('zonas').select('lat,lng').gte('lat', lat - d).lte('lat', lat + d).gte('lng', lng - d * 1.3).lte('lng', lng + d * 1.3));
  if (cerca.some(z => distancia(lat, lng, z.lat, z.lng) < 5)) return;
  const barrio = await barrioDe(lat, lng);
  await q(db().from('zonas').insert({ nombre: barrio || String(nombre || 'Zona').split(',')[0].slice(0, 60), lat, lng }));
}
async function zonasDesdeAutos() {
  const autos = await q(db().from('autos').select('lat,lng,direccion').not('lat', 'is', null).limit(1000));
  for (const a of autos) await crearZona(a.lat, a.lng, a.direccion);
}
export async function agregarZona(email, direccion) {
  soloAdmin(email);
  const [lat, lng] = await geocodificar(direccion);
  if (!lat) aviso('No encontré esa dirección');
  await crearZona(lat, lng, direccion);
  return panelAdmin(email);
}

function contar(cerca, tipo, km) {
  const t = cerca.filter(x => x.tipo === tipo && x.km <= km);
  return { anotados: t.filter(x => x.en_lista === 'si').length, posibles: t.filter(x => x.en_lista !== 'no').length,
    invitados: t.filter(x => x.invitado && x.en_lista !== 'si').length };
}

// Una vez por día (Vercel Cron). También se puede tocar "Buscar ahora" en el panel.
export async function reclutar() {
  if (!(await q(db().from('zonas').select('id').limit(1))).length) await zonasDesdeAutos();
  const zonas = await q(db().from('zonas').select('*').order('ultima_recluta', { ascending: true, nullsFirst: true }).limit(3));
  const desde = new Date().toISOString();
  let mails = 0;
  for (const z of zonas) {
    try { mails += await reclutarZona(z, MAX_MAILS_DIA - mails); } catch (e) { console.error('Zona ' + z.nombre, e); }
  }
  await resumenTalleresNuevos(desde, mails);
  return mails;
}

// Mail a los admins con los talleres que se sumaron a la base hoy
export async function resumenTalleresNuevos(desde, invitados) {
  const nuevos = await q(db().from('talleres').select('tipo,nombre,telefono,direccion,rating,resenas,web,email')
    .gte('creado', desde).order('tipo').order('rating', { ascending: false }).limit(300));
  if (!nuevos.length) return;
  const total = (await db().from('talleres').select('id', { count: 'exact', head: true })).count;
  const porRubro = {};
  for (const t of nuevos) (porRubro[t.tipo] = porRubro[t.tipo] || []).push(t);
  let html = '<p>Hoy se sumaron <b>' + nuevos.length + '</b> talleres a la base (total: ' + total + ').</p>' +
    '<p style="color:#888">' + (INVITAR() ? 'Invitaciones enviadas hoy: ' + invitados : 'No se contactó a ninguno: las invitaciones están apagadas.') + '</p>';
  for (const [rubro, lista] of Object.entries(porRubro)) {
    html += '<h3 style="margin:18px 0 6px">' + esc(lindo(rubro)) + ' (' + lista.length + ')</h3><table style="border-collapse:collapse;font-size:14px">';
    for (const t of lista) html += '<tr><td style="padding:4px 10px 4px 0"><b>' + esc(t.nombre) + '</b><br><span style="color:#888">' + esc(t.direccion) + '</span></td>' +
      '<td style="padding:4px 10px;white-space:nowrap">' + (t.rating ? '★ ' + t.rating + ' (' + t.resenas + ')' : '') + '</td>' +
      '<td style="padding:4px 0;white-space:nowrap">' + esc(t.telefono) + (t.email ? '<br>' + esc(t.email) : '') + '</td></tr>';
    html += '</table>';
  }
  await mandarMail({ to: admins(), subject: 'Talleres nuevos en la base: ' + nuevos.length, html });
}
export async function reclutarAhora(email, zonaId) {
  soloAdmin(email);
  const z = await q(db().from('zonas').select('*').eq('id', zonaId).maybeSingle());
  if (!z) aviso('Zona no encontrada');
  await reclutarZona(z, 15);
  return panelAdmin(email);
}

async function reclutarZona(z, cupoMails) {
  const est = z.estado || {};
  let cerca = await talleresCerca(z.lat, z.lng, RADIOS_KM[RADIOS_KM.length - 1], null);
  // Rubros que todavía no llegan a 5 anotados; se elige el menos trabajado
  // Con invitaciones apagadas la meta es tener 5 posibles por rubro (no 5 anotados): así no se busca de más
  const falta = r => { const c = contar(cerca, r, (est[r] || {}).km || RADIOS_KM[0]); return (INVITAR() ? c.anotados : c.posibles) < MIN_POR_RUBRO; };
  const pendientes = RUBROS.filter(r => r !== 'lavadero' && falta(r));
  await q(db().from('zonas').update({ ultima_recluta: new Date().toISOString() }).eq('id', z.id));
  if (!pendientes.length) return 0;
  pendientes.sort((a, b) => ((est[a] || {}).veces || 0) - ((est[b] || {}).veces || 0));
  const rubro = pendientes[0];
  const e = est[rubro] || { km: RADIOS_KM[0], veces: 0 };
  // Si en esta distancia no hay ni 5 talleres posibles, agrandamos
  if (contar(cerca, rubro, e.km).posibles < MIN_POR_RUBRO) {
    await buscarEnGoogle(z.lat, z.lng, rubro, e.km);
    cerca = await talleresCerca(z.lat, z.lng, RADIOS_KM[RADIOS_KM.length - 1], null);
    const i = RADIOS_KM.indexOf(e.km);
    if (contar(cerca, rubro, e.km).posibles < MIN_POR_RUBRO && i < RADIOS_KM.length - 1) e.km = RADIOS_KM[i + 1];
  }
  e.veces = (e.veces || 0) + 1; e.ultima = fd(new Date()); est[rubro] = e;
  await q(db().from('zonas').update({ estado: est }).eq('id', z.id));
  const delRubro = cerca.filter(t => t.tipo === rubro && t.km <= e.km);
  await buscarMails(delRubro);
  if (!INVITAR()) return 0;
  return invitarPorMail(rubro, delRubro.map(t => t.id), cupoMails);
}

// Entra a la web de cada taller y busca un mail de contacto
async function buscarMails(talleres) {
  const lista = talleres.filter(t => t.web && !t.email && !t.mail_buscado).slice(0, 15);
  await Promise.allSettled(lista.map(async t => {
    let mail = '';
    try {
      const r = await fetch(t.web, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 AutoinfinityService' } });
      const html = (await r.text()).slice(0, 400000);
      const m = (html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])
        .filter(x => !/\.(png|jpe?g|gif|webp|svg)$/i.test(x) && !/(sentry|wixpress|example|domain|godaddy|wordpress)/i.test(x));
      mail = (m[0] || '').toLowerCase();
    } catch (e) {}
    await q(db().from('talleres').update({ mail_buscado: new Date().toISOString(), email: mail }).eq('id', t.id));
  }));
}

async function invitarPorMail(rubro, ids, cupo) {
  if (cupo <= 0 || !ids.length) return 0;
  const ej = ejemploRubro(rubro);
  const lista = await q(db().from('talleres').select('*').in('id', ids).neq('email', '').eq('invitado', '').is('en_lista', null).limit(cupo));
  let n = 0;
  for (const t of lista) {
    const html = '<p>Hola ' + esc(t.nombre) + ',</p>' +
      '<p>Somos <b>Autoinfinity</b>, agencia de autos. Con nuestra app, cuando un cliente de tu zona necesita, por ejemplo, ' + ej[0] +
      ', le pedimos presupuesto a ' + ej[1] + ' cercanos; él compara y te contacta directo. Sin intermediarios ni comisiones.</p>' +
      '<p>¿Querés recibir pedidos? Dejanos tu WhatsApp acá (1 minuto):<br><a href="' + linkAlta(t.id) + '"><b>Quiero recibir pedidos</b></a></p>' +
      '<p>Saludos,<br>Hernán · Autoinfinity</p>' +
      '<p style="color:#888;font-size:12px">Si no te interesa, <a href="' + linkBaja(t.id) + '" style="color:#888">tocá acá</a> y no te escribimos más.</p>';
    if (await mandarMail({ to: t.email, subject: 'Clientes para ' + t.nombre + ', de parte de Autoinfinity', html })) {
      await q(db().from('talleres').update({ invitado: 'mail ' + fd(new Date()) }).eq('id', t.id));
      n++;
    }
  }
  return n;
}

export async function marcarInvitado(email, tallerId) {
  soloAdmin(email);
  await q(db().from('talleres').update({ invitado: 'whatsapp ' + fd(new Date()) }).eq('id', tallerId));
  return true;
}

// Resumen para el panel: cada zona con cuántos anotados tiene por rubro, e invitaciones por WhatsApp pendientes
async function resumenBase() {
  const zonasDb = await q(db().from('zonas').select('*').order('creado').limit(50));
  const zonas = await Promise.all(zonasDb.map(async z => {
    const est = z.estado || {}, cerca = await talleresCerca(z.lat, z.lng, RADIOS_KM[RADIOS_KM.length - 1], null);
    return { id: z.id, nombre: z.nombre, rubros: RUBROS.filter(r => r !== 'lavadero').map(r => {
      const km = (est[r] || {}).km || RADIOS_KM[0], c = contar(cerca, r, km);
      return { rubro: r, anotados: c.anotados, invitados: c.invitados, km, buscado: !!est[r] };
    }) };
  }));
  const sinMail = await q(db().from('talleres').select('*').eq('email', '').eq('invitado', '').is('en_lista', null).neq('telefono', '').limit(300));
  const invitarWa = !INVITAR() ? [] : sinMail.filter(t => esCelular(t.telefono)).slice(0, 15).map(t => ({
    placeId: t.id, nombre: t.nombre, tipo: t.tipo, telefono: t.telefono, wa: waLink(t.telefono, mensajeInvitacion(t)) }));
  const { count } = await db().from('talleres').select('id', { count: 'exact', head: true }).eq('en_lista', 'si');
  return { zonas, invitarWa, anotados: count || 0 };
}

// ============ PÁGINA PARA QUE EL TALLER SE ANOTE (link del mail / WhatsApp) — sin sesión ============
async function tallerFirmado(id, t) {
  if (!id || !firmaOk(id, t)) aviso('Link inválido');
  const tt = await q(db().from('talleres').select('id,nombre,telefono,whatsapp,email,google_id').eq('id', id).maybeSingle());
  if (!tt) aviso('Link inválido');
  return tt;
}
export async function datosTaller(id, t) {
  const tt = await tallerFirmado(id, t);
  return { nombre: tt.nombre, whatsapp: tt.whatsapp || tt.telefono, email: tt.email };
}
export async function bajaTaller(id, t) {
  const tt = await tallerFirmado(id, t);
  await marcarListaTodos(id, 'no');
  await avisarAdmins('Un taller pidió que no le escribamos más: ' + tt.nombre, 'Quedó en la lista negra.');
  return true;
}
export async function altaTaller(id, t, d) {
  const tt = await tallerFirmado(id, t);
  d = d || {};
  const wa = String(d.whatsapp || '').slice(0, 30), mail = String(d.email || '').trim().slice(0, 120);
  if (!wa.replace(/\D/g, '') && !mail.includes('@')) aviso('Dejanos un WhatsApp o un mail');
  const extra = { contacto: String(d.nombre || '').slice(0, 80) };
  if (wa.replace(/\D/g, '')) extra.whatsapp = wa;
  if (mail.includes('@')) extra.email = mail;
  await marcarListaTodos(id, 'si', extra);
  await avisarAdmins('Nuevo taller anotado: ' + tt.nombre, 'Se sumó a la lista de talleres de la app. WhatsApp: ' + (wa || '-') + ' · Mail: ' + (mail || '-'));
  return true;
}

// ============ CONTACTO CON AUTOINFINITY ============
export async function enviarContacto(email, tipo, texto) {
  texto = String(texto || '').trim().slice(0, 3000);
  if (!texto) aviso('Escribinos tu mensaje');
  tipo = ['Sugerencia', 'Reclamo', 'Consulta'].includes(tipo) ? tipo : 'Consulta';
  const u = (await q(db().from('usuarios').select('nombre').eq('email', email).maybeSingle())) || {};
  await q(db().from('contactos').insert({ email, nombre: u.nombre || '', tipo, texto }));
  await mandarMail({ to: admins(), replyTo: email, subject: tipo + ' de ' + (u.nombre || email) + ' (app de Autoinfinity)',
    text: texto + '\n\n— ' + (u.nombre || '') + ' · ' + email + '\nRespondé este mail y le llega directo al cliente.' });
  return true;
}
