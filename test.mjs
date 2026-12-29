import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,calculate,numeric,calculateRoast,roastChoice,roastCards,suggestRoastPlan,restorePlanning,validateOrders,orderLineWeight,orderBalances,rebuildOrderGrid,suggestOrderPrint,addCurrentStock,replaceCurrentStock,productLots,productionDate,startProduction} from './src/model.mjs';
import {generateRoasterStockOrder, portioningOrders, portioningBlendTotals, portioningBlendRemainder, portioningLabels, validatePortioningPrint, syncPortioningPrint, portioningPrintTickets} from './src/model.mjs';
import {addRoastBatches, setRoastChoice, orderTitle, wholesaleLineQuantity} from './src/model.mjs';
import {allocatePortioningStock, portioningStockFromLot, stockPortionWeight, updatePortioningStock} from './src/model.mjs';
import {editCurrentStockEntry, renamePortioningStockLot, undatedCurrentStock} from './src/model.mjs';
import {allocateFraccionado, blendStockAddition, confirmPortioningStock, retainPortioningOrderStock, saveBlendAllocations, updateBlendComponentStock} from './src/model.mjs';
const originalSeed = JSON.parse(fs.readFileSync(new URL('./src/seed.json', import.meta.url)));
const seed = validate(originalSeed);
const c = calculate(seed);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
close(c.totals.orders,120);close(c.totals.roasted,139.3);close(c.totals.green,162.178833478);
close(c.products[9].surplus,6.4);close(c.products[9].need,0);
close(c.origins[0].roasted,74.1);close(c.origins[1].roasted,27.2);close(c.origins[2].roasted,11.8);
const added=structuredClone(seed);added.products[1].orders[0]+=10;
close(calculate(added).origins[0].roasted,84.1);close(calculate(added).origins[0].green-c.origins[0].green,10/.86);
const covered=structuredClone(seed);covered.products.forEach(p=>p.stock=1000);close(calculate(covered).totals.green,0);
const invalid=structuredClone(seed);invalid.products[0].components[0].share=.6;assert.throws(()=>validate(invalid),/100/);
const bad=structuredClone(seed);bad.origins[0].loss=1;assert.throws(()=>validate(bad));bad.origins[0].loss=.1;bad.origins[0].batch=0;assert.throws(()=>validate(bad));
assert.equal(numeric(''), 0);
assert.equal(numeric('15,4'), 15.4);
assert.equal(numeric('23.'), 23);
assert.equal(numeric('23,'), 23);
assert.equal(numeric('-3,5', true), -3.5);
assert.equal(numeric('-3.', true), -3);
assert.throws(() => numeric('-2'), {message: 'Formato inválido'});
assert.throws(() => numeric('-', true), {message: 'Formato inválido'});
assert.throws(() => numeric('1.000,5'), {message: 'Formato inválido'});
assert.deepEqual(validate(JSON.parse(JSON.stringify(seed))),seed);

const blendFixture = structuredClone(seed);
for (const product of blendFixture.products) {
  product.stock = product.id === 2 ? 10 : 0;
  product.target = 0;
}
const blendOrder = {name: 'Pedido con blend', lines: [{productId: 2, quantity: 5}, {productId: 1, quantity: 10}]};
const {coffees: blendCoffees} = calculateRoast(rebuildOrderGrid(blendFixture, [blendOrder]));
assert.deepEqual(blendCoffees.slice(0, 3).map(({roasted}) => roasted), [0, 4, 1]);
assert.deepEqual(suggestRoastPlan(blendCoffees).map(({coffeeId}) => coffeeId), [2, 3]);

const sharedStock = structuredClone(blendFixture);
sharedStock.products.find(({id}) => id === 1).stock = 4;
sharedStock.products.find(({id}) => id === 1).target = 2;
sharedStock.products.find(({id}) => id === 2).target = 2;
sharedStock.products.push({
  id: 12, name: 'Otro blend', stock: 2, target: 0, orders: [0, 0, 0],
  components: [{coffeeId: 1, share: .5}, {coffeeId: 2, share: .5}], lotId: 1,
});
const combinedOrder = {...blendOrder, lines: [...blendOrder.lines, {productId: 12, quantity: 6}]};
const sharedGrid = rebuildOrderGrid(sharedStock, [combinedOrder]);
const {coffees: sharedCoffees} = calculateRoast(sharedGrid);
assert.deepEqual(sharedCoffees.slice(0, 3).map(({roasted}) => roasted), [3, 5.2, .8]);
const sharedBalances = orderBalances(sharedGrid);
const balanceFor = productId => sharedBalances[sharedGrid.products.findIndex(({id}) => id === productId)];
assert.deepEqual(balanceFor(1), {orders: 10, direct: 12, blends: 0, need: 8, surplus: 0});
assert.deepEqual(balanceFor(2), {orders: 5, direct: 7, blends: 6, need: 3, surplus: 0});
assert.deepEqual(orderBalances(rebuildOrderGrid(sharedGrid, []))[1], {orders: 0, direct: 2, blends: 0, need: 0, surplus: 8});

const fractionalStock = structuredClone(blendFixture);
fractionalStock.products.find(({id}) => id === 2).stock = .3;
const fractionalOrder = {name: 'Pedido fraccionado', lines: [{productId: 2, quantity: .2}, {productId: 1, quantity: .2}]};
assert.equal(calculateRoast(rebuildOrderGrid(fractionalStock, [fractionalOrder])).coffees[0].roasted, 0);

const legacy = {
  ...originalSeed,
  origins: originalSeed.origins.map(({id, ...coffee}) => coffee),
  products: originalSeed.products.map(({id: productId, components, coffeeId, ...product}) => ({
    ...product,
    recipe: seed.origins.map(({id}) => {
      if (components) return components.find(component => component.coffeeId === id)?.share ?? 0;
      return Number(coffeeId === id);
    }),
  })),
};
assert.deepEqual(restorePlanning(legacy).planning, seed);
legacy.products[1].name = 'Nombre editado en Pedidos';
const migrated = restorePlanning(legacy);
assert.equal(migrated.planning.products[1].name, 'Nombre editado en Pedidos');
assert.deepEqual(calculateRoast(migrated.planning).totals, c.totals);

const changed = structuredClone(seed);
changed.origins.reverse();
changed.origins.push({id: 11, name: 'Nuevo café', loss: .1, batch: 8, lotId: 1});
changed.products.push({id: 12, name: 'Nuevo café', stock: 0, target: 0, orders: [0, 9, 0], coffeeId: 11});
validate(changed);
close(calculate(changed).origins[9].roasted, 74.1);
close(calculate(changed).origins[10].green, 10);
changed.origins = changed.origins.filter(({id}) => id !== 1);
changed.products = changed.products.filter(({coffeeId}) => coffeeId !== 1);
changed.orderProducts = changed.orderProducts.filter(({ingredientId, kind}) => kind !== 'package' || ingredientId !== 2);
assert.throws(() => validate(changed), /cafés distintos/);
changed.products[0].components = [{coffeeId: 11, share: 1}];
const legacyRoast = calculateRoast(seed);
const stale = {...legacyRoast, stale: true, coffees: legacyRoast.coffees.map(({id, ...coffee}) => coffee)};
const restored = restorePlanning(JSON.parse(JSON.stringify({...changed, roast: stale})));
assert.deepEqual(restored.planning, validate(changed));
assert.deepEqual(restored.roastPlan, suggestRoastPlan(
  restored.planning.origins.map(({id}) => legacyRoast.coffees.find(coffee => coffee.id === id)).filter(Boolean),
));
const updated = calculateRoast(restored.planning);
assert.equal(updated.coffees.at(-1).roasted, 67);
assert.ok(!updated.coffees.some(coffee => coffee.name === 'Brasil Bob-O-Link'));

