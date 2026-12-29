export function numeric(text, allowNegative = false) {
  const s = String(text).trim();
  if (!s) return 0;
  if (!/^-?\d+(?:[.,]\d*)?$/.test(s) || (!allowNegative && s.startsWith('-'))) {
    throw new Error('Formato inválido');
  }
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error('La cantidad es demasiado grande.');
  return n;
}

const nonnegative = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const singleLine = value => typeof value === 'string' && !/[\r\n]/.test(value);
const validName = name => typeof name === 'string' && !!name.trim() && name.length <= 100;
const nameKey = name => name.trim().toLowerCase();
const validTotal = shares => Math.abs(shares.reduce((sum, share) => sum + share, 0) - 1) <= 1e-8;
const validId = id => Number.isSafeInteger(id) && id > 0;
const generalLot = {id: 1, name: 'General', number: '', date: ''};
const roasterStockName = 'Stock tostador';
const productionDay = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function productionDate(date = new Date()) {
  const {year, month, day} = Object.fromEntries(productionDay.formatToParts(date).map(({type, value}) => [type, value]));
  return `${year}-${month}-${day}`;
}

function validateNames(names, label) {
  if (!names.every(validName) || new Set(names.map(nameKey)).size !== names.length) {
    throw new Error(`${label}: usá nombres únicos de hasta 100 caracteres.`);
  }
}

function validateCoffee(coffee) {
  if (!nonnegative(coffee.loss) || coffee.loss >= 1 || !nonnegative(coffee.batch) || coffee.batch === 0) {
    throw new Error(`${coffee.name}: la merma debe ser menor al 100 % y la carga mayor que cero.`);
  }
}

function validLotDate(date) {
  if (date === '') return true;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

const stockLotKey = ({date, number}) => JSON.stringify([date, number]);

function datedStockLot(date, number) {
  if (!date || !validLotDate(date) || !validName(number) || !singleLine(number)) {
    throw new Error('Ingresá una fecha válida y un número de lote para el stock.');
  }
  return {date, number: number.trim()};
}

function subtractWeight(total, weight) {
  const remaining = total - weight;
  return Math.abs(remaining) <= Math.min(total, weight) * Number.EPSILON * 4 ? 0 : remaining;
}

function roundStockUp(quantity) {
  const closest = Number(quantity.toFixed(2));
  return quantity > closest ? Number((closest + 0.01).toFixed(2)) : closest || 0;
}

function addStockWeight(left, right) {
  const sum = Number((left + right).toFixed(2));
  return sum === 0 ? 0 : sum;
}

function normalizeInitialStock(stock, lots) {
  const total = lots.reduce((sum, lot) => sum + lot.quantity, 0);
  let undated = subtractWeight(stock, total);
  if (total) {
    const closest = Number(undated.toFixed(2));
    if (Math.abs(undated - closest) <= Math.max(stock, total) * Number.EPSILON * 4) undated = closest;
  }
  const stockLots = lots.map(lot => ({...lot, quantity: roundStockUp(lot.quantity)}));
  return {stock: stockLots.reduce((sum, lot) => addStockWeight(sum, lot.quantity), roundStockUp(undated)), stockLots};
}

function validateStockLots(lots, stock, name) {
  if (!Array.isArray(lots)) throw new Error(`${name}: los lotes de stock no son válidos.`);
  const keys = new Set();
  let total = 0;
  const valid = lots.map(({date, number, quantity}) => {
    const lot = datedStockLot(date, number);
    const key = stockLotKey(lot);
    if (keys.has(key) || !nonnegative(quantity) || !quantity) {
      throw new Error(`${name}: revisá las cantidades y los lotes de stock repetidos.`);
    }
    keys.add(key);
    total += quantity;
    return {...lot, quantity};
  });
  if (total && subtractWeight(stock, total) < 0) {
    throw new Error(`${name}: para bajar el saldo por debajo de los kilos con lote, ajustá el lote correspondiente.`);
  }
  return valid;
}

function validateLots(lots = [generalLot]) {
  if (!Array.isArray(lots)) throw new Error('El listado de lotes no es válido.');
  validateNames(lots.map(lot => lot?.name), 'Lotes');
  const ids = new Set();
  const validLots = lots.map(({id, name, number = '', date = ''}) => {
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) {
      throw new Error('El listado de lotes contiene referencias inválidas.');
    }
    ids.add(id);
    if (typeof number !== 'string' || number.length > 100) {
      throw new Error(`${name}. Ingresá un número de lote de hasta 100 caracteres.`);
    }
    if (!validLotDate(date)) throw new Error(`${name}. Ingresá una fecha válida.`);
    return {id, name, number: number.trim(), date};
  });
  const general = validLots.find(({id}) => id === generalLot.id);
  if (general?.name !== generalLot.name) throw new Error('El lote General es obligatorio.');
  return [general, ...validLots.filter(lot => lot.id !== generalLot.id)];
}

function migrateRecipes(products, origins) {
  return products.map(({recipe, ...product}) => {
    if (!Array.isArray(recipe) || recipe.length !== origins.length || !recipe.every(nonnegative) || !validTotal(recipe)) {
      throw new Error(`${product.name}: la receta debe sumar 100 %.`);
    }
    const components = origins.flatMap(({id}, index) => recipe[index] ? [{coffeeId: id, share: recipe[index]}] : []);
    const coffee = origins.find(origin => origin.name === product.name);
    if (components.length === 1 && components[0].coffeeId === coffee?.id && components[0].share === 1) {
      return {...product, coffeeId: coffee.id};
    }
    return {...product, components};
  });
}

export function availableId(items, minimum = 1) {
  const ids = new Set(items.map(({id}) => id));
  let id = minimum;
  while (ids.has(id)) id++;
  return id;
}

function uniqueProductName(name, suffix, occupied) {
  for (let index = 1; ; index++) {
    const ending = index === 1 ? suffix : `${suffix} (${index})`;
    const label = name.trim().slice(0, 100 - ending.length).trimEnd() + ending;
    if (occupied.has(nameKey(label))) continue;
    occupied.add(nameKey(label));
    return label;
  }
}

export function syncBulkProducts(ingredients, catalog, minimumId = 1) {
  const otherProducts = catalog.filter(({kind}) => kind !== 'bulk');
  const saved = new Map(catalog.filter(({kind}) => kind === 'bulk').map(product => [product.ingredientId, product]));
  const customNames = ingredients.map(({id}) => saved.get(id)).filter(product => product?.customName).map(({name}) => name);
  const occupied = new Set([...otherProducts.map(({name}) => name), ...customNames].filter(validName).map(nameKey));
  const reserved = [...catalog];
  const bulkProducts = ingredients.map(({id: ingredientId, name}) => {
    const previous = saved.get(ingredientId);
    const customName = previous?.customName ?? false;
    const product = {
      id: previous?.id ?? availableId(reserved, minimumId),
      kind: 'bulk',
      ingredientId,
      name: customName ? previous.name : uniqueProductName(name || 'Café sin nombre', ' Granel', occupied),
      customName,
      active: previous?.active ?? true,
    };
    reserved.push(product);
    return product;
  });
  return [...bulkProducts, ...otherProducts];
}

function initialOrderProducts(ingredients, previous = []) {
  if (!Array.isArray(previous)) throw new Error('El listado de cafés fraccionados no es válido.');
  const excluded = new Set(['perucaturra', 'salvadorbl', 'salvadorblavado']);
  const catalog = [];
  for (const {id, ingredientId, name, weight, bulk} of previous) {
    if (!bulk) {
      catalog.push({id, ingredientId, name, weight, kind: 'package'});
    } else if (!catalog.some(product => product.kind === 'bulk' && product.ingredientId === ingredientId)) {
      const ingredient = ingredients.find(ingredient => ingredient.id === ingredientId);
      if (ingredient) catalog.push({id, ingredientId, name, kind: 'bulk', active: true, customName: name !== `${ingredient.name} Granel`});
    }
  }
  const occupied = new Set(catalog.map(({name}) => nameKey(name)));
  for (const ingredient of ingredients) {
    const key = nameKey(ingredient.name).normalize('NFD').replace(/[^a-z0-9]/g, '');
    if (excluded.has(key)) continue;
    for (const [weight, suffix] of [[0.25, ' 250g'], [1, ' 1 kg'], [3, ' 3 kg']]) {
      if (catalog.some(product => product.kind === 'package' && product.ingredientId === ingredient.id && product.weight === weight)) continue;
      const name = uniqueProductName(ingredient.name, suffix, occupied);
      catalog.push({id: availableId(catalog), kind: 'package', ingredientId: ingredient.id, name, weight});
    }
  }
  for (const example of ['Azucar', 'Vasos']) {
    catalog.push({id: availableId(catalog), kind: 'other', name: uniqueProductName(example, '', occupied)});
  }
  return catalog;
}

function validateOrderProducts(entries, ingredients, ingredientIds) {
  if (!Array.isArray(entries)) throw new Error('El listado de productos no es válido.');
  const ids = new Set();
  const bulkIngredients = new Set();
  const catalog = entries.map(entry => {
    const {id, kind, ingredientId, name, weight, active, customName} = entry ?? {};
    if (!validId(id) || ids.has(id)) throw new Error('El listado de productos contiene referencias inválidas.');
    ids.add(id);
    if (kind === 'other') return {id, kind, name};
    if (kind === 'bulk') {
      if (!validId(ingredientId) || bulkIngredients.has(ingredientId) || typeof active !== 'boolean' || typeof customName !== 'boolean') {
        throw new Error('Revisá el listado de café granel.');
      }
      bulkIngredients.add(ingredientId);
      return {id, kind, ingredientId, name, active, customName};
    }
    if (kind !== 'package' || !ingredientIds.has(ingredientId)) throw new Error(`${name}: elegí un café o blend.`);
    if (!nonnegative(weight) || weight === 0) throw new Error(`${name}: ingresá un peso mayor que cero.`);
    return {id, kind, ingredientId, name, weight};
  });
  const products = syncBulkProducts(ingredients, catalog);
  validateNames(products.map(({name}) => name), 'Productos');
  return products;
}

