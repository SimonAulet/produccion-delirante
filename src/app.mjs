import {numeric, validate, orderBalances, calculate, calculateRoast, roastChoice, setRoastChoice, addRoastBatches, roastDifference, roastCards, suggestRoastPlan, restorePlanning, validateOrders, validateOrderPrint, orderLineWeight, orderTitle, rebuildOrderGrid, suggestOrderPrint, replaceCurrentStock, editCurrentStockEntry, undatedCurrentStock, renamePortioningStockLot, productLots, productionDate, resetLots, roastLabelDefaults, suggestRoastLabels, suggestRoastProduction, totalRoastBatches, syncBulkProducts, portioningOrders, portioningBlendRemainder, validatePortioningBlends, portioningLabels, validatePortioningPrint, syncPortioningPrint, portioningPrintTickets, availableOrderProducts, wholesaleProductMatches, wholesaleLineQuantity, allocateFraccionado, validatePortioningStock, portioningStockFromLot, stockPortionWeight, updatePortioningStock, validateBlendComponentStock, blendStockAddition, confirmPortioningStock, saveBlendAllocations, retainPortioningOrderStock, renameBlendComponentStockLot, generateRoasterStockOrder, roasterStockQuantities} from './model.mjs';

const $ = s => document.querySelector(s);
const fmt = n => n.toLocaleString('es-AR', {maximumFractionDigits: 2});
const orderKg = new Intl.NumberFormat('es-AR', {maximumSignificantDigits: 12});
const blendWarningPercent = new Intl.NumberFormat('es-AR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
const signedKg = new Intl.NumberFormat('es-AR', {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
const preciseKg = new Intl.NumberFormat('es-AR', {useGrouping: false, maximumSignificantDigits: 21});
const preciseDecimal = new Intl.NumberFormat('en-US', {useGrouping: false, maximumSignificantDigits: 21});
const planningTimeZone = 'America/Argentina/Buenos_Aires';
const planningDate = new Intl.DateTimeFormat('es-AR', {dateStyle: 'medium', timeZone: planningTimeZone});
const historyTime = new Intl.DateTimeFormat('es-AR', {timeStyle: 'medium', timeZone: planningTimeZone});
const raw = n => n === 0 ? '' : Number(n.toPrecision(12)).toLocaleString('en-US', {useGrouping: false, maximumFractionDigits: 12});
const decimalText = value => value.trim().replace(',', '.').replace(/\.$/, '');
const esc = x => String(x).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const configTabs = ['config-coffees', 'config-products', 'config-lots'];
let state, roastPlan, roastLabels, roastProduction, liveRoast, orders, orderPrint, roastPlanStale, draft, tab = 'pedidos', dirty = false;
let portioningPrint, portioningBlends, portioningStock, blendComponentStock;
let totalsOpen = false;
let roastCalculationOpen = false;
let session, saveQueue = Promise.resolve(), pendingSaves = 0, saveError = null, changingSession = false;
let historyEntries, historyRecord, historySelection, historyError = '';
let wholesalePortal, wholesaleError = '', wholesaleResult = '', wholesaleSection = 'orders';
let wholesaleUpdatedAt = null, wholesaleRefreshing = false, wholesaleStatus = '';
let wholesaleLoad = 0;
let wholesalePickerId = 0;
let wholesaleBackupPending;
const wholesaleSelected = new Set();
const quickWholesaleSelected = new Set();
const quickWholesaleDialog = $('#quick-wholesale-dialog');
let quickWholesaleLoading = false, quickWholesaleResult = '';

function notice(msg = '') {
  $('#notice').textContent = msg;
  $('#notice').hidden = !msg;
}

function planningBackup() {
  return {...state, roastPlan, orders, orderPrint, roastPlanStale, roastLabels, roastProduction, portioningPrint, portioningBlends, portioningStock, blendComponentStock};
}

async function d1Request(path, method = 'GET', payload) {
  const response = await fetch(`/api/${path}`, {
    method,
    ...(payload && {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)}),
  });
  const result = await response.json();
  if (!response.ok) {
    const err = new Error(result.error);
    err.status = response.status;
    throw err;
  }
  return result;
}

function save(message = 'Cambios guardados') {
  const allocation = fraccionadoStock();
  liveRoast = calculateRoast(state, allocation);
  roastPlanStale ||= roastCards(liveRoast.coffees, roastPlan).some(({needsReview}) => needsReview);
  syncCurrentPortioningPrint(allocation);
  refreshNavigation();
  const snapshot = planningBackup();
  pendingSaves++;
  $('#saved').textContent = 'Guardando…';
  saveQueue = saveQueue.then(async () => {
    try {
      const {id, revision} = session;
      const result = await d1Request(session.closedAt ? `historial/${id}` : 'jornada', 'PUT', {id, revision, snapshot});
      session.revision = result.revision;
      if (result.orderNumbers) {
        const legacy = new Map(snapshot.orders.flatMap(({key, name}, index) => key ? [] : [[name, result.orderNumbers[`pedido-${index + 1}`]]]));
        const numbered = orders.map(order => {
          const number = order.key ? result.orderNumbers[order.key] : legacy.get(order.name);
          return number && number !== order.number ? {...order, number} : order;
        });
        const changed = numbered.some((order, index) => order !== orders[index]);
        orders = numbered;
        if (changed && tab === 'pedidos') render();
      }
      saveError = null;
      $('#saved').textContent = pendingSaves === 1 ? message : 'Guardando…';
      $('#storage-hint').textContent = 'Guardado en D1';
      $('#retry-d1').hidden = true;
    } catch (err) {
      saveError = err;
      $('#saved').textContent = 'Cambios pendientes de guardar';
      $('#storage-hint').textContent = err.status === 409 ? err.message : 'No se pudo guardar en D1';
      $('#retry-d1').hidden = err.status === 409;
    } finally {
      pendingSaves--;
    }
  });
}

function applySession({snapshot, ...metadata}) {
  ({planning: state, roastPlan, orders, orderPrint, roastPlanStale, roastLabels, roastProduction, portioningPrint, portioningBlends, portioningStock, blendComponentStock} = restorePlanning(snapshot));
  session = metadata;
  const archived = Boolean(session.closedAt);
  $('#history-editing').hidden = !archived;
  $('#history-editing-date').textContent = archived ? wholesaleDate(session.date) : '';
  $('#restart-production').hidden = archived;
  $('[data-tab="wholesale"]').hidden = archived || !session.wholesaleEnabled;
  state = rebuildOrderGrid(state, orders);
  state.roasterStockOrder ??= generateRoasterStockOrder(state);
  syncCurrentPortioningPrint();
  dirty = false;
  draft = structuredClone(state);
}

async function changeSession(reset = false) {
  if (changingSession) return;
  changingSession = true;
  $('main').inert = true;
  $('#restart-production').disabled = true;
  $('#import').disabled = true;
  try {
    await saveQueue;
    if (saveError) throw saveError;
    const {id, revision} = session;
    const archived = session.closedAt;
    const next = reset ? await d1Request('reiniciar', 'POST', {id, revision}) : await d1Request('jornada');
    applySession({...next, wholesaleEnabled: next.wholesaleEnabled ?? session.wholesaleEnabled});
    if (archived) tab = 'pedidos';
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    $('#saved').textContent = reset ? 'Producción reiniciada' : 'Nueva jornada';
    notice();
    render();
    if (tab === 'history') void loadHistory();
    if (tab === 'wholesale') void loadWholesalePortal();
  } catch (err) {
    notice(err.message);
  } finally {
    changingSession = false;
    $('main').inert = false;
    $('#restart-production').disabled = false;
    $('#import').disabled = false;
    if (reset) $('#restart-production').focus({preventScroll: true});
  }
}

function checkProductionDay() {
  refreshToday();
  if (session && !session.closedAt && session.date < productionDate()) void changeSession();
}

function commitGrid(next, message, stockAssignments = portioningStock, blendAssignments = blendComponentStock) {
  const planning = validate(next);
  const assignments = validatePortioningStock(stockAssignments, orders, planning);
  state = planning;
  portioningStock = assignments;
  blendComponentStock = blendAssignments;
  save(message);
}

function regenerateRoastPrint(planning, plan) {
  const labels = suggestRoastLabels(planning, plan, session.date);
  const production = suggestRoastProduction(planning, plan, session.date);
  roastLabels = labels;
  roastProduction = production;
  document.querySelectorAll('#content [data-print-roast]').forEach(button => {
    button.disabled = button.dataset.printRoast === 'production' ? !production.rows.length : !labels.length;
  });
}

function regeneratePlanning(step) {
  if (step === 'print') {
    regenerateRoastPrint(state, roastPlan);
    save('Impresión restablecida');
    return;
  }
  const planning = rebuildOrderGrid(state, orders);
  if (step === 'roast') {
    const calculation = calculateRoast(planning, fraccionadoStock({planning}));
    const plan = suggestRoastPlan(calculation.coffees);
    regenerateRoastPrint(planning, plan);
    roastPlan = plan;
    roastPlanStale = false;
  } else orderPrint = suggestOrderPrint(planning, orders);
  state = planning;
  save(step === 'roast' ? 'Plan de tueste regenerado' : 'Impresión de pedidos restablecida');
}

function input(value, attrs, label) {
  return `<input type="text" inputmode="decimal" autocomplete="off" value="${raw(value)}" ${attrs} aria-label="${esc(label)}">`;
}

function nameInput(value, attrs, label) {
  return `<input class="config-name" ${attrs} value="${esc(value)}" maxlength="100" autocomplete="off" aria-label="${esc(label)}">`;
}

function orderWeight(order) {
  return order.lines.reduce((sum, line) => sum + orderLineWeight(line), 0);
}

function orderLineQuantity({quantity, kind}) {
  return `${preciseKg.format(quantity)} ${kind === 'bulk' ? 'kg' : quantity === 1 ? 'unidad' : 'unidades'}`;
}

function printQuantity(quantity) {
  return quantity === null ? '' : preciseDecimal.format(quantity);
}

function linkedPrintOrder(ticket) {
  if (!ticket.orderKey && ticket.name === 'Stock tostador') return undefined;
  const matches = orders.filter(order => ticket.orderKey ? order.key === ticket.orderKey : order.name === ticket.name);
  return matches.length === 1 ? matches[0] : undefined;
}

function ordersForPrint() {
  return orderPrint.map(ticket => {
    const order = linkedPrintOrder(ticket);
    return {
      name: order ? orderTitle({...order, name: ticket.name}) : ticket.name,
      lines: ticket.lines.map(line => ({...line, quantity: printQuantity(line.quantity)})),
    };
  });
}

function refreshToday() {
  $('#summary-today').textContent = planningDate.format(new Date());
}

function refreshSummary() {
  refreshToday();
  const generalNumber = state.lots[0].number;
  $('#summary-general-lot').textContent = generalNumber || 'Sin cargar';
  const lotButton = $('#load-roast-lot');
  if (lotButton) {
    lotButton.textContent = generalNumber ? 'Actualizar lotes' : 'Ingresar lote';
    lotButton.classList.toggle('warning-action', !generalNumber);
  }
  const inOrders = ['pedidos', 'stock', 'target'].includes(tab);
  $('#production-summary').hidden = !inOrders;
  $('#roast-summary').hidden = tab !== 'tueste' || !liveRoast;
  if (tab === 'tueste' && liveRoast) {
    const batches = liveRoast.coffees.reduce((sum, coffee) => sum + coffee.batches, 0);
    $('#summary-batches').textContent = fmt(batches);
    $('#summary-green').textContent = fmt(liveRoast.totals.green);
    return;
  }
  if (!inOrders) return;
  const restock = state.roasterStockOrder;
  const orderedKg = orders.reduce((sum, order) => sum + orderWeight(order), restock.enabled ? orderWeight(restock) : 0);
  const stockKg = state.products.reduce((sum, {stock}) => sum + stock, 0);
  $('#summary-count').textContent = fmt(orders.length + Number(restock.enabled));
  $('#summary-orders').textContent = orderKg.format(orderedKg);
  $('#summary-stock').textContent = fmt(stockKg);
  $('#summary-roast').textContent = liveRoast ? fmt(liveRoast.totals.roasted) : '—';
}

function printOrdersButton() {
  return `<button id="print-orders" class="primary" type="button"${orderPrint.length ? '' : ' disabled'}>Imprimir pedidos</button>`;
}

function orderRow(order, index) {
  return `<li><button type="button" class="order-row" data-view-order="${index}" aria-haspopup="dialog">
    <span>${esc(orderTitle(order))}</span><strong>${orderKg.format(orderWeight(order))} kg</strong>
  </button></li>`;
}

function wholesaleDate(date) {
  return date.split('-').reverse().join('/');
}

function wholesaleMetadata({number, date, customer, status, type, notes}, includeIdentity = true) {
  const fields = includeIdentity ? [['Pedido del portal', number], ['Cliente', customer]] : [];
  fields.push(['Fecha', wholesaleDate(date)], ['Estado', status], ['Tipo de pedido', type]);
  if (notes) fields.push(['Notas', notes]);
  return fields.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('');
}

function wholesaleLinkedProduct(variant, catalog) {
  return catalog.find(product => product.id === wholesalePortal.mappings[variant.id] && wholesaleProductMatches(variant, product));
}

function wholesaleMappingControl(variant, catalog) {
  const linked = wholesaleLinkedProduct(variant, catalog);
  const label = `${variant.product} · ${variant.presentation}`;
  const id = `wholesale-options-${++wholesalePickerId}`;
  return `<div class="wholesale-map">
    <div class="wholesale-picker">
      <input type="text" data-wholesale-map="${esc(variant.id)}" autocomplete="off" value="${esc(linked?.name ?? '')}" placeholder="Buscar producto interno"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}" aria-label="Vincular ${esc(label)}">
      <button type="button" data-wholesale-toggle aria-label="Mostrar productos internos">▾</button>
      <ul class="order-options" id="${id}" role="listbox" aria-label="Productos internos" hidden></ul>
    </div>
    ${linked ? `<button type="button" class="text-button" data-wholesale-unlink="${esc(variant.id)}">Desvincular</button>`
      : `<button type="button" class="text-button" data-wholesale-add="${esc(variant.id)}" aria-haspopup="dialog">Crear producto interno</button>`}
  </div>`;
}

function wholesaleCatalogGroups(catalog) {
  const ingredients = gridProducts();
  const bulkByIngredient = new Map(catalog.filter(({kind}) => kind === 'bulk').map(product => [product.ingredientId, product]));
  const bulk = ingredients.map(({id}) => bulkByIngredient.get(id)).filter(Boolean);
  return [
    ['Café', [...bulk, ...sortedFractionatedProducts(catalog, ingredients)]],
    ['No-café', catalog.filter(({kind}) => kind === 'other')],
  ];
}

function wholesaleConfiguration(variants, catalog) {
  if (!variants.length) return '<p class="wholesale-empty">El portal todavía no tiene productos para vincular.</p>';
  const byProduct = new Map();
  for (const variant of variants) {
    const key = wholesaleLinkedProduct(variant, catalog)?.id ?? null;
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(variant);
  }
  const groups = [['Sin vincular', byProduct.get(null) ?? []],
    ...wholesaleCatalogGroups(catalog).map(([label, products]) => [label, products.flatMap(({id}) => byProduct.get(id) ?? [])])];
  const rows = groups.filter(([, entries]) => entries.length).map(([label, entries]) => `<tbody>
    <tr class="wholesale-config-group"><th scope="rowgroup" colspan="3">${label}</th></tr>
    ${entries.map(variant => `<tr><td>${esc(variant.product)}</td><td>${esc(variant.presentation || '—')}</td>
      <td>${wholesaleMappingControl(variant, catalog)}</td></tr>`).join('')}
  </tbody>`).join('');
  return `<div class="table-wrap"><table class="wholesale-table wholesale-config-table">
    <thead><tr><th scope="col">Producto del portal</th><th scope="col">Presentación</th><th scope="col">Producto interno</th></tr></thead>
    ${rows}
  </table></div>`;
}

function wholesaleOrderRow(order, catalog, variants, lastImportedAt, compact) {
  const {id, number, date, time, customer, status, type, lines} = order;
  const needsMapping = !lines.length || lines.some(({variantId}) => !wholesaleLinkedProduct(variants.get(variantId), catalog));
  let invalidQuantity = false;
  const totalKg = lines.reduce((sum, {variantId, quantity}) => {
    const variant = variants.get(variantId);
    const product = wholesaleLinkedProduct(variant, catalog);
    if (product) {
      const localQuantity = wholesaleLineQuantity(variant, product, quantity);
      if (localQuantity !== null) return sum + orderLineWeight({...product, quantity: localQuantity});
      invalidQuantity = true;
    }
    return sum + quantity * (variant.unit === 'kg' ? 1 : variant.weightKg ?? 0);
  }, 0);
  const selectable = !needsMapping && !invalidQuantity;
  const importDate = lastImportedAt && wholesaleDate(lastImportedAt.includes('T') ? productionDate(new Date(lastImportedAt)) : lastImportedAt);
  const selected = compact ? quickWholesaleSelected : wholesaleSelected;
  const warning = needsMapping ? 'Sin vincular' : invalidQuantity ? 'Revisar cantidad' : '';
  const action = needsMapping && lines.length ? 'Vincular' : 'Revisar pedido';
  return `<tr data-wholesale-row="${esc(id)}">
    <td><input type="checkbox" data-wholesale-select="${esc(id)}" aria-label="Seleccionar ${esc(number)}"${selected.has(id) && selectable ? ' checked' : ''}${selectable ? '' : ' disabled'}></td>
    <td class="wholesale-time"><button type="button" class="text-button" data-wholesale-detail="${esc(id)}" aria-haspopup="dialog">${esc(number)}</button>${compact ? `<span>${esc(wholesaleDate(date))}</span>` : ''}</td>
    ${compact ? '' : `<td class="wholesale-time">${esc(wholesaleDate(date))}${time ? `<span>${esc(time)}</span>` : ''}</td>`}
    <td class="wholesale-customer"><strong>${esc(customer)}</strong></td>
    <td class="wholesale-quantity">${orderKg.format(totalKg)} kg</td>
    ${compact ? '' : `<td>${type === 'Emergencia' ? '<span class="wholesale-status is-urgent">Emergencia</span>' : esc(type)}</td>
    <td><span class="wholesale-status">${esc(status)}</span></td>`}
    <td>${importDate ? `<span class="wholesale-status is-imported" title="Última importación">${esc(importDate)}</span>` : ''}
      ${warning ? (compact ? `<button type="button" class="text-button" data-quick-wholesale-review="${esc(id)}" aria-haspopup="dialog" aria-label="${esc(`${action} ${number}`)}">${action}</button>`
        : `<span class="wholesale-status needs-mapping">${warning}</span>`) : importDate ? '' : 'Listo'}</td>
  </tr>`;
}

function wholesaleOrdersTable(visibleOrders, compact = false) {
  const catalog = availableOrderProducts(state);
  const variants = new Map(wholesalePortal.variants.map(variant => [variant.id, variant]));
  const {lastImportedAt = {}} = wholesalePortal;
  return `<div class="table-wrap"><table class="wholesale-table wholesale-orders-table"${compact ? ' aria-label="Pedidos mayoristas pendientes"' : ''}>
    <thead><tr><th scope="col"><span class="sr-only">Selección</span></th><th scope="col">Pedido</th>${compact ? '' : '<th scope="col">Fecha</th>'}
      <th scope="col">Cliente</th><th scope="col">${compact ? 'Total' : 'Total a preparar'}</th>
      ${compact ? '' : '<th scope="col">Tipo</th><th scope="col">Estado</th>'}<th scope="col">Importación</th></tr></thead>
    <tbody>${visibleOrders.map(order => wholesaleOrderRow(order, catalog, variants, lastImportedAt[order.id], compact)).join('')}</tbody>
  </table></div>`;
}

function wholesaleView() {
  const config = wholesaleSection === 'config';
  let content;
  let ordersDescription = '';
  if (wholesalePortal) {
    const {localCopy, demo, from, date} = wholesalePortal;
    ordersDescription = localCopy ? 'Copia local de pedidos del portal' : demo ? 'Pedidos ficticios de muestra' : 'Pedidos de los últimos 30 días';
    if (from && (localCopy || !demo)) ordersDescription += ` · ${wholesaleDate(from)} al ${wholesaleDate(date)}`;
  }
  if (wholesaleError) {
    content = `<div class="wholesale-empty"><p role="alert">${esc(wholesaleError)}</p><button type="button" id="reload-wholesale">Reintentar</button></div>`;
  } else if (!wholesalePortal) {
    content = '<p class="wholesale-empty" role="status">Cargando Portal Mayorista…</p>';
  } else {
    const {variants, orders: externalOrders} = wholesalePortal;
    if (config) {
      content = wholesaleConfiguration(variants, availableOrderProducts(state));
    } else {
      const visibleOrders = wholesaleStatus ? externalOrders.filter(({status}) => status === wholesaleStatus) : externalOrders;
      content = visibleOrders.length ? wholesaleOrdersTable(visibleOrders) : `<p class="wholesale-empty">${wholesaleStatus ? 'No hay pedidos con el estado seleccionado.'
        : 'No hay pedidos de los últimos 30 días en el Portal Mayorista.'}</p>`;
    }
  }
  return `<section class="panel" aria-labelledby="wholesale-title">
    <div class="panel-head wholesale-header">
      <div><h2 id="wholesale-title">Portal Mayorista</h2>${ordersDescription ? `<p>${esc(ordersDescription)}${wholesaleUpdatedAt ? ` · Actualizado a las ${esc(wholesaleUpdatedAt)}` : ''}</p>` : ''}</div>
      <div class="actions" role="group" aria-label="Vistas de Portal Mayorista">
        <button type="button" data-wholesale-section="orders" aria-pressed="${!config}">Pedidos</button>
        <button type="button" data-wholesale-section="config" aria-pressed="${config}">Configuración</button>
      </div>
    </div>
    ${config && wholesalePortal && !wholesaleError ? `<div class="wholesale-toolbar">
      <button type="button" id="add-wholesale-variant" aria-haspopup="dialog">Agregar producto</button>
      <button type="button" id="export-wholesale-bindings">Exportar vínculos</button>
      <button type="button" id="import-wholesale-bindings">Importar vínculos</button>
    </div>` : ''}
    ${!config && wholesalePortal && !wholesaleError ? `<div class="wholesale-toolbar">
      <button type="button" id="refresh-wholesale"${wholesaleRefreshing ? ' disabled aria-busy="true"' : ''}>${wholesaleRefreshing ? 'Actualizando…' : 'Actualizar'}</button>
      <label class="wholesale-status-filter">Estado
        <select id="wholesale-status-filter" class="config-select">
          ${['', 'Pendiente', 'Despachado'].map(status => `<option value="${status}"${wholesaleStatus === status ? ' selected' : ''}>${status || 'Todos'}</option>`).join('')}
        </select>
      </label>
      ${wholesalePortal.orders.length ? '<button type="button" id="import-wholesale" class="primary wholesale-import-button" disabled>Importar seleccionados</button>' : ''}
    </div>` : ''}
    ${!config && wholesaleResult && !wholesaleError ? `<p id="wholesale-result" class="wholesale-import-result" role="status" tabindex="-1">${esc(wholesaleResult)}</p>` : ''}
    ${content}
  </section>`;
}

function refreshWholesaleSelection(quick = false) {
  const {root, selected, button} = quick
    ? {root: quickWholesaleDialog, selected: quickWholesaleSelected, button: $('#import-quick-wholesale')}
    : {root: $('#content'), selected: wholesaleSelected, button: $('#import-wholesale')};
  if (!button) return;
  const checked = [...root.querySelectorAll('[data-wholesale-select]:checked')];
  selected.clear();
  checked.forEach(el => selected.add(el.dataset.wholesaleSelect));
  button.disabled = !checked.length;
  button.textContent = checked.length ? `Importar seleccionados (${checked.length})` : 'Importar seleccionados';
}

function renderQuickWholesale() {
  const body = $('#quick-wholesale-orders');
  const refresh = $('#refresh-quick-wholesale');
  refresh.disabled = quickWholesaleLoading;
  refresh.textContent = quickWholesaleLoading ? 'Actualizando…' : 'Actualizar';
  if (quickWholesaleLoading) {
    body.innerHTML = '<p class="wholesale-empty" role="status">Cargando pedidos pendientes…</p>';
    $('#import-quick-wholesale').disabled = true;
  } else {
    const pending = wholesalePortal?.orders.filter(({status}) => status === 'Pendiente') ?? [];
    body.innerHTML = wholesaleError ? `<p class="wholesale-empty" role="alert">${esc(wholesaleError)}</p>`
      : pending.length ? wholesaleOrdersTable(pending, true) : '<p class="wholesale-empty">No hay pedidos mayoristas pendientes.</p>';
    refreshWholesaleSelection(true);
  }
  const result = $('#quick-wholesale-result');
  result.textContent = quickWholesaleResult;
  result.hidden = !quickWholesaleResult;
}

async function refreshQuickWholesale() {
  if (quickWholesaleLoading || changingSession) return;
  quickWholesaleLoading = true;
  quickWholesaleResult = '';
  renderQuickWholesale();
  try {
    await loadWholesalePortal();
  } finally {
    quickWholesaleLoading = false;
    if (quickWholesaleDialog.open) renderQuickWholesale();
  }
}

async function loadWholesalePortal() {
  const load = ++wholesaleLoad;
  wholesaleError = '';
  try {
    await saveQueue;
    const portal = await d1Request('portal-mayorista');
    if (load !== wholesaleLoad) return;
    wholesalePortal = portal;
    wholesaleUpdatedAt = new Intl.DateTimeFormat('es-AR', {timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date());
  } catch (err) {
    if (load !== wholesaleLoad) return;
    wholesaleError = err.message;
  }
  if (tab === 'wholesale') render();
}

async function changeWholesale(path, method, data) {
  if (changingSession) return;
  wholesaleLoad++;
  const quick = quickWholesaleDialog.open;
  const detailId = orderDetail.open ? orderDetail.dataset.wholesaleOrder : undefined;
  const registryDialog = $('#wholesale-registry-dialog');
  const backupDialog = path === 'respaldo' ? $('#wholesale-backup-dialog') : null;
  const linking = registryDialog.open;
  let errorMessage = '';
  changingSession = true;
  $('main').inert = true;
  if (quick) quickWholesaleDialog.inert = true;
  if (detailId !== undefined) orderDetail.inert = true;
  if (linking) registryDialog.inert = true;
  if (backupDialog) backupDialog.inert = true;
  try {
    await saveQueue;
    if (saveError) throw saveError;
    const result = await d1Request(`portal-mayorista/${path}`, method, {...data, id: session.id, revision: session.revision});
    if (path === 'importar') {
      if (result.session) {
        applySession(result.session);
        wholesalePortal = result.portal;
        $('#saved').textContent = 'Pedidos mayoristas guardados';
      }
      (quick ? quickWholesaleSelected : wholesaleSelected).clear();
      const imported = result.count === 1 ? '1 pedido importado.' : `${result.count} pedidos importados.`;
      const message = [imported, ...result.skipped.map(({number, reason}) => `${number} · ${reason}`)].join(' ');
      if (quick) quickWholesaleResult = message;
      else wholesaleResult = message;
    } else if (backupDialog) {
      if (result.session) applySession(result.session);
      wholesalePortal = result.portal;
      const created = result.created ? `${result.created} ${result.created === 1 ? 'producto interno creado' : 'productos internos creados'}.` : '';
      const discarded = result.discarded ? `${result.discarded} ${result.discarded === 1 ? 'vínculo descartado' : 'vínculos descartados'}.` : '';
      $('#saved').textContent = ['Vínculos mayoristas importados.', created, discarded].filter(Boolean).join(' ');
      backupDialog.close();
    } else {
      wholesalePortal = result;
      if (linking) registryDialog.close();
    }
    notice();
  } catch (err) {
    errorMessage = err.message;
    if (quick && path === 'importar') quickWholesaleResult = errorMessage;
    else if (!registryDialog.open && !backupDialog?.open) notice(errorMessage);
  } finally {
    changingSession = false;
    $('main').inert = false;
    quickWholesaleDialog.inert = false;
    orderDetail.inert = false;
    registryDialog.inert = false;
    if (backupDialog) backupDialog.inert = false;
    render();
    if (quickWholesaleDialog.open) renderQuickWholesale();
    if (path === 'importar') {
      $(quick ? '#quick-wholesale-result' : '#wholesale-result')?.focus({preventScroll: true});
    } else if (backupDialog?.open) {
      $('#wholesale-backup-error').textContent = errorMessage;
    } else if (registryDialog.open) {
      $('#wholesale-registry-error').textContent = errorMessage;
      $('#wholesale-registry-product').focus();
    } else if (detailId !== undefined && orderDetail.open) {
      showWholesaleOrderDetail(detailId);
      (orderDetail.querySelector('[data-wholesale-link]') ?? $('#close-order-detail')).focus({preventScroll: true});
    } else if (path === 'vinculo') {
      const selector = `[data-wholesale-map="${CSS.escape(data.variantId)}"]`;
      $(`#content ${selector}`)?.focus({preventScroll: true});
    } else if (path === 'respaldo') {
      $('#import-wholesale-bindings')?.focus({preventScroll: true});
    } else {
      $('#add-wholesale-variant')?.focus({preventScroll: true});
    }
  }
}

function openWholesaleRegistry(variantId) {
  const variant = wholesalePortal.variants.find(({id}) => id === variantId);
  if (variantId !== undefined && !variant) return;
  const form = $('#wholesale-registry-form');
  form.reset();
  if (variant) form.dataset.variantId = variant.id;
  else delete form.dataset.variantId;
  const {product, presentation, internalProduct} = form.elements;
  product.value = variant?.product ?? '';
  presentation.value = variant?.presentation ?? '';
  product.readOnly = presentation.readOnly = Boolean(variant);
  internalProduct.value = variant ? wholesaleLinkedProduct(variant, availableOrderProducts(state))?.name ?? '' : '';
  internalProduct.removeAttribute('aria-invalid');
  closeOrderOptions(internalProduct);
  $('#wholesale-registry-error').textContent = '';
  $('#wholesale-registry-dialog').showModal();
  (variant ? internalProduct : product).focus();
}

function openWholesaleCatalog(variantId, details = {}) {
  const variant = wholesalePortal.variants.find(({id}) => id === variantId) ?? details;
  const form = $('#wholesale-catalog-form');
  form.reset();
  if (variantId !== undefined) form.dataset.variantId = variantId;
  else delete form.dataset.variantId;
  form.elements.kind.value = variant.unit === 'unidad' || !state.products.length ? 'other' : 'package';
  form.elements.productName.value = [variant.product, variant.presentation].filter(Boolean).join(' ').slice(0, 100);
  form.elements.weight.value = variant.weightKg ?? '';
  form.elements.ingredientId.innerHTML = '<option value="">Elegí un café o blend</option>' +
    gridProducts().map(({id, name}) => `<option value="${id}">${esc(name)}</option>`).join('');
  updateWholesaleCatalogFields();
  $('#wholesale-catalog-error').textContent = '';
  $('#wholesale-catalog-dialog').showModal();
}

function updateWholesaleCatalogFields() {
  const form = $('#wholesale-catalog-form');
  const packaged = form.elements.kind.value === 'package';
  $('#wholesale-catalog-fraccionado').hidden = !packaged;
  for (const name of ['ingredientId', 'weight']) {
    form.elements[name].disabled = !packaged;
    form.elements[name].required = packaged;
  }
}

$('#wholesale-catalog-kind').onchange = updateWholesaleCatalogFields;
$('#cancel-wholesale-catalog').onclick = () => $('#wholesale-catalog-dialog').close();
$('#wholesale-catalog-form').onsubmit = async e => {
  e.preventDefault();
  if (changingSession) return;
  const form = e.currentTarget;
  const dialog = $('#wholesale-catalog-dialog');
  const error = $('#wholesale-catalog-error');
  const {kind, productName, ingredientId, weight} = form.elements;
  changingSession = true;
  dialog.inert = true;
  error.textContent = '';
  try {
    await saveQueue;
    if (saveError) throw saveError;
    const product = {id: nextCatalogId('product', state.orderProducts), name: productName.value.trim(), kind: kind.value};
    if (product.kind === 'package') Object.assign(product, {ingredientId: Number(ingredientId.value), weight: numeric(weight.value)});
    const variant = wholesalePortal.variants.find(({id}) => id === form.dataset.variantId);
    if (variant && !wholesaleProductMatches(variant, product)) throw new Error('Elegí un tipo de producto compatible con la unidad del portal.');
    const orderProducts = validate({...state, orderProducts: [...state.orderProducts, product]}).orderProducts;
    const result = await d1Request('jornada', 'PUT', {id: session.id, revision: session.revision, snapshot: {...planningBackup(), orderProducts}});
    session.revision = result.revision;
    state = {...state, orderProducts};
    $('#saved').textContent = 'Producto interno creado';
    dialog.close();
    render();
    if ($('#wholesale-registry-dialog').open) {
      const search = $('#wholesale-registry-product');
      search.value = product.name;
      search.removeAttribute('aria-invalid');
      closeOrderOptions(search);
      $('#wholesale-registry-error').textContent = '';
      search.focus();
    } else {
      const search = $(`#content [data-wholesale-map="${CSS.escape(form.dataset.variantId)}"]`);
      if (search) {
        search.focus();
        search.value = product.name;
        showOrderOptions(search);
      }
    }
  } catch (err) {
    error.textContent = err.message;
  } finally {
    dialog.inert = false;
    changingSession = false;
    if (dialog.open && error.textContent) productName.focus();
  }
};

$('#cancel-wholesale-registry').onclick = () => $('#wholesale-registry-dialog').close();
$('#create-wholesale-registry-product').onclick = () => {
  const form = $('#wholesale-registry-form');
  const {product, presentation} = form.elements;
  openWholesaleCatalog(form.dataset.variantId, {product: product.value.trim(), presentation: presentation.value.trim()});
};
$('#wholesale-registry-form').onsubmit = e => {
  e.preventDefault();
  const {dataset: {variantId}, elements: {product, presentation, internalProduct}} = e.currentTarget;
  const {preferred} = orderMatches(internalProduct);
  if (!preferred) {
    $('#wholesale-registry-error').textContent = 'Elegí un producto interno de la lista.';
    internalProduct.setAttribute('aria-invalid', 'true');
    internalProduct.focus();
    showOrderOptions(internalProduct);
    return;
  }
  if (variantId !== undefined) void changeWholesale('vinculo', 'PUT', {variantId, productId: preferred.id});
  else void changeWholesale('registro', 'POST', {product: product.value, presentation: presentation.value, productId: preferred.id});
};

function ordersView() {
  const restock = state.roasterStockOrder;
  return `<section class="panel order-overview" aria-labelledby="orders-heading">
    <div class="panel-head panel-head-stacked">
      <div class="panel-head-row">
        <h2 id="orders-heading">Pedidos</h2>
        <button id="clear-orders" class="clear-action" type="button"${orders.length ? '' : ' disabled'}>Limpiar pedidos</button>
      </div>
      <div class="panel-head-row">
        <div class="actions">
          <button id="load-order" type="button" aria-haspopup="dialog">Cargar pedido</button>
          ${updateStockButton()}
          ${session.wholesaleEnabled && !session.closedAt ? '<button id="open-quick-wholesale" type="button" aria-haspopup="dialog">Importar mayoristas</button>' : ''}
        </div>
        <div class="actions">
          ${printOrdersButton()}
        </div>
      </div>
    </div>
    <ul class="order-list" role="list">
      <li><button id="edit-roaster-stock" type="button" aria-haspopup="dialog" class="order-row${restock.enabled ? '' : ' order-row-inactive'}">
        <span>Stock tostador${restock.enabled ? '' : ' · No se usa'}</span><strong id="roaster-stock-order-weight">${orderKg.format(orderWeight(restock))} kg</strong>
      </button></li>
      ${orders.map(orderRow).join('')}
    </ul>
  </section>
  <div class="totals-toolbar">
    <button id="toggle-order-totals" aria-expanded="${totalsOpen}" aria-controls="order-totals">${totalsOpen ? 'Ocultar totales' : 'Ver totales'}</button>
  </div>
  <div id="order-totals"${totalsOpen ? '' : ' hidden'}>${orderGrid()}</div>`;
}

function fraccionadoStock({planning = state, fill = false} = {}) {
  return allocateFraccionado(planning, orders, portioningStock, portioningBlends, blendComponentStock, session.date, fill);
}

function syncCurrentPortioningPrint(allocation) {
  portioningPrint = syncPortioningPrint({planning: state, orders, portioningStock, portioningBlends, blendComponentStock, portioningPrint}, session.date, allocation);
}

function blendComponentRows(row, component, inventory, editing = false) {
  const {id, name, total, today, number, assigned} = component;
  const label = esc(name);
  const field = (value, description) => `<input class="blend-stock-quantity" inputmode="decimal" autocomplete="off"
    aria-label="${esc(description)}" value="${preciseDecimal.format(Number(value.toPrecision(16)))}">`;
  return `<section class="portioning-order-product" data-blend-component="${id}">
    <h4 class="portioning-blend-component-heading">${label} <strong>${fmt(total)} kg</strong></h4>
    <ul class="portioning-order-lots" role="list">
      ${row.key === 'stock' ? '' : `<li class="portioning-stock-today" data-blend-today>
        ${editing ? field(today, `${name}, jornada en kg`) : `<strong>${fmt(today)} kg</strong>`}
        <span class="portioning-stock-meta"><time datetime="${session.date}">${wholesaleDate(session.date)}</time>
          <span>Lote ${esc(number || 'sin cargar')} · Jornada</span></span>
      </li>`}
      ${inventory.map((lot, index) => {
        const {date, number, available} = lot;
        const quantity = assigned.find(lot => lot.date === date && lot.number === number)?.quantity ?? 0;
        return `<li class="portioning-stock-lot${quantity ? '' : ' portioning-stock-lot-unused'}" data-blend-stock-lot="${index}">
          <span class="portioning-stock-weight">${editing ? field(quantity, `${name}, lote ${number} en kg`) : `<strong>${fmt(quantity)} kg</strong>`}
            <span class="portioning-stock-available">/ ${fmt(available)} kg<span class="sr-only"> disponibles</span></span></span>
          <span class="portioning-stock-meta"><time datetime="${date}">${wholesaleDate(date)}</time><span>Lote ${esc(number)}</span></span>
          ${editing ? '' : `<span class="portioning-stock-lot-actions">
            <button class="portioning-blend-icon remove-blend-lot" type="button" data-remove-blend-component
              aria-label="Quitar lote ${esc(number)} de ${label}" title="Quitar asignación"${quantity ? '' : ' disabled'}>×</button>
            <button class="portioning-blend-icon apply-portioning-stock" type="button" data-add-blend-component
              aria-label="Asignar lote ${esc(number)} a ${label}" title="Asignar stock disponible"${blendStockAddition(row, component, lot, session.date) ? '' : ' disabled'}>+</button>
          </span>`}
        </li>`;
      }).join('')}
    </ul>
  </section>`;
}

function portioningBlendLotsView(blend, stock, open) {
  return `<ul class="portioning-blend-lots" role="list">
    ${blend.rows.map(row => {
      const {key, date, number, weight, index, warning, components} = row;
      const warningLabel = warning ? `<small class="portioning-blend-warning">${blendWarningPercent.format(warning * 100)} % de otras fechas</small>` : '';
      return `<li>
      <details data-blend-batch="${key}"${open.has(`${blend.id}/${key}`) ? ' open' : ''}>
        <summary class="portioning-blend-line portioning-blend-summary">
          <strong>${fmt(weight)} kg</strong>
          ${key === 'day'
            ? `<time datetime="${date}">${wholesaleDate(date)}</time>
              <span>Lote ${esc(number || 'sin cargar')} · Jornada ${warningLabel}</span>`
            : `<button type="button" class="portioning-blend-label" data-edit-blend-label="date" aria-label="Editar fecha del lote">
                ${date ? wholesaleDate(date) : 'Fecha sin definir'}</button>
              <button type="button" class="portioning-blend-label" data-edit-blend-label="number" aria-label="Editar número de lote">
                ${number ? `Lote ${esc(number)}` : 'Lote sin definir'}${warningLabel}</button>`}
          ${index === undefined ? '' : `<button class="portioning-blend-icon remove-blend-lot" type="button" data-remove-portioning-blend-lot="${index}"
            aria-label="Eliminar lote ${esc(number)}" title="Eliminar lote">×</button>`}
        </summary>
        <div data-blend-label-editor></div>
        <div class="portioning-blend-components">
          ${components.map(component => blendComponentRows(row, component, stock.get(component.id) ?? [])).join('')}
        </div>
      </details>
    </li>`;
    }).join('')}
  </ul>
  ${blend.remainder < 0 ? `<p class="portioning-blend-error">Los lotes cargados superan el total por ${fmt(-blend.remainder)} kg.</p>` : ''}`;
}

function portioningBlendRows({blends, stock}, open) {
  return blends.length ? `<ul class="order-list" role="list">${blends.map(blend => `<li data-portioning-blend="${blend.id}">
    <div class="order-row portioning-blend-header">
      <h3 class="portioning-blend-heading">${esc(blend.name)}</h3>
      <div class="actions"><strong data-portioning-blend-total>${fmt(blend.total)} kg</strong>
        <button type="button" data-edit-portioning-blend aria-haspopup="dialog" aria-label="Editar ${esc(blend.name)}">Editar</button>
      </div>
    </div>
    <div class="portioning-blend-details">
      <div data-portioning-blend-lots>${portioningBlendLotsView(blend, stock, open)}</div>
      <div data-portioning-blend-editor></div>
      <button class="portioning-blend-add" type="button" data-add-portioning-blend-lot>+ Agregar lote</button>
    </div>
  </li>`).join('')}</ul>` : '<p class="order-list-empty">Los pedidos no requieren preparar blends.</p>';
}

function openPortioningBlendBatches() {
  return new Set(Array.from(document.querySelectorAll('[data-blend-batch][open]'), details =>
    `${details.closest('[data-portioning-blend]').dataset.portioningBlend}/${details.dataset.blendBatch}`
  ));
}

function portioningView() {
  const allocation = fraccionadoStock();
  return `<section id="portioning-stock" class="panel order-overview" aria-labelledby="portioning-stock-heading">${portioningStockView(allocation)}</section>
  <section class="panel order-overview" aria-labelledby="portioning-blends-heading">
    <div class="panel-head"><h2 id="portioning-blends-heading">Blends a preparar</h2></div>
    <div id="portioning-blends-list">${portioningBlendRows(allocation, openPortioningBlendBatches())}</div>
  </section>
  <section id="portioning-orders" class="panel order-overview" aria-labelledby="portioning-orders-heading">${portioningOrdersView(allocation)}</section>`;
}

function portioningStockView({stockSummary, assignedKg}) {
  const canAssign = stockSummary.some(({lots, pending}) => lots.length && pending > 0);
  const canClear = [...assignedKg.values()].some(kg => kg > 0) || portioningStock.overrides.length || blendComponentStock.length;
  const cards = stockSummary.map(({name, lots, undated, assignable}) => `<li class="portioning-stock-coffee">
    <h3>${esc(name)}</h3>
    <ul class="portioning-stock-card-lots" role="list">
      ${lots.map(({available, date, number}) => `<li>
        <span class="portioning-stock-card-lot"><time datetime="${date}">${wholesaleDate(date)}</time><span>Lote ${esc(number)}</span></span>
        <strong>${fmt(available)} kg</strong>
      </li>`).join('')}
      ${undated ? `<li><span>Sin fecha ni lote</span><strong>${fmt(undated)} kg</strong></li>` : ''}
    </ul>
    <p>Asignable <strong>${fmt(assignable)} kg</strong></p>
  </li>`).join('');
  return `<div class="panel-head">
    <h2 id="portioning-stock-heading">Stock sin asignar</h2>
    <div class="actions portioning-stock-actions">
      <button id="clear-portioning-stock" type="button"${canClear ? '' : ' disabled'}>Limpiar asignaciones</button>
      <button id="assign-portioning-stock" class="primary" type="button"${canAssign ? '' : ' disabled'}>Asignar stock</button>
    </div>
  </div>
  <div id="portioning-stock-scroll" role="region" aria-label="Tarjetas de stock sin asignar" tabindex="0">
    ${stockSummary.some(({undated, pending}) => undated && pending) ? '<p class="portioning-stock-status">Para asignar el stock sin identificar, cargá su fecha y lote en Stock inicial.</p>' : ''}
    ${cards ? `<ul class="portioning-stock-cards" role="list">${cards}</ul>` : '<p class="order-list-empty">No hay stock sin asignar.</p>'}
  </div>`;
}

function portioningOrderCardLine({name, id, left, lots, undated}, productionLots) {
  const {date = '', number = ''} = productionLots.get(id) ?? {};
  const dayKg = stockPortionWeight(Array.from(left, ([unit, quantity]) => ({unit, quantity})));
  const splits = [
    ...lots.map(({date, number, portions}) => ({date, number, kg: stockPortionWeight(portions)})),
    {label: 'Stock sin lote', kg: undated},
    {label: 'Jornada', date: date || session.date, number, kg: dayKg},
  ];
  return `<section class="portioning-order-card-coffee">
    <h4>${esc(name)}</h4>
    <ul class="portioning-stock-card-lots" role="list">${splits.filter(({kg}) => kg > 0).map(({label, date, number, kg}) => `<li>
      <span class="portioning-stock-card-lot">${label ? `<span>${label}</span>` : ''}
        ${date ? `<time datetime="${date}">${wholesaleDate(date)}</time>` : ''}
        ${number ? `<span>L: ${esc(number)}</span>` : ''}
      </span>
      <strong>${fmt(kg)} kg</strong>
    </li>`).join('')}</ul>
  </section>`;
}

function portioningOrdersView({tickets}) {
  const productionLots = new Map(productLots(state).map(({product, lot}) => [product.id, lot]));
  const cards = tickets.map(({name, lines}, index) => `<li class="portioning-order-card">
    <h3><button type="button" data-open-portioning-order="${index}" aria-haspopup="dialog">
      <span>${esc(name)}</span>
      <strong>${fmt(lines.reduce((sum, {total}) => sum + total, 0))} kg</strong>
    </button></h3>
    <div class="portioning-order-card-body">${lines.length ? lines.map(line => portioningOrderCardLine(line, productionLots)).join('')
      : '<p class="portioning-order-card-empty">Este pedido no incluye café.</p>'}</div>
  </li>`).join('');
  return `<div class="panel-head">
    <h2 id="portioning-orders-heading">Pedidos</h2>
  </div>
  ${cards ? `<ul class="portioning-order-cards" role="list">${cards}</ul>` : '<p class="order-list-empty">No hay pedidos cargados.</p>'}`;
}

function refreshPortioningOrders(selector) {
  const allocation = fraccionadoStock();
  const open = openPortioningBlendBatches();
  const container = $('#portioning-blends-list');
  const labelEditors = [...container.querySelectorAll('[data-blend-label-editor]')].filter(editor => editor.firstElementChild)
    .map(editor => ({
      editor, blendId: editor.closest('[data-portioning-blend]').dataset.portioningBlend,
      batch: editor.closest('[data-blend-batch]').dataset.blendBatch,
    }));
  const rows = [...container.querySelectorAll('[data-portioning-blend]')];
  if (rows.length === allocation.blends.length && rows.every((row, i) => Number(row.dataset.portioningBlend) === allocation.blends[i].id)) {
    rows.forEach((row, i) => {
      const blend = allocation.blends[i];
      row.querySelector('[data-portioning-blend-total]').textContent = `${fmt(blend.total)} kg`;
      row.querySelector('[data-portioning-blend-lots]').innerHTML = portioningBlendLotsView(blend, allocation.stock, open);
    });
  } else container.innerHTML = portioningBlendRows(allocation, open);
  for (const {editor, blendId, batch} of labelEditors) {
    $(`[data-portioning-blend="${blendId}"] [data-blend-batch="${batch}"] [data-blend-label-editor]`)?.replaceWith(editor);
  }
  const stockScroll = $('#portioning-stock-scroll').scrollTop;
  $('#portioning-stock').innerHTML = portioningStockView(allocation);
  $('#portioning-stock-scroll').scrollTop = stockScroll;
  $('#portioning-orders').innerHTML = portioningOrdersView(allocation);
  const target = [selector].flat().map(candidate => $(candidate)).find(Boolean);
  target?.focus({preventScroll: true});
}

function setAutomaticPortioningStock(automatic) {
  if (automatic) {
    ({portioningStock, blendComponentStock} = confirmPortioningStock(fraccionadoStock({fill: true})));
  } else {
    portioningStock = {version: 2, automatic: false, overrides: []};
    blendComponentStock = [];
  }
  save(automatic ? 'Asignación de stock guardada' : 'Asignaciones de stock limpiadas');
  const button = automatic ? '#assign-portioning-stock' : '#clear-portioning-stock';
  refreshPortioningOrders(`${button}:not([disabled]), #assign-portioning-stock:not([disabled])`);
}

const portioningStockDialog = $('#portioning-stock-dialog');
const portioningStockForm = $('#portioning-stock-form');

let orderStockEditor;

function portioningPresentation(unit, quantity) {
  return unit ? `${fmt(quantity)} ${quantity === 1 ? 'bolsa' : 'bolsas'} de ${fmt(unit)} kg` : `${preciseKg.format(quantity)} kg a granel`;
}

function orderStockFields(line, inventory, productionLot) {
  const {id, name, total, undated, demand, lots} = line;
  const {date, number} = productionLot;
  const dated = demand.length ? inventory.map(({date, number, available}, index) => {
    const assigned = lots.find(lot => lot.date === date && lot.number === number)?.portions ?? [];
    const editable = available > 0 || assigned.length;
    const label = esc(`lote ${number} del ${wholesaleDate(date)}`);
    return `<fieldset class="manual-stock-lot" data-manual-stock-lot="${index}">
      <legend><time datetime="${date}">${wholesaleDate(date)}</time> · L: ${esc(number)} · <span data-order-lot-free></span></legend>
      <div class="order-stock-lot-editor">
        <div class="manual-stock-portions">${demand.map(({unit}) => {
          const value = assigned.find(part => part.unit === unit)?.quantity ?? 0;
          return `<label>${unit ? `Bolsas de ${fmt(unit)} kg` : 'Granel en kg'}
            <input data-stock-unit="${unit}" inputmode="${unit ? 'numeric' : 'decimal'}"
              value="${value ? preciseDecimal.format(value) : ''}" autocomplete="off"${editable ? '' : ' disabled'}>
          </label>`;
        }).join('')}</div>
        <div class="portioning-stock-lot-actions">
          <button type="button" class="portioning-blend-icon remove-blend-lot" data-remove-order-stock
            aria-label="Quitar asignación del ${label}">−</button>
          <button type="button" class="portioning-blend-icon apply-portioning-stock" data-add-order-stock
            aria-label="Asignar stock del ${label}">+</button>
        </div>
      </div>
    </fieldset>`;
  }).join('') : '';
  return `<fieldset class="portioning-stock-group" data-manual-stock-product="${id}">
    <legend>${esc(name)} · ${fmt(total)} kg</legend>
    <div class="order-stock-jornada" data-manual-stock-today>
      <span>Jornada · ${wholesaleDate(date || session.date)}${number ? ` · L: ${esc(number)}` : ''}</span>
      <strong data-order-day-kg></strong>
      <span class="order-stock-day-portions" data-order-day-portions></span>
    </div>
    ${undated ? `<p class="manual-stock-undated">${fmt(undated)} kg de stock inicial sin lote</p>` : ''}
    ${dated}
    <p class="order-stock-line-error" data-order-stock-error hidden></p>
  </fieldset>`;
}

function openPortioningStock(orderIndex) {
  const {tickets, stock} = fraccionadoStock();
  const {name, lines} = tickets[orderIndex];
  const productionLots = new Map(productLots(state).map(({product, lot}) => [product.id, lot]));
  orderStockEditor = {lines: new Map(lines.map(line => [line.id, line])), stock};
  Object.assign(portioningStockForm.dataset, {mode: 'order', orderIndex});
  $('#portioning-stock-title').textContent = name;
  $('#portioning-stock-order').textContent = lines.length ? 'Asigná café por lote. El saldo se cubre con la jornada.' : 'Este pedido no incluye café.';
  $('#portioning-stock-fields').innerHTML = lines.map(line => orderStockFields(line, stock.get(line.id), productionLots.get(line.id))).join('');
  for (const group of portioningStockForm.querySelectorAll('[data-manual-stock-product]')) refreshOrderStockLine(group);
  $('#portioning-stock-error').hidden = true;
  portioningStockDialog.showModal();
  $('#portioning-stock-title').focus();
}

function exceedsStock(value, available) {
  return value - available > available * Number.EPSILON * 4;
}

function readOrderStockLine(group, line, inventory) {
  const quantities = new Map();
  const invalid = new Set();
  let error = '';
  function markError(message, fields) {
    error ||= message;
    for (const field of fields) invalid.add(field);
  }
  const rows = [...group.querySelectorAll('[data-manual-stock-lot]')].map(element => {
    const {date, number, available} = inventory[Number(element.dataset.manualStockLot)];
    const previous = line.lots.find(lot => lot.date === date && lot.number === number)?.portions ?? [];
    const fields = [...element.querySelectorAll('[data-stock-unit]')];
    const portions = fields.flatMap(field => {
      const unit = Number(field.dataset.stockUnit);
      let quantity;
      try {
        quantity = numeric(field.value);
      } catch {
        markError(`${line.name}: ingresá una cantidad válida para el lote ${number}.`, [field]);
        return [];
      }
      if (unit && !Number.isSafeInteger(quantity)) {
        markError(`${line.name}: ingresá bolsas enteras de ${fmt(unit)} kg.`, [field]);
        return [];
      }
      if (!quantity) return [];
      quantities.set(unit, (quantities.get(unit) ?? 0) + quantity);
      return [{unit, quantity}];
    });
    const capacity = available + stockPortionWeight(previous);
    const used = stockPortionWeight(portions);
    if (exceedsStock(used, capacity)) {
      markError(`${line.name}: la asignación supera el stock disponible del lote ${number}.`, fields.filter(field => Number(field.value.replace(',', '.')) > 0));
    }
    const free = exceedsStock(capacity, used) ? capacity - used : 0;
    return {element, fields, lot: {date, number, available: free}, portions};
  });
  const left = new Map(line.demand.map(({unit, quantity}) => {
    const assigned = quantities.get(unit) ?? 0;
    if (exceedsStock(assigned, quantity)) {
      const fields = rows.flatMap(row => row.fields.filter(field =>
        Number(field.dataset.stockUnit) === unit && Number(field.value.replace(',', '.')) > 0));
      markError(`${line.name}: el pedido incluye ${portioningPresentation(unit, quantity)}.`, fields);
    }
    return [unit, exceedsStock(quantity, assigned) ? quantity - assigned : 0];
  }));
  return {rows, left, invalid, error};
}

function refreshOrderStockLine(group) {
  const id = Number(group.dataset.manualStockProduct);
  const line = orderStockEditor.lines.get(id);
  const {rows, left, invalid, error} = readOrderStockLine(group, line, orderStockEditor.stock.get(id));
  const remaining = Array.from(left, ([unit, quantity]) => ({unit, quantity}));
  group.querySelector('[data-order-day-kg]').textContent = error ? '—' : `${fmt(stockPortionWeight(remaining))} kg`;
  group.querySelector('[data-order-day-portions]').textContent = error ? '' : remaining
    .filter(({quantity}) => quantity > 0 && (line.demand.length > 1 || line.demand[0].unit))
    .map(({unit, quantity}) => portioningPresentation(unit, quantity)).join(' · ');
  const message = group.querySelector('[data-order-stock-error]');
  message.textContent = error;
  message.hidden = !error;
  for (const {element, fields, lot} of rows) {
    for (const field of fields) {
      if (invalid.has(field)) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    }
    element.querySelector('[data-order-lot-free]').textContent = `${fmt(lot.available)} kg libres`;
    const add = error ? null : portioningStockFromLot({...line, left}, lot);
    const plus = element.querySelector('[data-add-order-stock]');
    plus.disabled = !add;
    plus.title = add ? `Asignar ${fmt(stockPortionWeight(add.portions))} kg` : 'Asignar stock disponible';
    element.querySelector('[data-remove-order-stock]').disabled = fields.every(field => !field.value.trim() || Number(field.value.replace(',', '.')) === 0);
  }
}

function editOrderStockRow(button) {
  const group = button.closest('[data-manual-stock-product]');
  const id = Number(group.dataset.manualStockProduct);
  const line = orderStockEditor.lines.get(id);
  const {rows, left, error} = readOrderStockLine(group, line, orderStockEditor.stock.get(id));
  const element = button.closest('[data-manual-stock-lot]');
  const {fields, lot, portions} = rows.find(row => row.element === element);
  if (button.hasAttribute('data-add-order-stock')) {
    if (error) return;
    const suggestion = portioningStockFromLot({...line, left}, lot);
    if (!suggestion) return;
    const quantities = new Map(portions.map(({unit, quantity}) => [unit, quantity]));
    for (const {unit, quantity} of suggestion.portions) {
      const field = element.querySelector(`[data-stock-unit="${unit}"]`);
      field.value = preciseDecimal.format((quantities.get(unit) ?? 0) + quantity);
    }
  } else {
    for (const field of fields) field.value = '';
  }
  $('#portioning-stock-error').hidden = true;
  refreshOrderStockLine(group);
  if (button.disabled) {
    (element.querySelector('button:not([disabled])') ?? fields.find(field => !field.disabled))?.focus({preventScroll: true});
  }
}

function submitOrderStock() {
  const orderIndex = Number(portioningStockForm.dataset.orderIndex);
  const allocation = fraccionadoStock();
  const {key, lines} = allocation.tickets[orderIndex];
  const changed = lines.flatMap(line => {
    const group = portioningStockForm.querySelector(`[data-manual-stock-product="${line.id}"]`);
    if (![...group.querySelectorAll('input')].some(field => field.value !== field.defaultValue)) return [];
    const {rows, error, invalid} = readOrderStockLine(group, line, allocation.stock.get(line.id));
    if (error) {
      invalid.values().next().value?.focus();
      throw new Error(error);
    }
    const lots = rows.filter(({portions}) => portions.length)
      .map(({lot: {date, number}, portions}) => ({date, number, portions}));
    return [{id: line.id, lots}];
  });
  if (changed.length) {
    let next = portioningStock;
    let retained = allocation.retained;
    for (const {id, lots} of changed) {
      next = updatePortioningStock(next, {...allocation, retained}, key, id, lots);
      retained = next.retained;
    }
    portioningStock = next;
    save('Asignaciones del pedido guardadas');
    portioningStockDialog.close();
    refreshPortioningOrders(`[data-open-portioning-order="${orderIndex}"]`);
  } else {
    portioningStockDialog.close();
  }
}

portioningStockDialog.addEventListener('close', () => {
  if (!portioningStockDialog.open) orderStockEditor = null;
});
portioningStockForm.addEventListener('input', event => {
  const group = event.target.closest('[data-manual-stock-product]');
  if (!group) return;
  $('#portioning-stock-error').hidden = true;
  refreshOrderStockLine(group);
});
portioningStockForm.addEventListener('click', event => {
  const button = event.target.closest('[data-add-order-stock], [data-remove-order-stock]');
  if (button && !changingSession) editOrderStockRow(button);
});

$('#cancel-portioning-stock').onclick = () => portioningStockDialog.close();
portioningStockForm.onsubmit = e => {
  e.preventDefault();
  if (changingSession) return;
  try {
    if (portioningStockForm.dataset.mode === 'blend') submitBlendStock();
    else submitOrderStock();
  } catch (err) {
    const message = $('#portioning-stock-error');
    message.textContent = err.message;
    message.hidden = false;
  }
};

function focusBlendStock(blendId, selectors = []) {
  const blend = `[data-portioning-blend="${blendId}"]`;
  refreshPortioningOrders([...selectors.map(selector => `${blend} ${selector}`), `${blend} [data-edit-portioning-blend]`]);
}

function saveBlendStock(allocation, blend, rows) {
  if (allocation.legacy) {
    blendComponentStock = allocation.blends.flatMap(entry => saveBlendAllocations(entry, entry.id === blend.id ? rows : entry.rows));
    const ids = new Set(rows.flatMap(({components}) => components.map(({id}) => id)));
    for (const id of ids) {
      const retained = portioningStock.retained ?? allocation.retained;
      portioningStock = retainPortioningOrderStock(portioningStock, {...allocation, retained}, id);
    }
  } else {
    blendComponentStock = [...blendComponentStock.filter(entry => entry.blendId !== blend.id), ...saveBlendAllocations(blend, rows)];
  }
  save('Componentes del blend guardados');
}

function openBlendStock(blend, {stock}) {
  Object.assign(portioningStockForm.dataset, {mode: 'blend', blendId: blend.id});
  $('#portioning-stock-title').textContent = `Editar ${blend.name}`;
  $('#portioning-stock-order').textContent = `${fmt(blend.total)} kg · Ingresá kilos por componente y lote.`;
  $('#portioning-stock-fields').innerHTML = blend.rows.filter(({weight}) => weight > 0).map(row => `<fieldset class="portioning-stock-group" data-blend-edit-batch="${row.key}">
    <legend>${row.key === 'day' ? 'Jornada' : esc(row.number ? `Lote ${row.number}` : 'Lote sin definir')} · ${fmt(row.weight)} kg</legend>
    ${row.components.map(component => blendComponentRows(row, component, stock.get(component.id) ?? [], true)).join('')}
  </fieldset>`).join('');
  $('#portioning-stock-error').hidden = true;
  portioningStockDialog.showModal();
  $('#portioning-stock-fields input:not([disabled])')?.focus();
}

function editBlendComponent(button, blend, allocation) {
  const batch = button.closest('[data-blend-batch]').dataset.blendBatch;
  const productId = Number(button.closest('[data-blend-component]').dataset.blendComponent);
  const lotIndex = Number(button.closest('[data-blend-stock-lot]').dataset.blendStockLot);
  const row = blend.rows.find(({key}) => key === batch);
  const component = row.components.find(({id}) => id === productId);
  const lot = allocation.stock.get(productId)[lotIndex];
  const {date, number} = lot;
  const sameLot = entry => entry.date === date && entry.number === number;
  const assigned = component.assigned.filter(entry => !sameLot(entry));
  const adding = button.hasAttribute('data-add-blend-component');
  if (adding) {
    const add = blendStockAddition(row, component, lot, session.date);
    if (!add) return;
    assigned.push({date, number, quantity: (component.assigned.find(sameLot)?.quantity ?? 0) + add});
  }
  const rows = blend.rows.map(entry => entry !== row ? entry : {...row,
    components: row.components.map(entry => entry !== component ? entry : {...component, assigned})});
  saveBlendStock(allocation, blend, rows);
  const focus = `[data-blend-batch="${batch}"] [data-blend-component="${productId}"] [data-blend-stock-lot="${lotIndex}"]`;
  const selector = adding ? '[data-add-blend-component]' : '[data-remove-blend-component]';
  focusBlendStock(blend.id, [`${focus} ${selector}:not([disabled])`, `${focus} button:not([disabled])`]);
}

function submitBlendStock() {
  const blendId = Number(portioningStockForm.dataset.blendId);
  const fields = $('#portioning-stock-fields');
  if ([...fields.querySelectorAll('input')].some(field => field.value !== field.defaultValue)) {
    const allocation = fraccionadoStock();
    const blend = allocation.blends.find(({id}) => id === blendId);
    const available = new Map();
    const quantities = new Map();
    for (const row of blend.rows) {
      for (const component of row.components) {
        for (const lot of component.assigned) {
          const key = JSON.stringify([component.id, lot.date, lot.number]);
          available.set(key, (available.get(key) ?? 0) + lot.quantity);
        }
      }
    }
    const rows = blend.rows.map(row => {
      const panel = fields.querySelector(`[data-blend-edit-batch="${row.key}"]`);
      if (!panel) return row;
      const components = row.components.map(component => {
        const section = panel.querySelector(`[data-blend-component="${component.id}"]`);
        const today = numeric(section.querySelector('[data-blend-today] input')?.value ?? '');
        const assigned = [...section.querySelectorAll('[data-blend-stock-lot]')].flatMap(field => {
          const quantity = numeric(field.querySelector('input').value);
          if (!quantity) return [];
          const {date, number, available: free} = allocation.stock.get(component.id)[Number(field.dataset.blendStockLot)];
          const key = JSON.stringify([component.id, date, number]);
          const requested = (quantities.get(key) ?? 0) + quantity;
          if (exceedsStock(requested, free + (available.get(key) ?? 0))) {
            throw new Error(`${component.name}: la asignación supera el saldo del lote ${number}.`);
          }
          quantities.set(key, requested);
          return [{date, number, quantity}];
        });
        const entered = assigned.reduce((sum, lot) => sum + lot.quantity, today);
        if (exceedsStock(entered, component.total) || exceedsStock(component.total, entered)) {
          throw new Error(`${component.name}: los kilos de los lotes y de la jornada deben sumar ${preciseKg.format(component.total)} kg.`);
        }
        return {...component, assigned};
      });
      return {...row, components};
    });
    saveBlendStock(allocation, blend, rows);
  }
  portioningStockDialog.close();
  focusBlendStock(blendId);
}

function showPortioningBlendEditor(row, name) {
  const editor = row.querySelector('[data-portioning-blend-editor]');
  if (!editor.firstElementChild) {
    editor.innerHTML = `<form class="portioning-blend-form" data-portioning-blend-form aria-label="${esc(`Agregar lote de ${name}`)}">
      <div class="portioning-blend-line">
        <label>Peso (kg)<input name="weight" inputmode="decimal" autocomplete="off" required></label>
        <label>Fecha<input type="date" name="date" min="0001-01-01" max="9999-12-31" required></label>
        <label>Lote<input name="number" maxlength="100" autocomplete="off" required></label>
        <div class="portioning-blend-controls">
          <button class="portioning-blend-icon" type="button" data-cancel-portioning-blend aria-label="Cancelar" title="Cancelar">×</button>
          <button class="portioning-blend-icon primary" type="submit" aria-label="Guardar lote" title="Guardar lote">✓</button>
        </div>
      </div>
      <p class="portioning-blend-error" role="alert" hidden></p>
    </form>`;
    row.querySelector('[data-add-portioning-blend-lot]').hidden = true;
  }
  editor.querySelector('input').focus();
}

function closePortioningBlendEditor(row) {
  row.querySelector('[data-portioning-blend-editor]').replaceChildren();
  row.querySelector('[data-add-portioning-blend-lot]').hidden = false;
}

function savePortioningBlend(blend, detail, message) {
  portioningBlends = validatePortioningBlends({...portioningBlends, [blend.id]: detail}, state);
  save(message);
  notice();
  refreshPortioningOrders(`[data-portioning-blend="${blend.id}"] [data-add-portioning-blend-lot]:not([hidden]), [data-tab="fraccionado"]`);
}

function showBlendLabelEditor(button, blend) {
  const details = button.closest('[data-blend-batch]');
  const {date, number, key} = blend.rows.find(row => row.key === details.dataset.blendBatch);
  const editor = details.querySelector('[data-blend-label-editor]');
  if (!editor.firstElementChild) {
    const required = key === 'stock' ? '' : ' required';
    editor.dataset.wasOpen = String(details.open);
    editor.innerHTML = `<form class="portioning-blend-form" data-blend-label-form aria-label="Fecha y lote de ${esc(blend.name)}">
      <div class="portioning-blend-line portioning-blend-label-fields">
        <label>Fecha<input name="date" type="date" value="${date}" min="0001-01-01" max="9999-12-31"${required}></label>
        <label>Lote<input name="number" value="${esc(number)}" maxlength="100" autocomplete="off"${required}></label>
        <div class="portioning-blend-controls">
          <button class="portioning-blend-icon" type="button" data-cancel-blend-label aria-label="Cancelar" title="Cancelar">×</button>
          <button class="portioning-blend-icon primary" type="submit" aria-label="Guardar fecha y lote" title="Guardar fecha y lote">✓</button>
        </div>
      </div>
      <p class="portioning-blend-error" role="alert" hidden></p>
    </form>`;
  }
  details.open = true;
  editor.querySelector(`[name="${button.dataset.editBlendLabel}"]`).focus();
}

function closeBlendLabelEditor(details) {
  const editor = details.querySelector('[data-blend-label-editor]');
  details.open = editor.dataset.wasOpen === 'true';
  editor.replaceChildren();
}

function submitBlendLabel(form) {
  if (changingSession) return;
  const id = Number(form.closest('[data-portioning-blend]').dataset.portioningBlend);
  const details = form.closest('[data-blend-batch]');
  const key = details.dataset.blendBatch;
  const {date, number} = form.elements;
  const label = {date: date.value, number: number.value.trim()};
  const detail = portioningBlends[id] ?? {lots: []};
  const index = Number(key.split(':')[1]);
  const next = key === 'stock' ? {...detail, stock: label}
    : {...detail, lots: detail.lots.with(index, {...detail.lots[index], ...label})};
  portioningBlends = validatePortioningBlends({...portioningBlends, [id]: next}, state);
  closeBlendLabelEditor(details);
  save('Fecha y lote del blend guardados');
  refreshPortioningOrders(`[data-portioning-blend="${id}"] [data-blend-batch="${key}"] [data-edit-blend-label="number"]`);
}

function editPortioningBlend(row, button) {
  if (changingSession || button.type === 'submit') return;
  if (button.hasAttribute('data-cancel-portioning-blend')) {
    closePortioningBlendEditor(row);
    row.querySelector('[data-add-portioning-blend-lot]').focus({preventScroll: true});
    return;
  }
  if (button.hasAttribute('data-cancel-blend-label')) {
    const details = button.closest('[data-blend-batch]');
    closeBlendLabelEditor(details);
    details.querySelector('[data-edit-blend-label="number"]').focus({preventScroll: true});
    return;
  }
  const id = Number(row.dataset.portioningBlend);
  const allocation = fraccionadoStock();
  const blend = allocation.blends.find(blend => blend.id === id);
  if (button.hasAttribute('data-edit-portioning-blend')) {
    openBlendStock(blend, allocation);
    return;
  }
  if (button.matches('[data-add-blend-component], [data-remove-blend-component]')) {
    editBlendComponent(button, blend, allocation);
    return;
  }
  if (button.hasAttribute('data-edit-blend-label')) {
    showBlendLabelEditor(button, blend);
    return;
  }
  const index = button.dataset.removePortioningBlendLot;
  if (index === undefined) {
    showPortioningBlendEditor(row, blend.name);
    return;
  }
  const detail = portioningBlends[id];
  const removed = Number(index);
  blendComponentStock = blendComponentStock.map(entry => entry.blendId !== id ? entry : {...entry, lots: entry.lots.flatMap(lot => {
    if (!lot.batch.startsWith('manual:')) return [lot];
    const current = Number(lot.batch.split(':')[1]);
    if (current === removed) return [];
    return current < removed ? [lot] : [{...lot, batch: `manual:${current - 1}`}];
  })});
  savePortioningBlend(blend, {...detail, lots: detail.lots.toSpliced(removed, 1)}, 'Lote eliminado del desglose');
  if (row.isConnected) {
    const next = row.querySelector('[data-remove-portioning-blend-lot]') ??
      row.querySelector('[data-portioning-blend-form] input, [data-add-portioning-blend-lot]:not([hidden])');
    next.focus({preventScroll: true});
  }
}

function submitPortioningBlend(form) {
  if (changingSession) return;
  const row = form.closest('[data-portioning-blend]');
  const id = Number(row.dataset.portioningBlend);
  const blend = fraccionadoStock().blends.find(blend => blend.id === id);
  const {date, number, weight} = form.elements;
  const detail = portioningBlends[id] ?? {lots: []};
  const kg = numeric(weight.value);
  const lotNumber = number.value.trim();
  if (!kg) throw new Error('Ingresá un peso mayor a 0 kg.');
  if (!lotNumber) throw new Error('Ingresá el número de lote.');
  const lots = [...detail.lots, {date: date.value, number: lotNumber, weight: kg}];
  if (portioningBlendRemainder(blend.total, lots) < 0) {
    throw new Error(`La suma de los lotes adicionales supera los ${fmt(blend.total)} kg de ${blend.name}.`);
  }
  savePortioningBlend(blend, {...detail, lots}, 'Desglose guardado');
  closePortioningBlendEditor(row);
  row.querySelector('[data-add-portioning-blend-lot]').focus({preventScroll: true});
}

function portioningTickets() {
  return portioningOrders(state, orders).filter(({lines}) => lines.length);
}

function portioningOrderPrintTickets() {
  const edits = portioningPrint.ticketEdits ?? {};
  return portioningPrintTickets(state, fraccionadoStock(), session.date).map((ticket, index) => {
    const header = edits[index] ?? {};
    const lines = ticket.lines.map(({name, lots}, row) => {
      const key = `${index}:${row}`;
      return {name: edits[key]?.name ?? name, lots: lots.map((lot, part) => ({...lot, ...edits[`${key}:${part}`]}))};
    });
    return {...ticket, name: header.name ?? ticket.name, date: header.date ?? ticket.date, enabled: header.enabled ?? true, lines};
  });
}

function portioningTicketView({name, date, enabled, lines}, index) {
  const header = `data-portioning-ticket-key="${index}"`;
  return `<article class="order-print-card portioning-ticket">
    <header class="portioning-ticket-heading">
      <input class="order-print-name" value="${esc(name)}" maxlength="100" autocomplete="off" ${header}
        data-portioning-ticket-field="name" aria-label="Nombre del pedido ${index + 1}">
      <div>
        <label>Fecha <input type="date" value="${date}" min="0001-01-01" max="9999-12-31" ${header}
          data-portioning-ticket-field="date" aria-label="Fecha del pedido ${index + 1}"></label>
        <label><input type="checkbox" ${header} data-portioning-ticket-select${enabled ? ' checked' : ''}
          aria-label="Imprimir pedido ${index + 1}"> Imprimir</label>
      </div>
    </header>
    <div class="order-print-ticket table-wrap">
      <table class="order-print-table portioning-ticket-table" aria-label="Cafés y lotes del pedido ${index + 1}">
        <colgroup><col><col class="portioning-ticket-date"><col class="portioning-ticket-weight"></colgroup>
        ${lines.map(({name, lots}, row) => {
          const key = `${index}:${row}`;
          const label = `café ${row + 1} del pedido ${index + 1}`;
          const total = lots.reduce((sum, {weight}) => sum + weight, 0);
          return `<tbody>
            <tr class="portioning-ticket-coffee">
              <th scope="rowgroup" colspan="2"><input value="${esc(name)}" maxlength="100" autocomplete="off"
                data-portioning-ticket-key="${key}" data-portioning-ticket-field="name" aria-label="Nombre del ${label}"></th>
              <td><strong data-portioning-ticket-total>${orderKg.format(total)} kg</strong></td>
            </tr>
            ${lots.map(({date, number, weight}, part) => {
              const attrs = `data-portioning-ticket-key="${key}:${part}"`;
              const detail = `lote ${part + 1} del ${label}`;
              return `<tr class="portioning-ticket-lot-row">
                <td><label class="portioning-ticket-lot"><span>L:</span><input value="${esc(number)}" maxlength="100" autocomplete="off" ${attrs}
                  data-portioning-ticket-field="number" aria-label="Número del ${detail}"></label></td>
                <td><input type="date" value="${date}" min="0001-01-01" max="9999-12-31" ${attrs}
                  data-portioning-ticket-field="date" aria-label="Fecha del ${detail}"></td>
                <td><input value="${printQuantity(weight)}" inputmode="decimal" autocomplete="off" ${attrs}
                  data-portioning-ticket-field="weight" aria-label="Peso en kg del ${detail}"></td>
              </tr>`;
            }).join('')}
          </tbody>`;
        }).join('')}
      </table>
    </div>
  </article>`;
}

function updatePortioningTicketEdit(key, patch) {
  const ticketEdits = portioningPrint.ticketEdits ?? {};
  portioningPrint = {...portioningPrint, ticketEdits: {...ticketEdits, [key]: {...ticketEdits[key], ...patch}}};
}

function editPortioningTicketField(el) {
  const {portioningTicketKey: key, portioningTicketField: field} = el.dataset;
  if (!el.validity.valid) throw new Error('Ingresá una fecha válida.');
  const value = field === 'weight' ? numeric(el.value) : el.value;
  if (field === 'weight' && !value) throw new Error('Ingresá un peso mayor a 0 kg.');
  updatePortioningTicketEdit(key, {[field]: value});
}

function refreshPortioningTicketTotal(el) {
  const coffee = el.closest('tbody');
  const weights = [...coffee.querySelectorAll('[data-portioning-ticket-field="weight"]')];
  coffee.querySelector('[data-portioning-ticket-total]').textContent = weights.some(field => field.hasAttribute('aria-invalid'))
    ? '—' : `${orderKg.format(weights.reduce((sum, field) => sum + numeric(field.value), 0))} kg`;
}

function printAddRow(columns, id) {
  return `<tr class="print-add-row"><td colspan="${columns}"><button id="${id}" type="button">+ Agregar fila</button></td></tr>`;
}

function portioningLabelReady({coffee, weight}) {
  return Boolean(coffee.trim() && weight > 0);
}

function portioningLabelTable(groups) {
  return `<div class="table-wrap"><table class="portioning-label-table">
    <thead><tr><th scope="col">Café</th><th scope="col">Peso · kg</th><th scope="col">Imprimir</th></tr></thead>
    ${groups.map(({name, labels}) => `<tbody>
      ${name ? `<tr><th scope="rowgroup" colspan="3">${esc(name)}</th></tr>` : ''}
      ${labels.map((label, index) => {
        const {key, coffee, weight, enabled, manualIndex} = label;
        const description = esc(`etiqueta ${index + 1}${name ? ` de ${name}` : ' manual'}`);
        return `<tr${manualIndex === undefined ? '' : ` data-portioning-manual-index="${manualIndex}"`}${portioningLabelReady(label) ? ' data-label-ready' : ''}>
          <td><input value="${esc(coffee)}" maxlength="100" autocomplete="off" data-portioning-label-field="coffee" aria-label="Café, ${description}"></td>
          <td><input value="${printQuantity(weight)}" inputmode="decimal" autocomplete="off" data-portioning-label-field="weight" aria-label="Peso en kg, ${description}"></td>
          <td><input type="checkbox" data-portioning-label="${esc(key)}"${enabled ? ' checked' : ''} aria-label="Imprimir ${description}"></td>
        </tr>`;
      }).join('')}
    </tbody>`).join('')}
    ${groups.length ? '' : '<tbody><tr><td colspan="3">No hay café para etiquetar.</td></tr></tbody>'}
    <tfoot>${printAddRow(3, 'add-portioning-label')}</tfoot>
  </table></div>`;
}

function portioningPrintView() {
  const tickets = portioningOrderPrintTickets();
  const {minimum, maximum} = portioningPrint;
  let labelTable;
  let hasLabels = false;
  try {
    const groups = portioningLabels(portioningTickets(), portioningPrint);
    labelTable = portioningLabelTable(groups);
    hasLabels = groups.some(({labels}) => labels.some(label => label.enabled && portioningLabelReady(label)));
  } catch (err) {
    labelTable = `<p class="order-list-empty" role="status">${esc(err.message)}</p>`;
  }
  return `<section class="roast-print order-print" aria-labelledby="portioning-print-heading">
    <header class="roast-print-header"><h2 id="portioning-print-heading">Impresión de Fraccionado</h2></header>
    <section class="panel roast-print-panel" aria-labelledby="portioning-tickets-heading">
      <div class="panel-head">
        <h3 id="portioning-tickets-heading">Pedidos</h3>
        <button id="print-portioning-tickets" class="primary" type="button"${tickets.some(({enabled}) => enabled) ? '' : ' disabled'}>Imprimir pedidos</button>
      </div>
      ${tickets.length ? `<div class="order-print-cards portioning-ticket-cards">${tickets.map(portioningTicketView).join('')}</div>`
        : '<p class="order-list-empty">No hay pedidos con café para imprimir.</p>'}
    </section>
    <section class="panel roast-print-panel" aria-labelledby="portioning-labels-heading">
      <div class="panel-head">
        <h3 id="portioning-labels-heading">Etiquetas</h3>
        <button id="print-portioning-labels" class="primary" type="button"${hasLabels ? '' : ' disabled'}>Imprimir etiquetas</button>
      </div>
      <form id="portioning-limits" class="roast-print-fields portioning-limits">
        <label>Mínimo para activar (kg)<input name="minimum" inputmode="decimal" value="${preciseDecimal.format(minimum)}" autocomplete="off" required></label>
        <label>Máximo por etiqueta (kg)<input name="maximum" inputmode="decimal" value="${preciseDecimal.format(maximum)}" autocomplete="off" required></label>
        <button id="apply-portioning-limits" type="submit">Aplicar límites</button>
      </form>
      ${labelTable}
    </section>
  </section>`;
}

function refreshPortioningPrintButton() {
  const ordersButton = $('#print-portioning-tickets');
  if (ordersButton) ordersButton.disabled = ordersButton.dataset.printing === 'true' || hasInvalid() || !$('[data-portioning-ticket-select]:checked');
  const button = $('#print-portioning-labels');
  if (!button) return;
  const limitsChanged = Array.from($('#portioning-limits').elements).some(field =>
    field.matches('input') && field.value !== field.defaultValue
  );
  button.disabled = button.dataset.printing === 'true' || limitsChanged || hasInvalid() || !$('[data-label-ready] [data-portioning-label]:checked');
}

function editPortioningLabel(el) {
  const row = el.closest('tr');
  const {portioningLabelField: field} = el.dataset;
  const {portioningManualIndex: manualIndex} = row.dataset;
  const key = row.querySelector('[data-portioning-label]').dataset.portioningLabel;
  const coffee = row.querySelector('[data-portioning-label-field="coffee"]');
  const weight = row.querySelector('[data-portioning-label-field="weight"]');
  const value = field === 'coffee' ? el.value : el.value.trim() ? numeric(el.value) : null;
  if (field === 'weight' && value === 0) throw new Error('Ingresá un peso mayor a 0 kg.');
  const label = manualIndex === undefined
    ? portioningPrint.edits?.[key] ?? {coffee: coffee.defaultValue, weight: numeric(weight.defaultValue)}
    : portioningPrint.manual[Number(manualIndex)];
  const next = {...label, [field]: value};
  portioningPrint = manualIndex === undefined
    ? {...portioningPrint, edits: {...portioningPrint.edits, [key]: next}}
    : {...portioningPrint, manual: portioningPrint.manual.with(Number(manualIndex), next)};
  row.toggleAttribute('data-label-ready', portioningLabelReady(next));
}

function applyPortioningLimits(form) {
  const {minimum, maximum} = form.elements;
  const {selections, edits = {}} = portioningPrint;
  const manualSelections = Object.fromEntries(Object.entries(selections).filter(([key]) => key.startsWith('manual:')));
  const next = validatePortioningPrint({...portioningPrint, minimum: numeric(minimum.value), maximum: numeric(maximum.value),
    selections: manualSelections});
  const groups = portioningLabels(portioningTickets(), next);
  if (next.minimum !== portioningPrint.minimum || next.maximum !== portioningPrint.maximum) {
    const keptEdits = groups.flatMap(({labels}) => labels.filter(({key}) => Object.hasOwn(edits, key)).map(({key}) => [key, edits[key]]));
    portioningPrint = {...next, edits: Object.fromEntries(keptEdits)};
    save('Límites de etiquetas guardados');
  }
  notice();
  render();
  $('#apply-portioning-limits').focus({preventScroll: true});
}

async function downloadPortioningPrint(button) {
  const printLabels = button.id === 'print-portioning-labels';
  const date = session.date;
  const tickets = printLabels ? [] : portioningOrderPrintTickets().filter(({enabled}) => enabled);
  const labels = printLabels ? portioningLabels(portioningTickets(), portioningPrint).flatMap(({name, labels}) =>
    labels.filter(label => label.enabled && portioningLabelReady(label))
      .map(({coffee, weight}) => ({name, coffee, weight: orderKg.format(weight)}))
  ) : [];
  if (printLabels ? !labels.length : !tickets.length) return;
  button.dataset.printing = 'true';
  button.disabled = true;
  try {
    const {createPortioningOrdersPdf, createPortioningLabelsPdf} = await import('./print-pdf.mjs');
    const pdf = printLabels ? await createPortioningLabelsPdf(labels) : await createPortioningOrdersPdf(tickets);
    const name = printLabels ? 'etiquetas-fraccionado' : 'pedidos-fraccionado';
    downloadFile(new Blob([pdf], {type: 'application/pdf'}), `${name}-${date}.pdf`);
  } finally {
    delete button.dataset.printing;
    refreshPortioningPrintButton();
  }
}

function orderPrintCard(ticket, index, date) {
  const {name, lines} = ticket;
  const number = linkedPrintOrder(ticket)?.number;
  const rows = lines.map(({name, quantity, unit}, line) => {
    const attrs = `data-print-order-index="${index}" data-print-order-line="${line}" autocomplete="off"`;
    return `<tr>
      <td><textarea rows="1" maxlength="100" ${attrs} data-print-order-field="name" aria-label="Ítem ${line + 1}">${esc(name)}</textarea></td>
      <td><input inputmode="decimal" value="${printQuantity(quantity)}" ${attrs} data-print-order-field="quantity" aria-label="Cantidad del ítem ${line + 1}"></td>
      <td><textarea rows="1" maxlength="100" ${attrs} data-print-order-field="unit" aria-label="Unidad del ítem ${line + 1}">${esc(unit)}</textarea></td>
      <td><button class="remove" type="button" data-remove-print-order-line="${line}" data-print-order-index="${index}" aria-label="Quitar ítem ${line + 1}">×</button></td>
    </tr>`;
  }).join('');
  return `<article class="order-print-card" aria-label="Pedido ${number ? `#${number}` : index + 1} para imprimir">
    <header class="order-print-card-head">
      ${number ? `<strong class="order-print-number">#${number}</strong>` : ''}
      <textarea class="order-print-name" rows="1" maxlength="100" data-print-order-index="${index}" data-print-order-field="name"
        placeholder="Nombre del pedido" aria-label="Nombre del pedido ${index + 1}">${esc(name)}</textarea>
      <button class="clear-action" type="button" data-remove-print-order="${index}">Quitar pedido</button>
    </header>
    <div class="order-print-ticket">
      <p class="order-print-date">Fecha: <time datetime="${date}">${date.split('-').reverse().join('/')}</time></p>
      <table class="order-print-table">
        <colgroup><col><col class="order-print-quantity"><col class="order-print-unit"><col class="order-print-remove"></colgroup>
        <thead><tr><th scope="col">Ítem</th><th scope="col">Cantidad</th><th scope="col">Unidad</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <button class="order-print-add-line" type="button" data-add-print-order-line="${index}">+ Agregar ítem</button>
  </article>`;
}

function orderPrintView() {
  const {date} = session;
  return `<section class="order-print" aria-labelledby="order-print-heading">
    <header class="order-print-toolbar">
      <h2 id="order-print-heading">Impresión de pedidos</h2>
      <div class="actions">
        <button id="reset-order-print" type="button" data-regenerate="base">Restablecer</button>
        <button id="add-print-order" type="button">+ Agregar pedido</button>
        ${printOrdersButton()}
      </div>
    </header>
    ${orderPrint.length ? `<div class="order-print-cards">${orderPrint.map((ticket, index) => orderPrintCard(ticket, index, date)).join('')}</div>`
      : '<p class="panel empty">No hay pedidos para imprimir.</p>'}
  </section>`;
}

function gridProducts(products = state.products) {
  return [...products.filter(product => product.components), ...products.filter(product => !product.components)];
}

function sortedFractionatedProducts(products, ingredients) {
  const positions = new Map(ingredients.map(({id}, index) => [id, index]));
  return products.filter(({kind}) => kind === 'package').sort((a, b) =>
    (positions.get(a.ingredientId) ?? ingredients.length) - (positions.get(b.ingredientId) ?? ingredients.length) || b.weight - a.weight);
}

function orderGrid() {
  const products = gridProducts();
  const balances = orderBalances({...state, products}, fraccionadoStock());
  const restock = roasterStockQuantities(state);
  const destinations = orders.map(order => `<th scope="col">${esc(orderTitle(order))}</th>`).join('');
  const balanceRows = products.map((p, i) => `<tr>
    <th scope="row"><span title="${esc(p.name)}">${esc(p.name)}</span></th>
    <td>${fmt(p.stock)}</td>
    <td id="direct-${i}">${fmt(balances[i].direct)}</td>
    <td id="blends-${i}">${fmt(balances[i].blends)}</td>
    <td class="computed" id="need-${i}">${fmt(balances[i].need)}</td>
    <td class="surplus" id="surplus-${i}">${balances[i].surplus ? fmt(balances[i].surplus) : '—'}</td>
  </tr>`).join('');
  const orderRows = products.map(p => `<tr>
    <th class="orders-product" scope="row"><span title="${esc(p.name)}">${esc(p.name)}</span></th>
    <td>${fmt(restock.get(p.id) ?? 0)}</td>
    ${p.orders.map(value => `<td>${fmt(value)}</td>`).join('')}
  </tr>`).join('');
  return `
    <div class="panel">
      <div class="panel-head">
        <div><h2>Pedidos y stock</h2><p>Cantidades en kg. Editá los pedidos para modificar los totales.</p></div>
      </div>
      ${products.length ? `<div class="order-grid">
        <table class="order-balances" aria-label="Stock y producción por café o blend">
          <thead><tr>
            <th scope="col">Café o blend</th><th scope="col">Stock inicial</th>
            <th scope="col" aria-label="Stock necesario directo"><span>Stock necesario </span>directo</th>
            <th scope="col" aria-label="Stock necesario blends"><span>Stock necesario </span>blends</th>
            <th scope="col">Falta producir</th><th scope="col">Excedente</th>
          </tr></thead>
          <tbody>${balanceRows}</tbody>
        </table>
        <div class="order-columns" tabindex="0" role="region" aria-label="Pedidos por café o blend">
          <table id="orders-table">
            <thead><tr><th class="orders-product" scope="col">Café o blend</th><th scope="col">Stock tostador</th>${destinations}</tr></thead>
            <tbody>${orderRows}</tbody>
          </table>
        </div>
      </div>` : '<p class="config-empty">Agregá cafés o blends desde Configuración.</p>'}
    </div>`;
}

function updateStockButton(primary = false) {
  return `<button id="load-stock"${primary ? ' class="primary"' : ''} type="button" aria-haspopup="dialog">Actualizar stock inicial</button>`;
}

function stockEntryRow(product, kind, {date = '', number = '', quantity = 0} = {}) {
  const label = esc(product.name);
  const existing = kind !== 'new';
  return `<div class="stock-entry${existing ? '' : ' stock-entry-new'}" data-stock-entry="${kind}"
      data-stock-date="${date}" data-stock-number="${esc(number)}">
    <label><span>Fecha</span><input data-stock-field="date" type="date" min="0001-01-01" max="${session.date}"
      value="${date}" aria-label="${label}, fecha de stock"></label>
    <label><span>Lote</span><input data-stock-field="number" value="${esc(number)}" maxlength="100" autocomplete="off"
      placeholder="${kind === 'undated' ? 'Sin identificar' : ''}" aria-label="${label}, número de lote"></label>
    <label><span>Stock (kg)</span><input data-stock-field="quantity" inputmode="decimal" autocomplete="off"
      value="${existing ? preciseDecimal.format(quantity) : ''}" aria-label="${label}, stock en kilos"></label>
    ${existing ? `<label><span>Ajuste (kg)</span><input data-stock-field="adjustment" inputmode="decimal" autocomplete="off"
      aria-label="${label}, ajuste en kilos"></label>
    <button class="stock-entry-adjust" type="button" data-apply-stock-adjustment aria-label="Aplicar ajuste a ${label}" title="Aplicar ajuste">+</button>` : ''}
  </div>`;
}

function currentStockView() {
  const sections = gridProducts().map(product => {
    const {id, name, stock, stockLots = []} = product;
    const undated = undatedCurrentStock(product);
    return `<section class="stock-product" data-stock-product="${id}" aria-labelledby="stock-product-${id}">
      <div class="stock-product-heading">
        <h3 id="stock-product-${id}">${esc(name)}</h3>
        <strong data-stock-total>${orderKg.format(stock)} kg</strong>
      </div>
      ${stockLots.map(lot => stockEntryRow(product, 'dated', lot)).join('')}
      ${undated ? stockEntryRow(product, 'undated', {quantity: undated}) : ''}
      ${stockEntryRow(product, 'new')}
    </section>`;
  }).join('');
  return `<section class="panel stock-panel stock-current-panel" aria-labelledby="stock-heading">
    <div class="panel-head">
      <div><h2 id="stock-heading">Stock inicial</h2><p>Café tostado disponible por fecha y lote.</p></div>
      ${sections ? `<div class="actions">
        ${updateStockButton(true)}
        <button id="clear-stock" class="clear-action" type="button" aria-label="Vaciar stock inicial">Vaciar</button>
      </div>` : ''}
    </div>
    ${sections ? `<div class="stock-entry stock-entry-heading" aria-hidden="true">
      <span>Fecha</span><span>Lote</span><span>Stock (kg)</span><span>Ajuste (kg)</span>
    </div>${sections}` : '<p class="config-empty">Agregá cafés o blends desde Configuración.</p>'}
  </section>`;
}

function stockView() {
  if (tab === 'stock') return currentStockView();
  const rows = gridProducts().map((product, row) => `<tr>
    <td>${esc(product.name)}</td>
    <td>${input(product.target, `data-row="${row}" data-col="0"`, `${product.name}, Stock tostador`)}</td>
  </tr>`).join('');
  return `<section class="panel stock-panel" aria-labelledby="stock-heading">
    <div class="panel-head">
      <div><h2 id="stock-heading">Stock tostador</h2><p>Estos kg se guardan al salir de cada celda. Se cargan al usar la plantilla, reiniciar producción o abrir una nueva jornada.</p></div>
    </div>
    ${rows ? `<div class="table-wrap"><table>
      <thead><tr><th>Café o blend</th><th>Kg</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>` : '<p class="config-empty">Agregá cafés o blends desde Configuración.</p>'}
  </section>`;
}

function saveStockEntry(row, {adjust = false, focus = false} = {}) {
  if (changingSession) return;
  const group = row.closest('[data-stock-product]');
  const productId = Number(group.dataset.stockProduct);
  const {stockEntry: kind, stockDate, stockNumber} = row.dataset;
  const previous = kind === 'new' ? undefined : {date: stockDate, number: stockNumber};
  const date = row.querySelector('[data-stock-field="date"]');
  const number = row.querySelector('[data-stock-field="number"]');
  const quantity = row.querySelector('[data-stock-field="quantity"]');
  const adjustment = row.querySelector('[data-stock-field="adjustment"]');
  const fields = [date, number, quantity];
  const dirty = fields.some(field => field.value !== field.defaultValue);
  if ((!dirty && !adjust) || (adjust && !adjustment.value.trim() && !dirty)) return;
  if (kind === 'new' && !quantity.value.trim()) return;

  let field = date;
  try {
    if (!date.validity.valid) throw new Error('Ingresá una fecha válida para el lote.');
    const dated = kind !== 'undated' || date.value || number.value.trim();
    if (dated && !date.value) throw new Error('Ingresá la fecha del lote.');
    field = number;
    const lot = {date: date.value, number: number.value.trim()};
    if (dated && !lot.number) throw new Error('Ingresá el número de lote.');
    field = quantity;
    const kilos = numeric(quantity.value, !dated);
    field = adjust ? adjustment : quantity;
    const delta = adjust ? numeric(adjustment.value.trim().replace(/^\+(?=\d)/, ''), true) : 0;
    const next = editCurrentStockEntry(state, productId, previous, {...lot, quantity: kilos}, delta);
    const product = next.products.find(({id}) => id === productId);
    const savedLot = product.stockLots?.find(entry => entry.date === lot.date && entry.number === lot.number);
    const savedQuantity = dated ? savedLot?.quantity ?? 0 : undatedCurrentStock(product);
    const renamed = kind === 'dated' && savedLot && (stockDate !== lot.date || stockNumber !== lot.number);
    const stockAssignments = renamed ? renamePortioningStockLot(portioningStock, productId, previous, lot) : portioningStock;
    const blendAssignments = renamed ? renameBlendComponentStockLot(blendComponentStock, productId, previous, lot) : blendComponentStock;
    commitGrid(next, adjust ? 'Ajuste de stock guardado' : 'Stock inicial guardado', stockAssignments, blendAssignments);
    group.querySelector('[data-stock-total]').textContent = `${orderKg.format(product.stock)} kg`;
    for (const input of row.querySelectorAll('[aria-invalid="true"]')) input.removeAttribute('aria-invalid');
    if (!hasInvalid()) notice();

    const blank = group.querySelector('[data-stock-entry="new"]');
    if (kind === 'new') {
      blank.insertAdjacentHTML('beforebegin', stockEntryRow(product, 'dated', savedLot));
      for (const input of fields) input.value = '';
      if (focus) date.focus();
      return;
    }
    if (!savedQuantity || (kind === 'undated' && dated)) {
      if (savedLot) blank.insertAdjacentHTML('beforebegin', stockEntryRow(product, 'dated', savedLot));
      row.remove();
      if (focus) blank.querySelector('input').focus();
      return;
    }
    Object.assign(row.dataset, {stockDate: lot.date, stockNumber: lot.number});
    date.defaultValue = date.value;
    number.value = number.defaultValue = lot.number;
    quantity.value = quantity.defaultValue = preciseDecimal.format(savedQuantity);
    if (adjust) adjustment.value = '';
  } catch (err) {
    field.setAttribute('aria-invalid', 'true');
    notice(err.message);
    if (focus) field.focus();
  }
}

function roastDifferenceStatus({batch, loss, roasted}, difference) {
  if (difference < 0) return 'deficit';
  if (difference === null || difference === 0) return 'normal';

  const roastedPerBatch = batch * (1 - loss);
  const tolerance = Math.max(roasted, roastedPerBatch, difference) * Number.EPSILON * 4;
  if (difference <= tolerance) return 'normal';
  const smallSurplus = difference < 1 - tolerance;
  const largeSurplus = difference >= roastedPerBatch - 1 - tolerance;
  return smallSurplus || largeSurplus ? 'warning' : 'normal';
}

function roastCard(coffee) {
  const {id, name, batches, plannedBatches, difference, needsReview} = coffee;
  const field = id === undefined ? `data-roast-batches="" data-roast-name="${esc(name)}"` : `data-roast-batches="${id}"`;
  return `<article class="roast-card">
    <h3>${esc(name)}</h3>
    <div class="roast-batches">
      <input ${field} inputmode="numeric" autocomplete="off" value="${preciseKg.format(plannedBatches)}" aria-label="Bachas para ${esc(name)}">
      <strong class="roast-print-batches">${fmt(plannedBatches)}</strong>
      <span data-roast-unit>${plannedBatches === 1 ? 'bacha' : 'bachas'}</span>
    </div>
    <p>${fmt(batches)} bachas calculadas</p>
    <p>Diferencia <strong data-roast-difference data-roast-difference-status="${roastDifferenceStatus(coffee, difference)}"><span data-roast-difference-value>${difference === null ? '—' : signedKg.format(difference)}</span>${difference === null ? '' : ' kg tostados'}</strong></p>
    <span class="totals-status" data-roast-review${needsReview ? '' : ' hidden'}>Plan para revisar</span>
  </article>`;
}

function roastView() {
  const {totals, coffees} = liveRoast;
  const cards = roastCards(coffees, roastPlan).map(roastCard).join('');
  const rows = coffees.map(o => `<tr>
    <td>${esc(o.name)}</td><td data-roast-needed="${o.id}">${fmt(o.roasted)}</td><td>${fmt(o.loss * 100)} %</td>
    <td class="computed">${fmt(o.green)}</td><td>${fmt(o.batch)}</td><td>${fmt(o.batches)}</td>
  </tr>`).join('');
  return `
    <div id="roast-plan-warning" class="roast-status" role="status" hidden>
      <strong>Plan de tueste desactualizado.</strong>
      <button type="button" class="text-button" data-regenerate="roast">Regenerar</button>
    </div>
    <section class="panel roast-plan" aria-labelledby="roast-plan-title">
      <div class="panel-head panel-head-stacked">
        <div class="panel-head-row">
          <h2 id="roast-plan-title">Plan de tueste</h2>
          <div class="actions">
            <button class="warning-action" id="regenerate-roast" type="button" data-regenerate="roast">Regenerar</button>
          </div>
          <span class="print-date" id="roast-print-date"></span>
        </div>
        <div class="panel-head-row roast-plan-tools">
          <div class="actions">
            <button id="load-roast-lot" type="button" aria-haspopup="dialog">Ingresar lote</button>
            <button id="load-manual-roast" type="button" aria-haspopup="dialog">Ingresar tueste</button>
          </div>
          <div class="actions">
            <button class="primary" type="button" data-print-roast="production"${roastProduction.rows.length ? '' : ' disabled'}>Imprimir tueste</button>
            <button class="primary" type="button" data-print-roast="labels"${roastLabels.length ? '' : ' disabled'}>Imprimir etiquetas</button>
          </div>
        </div>
      </div>
      <div class="roast-cards">${cards || '<p class="roast-empty">Por ahora no hay cafés para tostar.</p>'}</div>
    </section>
    <details id="roast-calculation"${roastCalculationOpen ? ' open' : ''}>
      <summary>Ver cálculo de tueste</summary>
      <div class="panel">
        <div class="panel-head"><h2>Cálculo de tueste</h2></div>
        <div class="table-wrap"><table>
        <thead><tr><th>Café</th><th>Tostado necesario · kg</th><th>Merma</th><th>Verde necesario · kg</th><th>Carga · kg/bacha</th><th>Bachas equivalentes</th></tr></thead>
        <tbody>${rows}<tr class="total"><td>Total</td><td>${fmt(totals.roasted)}</td><td>—</td><td>${fmt(totals.green)}</td><td>—</td><td>—</td></tr></tbody>
      </table></div>
      <div class="hint">El cálculo aplica el stock tostado disponible a los pedidos directos y a los componentes de los blends. Verde necesario = tostado necesario ÷ (1 − merma).</div></div>
    </details>`;
}

function roastLabelsView() {
  const columns = [['coffee1', 'Línea 1'], ['coffee2', 'Línea 2'], ['date', 'Fecha'], ['lot', 'Lote']];
  const rows = roastLabels.map((row, index) => `<tr>
    ${columns.map(([field, label]) => `<td><input value="${esc(row[field])}" autocomplete="off"
      data-label-row="${index}" data-label-field="${field}" aria-label="${label}, etiqueta ${index + 1}"></td>`).join('')}
    <td><button type="button" data-remove-roast-label="${index}" aria-label="Quitar etiqueta ${index + 1}">Quitar</button></td>
  </tr>`).join('');
  return `<section class="panel roast-print-panel" aria-labelledby="roast-labels-title">
    <div class="panel-head">
      <h3 id="roast-labels-title">Etiquetas bachas</h3>
      <div class="actions">
        <button id="add-roast-label" type="button">+ Agregar fila</button>
        <button class="primary" type="button" data-print-roast="labels"${rows ? '' : ' disabled'}>Imprimir</button>
      </div>
    </div>
    <div class="table-wrap"><table class="roast-labels-table">
      <thead><tr>${columns.map(([, label]) => `<th scope="col">${label}</th>`).join('')}
        <th scope="col"><span class="sr-only">Acciones</span></th>
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="5">Todavía no hay etiquetas.</td></tr>'}</tbody>
      <tfoot>${printAddRow(5, 'add-roast-label-bottom')}</tfoot>
    </table></div>
  </section>`;
}

function roastProductionView() {
  const rows = roastProduction.rows.map(({coffee, batch, batches}, index) => `<tr>
    <td><input value="${esc(coffee)}" autocomplete="off" data-production-row="${index}" data-production-field="coffee"
      aria-label="Café, fila ${index + 1}"></td>
    <td><input value="${batch === null ? '' : preciseDecimal.format(batch)}" inputmode="decimal" autocomplete="off"
      data-production-row="${index}" data-production-field="batch" aria-label="Carga por bacha, fila ${index + 1}"></td>
    <td><input value="${batches}" inputmode="numeric" autocomplete="off"
      data-production-row="${index}" data-production-field="batches" aria-label="Bachas, fila ${index + 1}"></td>
    <td><button type="button" data-remove-roast-production="${index}" aria-label="Quitar fila de producción ${index + 1}">Quitar</button></td>
  </tr>`).join('');
  return `<section class="panel roast-print-panel" aria-labelledby="roast-production-title">
    <div class="panel-head">
      <h3 id="roast-production-title">Plan de tueste</h3>
      <div class="actions">
        <button id="add-roast-production" type="button">+ Agregar fila</button>
        <button class="primary" type="button" data-print-roast="production"${rows ? '' : ' disabled'}>Imprimir</button>
      </div>
    </div>
    <div class="roast-print-fields">
      <label>Fecha<input type="date" data-production-field="date" value="${esc(roastProduction.date)}" min="0001-01-01" max="9999-12-31"></label>
      <label>Lote<input data-production-field="lot" value="${esc(roastProduction.lot)}" autocomplete="off"></label>
    </div>
    <div class="table-wrap"><table class="roast-production-table">
      <thead><tr><th scope="col">Café</th><th scope="col">Carga por bacha · kg</th><th scope="col">Bachas</th>
        <th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="4">Todavía no hay filas de producción.</td></tr>'}</tbody>
      <tfoot><tr><th scope="row" colspan="2">Total de bachas</th>
        <td id="roast-production-total">${fmt(totalRoastBatches(roastProduction.rows))}</td><td></td></tr>
        ${printAddRow(4, 'add-roast-production-bottom')}</tfoot>
    </table></div>
  </section>`;
}

function roastPrintView() {
  return `<section class="roast-print" aria-labelledby="roast-print-title">
    <header class="roast-print-header">
      <h2 id="roast-print-title">Impresión</h2>
      <button class="warning-action" id="reset-roast-print" type="button" data-regenerate="print">Restablecer</button>
    </header>
    ${roastProductionView()}
    ${roastLabelsView()}
  </section>`;
}

async function downloadPrint(button) {
  const printOrders = button.id === 'print-orders';
  const production = button.dataset.printRoast === 'production';
  const date = printOrders ? productionDate() : session.date;
  const data = printOrders ? {date, orders: ordersForPrint()} : production ? roastProduction : roastLabels;
  const name = printOrders ? 'pedidos' : production ? 'produccion-a-realizar' : 'etiquetas-tueste';
  const filename = `${name}-${date}.pdf`;
  button.disabled = true;
  try {
    const {createOrdersPdf, createRoastLabelsPdf, createRoastProductionPdf} = await import('./print-pdf.mjs');
    const createPdf = printOrders ? createOrdersPdf : production ? createRoastProductionPdf : createRoastLabelsPdf;
    downloadFile(new Blob([await createPdf(data)], {type: 'application/pdf'}), filename);
  } finally {
    button.disabled = printOrders ? !orderPrint.length : production ? !roastProduction.rows.length : !roastLabels.length;
  }
}

function roastLotFields() {
  const productNames = new Map(state.lots.map(({id}) => [id, []]));
  for (const {product, lot} of productLots(state)) productNames.get(lot.id).push(product.name);
  return state.lots.map(({id, name, number, date}) => {
    const products = productNames.get(id);
    return `<fieldset class="roast-lot">
      <legend>${esc(name)}</legend>
      <div class="roast-lot-inputs">
        <label>Número de lote<input name="number-${id}" data-lot-id="${id}" data-lot-field="number" value="${esc(number)}" maxlength="100" autocomplete="off"></label>
        <label>Fecha<input type="date" name="date-${id}" data-lot-id="${id}" data-lot-field="date" value="${esc(date)}" min="0001-01-01" max="9999-12-31"></label>
      </div>
      <p>${products.length ? `Productos asignados: ${esc(products.join(', '))}` : 'Sin productos asignados.'}</p>
    </fieldset>`;
  }).join('');
}

function roastLotsView() {
  return `<section class="panel" aria-labelledby="roast-lots-title">
    <div class="panel-head">
      <h2 id="roast-lots-title">Lotes y fechas</h2>
      <button id="reset-roast-lots" class="clear-action" type="button">Reiniciar lotes</button>
    </div>
    <div class="roast-lot-fields">${roastLotFields()}</div>
  </section>`;
}

function saveRoastLots(lots, message = 'Lotes y fechas guardados') {
  const next = validate({...state, lots});
  const changed = next.lots.some(({number, date}, index) =>
    number !== state.lots[index].number || date !== state.lots[index].date);
  if (!changed) return;
  const currentPrint = roastLabelDefaults(state, session.date);
  const nextPrint = roastLabelDefaults(next, session.date);
  if (nextPrint.date !== currentPrint.date || nextPrint.lot !== currentPrint.lot) {
    regenerateRoastPrint(next, roastPlan);
  }
  state = next;
  save(message);
  refreshSummary();
  refreshNavigation();
}

function editRoastLot(el) {
  if (!el.validity.valid) throw new Error('Ingresá una fecha válida.');
  const id = Number(el.dataset.lotId);
  saveRoastLots(state.lots.map(lot => lot.id === id ? {...lot, [el.dataset.lotField]: el.value} : lot));
}

const roastLotDialog = $('#roast-lot-dialog');
const roastLotForm = $('#roast-lot-form');
const roastLotError = $('#roast-lot-error');

function openRoastLot(title) {
  $('#roast-lot-title').textContent = title;
  $('#roast-lot-fields').innerHTML = roastLotFields();
  roastLotError.hidden = true;
  roastLotDialog.showModal();
}

$('#cancel-roast-lot').onclick = () => roastLotDialog.close();
roastLotForm.onsubmit = e => {
  e.preventDefault();
  if (changingSession) return;
  try {
    const fields = new FormData(roastLotForm);
    saveRoastLots(state.lots.map(lot => ({
      ...lot,
      number: fields.get(`number-${lot.id}`),
      date: fields.get(`date-${lot.id}`),
    })));
    roastLotDialog.close();
    notice();
  } catch (err) {
    roastLotError.textContent = err.message;
    roastLotError.hidden = false;
  }
};

const manualRoastDialog = $('#manual-roast-dialog');
const manualRoastForm = $('#manual-roast-form');
const manualRoastError = $('#manual-roast-error');

function openManualRoast() {
  manualRoastForm.reset();
  manualRoastError.hidden = true;
  $('#manual-roast-coffees').innerHTML = liveRoast.coffees.map(({name}) => `<option value="${esc(name)}"></option>`).join('');
  manualRoastDialog.showModal();
}

$('#cancel-manual-roast').onclick = () => manualRoastDialog.close();
manualRoastForm.onsubmit = e => {
  e.preventDefault();
  if (changingSession) return;
  try {
    const {coffee, batches} = manualRoastForm.elements;
    const value = batches.value.trim();
    const next = addRoastBatches(liveRoast.coffees, roastPlan, coffee.value, /^\d+$/.test(value) ? Number(value) : NaN);
    regenerateRoastPrint(state, next);
    roastPlan = next;
    save('Tueste agregado al plan');
    manualRoastDialog.close();
    notice();
    render();
    $('#load-manual-roast').focus({preventScroll: true});
  } catch (err) {
    manualRoastError.textContent = err.message;
    manualRoastError.hidden = false;
  }
};

function lotSelect(lotId, attrs, label) {
  const options = draft.lots.map(({id, name}) =>
    `<option value="${id}"${id === lotId ? ' selected' : ''}>${esc(name || 'Lote sin nombre')}</option>`
  ).join('');
  return `<select class="config-lot" ${attrs} aria-label="${esc(label)}">${options}</select>`;
}

function configCoffeeRows() {
  return draft.origins.map((coffee, index) => {
    const field = name => `data-coffee="${index}" data-field="${name}"`;
    const name = coffee.name || `Café ${index + 1}`;
    return `<tr>
      <td>${nameInput(coffee.name, field('name'), `Nombre del café ${index + 1}`)}</td>
      <td>${input(coffee.loss * 100, field('loss'), `${name}, merma en porcentaje`)}</td>
      <td>${input(coffee.batch, field('batch'), `${name}, carga por bacha`)}</td>
      <td>${lotSelect(coffee.lotId, `data-coffee-lot="${index}"`, `Lote de ${name}`)}</td>
      <td><button data-remove-coffee="${index}" aria-label="Quitar café ${esc(name)}">Quitar</button></td>
    </tr>`;
  }).join('');
}

function recipeTotal(blend) {
  return fmt(blend.components.reduce((sum, {share}) => sum + share, 0) * 100) + ' %';
}

function configBlend(blend, index) {
  const used = new Set(blend.components.map(({coffeeId}) => coffeeId));
  const available = draft.origins.filter(coffee => !used.has(coffee.id));
  const label = blend.name || 'Blend sin nombre';
  const rows = blend.components.map(({coffeeId, share}, row) => {
    const options = draft.origins.filter(coffee => coffee.id === coffeeId || !used.has(coffee.id));
    return `<div class="blend-component">
      <select data-select-coffee data-blend="${index}" data-component="${row}" aria-label="Café ${row + 1} de ${esc(label)}">
        ${options.map(coffee => `<option value="${coffee.id}"${coffee.id === coffeeId ? ' selected' : ''}>${esc(coffee.name || 'Café sin nombre')}</option>`).join('')}
      </select>
      <div class="blend-share">
        ${input(share * 100, `data-blend="${index}" data-component="${row}"`, `Porcentaje del café ${row + 1} de ${label}`)}
        <span aria-hidden="true">%</span>
      </div>
      <button data-remove-component="${row}" data-blend="${index}" aria-label="Quitar café ${row + 1} de ${esc(label)}">Quitar</button>
    </div>`;
  }).join('');
  return `<div class="blend">
    <div class="blend-head">
      ${nameInput(blend.name, `data-blend-name="${index}"`, `Nombre de ${label}`)}
      <button data-remove-blend="${index}" aria-label="Quitar blend ${esc(label)}">Quitar blend</button>
    </div>
    <label class="blend-lot">Lote ${lotSelect(blend.lotId, `data-blend-lot="${index}"`, `Lote de ${label}`)}</label>
    <div class="blend-recipe">${rows || '<p>Agregá los cafés que forman la receta.</p>'}</div>
    <div class="blend-footer">
      <button data-add-component="${index}"${available.length ? '' : ' disabled'}>+ Agregar café a la receta</button>
      <span>Total de la receta <strong id="recipe-sum-${index}">${recipeTotal(blend)}</strong></span>
    </div>
  </div>`;
}

function configLots() {
  const [general, ...customLots] = draft.lots;
  const rows = customLots.map(({id, name}) => `<tr>
    <td>${nameInput(name, `data-lot-name="${id}"`, `Nombre del lote ${name || 'nuevo'}`)}</td>
    <td><button data-remove-lot="${id}" aria-label="Quitar lote ${esc(name || 'sin nombre')}">Quitar</button></td>
  </tr>`).join('');
  return `<section class="panel" aria-labelledby="config-lots-title">
    <div class="panel-head">
      <h2 id="config-lots-title">Lotes</h2>
      <button id="add-lot" type="button" aria-haspopup="dialog">+ Agregar lote</button>
    </div>
    <div class="table-wrap"><table class="lot-config-table">
      <thead><tr><th scope="col">Nombre</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody><tr><td>${esc(general.name)}</td><td></td></tr>${rows}</tbody>
    </table></div>
  </section>`;
}

function configBulkProducts(ingredients) {
  const byId = new Map(draft.orderProducts.filter(({kind}) => kind === 'bulk').map(product => [product.ingredientId, product]));
  const rows = ingredients.map(({id: ingredientId, name: ingredientName}) => {
    const {id, name, active} = byId.get(ingredientId);
    return `<tr>
      <td>${esc(ingredientName || 'Sin nombre')}</td>
      <td>${nameInput(name, `data-order-product-id="${id}" data-field="name"`, `Nombre del granel de ${ingredientName || 'café sin nombre'}`)}</td>
      <td><input type="checkbox" data-order-product-id="${id}" data-field="active" aria-label="Granel activo de ${esc(ingredientName || 'café sin nombre')}"${active ? ' checked' : ''}></td>
    </tr>`;
  }).join('');
  return `<section class="panel" aria-labelledby="bulk-products-title">
    <div class="panel-head"><h2 id="bulk-products-title">Café granel</h2></div>
    ${rows ? `<div class="table-wrap"><table class="order-product-table bulk-product-table">
      <thead><tr><th scope="col">Café</th><th scope="col">Nombre</th><th scope="col">Activo</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>` : '<p class="config-empty">Agregá un café o blend para ofrecerlo a granel.</p>'}
  </section>`;
}

function configFractionatedProducts(ingredients) {
  const rows = sortedFractionatedProducts(draft.orderProducts, ingredients).map(({id, name, ingredientId, weight}) => {
    const label = name || 'producto nuevo';
    const field = key => `data-order-product-id="${id}" data-field="${key}"`;
    return `<tr data-fractionated-product="${id}">
      <td>${nameInput(name, field('name'), `Nombre de ${label}`)}</td>
      <td><select class="config-select" ${field('ingredientId')} aria-label="Café o blend de ${esc(label)}">
        <option value="">Elegí un café o blend</option>
        ${ingredients.map(ingredient => `<option value="${ingredient.id}"${ingredient.id === ingredientId ? ' selected' : ''}>${esc(ingredient.name || 'Sin nombre')}</option>`).join('')}
      </select></td>
      <td>${input(weight, field('weight'), `Peso en kg de ${label}`)}</td>
      <td><button type="button" data-remove-order-product="${id}" aria-label="Quitar ${esc(label)}">Quitar</button></td>
    </tr>`;
  }).join('');
  return `<section class="panel" aria-labelledby="fractionated-products-title">
    <div class="panel-head">
      <h2 id="fractionated-products-title">Café fraccionado</h2>
      <button id="add-fractionated" type="button"${ingredients.length ? '' : ' disabled'}>+ Agregar producto</button>
    </div>
    ${rows ? `<div class="table-wrap"><table class="order-product-table fractionated-table">
      <thead><tr><th scope="col">Nombre</th><th scope="col">Café o blend</th><th scope="col">Peso · kg</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>` : `<p class="config-empty">${ingredients.length ? 'Todavía no hay cafés fraccionados.' : 'Agregá un café o blend para poder crear productos.'}</p>`}
  </section>`;
}

function repositionFractionatedProduct(field) {
  const row = field.closest('[data-fractionated-product]');
  const tableBody = row.parentElement;
  const products = sortedFractionatedProducts(draft.orderProducts, gridProducts(draft.products));
  const index = products.findIndex(({id}) => id === Number(row.dataset.fractionatedProduct));
  const next = products[index + 1];
  const sibling = next ? tableBody.querySelector(`[data-fractionated-product="${next.id}"]`) : null;
  if (sibling === row.nextElementSibling) return;
  const focused = document.activeElement === field;
  tableBody.insertBefore(row, sibling);
  if (focused) field.focus({preventScroll: true});
}

function configNonCoffeeProducts() {
  const rows = draft.orderProducts.filter(({kind}) => kind === 'other').map(({id, name}) => `<tr>
    <td>${nameInput(name, `data-order-product-id="${id}" data-field="name"`, `Nombre de ${name || 'producto nuevo'}`)}</td>
    <td><button type="button" data-remove-order-product="${id}" aria-label="Quitar ${esc(name || 'producto nuevo')}">Quitar</button></td>
  </tr>`).join('');
  return `<section class="panel" aria-labelledby="non-coffee-products-title">
    <div class="panel-head">
      <h2 id="non-coffee-products-title">No-café</h2>
      <button id="add-non-coffee" type="button">+ Agregar producto</button>
    </div>
    ${rows ? `<div class="table-wrap"><table class="order-product-table non-coffee-table">
      <thead><tr><th scope="col">Nombre</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>` : '<p class="config-empty">Todavía no hay productos sin café.</p>'}
  </section>`;
}

function configProductsView() {
  const ingredients = gridProducts(draft.products);
  return configBulkProducts(ingredients) + configFractionatedProducts(ingredients) + configNonCoffeeProducts();
}

function historyView() {
  const options = historyEntries?.map(({id, date, openedAt}) => {
    const label = `${planningDate.format(new Date(`${date}T12:00:00Z`))} · ${historyTime.format(new Date(openedAt))}`;
    return `<option value="${id}"${id === historySelection ? ' selected' : ''}>${esc(label)}</option>`;
  }).join('');
  let status = historyEntries ? 'Todavía no hay jornadas anteriores.' : 'Cargando jornadas…';
  if (historyError) status = historyError;
  const chooser = options ? `<label for="history-session">Jornada</label>
    <select id="history-session"><option value="">Elegí una jornada</option>${options}</select>` : '';
  return `<section class="panel">
    <div class="panel-head"><h2>Historial</h2></div>
    <div class="history-content">
      ${chooser}
      ${!chooser || historyError ? `<p role="status">${esc(status)}</p>` : ''}
      ${historyRecord ? `<div class="actions"><button type="button" id="edit-history">Editar jornada</button></div>
        ${historyDetails(historyRecord)}` : historySelection && !historyError ? '<p role="status">Cargando jornada…</p>' : ''}
    </div>
  </section>`;
}

function historyDetails({snapshot}) {
  const {planning, orders: archivedOrders, roastPlan: archivedPlan} = restorePlanning(snapshot);
  const coffees = new Map(planning.origins.map(coffee => [coffee.id, coffee.name]));
  const restock = planning.roasterStockOrder ?? generateRoasterStockOrder(planning);
  const restockQuantities = roasterStockQuantities(planning);
  const orderEntries = [{name: 'Stock tostador', ...restock}, ...archivedOrders].map(order => `<details>
    <summary>${esc(orderTitle(order))} · ${orderKg.format(orderWeight(order))} kg${order.enabled === false ? ' · No se usa' : ''}</summary>
    ${order.wholesale ? `<dl class="wholesale-metadata">${wholesaleMetadata(order.wholesale)}</dl>` : ''}
    <ul>${order.lines.map(line => `<li>${esc(line.name)} · ${orderLineQuantity(line)}</li>`).join('')}</ul>
  </details>`).join('');
  return `<h3>Pedidos</h3>${orderEntries}
    <h3>Stock por café o blend</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>Café o blend</th><th>Stock inicial · kg</th><th>Stock tostador · kg</th></tr></thead>
      <tbody>${gridProducts(planning.products).map(({id, name, stock}) => `<tr><td>${esc(name)}</td><td>${fmt(stock)}</td><td>${fmt(restockQuantities.get(id) ?? 0)}</td></tr>`).join('')}</tbody>
    </table></div>
    <h3>Lotes</h3>
    <ul>${planning.lots.map(({name, number, date}) => `<li>${esc(name)} · ${esc(number || 'Sin número')}${date ? ` · ${esc(date)}` : ''}</li>`).join('')}</ul>
    <h3>Plan de tueste</h3>
    ${archivedPlan.length ? `<ul>${archivedPlan.map(({coffeeId, name, batches}) => `<li>${esc(name ?? coffees.get(coffeeId))} · ${fmt(batches)} ${batches === 1 ? 'bacha' : 'bachas'}</li>`).join('')}</ul>` : '<p>Sin bachas planificadas.</p>'}`;
}

async function loadHistory() {
  historyEntries = historySelection = historyRecord = null;
  historyError = '';
  render();
  try {
    historyEntries = await d1Request('historial');
  } catch (err) {
    historyError = err.message;
  }
  if (tab === 'history') render();
}

async function selectHistory(id) {
  historySelection = id;
  historyRecord = null;
  historyError = '';
  render();
  $('#history-session').focus();
  if (!id) return;
  try {
    const record = await d1Request(`historial/${id}`);
    if (historySelection === id) historyRecord = record;
  } catch (err) {
    if (historySelection === id) historyError = err.message;
  }
  if (tab === 'history' && historySelection === id) {
    const wasFocused = document.activeElement.id === 'history-session';
    render();
    if (wasFocused) $('#history-session').focus();
  }
}

async function editHistory(id) {
  if (changingSession || hasInvalid() || (dirty && !confirm('¿Descartar los cambios de configuración sin guardar?'))) return;
  changingSession = true;
  $('main').inert = true;
  try {
    await saveQueue;
    if (saveError) throw saveError;
    applySession(await d1Request(`historial/${id}`));
    tab = 'pedidos';
    $('#saved').textContent = 'Jornada del historial cargada';
    notice();
    render();
  } catch (err) {
    notice(err.message);
  } finally {
    $('main').inert = false;
    changingSession = false;
  }
}

function configCoffeeView() {
  const blends = draft.products.map((product, index) => product.components ? configBlend(product, index) : '').join('');
  return `<div class="panel">
    <div class="panel-head">
      <div><h2>Cafés</h2><p>La carga por bacha se mide en kg de café verde.</p></div>
      <button id="add-coffee">+ Agregar café</button>
    </div>
    <div class="table-wrap"><table class="coffee-table">
      <thead><tr><th>Café</th><th>Merma · %</th><th>Carga por bacha · kg</th><th>Lote</th><th><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${configCoffeeRows() || '<tr><td colspan="5">Todavía no hay cafés.</td></tr>'}</tbody>
    </table></div>
  </div>
  <div class="panel">
    <div class="panel-head">
      <div><h2>Blends</h2><p>Los porcentajes de cada receta deben sumar 100 %.</p></div>
      <button id="add-blend">+ Agregar blend</button>
    </div>
    ${blends || '<p class="config-empty">Todavía no hay blends.</p>'}
  </div>`;
}

function configView() {
  const coffees = tab === 'config-coffees';
  return `<div class="config-toolbar">
    ${coffees ? '<p>Los cambios actualizan el cálculo de tueste. Revisá las bachas de los cafés afectados.</p>' : ''}
    <div class="actions">${tab === 'config-products' ? '<button id="export-catalog" type="button">Exportar productos</button>' : ''}
      <button id="discard-config">Descartar</button><button id="save-config" class="primary">Guardar cambios</button></div>
  </div>
  ${coffees ? configCoffeeView() : tab === 'config-products' ? configProductsView() : configLots()}`;
}

function render() {
  const orderScroll = $('.order-columns')?.scrollLeft;
  const calculation = $('#roast-calculation');
  if (calculation) roastCalculationOpen = calculation.open;
  try {
    liveRoast = calculateRoast(state, fraccionadoStock());
  } catch (err) {
    liveRoast = null;
    if (tab === 'tueste') notice(err.message);
  }
  if (tab === 'tueste') {
    $('#content').innerHTML = liveRoast ? roastView() : '';
  } else if (tab === 'roast-lots') {
    $('#content').innerHTML = roastLotsView();
  } else if (tab === 'roast-labels') {
    $('#content').innerHTML = roastPrintView();
  } else if (tab === 'fraccionado') {
    $('#content').innerHTML = portioningView();
  } else if (tab === 'portioning-print') {
    $('#content').innerHTML = portioningPrintView();
  } else if (tab === 'order-print') {
    $('#content').innerHTML = orderPrintView();
  } else if (tab === 'wholesale') {
    $('#content').innerHTML = wholesaleView();
    refreshWholesaleSelection();
  } else if (tab === 'history') {
    $('#content').innerHTML = historyView();
  } else {
    $('#content').innerHTML = tab === 'pedidos' ? ordersView() : configTabs.includes(tab) ? configView() : stockView();
  }
  const orderColumns = $('.order-columns');
  if (orderColumns && orderScroll) orderColumns.scrollLeft = orderScroll;
  refreshSummary();
  refreshNavigation();
}

function refreshNavigation() {
  const planNeedsReview = roastPlanStale || roastCards(liveRoast?.coffees ?? [], roastPlan).some(card => card.needsReview);
  const planWarning = $('#roast-plan-warning');
  if (planWarning) planWarning.hidden = !planNeedsReview;
  document.querySelectorAll('[data-tab]').forEach(b => {
    const active = b.dataset.tab === tab;
    const stale = b.dataset.tab === 'tueste' && planNeedsReview;
    b.classList.toggle('active', active || (b.dataset.tab === 'config' && configTabs.includes(tab)));
    b.setAttribute('aria-current', active ? 'page' : 'false');
    b.dataset.stale = String(stale);
    if (stale) b.setAttribute('aria-label', `${b.textContent.trim()}, desactualizado`);
    else b.removeAttribute('aria-label');
  });
}

function setCell(product, value) {
  product.target = value;
}

function hasInvalid() {
  return !!$('#content input[aria-invalid="true"]');
}

function go(next) {
  if (next === 'config') next = 'config-coffees';
  if (!state || changingSession || next === tab) return;
  if (hasInvalid()) return notice('Corregí el valor marcado antes de continuar.');
  if (!(configTabs.includes(tab) && configTabs.includes(next))) {
    if (dirty && !confirm('Hay cambios sin guardar. ¿Descartarlos?')) return;
    dirty = false;
    if (configTabs.includes(next)) draft = structuredClone(state);
  }
  tab = next;
  if (tab === 'config-products') syncDraftProducts();
  notice();
  if (tab === 'history') void loadHistory();
  else {
    render();
    if (tab === 'wholesale') void loadWholesalePortal();
  }
}

document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
$('.brand').addEventListener('click', e => {
  e.preventDefault();
  go('pedidos');
});

function editConfig(el) {
  dirty = true;
  const {coffee, field, blendName, blend, component, lotName, orderProductId} = el.dataset;
  if (coffee !== undefined) {
    const origin = draft.origins[Number(coffee)];
    if (field === 'name') {
      origin.name = el.value.trim();
      const product = draft.products.find(p => p.coffeeId === origin.id);
      if (product) product.name = origin.name;
      document.querySelectorAll(`[data-select-coffee] option[value="${origin.id}"]`).forEach(option => {
        option.textContent = origin.name || 'Café sin nombre';
      });
    } else {
      origin[field] = numeric(el.value) / (field === 'loss' ? 100 : 1);
    }
  } else if (blendName !== undefined) {
    draft.products[Number(blendName)].name = el.value.trim();
  } else if (orderProductId !== undefined) {
    const product = draft.orderProducts.find(({id}) => id === Number(orderProductId));
    if (field === 'name') {
      product.name = el.value.trim();
      if (product.kind === 'bulk') product.customName = Boolean(product.name);
    } else if (field === 'active') {
      product.active = el.checked;
    } else {
      product.weight = numeric(el.value);
    }
  } else if (lotName !== undefined) {
    const lot = draft.lots.find(({id}) => id === Number(lotName));
    lot.name = el.value.trim();
    document.querySelectorAll(`.config-lot option[value="${lot.id}"]`).forEach(option => {
      option.textContent = lot.name || 'Lote sin nombre';
    });
  } else if (component !== undefined) {
    const product = draft.products[Number(blend)];
    product.components[Number(component)].share = numeric(el.value) / 100;
    $(`#recipe-sum-${blend}`).textContent = recipeTotal(product);
  }
}

function readRoastCard(el) {
  const coffee = el.dataset.roastName ?? liveRoast.coffees.find(({id}) => id === Number(el.dataset.roastBatches));
  const value = el.value.trim() || '0';
  const choice = roastChoice(coffee, /^\d+$/.test(value) ? Number(value) : NaN);
  return {coffee, choice};
}

function editRoastCard(el) {
  const {coffee, choice} = readRoastCard(el);
  const previous = roastPlan.find(({coffeeId, name}) => coffeeId === choice.coffeeId && name === choice.name);
  const next = setRoastChoice(roastPlan, choice);
  if (choice.batches !== (previous?.batches ?? 0)) regenerateRoastPrint(state, next);
  roastPlan = next;
  el.value = preciseKg.format(choice.batches);
  el.defaultValue = el.value;
  const card = el.closest('.roast-card');
  card.querySelector('[data-roast-review]').hidden = true;
  card.querySelector('.roast-print-batches').textContent = fmt(choice.batches);
  card.querySelector('[data-roast-unit]').textContent = choice.batches === 1 ? 'bacha' : 'bachas';
  if (typeof coffee !== 'string') {
    const difference = roastDifference(coffee, choice.batches);
    const output = card.querySelector('[data-roast-difference]');
    output.querySelector('[data-roast-difference-value]').textContent = signedKg.format(difference);
    output.dataset.roastDifferenceStatus = roastDifferenceStatus(coffee, difference);
  }
  save('Plan de tueste guardado');
  refreshNavigation();
}

function editContentField(el, edit) {
  try {
    edit();
    el.removeAttribute('aria-invalid');
    if (!hasInvalid()) notice();
  } catch (err) {
    el.setAttribute('aria-invalid', 'true');
    notice(err.message);
  }
}

function editRoastProduction(el) {
  const {productionField: field, productionRow} = el.dataset;
  if (!el.validity.valid) throw new Error('Ingresá una fecha válida.');
  if (productionRow === undefined) {
    roastProduction = {...roastProduction, [field]: el.value};
    return;
  }
  const value = field === 'coffee' ? el.value : field === 'batch' && !el.value.trim() ? null : numeric(el.value);
  if (field === 'batches' && !Number.isSafeInteger(value)) throw new Error('Ingresá una cantidad entera de bachas.');
  const index = Number(productionRow);
  const rows = roastProduction.rows.with(index, {...roastProduction.rows[index], [field]: value});
  roastProduction = {...roastProduction, rows};
  $('#roast-production-total').textContent = fmt(totalRoastBatches(rows));
}

function editPrintOrderField(el) {
  const {printOrderIndex, printOrderLine, printOrderField: field} = el.dataset;
  const index = Number(printOrderIndex);
  const ticket = orderPrint[index];
  if (printOrderLine === undefined) {
    orderPrint = orderPrint.with(index, {...ticket, name: el.value});
    return;
  }
  const line = Number(printOrderLine);
  const value = field === 'quantity' ? (el.value.trim() ? numeric(el.value) : null) : el.value;
  const lines = ticket.lines.with(line, {...ticket.lines[line], [field]: value});
  orderPrint = orderPrint.with(index, {...ticket, lines});
}

$('#content').addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.stockField !== undefined) {
    for (const field of el.closest('[data-stock-entry]').querySelectorAll('[aria-invalid="true"]')) {
      field.removeAttribute('aria-invalid');
    }
    if (!hasInvalid()) notice();
    return;
  }
  if (el.form?.id === 'portioning-limits') {
    refreshPortioningPrintButton();
    return;
  }
  if (el.dataset.portioningTicketField !== undefined) {
    editContentField(el, () => editPortioningTicketField(el));
    if (el.dataset.portioningTicketField === 'weight') refreshPortioningTicketTotal(el);
    refreshPortioningPrintButton();
    return;
  }
  if (el.dataset.portioningLabelField !== undefined) {
    editContentField(el, () => editPortioningLabel(el));
    refreshPortioningPrintButton();
    return;
  }
  if (el.dataset.portioningLabel !== undefined || el.dataset.portioningTicketSelect !== undefined) return;
  if (el.dataset.wholesaleMap !== undefined) return;
  if (el.dataset.printOrderField !== undefined) {
    editContentField(el, () => editPrintOrderField(el));
    return;
  }
  if (!el.matches('input')) return;
  if (el.dataset.labelField !== undefined) {
    const index = Number(el.dataset.labelRow);
    roastLabels = roastLabels.with(index, {...roastLabels[index], [el.dataset.labelField]: el.value});
    return;
  }
  editContentField(el, () => {
    if (el.dataset.productionField !== undefined) {
      editRoastProduction(el);
    } else if (el.dataset.row !== undefined) {
      if (tab !== 'stock' || el.value.trim() !== '-') numeric(el.value, tab === 'stock');
    } else if (el.dataset.roastBatches !== undefined) {
      readRoastCard(el);
    } else if (el.dataset.lotField !== undefined) {
      if (!el.validity.valid) throw new Error('Ingresá una fecha válida.');
    } else {
      editConfig(el);
    }
  });
});