const {orders: migratedOrders, totalsStale: migratedStale} = restorePlanning(seed);
assert.equal(migratedStale, false);
assert.deepEqual(rebuildOrderGrid(seed, migratedOrders), seed);
const bulkProducts = seed.orderProducts.filter(({kind}) => kind === 'bulk');
const boliviaBulk = bulkProducts.find(({ingredientId}) => ingredientId === 6);
assert.equal(bulkProducts.length, seed.products.length);
assert.equal(boliviaBulk.name, 'Bolivia Granel');
assert.equal(boliviaBulk.active, true);
assert.deepEqual(seed.orderProducts.filter(({kind}) => kind === 'other').map(({name}) => name), ['Azucar', 'Vasos']);
for (const {id} of seed.products) {
  assert.deepEqual(seed.orderProducts.filter(({kind, ingredientId}) => kind === 'package' && ingredientId === id).map(({weight}) => weight),
    [3, 4].includes(id) ? [] : [.25, 1, 3]);
}
assert.deepEqual(restorePlanning({...originalSeed, orders: [{name: 'Anterior', lines: [{productId: 6, quantity: 2.5}]}]}).orders, [
  {name: 'Anterior', lines: [{productId: 6, ingredientId: 6, name: 'Bolivia Granel', weight: 1, kind: 'bulk', quantity: 2.5}]},
]);

const {planning: migratedCatalog, orders: migratedPackages} = restorePlanning({...originalSeed, fractionatedProducts: [
  {id: 6, ingredientId: 6, name: 'Bolivia venta granel', weight: 1, bulk: true},
  {id: 100, ingredientId: 6, name: 'Cuarto de Bolivia', weight: .25, bulk: false},
], orders: [{name: 'Fraccionado anterior', lines: [
  {productId: 100, ingredientId: 6, name: 'Bolivia viejo 250g', weight: .25, bulk: false, quantity: 3},
]}]});
assert.equal(migratedCatalog.orderProducts.find(({id}) => id === 6).name, 'Bolivia venta granel');
assert.equal(migratedCatalog.orderProducts.filter(({kind, ingredientId}) => kind === 'package' && ingredientId === 6).length, 3);
assert.deepEqual(migratedPackages[0].lines[0], {
  productId: 100, kind: 'package', ingredientId: 6, name: 'Bolivia viejo 250g', weight: .25, quantity: 3,
});

const productsInOrder = [boliviaBulk,
  seed.orderProducts.find(({name}) => name === 'Bolivia 250g'),
  seed.orderProducts.find(({name}) => name === 'Blend Delirante 1 kg'),
  seed.orderProducts.find(({name}) => name === 'Vasos'),
];
const packagedLines = productsInOrder.map(({id, ...product}, index) => ({
  ...product, productId: id, quantity: [1.5, 3, 2, 4][index],
}));
const [mixedOrder] = validateOrders([{name: 'Granel y bolsas', lines: packagedLines}], seed);
const {id: wholesaleProductId, ...wholesaleProduct} = seed.orderProducts.find(({name}) => name === 'Blend Delirante 3 kg');
const wholesaleOrder = {
  name: '#348 · Nemo Café',
  wholesale: {source: 'muestra', orderId: '348', number: '#348', date: '2026-12-15', customer: 'Nemo Café', status: 'Pendiente', type: 'Normal', notes: 'Primera línea\nSegunda línea'},
  lines: [{...wholesaleProduct, productId: wholesaleProductId, quantity: 8}],
};
const wholesaleRestored = restorePlanning(JSON.parse(JSON.stringify({...seed, orders: [wholesaleOrder]})));
assert.deepEqual(wholesaleRestored.orders, [wholesaleOrder]);
const repeatedWholesale = validateOrders([
  {...wholesaleOrder, key: 'primera-importacion', number: 1},
  {...wholesaleOrder, key: 'segunda-importacion', number: 2},
], seed);
assert.deepEqual(restorePlanning({...rebuildOrderGrid(seed, repeatedWholesale), orders: repeatedWholesale}).orders, repeatedWholesale);
assert.deepEqual(repeatedWholesale.map(orderTitle), ['#1 · Nemo Café', '#2 · Nemo Café']);
assert.deepEqual(suggestOrderPrint(seed, repeatedWholesale).slice(-2).map(({orderKey}) => orderKey), ['primera-importacion', 'segunda-importacion']);
assert.equal(rebuildOrderGrid(wholesaleRestored.planning, wholesaleRestored.orders).products.find(({id}) => id === wholesaleProduct.ingredientId).orders[0], 24);
assert.equal(wholesaleLineQuantity({unit: 'bolsa', weightKg: .5}, wholesaleProduct, 4), 4);
assert.equal(wholesaleLineQuantity({unit: 'bolsa', weightKg: .5}, productsInOrder[3], 4), 4);
assert.equal(wholesaleLineQuantity({unit: 'bolsa', weightKg: .5}, boliviaBulk, 4), 2);
assert.equal(wholesaleLineQuantity({unit: 'kg'}, wholesaleProduct, 9), 3);
assert.equal(wholesaleLineQuantity({unit: 'kg'}, wholesaleProduct, 4), null);
assert.equal(mixedOrder.lines.reduce((total, line) => total + orderLineWeight(line), 0), 4.25);
assert.deepEqual(mixedOrder.lines[3], {productId: productsInOrder[3].id, kind: 'other', name: 'Vasos', quantity: 4});
const mixedGrid = rebuildOrderGrid(seed, [mixedOrder]);
assert.deepEqual(mixedGrid.products.find(({id}) => id === 6).orders, [2.25]);
assert.deepEqual(mixedGrid.products.find(({id}) => id === 1).orders, [2]);
assert.deepEqual(mixedGrid.products.find(({id}) => id === productsInOrder[3].id)?.orders ?? [0], [0]);
for (const index of [2, 3]) {
  assert.throws(() => validateOrders([{...mixedOrder, lines: [{...packagedLines[index], quantity: 1.5}]}], seed), /cantidades/);
}
assert.throws(() => validate({...seed, orderProducts: [{...productsInOrder[1], ingredientId: 999}]}), /elegí un café o blend/);
assert.throws(() => validate({...seed, orderProducts: [{...productsInOrder[1], weight: 0}]}), /peso mayor que cero/);
const newCatalog = [{...productsInOrder[1], weight: .5, name: 'Bolivia 500g', ingredientId: 2}];
const savedMixed = restorePlanning(JSON.parse(JSON.stringify({...mixedGrid, orderProducts: newCatalog, orders: [mixedOrder]})));
assert.deepEqual(savedMixed.orders, [mixedOrder]);
assert.deepEqual(rebuildOrderGrid(savedMixed.planning, savedMixed.orders).products, mixedGrid.products);
assert.deepEqual(savedMixed.orderPrint.map(({name}) => name), ['Stock tostador', mixedOrder.name]);
assert.equal(savedMixed.orderPrint[0].lines[0].quantity, 40);
const printOnlyOrder = {
  name: 'Reposición para imprimir',
  lines: [{productId: 999, ingredientId: 999, name: 'Café fuera del catálogo', kind: 'bulk', weight: 1, quantity: 1.25}],
};
const customPrint = restorePlanning(JSON.parse(JSON.stringify({
  ...mixedGrid, orders: [mixedOrder], orderPrint: [printOnlyOrder],
})));
assert.deepEqual(customPrint.orders, [mixedOrder]);
assert.deepEqual(customPrint.orderPrint, [{
  name: printOnlyOrder.name, lines: [{name: 'Café fuera del catálogo', quantity: 1.25, unit: 'kg'}],
}]);
assert.deepEqual(savedMixed.orderPrint[1].lines.map(({unit}) => unit), ['kg', 'un.', 'un.', 'un.']);
const settings = validatePortioningPrint();
const portioningTickets = portioningOrders(savedMixed.planning, savedMixed.orders);
assert.equal(portioningTickets[0].name, 'Stock tostador');
assert.deepEqual(portioningTickets[0].lines, [{id: 1, name: 'Blend Delirante', quantity: 40}]);
assert.deepEqual(portioningTickets[1].lines, [
  {id: 1, name: 'Blend Delirante', quantity: 2},
  {id: 6, name: 'Bolivia', quantity: 2.25},
]);
const blendOrders = validateOrders([{name: 'Pedido de 75 kg', lines: [{productId: 1, quantity: 75}]}], seed);
const [{id: portioningBlendId, total: blendTotal}] = portioningBlendTotals(seed, blendOrders);
const olderBlendLot = {date: '2026-12-16', number: '001480', weight: 15};
const blendSplit = {[portioningBlendId]: {current: {date: '2026-12-18'}, lots: [olderBlendLot]}};
const blendBackup = JSON.parse(JSON.stringify({...seed, orders: blendOrders, portioningBlends: blendSplit}));
assert.equal(blendTotal, 115);
assert.equal(portioningBlendRemainder(blendTotal, []), 115);
assert.equal(portioningBlendRemainder(blendTotal, [olderBlendLot]), 100);
assert.equal(portioningBlendRemainder(10, [olderBlendLot]), -5);
assert.equal(portioningBlendRemainder(.3, [{weight: .1}, {weight: .2}]), 0);
assert.deepEqual(restorePlanning(blendBackup).portioningBlends, blendSplit);
assert.deepEqual(restorePlanning(seed).portioningBlends, {});
assert.deepEqual(restorePlanning(startProduction(blendBackup, '2026-12-19')).portioningBlends, {});
const portioningDay = '2026-12-20';
const boliviaId = 6;
const olderBolivia = {productId: boliviaId, date: '2026-12-16', number: '1480', quantity: 4};
const noRoasterTarget = {...seed, products: seed.products.map(product => ({...product, target: 0}))};
const datedPlanning = validate(replaceCurrentStock(noRoasterTarget, [olderBolivia]));
const stockMode = {version: 1, automatic: true, overrides: []};
const boliviaPackage = (weight, quantity) => ({
  productId: weight === 3 ? 90 : 91, ingredientId: boliviaId, name: `Bolivia ${weight} kg`, kind: 'package', weight, quantity,
});
const nine = {name: 'Nueve de Bolivia', lines: [boliviaPackage(3, 3)]};
const ten = {name: 'Diez de Bolivia', lines: [boliviaPackage(3, 3), boliviaPackage(.25, 4)]};
const other = {name: 'Mayor en total', lines: [boliviaPackage(3, 2), {productId: 2, quantity: 20}]};
const orderStock = (requested, planning = datedPlanning, mode = stockMode) =>
  allocatePortioningStock(planning, validateOrders(requested, planning), mode, portioningDay);
