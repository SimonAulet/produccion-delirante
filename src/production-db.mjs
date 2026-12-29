import {
  allocateFraccionado, generateRoasterStockOrder, productLots, rebuildOrderGrid, restorePlanning, undatedCurrentStock,
} from './model.mjs';

export const sessionFields = 'id, fecha AS date, inicio AS openedAt, cierre AS closedAt, revision, registros_preparados AS prepared, planificacion AS snapshot';
export const latestSession = db => db.prepare(`SELECT ${sessionFields} FROM jornadas ORDER BY id DESC LIMIT 1`).first();

const selectDay = db => db.prepare(`SELECT ${sessionFields} FROM jornadas WHERE id = ?`);

export async function orderNumbers(db, day) {
  const {results} = await db.prepare('SELECT clave, numero FROM pedidos WHERE jornada_id = ? AND numero IS NOT NULL').bind(day).all();
  return Object.fromEntries(results.map(({clave, numero}) => [clave, numero]));
}

function orderData(orders, planning) {
  const reposicion = planning.roasterStockOrder ?? generateRoasterStockOrder(planning);
  const all = [{key: 'reposicion', name: 'Stock tostador', ...reposicion}, ...orders];
  return all.map(({key, lines, ...order}, position) => ({
    ...order, position, key: key ?? `pedido-${position}`,
    lines: lines.map((line, index) => ({...line, key: line.key ?? `renglon-${index}`, position: index})),
  }));
}

export function normalizeSession(snapshot) {
  const current = restorePlanning(snapshot);
  current.planning = rebuildOrderGrid(current.planning, current.orders);
  current.totalsStale = false;
  return current;
}

export function storedSnapshot({planning, orders, ...rest}) {
  const {roasterStockOrder, ...configuration} = planning;
  return JSON.stringify({...configuration, ...rest});
}

export async function applyLotCorrections(db, snapshot, day) {
  const {results} = await db.prepare(`SELECT c.numero_anterior, c.fecha_anterior, l.numero, l.fecha
    FROM correcciones_lote c JOIN lotes l ON l.numero = c.lote_numero`).all();
  if (!results.length) return snapshot;
  const key = (number, date) => JSON.stringify([number, date]);
  const aliases = new Map(results.map(row => [key(row.numero_anterior, row.fecha_anterior), {number: row.numero, date: row.fecha}]));
  const remap = (ref, date = ref?.date) => {
    if (!ref) return ref;
    const correction = aliases.get(key(ref.number, date));
    return correction ? {...ref, ...correction} : ref;
  };
  const allocation = entry => ({...entry, lots: entry.lots.map(ref => remap(ref))});
  const stock = snapshot.portioningStock;
  return {
    ...snapshot,
    lots: snapshot.lots?.map(lot => remap(lot, lot.date || day)),
    products: snapshot.products?.map(product => product.stockLots
      ? {...product, stockLots: product.stockLots.map(ref => remap(ref))} : product),
    portioningBlends: Object.fromEntries(Object.entries(snapshot.portioningBlends ?? {}).map(([id, blend]) => [id, {
      ...blend, ...(blend.stock && {stock: remap(blend.stock)}), lots: blend.lots.map(ref => remap(ref)),
    }])),
    ...(stock && {portioningStock: {
      ...stock, overrides: stock.overrides?.map(allocation) ?? [],
      ...(stock.retained && {retained: stock.retained.map(group => ({...group, allocations: group.allocations.map(allocation)}))}),
    }}),
    ...(snapshot.blendComponentStock && {blendComponentStock: snapshot.blendComponentStock.map(allocation)}),
  };
}

function useSavedPortioningMode(snapshot, preserveLegacy) {
  if (preserveLegacy && snapshot.portioningStock?.version === undefined) {
    return {...snapshot, portioningStock: {...snapshot.portioningStock, version: 1}};
  }
  return snapshot;
}

