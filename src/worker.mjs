import initialData from './seed.json' with {type: 'json'};
import {allocateFraccionado, availableOrderProducts, productionDate, rebuildOrderGrid, startProduction, suggestOrderPrint, validateOrders, wholesaleLineQuantity, wholesaleProductMatches} from './model.mjs';
import {readWholesaleFeed} from './portal-mayorista.mjs';

import {
  applyLotCorrections, convertLegacySessions, latestSession, loadSession, normalizeSession, productionStatements, sessionFields, storedSnapshot,
} from './production-db.mjs';

const json = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
const conflict = () => json({error: 'La jornada cambió. Exportá un respaldo si tenés cambios pendientes y volvé a abrir la app.'}, 409);

const archive = (db, id) => db.prepare(`SELECT ${sessionFields} FROM jornadas
  WHERE id = ? AND cierre IS NOT NULL`).bind(id).first();

async function presentSession(db, row) {
  const {prepared, ...session} = await loadSession(db, row);
  const catalogIds = await db.prepare(`SELECT
    coalesce((SELECT max(id) FROM tipos_lote), 0) AS lot,
    coalesce((SELECT max(id) FROM cafes_blends), 0) AS ingredient,
    coalesce((SELECT max(origen_id) FROM cafes_blends), 0) AS coffee,
    coalesce((SELECT max(id) FROM productos), 0) AS product`).first();
  return {...session, catalogIds};
}

function hasMissingLot({planning, orders, roastPlan, portioningStock, portioningBlends, blendComponentStock}, day) {
  const byOrigin = new Map(planning.origins.map(origin => [origin.id, origin.lotId]));
  const general = planning.lots[0].id;
  const numbered = new Set(planning.lots.filter(lot => lot.number).map(lot => lot.id));
  if (roastPlan.some(choice => choice.batches > 0 && !numbered.has(byOrigin.get(choice.coffeeId) ?? general))) return true;
  const {blends} = allocateFraccionado(planning, orders, portioningStock, portioningBlends, blendComponentStock, day);
  return blends.some(blend => blend.rows.some(row => row.weight > 0 && !row.number));
}

async function openSession(db, date, previous, reset = false) {
  const base = previous ? (await loadSession(db, previous)).snapshot : initialData;
  if (reset) base.products = base.products.map(product => ({...product, target: 0}));
  const current = normalizeSession(startProduction(base, date));
  const next = {id: (previous?.id ?? 0) + 1, date, openedAt: new Date().toISOString()};
  const guard = 'EXISTS (SELECT 1 FROM jornadas WHERE id = ? AND registros_preparados = 0)';
  const statements = await productionStatements(db, next, current, {guard, params: [next.id], updateConfig: !previous});
  const insert = db.prepare(`INSERT INTO jornadas (id, fecha, inicio, planificacion)
    SELECT ?, ?, ?, ? WHERE coalesce((SELECT max(id) FROM jornadas), 0) = ?
      AND coalesce((SELECT revision FROM jornadas WHERE id = ?), 0) = ? RETURNING id`)
    .bind(next.id, date, next.openedAt, storedSnapshot(current), previous?.id ?? 0, previous?.id ?? 0, previous?.revision ?? 0);
  const finish = [];
  if (previous) {
    if (reset || hasMissingLot(normalizeSession(base), previous.date)) {
      finish.push(db.prepare(`DELETE FROM jornadas WHERE id = ? AND ${guard}`).bind(previous.id, next.id));
      finish.push(db.prepare(`DELETE FROM lotes WHERE jornada_id IS NULL AND
        numero IN (SELECT l.value ->> '$.number' FROM json_each(?) l)
        AND numero NOT IN (SELECT lote_numero FROM stock_inicial WHERE lote_numero IS NOT NULL)
        AND numero NOT IN (SELECT lote_numero FROM tuestes WHERE lote_numero IS NOT NULL)
        AND numero NOT IN (SELECT lote_numero FROM fraccionado WHERE lote_numero IS NOT NULL)
        AND numero NOT IN (SELECT lote_origen FROM componentes_blend)
        AND numero NOT IN (SELECT lote_numero FROM composiciones_blend) AND ${guard}`)
        .bind(JSON.stringify(base.lots), next.id));
    } else {
      finish.push(
        db.prepare(`UPDATE jornadas SET cierre = ? WHERE id = ? AND ${guard}`).bind(next.openedAt, previous.id, next.id),
        db.prepare(`UPDATE pedidos SET estado = 'resuelto' WHERE jornada_id = ? AND ${guard}`).bind(previous.id, next.id),
        db.prepare(`UPDATE tuestes SET estado = 'realizado' WHERE jornada_id = ? AND ${guard}`).bind(previous.id, next.id),
        db.prepare(`UPDATE fraccionado SET estado = 'realizado' WHERE renglon_id IN (
          SELECT r.id FROM renglones_pedido r JOIN pedidos p ON p.id = r.pedido_id WHERE p.jornada_id = ?
        ) AND ${guard}`).bind(previous.id, next.id),
      );
    }
  }
  const [inserted, ...results] = await db.batch([insert, ...finish, ...statements,
    db.prepare(`UPDATE jornadas SET registros_preparados = 1 WHERE id = ? AND registros_preparados = 0 RETURNING ${sessionFields}`).bind(next.id),
  ]);
  return inserted.results.length ? results.at(-1).results[0] : null;
}

