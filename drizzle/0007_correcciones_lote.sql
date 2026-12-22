CREATE TABLE correcciones_lote (
  numero_anterior TEXT NOT NULL,
  fecha_anterior TEXT NOT NULL,
  lote_numero TEXT NOT NULL REFERENCES lotes(numero) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (numero_anterior, fecha_anterior)
);