export async function loadSession(db, row, preserveLegacy = Boolean(row.closedAt)) {
  const corrected = await applyLotCorrections(db, JSON.parse(row.snapshot), row.date);
  const snapshot = useSavedPortioningMode(corrected, preserveLegacy);
  if (!row.prepared) return {...row, snapshot};
  const {results} = await db.prepare(`SELECT p.clave AS pedido_clave, p.nombre AS pedido_nombre, p.numero, p.datos_externos, p.reposicion, p.estado,
    r.clave, r.producto_referencia, r.nombre_producto, r.cafe_blend_id, r.cantidad, r.unidad, r.peso_unitario_kg
    FROM pedidos p LEFT JOIN renglones_pedido r ON r.pedido_id = p.id
    WHERE p.jornada_id = ? ORDER BY p.posicion, r.posicion`).bind(row.id).all();
  const orders = new Map();
  let roasterStockOrder;
  for (const entry of results) {
    let order = orders.get(entry.pedido_clave);
    if (!order) {
      order = {key: entry.pedido_clave, name: entry.pedido_nombre, lines: []};
      if (entry.numero !== null) order.number = entry.numero;
      if (entry.datos_externos) order.wholesale = JSON.parse(entry.datos_externos);
      orders.set(order.key, order);
      if (entry.reposicion) roasterStockOrder = {enabled: entry.estado !== 'inhabilitado', lines: order.lines};
    }
    if (entry.clave === null) continue;
    const line = {key: entry.clave, productId: entry.producto_referencia, name: entry.nombre_producto, quantity: entry.cantidad};
    if (entry.cafe_blend_id === null) line.kind = 'other';
    else Object.assign(line, {
      kind: entry.unidad === 'kg' ? 'bulk' : 'package', ingredientId: entry.cafe_blend_id,
      weight: entry.peso_unitario_kg ?? 1,
    });
    order.lines.push(line);
  }
  orders.delete('reposicion');
  if (roasterStockOrder) snapshot.roasterStockOrder = roasterStockOrder;
  const pedidos = [...orders.values()];
  return {...row, snapshot: {...rebuildOrderGrid(snapshot, pedidos), orders: pedidos, totalsStale: false}};
}

function configuration(planning) {
  const origins = new Map(planning.origins.map(origin => [origin.id, origin]));
  return {
    types: planning.lots.map(({id, name}) => ({id, name})),
    ingredients: planning.products.map(({id, name, coffeeId, lotId}) => {
      const coffee = origins.get(coffeeId);
      return coffee ? {id, name, type: 'cafe', lotId: coffee.lotId, origin: coffee.id, loss: coffee.loss, batch: coffee.batch}
        : {id, name, type: 'blend', lotId};
    }),
    catalog: planning.orderProducts.map(product => ({
      ...product, type: {bulk: 'granel', package: 'bolsa', other: 'accesorio'}[product.kind],
      active: product.active !== false, customName: Boolean(product.customName),
    })),
  };
}

function configurationSteps(write, {types, ingredients, catalog}, update) {
  const tables = [
    ['tipos_lote', types, 'id, nombre, activo', "value ->> '$.id', value ->> '$.name', 1",
      'nombre = excluded.nombre, activo = 1'],
    ['cafes_blends', ingredients, 'id, nombre, tipo, tipo_lote_id, origen_id, merma, kg_por_bacha, activo',
      "value ->> '$.id', value ->> '$.name', value ->> '$.type', value ->> '$.lotId', value ->> '$.origin', value ->> '$.loss', value ->> '$.batch', 1",
      'nombre = excluded.nombre, tipo_lote_id = excluded.tipo_lote_id, merma = excluded.merma, kg_por_bacha = excluded.kg_por_bacha, activo = 1'],
    ['productos', catalog, 'id, nombre, tipo, cafe_blend_id, peso_unitario_kg, nombre_personalizado, activo',
      "value ->> '$.id', value ->> '$.name', value ->> '$.type', value ->> '$.ingredientId', value ->> '$.weight', value ->> '$.customName', value ->> '$.active'",
      'nombre = excluded.nombre, tipo = excluded.tipo, cafe_blend_id = excluded.cafe_blend_id, peso_unitario_kg = excluded.peso_unitario_kg, nombre_personalizado = excluded.nombre_personalizado, activo = excluded.activo'],
  ];
  for (const [table, rows, columns, values, changes] of tables) {
    write(`INSERT INTO ${table} (${columns}) SELECT ${values} FROM json_each(?) WHERE @guard
      ON CONFLICT(id) ${update ? `DO UPDATE SET ${changes}` : 'DO NOTHING'}`, rows);
    if (update) write(`UPDATE ${table} SET activo = 0 WHERE activo = 1 AND
      id NOT IN (SELECT value ->> '$.id' FROM json_each(?)) AND @guard`, rows);
  }
}