$('#content').addEventListener('focusout', e => {
  const el = e.target;
  const stockRow = el.closest('[data-stock-entry]');
  if (stockRow) {
    if (!stockRow.contains(e.relatedTarget)) saveStockEntry(stockRow);
    return;
  }
  if (el.dataset.printOrderField !== undefined) {
    if (el.value !== el.defaultValue && !el.hasAttribute('aria-invalid')) {
      if (el.dataset.printOrderField === 'quantity') {
        const {printOrderIndex, printOrderLine} = el.dataset;
        el.value = printQuantity(orderPrint[Number(printOrderIndex)].lines[Number(printOrderLine)].quantity);
      }
      el.defaultValue = el.value;
      save('Impresión de pedidos guardada');
    }
    return;
  }
  if (el.dataset.portioningTicketField !== undefined) {
    if (el.value !== el.defaultValue && !el.hasAttribute('aria-invalid')) {
      if (el.dataset.portioningTicketField === 'weight') el.value = printQuantity(numeric(el.value));
      el.defaultValue = el.value;
      save('Impresión de fraccionado guardada');
    }
    return;
  }
  if (el.dataset.labelField !== undefined || el.dataset.productionField !== undefined || el.dataset.portioningLabelField !== undefined) {
    if (el.value !== el.defaultValue && !el.hasAttribute('aria-invalid')) {
      if (el.dataset.portioningLabelField === 'weight') el.value = decimalText(el.value);
      el.defaultValue = el.value;
      save('Impresión guardada');
    }
    return;
  }
  if (el.dataset.row === undefined || el.value === el.defaultValue) return;
  editContentField(el, () => {
    const value = numeric(el.value, tab === 'stock');
    const next = structuredClone(state);
    const product = gridProducts(next.products)[Number(el.dataset.row)];
    setCell(product, value);
    commitGrid(next);
    el.value = decimalText(el.value);
    el.defaultValue = el.value;
    refreshSummary();
    refreshNavigation();
  });
});

