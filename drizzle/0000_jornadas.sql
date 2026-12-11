CREATE TABLE jornadas (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,
  inicio TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revision INTEGER NOT NULL DEFAULT 0,
  planificacion TEXT NOT NULL CHECK (json_valid(planificacion))
);
