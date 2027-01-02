-- =====================================================================
-- AUTOINFINITY SERVICE — base de datos (Supabase / Postgres)
-- Se pega UNA vez en Supabase → SQL Editor → Run.
-- Se puede volver a correr: no borra datos.
-- =====================================================================

-- Toda la app entra por el servidor (Vercel) con la clave de servicio.
-- Por eso cada tabla tiene la seguridad por filas (RLS) prendida y SIN reglas:
-- nadie puede leer ni escribir directo desde afuera, ni con la clave pública.


-- ---------- Usuarios (el acceso lo maneja Supabase Auth; acá van sus datos) ----------
create table if not exists usuarios (
  email            text primary key,
  nombre           text not null default '',
  mecanico_nombre  text not null default '',
  mecanico_tel     text not null default '',
  seguro_nombre    text not null default '',
  seguro_tel       text not null default '',
  creado           timestamptz not null default now()
);

-- ---------- Autos ----------
-- Los km "primera" y "última" están copiados acá para calcular rápido sin leer todas las lecturas.
create table if not exists autos (
  id              uuid primary key default gen_random_uuid(),
  marca           text not null,
  modelo          text not null,
  anio            text not null default '',
  direccion       text not null default '',
  lat             double precision,
  lng             double precision,
  km_primera      integer not null,
  fecha_primera   timestamptz not null default now(),
  km_ultima       integer not null,
  fecha_ultima    timestamptz not null default now(),
  creado          timestamptz not null default now()
);

-- Km del service para el que ya se mandó el aviso "se acerca el service" (así se manda una sola vez)
alter table autos add column if not exists aviso_service integer;
-- Patente, tipo de distribución (correa|cadena|vacío = no se sabe), si ya se hicieron las preguntas de mantenimiento y avisos ya mandados
alter table autos add column if not exists patente text not null default '';
alter table autos add column if not exists distribucion text not null default '';
alter table autos add column if not exists preguntas_hechas timestamptz;
alter table autos add column if not exists aviso_mant text not null default '';

-- Vencimientos: VTV (por auto) y licencia de conducir (por persona), con el aviso ya mandado ("fecha|30" o "fecha|7")
alter table autos    add column if not exists vtv_vence date;
alter table autos    add column if not exists aviso_vtv text not null default '';
alter table usuarios add column if not exists licencia_vence date;
alter table usuarios add column if not exists aviso_licencia text not null default '';

-- Seguro (vigencia con aviso a los 7 días) y dónde está radicado el auto (patente)
alter table autos add column if not exists seguro_vence date;
alter table autos add column if not exists aviso_seguro text not null default '';
alter table autos add column if not exists radicacion text not null default '';

-- Cotizaciones de seguro con el productor: pedido -> cotizado (Hernán sube el PDF) -> contacto (el cliente pide más info)
create table if not exists seguro_pedidos (
  id          uuid primary key default gen_random_uuid(),
  email       text not null,
  auto_id     uuid not null references autos(id) on delete cascade,
  estado      text not null default 'pedido',   -- pedido | cotizado | contacto
  titular     text not null default '',
  nacimiento  text not null default '',
  cobertura   text not null default '',           -- hoy solo se usa para marcar los pedidos de prueba del administrador ('prueba')
  actual      text not null default '',
  pdf         text not null default '',         -- ruta privada en Storage
  telefono    text not null default '',
  creado      timestamptz not null default now(),
  cotizado_en timestamptz,
  contacto_en timestamptz
);
create index if not exists seguro_pedidos_auto on seguro_pedidos (auto_id, creado desc);
alter table seguro_pedidos enable row level security;
-- Lo que la IA leyó del PDF (opciones por compañía), el control automático y la opción que eligió el cliente.
-- El estado 'revision' es: PDF subido y leído, esperando que Hernán lo publique.
alter table seguro_pedidos add column if not exists lectura jsonb;