$('#content').addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'wholesale-status-filter') {
    wholesaleStatus = el.value;
    render();
    $('#wholesale-status-filter').focus({preventScroll: true});
    return;
  }
  if (el.dataset.wholesaleSelect !== undefined) {
    refreshWholesaleSelection();
    return;
  }
  if (el.dataset.portioningTicketSelect !== undefined) {
    updatePortioningTicketEdit(el.dataset.portioningTicketKey, {enabled: el.checked});
    refreshPortioningPrintButton();
    save('Selección de pedidos para imprimir guardada');
    return;
  }
  if (el.dataset.portioningLabel !== undefined) {
    const selections = {...portioningPrint.selections, [el.dataset.portioningLabel]: el.checked};
    portioningPrint = {...portioningPrint, selections};
    refreshPortioningPrintButton();
    save('Selección de etiquetas guardada');
    return;
  }
  if (el.dataset.roastBatches !== undefined) {
    editContentField(el, () => editRoastCard(el));
    return;
  }
  if (el.dataset.lotField !== undefined) {
    editContentField(el, () => {
      editRoastLot(el);
      el.defaultValue = el.value;
    });
    return;
  }
  if (el.id === 'history-session') {
    void selectHistory(Number(el.value));
    return;
  }
  if (el.matches('select[data-order-product-id]')) {
    const product = draft.orderProducts.find(({id}) => id === Number(el.dataset.orderProductId));
    product.ingredientId = Number(el.value);
    dirty = true;
    if (!hasInvalid()) notice();
    repositionFractionatedProduct(el);
    return;
  }
  if (el.matches('input[data-order-product-id][data-field="weight"]:not([aria-invalid="true"])')) {
    repositionFractionatedProduct(el);
    return;
  }
  if (el.matches('.config-lot')) {
    const {coffeeLot, blendLot} = el.dataset;
    const product = coffeeLot === undefined ? draft.products[Number(blendLot)] : draft.origins[Number(coffeeLot)];
    product.lotId = Number(el.value);
    dirty = true;
    if (!hasInvalid()) notice();
    return;
  }
  if (!el.matches('[data-select-coffee]')) return;
  const {blend, component} = el.dataset;
  const row = draft.products[Number(blend)].components[Number(component)];
  if (hasInvalid()) {
    el.value = row.coffeeId;
    return notice('Corregí el valor marcado antes de elegir otro café.');
  }
  row.coffeeId = Number(el.value);
  dirty = true;
  notice();
  render();
  $(`[data-select-coffee][data-blend="${blend}"][data-component="${component}"]`).focus();
});