async function currentSession(db, date) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let previous = await latestSession(db);
    if (previous && !previous.prepared) {
      await convertLegacySessions(db);
      previous = await latestSession(db);
    }
    if (previous?.date === date) return previous;
    const row = await openSession(db, date, previous);
    if (row) return row;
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

async function saveSession(db, row, current, original, source) {
  const scope = row.closedAt ? 'cierre IS NOT NULL' : 'cierre IS NULL AND id = (SELECT max(id) FROM jornadas)';
  const sourceGuard = source ? 'AND coalesce((SELECT revision FROM portal_mayorista_configuracion WHERE fuente = ?), 0) = ?' : '';
  const condition = `id = ? AND revision = ? AND ${scope} ${sourceGuard}`;
  const params = [row.id, row.revision, ...(source ? [source.name, source.revision] : [])];
  const guard = `EXISTS (SELECT 1 FROM jornadas WHERE ${condition})`;
  const statements = await productionStatements(db, row, current, {guard, params, original, updateConfig: !row.closedAt});
  const result = await db.batch([...statements, db.prepare(`UPDATE jornadas SET planificacion = ?, revision = revision + 1
    WHERE ${condition} RETURNING ${sessionFields}`).bind(storedSnapshot(current), ...params)]);
  return result.at(-1).results[0];
}

async function updateSession(request, db, date, reset, archivedId) {
  const data = await readRequest(request);
  if (!Number.isSafeInteger(data?.id) || !Number.isSafeInteger(data.revision)) {
    return json({error: 'La referencia a la jornada no es válida.'}, 400);
  }
  const row = archivedId ? await archive(db, archivedId) : await latestSession(db);
  if (row?.id !== data.id || row.revision !== data.revision || (!archivedId && row.date !== date)) return conflict();

  if (reset) {
    const next = await openSession(db, date, row, true);
    return next ? json(await presentSession(db, next), 201) : conflict();
  }

  try {
    const current = normalizeSession(await applyLotCorrections(db, data.snapshot, row.date));
    const {snapshot} = await loadSession(db, row);
    const updated = await saveSession(db, row, current, snapshot);
    return updated ? json({revision: updated.revision}) : conflict();
  } catch (err) {
    if (!err.message.startsWith('D1_')) return json({error: err.message}, 400);
    throw err;
  }
}

async function wholesaleRecords(db, source, day) {
  const [config, ledger] = await db.batch([
    db.prepare('SELECT vinculos, registro, revision FROM portal_mayorista_configuracion WHERE fuente = ?').bind(source),
    db.prepare(`SELECT pedido_externo AS id, max(jornada_id = ?) AS actual FROM (
      SELECT pedido_externo, jornada_id FROM importaciones_pedido WHERE fuente = ?
      UNION ALL SELECT pedido_externo, jornada_id FROM portal_mayorista_importaciones WHERE fuente = ?
    ) GROUP BY pedido_externo`).bind(day, source, source),
  ]);
  const row = config.results[0];
  return {
    bindings: row ? JSON.parse(row.vinculos) : {},
    registry: row ? JSON.parse(row.registro) : {},
    revision: row?.revision ?? 0,
    imported: ledger.results.filter(({actual}) => actual).map(({id}) => id),
    previous: ledger.results.filter(({actual}) => !actual).map(({id}) => id),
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
    mappings: Object.fromEntries([...products].map(([id, product]) => [id, product?.id ?? null])),
    imported: records.imported,
    previous: records.previous,
  };
}