export function validate(s) {
  if (!s || !Array.isArray(s.destinations) || !Array.isArray(s.products) || !Array.isArray(s.origins)) {
    throw new Error('El archivo no es un respaldo válido de esta app.');
  }
  if (s.origins.length > 100 || s.products.length > 500 || s.destinations.length > 100) {
    throw new Error('La cantidad de productos, cafés o destinos supera el máximo.');
  }
  const {sourceDate, destinations} = s;
  if (!destinations.every(validName)) throw new Error('Revisá los nombres de los pedidos.');
  validateNames(s.origins.map(o => o?.name), 'Cafés');
  validateNames(s.products.map(p => p?.name), 'Productos');
  const lots = validateLots(s.lots);
  const lotIds = new Set(lots.map(({id}) => id));
  const legacy = s.origins.length > 0 && s.origins.every(o => o.id === undefined);
  const coffeeById = new Map();
  const origins = s.origins.map(({id, name, loss, batch, lotId = generalLot.id}, index) => {
    const coffee = {id: legacy ? index + 1 : id, name, loss, batch, lotId};
    validateCoffee(coffee);
    if (!lotIds.has(lotId)) throw new Error(`${name}. Elegí un lote del listado.`);
    if (!Number.isSafeInteger(coffee.id) || coffee.id <= 0 || coffeeById.has(coffee.id)) {
      throw new Error('El listado de cafés contiene referencias inválidas.');
    }
    coffeeById.set(coffee.id, coffee);
    return coffee;
  });
  const directCoffees = new Set();
  const catalog = legacy ? migrateRecipes(s.products, origins) : s.products;
  const legacyProducts = catalog.every(p => p.id === undefined);
  const productIds = new Set();
  const products = catalog.map(({id, name, stock, stockLots = [], target, orders, coffeeId, components, lotId = generalLot.id}, index) => {
    if (legacyProducts) id = index + 1;
    if (!Number.isSafeInteger(id) || id <= 0 || productIds.has(id)) {
      throw new Error('El listado de productos contiene referencias inválidas.');
    }
    productIds.add(id);
    if (!Number.isFinite(stock) || !nonnegative(target) || !Array.isArray(orders) || orders.length !== destinations.length || !orders.every(nonnegative)) {
      throw new Error(`${name}: revisá stock y pedidos.`);
    }
    const datedLots = validateStockLots(stockLots, stock, name);
    const initial = normalizeInitialStock(stock, datedLots);
    const orderData = {id, name, stock: initial.stock, target, orders};
    if (initial.stockLots.length) orderData.stockLots = initial.stockLots;
    if (coffeeId !== undefined) {
      if (coffeeById.get(coffeeId)?.name !== name || directCoffees.has(coffeeId) || components !== undefined) {
        throw new Error(`${name}: revisá la referencia al café.`);
      }
      directCoffees.add(coffeeId);
      return {...orderData, coffeeId};
    }
    if (!lotIds.has(lotId)) throw new Error(`${name}. Elegí un lote del listado.`);
    const usedCoffees = new Set();
    if (!Array.isArray(components) || !components.length || components.length > origins.length) {
      throw new Error(`${name}: agregá cafés a la receta.`);
    }
    const recipe = components.map(component => {
      const {coffeeId, share} = component ?? {};
      if (!coffeeById.has(coffeeId) || usedCoffees.has(coffeeId)) {
        throw new Error(`${name}: elegí cafés distintos que estén en el listado.`);
      }
      if (!nonnegative(share) || share === 0) {
        throw new Error(`${name}: cada café de la receta debe tener un porcentaje mayor que cero.`);
      }
      usedCoffees.add(coffeeId);
      return {coffeeId, share};
    });
    if (!validTotal(recipe.map(component => component.share))) {
      throw new Error(`${name}: la receta debe sumar 100 %.`);
    }
    return {...orderData, components: recipe, lotId};
  });
  const orderProducts = validateOrderProducts(Object.hasOwn(s, 'orderProducts')
    ? s.orderProducts : initialOrderProducts(products, s.fractionatedProducts), products, productIds);
  const planning = {sourceDate, destinations, origins, products, lots, orderProducts};
  if (Object.hasOwn(s, 'roasterStockOrder')) {
    planning.roasterStockOrder = validateRoasterStockOrder(s.roasterStockOrder, planning);
  }
  return planning;
}

export function productLots(planning) {
  const lotsById = new Map(planning.lots.map(lot => [lot.id, lot]));
  const lotByCoffee = new Map(planning.origins.map(({id, lotId}) => [id, lotId]));
  return planning.products.map(product => ({
    product,
    lot: lotsById.get(product.lotId ?? lotByCoffee.get(product.coffeeId)),
  }));
}

function ordersFromGrid(planning) {
  return planning.destinations.map((name, index) => ({
    name,
    lines: planning.products.flatMap(({id, orders}) =>
      orders[index] ? [{productId: id, quantity: orders[index]}] : []
    ),
  }));
}

export function generateRoasterStockOrder({products, orderProducts}) {
  const bulk = new Map(orderProducts.filter(({kind}) => kind === 'bulk').map(product => [product.ingredientId, product]));
  const lines = products.filter(({target}) => target > 0).map(({id: ingredientId, target: quantity}) => {
    const {id: productId, name} = bulk.get(ingredientId);
    return {productId, kind: 'bulk', ingredientId, name, weight: 1, quantity};
  });
  return {enabled: true, lines};
}

export function roasterStockQuantities({products, roasterStockOrder}) {
  if (!roasterStockOrder) return new Map(products.map(({id, target}) => [id, target]));
  if (!roasterStockOrder.enabled) return new Map();
  return productQuantities(roasterStockOrder.lines.filter(({kind}) => kind !== 'other')
    .map(line => ({productId: line.ingredientId, quantity: orderLineWeight(line)})));
}

export function orderTitle({name, number, wholesale}) {
  const original = wholesale && `${wholesale.number} · ${wholesale.customer}`.slice(0, 100);
  const label = wholesale && name === original ? wholesale.customer : name;
  return number === undefined ? label : `#${number} · ${label}`;
}

export function suggestOrderPrint(planning, orders) {
  return ordersWithRoasterStock(planning, orders).map(({key, name, lines}) => ({
    name, ...(key && {orderKey: key}), lines: lines.map(({name, quantity, kind}) => ({name, quantity, unit: kind === 'bulk' ? 'kg' : 'un.'})),
  }));
}

export function validateOrderPrint(tickets) {
  if (!Array.isArray(tickets) || tickets.length > 101) throw new Error('La tanda admite hasta 101 pedidos.');
  return tickets.map(ticket => {
    const {name, lines, orderKey} = ticket ?? {};
    const error = 'Revisá los nombres, cantidades y unidades de los pedidos a imprimir.';
    if (typeof name !== 'string' || name.length > 100 || !Array.isArray(lines)) throw new Error(error);
    if (orderKey !== undefined && (typeof orderKey !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(orderKey))) throw new Error(error);
    return {name, ...(orderKey && {orderKey}), lines: lines.map(line => {
      const {name, quantity, kind} = line ?? {};
      // Los respaldos anteriores guardaban el tipo de producto en lugar de la unidad.
      const unit = Object.hasOwn(line ?? {}, 'unit') ? line.unit : kind === 'bulk' ? 'kg' :
        kind === 'package' || kind === 'other' ? 'un.' : undefined;
      if (typeof name !== 'string' || name.length > 100 || (quantity !== null && !nonnegative(quantity)) ||
        typeof unit !== 'string' || unit.length > 100) throw new Error(error);
      return {name, quantity, unit};
    })};
  });
}

export function availableOrderProducts(planning) {
  return planning.orderProducts.filter(({kind, active}) => kind !== 'bulk' || active);
}

export function wholesaleProductMatches({unit, weightKg}, product) {
  if (!product) return false;
  if (product.kind === 'bulk') return product.active && (!unit || unit === 'kg' || weightKg > 0);
  return product.kind === 'package' || (product.kind === 'other' && unit !== 'kg');
}

export function wholesaleLineQuantity(variant, product, quantity) {
  if (!wholesaleProductMatches(variant, product)) return null;
  if (product.kind === 'bulk') {
    const kg = quantity * (variant.unit === 'kg' ? 1 : variant.weightKg);
    return Number.isFinite(kg) && kg > 0 ? kg : null;
  }
  const units = variant.unit === 'kg' ? quantity / product.weight : quantity;
  const rounded = Math.round(units);
  return Number.isSafeInteger(rounded) && rounded > 0 && Math.abs(rounded - units) < 1e-9 ? rounded : null;
}

function validateWholesaleReference({source, orderId, number, date, customer, status, type, notes}) {
  if (![source, orderId, number, customer, status, type].every(value => validName(value) && singleLine(value)) ||
    !date || !validLotDate(date) || (notes !== undefined && (typeof notes !== 'string' || notes.length > 1000))) {
    throw new Error('Revisá la referencia del pedido mayorista.');
  }
  return {source, orderId, number, date, customer, status, type, ...(notes ? {notes} : {})};
}