document.addEventListener('focusout', e => {
  const field = e.target;
  if (field.matches('input[inputmode="decimal"]:not([aria-invalid="true"])')) {
    field.value = decimalText(field.value);
    if (field.form?.id === 'portioning-limits') refreshPortioningPrintButton();
  }
});

$('#content').addEventListener('submit', e => {
  if (e.target.matches('[data-portioning-blend-form], [data-blend-label-form]')) {
    e.preventDefault();
    try {
      if (e.target.hasAttribute('data-blend-label-form')) submitBlendLabel(e.target);
      else submitPortioningBlend(e.target);
    } catch (err) {
      const message = e.target.querySelector('[role="alert"]');
      message.textContent = err.message;
      message.hidden = false;
    }
    return;
  }
  if (e.target.id !== 'portioning-limits') return;
  e.preventDefault();
  try {
    applyPortioningLimits(e.target);
  } catch (err) {
    notice(err.message);
  }
});

$('#content').addEventListener('paste', e => {
  const el = e.target;
  if (el.dataset.row === undefined) return;
  const text = e.clipboardData.getData('text/plain');
  if (!/[\t\n\r]/.test(text)) return;
  e.preventDefault();
  try {
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
      .map(r => r.split('\t').map(value => numeric(value, tab === 'stock')));
    const row = Number(el.dataset.row), col = Number(el.dataset.col);
    const width = 1;
    if (row + rows.length > state.products.length || rows.some(values => col + values.length > width)) {
      throw new Error('El bloque excede la grilla editable.');
    }
    const next = structuredClone(state);
    const products = gridProducts(next.products);
    rows.forEach(([value], i) => setCell(products[row + i], value));
    commitGrid(next);
    notice();
    render();
    $(`[data-row="${row}"][data-col="${col}"]`).focus();
  } catch (err) {
    notice(err.message);
  }
});