const assignedStockKg = line => line.lots.map(({portions}) => stockPortionWeight(portions));
assert.deepEqual(assignedStockKg(orderStock([nine]).tickets[0].lines[0]), [3]);
assert.deepEqual(assignedStockKg(orderStock([ten]).tickets[0].lines[0]), [4]);
const priorities = orderStock([other, nine]);
assert.deepEqual(assignedStockKg(priorities.tickets[0].lines.find(({id}) => id === boliviaId)), []);
assert.deepEqual(assignedStockKg(priorities.tickets[1].lines[0]), [3]);
const splitLots = replaceCurrentStock(noRoasterTarget, [
  {...olderBolivia, quantity: 2},
  {...olderBolivia, date: '2026-12-17', number: '1483', quantity: 2},
]);
assert.deepEqual(assignedStockKg(orderStock([nine], splitLots).tickets[0].lines[0]), []);
const override = {order: nine.name, productId: boliviaId, lots: []};
const removedStock = orderStock([nine], datedPlanning, {...stockMode, overrides: [override]});
assert.deepEqual(assignedStockKg(removedStock.tickets[0].lines[0]), []);
const suggestion = portioningStockFromLot(removedStock.tickets[0].lines[0], removedStock.stock.get(boliviaId)[0]);
assert.equal(stockPortionWeight(suggestion.portions), 3);
const manualStock = {...stockMode, overrides: [{...override, lots: [suggestion]}]};
const stockSnapshot = JSON.parse(JSON.stringify({...datedPlanning, orders: [nine], portioningStock: manualStock}));
assert.deepEqual(restorePlanning(stockSnapshot).portioningStock, manualStock);
assert.deepEqual(restorePlanning(stockSnapshot).planning.products.find(({id}) => id === boliviaId).stockLots,
  [{date: olderBolivia.date, number: olderBolivia.number, quantity: 4}]);
assert.deepEqual(assignedStockKg(orderStock([nine], datedPlanning, {automatic: false, overrides: []}).tickets[0].lines[0]), []);
assert.equal(startProduction(stockSnapshot, '2026-12-21').products.find(({id}) => id === boliviaId).stockLots, undefined);
const ownBlendStock = replaceCurrentStock(noRoasterTarget, [{...olderBolivia, productId: 1, quantity: 5}]);
assert.deepEqual(assignedStockKg(orderStock([{name: 'Blend preparado', lines: [{productId: 1, quantity: 8}]}], ownBlendStock).tickets[0].lines[0]), [5]);
const stock52 = replaceCurrentStock(noRoasterTarget, [{...olderBolivia, quantity: 5.2}]);
const smallBolivia = {name: 'Cipolletti', lines: [boliviaPackage(3, 1)]};
const desiredOrders = [nine, smallBolivia];
const beforeRelease = orderStock(desiredOrders, stock52);
close(beforeRelease.stock.get(boliviaId)[0].available, 2.2);
const released = updatePortioningStock(stockMode, beforeRelease, nine.name, boliviaId, []);
const afterRelease = orderStock(desiredOrders, stock52, released);
assert.deepEqual(afterRelease.tickets.map(({lines}) => assignedStockKg(lines[0])), [[], []]);
close(afterRelease.stock.get(boliviaId)[0].available, 5.2);
assert.deepEqual(orderStock(desiredOrders, stock52, {...stockMode, overrides: [override]}).tickets
  .map(({lines}) => assignedStockKg(lines[0])), [[], []]);
const savedRelease = restorePlanning(JSON.parse(JSON.stringify({...stock52, orders: desiredOrders, portioningStock: released})));
assert.deepEqual(orderStock(savedRelease.orders, savedRelease.planning, savedRelease.portioningStock).tickets
  .map(({lines}) => assignedStockKg(lines[0])), [[], []]);
const extraStock = addCurrentStock(stock52, [{...olderBolivia, quantity: 3}]);
assert.deepEqual(orderStock(desiredOrders, extraStock, released).tickets.map(({lines}) => assignedStockKg(lines[0])), [[], [3]]);