function recipeList(planning, ingredients) {
  const coffees = new Map(ingredients.filter(ingredient => ingredient.origin).map(({id, origin}) => [origin, id]));
  return planning.products.filter(product => product.components).map(({id, components}) => {
    const parts = components.map(({coffeeId, share}) => [coffees.get(coffeeId), share]).filter(([cafe]) => cafe !== undefined)
      .sort(([a], [b]) => a - b);
    return {id, parts, signature: JSON.stringify(parts), complete: parts.length === components.length};
  }).filter(recipe => recipe.complete);
}

function recipeSteps(write, row, recipes) {
  write(`INSERT INTO recetas (blend_id, version, vigente_desde, jornada_origen_id, firma)
    SELECT value ->> '$.id', 1 + coalesce((SELECT max(version) FROM recetas WHERE blend_id = value ->> '$.id'), 0),
      ?, ?, value ->> '$.signature' FROM json_each(?)
    WHERE coalesce((SELECT json(firma) FROM recetas WHERE blend_id = value ->> '$.id' AND vigente_desde <= ?
      ORDER BY vigente_desde DESC, version DESC LIMIT 1), '') <> json(value ->> '$.signature') AND @guard`,
  row.openedAt, row.id, recipes, row.openedAt);
  write(`INSERT OR IGNORE INTO componentes_receta (receta_id, cafe_id, proporcion)
    SELECT r.id, parte.value ->> '$[0]', parte.value ->> '$[1]'
    FROM json_each(?) receta JOIN recetas r ON r.blend_id = receta.value ->> '$.id'
      AND r.firma = receta.value ->> '$.signature' AND r.jornada_origen_id = ?
    JOIN json_each(receta.value, '$.parts') parte WHERE @guard`, recipes, row.id);
}

function accumulate(rows, entry, fields, amount) {
  const key = JSON.stringify(fields.map(field => entry[field]));
  const saved = rows.get(key);
  if (saved) saved[amount] += entry[amount];
  else rows.set(key, entry);
}

function productionRows(current, date) {
  const {planning, roastPlan, portioningStock, portioningBlends, blendComponentStock} = current;
  const byProduct = new Map(productLots(planning).map(({product, lot}) => [product.id, {product, lot}]));
  const coffeeProducts = new Map(planning.products.filter(product => product.coffeeId !== undefined)
    .map(product => [product.coffeeId, product.id]));
  const allocation = allocateFraccionado(planning, current.orders, portioningStock, portioningBlends, blendComponentStock, date);
  const stock = planning.products.flatMap(product => {
    const undated = undatedCurrentStock(product);
    const dated = (product.stockLots ?? []).map(lot => ({...lot, id: product.id, type: byProduct.get(product.id).lot.id}));
    return undated ? [...dated, {id: product.id, quantity: undated}] : dated;
  });
  const roast = roastPlan.flatMap(({coffeeId, batches, batch, loss}) => {
    const id = coffeeProducts.get(coffeeId);
    if (!id || !batches) return [];
    const {number, date: lotDate} = byProduct.get(id).lot;
    return [{id, number, date: lotDate || date, batches, batch, loss}];
  });
  const compositions = allocation.blends.flatMap(blend => blend.rows.flatMap(row => {
    if (!row.weight || !row.date || !row.number) return [];
    const components = row.components.flatMap(component => {
      const ref = byProduct.get(component.id)?.lot;
      const lots = component.assigned.map(lot => ({...lot, id: component.id}));
      if ((!allocation.legacy || row.key === 'day') && component.today > 0 && ref?.number) {
        lots.push({id: component.id, number: ref.number, date: ref.date || date, quantity: component.today});
      }
      return lots;
    });
    return [{id: blend.id, type: blend.lot.id, date: row.date, number: row.number, weight: row.weight, components}];
  }));
  return {stock, roast, compositions, byProduct, allocation};
}

