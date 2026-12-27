CREATE TABLE portal_mayorista_copia (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  datos TEXT NOT NULL CHECK (json_valid(datos))
);