const twiceBolivia = replaceCurrentStock(noRoasterTarget, [
  {...olderBolivia, quantity: 6},
  {...olderBolivia, date: '2026-12-17', number: '1483', quantity: 3},
]);
let scopedStock = {automatic: false, overrides: [], retained: []};
let allocations = orderStock(desiredOrders, twiceBolivia, scopedStock);
const portion = (ticket, lot) => portioningStockFromLot(allocations.tickets[ticket].lines[0], allocations.stock.get(boliviaId)[lot]);
assert.equal(stockPortionWeight(portion(0, 0).portions), 6);
assert.equal(stockPortionWeight(portion(0, 1).portions), 3);
scopedStock = updatePortioningStock(scopedStock, allocations, smallBolivia.name, boliviaId, [portion(1, 0)]);
allocations = orderStock(desiredOrders, twiceBolivia, scopedStock);
assert.equal(stockPortionWeight(portion(0, 0).portions), 3);
scopedStock = updatePortioningStock(scopedStock, allocations, nine.name, boliviaId, [portion(0, 0)]);
allocations = orderStock(desiredOrders, twiceBolivia, scopedStock);
assert.equal(portion(0, 0), null);
scopedStock = updatePortioningStock(scopedStock, allocations, smallBolivia.name, boliviaId, []);
allocations = orderStock(desiredOrders, twiceBolivia, scopedStock);
assert.deepEqual(assignedStockKg(allocations.tickets[0].lines[0]), [3]);
assert.equal(stockPortionWeight(portion(0, 0).portions), 3);
assert.equal(allocations.stock.get(boliviaId)[1].available, 3);
const datedEntry = {date: olderBolivia.date, number: olderBolivia.number};
const dateCorrection = {date: '2026-12-17', number: '1481'};
const boliviaStockFor = planning => planning.products.find(({id}) => id === boliviaId);
const increasedLot = editCurrentStockEntry(stock52, boliviaId, datedEntry, {...datedEntry, quantity: 5.2}, 1.8);
close(boliviaStockFor(increasedLot).stock, 7);
const correctedLot = editCurrentStockEntry(increasedLot, boliviaId, datedEntry, {...dateCorrection, quantity: 7});
assert.deepEqual(boliviaStockFor(correctedLot).stockLots, [{...dateCorrection, quantity: 7}]);
assert.equal(undatedCurrentStock(boliviaStockFor(correctedLot)), 0);
assert.throws(() => editCurrentStockEntry(correctedLot, boliviaId, dateCorrection, {...dateCorrection, quantity: 7}, -8), /0 kg o más/);
assert.throws(() => editCurrentStockEntry(correctedLot, boliviaId, undefined, {...dateCorrection, quantity: 1}), /Ya hay una fila/);
assert.throws(() => editCurrentStockEntry(correctedLot, boliviaId, undefined, {date: '', number: '', quantity: 1}), /fecha válida/);
const withUndated = addCurrentStock(stock52, [{productId: boliviaId, quantity: 2}]);
const identified = editCurrentStockEntry(withUndated, boliviaId, {date: '', number: ''}, {...dateCorrection, quantity: 2});
assert.equal(boliviaStockFor(identified).stock, boliviaStockFor(withUndated).stock);
assert.equal(undatedCurrentStock(boliviaStockFor(identified)), 0);
const correctedAssignment = renamePortioningStockLot(manualStock, boliviaId, datedEntry, dateCorrection);
assert.deepEqual(orderStock([nine], correctedLot, correctedAssignment).tickets[0].lines[0].lots,
  [{...dateCorrection, portions: [{unit: 3, quantity: 1}]}]);
const legacyPrecision = structuredClone(datedPlanning);
Object.assign(boliviaStockFor(legacyPrecision), {
  stock: 20.400000000000006, stockLots: [{...datedEntry, quantity: 20.400000000000006}],
});
const correctedPrecision = validate(legacyPrecision);
assert.equal(boliviaStockFor(correctedPrecision).stock, 20.41);
assert.equal(boliviaStockFor(correctedPrecision).stockLots[0].quantity, 20.41);
assert.equal(undatedCurrentStock(boliviaStockFor(correctedPrecision)), 0);
const fractions = replaceCurrentStock(seed, [0.07, 0.1, 0.2].map(quantity => ({productId: boliviaId, ...datedEntry, quantity})));
assert.equal(boliviaStockFor(fractions).stock, 0.37);
assert.deepEqual(boliviaStockFor(rebuildOrderGrid(fractions, validateOrders([nine], fractions))).stockLots,
  boliviaStockFor(fractions).stockLots);
assert.equal(boliviaStockFor(startProduction(fractions, '2026-12-21')).stock, 0);
const componentLots = [
  {productId: 4, quantity: 2, date: '2026-12-16', number: '1480'},
  {productId: 3, quantity: 10, date: '2026-12-16', number: '1480'},
  {productId: 2, quantity: 20, date: '2026-12-16', number: '1480'},
];
const blendOrders100 = [{name: 'Blend de 100 kg', lines: [{productId: 1, quantity: 100}]},
  {name: 'Caturra directo', lines: [{productId: 3, quantity: 6}]}];
const blendPlanning = replaceCurrentStock(noRoasterTarget, componentLots);
const splitBlend = (planning = blendPlanning, settings = stockMode, edits = [], inputOrders = blendOrders100) =>
  allocateFraccionado(planning, validateOrders(inputOrders, planning), settings, {}, edits, portioningDay);
const composition = splitBlend();
const [dailyBlend, olderBlend] = composition.blends[0].rows;
assert.equal(dailyBlend.weight, 80);
assert.equal(olderBlend.weight, 20);
assert.equal(olderBlend.date, '');
assert.equal(olderBlend.number, '');
assert.deepEqual(olderBlend.components.map(({assigned}) => assigned[0].quantity), [10, 8, 2]);
assert.deepEqual(dailyBlend.components.map(({assigned}) => assigned[0]?.quantity ?? 0), [10, 2, 0]);
assert.deepEqual(dailyBlend.components.map(({today}) => today), [30, 30, 8]);
assert.equal(dailyBlend.warning, 0);
assert.deepEqual(composition.tickets[1].lines[0].lots, []);
const labeledStockBlend = {1: {lots: [], stock: {date: '', number: '01483'}}};
const labeledBackup = restorePlanning({...blendPlanning, orders: blendOrders100, portioningBlends: labeledStockBlend, portioningStock: stockMode});
const labeledRows = allocateFraccionado(labeledBackup.planning, labeledBackup.orders, labeledBackup.portioningStock,
  labeledBackup.portioningBlends, labeledBackup.blendComponentStock, portioningDay).blends[0].rows;
assert.equal(labeledRows[1].number, '01483');
assert.equal(labeledRows[1].date, '');
assert.equal(labeledRows[1].weight, olderBlend.weight);
const extraBrasil = addCurrentStock(blendPlanning, [{...componentLots[2], quantity: 1}]);
close(splitBlend(extraBrasil).blends[0].rows[0].warning, .1625);
const heldOrders = retainPortioningOrderStock(stockMode, composition, 3);
const releasedComponent = updateBlendComponentStock(composition, 1, 'day', 3, []);
const releasedBlend = splitBlend(blendPlanning, heldOrders, releasedComponent);
assert.equal(releasedBlend.stock.get(3)[0].available, 2);
assert.deepEqual(releasedBlend.tickets[1].lines[0].lots, []);
assert.deepEqual(releasedBlend.blends[0].rows[0].components.find(({id}) => id === 3).assigned, []);
const restoredComponent = updateBlendComponentStock(releasedBlend, 1, 'day', 3, [{date: '2026-12-16', number: '1480', quantity: 2}]);
assert.equal(splitBlend(blendPlanning, heldOrders, restoredComponent).stock.get(3)[0].available, 0);
const componentSnapshot = JSON.parse(JSON.stringify({...blendPlanning, orders: blendOrders100, blendComponentStock: restoredComponent, portioningStock: stockMode}));
assert.deepEqual(restorePlanning(componentSnapshot).blendComponentStock, restoredComponent);

const twoBlends = structuredClone(blendPlanning);
twoBlends.products.push({...twoBlends.products[0], id: 12, name: 'Blend Navidad'});
const differentOrder = [
  {name: 'Navidad primero en pedidos', lines: [{productId: 12, quantity: 100}]},
  ...blendOrders100,
];
const priorityBlend = splitBlend(validate(twoBlends), stockMode, [], differentOrder);
assert.deepEqual(priorityBlend.blends.map(({id, rows}) => [id, rows.find(({key}) => key === 'stock').weight]), [[1, 20], [12, 0]]);
const preparedBlend = addCurrentStock(blendPlanning, [{productId: 1, quantity: 5, date: '2026-12-15', number: '1477'}]);
assert.equal(splitBlend(preparedBlend).blends[0].total, 95);
assert.deepEqual(assignedStockKg(splitBlend(preparedBlend).tickets[0].lines[0]), [5]);