$('#content').addEventListener('keydown', e => {
  if (e.target.dataset.stockField !== undefined && e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    saveStockEntry(e.target.closest('[data-stock-entry]'), {adjust: e.target.dataset.stockField === 'adjustment', focus: true});
    return;
  }
  const el = e.target;
  if (e.key === 'Enter' && (el.dataset.roastBatches !== undefined || el.dataset.lotField === 'number' ||
    el.dataset.portioningTicketField !== undefined)) {
    e.preventDefault();
    el.blur();
    return;
  }
  if (el.dataset.row === undefined) return;
  let row = Number(el.dataset.row), col = Number(el.dataset.col);
  if (e.key === 'Enter') {
    row += e.shiftKey ? -1 : 1;
  } else if (e.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    row += e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    col += e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  } else return;
  e.preventDefault();
  const target = $(`[data-row="${row}"][data-col="${col}"]`);
  if (target) {
    target.focus();
    target.select();
  } else if (e.key === 'Enter') {
    el.blur();
  }
});

function nextCatalogId(type, items) {
  const max = Math.max(session.catalogIds?.[type] ?? 0, ...items.map(({id}) => id));
  session.catalogIds ??= {};
  session.catalogIds[type] = max + 1;
  return max + 1;
}

function syncDraftProducts() {
  session.catalogIds ??= {};
  const max = session.catalogIds.product ?? 0;
  draft.orderProducts = syncBulkProducts(draft.products, draft.orderProducts, max + 1);
  session.catalogIds.product = Math.max(max, ...draft.orderProducts.map(product => product.id));
}