-- Bitácora del auto: mantenimientos (service, distribución, cubiertas) y anotaciones manuales del cliente
-- tipo: service | distribucion | cubiertas | otro. Sin fecha = el cliente dijo "no sé".
create table if not exists mantenimientos (
  id        uuid primary key default gen_random_uuid(),
  auto_id   uuid not null references autos(id) on delete cascade,
  tipo      text not null,
  fecha     date,
  km        integer,
  nota      text not null default '',
  fuente    text not null default 'manual',   -- manual | pregunta | app
  caso_id   uuid,
  creado    timestamptz not null default now()
);
create index if not exists mantenimientos_auto on mantenimientos (auto_id, fecha desc);
alter table mantenimientos enable row level security;
-- Dónde se hizo, comprobante opcional (ruta privada en Storage) y, para revisiones de cubiertas, lo que dijo la gomería
alter table mantenimientos add column if not exists taller_nombre text not null default '';
alter table mantenimientos add column if not exists comprobante text not null default '';
alter table mantenimientos add column if not exists proximo_km integer;
alter table mantenimientos add column if not exists proxima_fecha date;

-- Quién ve cada auto (un auto se puede compartir; el mail puede no tener cuenta todavía)
create table if not exists auto_usuarios (
  auto_id  uuid not null references autos(id) on delete cascade,
  email    text not null,
  creado   timestamptz not null default now(),
  primary key (auto_id, email)
);
create index if not exists auto_usuarios_email on auto_usuarios (email);

create table if not exists lecturas (
  id       bigint generated always as identity primary key,
  auto_id  uuid not null references autos(id) on delete cascade,
  fecha    timestamptz not null default now(),
  km       integer not null,
  fuente   text not null default 'manual'   -- alta | manual | foto
);
create index if not exists lecturas_auto on lecturas (auto_id, fecha);

-- ---------- Talleres ----------
-- Un mismo negocio de Google puede estar en más de un rubro (una fila por rubro).
create table if not exists talleres (
  id            uuid primary key default gen_random_uuid(),
  google_id     text,                       -- id de Google Maps (vacío si se cargó a mano)
  tipo          text not null,              -- rubro: mecánica, gomería, ...
  nombre        text not null,
  telefono      text not null default '',
  direccion     text not null default '',
  lat           double precision,
  lng           double precision,
  rating        real not null default 0,
  resenas       integer not null default 0,
  en_lista      text,                       -- 'si' proveedor, 'no' lista negra, null sin definir
  web           text not null default '',
  email         text not null default '',
  whatsapp      text not null default '',
  contacto      text not null default '',
  invitado      text not null default '',
  mail_buscado  timestamptz,
  creado        timestamptz not null default now(),
  unique (google_id, tipo)
);
create index if not exists talleres_tipo_lugar on talleres (tipo, lat, lng);

-- ---------- Casos (problemas, presupuestos y services) ----------
create table if not exists casos (
  id              uuid primary key default gen_random_uuid(),
  auto_id         uuid not null references autos(id) on delete cascade,
  email           text not null,
  fecha           timestamptz not null default now(),
  tipo            text not null,            -- problema | presupuesto | service
  descripcion     text not null default '',
  foto_path       text not null default '',
  titulo          text not null default '',
  explicacion     text not null default '',
  que_hacer       text not null default '',
  seguridad       text not null default '',
  urgencia        text not null default 'baja',
  tipo_taller     text not null default 'mecánica',
  pedido          text not null default '',
  modo            text not null default '',  -- normal | urgente
  vence           timestamptz,
  estado          text not null default 'nuevo',  -- nuevo | cotizando | listo | elegido | cerrado
  taller_elegido  uuid references talleres(id),
  calificacion    smallint,
  comentario      text not null default '',
  foto_resena     text not null default '',
  fecha_resena    timestamptz,
  avisado         timestamptz,
  modificado      timestamptz
);
-- Opinión del cliente sobre el taller: precio (barato|normal|caro) y tiempo (rapido|enplazo|tardo)
alter table casos add column if not exists precio_opinion text;
alter table casos add column if not exists tiempo_opinion text;
-- Recordatorios para calificar: cuándo eligió el taller y cuántos mails de recordatorio se mandaron
alter table casos add column if not exists elegido_en timestamptz;
alter table casos add column if not exists recordatorios integer not null default 0;
-- Si el pedido es de mantenimiento (service | distribucion | cubiertas): al calificar se anota en la bitácora
alter table casos add column if not exists mantenimiento text not null default '';
-- El problema contado en primera persona (para el WhatsApp del cliente al taller)
alter table casos add column if not exists resumen_cliente text not null default '';
create index if not exists casos_auto on casos (auto_id, fecha desc);
create index if not exists casos_estado_vence on casos (estado, vence);
create index if not exists casos_elegido on casos (taller_elegido) where calificacion is not null;