const roasterPlanning = {...noRoasterTarget, products: noRoasterTarget.products.map(product =>
  product.id === 1 ? {...product, target: 80} : product)};
const restock = (planning, orders = [], stock = stockMode) =>
  allocateFraccionado(planning, validateOrders(orders, planning), stock, {}, [], portioningDay);
const undatedRestock = restock(replaceCurrentStock(roasterPlanning, [{productId: 1, quantity: 40}]));
assert.equal(undatedRestock.blends[0].total, 40);
const [roasterTicket] = undatedRestock.tickets;
assert.equal(roasterTicket.name, 'Stock tostador');
assert.equal(roasterTicket.lines[0].total, 80);
assert.equal(roasterTicket.lines[0].undated, 40);
assert.equal(roasterTicket.lines[0].left.get(0), 40);
const datedBlendLot = {productId: 1, quantity: 40, date: '2026-12-15', number: '1477'};
const datedRestockPlanning = replaceCurrentStock(roasterPlanning, [datedBlendLot]);
const datedRestock = restock(datedRestockPlanning);
assert.equal(datedRestock.blends[0].total, 40);
assert.deepEqual(assignedStockKg(datedRestock.tickets[0].lines[0]), [40]);
const customerBlend = {name: 'Stock tostador', lines: [{productId: 1, quantity: 5}]};
const sharedRestock = restock(datedRestockPlanning, [customerBlend]);
assert.deepEqual(sharedRestock.tickets.map(ticket => assignedStockKg(ticket.lines[0])), [[35], [5]]);
assert.equal(sharedRestock.blends[0].total, 45);
const manualRestock = updatePortioningStock(stockMode, sharedRestock, sharedRestock.tickets[0].key, 1, []);
const reopenedRestock = restorePlanning(JSON.parse(JSON.stringify({
  ...datedRestockPlanning, orders: [customerBlend], portioningStock: manualRestock,
})));
assert.deepEqual(reopenedRestock.portioningStock, manualRestock);
assert.deepEqual(restock(reopenedRestock.planning, reopenedRestock.orders, reopenedRestock.portioningStock)
  .tickets.map(ticket => assignedStockKg(ticket.lines[0])), [[], [5]]);

const restockTemplate = generateRoasterStockOrder(roasterPlanning);
const blendBag = roasterPlanning.orderProducts.find(product => product.ingredientId === 1 && product.weight === 0.25);
const editedRestock = {...rebuildOrderGrid(roasterPlanning, []), roasterStockOrder: {
  enabled: true,
  lines: [{...restockTemplate.lines[0], quantity: 5}, {...blendBag, productId: blendBag.id, quantity: 4}],
}};
assert.equal(orderBalances(editedRestock).find((_, index) => editedRestock.products[index].id === 1).direct, 6);
assert.equal(restock(editedRestock).tickets[0].lines[0].total, 6);
const undatedEditedRestock = restock(replaceCurrentStock(editedRestock, [{productId: 1, quantity: 6}]));
assert.equal(undatedEditedRestock.tickets[0].lines[0].undated, 5);
assert.equal(undatedEditedRestock.tickets[0].lines[0].left.get(0.25), 4);
const inactiveRestock = {...editedRestock, roasterStockOrder: {...editedRestock.roasterStockOrder, enabled: false}, orders: [customerBlend]};
const inactiveBackup = restorePlanning(JSON.parse(JSON.stringify(inactiveRestock)));
assert.equal(inactiveBackup.planning.roasterStockOrder.enabled, false);
assert.deepEqual(inactiveBackup.planning.roasterStockOrder.lines.map(({quantity}) => quantity), [5, 4]);
assert.deepEqual(restock(inactiveBackup.planning, inactiveBackup.orders).tickets.map(({lines}) => lines[0].total), [5]);
assert.deepEqual(inactiveBackup.orderPrint, suggestOrderPrint(roasterPlanning, inactiveBackup.orders).slice(1));

const unassigned = {version: 2, automatic: false, overrides: []};
function currentFraccionado(planning, rawOrders, {portioningStock = unassigned, blendComponentStock = [], fill = false} = {}) {
  return allocateFraccionado(planning, validateOrders(rawOrders, planning), portioningStock, {}, blendComponentStock, portioningDay, fill);
}

const brazilOrder = {name: 'Brasil directo', lines: [{productId: 2, quantity: 10}]};
const largeBlendOrders = [blendOrders100[0], brazilOrder];
const scarceCaturra = replaceCurrentStock(noRoasterTarget, componentLots.map(lot => ({...lot, quantity: lot.productId === 3 ? 3 : lot.quantity})));
const initialFraccionado = currentFraccionado(scarceCaturra, largeBlendOrders);
const filledFraccionado = currentFraccionado(scarceCaturra, largeBlendOrders, {fill: true});
const initialBrazil = initialFraccionado.stockSummary.find(({id}) => id === 2);
assert.equal(initialBrazil.pending, 60);
assert.equal(initialBrazil.assignable, 20);
assert.equal(initialFraccionado.tickets[1].lines[0].lots.length, 0);
assert.deepEqual(initialFraccionado.blends[0].rows.map(({key}) => key), ['day']);
assert.deepEqual(initialFraccionado.blends[0].rows[0].components.map(({today}) => today), [50, 40, 10]);
const [filledDay] = filledFraccionado.blends[0].rows;
assert.equal(filledDay.warning, 0);
assert.deepEqual(filledDay.components.map(({assigned}) => assigned[0].quantity), [10.5, 3, 1.5]);
assert.deepEqual(assignedStockKg(filledFraccionado.tickets[1].lines[0]), [9.5]);
const filledSettings = confirmPortioningStock(filledFraccionado);
const backupWithAssignments = restorePlanning({...scarceCaturra, orders: largeBlendOrders, ...filledSettings});
const filledAgain = currentFraccionado(backupWithAssignments.planning, backupWithAssignments.orders, backupWithAssignments);
assert.deepEqual(filledAgain.blends, filledFraccionado.blends);
assert.deepEqual(filledAgain.tickets, filledFraccionado.tickets);

const smallBlendOrders = [{name: 'Blend de 20 kg', lines: [{productId: 1, quantity: 20}]}];
const brazilSeven = replaceCurrentStock(noRoasterTarget, [{...componentLots[2], quantity: 7}]);
let stagedAssignments = [];
for (const [expectedAdd, expectedTotal] of [[1.5, 1.5], [1.5, 3], [4, 7]]) {
  const allocation = currentFraccionado(brazilSeven, smallBlendOrders, {blendComponentStock: stagedAssignments});
  const [blend] = allocation.blends;
  const [row] = blend.rows;
  const brazil = row.components.find(({id}) => id === 2);
  const lot = allocation.stock.get(2)[0];
  assert.equal(blendStockAddition(row, brazil, lot, portioningDay), expectedAdd);
  brazil.assigned = [{date: lot.date, number: lot.number, quantity: expectedTotal}];
  stagedAssignments = saveBlendAllocations(blend, [row]);
}
const overLimit = currentFraccionado(brazilSeven, smallBlendOrders, {blendComponentStock: stagedAssignments});
assert.equal(overLimit.blends[0].rows[0].warning, .35);
assert.equal(overLimit.assignedKg.get(2), 7);

const brazilAndPrepared = addCurrentStock(brazilSeven, [{...componentLots[2], productId: 1, quantity: 10}]);
const netBlend = currentFraccionado(brazilAndPrepared, smallBlendOrders, {fill: true});
assert.equal(netBlend.blends[0].total, 10);
assert.equal(netBlend.stockSummary.find(({id}) => id === 2).pending, 3.5);