function portioningRows(orders, {allocation, byProduct}, date, resolve) {
  const blends = new Map(allocation.blends.map(blend => [blend.id, blend]));
  const portions = new Map();
  const demandOrders = orders.filter(order => order.key !== 'reposicion' || (order.enabled && order.lines.length));
  for (const [index, ticket] of allocation.tickets.entries()) {
    const order = demandOrders[index];
    if (!order) continue;
    for (const line of ticket.lines) {
      const source = byProduct.get(line.id).lot;
      const blend = blends.get(line.id);
      const prepared = blend?.rows.filter(row => row.weight > 0);
      const today = prepared?.length === 1 ? prepared[0]
        : prepared?.length > 1 ? {} : {...source, date: source.date || date};
      const pending = order.lines.filter(entry => entry.ingredientId === line.id)
        .map(entry => ({...entry, left: entry.quantity}));
      const assign = (lot, unit, quantity) => {
        for (const entry of pending) {
          if (!quantity) break;
          if ((entry.kind === 'bulk' ? 0 : entry.weight) !== unit || entry.left <= 0) continue;
          const take = Math.min(quantity, entry.left);
          entry.left -= take;
          quantity -= take;
          accumulate(portions, {order: order.key, line: entry.key, lot, quantity: take},
            ['order', 'line', 'lot'], 'quantity');
        }
      };
      for (const ref of line.lots) {
        for (const {unit, quantity} of ref.portions) assign(resolve(ref), unit, quantity);
      }
      if (line.undated) assign(null, 0, line.undated);
      for (const entry of pending) {
        if (entry.left > 0) {
          const lot = resolve(today);
          accumulate(portions, {order: order.key, line: entry.key, lot, quantity: entry.left}, ['order', 'line', 'lot'], 'quantity');
        }
      }
    }
  }
  return [...portions.values()];
}