function addProduct(fields) {
  draft.products.push({id: nextCatalogId('ingredient', [...state.products, ...draft.products]), name: '', stock: 0, target: 0,
    orders: state.destinations.map(() => 0), ...fields});
}

function confirmProductRemoval(product) {
  if (!product) return true;
  const fractionated = draft.orderProducts.find(({ingredientId, kind}) => ingredientId === product.id && kind === 'package');
  if (fractionated) {
    notice(`Reasigná o quitá «${fractionated.name || 'el producto nuevo'}» desde Productos antes de eliminar ${product.name}.`);
    return false;
  }
  const allOrders = [{name: 'Stock tostador', ...state.roasterStockOrder}, ...orders];
  const order = allOrders.find(({lines}) => lines.some(({ingredientId}) => ingredientId === product.id));
  if (order) {
    notice(`Quitá ${product.name} del pedido «${order.name}» antes de eliminarlo.`);
    return false;
  }
  if (![product.stock, product.target, ...product.orders].some(value => value !== 0)) return true;
  return confirm(`Al guardar, se quitará ${product.name} de la grilla junto con sus cantidades y su stock. ¿Continuar?`);
}

const addLotDialog = $('#add-lot-dialog');
const addLotForm = $('#add-lot-form');
const addLotError = $('#add-lot-error');

function openAddLot() {
  addLotForm.reset();
  addLotError.hidden = true;
  addLotDialog.showModal();
  addLotForm.elements['lot-name'].focus();
}

$('#cancel-add-lot').onclick = () => addLotDialog.close();
addLotForm.onsubmit = e => {
  e.preventDefault();
  const name = addLotForm.elements['lot-name'].value.trim();
  const duplicate = draft.lots.some(lot => lot.name.toLowerCase() === name.toLowerCase());
  if (!name || duplicate) {
    addLotError.textContent = duplicate ? 'Ya hay un lote con ese nombre.' : 'Ingresá un nombre para el lote.';
    addLotError.hidden = false;
    return;
  }
  const id = nextCatalogId('lot', [...state.lots, ...draft.lots]);
  draft.lots.push({id, name, number: '', date: ''});
  dirty = true;
  addLotDialog.close();
  notice();
  render();
  $(`[data-lot-name="${id}"]`).focus({preventScroll: true});
};