create table if not exists envios (
  caso_id    uuid not null references casos(id) on delete cascade,
  taller_id  uuid not null references talleres(id) on delete cascade,
  fecha      timestamptz not null default now(),
  estado     text not null default 'pendiente',   -- pendiente | enviado | respondio | no cotiza
  wa_error   text not null default '',
  primary key (caso_id, taller_id)
);
create index if not exists envios_taller on envios (taller_id);

create table if not exists cotizaciones (
  id         bigint generated always as identity primary key,
  caso_id    uuid not null references casos(id) on delete cascade,
  taller_id  uuid not null references talleres(id) on delete cascade,
  fecha      timestamptz not null default now(),
  precio     numeric,
  cuando     text not null default '',
  incluye    text not null default '',
  texto      text not null default '',
  disponible date                          -- desde cuándo lo pueden hacer (para ordenar por tiempos)
);
create index if not exists cotizaciones_caso on cotizaciones (caso_id);
alter table cotizaciones add column if not exists disponible date;

-- ---------- Zonas (de dónde duermen los autos) ----------
create table if not exists zonas (
  id               uuid primary key default gen_random_uuid(),
  nombre           text not null,
  lat              double precision not null,
  lng              double precision not null,
  estado           jsonb not null default '{}'::jsonb,   -- por rubro: { km, veces, ultima }
  ultima_recluta   timestamptz,
  creado           timestamptz not null default now()
);
create index if not exists zonas_lugar on zonas (lat, lng);

create table if not exists contactos (
  id      bigint generated always as identity primary key,
  fecha   timestamptz not null default now(),
  email   text not null,
  nombre  text not null default '',
  tipo    text not null,
  texto   text not null,
  estado  text not null default 'nuevo'
);

-- Búsquedas en Google ya hechas (Google cobra cada una: no se repiten por 30 días)
create table if not exists busquedas (
  clave  text primary key,
  fecha  timestamptz not null default now()
);

-- Cuántas veces usó cada persona la IA (tope diario para cuidar los costos)
create table if not exists uso_ia (
  id     bigint generated always as identity primary key,
  email  text not null,
  fecha  timestamptz not null default now(),
  tipo   text not null default ''
);
create index if not exists uso_ia_email_fecha on uso_ia (email, fecha);