const bagStock = replaceCurrentStock(noRoasterTarget, [{...olderBolivia, quantity: 7}]);
assert.equal(currentFraccionado(bagStock, [nine]).stockSummary[0].assignable, 7);
assert.deepEqual(assignedStockKg(currentFraccionado(bagStock, [nine], {fill: true}).tickets[0].lines[0]), [6]);

const roastDemand = rebuildOrderGrid(scarceCaturra, validateOrders(largeBlendOrders, scarceCaturra));
const brazilOrigin = scarceCaturra.products.find(({id}) => id === 2).coffeeId;
const kilosToRoast = allocation => calculateRoast(roastDemand, allocation).coffees.find(({id}) => id === brazilOrigin).roasted;
assert.equal(kilosToRoast(initialFraccionado), 60);
assert.equal(kilosToRoast(filledAgain), 40);
const currentUndated = currentFraccionado(replaceCurrentStock(roasterPlanning, [{productId: 1, quantity: 40}]), [], {fill: true});
assert.equal(currentUndated.stockSummary[0].assignable, 40);
assert.equal(currentUndated.tickets[0].lines[0].undated, 0);
assert.equal(currentUndated.blends[0].total, 80);
assert.deepEqual(startProduction(inactiveRestock, '2026-12-21').roasterStockOrder, restockTemplate);

const ticketPlanning = {...brazilSeven, lots: brazilSeven.lots.map(lot => ({...lot, date: portioningDay, number: '1499'}))};
const ticketOrders = validateOrders([brazilOrder], ticketPlanning);
const ticketAllocation = currentFraccionado(ticketPlanning, ticketOrders, {fill: true});
const [lotPrintTicket] = portioningPrintTickets(ticketPlanning, ticketAllocation, portioningDay);
assert.equal(lotPrintTicket.date, portioningDay);
assert.equal(lotPrintTicket.lines.length, 1);
assert.deepEqual(lotPrintTicket.lines[0].lots.map(({date, number, weight}) => [date, number, weight]), [
  ['2026-12-16', '1480', 7], [portioningDay, '1499', 3],
]);
const ticketSnapshot = {...ticketPlanning, orders: ticketOrders, ...confirmPortioningStock(ticketAllocation)};
const ticketEdits = {'0': {name: 'Otro encabezado', date: '2026-12-19', enabled: false}, '0:0:1': {number: '1500', weight: 3.25}};
const editedTickets = syncPortioningPrint(restorePlanning({...ticketSnapshot, portioningPrint: {...settings, ticketEdits}}), portioningDay);
assert.deepEqual(editedTickets.ticketEdits, ticketEdits);
assert.deepEqual(syncPortioningPrint(restorePlanning({...ticketSnapshot, portioningPrint: editedTickets}), portioningDay), editedTickets);
const newTicketDate = {...ticketSnapshot, lots: ticketSnapshot.lots.map(lot => ({...lot, date: '2026-12-19'})), portioningPrint: editedTickets};
assert.deepEqual(syncPortioningPrint(restorePlanning(newTicketDate), portioningDay), settings);
assert.throws(() => validatePortioningPrint({ticketEdits: {'0:0': {date: '2026-02-30'}}}), /pedidos editados/);

const [labelGroup] = portioningLabels([{name: 'Lalero', lines: [
  {id: 1, name: 'Blend Delirante', quantity: 11},
  {id: 2, name: 'Brasil', quantity: 13},
  {id: 6, name: 'Bolivia', quantity: 10},
]}], settings);
assert.deepEqual(labelGroup.labels.map(({weight, enabled}) => [weight, enabled]), [
  [10, true], [1, false], [10, true], [3, true], [10, true],
]);
const [decimalLabels] = portioningLabels([{name: 'Decimal', lines: [
  {id: 6, name: 'Bolivia', quantity: .1 + .2},
]}], validatePortioningPrint({minimum: .1, maximum: .1}));
assert.deepEqual(decimalLabels.labels.map(({weight, enabled}) => [weight, enabled]), [
  [.1, true], [.1, true], [.1, true],
]);
const manualSelection = {...settings, selections: {[labelGroup.labels[1].key]: true}};
const printBackup = {...mixedGrid, orders: [mixedOrder], portioningPrint: manualSelection};
assert.deepEqual(restorePlanning(JSON.parse(JSON.stringify(printBackup))).portioningPrint, manualSelection);
assert.deepEqual(startProduction(printBackup, '2026-12-12').portioningPrint, settings);
assert.throws(() => validatePortioningPrint({maximum: 0}), /máximo mayor/);
const printDay = '2026-12-12';
const portioningPrintState = restorePlanning({...mixedGrid, orders: [mixedOrder]});
const printTickets = portioningOrders(portioningPrintState.planning, portioningPrintState.orders);
const originalLabel = portioningLabels(printTickets, settings)[0].labels[0];
const revisedLabel = {coffee: 'Café editado', weight: 3.75};
const addedLabel = {coffee: 'Café agregado', weight: 0.75};
const customizedPrint = syncPortioningPrint({...portioningPrintState, portioningPrint: {
  ...settings, selections: {[originalLabel.key]: false}, edits: {[originalLabel.key]: revisedLabel},
  manual: [addedLabel, {coffee: '', weight: null}],
}}, printDay);
const printReload = restorePlanning(JSON.parse(JSON.stringify({...mixedGrid, orders: [mixedOrder], portioningPrint: customizedPrint})));
assert.deepEqual(syncPortioningPrint(printReload, printDay), customizedPrint);
const revisedGroups = portioningLabels(printTickets, printReload.portioningPrint);
assert.deepEqual(revisedGroups[0].labels[0], {...revisedLabel, key: originalLabel.key, enabled: false});
assert.deepEqual(revisedGroups.at(-1).labels[0], {...addedLabel, key: 'manual:0', enabled: true, manualIndex: 0});
assert.equal(revisedGroups.at(-1).labels[1].weight, null);
assert.deepEqual(syncPortioningPrint({...printReload, orders: [{...printReload.orders[0], number: 23}]}, printDay), customizedPrint);
assert.deepEqual(syncPortioningPrint({...printReload, planning: addCurrentStock(printReload.planning,
  [{...olderBolivia, date: printDay, quantity: 1}])}, printDay), settings);
assert.deepEqual(syncPortioningPrint({...printReload, orders: []}, printDay), settings);
const withNewPrintLot = {...printReload.planning, lots: printReload.planning.lots.map(lot => ({...lot, date: printDay, number: '2300'}))};
assert.deepEqual(syncPortioningPrint({...printReload, planning: withNewPrintLot}, printDay), settings);
const editablePrint = [
  {name: 'Pedido editado', lines: [
    {name: 'Ítem sin catálogo', quantity: 3.5, unit: 'cajas'},
    {name: 'A confirmar', quantity: null, unit: ''},
  ]},
  {name: '', lines: []},
];
assert.deepEqual(restorePlanning({...mixedGrid, orders: [mixedOrder], orderPrint: editablePrint}).orderPrint, editablePrint);
assert.deepEqual(restorePlanning({...mixedGrid, orders: [mixedOrder], orderPrint: []}).orderPrint, []);
assert.throws(() => restorePlanning({...mixedGrid, orders: [mixedOrder], orderPrint: [{
  ...printOnlyOrder, lines: [{...printOnlyOrder.lines[0], quantity: -1}],
}]}), /cantidades/);
assert.deepEqual(
  suggestOrderPrint(customPrint.planning, customPrint.orders),
  savedMixed.orderPrint,
);
assert.deepEqual(startProduction(savedMixed.planning, '2026-12-12').orderProducts, savedMixed.planning.orderProducts);
const noPackages = validate({...seed, orderProducts: []});
assert.equal(noPackages.orderProducts.length, seed.products.length);
assert.ok(noPackages.orderProducts.every(({kind}) => kind === 'bulk'));

