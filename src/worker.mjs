import initialData from './seed.json' with {type: 'json'};
import {availableOrderProducts, productionDate, restorePlanning, startProduction, validateOrders, wholesaleLineQuantity, wholesaleProductMatches} from './model.mjs';
import {readWholesaleFeed} from './portal-mayorista.mjs';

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
    const base = previous ? JSON.parse(previous.snapshot) : initialData;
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

async function wholesaleRecords(db, source) {
  const [config, ledger] = await db.batch([
    db.prepare('SELECT vinculos, registro, revision FROM portal_mayorista_configuracion WHERE fuente = ?').bind(source),
    db.prepare('SELECT pedido_externo AS id FROM portal_mayorista_importaciones WHERE fuente = ?').bind(source),
  ]);
  const row = config.results[0];
  return {
    bindings: row ? JSON.parse(row.vinculos) : {},
    registry: row ? JSON.parse(row.registro) : {},
    revision: row?.revision ?? 0,
    imported: ledger.results.map(({id}) => id),
  };
}

function wholesaleProductSignature({kind, ingredientId, weight, name}) {
  return JSON.stringify([kind, ingredientId ?? name, weight ?? null]);
}

function sameWholesaleVariant(a, b) {
  const key = value => value.trim().toLocaleLowerCase('es-AR');
  return key(a.product) === key(b.product) && key(a.presentation) === key(b.presentation);
}

function wholesaleVariants(feed, registry) {
  const manual = Object.values(registry).filter(Boolean);
  const variants = feed.variants.map(variant => ({
    ...variant, registered: registry[variant.id] !== null,
    registryId: manual.find(entry => sameWholesaleVariant(entry, variant))?.id ?? variant.id,
  }));
  return [...variants, ...manual.filter(entry => !variants.some(variant => variant.registryId === entry.id))
    .map(entry => ({...entry, registered: true, registryId: entry.id}))];
}

async function writeWholesaleRegistry(db, source, records) {
  const {bindings, registry, revision} = records;
  return db.prepare(`INSERT INTO portal_mayorista_configuracion (fuente, vinculos, registro)
    SELECT ?, ?, ? WHERE COALESCE((SELECT revision FROM portal_mayorista_configuracion WHERE fuente = ?), 0) = ?
    ON CONFLICT (fuente) DO UPDATE SET vinculos = excluded.vinculos, registro = excluded.registro, revision = revision + 1
    RETURNING revision`).bind(source, JSON.stringify(bindings), JSON.stringify(registry), source, revision).first();
}

function wholesaleProducts(feed, variants, bindings, planning) {
  const catalog = availableOrderProducts(planning);
  return new Map(variants.map(variant => {
    const binding = bindings[variant.id] ?? bindings[variant.registryId];
    const defaultDemo = !binding && feed.source === 'portal-mayorista-muestra' && variant.id === 'blend-casa-3kg';
    const exampleName = defaultDemo ? 'Blend Delirante 3 kg' : binding?.exampleProductName;
    const product = catalog.find(item => exampleName
      ? item.name === exampleName
      : item.id === binding?.productId && wholesaleProductSignature(item) === binding.signature);
    return [variant.id, variant.registered && wholesaleProductMatches(variant, product) ? product : null];
  }));
}

function wholesaleOverview(feed, records, planning) {
  const variants = wholesaleVariants(feed, records.registry);
  const products = wholesaleProducts(feed, variants, records.bindings, planning);
  return {
    ...feed,
    variants,
    demo: feed.source === 'portal-mayorista-muestra',
    mappings: Object.fromEntries([...products].map(([id, product]) => [id, product?.id ?? null])),
    imported: records.imported,
  };
}

async function importWholesale(db, active, feed, records, current, orderIds) {
  if (!Array.isArray(orderIds) || orderIds.length === 0 || orderIds.length > 100 ||
    orderIds.some(id => typeof id !== 'string' || !feed.orders.some(order => order.id === id))) {
    return json({error: 'Seleccioná pedidos válidos del Portal Mayorista.'}, 400);
  }
  const {planning, orders, ...rest} = current;
  const variants = wholesaleVariants(feed, records.registry);
  const variantsById = new Map(variants.map(variant => [variant.id, variant]));
  const products = wholesaleProducts(feed, variants, records.bindings, planning);
  const already = new Set(records.imported);
  for (const {wholesale} of orders) {
    if (wholesale?.source === feed.source) already.add(wholesale.orderId);
  }
  const imported = [], skipped = [], nextOrders = [...orders];
  for (const id of new Set(orderIds)) {
    const {number, date, customer, status, type, lines} = feed.orders.find(order => order.id === id);
    if (already.has(id)) {
      skipped.push({number, reason: 'Ya importado.'});
      continue;
    }
    if (!lines.length || lines.some(({variantId}) => !products.get(variantId))) {
      skipped.push({number, reason: 'Tiene productos sin vincular.'});
      continue;
    }
    const localLines = lines.map(({variantId, quantity}) => {
      const product = products.get(variantId);
      const {id: productId, kind, name, ingredientId, weight = 1} = product;
      return {productId, kind, name, ingredientId, weight, quantity: wholesaleLineQuantity(variantsById.get(variantId), product, quantity)};
    });
    if (localLines.some(({quantity}) => quantity === null)) {
      skipped.push({number, reason: 'Hay cantidades que no se pueden convertir al producto del catálogo.'});
      continue;
    }
    const order = {
      name: `${number} · ${customer}`.slice(0, 100),
      wholesale: {source: feed.source, orderId: id, number, date, customer, status, type},
      lines: localLines,
    };
    try {
      nextOrders.push(validateOrders([...nextOrders, order], planning).at(-1));
      imported.push(id);
    } catch (err) {
      skipped.push({number, reason: err.message});
    }
  }
  if (!imported.length) return json({count: 0, skipped});

  const snapshot = {...planning, ...rest, orders: nextOrders, totalsStale: true};
  // La revisión de la jornada y la de los vínculos deben coincidir para ambas escrituras.
  // D1 ejecuta el lote en una transacción y revierte todo si falla alguna escritura.
  const activeGuard = `jornadas.id = ? AND revision = ? AND jornadas.id = (SELECT MAX(id) FROM jornadas)
    AND COALESCE((SELECT revision FROM portal_mayorista_configuracion WHERE fuente = ?), 0) = ?`;
  const guard = [active.id, active.revision, feed.source, records.revision];
  const [, updated] = await db.batch([
    db.prepare(`INSERT INTO portal_mayorista_importaciones (fuente, pedido_externo, jornada_id)
      SELECT ?, pedidos.value, jornadas.id FROM jornadas, json_each(?) AS pedidos WHERE ${activeGuard}`)
      .bind(feed.source, JSON.stringify(imported), ...guard),
    db.prepare(`UPDATE jornadas SET planificacion = ?, revision = revision + 1 WHERE ${activeGuard} RETURNING revision`)
      .bind(JSON.stringify(snapshot), ...guard),
  ]);
  if (!updated.results.length) return conflict();
  return json({
    count: imported.length, skipped,
    session: {...active, revision: updated.results[0].revision, snapshot},
    portal: wholesaleOverview(feed, {...records, imported: [...records.imported, ...imported]}, planning),
  });
}

