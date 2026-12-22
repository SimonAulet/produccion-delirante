ALTER TABLE jornadas ADD COLUMN cierre TEXT;

CREATE TABLE tipos_lote (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

CREATE TABLE cafes_blends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('cafe', 'blend')),
  nombre TEXT NOT NULL,
  tipo_lote_id INTEGER NOT NULL REFERENCES tipos_lote(id),
  origen_id INTEGER UNIQUE,
  merma REAL,
  kg_por_bacha REAL,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  CHECK ((tipo = 'cafe' AND merma IS NOT NULL AND merma >= 0 AND merma < 1
          AND kg_por_bacha IS NOT NULL AND kg_por_bacha > 0)
      OR (tipo = 'blend' AND origen_id IS NULL AND merma IS NULL AND kg_por_bacha IS NULL))
);

CREATE TABLE recetas (
  id INTEGER PRIMARY KEY,
  blend_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  version INTEGER NOT NULL CHECK (version > 0),
  vigente_desde TEXT NOT NULL,
  jornada_origen_id INTEGER REFERENCES jornadas(id) ON DELETE SET NULL,
  UNIQUE (blend_id, version),
  UNIQUE (id, blend_id)
);

CREATE TABLE componentes_receta (
  receta_id INTEGER NOT NULL REFERENCES recetas(id) ON DELETE CASCADE,
  cafe_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  proporcion REAL NOT NULL CHECK (proporcion > 0 AND proporcion <= 1),
  PRIMARY KEY (receta_id, cafe_id)
);

CREATE TABLE productos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('granel', 'bolsa', 'accesorio')),
  nombre TEXT NOT NULL,
  cafe_blend_id INTEGER REFERENCES cafes_blends(id),
  peso_unitario_kg REAL,
  nombre_personalizado INTEGER NOT NULL DEFAULT 0 CHECK (nombre_personalizado IN (0, 1)),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  CHECK ((tipo = 'bolsa' AND cafe_blend_id IS NOT NULL AND peso_unitario_kg IS NOT NULL AND peso_unitario_kg > 0)
      OR (tipo = 'granel' AND cafe_blend_id IS NOT NULL AND peso_unitario_kg IS NULL)
      OR (tipo = 'accesorio' AND cafe_blend_id IS NULL AND peso_unitario_kg IS NULL))
);

CREATE TABLE lotes (
  numero TEXT PRIMARY KEY NOT NULL CHECK (numero <> '' AND numero = trim(numero)),
  fecha TEXT NOT NULL,
  tipo_lote_id INTEGER NOT NULL REFERENCES tipos_lote(id),
  jornada_id INTEGER REFERENCES jornadas(id) ON DELETE SET NULL
);

CREATE TABLE destinatarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('interno', 'mayorista')),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

INSERT INTO destinatarios (nombre, tipo) VALUES ('Genérico interno', 'interno'), ('Genérico mayorista', 'mayorista');

CREATE TABLE pedidos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jornada_id INTEGER NOT NULL REFERENCES jornadas(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL,
  nombre TEXT NOT NULL,
  destinatario_id INTEGER REFERENCES destinatarios(id),
  reposicion INTEGER NOT NULL DEFAULT 0 CHECK (reposicion IN (0, 1)),
  estado TEXT NOT NULL DEFAULT 'en_curso',
  UNIQUE (id, jornada_id)
);

CREATE INDEX pedidos_jornada ON pedidos (jornada_id);
CREATE INDEX pedidos_destinatario_fecha ON pedidos (destinatario_id, fecha);

CREATE TABLE renglones_pedido (
  id INTEGER PRIMARY KEY,
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  producto_id INTEGER REFERENCES productos(id),
  nombre_producto TEXT NOT NULL,
  cafe_blend_id INTEGER REFERENCES cafes_blends(id),
  nombre_cafe_blend TEXT,
  cantidad REAL NOT NULL CHECK (cantidad > 0),
  unidad TEXT NOT NULL CHECK (unidad IN ('kg', 'un')),
  peso_unitario_kg REAL CHECK (peso_unitario_kg > 0),
  CHECK (unidad = 'kg' OR cantidad = CAST(cantidad AS INTEGER))
);

