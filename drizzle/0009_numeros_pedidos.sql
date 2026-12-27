ALTER TABLE pedidos ADD COLUMN numero INTEGER CHECK (numero IS NULL OR (reposicion = 0 AND numero > 0));

WITH numerados AS MATERIALIZED (
  SELECT id, row_number() OVER (ORDER BY id) AS numero
  FROM pedidos WHERE reposicion = 0
)
UPDATE pedidos SET numero = numerados.numero FROM numerados WHERE pedidos.id = numerados.id;

CREATE UNIQUE INDEX pedidos_numero ON pedidos (numero) WHERE numero IS NOT NULL;

CREATE TABLE secuencia_pedidos (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ultimo INTEGER NOT NULL CHECK (ultimo >= 0)
);

INSERT INTO secuencia_pedidos (id, ultimo) SELECT 1, coalesce(max(numero), 0) FROM pedidos;

CREATE TABLE importaciones_pedido_nuevas (
  fuente TEXT NOT NULL,
  pedido_externo TEXT NOT NULL,
  jornada_id INTEGER NOT NULL,
  pedido_id INTEGER PRIMARY KEY,
  importado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (pedido_id, jornada_id) REFERENCES pedidos(id, jornada_id) ON DELETE CASCADE
);

INSERT INTO importaciones_pedido_nuevas (fuente, pedido_externo, jornada_id, pedido_id, importado_en)
SELECT fuente, pedido_externo, jornada_id, pedido_id, importado_en FROM importaciones_pedido;

INSERT OR IGNORE INTO importaciones_pedido_nuevas (fuente, pedido_externo, jornada_id, pedido_id, importado_en)
SELECT p.datos_externos ->> '$.source', p.datos_externos ->> '$.orderId', p.jornada_id, p.id, j.fecha
FROM pedidos p JOIN jornadas j ON j.id = p.jornada_id WHERE p.datos_externos IS NOT NULL;

DROP TABLE importaciones_pedido;
ALTER TABLE importaciones_pedido_nuevas RENAME TO importaciones_pedido;

CREATE INDEX importaciones_pedido_origen ON importaciones_pedido (fuente, pedido_externo, importado_en);
