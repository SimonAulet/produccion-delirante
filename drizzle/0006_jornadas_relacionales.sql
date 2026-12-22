ALTER TABLE jornadas ADD COLUMN registros_preparados INTEGER NOT NULL DEFAULT 0;

CREATE TABLE jornadas_originales (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  inicio TEXT NOT NULL,
  revision INTEGER NOT NULL,
  planificacion TEXT NOT NULL CHECK (json_valid(planificacion))
);

INSERT INTO jornadas_originales (id, fecha, inicio, revision, planificacion)
SELECT id, fecha, inicio, revision, planificacion FROM jornadas;

ALTER TABLE pedidos ADD COLUMN clave TEXT;
ALTER TABLE pedidos ADD COLUMN posicion INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN datos_externos TEXT CHECK (json_valid(datos_externos));
CREATE UNIQUE INDEX pedidos_clave ON pedidos (jornada_id, clave);

ALTER TABLE renglones_pedido ADD COLUMN clave TEXT;
ALTER TABLE renglones_pedido ADD COLUMN posicion INTEGER NOT NULL DEFAULT 0;
ALTER TABLE renglones_pedido ADD COLUMN producto_referencia INTEGER;
CREATE UNIQUE INDEX renglones_pedido_clave ON renglones_pedido (pedido_id, clave);

ALTER TABLE recetas ADD COLUMN firma TEXT;
UPDATE recetas SET firma = (
  SELECT json_group_array(json(componente)) FROM (
    SELECT json_array(cafe_id, proporcion) AS componente
    FROM componentes_receta WHERE receta_id = recetas.id ORDER BY cafe_id
  )
);

ALTER TABLE composiciones_blend ADD COLUMN jornada_id INTEGER REFERENCES jornadas(id) ON DELETE CASCADE;