async function handleWholesale(request, db, date, mode, pathname) {
  const overview = pathname === '/api/portal-mayorista' && request.method === 'GET';
  const link = pathname === '/api/portal-mayorista/vinculo' && request.method === 'PUT';
  const importing = pathname === '/api/portal-mayorista/importar' && request.method === 'POST';
  const adding = pathname === '/api/portal-mayorista/registro' && request.method === 'POST';
  const removing = pathname === '/api/portal-mayorista/registro' && request.method === 'DELETE';
  if (!overview && !link && !importing && !adding && !removing) return json({error: 'Acción no disponible.'}, 404);
  const feed = await readWholesaleFeed(mode);
  const active = overview ? await currentSession(db, date) : await latest(db);
  if (active?.date !== date) return conflict();
  const current = restorePlanning(overview ? active.snapshot : JSON.parse(active.snapshot));
  const records = await wholesaleRecords(db, feed.source);
  if (overview) return json(wholesaleOverview(feed, records, current.planning));
  const data = await readRequest(request);
  if (data?.id !== active.id || data.revision !== active.revision) return conflict();
  if (importing) return importWholesale(db, active, feed, records, current, data.orderIds);
  const variants = wholesaleVariants(feed, records.registry);
  const variant = variants.find(({id}) => id === data.variantId);
  if (link) {
    const product = availableOrderProducts(current.planning).find(({id}) => id === data.productId);
    if (!variant || (data.productId !== null && !wholesaleProductMatches(variant, product))) {
      return json({error: 'Elegí un producto del catálogo compatible con la unidad del portal.'}, 400);
    }
    if (records.registry[variant.id] === null) delete records.registry[variant.id];
    delete records.bindings[variant.id];
    records.bindings[variant.registryId] = product ? {productId: product.id, signature: wholesaleProductSignature(product)} : {productId: null};
  } else if (adding) {
    const {product, presentation} = data;
    if (typeof product !== 'string' || typeof presentation !== 'string' || !product.trim() ||
      product.length > 100 || presentation.length > 100 || /[\r\n]/.test(product + presentation)) {
      return json({error: 'Ingresá un producto y una presentación de hasta 100 caracteres.'}, 400);
    }
    const existing = variants.find(entry => sameWholesaleVariant(entry, {product, presentation}));
    if (existing?.registered) return json({error: 'Ese producto y presentación ya están en el registro.'}, 400);
    if (existing) delete records.registry[existing.id];
    else {
      const id = `manual-${crypto.randomUUID()}`;
      records.registry[id] = {id, product: product.trim(), presentation: presentation.trim()};
    }
  } else {
    if (!variant?.registered) return json({error: 'Ese producto ya no está en el registro.'}, 404);
    delete records.registry[variant.registryId];
    delete records.bindings[variant.registryId];
    for (const entry of variants.filter(entry => entry.registryId === variant.registryId && feed.variants.some(item => item.id === entry.id))) {
      records.registry[entry.id] = null;
      records.bindings[entry.id] = {productId: null};
    }
  }
  const updated = await writeWholesaleRegistry(db, feed.source, records);
  if (!updated) return json({error: 'El registro cambió. Volvé a abrir el Portal Mayorista e intentá de nuevo.'}, 409);
  return json(wholesaleOverview(feed, records, current.planning));
}

export default {
  async fetch(request, {ASSETS, DB, WHOLESALE_MODE}) {
    const {pathname} = new URL(request.url);
    if (!pathname.startsWith('/api/')) return ASSETS.fetch(request);
    try {
      const date = productionDate();
      if (WHOLESALE_MODE && /^\/api\/portal-mayorista(?:\/|$)/.test(pathname)) {
        return await handleWholesale(request, DB, date, WHOLESALE_MODE, pathname);
      }
      if (pathname === '/api/jornada') {
        if (request.method === 'GET') return json({...await currentSession(DB, date), ...(WHOLESALE_MODE && {wholesaleEnabled: true})});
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