function editCatalog(button) {
  const {removeCoffee, removeBlend, addComponent, removeComponent, blend, removeLot, removeOrderProduct} = button.dataset;
  const generalLotId = draft.lots[0].id;
  let focus;
  if (button.id === 'add-coffee') {
    const id = nextCatalogId('coffee', [...state.origins, ...draft.origins]);
    const index = draft.origins.push({id, name: '', loss: 0, batch: 0, lotId: generalLotId}) - 1;
    addProduct({coffeeId: id});
    focus = `[data-coffee="${index}"][data-field="name"]`;
  } else if (removeCoffee !== undefined) {
    const coffee = draft.origins[Number(removeCoffee)];
    const dependent = draft.products.filter(p => p.components?.some(({coffeeId}) => coffeeId === coffee.id));
    if (dependent.length) {
      const names = dependent.map(p => p.name || 'Blend sin nombre').join(', ');
      return notice(`Quitá ${coffee.name || 'ese café'} de estas recetas antes de eliminarlo: ${names}.`);
    }
    if (!confirmProductRemoval(draft.products.find(p => p.coffeeId === coffee.id))) return;
    draft.origins.splice(Number(removeCoffee), 1);
    draft.products = draft.products.filter(p => p.coffeeId !== coffee.id);
  } else if (button.id === 'add-blend') {
    addProduct({components: [], lotId: generalLotId});
    focus = `[data-blend-name="${draft.products.length - 1}"]`;
  } else if (removeBlend !== undefined) {
    const index = Number(removeBlend);
    if (!confirmProductRemoval(draft.products[index])) return;
    draft.products.splice(index, 1);
  } else if (addComponent !== undefined) {
    const {components} = draft.products[Number(addComponent)];
    const used = new Set(components.map(({coffeeId}) => coffeeId));
    const coffee = draft.origins.find(({id}) => !used.has(id));
    if (!coffee) return;
    const row = components.push({coffeeId: coffee.id, share: 0}) - 1;
    focus = `[data-select-coffee][data-blend="${addComponent}"][data-component="${row}"]`;
  } else if (removeComponent !== undefined) {
    draft.products[Number(blend)].components.splice(Number(removeComponent), 1);
  } else if (button.id === 'add-fractionated' || button.id === 'add-non-coffee') {
    const id = nextCatalogId('product', [...state.orderProducts, ...draft.orderProducts]);
    const product = {id, name: ''};
    if (button.id === 'add-fractionated') draft.orderProducts.push({kind: 'package', ingredientId: 0, weight: 0, ...product});
    else draft.orderProducts.push({...product, kind: 'other'});
    focus = `[data-order-product-id="${id}"][data-field="name"]`;
  } else if (removeOrderProduct !== undefined) {
    const id = Number(removeOrderProduct);
    const product = draft.orderProducts.find(product => product.id === id);
    draft.orderProducts = draft.orderProducts.filter(product => product.id !== id);
    focus = product.kind === 'package' ? '#add-fractionated' : '#add-non-coffee';
  } else if (button.id === 'add-lot') {
    return openAddLot();
  } else if (removeLot !== undefined) {
    const id = Number(removeLot);
    if (id === generalLotId) return;
    const assigned = [...draft.origins, ...draft.products].find(({lotId}) => lotId === id);
    if (assigned) return notice(`Asignale otro lote a ${assigned.name || 'ese producto'} antes de quitar este lote.`);
    const lot = draft.lots.find(lot => lot.id === id);
    if (!confirm(`¿Quitar el lote «${lot.name}»? El cambio se aplica al guardar la configuración.`)) return;
    draft.lots = draft.lots.filter(lot => lot.id !== id);
    focus = '#add-lot';
  } else return;
  dirty = true;
  notice();
  render();
  if (focus) $(focus).focus();
}

function saveConfig() {
  syncDraftProducts();
  const next = validate(draft);
  calculate(next);
  validateOrders(orders, next);
  portioningStock = validatePortioningStock(portioningStock, orders, next);
  const coffeeIds = new Set(next.origins.map(({id}) => id));
  roastPlan = roastPlan.filter(({coffeeId}) => coffeeId === undefined || coffeeIds.has(coffeeId));
  portioningBlends = validatePortioningBlends(portioningBlends, next);
  blendComponentStock = validateBlendComponentStock(blendComponentStock, next);
  state = next;
  draft = structuredClone(state);
  dirty = false;
  save('Configuración guardada');
  notice();
  render();
}

function deleteOrders(remaining, message) {
  portioningStock = validatePortioningStock(portioningStock, remaining, state);
  orders = remaining;
  state = rebuildOrderGrid(state, orders);
  roastPlanStale = true;
  orderPrint = suggestOrderPrint(state, orders);
  save(message);
  notice();
  render();
}

function editPrintOrderCards(button) {
  const {addPrintOrderLine, removePrintOrder, removePrintOrderLine, printOrderIndex} = button.dataset;
  const blankLine = {name: '', quantity: null, unit: ''};
  let focus;
  if (button.id === 'add-print-order') {
    const index = orderPrint.length;
    orderPrint = validateOrderPrint([...orderPrint, {name: '', lines: [blankLine]}]);
    focus = `[data-print-order-index="${index}"][data-print-order-field="name"]:not([data-print-order-line])`;
  } else if (removePrintOrder !== undefined) {
    const index = Number(removePrintOrder);
    orderPrint = orderPrint.toSpliced(index, 1);
    focus = orderPrint.length ? `[data-remove-print-order="${Math.min(index, orderPrint.length - 1)}"]` : '#add-print-order';
  } else {
    const index = Number(addPrintOrderLine ?? printOrderIndex);
    const ticket = orderPrint[index];
    const line = removePrintOrderLine === undefined ? ticket.lines.length : Number(removePrintOrderLine);
    const lines = removePrintOrderLine === undefined ? [...ticket.lines, blankLine] : ticket.lines.toSpliced(line, 1);
    orderPrint = orderPrint.with(index, {...ticket, lines});
    focus = lines.length ? `[data-print-order-index="${index}"][data-print-order-line="${Math.min(line, lines.length - 1)}"][data-print-order-field="name"]`
      : `[data-add-print-order-line="${index}"]`;
  }
  save('Impresión de pedidos guardada');
  notice();
  render();
  $(focus).focus();
}

$('#content').addEventListener('click', async e => {
  if (handleWholesaleRowClick(e)) return;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-apply-stock-adjustment')) {
    saveStockEntry(b.closest('[data-stock-entry]'), {adjust: true, focus: true});
    return;
  }
  const blendRow = b.closest('[data-portioning-blend]');
  if (b.id === 'discard-config') {
    if (dirty && !confirm('¿Descartar los cambios sin guardar?')) return;
    draft = structuredClone(state);
    dirty = false;
    notice();
    render();
    $(`#${b.id}`).focus({preventScroll: true});
    return;
  }
  if (!b.hasAttribute('data-regenerate') && b.id !== 'clear-stock' && hasInvalid()) {
    return notice('Corregí el valor marcado antes de continuar.');
  }
  try {
    if (tab === 'wholesale') {
      if (b.dataset.wholesaleSection) {
        wholesaleSection = b.dataset.wholesaleSection;
        render();
        $(`[data-wholesale-section="${wholesaleSection}"]`).focus();
      } else if (b.id === 'import-wholesale') {
        await changeWholesale('importar', 'POST', {orderIds: [...wholesaleSelected]});
      } else if (b.id === 'reload-wholesale') {
        await loadWholesalePortal();
      } else if (b.id === 'refresh-wholesale') {
        wholesaleRefreshing = true;
        render();
        try {
          await loadWholesalePortal();
        } finally {
          wholesaleRefreshing = false;
          if (tab === 'wholesale') render();
          $('#refresh-wholesale')?.focus();
        }
      } else if (b.dataset.wholesaleAdd !== undefined) {
        openWholesaleCatalog(b.dataset.wholesaleAdd);
      } else if (b.dataset.wholesaleUnlink !== undefined) {
        await changeWholesale('vinculo', 'PUT', {variantId: b.dataset.wholesaleUnlink, productId: null});
      } else if (b.id === 'add-wholesale-variant') {
        openWholesaleRegistry();
      } else if (b.id === 'export-wholesale-bindings') {
        const backup = await d1Request('portal-mayorista/respaldo');
        downloadFile(new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'}),
          `vinculos-portal-mayorista-${session.date}.json`);
      } else if (b.id === 'import-wholesale-bindings') {
        $('#wholesale-backup-file').click();
      }
    } else if (b.id === 'open-quick-wholesale') {
      if (changingSession) return;
      quickWholesaleSelected.clear();
      quickWholesaleResult = '';
      quickWholesaleDialog.showModal();
      if (quickWholesaleLoading) renderQuickWholesale();
      else void refreshQuickWholesale();
      $('#close-quick-wholesale').focus();
    } else if (configTabs.includes(tab)) {
      if (b.id === 'save-config') saveConfig();
      else if (b.id === 'export-catalog') exportProductCatalog();
      else editCatalog(b);
    } else if (b.id === 'load-roast-lot') {
      openRoastLot(b.textContent);
    } else if (b.id === 'load-manual-roast') {
      openManualRoast();
    } else if (b.id === 'reset-roast-lots') {
      saveRoastLots(resetLots(state.lots, session.date), 'Lotes reiniciados');
      notice();
      render();
      $('#reset-roast-lots').focus({preventScroll: true});
    } else if (b.dataset.regenerate) {
      regeneratePlanning(b.dataset.regenerate);
      notice();
      render();
      const focus = tab === 'pedidos'
        ? $('#toggle-order-totals')
        : $('#regenerate-roast') ?? $('#reset-roast-print') ?? $('#reset-order-print');
      focus?.focus({preventScroll: true});
    } else if (b.dataset.printRoast || b.id === 'print-orders') {
      notice();
      await downloadPrint(b);
    } else if (b.id === 'print-portioning-tickets' || b.id === 'print-portioning-labels') {
      notice();
      await downloadPortioningPrint(b);
    } else if (b.id === 'add-portioning-label') {
      const index = portioningPrint.manual?.length ?? 0;
      const next = {...portioningPrint, manual: [...(portioningPrint.manual ?? []), {coffee: '', weight: null}]};
      portioningLabels(portioningTickets(), next);
      portioningPrint = next;
      save('Etiqueta agregada');
      render();
      $(`[data-portioning-manual-index="${index}"] [data-portioning-label-field="coffee"]`).focus();
    } else if (tab === 'order-print') {
      editPrintOrderCards(b);
    } else if (b.id === 'add-roast-production' || b.id === 'add-roast-production-bottom') {
      const index = roastProduction.rows.length;
      roastProduction = {...roastProduction, rows: [...roastProduction.rows, {coffee: '', batch: 0, batches: 0}]};
      save('Fila de producción agregada');
      render();
      $(`[data-production-row="${index}"]`).focus();
    } else if (b.dataset.removeRoastProduction !== undefined) {
      const index = Number(b.dataset.removeRoastProduction);
      const rows = roastProduction.rows.toSpliced(index, 1);
      roastProduction = {...roastProduction, rows};
      save('Fila de producción quitada');
      render();
      const next = Math.min(index, rows.length - 1);
      ($(`[data-remove-roast-production="${next}"]`) ?? $('#add-roast-production')).focus();
    } else if (b.id === 'add-roast-label' || b.id === 'add-roast-label-bottom') {
      const index = roastLabels.length;
      roastLabels = [...roastLabels, {coffee1: '', coffee2: '', ...roastLabelDefaults(state, session.date)}];
      save('Etiqueta agregada');
      render();
      $(`[data-label-row="${index}"]`).focus();
    } else if (b.dataset.removeRoastLabel !== undefined) {
      const index = Number(b.dataset.removeRoastLabel);
      roastLabels = roastLabels.toSpliced(index, 1);
      save('Etiqueta quitada');
      render();
      const next = Math.min(index, roastLabels.length - 1);
      ($(`[data-remove-roast-label="${next}"]`) ?? $('#add-roast-label')).focus();
    } else if (b.id === 'toggle-order-totals') {
      totalsOpen = !totalsOpen;
      b.setAttribute('aria-expanded', String(totalsOpen));
      b.textContent = totalsOpen ? 'Ocultar totales' : 'Ver totales';
      $('#order-totals').hidden = !totalsOpen;
    } else if (b.id === 'load-order') {
      openOrderDialog();
    } else if (b.id === 'load-stock') {
      openOrderDialog({stock: true});
    } else if (b.id === 'edit-roaster-stock') {
      openOrderDialog({index: 'reposicion'});
    } else if (b.id === 'clear-stock') {
      commitGrid(replaceCurrentStock(state, []), 'Stock inicial vaciado');
      notice();
      render();
      $('#clear-stock').focus({preventScroll: true});
    } else if (b.id === 'clear-orders') {
      if (!confirm('¿Borrar los demás pedidos y conservar Stock tostador?')) return;
      deleteOrders([], 'Pedidos borrados');
      $('#load-order').focus();
    } else if (blendRow) {
      if (b.hasAttribute('data-edit-blend-label')) e.preventDefault();
      editPortioningBlend(blendRow, b);
    } else if (b.id === 'clear-portioning-stock' || b.id === 'assign-portioning-stock') {
      setAutomaticPortioningStock(b.id === 'assign-portioning-stock');
    } else if (b.hasAttribute('data-open-portioning-order')) {
      openPortioningStock(Number(b.dataset.openPortioningOrder));
    } else if (b.dataset.viewOrder !== undefined) {
      showOrderDetail(Number(b.dataset.viewOrder));
    } else if (b.id === 'edit-history') {
      void editHistory(historySelection);
    }
  } catch (err) {
    notice(err.message);
  }
});

window.addEventListener('beforeprint', () => {
  const date = $('#roast-print-date');
  if (date) date.textContent = `Café Delirante · ${new Date().toLocaleString('es-AR')}`;
});

const orderDialog = $('#order-dialog');
const orderDetail = $('#order-detail-dialog');
const orderLines = $('#order-lines');
const orderError = $('#order-error');
const savedOrderProducts = new WeakMap();
let orderLineId = 0;
let selectedOrder = null;
let loadingStock = false;

function renderOrderDetail({name, metadata, lines, editable = false}) {
  $('#order-detail-title').textContent = name;
  const wholesaleDetails = $('#order-detail-wholesale');
  wholesaleDetails.hidden = !metadata;
  wholesaleDetails.innerHTML = metadata ?? '';
  $('#order-detail-lines').innerHTML = lines.map(({name, amount, variantId, presentation, warning}) => {
    if (variantId === undefined) return `<div><dt>${esc(name)}</dt><dd>${esc(amount)}</dd></div>`;
    const action = warning ? 'Cambiar vínculo' : 'Vincular';
    return `<div class="order-detail-portal-line">
      <dt>${esc(name)}</dt>
      <dd><button type="button" data-wholesale-link="${esc(variantId)}" aria-haspopup="dialog" aria-label="${esc(`${action} ${name}${presentation ? ` · ${presentation}` : ''}`)}">${action}</button></dd>
      <dd class="order-detail-variant">
        <dl><dt>Presentación</dt><dd>${esc(presentation || '—')}</dd><dt>Cantidad</dt><dd>${esc(amount)}</dd></dl>
        ${warning ? `<span class="wholesale-status needs-mapping">${esc(warning)}</span>` : ''}
      </dd>
    </div>`;
  }).join('');
  $('#order-detail-empty').hidden = lines.length > 0;
  $('#edit-order').hidden = !editable;
  $('#delete-order').hidden = !editable;
}

function showOrderDetail(index) {
  selectedOrder = index;
  const order = orders[index];
  const lines = order.lines.map(line => ({name: line.name, amount: orderLineQuantity(line)}));
  delete orderDetail.dataset.wholesaleOrder;
  renderOrderDetail({
    name: orderTitle(order),
    lines,
    metadata: order.wholesale ? wholesaleMetadata(order.wholesale) : '',
    editable: true,
  });
  $(`[data-view-order="${index}"]`).focus({preventScroll: true});
  orderDetail.showModal();
}

function showWholesaleOrderDetail(id) {
  const order = wholesalePortal?.orders.find(order => order.id === id);
  if (!order) return;
  const catalog = availableOrderProducts(state);
  const lines = order.lines.map(({variantId, quantity}) => {
    const variant = wholesalePortal.variants.find(({id}) => id === variantId);
    const product = wholesaleLinkedProduct(variant, catalog);
    if (product) {
      const localQuantity = wholesaleLineQuantity(variant, product, quantity);
      if (localQuantity !== null) return {name: product.name, amount: orderLineQuantity({quantity: localQuantity, kind: product.kind})};
    }
    const amount = variant.unit === 'bolsa' ? `${preciseKg.format(quantity)} ${quantity === 1 ? 'bolsa' : 'bolsas'}`
      : orderLineQuantity({quantity, kind: variant.unit === 'kg' ? 'bulk' : 'other'});
    return {name: variant.product, presentation: variant.presentation, variantId, amount, warning: product ? 'Revisar cantidad' : ''};
  });
  orderDetail.dataset.wholesaleOrder = id;
  renderOrderDetail({name: `${order.number} · ${order.customer}`, metadata: wholesaleMetadata(order, false), lines});
  if (!orderDetail.open) {
    wholesaleDetailButton(id)?.focus({preventScroll: true});
    orderDetail.showModal();
  }
}

function wholesaleDetailButton(id) {
  const scope = quickWholesaleDialog.open ? quickWholesaleDialog : $('#content');
  return scope.querySelector(`[data-wholesale-detail="${CSS.escape(id)}"]`);
}

$('#refresh-quick-wholesale').onclick = () => void refreshQuickWholesale();
$('#import-quick-wholesale').onclick = () => {
  if (quickWholesaleSelected.size) void changeWholesale('importar', 'POST', {orderIds: [...quickWholesaleSelected]});
};
$('#close-quick-wholesale').onclick = () => { if (!changingSession) quickWholesaleDialog.close(); };
quickWholesaleDialog.addEventListener('cancel', e => {
  if (changingSession) e.preventDefault();
});
quickWholesaleDialog.addEventListener('close', () => $('#open-quick-wholesale')?.focus({preventScroll: true}));
quickWholesaleDialog.addEventListener('change', e => {
  if (e.target.matches('[data-wholesale-select]')) refreshWholesaleSelection(true);
});
quickWholesaleDialog.addEventListener('click', handleWholesaleRowClick);

function handleWholesaleRowClick(e) {
  const row = e.target.closest('[data-wholesale-row]');
  if (!row) return false;
  if (e.target.closest('[data-wholesale-select]')) return true;
  const checkbox = row.querySelector('[data-wholesale-select]');
  if (checkbox.disabled || e.target.closest('[data-wholesale-detail], [data-quick-wholesale-review]')) {
    showWholesaleOrderDetail(row.dataset.wholesaleRow);
  } else {
    checkbox.focus({preventScroll: true});
    checkbox.click();
  }
  return true;
}

orderDetail.addEventListener('click', e => {
  const link = e.target.closest('[data-wholesale-link]');
  if (link) openWholesaleRegistry(link.dataset.wholesaleLink);
});
orderDetail.addEventListener('close', () => {
  const id = orderDetail.dataset.wholesaleOrder;
  if ((tab === 'wholesale' || quickWholesaleDialog.open) && id !== undefined && !orderDetail.open) {
    (wholesaleDetailButton(id) ?? (quickWholesaleDialog.open ? $('#close-quick-wholesale') : null))?.focus({preventScroll: true});
  }
});
$('#close-order-detail').onclick = () => orderDetail.close();
$('#edit-order').onclick = () => {
  orderDetail.close();
  openOrderDialog({index: selectedOrder});
};
$('#delete-order').onclick = () => {
  const index = selectedOrder;
  const remaining = orders.toSpliced(index, 1);
  orderDetail.close();
  selectedOrder = null;
  deleteOrders(remaining, 'Pedido borrado');
  const nextRow = $(`[data-view-order="${Math.min(index, remaining.length - 1)}"]`);
  (nextRow ?? $('#load-order')).focus();
};

function saveRoasterStockOrder(order, message) {
  const planning = validate({...state, roasterStockOrder: order});
  calculateRoast(planning);
  portioningStock = validatePortioningStock(portioningStock, orders, planning);
  orderPrint = suggestOrderPrint(planning, orders);
  state = planning;
  roastPlanStale = true;
  save(message);
}

function updateRoasterStockControls(roaster) {
  const {enabled} = state.roasterStockOrder;
  const toggle = $('#toggle-roaster-stock');
  toggle.hidden = !roaster;
  toggle.textContent = enabled ? 'No usar' : 'Usar';
  $('#use-roaster-stock-template').hidden = !roaster;
  $('#roaster-stock-inactive').hidden = !roaster || enabled;
}

function changeRoasterStockOrder(event) {
  if (changingSession || selectedOrder !== 'reposicion') return;
  const useTemplate = event.currentTarget.id === 'use-roaster-stock-template';
  try {
    const next = {...state.roasterStockOrder};
    if (useTemplate) next.lines = generateRoasterStockOrder(state).lines;
    else next.enabled = !next.enabled;
    const status = next.enabled ? 'Stock tostador habilitado' : 'Stock tostador deshabilitado';
    const message = useTemplate ? 'Plantilla de Stock tostador aplicada' : status;
    saveRoasterStockOrder(next, message);
    if (useTemplate) setOrderLines(state.roasterStockOrder.lines);
    updateRoasterStockControls(true);
    orderError.textContent = '';
    notice();
    render();
  } catch (err) {
    orderError.textContent = err.message;
  }
}

$('#toggle-roaster-stock').onclick = changeRoasterStockOrder;
$('#use-roaster-stock-template').onclick = changeRoasterStockOrder;

function addOrderLine(line) {
  const id = ++orderLineId;
  const {name = '', quantity = null} = line ?? {};
  const label = loadingStock ? 'Café' : 'Producto';
  const previous = orderLines.lastElementChild;
  const date = previous?.querySelector('[data-stock-date]')?.value ?? '';
  const lot = previous?.querySelector('[data-stock-number]')?.value ?? '';
  orderLines.insertAdjacentHTML('beforeend', `
    <div class="order-line${loadingStock ? ' stock-order-line' : ''}">
      <div class="order-picker">
        <input data-order-product autocomplete="off" aria-label="${label}" value="${esc(name)}"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="order-options-${id}" aria-describedby="order-keys">
        <ul class="order-options" id="order-options-${id}" role="listbox" aria-label="${loadingStock ? 'Cafés y blends' : 'Productos'}" hidden></ul>
      </div>
      ${loadingStock ? `<input type="date" data-stock-date min="0001-01-01" max="${session.date}" value="${date}" aria-label="Fecha">
        <input data-stock-number value="${esc(lot)}" maxlength="100" autocomplete="off" aria-label="Lote">` : ''}
      <div class="order-quantity">
        <input data-order-quantity autocomplete="off" value="${quantity === null ? '' : preciseDecimal.format(quantity)}">
        <span data-order-unit aria-hidden="true"></span>
      </div>
      <button type="button" class="remove" data-remove-order-line aria-label="Quitar renglón" title="Quitar renglón">×</button>
    </div>`);
  const search = orderLines.lastElementChild.querySelector('[data-order-product]');
  if (line) savedOrderProducts.set(search, {...line, id: line.productId});
  setOrderUnit(search, line);
  return search;
}

function setOrderLines(lines) {
  orderLines.replaceChildren();
  orderLineId = 0;
  for (const line of lines) addOrderLine(line);
  if (!lines.length) addOrderLine();
}