export function validateOrders(orders, planning) {
  if (!Array.isArray(orders) || orders.length > 100) throw new Error('La lista admite hasta 100 pedidos.');
  if (!orders.every(order => validName(order?.name))) throw new Error('Revisá los nombres de los pedidos.');
  validateNames(orders.filter(order => order.key === undefined).map(order => order.name), 'Pedidos');
  const ingredientIds = new Set(planning.products.map(({id}) => id));
  const legacyProducts = new Map(syncBulkProducts(planning.products, []).map(product => [product.ingredientId, product]));
  const orderKeys = new Set();
  const identity = (key, keys) => {
    if (key === undefined) return {};
    if (typeof key !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(key) || key === 'reposicion' || keys.has(key)) {
      throw new Error('La referencia de un pedido o renglón no es válida.');
    }
    keys.add(key);
    return {key};
  };
  return orders.map(({name, number, lines, wholesale, key}) => {
    if (number !== undefined && !validId(number)) throw new Error('El número interno del pedido no es válido.');
    if (!Array.isArray(lines)) throw new Error(`${name}: revisá los renglones del pedido.`);
    const lineKeys = new Set();
    const orderIdentity = identity(key, orderKeys);
    let total = 0;
    const validLines = lines.map(line => {
      const {productId, quantity} = line ?? {};
      const product = Object.hasOwn(line ?? {}, 'kind') || Object.hasOwn(line ?? {}, 'ingredientId')
        ? line : legacyProducts.get(productId);
      const {kind = product?.bulk ? 'bulk' : 'package', ingredientId, name: productName, weight = kind === 'bulk' ? 1 : undefined} = product ?? {};
      if (!validId(productId) || !validName(productName) || !nonnegative(quantity) || quantity === 0 ||
        (kind !== 'bulk' && !Number.isSafeInteger(quantity))) {
        throw new Error(`${name}: revisá los productos y sus cantidades.`);
      }
      const lineIdentity = identity(line.key, lineKeys);
      if (kind === 'other') return {...lineIdentity, productId, kind, name: productName, quantity};
      if (!['bulk', 'package'].includes(kind) || !ingredientIds.has(ingredientId) || !nonnegative(weight) || weight === 0 || (kind === 'bulk' && weight !== 1)) {
        throw new Error(`${name}: revisá el café y el peso de ${productName}.`);
      }
      const saved = {...lineIdentity, productId, kind, ingredientId, name: productName, weight, quantity};
      const kg = orderLineWeight(saved);
      if (kg === 0) throw new Error(`${name}: revisá el peso de ${productName}.`);
      total += kg;
      return saved;
    });
    if (!Number.isFinite(total)) throw new Error(`${name}: la cantidad total supera el rango de cálculo.`);
    return {...orderIdentity, name, ...(number !== undefined && {number}), lines: validLines,
      ...(wholesale === undefined ? {} : {wholesale: validateWholesaleReference(wholesale ?? {})})};
  });
}

function validateRoasterStockOrder(order, planning) {
  if (typeof order?.enabled !== 'boolean') throw new Error('El estado de Stock tostador no es válido.');
  const [{lines}] = validateOrders([{name: roasterStockName, lines: order.lines}], planning);
  return {enabled: order.enabled, lines};
}

export function orderLineWeight({kind, weight = 1, quantity}) {
  return kind === 'other' ? 0 : weight * quantity;
}

function productQuantities(lines) {
  const quantities = new Map();
  for (const {productId, quantity} of lines) {
    quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
  }
  return quantities;
}

export function addCurrentStock(planning, lines) {
  const byProduct = new Map();
  for (const line of lines) {
    const group = byProduct.get(line.productId) ?? [];
    group.push(line);
    byProduct.set(line.productId, group);
  }
  return {
    ...planning,
    products: planning.products.map(product => {
      const changes = byProduct.get(product.id);
      if (!changes) return product;
      const {stockLots = [], ...data} = product;
      const initial = normalizeInitialStock(product.stock, stockLots);
      const lots = new Map(initial.stockLots.map(lot => [stockLotKey(lot), lot]));
      let stock = initial.stock;
      for (const {quantity, date, number} of changes) {
        const kg = roundStockUp(quantity);
        stock = addStockWeight(stock, kg);
        if (!date && !number) continue;
        const lot = datedStockLot(date, number);
        const key = stockLotKey(lot);
        const next = addStockWeight(lots.get(key)?.quantity ?? 0, kg);
        if (next < 0) throw new Error(`${product.name}: el lote ${lot.number} no tiene esos kilos disponibles.`);
        if (next) lots.set(key, {...lot, quantity: next});
        else lots.delete(key);
      }
      const next = validateStockLots([...lots.values()], stock, product.name);
      return {...data, stock, ...(next.length && {stockLots: next})};
    }),
  };
}

export function replaceCurrentStock(planning, lines) {
  const products = planning.products.map(({stockLots, ...product}) => ({...product, stock: 0}));
  return addCurrentStock({...planning, products}, lines);
}

export function undatedCurrentStock({stock, stockLots = []}) {
  return addStockWeight(stock, -stockLots.reduce((sum, lot) => addStockWeight(sum, lot.quantity), 0));
}

export function editCurrentStockEntry(planning, productId, previous, entry, adjustment = 0) {
  const product = planning.products.find(({id}) => id === productId);
  const lots = product.stockLots ?? [];
  const oldLot = previous?.date ? lots.find(lot => stockLotKey(lot) === stockLotKey(previous)) : undefined;
  if (previous?.date && !oldLot) throw new Error('El lote de stock ya cambió.');
  const dated = !previous || previous.date || entry.date || entry.number;
  const nextLot = dated ? datedStockLot(entry.date, entry.number) : {date: '', number: ''};
  const quantity = addStockWeight(roundStockUp(entry.quantity), roundStockUp(adjustment));
  if (dated && quantity < 0) throw new Error('El saldo de un lote debe ser de 0 kg o más.');
  if (!previous && !quantity) throw new Error('Ingresá un peso mayor a 0 kg para agregar el lote.');
  if (dated && quantity && lots.some(lot => lot !== oldLot && stockLotKey(lot) === stockLotKey(nextLot))) {
    throw new Error('Ya hay una fila para esa fecha y lote. Ajustá los kilos en esa fila.');
  }
  const before = oldLot?.quantity ?? (previous ? undatedCurrentStock(product) : 0);
  if (previous && stockLotKey(previous) === stockLotKey(nextLot)) {
    return addCurrentStock(planning, [{productId, ...nextLot, quantity: addStockWeight(quantity, -before)}]);
  }
  return addCurrentStock(planning, [
    ...(before ? [{productId, ...previous, quantity: -before}] : []),
    {productId, ...nextLot, quantity},
  ]);
}

export function rebuildOrderGrid(planning, orders) {
  const columns = orders.map(({lines}) => productQuantities(lines.filter(({kind}) => kind !== 'other').map(line => ({
    productId: line.ingredientId ?? line.productId,
    quantity: orderLineWeight(line),
  }))));
  return {
    ...planning,
    destinations: orders.map(({name}) => name),
    products: planning.products.map(product => ({
      ...product,
      orders: columns.map(column => column.get(product.id) ?? 0),
    })),
  };
}

function ordersWithRoasterStock(planning, orders) {
  const {enabled, lines} = planning.roasterStockOrder ?? generateRoasterStockOrder(planning);
  // El pedido de reposición tiene su propia identidad, aunque un cliente use el mismo nombre.
  return enabled && lines.length ? [{name: roasterStockName, key: null, lines}, ...orders] : orders;
}

export function portioningOrders(planning, orders) {
  const list = ordersWithRoasterStock(planning, orders);
  const {products} = rebuildOrderGrid(planning, list);
  return list.map((order, index) => ({
    name: orderTitle(order), key: order.key === undefined ? order.name : order.key,
    lines: products.flatMap(({id, name, orders: weights}) =>
      weights[index] > 0 ? [{id, name, quantity: weights[index]}] : []
    ),
  }));
}

export function portioningProductionLot(source, blend, day) {
  const batches = blend?.rows.filter(({weight}) => weight > 0) ?? [];
  if (batches.length === 1) return batches[0];
  return batches.length ? {} : {...source, date: source.date || day};
}

export function portioningPrintTickets(planning, {tickets, blends}, day) {
  const productionLots = new Map(productLots(planning).map(({product, lot}) => [product.id, lot]));
  const byBlend = new Map(blends.map(blend => [blend.id, blend]));
  return tickets.filter(({lines}) => lines.length).map(({key, name, lines}) => ({
    key, name, date: day,
    lines: lines.map(({id, name, lots, undated, left}) => {
      const remaining = stockPortionWeight(Array.from(left, ([unit, quantity]) => ({unit, quantity})));
      const pending = portioningProductionLot(productionLots.get(id), byBlend.get(id), day);
      const rows = new Map();
      function add({date = '', number = ''}, weight) {
        if (!weight) return;
        const lot = {date, number};
        const key = stockLotKey(lot);
        rows.set(key, {...lot, weight: (rows.get(key)?.weight ?? 0) + weight});
      }
      for (const lot of lots) add(lot, stockPortionWeight(lot.portions));
      add({}, undated);
      add(pending, remaining);
      return {name, lots: [...rows.values()]};
    }),
  }));
}

export function stockPortionWeight(portions) {
  return portions.reduce((sum, {unit, quantity}) => sum + (unit || 1) * quantity, 0);
}

const orderStockKey = (order, productId) => JSON.stringify([order, productId]);

export function renamePortioningStockLot(settings, productId, previous, replacement) {
  const key = stockLotKey(previous);
  const renamed = stockLotKey(replacement);
  return {...settings, overrides: settings.overrides.map(entry => {
    if (entry.productId !== productId || !entry.lots.some(lot => stockLotKey(lot) === key)) return entry;
    const units = new Map();
    const lots = entry.lots.filter(lot => {
      const candidate = stockLotKey(lot);
      if (candidate !== key && candidate !== renamed) return true;
      for (const {unit, quantity} of lot.portions) units.set(unit, (units.get(unit) ?? 0) + quantity);
      return false;
    });
    return {...entry, lots: [...lots, {...replacement, portions: Array.from(units, ([unit, quantity]) => ({unit, quantity}))}]};
  })};
}

