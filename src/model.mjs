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

export function availableId(items) {
  const ids = new Set(items.map(({id}) => id));
  let id = 1;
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

export function syncBulkProducts(ingredients, catalog) {
  const otherProducts = catalog.filter(({kind}) => kind !== 'bulk');
  const saved = new Map(catalog.filter(({kind}) => kind === 'bulk').map(product => [product.ingredientId, product]));
  const customNames = ingredients.map(({id}) => saved.get(id)).filter(product => product?.customName).map(({name}) => name);
  const occupied = new Set([...otherProducts.map(({name}) => name), ...customNames].filter(validName).map(nameKey));
  const reserved = [...catalog];
  const bulkProducts = ingredients.map(({id: ingredientId, name}) => {
    const previous = saved.get(ingredientId);
    const customName = previous?.customName ?? false;
    const product = {
      id: previous?.id ?? availableId(reserved),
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
  validateNames(destinations, 'Pedidos');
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
  const products = catalog.map(({id, name, stock, target, orders, coffeeId, components, lotId = generalLot.id}, index) => {
    if (legacyProducts) id = index + 1;
    if (!Number.isSafeInteger(id) || id <= 0 || productIds.has(id)) {
      throw new Error('El listado de productos contiene referencias inválidas.');
    }
    productIds.add(id);
    if (!Number.isFinite(stock) || !nonnegative(target) || !Array.isArray(orders) || orders.length !== destinations.length || !orders.every(nonnegative)) {
      throw new Error(`${name}: revisá stock y pedidos.`);
    }
    const orderData = {id, name, stock, target, orders};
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
  return {sourceDate, destinations, origins, products, lots, orderProducts};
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

export function suggestOrderPrint(planning, orders) {
  const stock = planning.products.filter(({target}) => target > 0).map(({name, target}) => ({
    name, quantity: target, unit: 'kg',
  }));
  const tickets = orders.map(({name, lines}) => ({
    name, lines: lines.map(({name, quantity, kind}) => ({name, quantity, unit: kind === 'bulk' ? 'kg' : 'un.'})),
  }));
  return stock.length ? [{name: 'Stock tostador', lines: stock}, ...tickets] : tickets;
}

export function validateOrderPrint(tickets) {
  if (!Array.isArray(tickets) || tickets.length > 101) throw new Error('La tanda admite hasta 101 pedidos.');
  return tickets.map(ticket => {
    const {name, lines} = ticket ?? {};
    const error = 'Revisá los nombres, cantidades y unidades de los pedidos a imprimir.';
    if (typeof name !== 'string' || name.length > 100 || !Array.isArray(lines)) throw new Error(error);
    return {name, lines: lines.map(line => {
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

function validateWholesaleReference({source, orderId, number, date, customer, status, type}) {
  if (![source, orderId, number, customer, status, type].every(value => validName(value) && singleLine(value)) ||
    !date || !validLotDate(date)) {
    throw new Error('Revisá la referencia del pedido mayorista.');
  }
  return {source, orderId, number, date, customer, status, type};
}

export function validateOrders(orders, planning) {
  if (!Array.isArray(orders) || orders.length > 100) throw new Error('La lista admite hasta 100 pedidos.');
  validateNames(orders.map(order => order?.name), 'Pedidos');
  const ingredientIds = new Set(planning.products.map(({id}) => id));
  const legacyProducts = new Map(syncBulkProducts(planning.products, []).map(product => [product.ingredientId, product]));
  return orders.map(({name, lines, wholesale}) => {
    if (!Array.isArray(lines)) throw new Error(`${name}: revisá los renglones del pedido.`);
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
      if (kind === 'other') return {productId, kind, name: productName, quantity};
      if (!['bulk', 'package'].includes(kind) || !ingredientIds.has(ingredientId) || !nonnegative(weight) || weight === 0 || (kind === 'bulk' && weight !== 1)) {
        throw new Error(`${name}: revisá el café y el peso de ${productName}.`);
      }
      const saved = {productId, kind, ingredientId, name: productName, weight, quantity};
      const kg = orderLineWeight(saved);
      if (kg === 0) throw new Error(`${name}: revisá el peso de ${productName}.`);
      total += kg;
      return saved;
    });
    if (!Number.isFinite(total)) throw new Error(`${name}: la cantidad total supera el rango de cálculo.`);
    return {name, lines: validLines, ...(wholesale === undefined ? {} : {wholesale: validateWholesaleReference(wholesale ?? {})})};
  });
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
  const quantities = productQuantities(lines);
  return {
    ...planning,
    products: planning.products.map(product => ({
      ...product,
      stock: product.stock + (quantities.get(product.id) ?? 0),
    })),
  };
}

export function replaceCurrentStock(planning, lines) {
  const products = planning.products.map(product => ({...product, stock: 0}));
  return addCurrentStock({...planning, products}, lines);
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

export function portioningOrders(planning, orders) {
  const {products} = rebuildOrderGrid(planning, orders);
  return orders.map(({name}, index) => ({
    name,
    lines: products.flatMap(({id, name, orders: weights}) =>
      weights[index] > 0 ? [{id, name, quantity: weights[index]}] : []
    ),
  }));
}

export function portioningBlendTotals(planning, orders) {
  return productLots(rebuildOrderGrid(planning, orders)).flatMap(({product, lot}) => {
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

export function validatePortioningBlends(data = {}, {products}) {
  const error = 'El desglose de blends del respaldo no es válido.';
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(error);
  return Object.fromEntries(products.flatMap(({id, components}) => {
    if (!components || !Object.hasOwn(data, id)) return [];
    const {current = {}, lots} = data[id] ?? {};
    if (!Array.isArray(lots) || !current || typeof current !== 'object' || Array.isArray(current)) throw new Error(error);
    const {date, number} = current;
    if ((date !== undefined && (!date || !validLotDate(date))) ||
      (number !== undefined && (!singleLine(number) || number.length > 100))) throw new Error(error);
    const validCurrent = {};
    if (date !== undefined) validCurrent.date = date;
    if (number !== undefined) validCurrent.number = number.trim();
    const validLots = lots.map(lot => {
      const {date, number, weight} = lot ?? {};
      if (!date || !validLotDate(date) || !validName(number) || !singleLine(number) ||
        !nonnegative(weight) || weight === 0) throw new Error(error);
      return {date, number: number.trim(), weight};
    });
    if (!validLots.length && date === undefined && number === undefined) return [];
    return [[id, {current: validCurrent, lots: validLots}]];
  }));
}

export function validatePortioningPrint({minimum = 3, maximum = 10, selections = {}} = {}) {
  if (!nonnegative(minimum) || !nonnegative(maximum) || maximum === 0) {
    throw new Error('Ingresá un mínimo de 0 kg o más y un máximo mayor que 0 kg.');
  }
  if (!selections || typeof selections !== 'object' || Array.isArray(selections) ||
    Object.values(selections).some(value => typeof value !== 'boolean')) {
    throw new Error('La selección de etiquetas del respaldo no es válida.');
  }
  return {minimum, maximum, selections};
}

export function portioningLabels(tickets, {minimum, maximum, selections}) {
  let count = 0;
  return tickets.map(({name, lines}) => ({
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
        const key = JSON.stringify([name, id, index, weight]);
        const defaultEnabled = weight >= minimum || minimum - weight <= minimum * Number.EPSILON * 4;
        return {key, coffee, weight, enabled: selections[key] ?? defaultEnabled};
      });
    }),
  }));
}

function productionBalances({products}) {
  const blendNeeds = new Map();
  const direct = products.map(({orders, target, stock}) => {
    const ordered = orders.reduce((sum, order) => sum + order, 0);
    const required = ordered + target;
    if (!Number.isFinite(required - stock)) throw new Error('Las cantidades superan el rango de cálculo.');
    return {orders: ordered, direct: required};
  });
  products.forEach(({components, stock}, index) => {
    if (!components) return;
    const need = Math.max(0, direct[index].direct - stock);
    for (const {coffeeId, share} of components) {
      blendNeeds.set(coffeeId, (blendNeeds.get(coffeeId) ?? 0) + need * share);
    }
  });
  const coffeeNeeds = new Map(blendNeeds);
  const balances = products.map(({stock, coffeeId}, index) => {
    const blends = blendNeeds.get(coffeeId) ?? 0;
    const balance = direct[index].direct - stock;
    const available = Math.max(0, -balance);
    const missingForBlends = blends - available;
    // Un residuo al descontar el stock con decimales no debe generar una bacha.
    const tolerance = blends > 0 && available > 0 ? stock * Number.EPSILON * 4 : 0;
    const need = Math.max(0, balance) + (missingForBlends > tolerance ? missingForBlends : 0);
    const surplus = missingForBlends < -tolerance ? -missingForBlends : 0;
    if (!Number.isFinite(need)) throw new Error('Las cantidades superan el rango de cálculo.');
    if (coffeeId !== undefined) coffeeNeeds.set(coffeeId, need);
    return {...direct[index], blends, need, surplus};
  });
  return {balances, coffeeNeeds};
}

export function orderBalances(planning) {
  return productionBalances(planning).balances;
}

export function calculate(s) {
  const {balances: products, coffeeNeeds} = productionBalances(s);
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

export function calculateRoast(planning) {
  const {origins, totals} = calculate(planning);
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

function restoreRoastPlan(data, planning) {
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

  return suggestRoastPlan(calculateRoast(planning).coffees);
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
  const roastPlan = restoreRoastPlan(data, planning);
  const roastLabels = Object.hasOwn(data, 'roastLabels')
    ? validateRoastLabels(data.roastLabels)
    : suggestRoastLabels(planning, roastPlan);
  const roastProduction = Object.hasOwn(data, 'roastProduction')
    ? validateRoastProduction(data.roastProduction)
    : suggestRoastProduction(planning, roastPlan);
  const portioningPrint = validatePortioningPrint(data.portioningPrint);
  const portioningBlends = validatePortioningBlends(data.portioningBlends, planning);
  return {planning, orders, orderPrint, totalsStale, roastPlan, roastPlanStale, roastLabels, roastProduction, portioningPrint, portioningBlends};
}

export function resetLots(lots, date) {
  return lots.map(lot => ({...lot, date, number: ''}));
}

export function startProduction(previous, date) {
  const planning = rebuildOrderGrid(validate(previous), []);
  planning.products = planning.products.map(product => ({...product, stock: 0}));
  planning.lots = resetLots(planning.lots, date);
  const calculation = calculateRoast(planning);
  const roastPlan = suggestRoastPlan(calculation.coffees);
  const {minimum, maximum} = validatePortioningPrint(previous.portioningPrint);
  return {...planning, orders: [], orderPrint: suggestOrderPrint(planning, []), totalsStale: false, roastPlan, roastPlanStale: false,
    roastLabels: suggestRoastLabels(planning, roastPlan, date),
    roastProduction: suggestRoastProduction(planning, roastPlan, date),
    portioningPrint: {minimum, maximum, selections: {}}};
}
