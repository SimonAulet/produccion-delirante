import initialData from './seed.json' with {type: 'json'};
import {productionDate, restorePlanning, startProduction, validate} from './model.mjs';

const fields = 'id, fecha AS date, inicio AS openedAt, revision, planificacion AS snapshot';
const latest = db => db.prepare(`SELECT ${fields} FROM jornadas ORDER BY id DESC LIMIT 1`).first();
const json = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
const conflict = () => json({error: 'La jornada cambió. Exportá un respaldo si tenés cambios pendientes y volvé a abrir la app.'}, 409);

function record(row) {
  return {...row, snapshot: JSON.parse(row.snapshot)};
}

function insertSession(db, date, snapshot, previous) {
  const {id = 0, revision = 0} = previous ?? {};
  return db.prepare(`INSERT INTO jornadas (fecha, planificacion)
    SELECT ?, ? WHERE NOT EXISTS (
      SELECT 1 FROM jornadas WHERE id > ? OR (id = ? AND revision <> ?)
    ) RETURNING ${fields}`)
    .bind(date, JSON.stringify(snapshot), id, id, revision).first();
}

async function currentSession(db, date) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await latest(db);
    if (previous?.date === date) return record(previous);
    const base = previous ? JSON.parse(previous.snapshot) : validate(initialData);
    const row = await insertSession(db, date, startProduction(base, date), previous);
    if (row) return record(row);
  }
  throw new Error('No se pudo abrir la jornada actual. Volvé a intentarlo.');
}

async function readRequest(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function updateSession(request, db, date, reset) {
  const data = await readRequest(request);
  if (!Number.isSafeInteger(data?.id) || !Number.isSafeInteger(data.revision)) {
    return json({error: 'La referencia a la jornada no es válida.'}, 400);
  }
  const active = await latest(db);
  if (active?.date !== date || active.id !== data.id) return conflict();

  if (reset) {
    if (active.revision !== data.revision) return conflict();
    const row = await insertSession(db, date, startProduction(JSON.parse(active.snapshot), date), active);
    return row ? json(record(row), 201) : conflict();
  }

  let snapshot;
  try {
    const {planning, ...rest} = restorePlanning(data.snapshot);
    snapshot = JSON.stringify({...planning, ...rest});
  } catch (err) {
    return json({error: err.message}, 400);
  }
  if (active.snapshot === snapshot) return json({revision: active.revision});

  const row = await db.prepare(`UPDATE jornadas SET planificacion = ?, revision = revision + 1
    WHERE id = ? AND revision = ? AND id = (SELECT MAX(id) FROM jornadas) RETURNING revision`)
    .bind(snapshot, data.id, data.revision).first();
  return row ? json(row) : conflict();
}

export default {
  async fetch(request, {ASSETS, DB}) {
    const {pathname} = new URL(request.url);
    if (!pathname.startsWith('/api/')) return ASSETS.fetch(request);
    try {
      const date = productionDate();
      if (pathname === '/api/jornada') {
        if (request.method === 'GET') return json(await currentSession(DB, date));
        if (request.method === 'PUT') return await updateSession(request, DB, date, false);
      }
      if (pathname === '/api/reiniciar' && request.method === 'POST') {
        return await updateSession(request, DB, date, true);
      }
      if (request.method === 'GET' && pathname === '/api/historial') {
        await currentSession(DB, date);
        const {results} = await DB.prepare(`SELECT id, fecha AS date, inicio AS openedAt
          FROM jornadas WHERE id < (SELECT MAX(id) FROM jornadas) ORDER BY id DESC`).all();
        return json(results);
      }
      const match = pathname.match(/^\/api\/historial\/(\d+)$/);
      if (request.method === 'GET' && match) {
        await currentSession(DB, date);
        const row = await DB.prepare(`SELECT ${fields} FROM jornadas
          WHERE id = ? AND id < (SELECT MAX(id) FROM jornadas)`).bind(Number(match[1])).first();
        return row ? json(record(row)) : json({error: 'La jornada no está en el historial.'}, 404);
      }
      return json({error: 'Acción no disponible.'}, 404);
    } catch (err) {
      console.error(err);
      return json({error: 'No se pudo acceder a la base de producción. Volvé a intentarlo.'}, 500);
    }
  },
};
