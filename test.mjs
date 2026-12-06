import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validate,calculate,numeric,calculateRoast,roastChoice,roastCards,suggestRoastPlan,restorePlanning,validateOrders,rebuildOrderGrid,replaceCurrentStock,productLots} from './src/model.mjs';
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
assert.equal(numeric('15,4'),15.4);assert.equal(numeric(''),0);assert.throws(()=>numeric('-2'));assert.throws(()=>numeric('1.000,5'));
assert.deepEqual(validate(JSON.parse(JSON.stringify(seed))),seed);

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
assert.throws(() => validate(changed), /cafés distintos/);
changed.products[0].components = [{coffeeId: 11, share: 1}];
const legacyRoast = calculateRoast(seed);
const stale = {...legacyRoast, stale: true, coffees: legacyRoast.coffees.map(({id, ...coffee}) => coffee)};
const restored = restorePlanning(JSON.parse(JSON.stringify({...changed, roast: stale})));
assert.deepEqual(restored.planning, changed);
assert.deepEqual(restored.roastPlan, suggestRoastPlan(
  restored.planning.origins.map(({id}) => legacyRoast.coffees.find(coffee => coffee.id === id)).filter(Boolean),
));
const updated = calculateRoast(restored.planning);
assert.equal(updated.coffees.at(-1).roasted, 67);
assert.ok(!updated.coffees.some(coffee => coffee.name === 'Brasil Bob-O-Link'));

const {orders: migratedOrders, totalsStale: migratedStale} = restorePlanning(seed);
assert.equal(migratedStale, false);
assert.deepEqual(rebuildOrderGrid(seed, migratedOrders), seed);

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
assert.deepEqual(reopened.orders.at(-1), entered);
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

const newStock = validate(replaceCurrentStock(rebuilt, entered.lines));
assert.equal(newStock.products.find(({id}) => id === 7).stock, 3);
assert.equal(newStock.products.find(({id}) => id === 1).stock, 4);
assert.ok(newStock.products.filter(({id}) => ![1, 7].includes(id)).every(({stock}) => stock === 0));
assert.deepEqual(newStock.products.map(({target, orders}) => ({target, orders})),
  rebuilt.products.map(({target, orders}) => ({target, orders})));
assert.deepEqual(rebuildOrderGrid(newStock, savedOrders), newStock);
assert.ok(replaceCurrentStock(newStock, []).products.every(({stock}) => stock === 0));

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

const oldBackup = restorePlanning({...originalSeed, roastPlan: manual, orders: migratedOrders, totalsStale: false});
assert.deepEqual(oldBackup.planning.lots, [{id: 1, name: 'General', number: '', date: ''}]);
assert.ok(productLots(oldBackup.planning).every(({lot}) => lot.name === 'General'));

const withLots = structuredClone(oldBackup.planning);
withLots.lots.push(
  {id: 2, name: 'Blend D!', number: '001469', date: '2026-12-06'},
  {id: 3, name: 'Microlote', number: '1470', date: '2026-12-07'},
);
withLots.lots[0].number = '1468';
withLots.products[0].lotId = 2;
withLots.origins[1].lotId = 3;
const lotsAfterReload = restorePlanning(JSON.parse(JSON.stringify({...withLots, roastPlan: manual, orders: migratedOrders})));
const lotsByProduct = new Map(productLots(lotsAfterReload.planning).map(({product, lot}) => [product.name, lot]));
assert.equal(lotsByProduct.get('Brasil Bob-O-Link').number, '1468');
assert.equal(lotsByProduct.get('Blend Delirante').number, '001469');
assert.equal(lotsByProduct.get('Perú Caturra').date, '2026-12-07');
assert.deepEqual(lotsAfterReload.roastPlan, manual);
assert.deepEqual(calculate(lotsAfterReload.planning), c);
assert.deepEqual(validate(replaceCurrentStock(lotsAfterReload.planning, [])).lots, withLots.lots);
assert.throws(() => validate({...withLots, lots: withLots.lots.slice(1)}), /General/);
assert.throws(() => validate({...withLots, lots: withLots.lots.slice(0, 2)}), /Elegí un lote/);
assert.throws(() => validate({...withLots, lots: [...withLots.lots, {id: 4, name: 'general'}]}), /nombres únicos/);
assert.throws(() => validate({...withLots, lots: [{...withLots.lots[0], date: '2026-02-30'}, ...withLots.lots.slice(1)]}), /fecha válida/);
console.log('OK: cálculos, pedidos, migración, respaldos, plan editable de bachas y lotes.');