function portioningStockDemand(planning, orders) {
  return ordersWithRoasterStock(planning, orders).map(order => {
    const {name, key = name, lines} = order;
    const demand = new Map();
    for (const line of lines) {
      if (line.kind === 'other') continue;
      const id = line.ingredientId ?? line.productId;
      const unit = line.kind === 'package' ? line.weight : 0;
      const portions = demand.get(id) ?? new Map();
      portions.set(unit, (portions.get(unit) ?? 0) + line.quantity);
      demand.set(id, portions);
    }
    return {name: orderTitle(order), key, demand};
  });
}

function portioningStockBasis(product, demands) {
  return JSON.stringify([
    (product.stockLots ?? []).map(({date, number, quantity}) => [date, number, quantity]),
    demands.flatMap(({key, demand}) => {
      const portions = demand.get(product.id);
      return portions ? [[key, [...portions].sort(([a], [b]) => b - a)]] : [];
    }),
  ]);
}

function validatePortioningAllocations(overrides, items, error) {
  if (!Array.isArray(overrides)) throw new Error(error);
  const valid = new Map();
  for (const {order, productId, lots} of overrides) {
    const key = orderStockKey(order, productId);
    if (!items.has(key)) continue;
    if (!Array.isArray(lots)) throw new Error(error);
    const entries = new Map();
    for (const {date, number, portions} of lots) {
      const lot = datedStockLot(date, number);
      if (!Array.isArray(portions)) throw new Error(error);
      const units = new Set();
      const validPortions = portions.map(({unit, quantity}) => {
        if (!nonnegative(unit) || !nonnegative(quantity) || !quantity || units.has(unit) ||
            (unit && !Number.isSafeInteger(quantity))) throw new Error(error);
        units.add(unit);
        return {unit, quantity};
      });
      entries.set(stockLotKey(lot), {...lot, portions: validPortions});
    }
    valid.set(key, {order, productId, lots: [...entries.values()]});
  }
  return [...valid.values()];
}

export function validatePortioningStock(data = {}, orders, planning) {
  const error = 'Las asignaciones de stock del respaldo no son válidas.';
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(error);
  const {automatic = true, overrides = [], retained} = data;
  if (typeof automatic !== 'boolean' || (retained !== undefined && !Array.isArray(retained))) throw new Error(error);
  const products = new Map(planning.products.map(product => [product.id, product]));
  const demands = portioningStockDemand(planning, orders);
  const items = new Set(demands.flatMap(({key, demand}) => [...demand.keys()].filter(id => products.has(id))
    .map(id => orderStockKey(key, id))));
  const valid = {automatic, overrides: validatePortioningAllocations(overrides, items, error)};
  if (data.version !== 1) return {version: 2, automatic: false, overrides: valid.overrides};
  valid.version = 1;
  if (retained === undefined) return valid;
  const groups = new Map();
  for (const {productId, basis, allocations} of retained) {
    const product = products.get(productId);
    if (!product || basis !== portioningStockBasis(product, demands)) continue;
    const validAllocations = validatePortioningAllocations(allocations, items, error).filter(entry => entry.productId === productId);
    groups.set(productId, {productId, basis, allocations: validAllocations});
  }
  return {...valid, retained: [...groups.values()]};
}

function takeStockPortions(left, available, requested) {
  const portions = [];
  for (const {unit, quantity} of requested) {
    const need = Math.min(quantity, left.get(unit) ?? 0);
    if (!need || !available) continue;
    const ratio = unit ? available / unit : 0;
    const whole = Math.floor(ratio + ratio * Number.EPSILON * 4);
    const count = Math.min(need, unit ? whole : available);
    if (!count) continue;
    portions.push({unit, quantity: count});
    left.set(unit, subtractWeight(left.get(unit), count));
    available = Math.max(0, subtractWeight(available, (unit || 1) * count));
  }
  return portions;
}

export function portioningStockFromLot(line, {date, number, available}) {
  const portions = takeStockPortions(new Map(line.left), available, line.demand);
  return portions.length ? {date, number, portions} : null;
}

function retainPortioningStock(productId, basis, tickets, overrides) {
  const manual = new Set(overrides.filter(entry => entry.productId === productId).map(({order}) => order));
  const allocations = tickets.flatMap(({key, lines}) => {
    if (manual.has(key)) return [];
    const line = lines.find(({id}) => id === productId);
    return line ? [{order: key, productId, lots: line.lots}] : [];
  });
  return {productId, basis, allocations};
}

export function updatePortioningStock(settings, allocation, order, productId, lots) {
  const overrides = [...settings.overrides.filter(entry => entry.order !== order || entry.productId !== productId),
    {order, productId, lots}];
  if (settings.version === 2) return {...settings, overrides: overrides.filter(entry => entry.lots.length)};
  const retained = allocation.retained.filter(group => group.productId !== productId);
  if (settings.automatic) {
    retained.push(retainPortioningStock(productId, allocation.basis(productId), allocation.tickets, overrides));
  }
  return {...settings, overrides, retained};
}

export function retainPortioningOrderStock(settings, allocation, productId) {
  const retained = allocation.retained.filter(group => group.productId !== productId);
  if (settings.automatic) {
    retained.push(retainPortioningStock(productId, allocation.basis(productId), allocation.tickets, settings.overrides));
  }
  return {...settings, retained};
}

function portioningInventory(planning, day) {
  return new Map(planning.products.map(product => [
    product.id,
    (product.stockLots ?? []).filter(({date}) => date <= day).map(lot => ({
      ...lot, available: lot.quantity,
    })).sort((a, b) => a.date.localeCompare(b.date)),
  ]));
}

function assignPortioningStock(line, lot, requested, limit = lot.available) {
  const portions = takeStockPortions(line.left, Math.min(lot.available, limit), requested);
  if (!portions.length) return 0;
  const used = stockPortionWeight(portions);
  lot.available = Math.max(0, subtractWeight(lot.available, used));
  const existing = line.lots.find(entry => stockLotKey(entry) === stockLotKey(lot));
  if (existing) {
    const units = new Map(existing.portions.map(({unit, quantity}) => [unit, quantity]));
    for (const {unit, quantity} of portions) units.set(unit, (units.get(unit) ?? 0) + quantity);
    existing.portions = Array.from(units, ([unit, quantity]) => ({unit, quantity}));
  } else {
    line.lots.push({date: lot.date, number: lot.number, portions});
  }
  return used;
}

function fillPortioningOrders(requests, lots, limit = Infinity) {
  requests.sort((a, b) => Number(a.key === null) - Number(b.key === null) || b.line.total - a.line.total);
  for (const {line} of requests) {
    for (const lot of lots) {
      if (lot.available && limit > 0) limit = subtractWeight(limit, assignPortioningStock(line, lot, line.demand, limit));
    }
  }
}

export function allocatePortioningStock(planning, orders, settings, day, inventory = portioningInventory(planning, day)) {
  const ingredients = productLots(planning);
  const products = new Map(planning.products.map(product => [product.id, product]));
  const demands = portioningStockDemand(planning, orders);
  const basis = productId => portioningStockBasis(products.get(productId), demands);
  let retained = settings.retained?.filter(group => products.has(group.productId) && group.basis === basis(group.productId));
  if (!retained) {
    retained = [];
    if (settings.automatic && settings.overrides.length) {
      // Un ajuste anterior a las reservas guardadas no debe reasignar lo que liberó.
      const baseline = allocatePortioningStock(planning, orders, {automatic: true, overrides: [], retained: []}, day, inventory);
      const edited = new Set(settings.overrides.map(({productId}) => productId).filter(id => products.has(id)));
      retained = [...edited].map(id => retainPortioningStock(id, basis(id), baseline.tickets, settings.overrides));
    }
  }
  const stock = new Map(Array.from(inventory, ([id, lots]) => [id, lots.map(lot => ({...lot}))]));
  const byProduct = new Map(ingredients.map(({product}) => [product.id, []]));
  const overrides = new Map(settings.overrides.map(entry => [orderStockKey(entry.order, entry.productId), entry.lots]));
  const reserved = new Map(retained.flatMap(({allocations}) => allocations.map(entry => [orderStockKey(entry.order, entry.productId), entry.lots])));
  const tickets = demands.map(({name, key, demand}) => {
    return {name, key, lines: ingredients.flatMap(({product, lot}) => {
      const {id} = product;
      if (!demand.has(id)) return [];
      const left = new Map(demand.get(id));
      const total = stockPortionWeight(Array.from(left, ([unit, quantity]) => ({unit, quantity})));
      // El saldo sin lote puede quedar en el tostador sin asignarse a un pedido de cliente.
      const bulk = left.get(0) ?? 0;
      const undated = key === null && settings.version !== 2 ? Math.min(bulk, Math.max(0, undatedCurrentStock(product))) : 0;
      if (undated) left.set(0, subtractWeight(bulk, undated));
      const portions = Array.from(left, ([unit, quantity]) => ({unit, quantity}))
        .filter(({quantity}) => quantity > 0).sort((a, b) => b.unit - a.unit);
      const line = {id, name: product.name, total, undated, demand: portions, left, number: lot.number, lots: []};
      const stockKey = orderStockKey(key, id);
      byProduct.get(id).push({line, key, fixed: overrides.get(stockKey), held: reserved.get(stockKey)});
      return [line];
    })};
  });

  for (const [id, requests] of byProduct) {
    const lots = stock.get(id);
    if (!lots.length) continue;
    const byLot = new Map(lots.map(lot => [stockLotKey(lot), lot]));
    for (const {line, fixed} of requests) {
      for (const entry of fixed ?? []) {
        const lot = byLot.get(stockLotKey(entry));
        if (lot) assignPortioningStock(line, lot, entry.portions);
      }
    }
    if (settings.automatic) {
      for (const {line, fixed, held} of requests) {
        if (fixed) continue;
        for (const entry of held ?? []) {
          const lot = byLot.get(stockLotKey(entry));
          if (lot) assignPortioningStock(line, lot, entry.portions);
        }
      }
      fillPortioningOrders(requests.filter(({fixed, held}) => !fixed && !held), lots);
    }
  }
  return {tickets, stock, retained, basis};
}