export async function productionStatements(db, row, current, {guard, params, updateConfig = false, original, legacy = false} = {}) {
  const statements = [];
  const write = (sql, ...values) => {
    const encoded = values.map(value => typeof value === 'object' ? JSON.stringify(value) : value);
    statements.push(db.prepare(sql.replace('@guard', guard)).bind(...encoded, ...params));
  };
  const {planning} = current;
  const catalogs = configuration(planning);
  configurationSteps(write, catalogs, updateConfig);
  const recipes = recipeList(planning, catalogs.ingredients);
  recipeSteps(write, row, recipes);
  const orders = orderData(current.orders, planning);
  const production = productionRows(current, row.date);
  const {stock, roast, compositions} = production;
  const declared = planning.lots.filter(lot => lot.number).map(lot => ({...lot, date: lot.date || row.date}));
  const hasDuplicate = new Set(declared.map(lot => lot.number)).size !== declared.length;
  if (hasDuplicate && !legacy) throw new Error('Un número de lote debe corresponder a un solo uso.');
  const candidates = [...declared.map(lot => ({...lot, type: lot.id, owned: true})),
    ...compositions, ...stock.filter(lot => lot.number)];
  const known = new Map();
  const corrections = new Map();
  const lotKey = (number, date) => JSON.stringify([number, date]);
  if (candidates.length || original) {
    const numbers = [...candidates.map(lot => lot.number), ...(original?.lots.map(lot => lot.number) ?? [])];
    const result = await db.prepare(`SELECT numero, fecha, tipo_lote_id, jornada_id FROM lotes
      WHERE numero IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(numbers)).all();
    for (const lot of result.results) known.set(lot.numero, lot);
  }
  for (const lot of declared) {
    const before = original?.lots.find(entry => entry.id === lot.id);
    const occupied = known.get(lot.number);
    const previous = known.get(before?.number);
    const ownsPrevious = previous?.jornada_id === row.id && previous.tipo_lote_id === lot.id;
    if (!legacy && occupied && before?.number !== lot.number) {
      if (occupied.fecha !== lot.date || occupied.tipo_lote_id !== lot.id || occupied.jornada_id !== null) {
        throw new Error(`El lote ${lot.number} ya está registrado para el ${occupied.fecha}.`);
      }
      write('UPDATE lotes SET jornada_id = ? WHERE numero = ? AND jornada_id IS NULL AND @guard', row.id, lot.number);
    }
    if (ownsPrevious && before.number !== lot.number && !occupied) {
      write('UPDATE lotes SET numero = ?, fecha = ? WHERE numero = ? AND @guard', lot.number, lot.date, before.number);
      known.set(lot.number, {...previous, fecha: lot.date});
    } else if (ownsPrevious && before.number === lot.number && previous.fecha !== lot.date) {
      write('UPDATE lotes SET fecha = ? WHERE numero = ? AND @guard', lot.date, lot.number);
      known.set(lot.number, {...previous, fecha: lot.date});
    } else {
      continue;
    }
    corrections.set(lotKey(before.number, previous.fecha), lot.number);
    write(`INSERT INTO correcciones_lote (numero_anterior, fecha_anterior, lote_numero)
      SELECT ?, ?, ? WHERE @guard ON CONFLICT (numero_anterior, fecha_anterior)
      DO UPDATE SET lote_numero = excluded.lote_numero`, before.number, previous.fecha, lot.number);
  }
  const seen = new Set();
  const newLots = candidates.filter(lot => {
    if (known.has(lot.number) || seen.has(lot.number)) return false;
    seen.add(lot.number);
    known.set(lot.number, {fecha: lot.date, tipo_lote_id: lot.type, jornada_id: lot.owned ? row.id : null});
    return true;
  });
  write(`INSERT OR IGNORE INTO lotes (numero, fecha, tipo_lote_id, jornada_id)
    SELECT value ->> '$.number', value ->> '$.date', value ->> '$.type',
      CASE WHEN value ->> '$.owned' THEN ? END FROM json_each(?) WHERE @guard`, row.id, newLots);
  const resolve = ({number, date}) => corrections.get(lotKey(number, date))
    ?? (number && date && known.get(number)?.fecha === date ? number : null);
  const status = row.closedAt ? 'realizado' : 'en_curso';

  const stockRows = new Map();
  for (const entry of stock) accumulate(stockRows, {...entry, lot: resolve(entry)}, ['id', 'lot'], 'quantity');
  write('DELETE FROM stock_inicial WHERE jornada_id = ? AND @guard', row.id);
  write(`INSERT INTO stock_inicial (jornada_id, cafe_blend_id, lote_numero, kg)
    SELECT ?, value ->> '$.id', value ->> '$.lot', value ->> '$.quantity' FROM json_each(?)
    WHERE value ->> '$.quantity' <> 0 AND @guard`, row.id,
  [...stockRows.values()]);
  write('DELETE FROM tuestes WHERE jornada_id = ? AND @guard', row.id);
  write(`INSERT INTO tuestes (jornada_id, cafe_id, lote_numero, bachas, kg_por_bacha, merma, estado)
    SELECT ?, value ->> '$.id', value ->> '$.lot', value ->> '$.batches', value ->> '$.batch', value ->> '$.loss', ?
    FROM json_each(?) WHERE @guard`, row.id, status, roast.map(entry => ({...entry, lot: resolve(entry)})));
  write('DELETE FROM composiciones_blend WHERE jornada_id = ? AND @guard', row.id);
  const recognized = compositions.filter(entry => resolve(entry));
  for (const composition of recognized) {
    const recipe = recipes.find(recipe => recipe.id === composition.id);
    if (!recipe) continue;
    const parts = new Map();
    for (const component of composition.components) {
      const lot = resolve(component);
      if (lot) accumulate(parts, {...component, lot}, ['id', 'lot'], 'quantity');
    }
    // Una composición parcial se conserva en el desglose de la jornada.
    if (Math.abs([...parts.values()].reduce((sum, part) => sum + part.quantity, 0) - composition.weight) > 1e-8) continue;
    write(`INSERT OR IGNORE INTO composiciones_blend (blend_id, lote_numero, receta_id, jornada_id)
      SELECT blend_id, ?, id, ? FROM (
        SELECT id, blend_id FROM recetas WHERE blend_id = ? AND firma = ?
        AND vigente_desde <= ? ORDER BY vigente_desde DESC, version DESC LIMIT 1
      ) WHERE @guard`, composition.number, row.id, composition.id, recipe.signature, row.openedAt);
    write(`INSERT OR IGNORE INTO componentes_blend (blend_id, lote_numero, cafe_id, lote_origen, kg)
      SELECT b.blend_id, b.lote_numero, value ->> '$.id', value ->> '$.lot', value ->> '$.quantity'
      FROM composiciones_blend b, json_each(?) WHERE b.blend_id = ? AND b.lote_numero = ? AND b.jornada_id = ? AND @guard`,
    [...parts.values()], composition.id, composition.number, row.id);
  }

  write(`DELETE FROM pedidos WHERE jornada_id = ? AND clave NOT IN (SELECT value ->> '$.key' FROM json_each(?)) AND @guard`,
  row.id, orders);
  write(`INSERT INTO pedidos (jornada_id, clave, posicion, fecha, nombre, destinatario_id, reposicion, estado, datos_externos)
    SELECT ?, value ->> '$.key', value ->> '$.position', coalesce(value ->> '$.wholesale.date', ?), value ->> '$.name',
      (SELECT min(id) FROM destinatarios WHERE tipo = CASE WHEN value -> '$.wholesale' IS NULL THEN 'interno' ELSE 'mayorista' END
        AND value ->> '$.key' <> 'reposicion'), value ->> '$.key' = 'reposicion',
      CASE WHEN value ->> '$.enabled' = 0 THEN 'inhabilitado' ELSE ? END, value ->> '$.wholesale'
    FROM json_each(?) WHERE @guard ON CONFLICT (jornada_id, clave) DO UPDATE SET
      posicion = excluded.posicion, fecha = excluded.fecha, nombre = excluded.nombre,
      estado = excluded.estado, datos_externos = excluded.datos_externos`,
  row.id, row.date, row.closedAt ? 'resuelto' : 'en_curso', orders);
  write(`WITH nuevos AS MATERIALIZED (
    SELECT id, row_number() OVER (ORDER BY posicion, id) AS consecutivo
    FROM pedidos WHERE jornada_id = ? AND reposicion = 0 AND numero IS NULL
  ) UPDATE pedidos AS p SET numero = (SELECT ultimo FROM secuencia_pedidos WHERE id = 1) + nuevos.consecutivo
    FROM nuevos WHERE p.id = nuevos.id AND @guard`, row.id);
  write(`UPDATE secuencia_pedidos SET ultimo = max(ultimo,
    coalesce((SELECT max(numero) FROM pedidos WHERE jornada_id = ?), 0)) WHERE id = 1 AND @guard`, row.id);
  write(`DELETE FROM fraccionado WHERE renglon_id IN
    (SELECT r.id FROM renglones_pedido r JOIN pedidos p ON p.id = r.pedido_id WHERE p.jornada_id = ?) AND @guard`, row.id);
  write(`DELETE FROM renglones_pedido AS r WHERE EXISTS (
    SELECT 1 FROM pedidos p JOIN json_each(?) o ON p.clave = o.value ->> '$.key'
    WHERE p.id = r.pedido_id AND p.jornada_id = ? AND r.clave NOT IN (
      SELECT value ->> '$.key' FROM json_each(o.value, '$.lines')
    )) AND @guard`, orders, row.id);
  const lines = orders.flatMap(order => order.lines.map(line => ({
    ...line, order: order.key, ingredient: line.ingredientId,
    ingredientName: production.byProduct.get(line.ingredientId)?.product.name,
    unit: line.kind === 'bulk' ? 'kg' : 'un', unitWeight: line.kind === 'package' ? line.weight : undefined,
  })));
  write(`INSERT INTO renglones_pedido (pedido_id, clave, posicion, producto_id, producto_referencia,
      nombre_producto, cafe_blend_id, nombre_cafe_blend, unidad, cantidad, peso_unitario_kg)
    SELECT p.id, l.value ->> '$.key', l.value ->> '$.position', c.id, l.value ->> '$.productId', l.value ->> '$.name',
      l.value ->> '$.ingredient', l.value ->> '$.ingredientName', l.value ->> '$.unit', l.value ->> '$.quantity', l.value ->> '$.unitWeight'
    FROM json_each(?) l JOIN pedidos p ON p.clave = l.value ->> '$.order' AND p.jornada_id = ?
    LEFT JOIN productos c ON c.id = l.value ->> '$.productId'
    WHERE @guard ON CONFLICT (pedido_id, clave) DO UPDATE SET
      posicion = excluded.posicion, producto_id = excluded.producto_id, producto_referencia = excluded.producto_referencia,
      nombre_producto = excluded.nombre_producto, cafe_blend_id = excluded.cafe_blend_id,
      nombre_cafe_blend = CASE WHEN renglones_pedido.cafe_blend_id IS excluded.cafe_blend_id
        THEN renglones_pedido.nombre_cafe_blend ELSE excluded.nombre_cafe_blend END,
      unidad = excluded.unidad, cantidad = excluded.cantidad, peso_unitario_kg = excluded.peso_unitario_kg`, lines, row.id);
  write(`INSERT INTO fraccionado (renglon_id, lote_numero, cantidad, estado)
    SELECT r.id, d.value ->> '$.lot', d.value ->> '$.quantity', ?
    FROM json_each(?) d JOIN pedidos p ON p.clave = d.value ->> '$.order' AND p.jornada_id = ?
    JOIN renglones_pedido r ON r.pedido_id = p.id AND r.clave = d.value ->> '$.line' WHERE @guard`,
  status, portioningRows(orders, production, row.date, resolve), row.id);
  write(`INSERT OR IGNORE INTO importaciones_pedido (fuente, pedido_externo, jornada_id, pedido_id)
    SELECT datos_externos ->> '$.source', datos_externos ->> '$.orderId', jornada_id, id FROM pedidos
    WHERE datos_externos IS NOT NULL AND jornada_id = ? AND @guard`, row.id);
  return statements;
}

export async function convertSession(db, row, closedAt = row.closedAt) {
  if (row.prepared) return row;
  const snapshot = useSavedPortioningMode(JSON.parse(row.snapshot), Boolean(closedAt));
  const current = normalizeSession(snapshot);
  const guard = 'EXISTS (SELECT 1 FROM jornadas WHERE id = ? AND revision = ? AND registros_preparados = 0)';
  const params = [row.id, row.revision];
  const statements = await productionStatements(db, {...row, closedAt}, current, {guard, params, legacy: true});
  await db.batch([...statements, db.prepare(`UPDATE jornadas SET registros_preparados = 1, cierre = ? WHERE ${guard} AND id = ?`)
    .bind(closedAt, ...params, row.id)]);
  return selectDay(db).bind(row.id).first();
}

export async function convertLegacySessions(db) {
  await db.prepare(`INSERT OR IGNORE INTO lotes (numero, fecha, tipo_lote_id, jornada_id)
    SELECT trim(l.value ->> '$.number'), coalesce(nullif(l.value ->> '$.date',''), j.fecha), t.id, j.id
    FROM jornadas j, json_each(j.planificacion, '$.lots') l JOIN tipos_lote t ON t.id = l.value ->> '$.id'
    WHERE j.registros_preparados = 0 AND trim(l.value ->> '$.number') <> '' ORDER BY j.id DESC`).run();
  const {results} = await db.prepare(`SELECT ${sessionFields}, lead(inicio) OVER (ORDER BY id) AS nextOpening
    FROM jornadas ORDER BY id`).all();
  for (const row of results) await convertSession(db, row, row.nextOpening);
  return results.filter(row => !row.prepared).length;
}