CREATE INDEX renglones_pedido_pedido ON renglones_pedido (pedido_id);

-- La configuración del portal y su registro de importaciones anterior siguen disponibles.
CREATE TABLE importaciones_pedido (
  fuente TEXT NOT NULL,
  pedido_externo TEXT NOT NULL,
  jornada_id INTEGER NOT NULL,
  pedido_id INTEGER NOT NULL UNIQUE,
  importado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (fuente, pedido_externo, jornada_id),
  FOREIGN KEY (pedido_id, jornada_id) REFERENCES pedidos(id, jornada_id) ON DELETE CASCADE
);

CREATE TABLE stock_inicial (
  id INTEGER PRIMARY KEY,
  jornada_id INTEGER NOT NULL REFERENCES jornadas(id) ON DELETE CASCADE,
  cafe_blend_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  lote_numero TEXT REFERENCES lotes(numero) ON UPDATE CASCADE,
  kg REAL NOT NULL CHECK (kg <> 0),
  UNIQUE (jornada_id, cafe_blend_id, lote_numero)
);

CREATE UNIQUE INDEX stock_inicial_sin_lote ON stock_inicial (jornada_id, cafe_blend_id)
  WHERE lote_numero IS NULL;

CREATE TABLE tuestes (
  id INTEGER PRIMARY KEY,
  jornada_id INTEGER NOT NULL REFERENCES jornadas(id) ON DELETE CASCADE,
  cafe_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  lote_numero TEXT REFERENCES lotes(numero) ON UPDATE CASCADE,
  bachas INTEGER NOT NULL CHECK (bachas > 0),
  kg_por_bacha REAL NOT NULL CHECK (kg_por_bacha > 0),
  merma REAL NOT NULL CHECK (merma >= 0 AND merma < 1),
  kg_verde REAL GENERATED ALWAYS AS (bachas * kg_por_bacha) STORED,
  kg_tostado REAL GENERATED ALWAYS AS (bachas * kg_por_bacha * (1 - merma)) STORED,
  estado TEXT NOT NULL DEFAULT 'en_curso',
  UNIQUE (jornada_id, cafe_id, lote_numero)
);

CREATE UNIQUE INDEX tuestes_sin_lote ON tuestes (jornada_id, cafe_id)
  WHERE lote_numero IS NULL;

CREATE TABLE fraccionado (
  id INTEGER PRIMARY KEY,
  renglon_id INTEGER NOT NULL REFERENCES renglones_pedido(id) ON DELETE CASCADE,
  lote_numero TEXT REFERENCES lotes(numero) ON UPDATE CASCADE,
  cantidad REAL NOT NULL CHECK (cantidad > 0),
  estado TEXT NOT NULL DEFAULT 'en_curso',
  UNIQUE (renglon_id, lote_numero)
);

CREATE UNIQUE INDEX fraccionado_sin_lote ON fraccionado (renglon_id)
  WHERE lote_numero IS NULL;

CREATE TABLE composiciones_blend (
  blend_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  lote_numero TEXT NOT NULL REFERENCES lotes(numero) ON UPDATE CASCADE,
  receta_id INTEGER NOT NULL,
  PRIMARY KEY (blend_id, lote_numero),
  FOREIGN KEY (receta_id, blend_id) REFERENCES recetas(id, blend_id)
);

CREATE TABLE componentes_blend (
  blend_id INTEGER NOT NULL,
  lote_numero TEXT NOT NULL,
  cafe_id INTEGER NOT NULL REFERENCES cafes_blends(id),
  lote_origen TEXT NOT NULL REFERENCES lotes(numero) ON UPDATE CASCADE,
  kg REAL NOT NULL CHECK (kg > 0),
  PRIMARY KEY (blend_id, lote_numero, cafe_id, lote_origen),
  FOREIGN KEY (blend_id, lote_numero) REFERENCES composiciones_blend(blend_id, lote_numero)
    ON UPDATE CASCADE ON DELETE CASCADE
);