export function portioningBlendTotals(planning, orders) {
  return productLots(rebuildOrderGrid(planning, ordersWithRoasterStock(planning, orders))).flatMap(({product, lot}) => {
    if (!product.components) return [];
    const {id, name, orders: weights} = product;
    return [{id, name, lot, total: weights.reduce((sum, weight) => sum + weight, 0)}];
  });
}

export function portioningBlendRemainder(total, lots) {
  const assigned = lots.reduce((sum, {weight}) => sum + weight, 0);
  const remainder = total - assigned;
  const tolerance = Math.min(total, assigned) * Number.EPSILON * 4;
  return Math.abs(remainder) <= tolerance ? 0 : remainder;
}

export function validateBlendComponentStock(entries = [], planning) {
  if (!Array.isArray(entries)) throw new Error('Las asignaciones de componentes del blend no son válidas.');
  const ingredients = new Map(planning.products.filter(({coffeeId}) => coffeeId !== undefined).map(({id, coffeeId}) => [id, coffeeId]));
  const recipes = new Map(planning.products.filter(({components}) => components).map(({id, components}) => [
    id, new Set(components.map(({coffeeId}) => coffeeId)),
  ]));
  return entries.filter(({blendId, productId}) => recipes.get(blendId)?.has(ingredients.get(productId))).map(entry => {
    const {blendId, productId, lots, basis} = entry;
    if (!Array.isArray(lots)) throw new Error('Los lotes del componente no son válidos.');
    const validLots = lots.map(({batch, date, number, quantity}) => {
      if (!['day', 'stock'].includes(batch) && !/^manual:\d+$/.test(batch)) throw new Error('La tanda de blend no es válida.');
      if (!nonnegative(quantity) || !quantity) throw new Error('Los kilos de un componente deben ser mayores a cero.');
      return {batch, ...datedStockLot(date, number), quantity};
    });
    return {blendId, productId, lots: validLots, ...(typeof basis === 'string' && {basis})};
  });
}

function consumeBlendStock(lots, maximum, selected) {
  const assigned = [];
  for (const lot of lots) {
    const quantity = Math.min(maximum, lot.available, selected ?? lot.available);
    if (quantity <= 0) continue;
    assigned.push({date: lot.date, number: lot.number, quantity});
    maximum = Math.max(0, subtractWeight(maximum, quantity));
    lot.available = Math.max(0, subtractWeight(lot.available, quantity));
  }
  return assigned;
}

const totalBlendStock = lots => lots.reduce((sum, {quantity}) => sum + quantity, 0);

function combineBlendStock(lots) {
  const combined = new Map();
  for (const lot of lots) {
    const key = JSON.stringify([lot.batch, lot.date, lot.number]);
    combined.set(key, {...lot, quantity: (combined.get(key)?.quantity ?? 0) + lot.quantity});
  }
  return [...combined.values()];
}

export function renameBlendComponentStockLot(entries, productId, previous, replacement) {
  return entries.map(entry => entry.productId !== productId ? entry : {...entry, lots: combineBlendStock(entry.lots.map(lot =>
    stockLotKey(lot) === stockLotKey(previous) ? {...lot, ...replacement} : lot
  ))});
}

function splitBlendStock(lots, limit) {
  const used = [];
  const extra = [];
  for (const lot of lots) {
    const quantity = Math.min(limit, lot.quantity);
    const leftover = Math.max(0, subtractWeight(lot.quantity, quantity));
    if (quantity) used.push({...lot, quantity});
    if (leftover) extra.push({...lot, quantity: leftover});
    limit = Math.max(0, subtractWeight(limit, quantity));
  }
  return {used, extra};
}

function blendPreparation(planning, orders, blendLots, tickets) {
  const ingredients = productLots(planning);
  const recipeCoffees = new Map(ingredients.filter(({product}) => product.coffeeId !== undefined)
    .map(entry => [entry.product.coffeeId, entry]));
  for (const coffee of planning.origins) {
    if (!recipeCoffees.has(coffee.id)) {
      recipeCoffees.set(coffee.id, {product: {id: -coffee.id, name: coffee.name}, lot: planning.lots.find(lot => lot.id === coffee.lotId)});
    }
  }
  const blends = portioningBlendTotals(planning, orders);
  const prepared = new Map();
  const blendIds = new Set(blends.map(({id}) => id));
  for (const {lines} of tickets) {
    for (const {id, undated, lots} of lines) {
      if (blendIds.has(id)) {
        const assigned = lots.reduce((sum, lot) => sum + stockPortionWeight(lot.portions), undated);
        prepared.set(id, (prepared.get(id) ?? 0) + assigned);
      }
    }
  }
  const recipes = new Map(planning.products.filter(({components}) => components).map(({id, components}) => [id, components]));
  return blends.flatMap(blend => {
    const {id} = blend;
    const manual = (blendLots[id]?.lots ?? []).map((lot, index) => ({...lot, key: `manual:${index}`, index}));
    const total = Math.max(0, subtractWeight(blend.total, prepared.get(id) ?? 0));
    const remainder = portioningBlendRemainder(total, manual);
    if (!total && !manual.length) return [];
    const components = recipes.get(id).filter(({share}) => share > 0).map(({coffeeId, share}) => {
      const {product, lot} = recipeCoffees.get(coffeeId);
      return {id: product.id, name: product.name, number: lot.number, share, pools: new Map()};
    });
    return [{...blend, total, remainder, manual, components}];
  });
}

function allocateLegacyFraccionado(planning, orders, settings, blendLots, componentStock, day) {
  const inventory = portioningInventory(planning, day);
  const initial = allocatePortioningStock(planning, orders, settings, day, inventory);
  const work = blendPreparation(planning, orders, blendLots, initial.tickets);

  function basis(id) {
    const product = planning.products.find(product => product.id === id);
    return JSON.stringify([
      (product?.stockLots ?? []).map(({date, number, quantity}) => [date, number, quantity]),
      work.flatMap(({id: blendId, remainder, manual, components}) => {
        const component = components.find(component => component.id === id);
        return component ? [[blendId, remainder, manual.map(({weight}) => weight), component.share]] : [];
      }),
    ]);
  }

  const edits = new Map(componentStock.filter(entry => entry.basis === undefined || entry.basis === basis(entry.productId))
    .map(entry => [JSON.stringify([entry.blendId, entry.productId]), entry]));
  for (const blend of work) {
    for (const component of blend.components) {
      const edit = edits.get(JSON.stringify([blend.id, component.id]));
      if (!edit) continue;
      const lots = inventory.get(component.id) ?? [];
      const mainLimit = Math.max(0, blend.remainder) * component.share;
      let remaining = mainLimit;
      for (const {batch, quantity, ...ref} of edit.lots) {
        const isMain = batch === 'day' || batch === 'stock';
        const maximum = isMain ? remaining : (blend.manual.find(row => row.key === batch)?.weight ?? 0) * component.share;
        const already = component.pools.get(batch) ?? [];
        const ask = isMain ? maximum : Math.max(0, subtractWeight(maximum, totalBlendStock(already)));
        const assigned = consumeBlendStock(lots.filter(lot => stockLotKey(lot) === stockLotKey(ref)), ask, quantity);
        component.pools.set(batch, [...already, ...assigned]);
        if (isMain) remaining = Math.max(0, subtractWeight(remaining, totalBlendStock(assigned)));
      }
    }
  }
  for (const blend of work) {
    for (const component of blend.components) {
      if (edits.has(JSON.stringify([blend.id, component.id]))) continue;
      const maximum = Math.max(0, blend.remainder) * component.share;
      component.pools.set('stock', consumeBlendStock(inventory.get(component.id) ?? [], maximum));
    }
  }

  const batches = work.map(blend => {
    const remainder = Math.max(0, blend.remainder);
    const stockWeight = Math.min(remainder, ...blend.components.map(({share, pools}) => totalBlendStock(pools.get('stock') ?? []) / share));
    const currentWeight = Math.max(0, subtractWeight(remainder, stockWeight));
    const lotRows = [
      {key: 'day', weight: currentWeight, date: blend.lot.date || day, number: blend.lot.number},
      {key: 'stock', weight: stockWeight, date: '', number: '', ...blendLots[blend.id]?.stock},
      ...blend.manual.toSorted((a, b) => a.date.localeCompare(b.date)),
    ];
    const split = new Map(blend.components.map(({id, share, pools}) => [id, splitBlendStock(pools.get('stock') ?? [], stockWeight * share)]));
    const hasStock = blend.components.some(({id, pools}) =>
      inventory.get(id)?.length || pools.get('day')?.length || pools.get('stock')?.length
    );
    return {...blend, rows: lotRows.filter(({key}) => key !== 'stock' || hasStock).map(row => {
      const components = blend.components.map(({id, name, number, share, pools}) => {
        const {used, extra} = split.get(id);
        const assigned = row.key === 'stock' ? used : combineBlendStock([...(pools.get(row.key) ?? []), ...(row.key === 'day' ? extra : [])]);
        const total = row.weight * share;
        const mainStock = totalBlendStock(pools.get('day') ?? []) + totalBlendStock(pools.get('stock') ?? []);
        const today = Math.max(0, subtractWeight(total, totalBlendStock(assigned)));
        const room = row.key === 'stock' ? Math.max(0, subtractWeight(remainder * share, mainStock)) : today;
        return {id, name, number, total, today, room, assigned};
      });
      const older = components.reduce((sum, {assigned}) => sum + totalBlendStock(assigned.filter(({date}) => date !== day)), 0);
      const limit = row.weight * blendOtherDatesLimit;
      return {...row, components, warning: row.key === 'day' && subtractWeight(older, limit) > 0 ? older / row.weight : 0};
    })};
  });
  return {...allocatePortioningStock(planning, orders, settings, day, inventory), blends: batches, blendBasis: basis,
    componentStock: [...edits.values()], legacy: true};
}