const editedBulk = {...boliviaBulk, name: 'Bolivia de la casa', active: false, customName: true};
const updatedIngredients = validate({...seed,
  products: seed.products.map(product => product.id === 6 ? {...product, name: 'Bolivia nuevo'} : product),
  origins: seed.origins.map(origin => origin.id === 5 ? {...origin, name: 'Bolivia nuevo'} : origin),
  orderProducts: seed.orderProducts.map(product => product.id === editedBulk.id ? editedBulk : product),
});
assert.deepEqual(updatedIngredients.orderProducts.find(({id}) => id === editedBulk.id), editedBulk);
const resetBulkName = validate({...updatedIngredients, orderProducts: updatedIngredients.orderProducts.map(product =>
  product.id === editedBulk.id ? {...product, customName: false} : product)});
assert.equal(resetBulkName.orderProducts.find(({id}) => id === editedBulk.id).name, 'Bolivia nuevo Granel');
assert.equal(resetBulkName.orderProducts.find(({id}) => id === editedBulk.id).active, false);

const entered = {name: 'Pedido nuevo', lines: [
  {productId: 7, quantity: 2.5},
  {productId: 1, quantity: 4},
  {productId: 7, quantity: .5},
]};
const independentGrid = structuredClone(seed);
independentGrid.destinations.push('Columna manual');
independentGrid.products.forEach(product => product.orders.push(0));
independentGrid.products[0].orders[0] = 5;
independentGrid.products[0].stock = 3;
const savedOrders = validateOrders([...migratedOrders, entered], independentGrid);
const reopened = restorePlanning(JSON.parse(JSON.stringify({
  ...independentGrid, orders: savedOrders, totalsStale: true,
})));
assert.deepEqual(reopened.orders.at(-1), validateOrders([entered], independentGrid)[0]);
assert.equal(reopened.totalsStale, true);
assert.deepEqual(reopened.planning, independentGrid);
const rebuilt = rebuildOrderGrid(reopened.planning, reopened.orders);
assert.deepEqual(rebuilt.destinations, [...seed.destinations, entered.name]);
assert.deepEqual(rebuilt.products[0].orders, [0, 18, 0, 4]);
assert.deepEqual(rebuilt.products.find(({id}) => id === 7).orders, [0, 6, 3, 3]);
assert.equal(rebuilt.products[0].stock, 3);
assert.equal(restorePlanning({...rebuilt, orders: savedOrders, totalsStale: false}).totalsStale, false);
assert.equal(restorePlanning({...independentGrid, orders: migratedOrders, totalsStale: false}).totalsStale, false);
assert.equal(restorePlanning({...independentGrid, orders: savedOrders}).totalsStale, true);

const stockBefore = structuredClone(rebuilt);
stockBefore.products.find(({id}) => id === 2).stock = 10;
const stockLines = [{productId: 2, quantity: 3}, {productId: 2, quantity: 5}];
const stockFor = (planning, id) => planning.products.find(product => product.id === id).stock;
assert.equal(stockFor(addCurrentStock(stockBefore, stockLines.slice(0, 1)), 2), 13);
const newStock = validate(addCurrentStock(stockBefore, [...stockLines, {productId: 7, quantity: 2.5}]));
assert.equal(stockFor(newStock, 2), 18);
assert.equal(stockFor(newStock, 7), 2.5);
assert.equal(stockFor(stockBefore, 2), 10);
assert.deepEqual(newStock.products.filter(({id}) => ![2, 7].includes(id)),
  stockBefore.products.filter(({id}) => ![2, 7].includes(id)));
assert.deepEqual(newStock.products.map(({stock, ...product}) => product),
  stockBefore.products.map(({stock, ...product}) => product));
assert.deepEqual(rebuildOrderGrid(newStock, savedOrders), newStock);
assert.deepEqual(addCurrentStock(newStock, []), newStock);
const stockAfterReload = restorePlanning(JSON.parse(JSON.stringify(newStock))).planning;
assert.equal(stockFor(addCurrentStock(stockAfterReload, stockLines.slice(0, 1)), 2), 21);

const replacement = validate(replaceCurrentStock(newStock, stockLines));
assert.deepEqual(replacement.products.map(({id, stock}) => [id, stock]),
  newStock.products.map(({id}) => [id, id === 2 ? 8 : 0]));
assert.deepEqual(replacement.products.map(({stock, ...product}) => product),
  newStock.products.map(({stock, ...product}) => product));
assert.ok(replaceCurrentStock(replacement, []).products.every(({stock}) => stock === 0));

const emptyGrid = rebuildOrderGrid(blendFixture, []);
const withdrawal = addCurrentStock(emptyGrid, [{productId: 2, quantity: -3}]);
assert.equal(stockFor(withdrawal, 2), 7);
const overdrawn = addCurrentStock(withdrawal, [{productId: 2, quantity: -10}]);
const restoredWithdrawal = restorePlanning(JSON.parse(JSON.stringify(overdrawn))).planning;
assert.equal(stockFor(restoredWithdrawal, 2), -3);
assert.equal(calculateRoast(restoredWithdrawal).coffees[0].roasted, 3);
assert.throws(() => validateOrders([{name: 'Pedido negativo', lines: [{productId: 2, quantity: -3}]}], emptyGrid));

const live = calculateRoast(seed).coffees;
const initialPlan = suggestRoastPlan(live);
const brasil = live[0];
assert.equal(initialPlan[0].batches, 8);
const manual = [roastChoice(brasil, 7), ...initialPlan.slice(1)];
const originalCard = roastCards(live, manual)[0];
assert.equal(originalCard.plannedBatches, 7);
assert.equal(originalCard.needsReview, false);
close(originalCard.difference, -1.86);
assert.throws(() => roastChoice(brasil, 3.1), /entera/);
assert.throws(() => roastChoice(brasil, -1), /entera/);
assert.equal(suggestRoastPlan([{...brasil, batches: 3.0000000000000004}])[0].batches, 3);

const pending = restorePlanning({...seed, orders: savedOrders, roastPlan: manual, totalsStale: true});
assert.deepEqual(roastCards(calculateRoast(pending.planning).coffees, pending.roastPlan)[0], originalCard);
assert.equal(pending.roastPlanStale, false);
const baseRegenerated = restorePlanning({...rebuilt, orders: savedOrders, roastPlan: manual, totalsStale: false, roastPlanStale: true});
assert.equal(baseRegenerated.totalsStale, false);
assert.equal(baseRegenerated.roastPlanStale, true);
assert.deepEqual(baseRegenerated.roastPlan, manual);
assert.throws(() => restorePlanning({...seed, roastPlanStale: 'true'}), /estado del plan de tueste/);
const changedNeed = calculateRoast(added).coffees;
const revisedCard = roastCards(changedNeed, manual)[0];
assert.equal(revisedCard.plannedBatches, 7);
assert.equal(revisedCard.needsReview, true);
close(revisedCard.difference, -11.86);
assert.equal(suggestRoastPlan(changedNeed)[0].batches, 9);
const afterReload = restorePlanning(JSON.parse(JSON.stringify({...added, roastPlan: manual})));
assert.deepEqual(afterReload.roastPlan, manual);
assert.equal(roastCards(calculateRoast(afterReload.planning).coffees, afterReload.roastPlan)[0].needsReview, true);

const withAddedBatches = addRoastBatches(live, initialPlan, ' brasil bob-o-link ', 2);
assert.equal(withAddedBatches.length, initialPlan.length);
assert.equal(withAddedBatches[0].batches, initialPlan[0].batches + 2);
const withUnplannedCoffee = addRoastBatches(live, withAddedBatches, 'Colombia Decaf', 1);
const decafCard = roastCards(live, withUnplannedCoffee).find(({name}) => name === 'Colombia Decaf');
assert.equal(decafCard.batches, 0);
assert.equal(decafCard.plannedBatches, 1);
assert.ok(decafCard.difference > 0);