async function importWholesale(db, active, feed, records, current, orderIds, reimport) {
  if (!Array.isArray(orderIds) || orderIds.length === 0 || orderIds.length > 100 ||
    orderIds.some(id => typeof id !== 'string' || !feed.orders.some(order => order.id === id))) {
    return json({error: 'Seleccioná pedidos válidos del Portal Mayorista.'}, 400);
  }
  if (!reimport && orderIds.some(id => records.previous.includes(id))) {
    return json({error: 'Confirmá la reimportación de los pedidos de otras jornadas.'}, 409);
  }
  const {planning, orders} = current;
  const variants = wholesaleVariants(feed, records.registry);
  const variantsById = new Map(variants.map(variant => [variant.id, variant]));
  const products = wholesaleProducts(feed, variants, records.bindings, planning);
  const already = new Set(records.imported);
  for (const {wholesale} of orders) {
    if (wholesale?.source === feed.source) already.add(wholesale.orderId);
  }
  const imported = [], skipped = [], nextOrders = [...orders];
  for (const id of new Set(orderIds)) {
    const {number, date, customer, status, type, notes, lines} = feed.orders.find(order => order.id === id);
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
      return {key: crypto.randomUUID(), productId, kind, name, ingredientId, weight, quantity: wholesaleLineQuantity(variantsById.get(variantId), product, quantity)};
    });
    if (localLines.some(({quantity}) => quantity === null)) {
      skipped.push({number, reason: 'Hay cantidades que no se pueden convertir al producto del catálogo.'});
      continue;
    }
    const order = {
      key: crypto.randomUUID(),
      name: `${number} · ${customer}`.slice(0, 100),
      wholesale: {source: feed.source, orderId: id, number, date, customer, status, type, ...(notes ? {notes} : {})},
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

  const next = {...current, planning: rebuildOrderGrid(planning, nextOrders), orders: nextOrders,
    orderPrint: suggestOrderPrint(planning, nextOrders), roastPlanStale: true};
  const row = await saveSession(db, active, next, planning, {name: feed.source, revision: records.revision});
  if (!row) return conflict();
  return json({
    count: imported.length, skipped,
    session: {...await presentSession(db, row), wholesaleEnabled: true},
    portal: wholesaleOverview(feed, {...records, imported: [...records.imported, ...imported]}, planning),
  });
}

async function handleWholesale(request, db, date, mode, pathname, env) {
  const overview = pathname === '/api/portal-mayorista' && request.method === 'GET';
  const link = pathname === '/api/portal-mayorista/vinculo' && request.method === 'PUT';
  const importing = pathname === '/api/portal-mayorista/importar' && request.method === 'POST';
  const adding = pathname === '/api/portal-mayorista/registro' && request.method === 'POST';
  const removing = pathname === '/api/portal-mayorista/registro' && request.method === 'DELETE';
  if (!overview && !link && !importing && !adding && !removing) return json({error: 'Acción no disponible.'}, 404);
  const localCopy = mode === 'demo'
    ? await db.prepare('SELECT datos FROM portal_mayorista_copia WHERE id = 1').first('datos')
    : null;
  const feed = localCopy ? {...JSON.parse(localCopy), demo: true, localCopy: true} : await readWholesaleFeed(mode, env);
  const active = overview ? await currentSession(db, date) : await latestSession(db);
  if (active?.date !== date) return conflict();
  const current = normalizeSession((await loadSession(db, active)).snapshot);
  const records = await wholesaleRecords(db, feed.source, active.id);
  if (overview) return json(wholesaleOverview(feed, records, current.planning));
  const data = await readRequest(request);
  if (data?.id !== active.id || data.revision !== active.revision) return conflict();
  if (importing) return importWholesale(db, active, feed, records, current, data.orderIds, data.reimport === true);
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
  async fetch(request, env) {
    const {ASSETS, DB, WHOLESALE_MODE} = env;
    const {pathname} = new URL(request.url);
    if (!pathname.startsWith('/api/')) return ASSETS.fetch(request);
    try {
      const date = productionDate();
      if (WHOLESALE_MODE && /^\/api\/portal-mayorista(?:\/|$)/.test(pathname)) {
        return await handleWholesale(request, DB, date, WHOLESALE_MODE, pathname, env);
      }
      if (pathname === '/api/jornada') {
        if (request.method === 'GET') return json({...await presentSession(DB, await currentSession(DB, date)), ...(WHOLESALE_MODE && {wholesaleEnabled: true})});
        if (request.method === 'PUT') return await updateSession(request, DB, date, false);
      }
      if (pathname === '/api/reiniciar' && request.method === 'POST') {
        return await updateSession(request, DB, date, true);
      }
      if (request.method === 'GET' && pathname === '/api/historial') {
        await currentSession(DB, date);
        const {results} = await DB.prepare(`SELECT id, fecha AS date, inicio AS openedAt
          FROM jornadas WHERE cierre IS NOT NULL ORDER BY id DESC`).all();
        return json(results);
      }
      const match = pathname.match(/^\/api\/historial\/(\d+)$/);
      if (match && request.method === 'PUT') return await updateSession(request, DB, date, false, Number(match[1]));
      if (match && request.method === 'GET') {
        const row = await archive(DB, Number(match[1]));
        return row ? json(await presentSession(DB, row)) : json({error: 'La jornada no está en el historial.'}, 404);
      }
      return json({error: 'Acción no disponible.'}, 404);
    } catch (err) {
      console.error(err);
      return json({error: 'No se pudo acceder a la base de producción. Volvé a intentarlo.'}, 500);
    }
  },
};