const blendOtherDatesLimit = .15;

function olderBlendStock(component, day) {
  return totalBlendStock(component.assigned.filter(({date}) => date !== day));
}

export function blendStockAddition(row, component, lot, day) {
  if (lot.date === day) return Math.min(component.room, lot.available);
  const quota = Math.max(0, subtractWeight(component.total * blendOtherDatesLimit, olderBlendStock(component, day)));
  const older = row.components.reduce((total, entry) => total + olderBlendStock(entry, day), 0);
  const margin = Math.max(0, subtractWeight(row.weight * blendOtherDatesLimit, older));
  return Math.min(component.room, lot.available, quota || margin || component.room);
}

function allocateBlendComponent(component, lots, maximum, selected) {
  const added = consumeBlendStock(lots, Math.min(component.room, maximum), selected);
  if (!added.length) return 0;
  component.assigned = combineBlendStock([...component.assigned, ...added]);
  component.today = Math.max(0, subtractWeight(component.total, totalBlendStock(component.assigned)));
  component.room = component.today;
  return totalBlendStock(added);
}

function fillBlendFromStock(row, stock, day) {
  let margin = Math.max(0, subtractWeight(row.weight * blendOtherDatesLimit,
    row.components.reduce((sum, component) => sum + olderBlendStock(component, day), 0)));
  for (const component of row.components) {
    const quota = Math.max(0, subtractWeight(component.total * blendOtherDatesLimit, olderBlendStock(component, day)));
    const older = (stock.get(component.id) ?? []).filter(({date}) => date !== day);
    const added = allocateBlendComponent(component, older, Math.min(quota, margin));
    margin = Math.max(0, subtractWeight(margin, added));
  }
  for (const component of row.components) {
    const lots = stock.get(component.id) ?? [];
    const added = allocateBlendComponent(component, lots.filter(({date}) => date !== day), margin);
    margin = Math.max(0, subtractWeight(margin, added));
    allocateBlendComponent(component, lots.filter(({date}) => date === day), component.room);
  }
}

function portioningStockSummary(planning, allocation) {
  const required = new Map();
  const assignedKg = new Map();
  function count(id, total, assigned) {
    required.set(id, (required.get(id) ?? 0) + total);
    assignedKg.set(id, (assignedKg.get(id) ?? 0) + assigned);
  }
  for (const {lines} of allocation.tickets) {
    for (const {id, total, undated, lots} of lines) {
      count(id, total, lots.reduce((sum, lot) => sum + stockPortionWeight(lot.portions), undated));
    }
  }
  for (const {rows} of allocation.blends) {
    for (const {components} of rows) {
      for (const {id, total, assigned} of components) count(id, total, totalBlendStock(assigned));
    }
  }
  const stockSummary = planning.products.flatMap(product => {
    const {id, name} = product;
    const undatedUsed = allocation.tickets.reduce((sum, ticket) => sum + (ticket.lines.find(line => line.id === id)?.undated ?? 0), 0);
    const undated = Math.max(0, subtractWeight(undatedCurrentStock(product), undatedUsed));
    const lots = allocation.stock.get(id).filter(({available}) => available > 0);
    const free = lots.reduce((sum, {available}) => sum + available, undated);
    const pending = Math.max(0, subtractWeight(required.get(id) ?? 0, assignedKg.get(id) ?? 0));
    return free ? [{id, name, lots, undated, pending, assignable: Math.min(free, pending)}] : [];
  });
  return {...allocation, assignedKg, stockSummary};
}

export function allocateFraccionado(planning, orders, settings, blendLots, componentStock, day, fill = false) {
  if (settings.version === 1 && !fill) {
    return portioningStockSummary(planning, allocateLegacyFraccionado(planning, orders, settings, blendLots, componentStock, day));
  }
  const {tickets, stock} = allocatePortioningStock(planning, orders, {...settings, version: 2, automatic: false, retained: []}, day);
  const requests = new Map(planning.products.map(({id}) => [id, []]));
  for (const {key, lines} of tickets) {
    for (const line of lines) requests.get(line.id).push({key, line});
  }
  if (fill) {
    for (const {id, components} of planning.products) {
      if (!components) continue;
      const orders = requests.get(id);
      const pending = orders.reduce((sum, {line}) => sum + stockPortionWeight(Array.from(line.left, ([unit, quantity]) => ({unit, quantity}))), 0);
      const limit = portioningBlendRemainder(pending, blendLots[id]?.lots ?? []);
      fillPortioningOrders(orders, stock.get(id), limit);
    }
  }
  const work = blendPreparation(planning, orders, blendLots, tickets);
  const edits = new Map(componentStock.map(entry => [JSON.stringify([entry.blendId, entry.productId]), entry.lots]));
  const blends = work.map(({manual, components: recipe, ...blend}) => {
    const rows = [
      {key: 'day', weight: Math.max(0, blend.remainder), date: blend.lot.date || day, number: blend.lot.number},
      ...manual.toSorted((a, b) => a.date.localeCompare(b.date)),
    ].map(row => ({...row, components: recipe.map(({id, name, number, share}) => {
      const total = row.weight * share;
      const component = {id, name, number, total, today: total, room: total, assigned: []};
      const lots = stock.get(id) ?? [];
      for (const ref of edits.get(JSON.stringify([blend.id, id])) ?? []) {
        if (ref.batch !== row.key && !(ref.batch === 'stock' && row.key === 'day')) continue;
        allocateBlendComponent(component, lots.filter(lot => stockLotKey(lot) === stockLotKey(ref)), component.room, ref.quantity);
      }
      return component;
    })}));
    return {...blend, rows};
  });
  for (const blend of blends) {
    if (fill) fillBlendFromStock(blend.rows[0], stock, day);
    for (const row of blend.rows) {
      const older = row.components.reduce((sum, component) => sum + olderBlendStock(component, day), 0);
      row.warning = subtractWeight(older, row.weight * blendOtherDatesLimit) > 0 ? older / row.weight : 0;
    }
  }
  if (fill) {
    for (const {id, components} of planning.products) {
      if (!components) fillPortioningOrders(requests.get(id), stock.get(id));
    }
  }
  return portioningStockSummary(planning, {tickets, stock, blends});
}

export function confirmPortioningStock({tickets, blends}) {
  const overrides = tickets.flatMap(({key: order, lines}) => lines.filter(({lots}) => lots.length)
    .map(({id: productId, lots}) => ({order, productId, lots})));
  return {portioningStock: {version: 2, automatic: false, overrides},
    blendComponentStock: blends.flatMap(blend => saveBlendAllocations(blend, blend.rows))};
}

export function saveBlendAllocations(blend, rows) {
  const byProduct = new Map();
  for (const {key, components} of rows) {
    for (const {id, assigned} of components) {
      if (!assigned.length) continue;
      const lots = byProduct.get(id) ?? [];
      lots.push(...assigned.map(lot => ({...lot, batch: key})));
      byProduct.set(id, lots);
    }
  }
  return Array.from(byProduct, ([productId, lots]) => ({blendId: blend.id, productId, lots}));
}

export function updateBlendComponentStock(allocation, blendId, batch, productId, lots) {
  const affected = allocation.blends.filter(blend => blend.components.some(component => component.id === productId));
  const ids = new Set(affected.map(({id}) => id));
  const rest = allocation.componentStock.filter(entry => entry.productId !== productId || !ids.has(entry.blendId));
  for (const blend of affected) {
    const selected = blend.rows.flatMap(row => (blend.id === blendId && row.key === batch ? lots
      : row.components.find(component => component.id === productId).assigned).map(lot => ({batch: row.key, ...lot})));
    const previous = allocation.componentStock.find(entry => entry.blendId === blend.id && entry.productId === productId);
    const held = blend.id !== blendId && (!previous || previous.basis !== undefined);
    rest.push({blendId: blend.id, productId, lots: combineBlendStock(selected), ...(held && {basis: allocation.blendBasis(productId)})});
  }
  return rest;
}

export function validatePortioningBlends(data = {}, {products}) {
  const error = 'El desglose de blends del respaldo no es válido.';
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(error);
  return Object.fromEntries(products.flatMap(({id, components}) => {
    if (!components || !Object.hasOwn(data, id)) return [];
    const {current = {}, stock = {}, lots} = data[id] ?? {};
    if (!Array.isArray(lots) || !current || typeof current !== 'object' || Array.isArray(current)) throw new Error(error);
    const {date, number} = current;
    if ((date !== undefined && (!date || !validLotDate(date))) ||
      (number !== undefined && (!singleLine(number) || number.length > 100))) throw new Error(error);
    const validCurrent = {};
    if (date !== undefined) validCurrent.date = date;
    if (number !== undefined) validCurrent.number = number.trim();
    const {date: stockDate = '', number: stockNumber = ''} = stock ?? {};
    if (!validLotDate(stockDate) || !singleLine(stockNumber) || stockNumber.length > 100) throw new Error(error);
    const validStock = {date: stockDate, number: stockNumber.trim()};
    const validLots = lots.map(lot => {
      const {date, number, weight} = lot ?? {};
      if (!date || !validLotDate(date) || !validName(number) || !singleLine(number) ||
        !nonnegative(weight) || weight === 0) throw new Error(error);
      return {date, number: number.trim(), weight};
    });
    const hasStockLabel = validStock.date || validStock.number;
    if (!validLots.length && date === undefined && number === undefined && !hasStockLabel) return [];
    return [[id, {current: validCurrent, lots: validLots, ...(hasStockLabel && {stock: validStock})}]];
  }));
}

