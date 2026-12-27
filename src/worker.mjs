import initialData from './seed.json' with {type: 'json'};
import {allocateFraccionado, availableOrderProducts, productionDate, rebuildOrderGrid, startProduction, suggestOrderPrint, validate, validateOrders, wholesaleLineQuantity, wholesaleProductMatches} from './model.mjs';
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
        db.prepare(`UPDATE pedidos SET estado = 'resuelto' WHERE jornada_id = ? AND estado <> 'inhabilitado' AND ${guard}`).bind(previous.id, next.id),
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

async function saveSession(db, row, current, original, source, afterUpdate = []) {
  const scope = row.closedAt ? 'cierre IS NOT NULL' : 'cierre IS NULL AND id = (SELECT max(id) FROM jornadas)';
  const sourceGuard = source ? 'AND coalesce((SELECT revision FROM portal_mayorista_configuracion WHERE fuente = ?), 0) = ?' : '';
  const condition = `id = ? AND revision = ? AND ${scope} ${sourceGuard}`;
  const params = [row.id, row.revision, ...(source ? [source.name, source.revision] : [])];
  const guard = `EXISTS (SELECT 1 FROM jornadas WHERE ${condition})`;
  const statements = await productionStatements(db, row, current, {guard, params, original, updateConfig: !row.closedAt});
  const update = db.prepare(`UPDATE jornadas SET planificacion = ?, revision = revision + 1
    WHERE ${condition} RETURNING ${sessionFields}`).bind(storedSnapshot(current), ...params);
  const result = await db.batch([...statements, update, ...afterUpdate]);
  return result[statements.length].results[0];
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

async function wholesaleRecords(db, {source, variants}, day) {
  const [config, ledger] = await db.batch([
    db.prepare('SELECT vinculos, registro, revision FROM portal_mayorista_configuracion WHERE fuente = ?').bind(source),
    db.prepare(`SELECT pedido_externo AS id, max(jornada_id = ?) AS actual FROM (
      SELECT pedido_externo, jornada_id FROM importaciones_pedido WHERE fuente = ?
      UNION ALL SELECT pedido_externo, jornada_id FROM portal_mayorista_importaciones WHERE fuente = ?
    ) GROUP BY pedido_externo`).bind(day, source, source),
  ]);
  const row = config.results[0];
  const bindings = Object.assign(Object.create(null), row ? JSON.parse(row.vinculos) : {});
  const registry = row ? JSON.parse(row.registro) : {};
  const current = new Map(variants.map(variant => [variant.id, variant]));
  for (const [id, binding] of Object.entries(bindings)) {
    const variant = current.get(id) ?? (Object.hasOwn(registry, id) ? registry[id] : null);
    if (variant && !binding.variant && binding.productId !== null) binding.variant = wholesaleVariantDetails(variant);
  }
  return {
    bindings,
    revision: row?.revision ?? 0,
    imported: ledger.results.filter(({actual}) => actual).map(({id}) => id),
    previous: ledger.results.filter(({actual}) => !actual).map(({id}) => id),
  };
}

function wholesaleProductSignature({kind, ingredientId, weight, name}) {
  return JSON.stringify([kind, ingredientId ?? name, weight ?? null]);
}

const wholesaleNameKey = value => (value ?? '').trim().toLocaleLowerCase('es-AR');

function sameWholesaleVariant(a, b) {
  return wholesaleNameKey(a.product) === wholesaleNameKey(b.product) && wholesaleNameKey(a.presentation) === wholesaleNameKey(b.presentation);
}

function wholesaleVariantDetails({product, presentation, unit, weightKg}) {
  return {product, presentation: presentation ?? '', unit: unit ?? undefined, weightKg: weightKg ?? undefined};
}

function wholesaleVariants(feed, bindings) {
  const currentIds = new Set(feed.variants.map(({id}) => id));
  const saved = Object.entries(bindings).filter(([id, binding]) => !currentIds.has(id) &&
    (Number.isSafeInteger(binding.productId) || binding.exampleProductName));
  const visibleBindings = new Set();
  const variants = feed.variants.map(variant => {
    const {id} = variant;
    const aliases = saved.filter(([, binding]) => binding.variant && sameWholesaleVariant(binding.variant, variant))
      .map(([alias]) => alias);
    for (const alias of aliases) visibleBindings.add(alias);
    const bindingId = Object.hasOwn(bindings, id) ? id : aliases[0] ?? id;
    return {...variant, bindingId, aliases};
  });
  for (const [id, binding] of saved) {
    if (!visibleBindings.has(id)) variants.push({product: id, presentation: '', ...binding.variant, id, bindingId: id, aliases: []});
  }
  return variants;
}

function wholesaleBindingsStatement(db, source, {bindings, revision}, active, afterSessionUpdate = false) {
  const updateGuard = afterSessionUpdate ? 'AND changes() = 1' : '';
  return db.prepare(`INSERT INTO portal_mayorista_configuracion (fuente, vinculos)
    SELECT ?, ? WHERE COALESCE((SELECT revision FROM portal_mayorista_configuracion WHERE fuente = ?), 0) = ?
      AND EXISTS (SELECT 1 FROM jornadas WHERE id = ? AND revision = ? AND cierre IS NULL
        AND id = (SELECT max(id) FROM jornadas)) ${updateGuard}
    ON CONFLICT (fuente) DO UPDATE SET vinculos = excluded.vinculos, revision = revision + 1
    RETURNING revision`).bind(source, JSON.stringify(bindings), source, revision, active.id, active.revision + Number(afterSessionUpdate));
}

async function saveWholesaleBindings(db, feed, records, planning, active, summary) {
  const updated = await wholesaleBindingsStatement(db, feed.source, records, active).first();
  if (!updated) return json({error: 'La configuración o la jornada cambió. Volvé a abrir el Portal Mayorista e intentá de nuevo.'}, 409);
  const portal = wholesaleOverview(feed, {...records, revision: updated.revision}, planning);
  return json(summary ? {...summary, portal} : portal);
}

function wholesaleProducts(feed, variants, bindings, planning) {
  const catalog = availableOrderProducts(planning);
  return new Map(variants.map(variant => {
    const binding = bindings[variant.bindingId];
    const defaultDemo = !binding && feed.source === 'portal-mayorista-muestra' && variant.id === 'blend-casa-3kg';
    const exampleName = defaultDemo ? 'Blend Delirante 3 kg' : binding?.exampleProductName;
    const product = catalog.find(item => exampleName
      ? item.name === exampleName
      : item.id === binding?.productId && wholesaleProductSignature(item) === binding.signature);
    return [variant.id, wholesaleProductMatches(variant, product) ? product : null];
  }));
}

function wholesaleOverview(feed, records, planning) {
  const variants = wholesaleVariants(feed, records.bindings);
  const products = wholesaleProducts(feed, variants, records.bindings, planning);
  return {
    ...feed,
    variants: variants.map(({bindingId, aliases, ...variant}) => ({...variant, registered: true})),
    mappings: Object.fromEntries([...products].map(([id, product]) => [id, product?.id ?? null])),
    configurationRevision: records.revision,
    imported: records.imported,
    previous: records.previous,
  };
}

const wholesaleBackupProduct = ({name, kind, ingredientId, weight}, ingredientNames) =>
  ({name, kind, ingredient: ingredientNames.get(ingredientId), weight});

function wholesaleBackup(feed, records, planning) {
  const variants = wholesaleVariants(feed, records.bindings);
  const products = wholesaleProducts(feed, variants, records.bindings, planning);
  const ingredientNames = new Map(planning.products.map(({id, name}) => [id, name]));
  const bindings = variants.flatMap(variant => {
    const product = products.get(variant.id);
    return product ? [{variant: {id: variant.id, ...wholesaleVariantDetails(variant)},
      product: wholesaleBackupProduct(product, ingredientNames)}] : [];
  });
  return {type: 'portal-mayorista-vinculos', version: 1, source: feed.source, bindings};
}

function planWholesaleRestore(backup, feed, planning) {
  if (backup?.type !== 'portal-mayorista-vinculos' || backup.version !== 1 ||
    typeof backup.source !== 'string' || !backup.source.trim() || !Array.isArray(backup.bindings)) {
    throw new Error('Elegí un archivo de vínculos exportado desde el Portal Mayorista.');
  }
  const productKey = ({name, kind, ingredient, weight}) =>
    JSON.stringify([wholesaleNameKey(name), kind, wholesaleNameKey(ingredient), weight ?? null]);
  const ingredientNames = new Map(planning.products.map(({id, name}) => [id, name]));
  const ingredients = new Map(planning.products.map(({id, name}) => [wholesaleNameKey(name), id]));
  const catalog = new Map(availableOrderProducts(planning).map(product => [productKey(wholesaleBackupProduct(product, ingredientNames)), product]));
  const catalogNames = new Set(planning.orderProducts.map(({name}) => wholesaleNameKey(name)));
  const portal = new Map(feed.variants.map(variant => [variant.id, variant]));
  const entries = [];
  const missing = new Map();
  const seen = new Set();
  const seenDestinations = new Set();
  const sameSource = backup.source === feed.source;
  for (const entry of backup.bindings) {
    const {variant, product} = entry ?? {};
    if (typeof variant?.id !== 'string' || !variant.id.trim() || typeof variant.product !== 'string' || !variant.product.trim() ||
      typeof variant.presentation !== 'string' || (variant.unit !== undefined && typeof variant.unit !== 'string') ||
      (variant.weightKg !== undefined && (!Number.isFinite(variant.weightKg) || variant.weightKg < 0)) ||
      typeof product?.name !== 'string' || !product.name.trim() || !['bulk', 'package', 'other'].includes(product.kind) ||
      (product.kind !== 'other' && (typeof product.ingredient !== 'string' || !product.ingredient.trim())) ||
      (product.kind === 'package' && (!Number.isFinite(product.weight) || product.weight <= 0))) {
      throw new Error('El respaldo contiene un vínculo inválido.');
    }
    if (seen.has(variant.id)) throw new Error('El respaldo contiene vínculos repetidos.');
    seen.add(variant.id);
    let current = sameSource ? portal.get(variant.id) : undefined;
    if (!current) {
      const matches = feed.variants.filter(candidate => sameWholesaleVariant(candidate, variant));
      if (matches.length > 1) throw new Error(`Hay más de una presentación del portal para «${variant.product} · ${variant.presentation}».`);
      [current] = matches;
    }
    const details = current ?? variant;
    const id = current?.id ?? (sameSource ? variant.id : `manual-${crypto.randomUUID()}`);
    if (seenDestinations.has(id)) throw new Error('Hay más de un vínculo para la misma presentación del portal.');
    seenDestinations.add(id);
    const key = productKey(product);
    const local = catalog.get(key);
    const variantDetails = wholesaleVariantDetails(details);
    if (wholesaleProductMatches(details, local)) {
      entries.push({id, variant: variantDetails, local});
      continue;
    }
    const candidate = {name: product.name.trim(), kind: product.kind};
    if (candidate.kind === 'package') Object.assign(candidate, {ingredientId: ingredients.get(wholesaleNameKey(product.ingredient)), weight: product.weight});
    let reason = '';
    if (local) reason = 'El producto interno existe, pero su unidad es incompatible.';
    else if (catalogNames.has(wholesaleNameKey(product.name))) reason = 'Ese nombre ya se usa en un producto interno con otra configuración.';
    else if (candidate.kind === 'bulk') reason = 'El café granel se habilita en Configuración → Productos.';
    else if (candidate.kind === 'package' && candidate.ingredientId === undefined) reason = `Falta el café o blend «${product.ingredient}».`;
    else if (candidate.name.length > 100 || /[\r\n]/.test(candidate.name) || !wholesaleProductMatches(details, candidate)) {
      reason = 'El producto del respaldo no se puede crear con estos datos.';
    }
    const missingKey = JSON.stringify([key, reason]);
    if (!missing.has(missingKey)) missing.set(missingKey, {key: missingKey, product, candidate, reason, count: 0});
    missing.get(missingKey).count++;
    entries.push({id, variant: variantDetails, missingKey});
  }
  return {entries, missing};
}

function restoreWholesaleBindings({entries, missing}, source, decisions, lastProductId) {
  const bindings = Object.create(null);
  const created = new Map();
  let discarded = 0;
  for (const {key, candidate, reason} of missing.values()) {
    const action = decisions?.[key];
    if (action === 'create' && !reason) created.set(key, {...candidate, id: ++lastProductId});
    else if (action !== 'discard') throw new Error('Elegí qué hacer con cada producto interno sin coincidencia.');
  }
  for (const {id, variant, local, missingKey} of entries) {
    const product = local ?? created.get(missingKey);
    if (product) bindings[id] = {productId: product.id, signature: wholesaleProductSignature(product), variant};
    else discarded++;
  }
  if (source === 'portal-mayorista-muestra' && !Object.hasOwn(bindings, 'blend-casa-3kg')) {
    bindings['blend-casa-3kg'] = {productId: null};
  }
  return {bindings, products: [...created.values()], discarded};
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
  const variants = wholesaleVariants(feed, records.bindings);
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
  const backupPath = pathname === '/api/portal-mayorista/respaldo';
  const exporting = backupPath && request.method === 'GET';
  const reviewing = backupPath && request.method === 'POST';
  const restoring = backupPath && request.method === 'PUT';
  if (!overview && !link && !importing && !adding && !removing && !exporting && !reviewing && !restoring) {
    return json({error: 'Acción no disponible.'}, 404);
  }
  const localCopy = mode === 'demo'
    ? await db.prepare('SELECT datos FROM portal_mayorista_copia WHERE id = 1').first('datos')
    : null;
  const feed = localCopy ? {...JSON.parse(localCopy), demo: true, localCopy: true} : await readWholesaleFeed(mode, env);
  const active = overview ? await currentSession(db, date) : await latestSession(db);
  if (active?.date !== date) return conflict();
  const current = normalizeSession((await loadSession(db, active)).snapshot);
  const records = await wholesaleRecords(db, feed, active.id);
  if (overview) return json(wholesaleOverview(feed, records, current.planning));
  if (exporting) return json(wholesaleBackup(feed, records, current.planning));
  const data = await readRequest(request);
  if (data?.id !== active.id || data.revision !== active.revision) return conflict();
  if (importing) return importWholesale(db, active, feed, records, current, data.orderIds, data.reimport === true);
  if (reviewing || restoring) {
    if (data.configurationRevision !== records.revision) {
      return json({error: 'La configuración cambió. Volvé a abrir el Portal Mayorista antes de importar.'}, 409);
    }
    let result, planning;
    try {
      const plan = planWholesaleRestore(data.backup, feed, current.planning);
      if (reviewing) return json({count: plan.entries.length,
        missing: [...plan.missing.values()].map(({key, product, reason, count}) => ({key, product, reason, count}))});
      const {max} = await db.prepare('SELECT coalesce(max(id), 0) AS max FROM productos').first();
      result = restoreWholesaleBindings(plan, feed.source, data.decisions, max);
      if (result.products.length) planning = validate({...current.planning, orderProducts: [...current.planning.orderProducts, ...result.products]});
    } catch (err) {
      return json({error: err.message}, 400);
    }
    records.bindings = result.bindings;
    const summary = {created: result.products.length, discarded: result.discarded};
    if (!planning) return saveWholesaleBindings(db, feed, records, current.planning, active, summary);
    // The catalog and its links commit in the same D1 batch. The last write runs only after the session update.
    const bindingUpdate = wholesaleBindingsStatement(db, feed.source, records, active, true);
    const row = await saveSession(db, active, {...current, planning}, current.planning,
      {name: feed.source, revision: records.revision}, [bindingUpdate]);
    if (!row) return conflict();
    const portal = wholesaleOverview(feed, {...records, revision: records.revision + 1}, planning);
    return json({...summary, portal, session: {...await presentSession(db, row), wholesaleEnabled: true}});
  }
  const variants = wholesaleVariants(feed, records.bindings);
  let variant = variants.find(({id}) => id === data.variantId);
  if (adding) {
    const {product, presentation} = data;
    if (typeof product !== 'string' || typeof presentation !== 'string' || !product.trim() ||
      product.length > 100 || presentation.length > 100 || /[\r\n]/.test(product + presentation)) {
      return json({error: 'Ingresá un producto y una presentación de hasta 100 caracteres.'}, 400);
    }
    variant = variants.find(entry => sameWholesaleVariant(entry, {product, presentation}));
    if (variant && wholesaleProducts(feed, [variant], records.bindings, current.planning).get(variant.id)) {
      return json({error: 'Ese producto y presentación ya están vinculados.'}, 400);
    }
    if (!variant) {
      const id = `manual-${crypto.randomUUID()}`;
      variant = {id, bindingId: id, aliases: [], product: product.trim(), presentation: presentation.trim()};
    }
  }
  if (!variant) return json({error: 'Ese producto ya no está disponible en el Portal Mayorista.'}, 404);
  const productId = removing ? null : data.productId;
  const product = availableOrderProducts(current.planning).find(({id, kind}) => id === productId && kind !== 'bulk');
  if ((adding || productId !== null) && !wholesaleProductMatches(variant, product)) {
    return json({error: 'Elegí un café fraccionado o un producto no-café compatible con la unidad del portal.'}, 400);
  }
  for (const id of [variant.id, ...variant.aliases]) delete records.bindings[id];
  if (product) {
    records.bindings[variant.id] = {productId, signature: wholesaleProductSignature(product), variant: wholesaleVariantDetails(variant)};
  } else if (feed.source === 'portal-mayorista-muestra' && variant.id === 'blend-casa-3kg') {
    records.bindings[variant.id] = {productId: null};
  }
  return saveWholesaleBindings(db, feed, records, current.planning, active);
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
