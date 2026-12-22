-- La última aparición de cada ID aporta la configuración. Los retirados quedan inactivos.
WITH versiones AS (
  SELECT j.id AS jornada_id, lote.value AS datos,
    row_number() OVER (PARTITION BY lote.value ->> '$.id' ORDER BY j.id DESC) AS fila
  FROM jornadas AS j, json_each(j.planificacion, '$.lots') AS lote
)
INSERT INTO tipos_lote (id, nombre, activo)
SELECT datos ->> '$.id', datos ->> '$.name', jornada_id = (SELECT max(id) FROM jornadas)
FROM versiones
WHERE fila = 1;

WITH versiones AS (
  SELECT j.id AS jornada_id, producto.value AS datos, origen.value AS cafe,
    row_number() OVER (PARTITION BY producto.value ->> '$.id' ORDER BY j.id DESC) AS fila
  FROM jornadas AS j
  JOIN json_each(j.planificacion, '$.products') AS producto
  LEFT JOIN json_each(j.planificacion, '$.origins') AS origen
    ON origen.value ->> '$.id' = producto.value ->> '$.coffeeId'
)
INSERT INTO cafes_blends (id, tipo, nombre, tipo_lote_id, origen_id, merma, kg_por_bacha, activo)
SELECT datos ->> '$.id',
  CASE WHEN cafe IS NULL THEN 'blend' ELSE 'cafe' END,
  datos ->> '$.name',
  coalesce(cafe ->> '$.lotId', datos ->> '$.lotId', 1),
  cafe ->> '$.id', cafe ->> '$.loss', cafe ->> '$.batch',
  jornada_id = (SELECT max(id) FROM jornadas)
FROM versiones
WHERE fila = 1;

WITH versiones AS (
  SELECT j.id AS jornada_id, producto.value AS datos,
    row_number() OVER (PARTITION BY producto.value ->> '$.id' ORDER BY j.id DESC) AS fila
  FROM jornadas AS j, json_each(j.planificacion, '$.orderProducts') AS producto
)
INSERT INTO productos (id, tipo, nombre, cafe_blend_id, peso_unitario_kg, nombre_personalizado, activo)
SELECT datos ->> '$.id',
  CASE datos ->> '$.kind' WHEN 'bulk' THEN 'granel' WHEN 'package' THEN 'bolsa' ELSE 'accesorio' END,
  datos ->> '$.name', datos ->> '$.ingredientId', datos ->> '$.weight',
  coalesce(datos ->> '$.customName', 0),
  jornada_id = (SELECT max(id) FROM jornadas WHERE json_type(planificacion, '$.orderProducts') = 'array')
    AND coalesce(datos ->> '$.active', 1)
FROM versiones
WHERE fila = 1;

-- Una receta consecutiva con los mismos componentes y proporciones conserva su versión.
WITH recetas_guardadas AS (
  SELECT j.id AS jornada_id, j.inicio, blend.value ->> '$.id' AS blend_id,
    (SELECT json_group_array(json(componente)) FROM (
      SELECT json_array(c.value ->> '$.coffeeId', c.value ->> '$.share') AS componente
      FROM json_each(blend.value, '$.components') AS c
      ORDER BY c.value ->> '$.coffeeId'
    )) AS firma
  FROM jornadas AS j, json_each(j.planificacion, '$.products') AS blend
  WHERE json_array_length(blend.value, '$.components') > 0
), cambios AS (
  SELECT *, lag(firma) OVER (PARTITION BY blend_id ORDER BY jornada_id) AS anterior
  FROM recetas_guardadas
)
INSERT INTO recetas (blend_id, version, vigente_desde, jornada_origen_id)
SELECT blend_id, row_number() OVER (PARTITION BY blend_id ORDER BY jornada_id), inicio, jornada_id
FROM cambios
WHERE firma IS NOT anterior;

INSERT INTO componentes_receta (receta_id, cafe_id, proporcion)
SELECT r.id, cafe.id, componente.value ->> '$.share'
FROM recetas AS r
JOIN jornadas AS j ON j.id = r.jornada_origen_id
JOIN json_each(j.planificacion, '$.products') AS blend ON blend.value ->> '$.id' = r.blend_id
JOIN json_each(blend.value, '$.components') AS componente
JOIN cafes_blends AS cafe ON cafe.origen_id = componente.value ->> '$.coffeeId';