-- ---------- Distancia en km entre dos puntos ----------
create or replace function km_entre(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- Talleres de un rubro a menos de X km (primero filtra por un cuadrado, que usa el índice, y después por distancia real)
create or replace function talleres_cerca(p_lat double precision, p_lng double precision, p_km double precision, p_tipo text default null)
returns table (taller talleres, km double precision) language sql stable as $$
  select t, km_entre(p_lat, p_lng, t.lat, t.lng)
  from talleres t
  where (p_tipo is null or t.tipo = p_tipo)
    and t.lat between p_lat - p_km / 111.0 and p_lat + p_km / 111.0
    and t.lng between p_lng - p_km / (111.0 * cos(radians(p_lat))) and p_lng + p_km / (111.0 * cos(radians(p_lat)))
    and km_entre(p_lat, p_lng, t.lat, t.lng) <= p_km
$$;

-- ---------- Seguridad: RLS prendido en todo, sin reglas ----------
alter table usuarios       enable row level security;
alter table autos          enable row level security;
alter table auto_usuarios  enable row level security;
alter table lecturas       enable row level security;
alter table talleres       enable row level security;
alter table casos          enable row level security;
alter table envios         enable row level security;
alter table cotizaciones   enable row level security;
alter table zonas          enable row level security;
alter table contactos      enable row level security;
alter table busquedas      enable row level security;
alter table uso_ia         enable row level security;
revoke execute on function talleres_cerca(double precision, double precision, double precision, text) from public, anon, authenticated;

-- ---------- Permisos para el servidor ----------
-- Los proyectos nuevos de Supabase pueden venir sin permisos automáticos: se los damos explícitos
-- SOLO a la clave de servicio (la que usa Vercel). La clave pública no recibe nada.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function km_entre(double precision, double precision, double precision, double precision) to service_role;
grant execute on function talleres_cerca(double precision, double precision, double precision, text) to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Archivar y transferir autos (18/12/2026). estado: activo | archivado | transferido. Un auto archivado o transferido queda congelado (sin avisos ni km estimados).
alter table autos add column if not exists estado text not null default 'activo';
alter table autos add column if not exists archivado_en timestamptz;
create table if not exists traspasos (
  id            uuid primary key default gen_random_uuid(),
  auto_id       uuid not null references autos(id) on delete cascade,
  de_email      text not null,
  para_email    text,                              -- vacío: cualquiera con el link puede aceptar (una sola vez)
  token         text not null unique,
  incluye       jsonb not null default '{}'::jsonb, -- { bitacora, vtv, foto }
  estado        text not null default 'pendiente',  -- pendiente | aceptado | cancelado
  nuevo_auto_id uuid,
  creado        timestamptz not null default now(),
  aceptado_en   timestamptz
);
create index if not exists traspasos_auto on traspasos(auto_id);
alter table traspasos enable row level security;

-- ===== 19/12/2026: fichas por modelo y motor (cada cuánto la distribución y el service) =====
alter table autos add column if not exists motor text not null default '';
alter table autos add column if not exists ficha_id uuid;
create table if not exists fichas (
  id            uuid primary key default gen_random_uuid(),
  marca         text not null,                      -- en mayúsculas
  modelo        text not null,                      -- en mayúsculas
  motor         text not null default '',
  anio_desde    int,
  anio_hasta    int,
  distribucion  text not null default 'no_se',      -- correa | cadena | no_se
  dist_km       int,
  dist_meses    int,
  service_km    int,
  service_meses int,
  nota          text not null default '',
  estado        text not null default 'revisar',    -- revisar | aprobada
  fuente        text not null default 'ia',
  creado        timestamptz not null default now(),
  revisado_por  text,
  revisado_en   timestamptz
);
create index if not exists fichas_modelo on fichas (marca, modelo);
create index if not exists autos_ficha on autos (ficha_id);
alter table fichas enable row level security;
notify pgrst, 'reload schema';

-- ========== "Tuve un accidente": contacto de confianza y pendientes (1/1/2027) ==========
-- Se puede correr más de una vez sin romper nada.
alter table usuarios add column if not exists contacto_nombre text not null default '';
alter table usuarios add column if not exists contacto_tel    text not null default '';

create table if not exists accidentes (
  id             uuid primary key default gen_random_uuid(),
  email          text not null,
  auto_id        uuid references autos(id) on delete set null,
  estado         text not null default 'abierto',   -- abierto | descartado (la persona dijo que no tuvo un accidente)
  denuncia_hecha timestamptz,                       -- cuándo marcó "ya hice la denuncia en el seguro"
  arreglo_visto  timestamptz,                       -- cuándo respondió si necesita arreglar el auto
  creado         timestamptz not null default now()
);
create index if not exists accidentes_email on accidentes (email, creado desc);
alter table accidentes enable row level security;
notify pgrst, 'reload schema';

-- ========== Patente: avisar cuándo vence cada cuota (2/1/2027) ==========
-- Se puede correr más de una vez sin romper nada.
alter table autos add column if not exists patente_aviso      text not null default '';   -- '' = avisar · 'no' = no avisar (débito automático o no quiere)
alter table autos add column if not exists patente_paga_hasta date;                       -- vencimiento de la última cuota que marcó "ya la pagué"
alter table autos add column if not exists patente_prox       date;                       -- cargado a mano: próximo vencimiento
alter table autos add column if not exists patente_cada       int  not null default 0;    -- cargado a mano: cada cuántos meses se paga (1, 2, 3, 6 o 12). 0 = no cargó
alter table autos add column if not exists aviso_patente      text not null default '';   -- vencimiento por el que ya se mandó el mail (para no repetirlo)
notify pgrst, 'reload schema';
