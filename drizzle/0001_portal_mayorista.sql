CREATE TABLE portal_mayorista_configuracion (
  fuente TEXT PRIMARY KEY,
  vinculos TEXT NOT NULL CHECK (json_valid(vinculos)),
  revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE portal_mayorista_importaciones (
  fuente TEXT NOT NULL,
  pedido_externo TEXT NOT NULL,
  jornada_id INTEGER NOT NULL REFERENCES jornadas(id),
  PRIMARY KEY (fuente, pedido_externo)
);
