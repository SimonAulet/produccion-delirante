WITH ejemplos(id, producto, presentacion, producto_catalogo) AS (
  VALUES
    ('blend-casa-3kg', 'Blend de la Casa', '3 kg', 'Blend Delirante 3 kg'),
    ('blend-casa-1kg', 'Blend de la Casa', '1 kg', 'Blend Delirante 1 kg'),
    ('blend-casa-250g', 'Blend de la Casa', '250 g', 'Blend Delirante 250g'),
    ('brasil-origen-1kg', 'Brasil de origen', '1 kg', 'Brasil Bob-O-Link 1 kg'),
    ('descafeinado-250g', 'Descafeinado', '250 g', 'Colombia Decaf 250g'),
    ('vasos-cafe', 'Vasos para café', 'Unidad', 'Vasos'),
    ('origen-temporada-500g', 'Origen de temporada', '500 g', NULL)
),
fuentes(fuente) AS (
  VALUES ('portal-mayorista'), ('portal-mayorista-muestra')
)
INSERT INTO portal_mayorista_configuracion (fuente, vinculos, registro)
SELECT fuentes.fuente,
  json_group_object(ejemplos.id, json_object('exampleProductName', producto_catalogo))
    FILTER (WHERE producto_catalogo IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM json_each(config.vinculos) AS vinculo WHERE vinculo.key = ejemplos.id
    )),
  json_group_object(ejemplos.id, json_object(
    'id', ejemplos.id, 'product', producto, 'presentation', presentacion, 'example', json('true')
  ))
FROM fuentes CROSS JOIN ejemplos
LEFT JOIN portal_mayorista_configuracion AS config USING (fuente)
WHERE NOT EXISTS (
  SELECT 1 FROM json_each(config.registro) AS registro
  WHERE registro.key = ejemplos.id OR (
    lower(trim(json_extract(registro.value, '$.product'))) = lower(producto)
    AND lower(trim(json_extract(registro.value, '$.presentation'))) = lower(presentacion)
  )
)
GROUP BY fuentes.fuente
ON CONFLICT (fuente) DO UPDATE SET
  vinculos = json_patch(vinculos, excluded.vinculos),
  registro = json_patch(registro, excluded.registro),
  revision = revision + 1;