export function validatePortioningPrint({minimum = 3, maximum = 10, selections = {}, edits, manual, basis, ticketEdits, ticketBasis} = {}) {
  if (!nonnegative(minimum) || !nonnegative(maximum) || maximum === 0) {
    throw new Error('Ingresá un mínimo de 0 kg o más y un máximo mayor que 0 kg.');
  }
  if (!selections || typeof selections !== 'object' || Array.isArray(selections) ||
    Object.values(selections).some(value => typeof value !== 'boolean')) {
    throw new Error('La selección de etiquetas del respaldo no es válida.');
  }
  const validLabel = ({coffee, weight} = {}) => singleLine(coffee) && coffee.length <= 100 &&
    (weight === null || (nonnegative(weight) && weight > 0));
  if ((edits !== undefined && (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
      Object.values(edits).some(label => !label || !validLabel(label)))) ||
    (manual !== undefined && (!Array.isArray(manual) || manual.length > 10_000 ||
      manual.some(label => !label || !validLabel(label)))) ||
    (basis !== undefined && typeof basis !== 'string')) {
    throw new Error('Las etiquetas editadas del respaldo no son válidas.');
  }
  if ((ticketBasis !== undefined && typeof ticketBasis !== 'string') || (ticketEdits !== undefined &&
      (!ticketEdits || typeof ticketEdits !== 'object' || Array.isArray(ticketEdits) ||
        Object.entries(ticketEdits).some(([key, entry]) => {
          if (!/^\d+(?::\d+){0,2}$/.test(key) || !entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
          const {name, date, number, weight, enabled} = entry;
          return (name !== undefined && (!singleLine(name) || name.length > 100)) ||
            (date !== undefined && !validLotDate(date)) ||
            (number !== undefined && (!singleLine(number) || number.length > 100)) ||
            (weight !== undefined && (!nonnegative(weight) || weight === 0)) ||
            (enabled !== undefined && typeof enabled !== 'boolean');
        })))) {
    throw new Error('Los pedidos editados para impresión del respaldo no son válidos.');
  }
  return {minimum, maximum, selections, ...(edits && {edits}), ...(manual && {manual}), ...(basis !== undefined && {basis}),
    ...(ticketEdits && {ticketEdits}), ...(ticketBasis !== undefined && {ticketBasis})};
}

export function portioningLabels(tickets, {minimum, maximum, selections, edits = {}, manual = []}) {
  let count = manual.length;
  const groups = tickets.map(({name, key: orderKey = name, lines}) => ({
    name,
    labels: lines.flatMap(({id, name: coffee, quantity}) => {
      const ratio = quantity / maximum;
      const nearest = Math.round(ratio);
      // Absorbe el error de coma flotante al sumar o dividir pesos decimales.
      const exact = nearest > 0 && Math.abs(ratio - nearest) <= nearest * Number.EPSILON * 4;
      const parts = exact ? nearest : Math.max(1, Math.ceil(ratio));
      count += parts;
      if (count > 10_000) throw new Error('La tanda supera las 10.000 etiquetas. Aumentá el máximo por etiqueta.');
      return Array.from({length: parts}, (_, index) => {
        const weight = exact || index < parts - 1 ? maximum : Number((quantity - index * maximum).toPrecision(15));
        const key = JSON.stringify([orderKey, id, index, weight]);
        const defaultEnabled = weight >= minimum || minimum - weight <= minimum * Number.EPSILON * 4;
        const {coffee: labelCoffee = coffee, weight: labelWeight = weight} = edits[key] ?? {};
        return {key, coffee: labelCoffee, weight: labelWeight, enabled: selections[key] ?? defaultEnabled};
      });
    }),
  }));
  if (manual.length) groups.push({name: '', labels: manual.map(({coffee, weight}, index) => {
    const key = `manual:${index}`;
    return {key, coffee, weight, enabled: selections[key] ?? true, manualIndex: index};
  })});
  return groups;
}

export function syncPortioningPrint({planning, orders, portioningStock, portioningBlends, blendComponentStock, portioningPrint}, day, allocation) {
  const {ticketBasis, ticketEdits, ...labelPrint} = portioningPrint;
  const {basis, minimum, maximum, selections, edits, manual} = labelPrint;
  const customLabels = basis !== undefined || manual?.length || Object.keys(selections).length || Object.keys(edits ?? {}).length;
  const customTickets = ticketBasis !== undefined || Object.keys(ticketEdits ?? {}).length;
  if (!customLabels && !customTickets) return portioningPrint;

  allocation ??= allocateFraccionado(planning, orders, portioningStock, portioningBlends, blendComponentStock, day);
  const {tickets, blends, stock} = allocation;
  // El número que asigna D1 al guardar un pedido nuevo no cambia su fraccionado.
  const names = new Map(orders.map(order => [order.key ?? order.name, orderTitle({...order, number: undefined})]));
  const orderRows = tickets.map(({key, name, lines}) => [key, names.get(key) ?? name, lines]);
  const requested = new Set(tickets.filter(({key}) => key !== null).flatMap(({lines}) => lines.map(({id}) => id)));
  const hasUndatedStock = planning.products.some(product => requested.has(product.id) && undatedCurrentStock(product) > 0);
  const nextBasis = JSON.stringify([day, portioningStock.automatic, orderRows, blends.map(({id, name, remainder, rows}) => [id, name, remainder, rows]),
    [...stock].filter(([, lots]) => lots.length), hasUndatedStock]);
  const labels = !customLabels || basis === nextBasis ? labelPrint : basis === undefined ? {...labelPrint, basis: nextBasis}
    : {minimum, maximum, selections: {}};
  if (!customTickets) return labels;
  // Las fechas editadas de los lotes de producción también afectan los comprobantes.
  const nextTicketBasis = JSON.stringify([planning.lots, nextBasis]);
  return ticketBasis === undefined || ticketBasis === nextTicketBasis ? {...labels, ticketEdits, ticketBasis: nextTicketBasis} : labels;
}

function productionBalances(planning, allocation) {
  const {products} = planning;
  const roasterStock = roasterStockQuantities(planning);
  const availableStock = product => allocation && !allocation.legacy ? allocation.assignedKg.get(product.id) ?? 0 : product.stock;
  const blendNeeds = new Map();
  const direct = products.map(({id, orders, stock}) => {
    const ordered = orders.reduce((sum, order) => sum + order, 0);
    const required = ordered + (roasterStock.get(id) ?? 0);
    if (!Number.isFinite(required - stock)) throw new Error('Las cantidades superan el rango de cálculo.');
    return {orders: ordered, direct: required};
  });
  products.forEach((product, index) => {
    const {components} = product;
    if (!components) return;
    const need = Math.max(0, subtractWeight(direct[index].direct, availableStock(product)));
    for (const {coffeeId, share} of components) {
      blendNeeds.set(coffeeId, (blendNeeds.get(coffeeId) ?? 0) + need * share);
    }
  });
  const coffeeNeeds = new Map(blendNeeds);
  const balances = products.map((product, index) => {
    const {stock, coffeeId} = product;
    const assigned = availableStock(product);
    const blends = blendNeeds.get(coffeeId) ?? 0;
    const balance = subtractWeight(direct[index].direct, assigned);
    const available = Math.max(0, -balance);
    const missingForBlends = blends - available;
    // Un residuo al descontar el stock con decimales no debe generar una bacha.
    const tolerance = blends > 0 && available > 0 ? stock * Number.EPSILON * 4 : 0;
    const need = Math.max(0, balance) + (missingForBlends > tolerance ? missingForBlends : 0);
    const surplus = Math.max(0, subtractWeight(stock, direct[index].direct + blends));
    if (!Number.isFinite(need)) throw new Error('Las cantidades superan el rango de cálculo.');
    if (coffeeId !== undefined) coffeeNeeds.set(coffeeId, need);
    return {...direct[index], blends, need, surplus};
  });
  return {balances, coffeeNeeds};
}

export function orderBalances(planning, allocation) {
  return productionBalances(planning, allocation).balances;
}

export function calculate(s, allocation) {
  const {balances: products, coffeeNeeds} = productionBalances(s, allocation);
  const origins = s.origins.map(o => {
    const roasted = coffeeNeeds.get(o.id) ?? 0;
    const green = roasted / (1 - o.loss);
    return {roasted, green, batches: green / o.batch};
  });
  const totals = {
    orders: products.reduce((sum, p) => sum + p.orders, 0),
    roasted: origins.reduce((sum, o) => sum + o.roasted, 0),
    green: origins.reduce((sum, o) => sum + o.green, 0),
  };
  if (![...Object.values(totals), ...origins.flatMap(Object.values)].every(Number.isFinite)) {
    throw new Error('Las cantidades superan el rango de cálculo.');
  }
  return {products, origins, totals};
}

export function calculateRoast(planning, allocation) {
  const {origins, totals} = calculate(planning, allocation);
  return {
    totals,
    coffees: origins.map((result, index) => ({...planning.origins[index], ...result})),
  };
}

export function roastDifference(coffee, batches) {
  return batches * (coffee.batch * (1 - coffee.loss)) - coffee.roasted;
}

export function roastChoice(coffee, batches) {
  if (!Number.isInteger(batches) || batches < 0) throw new Error('Ingresá una cantidad entera de bachas, de cero en adelante.');
  if (typeof coffee === 'string') {
    const name = coffee.trim();
    if (!validName(name) || !singleLine(name)) throw new Error('Ingresá un nombre de hasta 100 caracteres.');
    return {name, batches};
  }
  if (!Number.isFinite(roastDifference(coffee, batches))) throw new Error('La cantidad de bachas supera el rango de cálculo.');
  const {id: coffeeId, roasted, loss, batch} = coffee;
  return {coffeeId, batches, roasted, loss, batch};
}

const roastChoiceKey = ({coffeeId, name}) => coffeeId ?? nameKey(name);

export function setRoastChoice(plan, choice) {
  const key = roastChoiceKey(choice);
  const index = plan.findIndex(entry => roastChoiceKey(entry) === key);
  return index === -1 ? [...plan, choice] : plan.with(index, choice);
}

export function addRoastBatches(coffees, plan, name, batches) {
  if (!Number.isSafeInteger(batches) || batches <= 0) throw new Error('Ingresá una cantidad entera de bachas mayor que cero.');
  const key = nameKey(name);
  const coffee = coffees.find(entry => nameKey(entry.name) === key);
  const custom = plan.find(entry => roastChoiceKey(entry) === key);
  const planned = coffee ? plan.find(({coffeeId}) => coffeeId === coffee.id) : undefined;
  const total = batches + (planned?.batches ?? 0) + (custom?.batches ?? 0);
  if (!Number.isSafeInteger(total)) throw new Error('La cantidad de bachas supera el rango de cálculo.');
  const next = roastChoice(coffee ?? custom?.name ?? name, total);
  return setRoastChoice(coffee && custom ? plan.filter(entry => entry !== custom) : plan, next);
}

export function suggestRoastPlan(coffees) {
  return coffees.filter(coffee => coffee.roasted > 0).map(coffee => {
    const whole = Math.round(coffee.batches);
    const nearWhole = Math.abs(coffee.batches - whole) <= coffee.batches * Number.EPSILON * 4;
    return roastChoice(coffee, Math.max(1, nearWhole ? whole : Math.ceil(coffee.batches)));
  });
}

export function roastCards(coffees, plan) {
  const choices = new Map(plan.map(choice => [roastChoiceKey(choice), choice]));
  const cards = coffees.flatMap(coffee => {
    const choice = choices.get(coffee.id);
    if (!choice && coffee.roasted === 0) return [];
    const plannedBatches = choice?.batches ?? 0;
    const needsReview = !choice || choice.roasted !== coffee.roasted || choice.loss !== coffee.loss || choice.batch !== coffee.batch;
    return [{...coffee, plannedBatches, needsReview, difference: roastDifference(coffee, plannedBatches)}];
  });
  for (const {coffeeId, name, batches} of plan) {
    if (coffeeId === undefined) cards.push({name, batches: 0, plannedBatches: batches, difference: null, needsReview: false});
  }
  return cards;
}

function restoreRoastPlan(data, planning, allocate) {
  if (Object.hasOwn(data, 'roastPlan')) {
    const allowedIds = new Set(planning.origins.map(({id}) => id));
    const names = new Set();
    const plan = data.roastPlan;
    if (!Array.isArray(plan)) throw new Error('El plan de bachas del respaldo no es válido.');
    return plan.map(choice => {
      const {coffeeId, name, batches, roasted, loss, batch} = choice ?? {};
      if (coffeeId === undefined && typeof name === 'string') {
        const custom = roastChoice(name, batches);
        const key = roastChoiceKey(custom);
        if (names.has(key)) throw new Error('El plan de bachas del respaldo no es válido.');
        names.add(key);
        return custom;
      }
      if (!allowedIds.delete(coffeeId) || !nonnegative(roasted)) throw new Error('El plan de bachas del respaldo no es válido.');
      validateCoffee({name: 'Plan de bachas', loss, batch});
      return roastChoice({id: coffeeId, roasted, loss, batch}, batches);
    });
  }

  // Los planes anteriores guardaban el cálculo de tueste por nombre de café.
  if (data.roast?.stale && Array.isArray(data.roast.coffees)) {
    const byName = new Map(data.roast.coffees.filter(coffee => validName(coffee?.name)).map(coffee => [nameKey(coffee.name), coffee]));
    const coffees = planning.origins.flatMap(({id, name}) => {
      const saved = byName.get(nameKey(name));
      if (!saved || !nonnegative(saved.roasted) || !nonnegative(saved.batches)) return [];
      validateCoffee(saved);
      return [{...saved, id}];
    });
    return suggestRoastPlan(coffees);
  }

  return suggestRoastPlan(calculateRoast(planning, allocate()).coffees);
}

function roastPrintDefaults(planning, day = productionDate()) {
  const {number, date} = planning.lots[0];
  return {date: date || day, lot: number};
}

export function roastLabelDefaults(planning, day) {
  const {date, lot} = roastPrintDefaults(planning, day);
  return {date: date.split('-').reverse().join('/'), lot};
}

function roastPrintRows(planning, roastPlan) {
  const batchesByCoffee = new Map(roastPlan.map(choice => [roastChoiceKey(choice), choice.batches]));
  const rows = planning.origins.flatMap(({id, name, batch}) => {
    const batches = batchesByCoffee.get(id);
    return batches ? [{coffee: name, batch, batches}] : [];
  });
  for (const {coffeeId, name, batches} of roastPlan) {
    if (coffeeId === undefined && batches > 0) rows.push({coffee: name, batch: null, batches});
  }
  return rows;
}

export function suggestRoastLabels(planning, roastPlan, day) {
  const defaults = roastLabelDefaults(planning, day);
  return roastPrintRows(planning, roastPlan).flatMap(({coffee, batches}) => {
    const [coffee1, ...rest] = coffee.trim().toLocaleUpperCase('es-AR').split(/\s+/);
    const coffee2 = rest.join(' ');
    return Array.from({length: batches}, () => ({coffee1, coffee2, ...defaults}));
  });
}

export function suggestRoastProduction(planning, roastPlan, day) {
  return {...roastPrintDefaults(planning, day), rows: roastPrintRows(planning, roastPlan)};
}

export function totalRoastBatches(rows) {
  return rows.reduce((total, {batches}) => total + batches, 0);
}

function validateRoastLabels(labels) {
  const error = 'Las etiquetas de tueste del respaldo no son válidas.';
  if (!Array.isArray(labels)) throw new Error(error);
  return labels.map(label => {
    const {coffee1, coffee2, date, lot} = label ?? {};
    if (![coffee1, coffee2, date, lot].every(singleLine)) {
      throw new Error(error);
    }
    return {coffee1, coffee2, date, lot};
  });
}

function validateRoastProduction(production) {
  const error = 'La impresión de producción del respaldo no es válida.';
  const {date, lot, rows} = production ?? {};
  if (!validLotDate(date) || !singleLine(lot) || !Array.isArray(rows)) throw new Error(error);
  const validRows = rows.map(row => {
    const {coffee, batch, batches} = row ?? {};
    if (!singleLine(coffee) || (batch !== null && !nonnegative(batch)) || !Number.isSafeInteger(batches) || batches < 0) {
      throw new Error(error);
    }
    return {coffee, batch, batches};
  });
  return {date, lot, rows: validRows};
}

export function restorePlanning(data) {
  const planning = validate(data);
  const hasOrders = Object.hasOwn(data, 'orders');
  const orders = validateOrders(hasOrders ? data.orders : ordersFromGrid(planning), planning);
  const orderPrint = Object.hasOwn(data, 'orderPrint')
    ? validateOrderPrint(data.orderPrint)
    : suggestOrderPrint(planning, orders);
  let totalsStale = Object.hasOwn(data, 'totalsStale') ? data.totalsStale : false;
  if (typeof totalsStale !== 'boolean') throw new Error('El estado de los totales del respaldo no es válido.');
  if (hasOrders && !Object.hasOwn(data, 'totalsStale')) {
    const grid = rebuildOrderGrid(planning, orders);
    totalsStale = JSON.stringify(planning.destinations) !== JSON.stringify(grid.destinations) ||
      planning.products.some((product, index) => product.orders.some((kg, column) => kg !== grid.products[index].orders[column]));
  }
  const roastPlanStale = Object.hasOwn(data, 'roastPlanStale') ? data.roastPlanStale : false;
  if (typeof roastPlanStale !== 'boolean') throw new Error('El estado del plan de tueste del respaldo no es válido.');
  orderBalances(planning);
  const portioningBlends = validatePortioningBlends(data.portioningBlends, planning);
  const portioningStock = validatePortioningStock(data.portioningStock, orders, planning);
  const validatedComponents = validateBlendComponentStock(data.blendComponentStock, planning);
  const blendComponentStock = portioningStock.version === 1 ? validatedComponents : validatedComponents
    .filter(({basis}) => basis === undefined).map(entry => ({...entry, lots: combineBlendStock(entry.lots.map(lot =>
      lot.batch === 'stock' ? {...lot, batch: 'day'} : lot))}));
  const roastGrid = rebuildOrderGrid(planning, orders);
  const roastPlan = restoreRoastPlan(data, roastGrid, () => allocateFraccionado(roastGrid, orders, portioningStock,
    portioningBlends, blendComponentStock, planning.lots[0].date || productionDate()));
  const roastLabels = Object.hasOwn(data, 'roastLabels')
    ? validateRoastLabels(data.roastLabels)
    : suggestRoastLabels(planning, roastPlan);
  const roastProduction = Object.hasOwn(data, 'roastProduction')
    ? validateRoastProduction(data.roastProduction)
    : suggestRoastProduction(planning, roastPlan);
  const portioningPrint = validatePortioningPrint(data.portioningPrint);
  return {planning, orders, orderPrint, totalsStale, roastPlan, roastPlanStale, roastLabels, roastProduction,
    portioningPrint, portioningBlends, portioningStock, blendComponentStock};
}

export function resetLots(lots, date) {
  return lots.map(lot => ({...lot, date, number: ''}));
}

export function startProduction(previous, date) {
  const {roasterStockOrder, ...template} = previous;
  const planning = rebuildOrderGrid(validate(template), []);
  planning.roasterStockOrder = generateRoasterStockOrder(planning);
  planning.products = planning.products.map(({stockLots, ...product}) => ({...product, stock: 0}));
  planning.lots = resetLots(planning.lots, date);
  const calculation = calculateRoast(planning);
  const roastPlan = suggestRoastPlan(calculation.coffees);
  const {minimum, maximum} = validatePortioningPrint(previous.portioningPrint);
  return {...planning, orders: [], orderPrint: suggestOrderPrint(planning, []), totalsStale: false, roastPlan, roastPlanStale: false,
    roastLabels: suggestRoastLabels(planning, roastPlan, date),
    roastProduction: suggestRoastProduction(planning, roastPlan, date),
    portioningPrint: {minimum, maximum, selections: {}}};
}