function openOrderDialog({index = null, stock = false} = {}) {
  const roaster = index === 'reposicion';
  const order = roaster ? state.roasterStockOrder : orders[index];
  if (stock && !state.products.length) return notice('Agregá cafés o blends en Configuración para actualizar el stock.');
  if (!stock && !order && !availableOrderProducts(state).length) {
    return notice('Agregá o activá un producto en Configuración → Productos para cargar un pedido.');
  }
  selectedOrder = index;
  loadingStock = stock;
  const form = $('#order-form');
  form.reset();
  form.classList.toggle('stock-order-form', stock);
  const name = $('#order-name');
  name.value = order?.name ?? '';
  name.required = !stock && !roaster;
  $('#order-name-field').hidden = stock || roaster;
  $('#stock-entry-hint').hidden = !stock;
  updateRoasterStockControls(roaster);
  $('#order-product-label').textContent = stock ? 'Café' : 'Producto';
  $('#order-quantity-label').textContent = stock ? 'Peso (kg)' : 'Cantidad';
  $('#order-keys').textContent = stock
    ? 'Tab recorre café, fecha, lote y peso. Enter pasa del café al peso. Desde el peso, Tab o Enter abre el siguiente renglón.'
    : 'Escribí para buscar. Usá Tab para elegir la sugerencia y pasar a la cantidad. Después, Tab abre otro renglón.';
  $('#order-title').textContent = stock ? 'Actualizar stock inicial' : roaster ? 'Stock tostador' : order ? 'Editar pedido' : 'Cargar pedido';
  $('#submit-order').textContent = stock ? 'Guardar' : order ? 'Guardar pedido' : 'Agregar pedido';
  orderError.textContent = '';
  setOrderLines(order?.lines ?? []);
  orderDialog.showModal();
  const field = roaster && order.lines.length ? '[data-order-quantity]' : '[data-order-product]';
  (stock || roaster ? orderLines.querySelector(field) : name).focus();
}

function orderMatches(search) {
  const key = name => name.trim().toLowerCase();
  const normalize = name => key(name).normalize('NFD').replace(/\p{M}/gu, '');
  const query = key(search.value);
  const words = normalize(query).split(/\s+/);
  const registry = search.id === 'wholesale-registry-product';
  const variantId = registry ? search.form.dataset.variantId : search.dataset.wholesaleMap;
  const savedProduct = savedOrderProducts.get(search);
  let catalog = !registry && variantId === undefined && loadingStock ? state.products : availableOrderProducts(state);
  if (registry || variantId !== undefined) catalog = catalog.filter(({kind}) => kind !== 'bulk');
  if (variantId !== undefined) {
    const variant = wholesalePortal.variants.find(({id}) => id === variantId);
    catalog = catalog.filter(product => wholesaleProductMatches(variant, product));
  }
  if (registry) catalog = wholesaleCatalogGroups(catalog).flatMap(([, products]) => products);
  // Keep the original option on a saved line even if its catalog entry changed or was removed.
  const choices = savedProduct ? [savedProduct, ...catalog.filter(({name}) => key(name) !== key(savedProduct.name))] : catalog;
  const matches = choices.filter(({name}) => {
    const searchable = normalize(name);
    return words.every(word => searchable.includes(word));
  });
  const exact = matches.find(({name}) => key(name) === query);
  return {matches, preferred: exact ?? (query && matches.length === 1 ? matches[0] : undefined)};
}

function setOrderUnit(search, product) {
  const row = search.closest('.order-line');
  const field = row.querySelector('[data-order-quantity]');
  const unit = loadingStock || product?.kind === 'bulk' ? 'kg' : product ? 'u.' : '';
  row.querySelector('[data-order-unit]').textContent = unit;
  field.inputMode = unit === 'u.' ? 'numeric' : 'decimal';
  field.setAttribute('aria-label', unit === 'u.' ? 'Cantidad de unidades' : unit ? 'Cantidad en kg' : 'Cantidad');
}

function orderOptions(search) {
  return document.getElementById(search.getAttribute('aria-controls'));
}

function activeOrderOption(search) {
  return document.getElementById(search.getAttribute('aria-activedescendant'));
}

function setActiveOrderOption(search, option) {
  activeOrderOption(search)?.setAttribute('aria-selected', 'false');
  if (option) {
    option.setAttribute('aria-selected', 'true');
    search.setAttribute('aria-activedescendant', option.id);
    const list = option.parentElement;
    const top = option.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    const bottom = top + option.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  } else {
    search.removeAttribute('aria-activedescendant');
  }
}

function positionWholesaleOptions(search) {
  const list = orderOptions(search);
  const bounds = search.closest('.wholesale-picker').getBoundingClientRect();
  const {clientHeight, clientWidth} = document.documentElement;
  const gap = 4;
  if (bounds.bottom <= gap || bounds.top >= clientHeight - gap || bounds.right <= gap || bounds.left >= clientWidth - gap) {
    closeOrderOptions(search);
    return;
  }
  const left = Math.max(gap, bounds.left);
  list.style.left = `${left}px`;
  list.style.width = `${Math.min(bounds.width, clientWidth - left - gap)}px`;
  const below = clientHeight - bounds.bottom - 2 * gap;
  const above = bounds.top - 2 * gap;
  const opensAbove = below < Math.min(list.scrollHeight + 2, 154) && above > below;
  list.style.top = opensAbove ? 'auto' : `${bounds.bottom + gap}px`;
  list.style.bottom = opensAbove ? `${clientHeight - bounds.top + gap}px` : 'auto';
  list.style.setProperty('--available-space', `${Math.max(0, opensAbove ? above : below)}px`);
}

function showOrderOptions(search) {
  const {matches, preferred} = orderMatches(search);
  const list = orderOptions(search);
  list.innerHTML = matches.map(({name}, index) =>
    `<li id="${list.id}-${index}" role="option" aria-selected="false" data-order-option="${index}">${esc(name)}</li>`
  ).join('') || '<li role="option" aria-disabled="true">Sin coincidencias</li>';
  list.hidden = false;
  if (search.dataset.wholesaleMap !== undefined) {
    positionWholesaleOptions(search);
    if (list.hidden) return;
  } else if (search.id !== 'wholesale-registry-product') {
    const field = search.getBoundingClientRect();
    const body = search.closest('.order-dialog-body').getBoundingClientRect();
    const below = body.bottom - field.bottom;
    const above = field.top - body.top;
    const opensAbove = below < Math.min(list.scrollHeight + 5, 154) && above > below;
    list.classList.toggle('order-options-above', opensAbove);
    list.style.setProperty('--available-space', `${Math.max(0, (opensAbove ? above : below) - 5)}px`);
    setOrderUnit(search, preferred);
  }
  list.scrollTop = 0;
  search.setAttribute('aria-expanded', 'true');
  const option = preferred ? document.getElementById(`${list.id}-${matches.indexOf(preferred)}`) : null;
  setActiveOrderOption(search, option);
}

function closeOrderOptions(search) {
  orderOptions(search).hidden = true;
  search.setAttribute('aria-expanded', 'false');
  setActiveOrderOption(search, null);
}

function selectOrderOption(search, option, focusDate = false) {
  const product = orderMatches(search).matches[Number(option.dataset.orderOption)];
  if (search.dataset.wholesaleMap !== undefined) {
    closeOrderOptions(search);
    void changeWholesale('vinculo', 'PUT', {variantId: search.dataset.wholesaleMap, productId: product.id});
    return;
  }
  search.value = product.name;
  search.removeAttribute('aria-invalid');
  closeOrderOptions(search);
  if (search.id === 'wholesale-registry-product') {
    $('#wholesale-registry-error').textContent = '';
    search.form.querySelector('button[type="submit"]').focus();
    return;
  }
  orderError.textContent = '';
  setOrderUnit(search, product);
  const row = search.closest('.order-line');
  const quantity = row.querySelector('[data-order-quantity]');
  checkOrderQuantity(quantity);
  (focusDate ? row.querySelector('[data-stock-date]') : quantity).focus();
}

function orderLineError(field, message) {
  field.setAttribute('aria-invalid', 'true');
  field.focus();
  throw new Error(message);
}

function readOrderLine(row) {
  const search = row.querySelector('[data-order-product]');
  const field = row.querySelector('[data-order-quantity]');
  if (!search.value.trim() && !field.value.trim()) return null;
  const {preferred} = orderMatches(search);
  if (!preferred) orderLineError(search, loadingStock ? 'Elegí un café o blend de la lista.' : 'Elegí un producto de la lista.');
  let quantity;
  try {
    quantity = parseOrderQuantity(field, preferred);
  } catch (err) {
    orderLineError(field, err.message);
  }
  if (!field.value.trim() || (!loadingStock && quantity === 0)) {
    orderLineError(field, loadingStock ? 'Ingresá una cantidad en kg.' : 'Ingresá una cantidad mayor que cero.');
  }
  const {id: productId, kind, ingredientId, name, weight = 1} = preferred;
  if (loadingStock) {
    const dateField = row.querySelector('[data-stock-date]');
    const numberField = row.querySelector('[data-stock-number]');
    const date = dateField.value;
    const number = numberField.value.trim();
    if (!dateField.validity.valid || (number && !date)) orderLineError(dateField, 'Ingresá una fecha válida para el lote.');
    if (date && !number) orderLineError(numberField, 'Ingresá el número de lote para esa fecha.');
    return {productId, quantity, date, number};
  }
  const key = savedOrderProducts.get(search)?.key ?? crypto.randomUUID();
  if (kind === 'other') return {key, productId, kind, name, quantity};
  return {key, productId, kind, ingredientId, name, weight, quantity};
}

function parseOrderQuantity(field, product) {
  const quantity = numeric(field.value, loadingStock);
  if (!loadingStock && product && product.kind !== 'bulk' && !Number.isSafeInteger(quantity)) {
    throw new Error('Ingresá una cantidad entera de unidades.');
  }
  return quantity;
}

function checkOrderQuantity(field) {
  const search = field.closest('.order-line').querySelector('[data-order-product]');
  try {
    parseOrderQuantity(field, orderMatches(search).preferred);
    field.removeAttribute('aria-invalid');
  } catch (err) {
    field.setAttribute('aria-invalid', 'true');
    orderError.textContent = err.message;
  }
}

orderLines.addEventListener('focusin', e => {
  if (e.target.matches('[data-order-product]')) showOrderOptions(e.target);
});

orderLines.addEventListener('focusout', e => {
  if (e.target.matches('[data-order-product]')) closeOrderOptions(e.target);
  else if (e.target.matches('[data-order-quantity]')) checkOrderQuantity(e.target);
});

orderLines.addEventListener('input', e => {
  const field = e.target;
  field.removeAttribute('aria-invalid');
  orderError.textContent = '';
  if (field.matches('[data-order-product]')) {
    showOrderOptions(field);
  } else if (field.matches('[data-order-quantity]') && (!loadingStock || field.value.trim() !== '-')) {
    checkOrderQuantity(field);
  }
});

orderLines.addEventListener('mousedown', e => {
  if (e.target.closest('[data-order-option]')) e.preventDefault();
});

orderLines.addEventListener('click', e => {
  const row = e.target.closest('.order-line');
  if (!row) return;
  const option = e.target.closest('[data-order-option]');
  if (option) {
    selectOrderOption(row.querySelector('[data-order-product]'), option, loadingStock);
  } else if (e.target.matches('[data-order-product]') && orderOptions(e.target).hidden) {
    showOrderOptions(e.target);
  } else if (e.target.closest('[data-remove-order-line]')) {
    const neighbor = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    orderError.textContent = '';
    (neighbor?.querySelector('[data-order-product]') ?? addOrderLine()).focus();
  }
});

function handleOrderSearchKey(e) {
  const search = e.target;
  const list = orderOptions(search);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (list.hidden) showOrderOptions(search);
    const options = Array.from(list.querySelectorAll('[data-order-option]'));
    if (!options.length) return;
    const index = options.indexOf(activeOrderOption(search));
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = index < 0 && step < 0 ? options.length - 1 : (index + step + options.length) % options.length;
    const option = options[nextIndex];
    setActiveOrderOption(search, option);
  } else if (e.key === 'Escape' && !list.hidden) {
    e.preventDefault();
    closeOrderOptions(search);
  } else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
    const option = activeOrderOption(search);
    if (option) {
      e.preventDefault();
      selectOrderOption(search, option, loadingStock && e.key === 'Tab');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list.hidden) showOrderOptions(search);
    }
  }
}

const wholesaleRegistrySearch = $('#wholesale-registry-product');
wholesaleRegistrySearch.addEventListener('focus', () => {
  if (!wholesaleRegistrySearch.value) showOrderOptions(wholesaleRegistrySearch);
});
wholesaleRegistrySearch.addEventListener('input', () => {
  wholesaleRegistrySearch.removeAttribute('aria-invalid');
  $('#wholesale-registry-error').textContent = '';
  showOrderOptions(wholesaleRegistrySearch);
});
wholesaleRegistrySearch.addEventListener('click', () => {
  if (orderOptions(wholesaleRegistrySearch).hidden) {
    wholesaleRegistrySearch.select();
    showOrderOptions(wholesaleRegistrySearch);
  }
});
wholesaleRegistrySearch.addEventListener('blur', () => closeOrderOptions(wholesaleRegistrySearch));
wholesaleRegistrySearch.addEventListener('keydown', e => {
  if (!e.isComposing) handleOrderSearchKey(e);
});
const wholesaleRegistryOptions = orderOptions(wholesaleRegistrySearch);
wholesaleRegistryOptions.addEventListener('mousedown', e => {
  if (e.target.closest('[data-order-option]')) e.preventDefault();
});
wholesaleRegistryOptions.addEventListener('click', e => {
  const option = e.target.closest('[data-order-option]');
  if (option) selectOrderOption(wholesaleRegistrySearch, option);
});

function repositionWholesaleOptions(e) {
  const search = document.activeElement;
  if (search?.matches('[data-wholesale-map][aria-expanded="true"]') && e.target !== orderOptions(search)) {
    positionWholesaleOptions(search);
  }
}
window.addEventListener('resize', repositionWholesaleOptions);
window.addEventListener('scroll', repositionWholesaleOptions, {capture: true, passive: true});

$('#content').addEventListener('input', e => {
  if (e.target.matches('[data-wholesale-map]')) showOrderOptions(e.target);
});
$('#content').addEventListener('focusout', e => {
  const search = e.target;
  if (search.matches('[data-wholesale-map]')) {
    closeOrderOptions(search);
    search.value = search.defaultValue;
  }
});
$('#content').addEventListener('mousedown', e => {
  if (e.target.closest('.wholesale-picker :is([data-order-option], [data-wholesale-toggle])')) e.preventDefault();
});
$('#content').addEventListener('click', e => {
  const picker = e.target.closest('.wholesale-picker');
  if (!picker) return;
  const search = picker.querySelector('[data-wholesale-map]');
  const option = e.target.closest('[data-order-option]');
  if (option) selectOrderOption(search, option);
  else if (e.target.closest('[data-wholesale-toggle]')) {
    const list = orderOptions(search);
    if (list.hidden) {
      search.focus();
      search.value = '';
      showOrderOptions(search);
    } else {
      closeOrderOptions(search);
      search.value = search.defaultValue;
    }
  } else if (e.target === search && orderOptions(search).hidden) {
    search.select();
    showOrderOptions(search);
  }
});
$('#content').addEventListener('keydown', e => {
  if (!e.isComposing && e.target.matches('[data-wholesale-map]')) handleOrderSearchKey(e);
});

orderLines.addEventListener('keydown', e => {
  if (e.isComposing) return;
  if (e.target.matches('[data-order-product]')) return handleOrderSearchKey(e);
  const row = e.target.closest('.order-line');
  if (loadingStock && e.key === 'Tab' && e.target.matches('[data-stock-date]')) {
    e.preventDefault();
    row.querySelector(e.shiftKey ? '[data-order-product]' : '[data-stock-number]').focus();
    return;
  }
  if (loadingStock && e.key === 'Enter' && e.target.matches('[data-stock-date], [data-stock-number]')) {
    e.preventDefault();
    row.querySelector('[data-order-quantity]').focus();
    return;
  }
  if (!e.target.matches('[data-order-quantity]') || (e.key !== 'Enter' && (e.key !== 'Tab' || e.shiftKey))) return;
  if (e.key === 'Enter') e.preventDefault();
  const nextSearch = row.nextElementSibling?.querySelector('[data-order-product]');
  if (nextSearch && e.key === 'Tab' && !loadingStock) return;
  const filled = e.target.value.trim() && row.querySelector('[data-order-product]').value.trim();
  if (!filled && (!loadingStock || !nextSearch)) return;
  e.preventDefault();
  (nextSearch ?? addOrderLine()).focus();
});

$('#add-order-line').onclick = () => addOrderLine().focus();
function cancelOrderEdit() {
  orderDialog.close();
  if (selectedOrder === 'reposicion') {
    selectedOrder = null;
    $('#edit-roaster-stock').focus();
  } else if (selectedOrder !== null) showOrderDetail(selectedOrder);
}
$('#cancel-order').onclick = cancelOrderEdit;
orderDialog.addEventListener('cancel', e => {
  if (selectedOrder === null) return;
  e.preventDefault();
  cancelOrderEdit();
});
$('#order-form').onsubmit = e => {
  e.preventDefault();
  if (changingSession) return;
  try {
    const lines = Array.from(orderLines.children, readOrderLine).filter(Boolean);
    if (loadingStock) {
      commitGrid(replaceCurrentStock(state, lines), 'Stock inicial actualizado');
      orderDialog.close();
      notice();
      render();
      $('#load-stock').focus();
      return;
    }
    if (selectedOrder === 'reposicion') {
      saveRoasterStockOrder({...state.roasterStockOrder, lines}, 'Pedido guardado');
      orderDialog.close();
      selectedOrder = null;
      notice();
      render();
      $('#edit-roaster-stock').focus();
      return;
    }
    const isNew = selectedOrder === null;
    if (isNew && !lines.length) throw new Error('Agregá al menos un producto con su cantidad.');
    const next = orders.slice();
    const index = selectedOrder ?? next.length;
    next[index] = {key: crypto.randomUUID(), ...orders[index], name: $('#order-name').value.trim(), lines};
    const updated = validateOrders(next, state);
    roastPlanStale ||= JSON.stringify(orders[index]) !== JSON.stringify(updated[index]);
    if (!isNew && orders[index].name !== updated[index].name) {
      portioningStock = {...portioningStock, overrides: portioningStock.overrides.map(entry =>
        entry.order === orders[index].name ? {...entry, order: updated[index].name} : entry
      )};
    }
    portioningStock = validatePortioningStock(portioningStock, updated, state);
    orders = updated;
    state = rebuildOrderGrid(state, orders);
    orderPrint = suggestOrderPrint(state, orders);
    save('Pedido guardado');
    orderDialog.close();
    selectedOrder = null;
    notice();
    render();
    $(isNew ? '#load-order' : `[data-view-order="${index}"]`).focus();
  } catch (err) {
    orderError.textContent = err.message;
  }
};


function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#wholesale-backup-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || changingSession) return;
  const configurationRevision = wholesalePortal?.configurationRevision;
  changingSession = true;
  $('main').inert = true;
  try {
    const backup = JSON.parse(await file.text());
    await saveQueue;
    if (saveError) throw saveError;
    const {count, missing} = await d1Request('portal-mayorista/respaldo', 'POST',
      {backup, configurationRevision, id: session.id, revision: session.revision});
    wholesaleBackupPending = {backup, configurationRevision, missing};
    $('#wholesale-backup-summary').textContent = `El archivo trae ${count} ${count === 1 ? 'vínculo' : 'vínculos'}. Al confirmar, se reemplazarán los vínculos mayoristas actuales.`;
    $('#wholesale-backup-missing').innerHTML = missing.map(({product, reason, count: links}, index) => {
      const details = [product.ingredient, product.weight ? `${fmt(product.weight)} kg` : ''].filter(Boolean).join(' · ');
      return `<div><label for="wholesale-backup-choice-${index}"><strong>${esc(product.name)}</strong> · ${links} ${links === 1 ? 'vínculo' : 'vínculos'}</label>
        ${details ? `<p>${esc(details)}</p>` : ''}${reason ? `<p>${esc(reason)}</p>` : ''}
        <select id="wholesale-backup-choice-${index}" name="choice-${index}" class="config-select" required>
          <option value="">Elegí una acción</option>${reason ? '' : '<option value="create">Crear producto interno</option>'}
          <option value="discard">Descartar ${links === 1 ? 'vínculo' : 'vínculos'}</option>
        </select></div>`;
    }).join('');
    $('#wholesale-backup-error').textContent = '';
    $('#wholesale-backup-dialog').showModal();
  } catch (err) {
    notice(err instanceof SyntaxError ? 'El archivo de vínculos no contiene un JSON válido.' : err.message);
  } finally {
    changingSession = false;
    $('main').inert = false;
  }
};

$('#cancel-wholesale-backup').onclick = () => $('#wholesale-backup-dialog').close();
$('#wholesale-backup-dialog').addEventListener('cancel', e => {
  if (changingSession) e.preventDefault();
});
$('#wholesale-backup-dialog').addEventListener('close', () => { wholesaleBackupPending = undefined; });
$('#wholesale-backup-form').onsubmit = e => {
  e.preventDefault();
  if (!wholesaleBackupPending) return;
  const {backup, configurationRevision, missing} = wholesaleBackupPending;
  const decisions = Object.fromEntries(missing.map(({key}, index) => [key, e.currentTarget.elements[`choice-${index}`].value]));
  $('#wholesale-backup-error').textContent = '';
  void changeWholesale('respaldo', 'PUT', {backup, configurationRevision, decisions});
};

function exportProductCatalog() {
  if (dirty || hasInvalid()) return notice('Guardá los cambios antes de exportar los productos.');
  const ingredients = gridProducts();
  const names = new Map(ingredients.map(({id, name}) => [id, name]));
  const products = [
    ...state.orderProducts.filter(({kind}) => kind === 'bulk'),
    ...sortedFractionatedProducts(state.orderProducts, ingredients),
    ...state.orderProducts.filter(({kind}) => kind === 'other'),
  ].map(({ingredientId, ...product}) => ({...product, ingredient: names.get(ingredientId)}));
  const backup = {type: 'produccion-delirante-productos', version: 1, products};
  downloadFile(new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'}), `productos-delirante-${session.date}.json`);
}

$('#export').onclick = () => {
  if (!state) return;
  if (hasInvalid() || dirty) {
    notice('Corregí los valores marcados y guardá los cambios antes de exportar.');
    return;
  }
  const blob = new Blob([JSON.stringify(planningBackup(), null, 2)], {type: 'application/json'});
  downloadFile(blob, `produccion-delirante-${session?.date ?? productionDate()}.json`);
};

$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 10e6) throw new Error('El respaldo supera el tamaño permitido.');
    const restored = restorePlanning(JSON.parse(await file.text()));
    if (!confirm('Importar reemplazará toda la planificación actual, incluidos los cambios sin guardar. ¿Continuar?')) return;
    ({planning: state, roastPlan, orders, orderPrint, roastPlanStale, roastLabels, roastProduction, portioningPrint, portioningBlends, portioningStock, blendComponentStock} = restored);
    state = rebuildOrderGrid(state, orders);
    state.roasterStockOrder ??= generateRoasterStockOrder(state);
    save();
    dirty = false;
    draft = structuredClone(state);
    notice();
    render();
  } catch (err) {
    notice('No se importó el respaldo: ' + err.message);
  } finally {
    e.target.value = '';
  }
};

$('#retry-d1').onclick = () => { if (session && !changingSession) void save(); };
$('#back-to-today').onclick = () => {
  if (dirty && !confirm('¿Descartar los cambios de configuración sin guardar?')) return;
  void changeSession();
};
$('#restart-production').onclick = () => {
  const pending = dirty || hasInvalid() ? ' Se descartarán los cambios sin guardar del formulario abierto.' : '';
  if (confirm(`Se descartará la jornada actual. Se cargará Stock tostador desde la plantilla y se calculará un nuevo plan de tueste. El stock inicial y los números de lote quedarán vacíos.${pending} ¿Reiniciar producción?`)) {
    void changeSession(true);
  }
};

window.addEventListener('beforeunload', e => {
  const cell = document.activeElement;
  const fieldEdit = cell?.matches('#content :is(input[data-row], [data-print-order-field], [data-portioning-ticket-field], [data-roast-batches], [data-lot-field], [data-stock-field])') &&
    cell.value !== cell.defaultValue;
  if (dirty || fieldEdit || hasInvalid() || pendingSaves || saveError) {
    e.preventDefault();
    e.returnValue = '';
  }
});

try {
  $('#import').disabled = true;
  $('main').inert = true;
  applySession(await d1Request('jornada'));
  $('#saved').textContent = 'Jornada cargada';
  $('#storage-hint').textContent = 'Guardado en D1';
  $('#import').disabled = false;
  $('main').inert = false;
  $('[data-tab="history"]').hidden = false;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkProductionDay();
  });
  render();
  setInterval(checkProductionDay, 60_000);
} catch (err) {
  $('main').inert = false;
  notice(err.message);
  $('#content').innerHTML = '<div class="empty">No se pudo abrir la planificación. Verificá que el servidor esté en ejecución y volvé a cargar la página.</div>';
}