const once = addRoastBatches(live, withUnplannedCoffee, 'Lalala prueba', 2);
const withCustomRoast = addRoastBatches(live, once, 'lalala prueba', 1);
assert.deepEqual(roastCards(live, withCustomRoast).at(-1), {
  name: 'Lalala prueba', batches: 0, plannedBatches: 3, difference: null, needsReview: false,
});
const {planning: customPlanning, ...customState} = restorePlanning({...seed, roastPlan: withCustomRoast});
assert.deepEqual(customState.roastProduction.rows.at(-1), {coffee: 'Lalala prueba', batch: null, batches: 3});
assert.equal(customState.roastLabels.filter(({coffee1, coffee2}) => coffee1 === 'LALALA' && coffee2 === 'PRUEBA').length, 3);
const customSnapshot = JSON.parse(JSON.stringify({...customPlanning, ...customState}));
const reloadedCustom = restorePlanning(customSnapshot);
assert.deepEqual(reloadedCustom.roastPlan, withCustomRoast);
assert.deepEqual(reloadedCustom.roastProduction, customState.roastProduction);
const editedCustom = setRoastChoice(withCustomRoast, roastChoice('Lalala prueba', 0));
assert.equal(roastCards(live, editedCustom).at(-1).plannedBatches, 0);
assert.ok(!restorePlanning({...seed, roastPlan: editedCustom}).roastProduction.rows.some(({coffee}) => coffee === 'Lalala prueba'));
assert.ok(startProduction(customSnapshot, '2026-12-19').roastPlan.every(({coffeeId}) => coffeeId !== undefined));
assert.throws(() => addRoastBatches(live, initialPlan, 'Lalala', 0), /mayor que cero/);
assert.throws(() => restorePlanning({...seed, roastPlan: [...withCustomRoast, {name: 'LALALA PRUEBA', batches: 1}]}), /plan de bachas/);

const oldBackup = restorePlanning({...originalSeed, roastPlan: manual, orders: migratedOrders, totalsStale: false});
assert.deepEqual(oldBackup.planning.lots, [{id: 1, name: 'General', number: '', date: ''}]);
assert.ok(productLots(oldBackup.planning).every(({lot}) => lot.name === 'General'));

const withLots = structuredClone(oldBackup.planning);
withLots.lots.push(
  {id: 2, name: 'Blend D!', number: '001469', date: '2026-12-06'},
  {id: 3, name: 'Microlote', number: '1470', date: '2026-12-07'},
);
withLots.lots[0].number = '1468';
withLots.lots[0].date = '2026-12-08';
withLots.products[0].lotId = 2;
withLots.origins[1].lotId = 3;
const lotsAfterReload = restorePlanning(JSON.parse(JSON.stringify({...withLots, roastPlan: manual, orders: migratedOrders})));
const lotsByProduct = new Map(productLots(lotsAfterReload.planning).map(({product, lot}) => [product.name, lot]));
assert.equal(lotsByProduct.get('Brasil Bob-O-Link').number, '1468');
assert.equal(lotsByProduct.get('Blend Delirante').number, '001469');
assert.equal(lotsByProduct.get('Perú Caturra').date, '2026-12-07');
assert.deepEqual(lotsAfterReload.roastPlan, manual);
const brazilBatches = manual.find(({coffeeId}) => coffeeId === 1).batches;
assert.equal(lotsAfterReload.roastLabels.length, manual.reduce((total, {batches}) => total + batches, 0));
assert.deepEqual(lotsAfterReload.roastLabels.filter(({coffee2}) => coffee2 === 'BOB-O-LINK'),
  Array.from({length: brazilBatches}, () => ({coffee1: 'BRASIL', coffee2: 'BOB-O-LINK', date: '08/12/2026', lot: '1468'})));
assert.ok(lotsAfterReload.roastLabels.every(({date, lot}) => date === '08/12/2026' && lot === '1468'));
const brazilFive = {...manual.find(({coffeeId}) => coffeeId === 1), batches: 5};
const legacyPrint = restorePlanning({...withLots, roastPlan: [brazilFive]});
assert.equal(legacyPrint.roastLabels.length, 5);
assert.deepEqual(legacyPrint.roastProduction, {
  date: '2026-12-08', lot: '1468', rows: [{coffee: 'Brasil Bob-O-Link', batch: 12, batches: 5}],
});
const customProduction = {
  date: '2026-12-09', lot: '001470', rows: [{coffee: 'Perú manual', batch: 10.5, batches: 2}],
};
assert.deepEqual(restorePlanning({...withLots, roastProduction: customProduction}).roastProduction, customProduction);
assert.throws(() => restorePlanning({...withLots, roastProduction: {...customProduction, rows: [
  {...customProduction.rows[0], batches: 1.5},
]}}), /impresión de producción/);
const customLabels = [{coffee1: 'Perú manual', coffee2: '', date: '09/12/2026', lot: '001470'}];
assert.deepEqual(restorePlanning({...withLots, roastLabels: customLabels}).roastLabels, customLabels);
assert.deepEqual(restorePlanning({...withLots, roastLabels: []}).roastLabels, []);
assert.throws(() => restorePlanning({...withLots, roastLabels: [{...customLabels[0], lot: 1470}]}), /etiquetas de tueste/);
assert.deepEqual(calculate(lotsAfterReload.planning), c);
assert.deepEqual(validate(addCurrentStock(lotsAfterReload.planning, [])).lots, withLots.lots);
assert.throws(() => validate({...withLots, lots: withLots.lots.slice(1)}), /General/);
assert.throws(() => validate({...withLots, lots: withLots.lots.slice(0, 2)}), /Elegí un lote/);
assert.throws(() => validate({...withLots, lots: [...withLots.lots, {id: 4, name: 'general'}]}), /nombres únicos/);
assert.throws(() => validate({...withLots, lots: [{...withLots.lots[0], date: '2026-02-30'}, ...withLots.lots.slice(1)]}), /fecha válida/);

assert.equal(productionDate(new Date('2026-12-12T02:59:59Z')), '2026-12-11');
assert.equal(productionDate(new Date('2026-12-12T03:00:00Z')), '2026-12-12');
const reset = startProduction(withLots, '2026-12-12');
assert.deepEqual(reset.orders, []);
assert.deepEqual(reset.orderPrint, suggestOrderPrint(withLots, []));
assert.deepEqual(reset.destinations, []);
assert.ok(reset.products.every(({stock, orders}) => stock === 0 && orders.length === 0));
assert.deepEqual(reset.products.map(({target}) => target), withLots.products.map(({target}) => target));
assert.deepEqual(reset.lots, withLots.lots.map(lot => ({...lot, number: '', date: '2026-12-12'})));
assert.deepEqual(productLots(reset).map(({lot}) => lot.id), productLots(withLots).map(({lot}) => lot.id));
assert.ok(reset.roastPlan.length > 0);
assert.equal(reset.roastLabels.length, reset.roastPlan.reduce((total, {batches}) => total + batches, 0));
assert.ok(reset.roastLabels.every(({date, lot}) => date === '12/12/2026' && lot === ''));
assert.equal(reset.roastProduction.date, '2026-12-12');
assert.equal(reset.roastProduction.lot, '');
assert.equal(reset.roastProduction.rows.reduce((total, {batches}) => total + batches, 0), reset.roastLabels.length);
assert.ok(roastCards(calculateRoast(reset).coffees, reset.roastPlan).every(({needsReview}) => !needsReview));
assert.deepEqual(restorePlanning(reset).planning, validate(reset));
console.log('OK: cálculos, pedidos de granel y bolsas, stock, migración, respaldos, plan editable de bachas, lotes y reinicio de producción.');
