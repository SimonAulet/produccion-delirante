import {numeric, validate, orderBalances, generateRoast, restorePlanning} from './model.mjs';

const $ = s => document.querySelector(s);
const key = 'produccion-delirante';
const fmt = n => n.toLocaleString('es-AR', {maximumFractionDigits: 2});
const raw = n => n === 0 ? '' : Number(n.toPrecision(12)).toLocaleString('es-AR', {useGrouping: false, maximumFractionDigits: 12});
const esc = x => String(x).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
let state, roast, draft, tab = 'pedidos', dirty = false;

function notice(msg = '') {
  $('#notice').textContent = msg;
  $('#notice').hidden = !msg;
}

function storageUnavailable() {
  $('#saved').textContent = 'Guardado automático no disponible';
  $('#storage-hint').textContent = 'Exportá un respaldo antes de cerrar';
}

function save(message = 'Cambios guardados') {
  try {
    localStorage.setItem(key, JSON.stringify({...state, roast}));
    $('#saved').textContent = message;
    $('#storage-hint').textContent = 'Guardado en este navegador';
  } catch {
    storageUnavailable();
  }
}

function commitOrders(next) {
  const planning = validate(next);
  const nextRoast = roast.stale ? roast : generateRoast(planning);
  if (roast.stale) orderBalances(planning);
  state = planning;
  roast = nextRoast;
  save();
}

function input(value, attrs, label) {
  return `<input type="text" inputmode="decimal" autocomplete="off" value="${raw(value)}" ${attrs} aria-label="${esc(label)}">`;
}

function nameInput(value, attrs, label) {
  return `<input class="config-name" ${attrs} value="${esc(value)}" maxlength="100" autocomplete="off" aria-label="${esc(label)}">`;
}

function stats() {
  const t = roast.totals;
  return `<div class="cards">
    <div class="card"><span class="label">Pedidos cargados</span><strong id="orders-total">${fmt(t.orders)}<small>kg</small></strong></div>
    <div class="card"><span class="label">Falta producir · tostado</span><strong id="roasted-total">${fmt(t.roasted)}<small>kg</small></strong></div>
    <div class="card accent"><span class="label">Verde necesario</span><strong id="green-total">${fmt(t.green)}<small>kg</small></strong></div>
  </div>`;
}

function staleNotice(message) {
  return roast.stale ? `<div class="roast-status" role="status"><strong>Plan de tueste desactualizado.</strong> <span>${message}</span></div>` : '';
}

function ordersView() {
  const balances = orderBalances(state);
  const columns = ['Stock actual', 'Stock necesario', ...state.destinations];
  const destinations = state.destinations.map((d, j) =>
    `<th>${esc(d)}<button class="remove" data-remove="${j}" aria-label="Quitar destino ${esc(d)}" title="Quitar destino">×</button></th>`
  ).join('');
  const rows = state.products.map((p, i) => `<tr>
    <td>${esc(p.name)}</td>
    ${[p.stock, p.target, ...p.orders].map((v, j) =>
      `<td>${input(v, `data-row="${i}" data-col="${j}"`, `${p.name}, ${columns[j]}`)}</td>`
    ).join('')}
    <td class="computed" id="need-${i}">${fmt(balances[i].need)}</td>
    <td class="surplus" id="surplus-${i}">${balances[i].surplus ? fmt(balances[i].surplus) : '—'}</td>
  </tr>`).join('');
  return staleNotice('Los totales corresponden al último plan generado. La tabla muestra los pedidos y el stock actuales.') + stats() + `
    <div class="panel">
      <div class="panel-head">
        <div><h2>Pedidos y stock</h2><p>Cantidades en kg. Las celdas vacías equivalen a cero.</p></div>
        <button id="add-destination">+ Agregar destino</button>
      </div>
      <div class="table-wrap"><table id="orders-table">
        <thead><tr><th>Producto</th><th>Stock actual</th><th>Stock necesario</th>${destinations}<th>Falta producir</th><th>Excedente</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="${columns.length + 3}">Agregá cafés o blends desde Configuración.</td></tr>`}</tbody>
      </table></div>
      <div class="hint">Stock necesario = cantidad que querés conservar después de cubrir los pedidos. Usá Tab o Enter para navegar y pegá bloques numéricos desde la planilla.</div>
    </div>`;
}

function roastView() {
  const {totals, coffees, calculatedAt} = roast;
  const rows = coffees.map(o => `<tr>
    <td>${esc(o.name)}</td><td>${fmt(o.roasted)}</td><td>${fmt(o.loss * 100)} %</td>
    <td class="computed">${fmt(o.green)}</td><td>${fmt(o.batch)}</td><td>${fmt(o.batches)}</td>
  </tr>`).join('');
  return staleNotice('Estás viendo el último plan generado. Generá uno nuevo para usar la configuración guardada.') + stats() + `
    <div class="panel">
      <div class="panel-head">
        <div><h2>Necesidades de tueste</h2><p>Por café, incluyendo las cantidades destinadas a blends.</p></div>
        <div class="actions">
          <button id="print"${roast.stale ? '' : ' class="primary"'}>Imprimir tueste</button>
          ${roast.stale ? '<button id="generate-roast" class="primary">Generar plan de tueste</button>' : ''}
        </div>
        <span class="print-date">Café Delirante<br>Generado el ${esc(new Date(calculatedAt).toLocaleString('es-AR'))}</span>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Café</th><th>Tostado necesario · kg</th><th>Merma</th><th>Verde necesario · kg</th><th>Carga · kg/bacha</th><th>Bachas equivalentes</th></tr></thead>
        <tbody>${rows}<tr class="total"><td>Total</td><td>${fmt(totals.roasted)}</td><td>—</td><td>${fmt(totals.green)}</td><td>—</td><td>—</td></tr></tbody>
      </table></div>
      <div class="hint">Las bachas son equivalentes teóricos, con decimales. Las cargas concretas se deciden manualmente. Verde necesario = tostado necesario ÷ (1 − merma).</div>
    </div>`;
}

function configCoffeeRows() {
  return draft.origins.map((coffee, index) => {
    const field = name => `data-coffee="${index}" data-field="${name}"`;
    const name = coffee.name || `Café ${index + 1}`;
    return `<tr>
      <td>${nameInput(coffee.name, field('name'), `Nombre del café ${index + 1}`)}</td>
      <td>${input(coffee.loss * 100, field('loss'), `${name}, merma en porcentaje`)}</td>
      <td>${input(coffee.batch, field('batch'), `${name}, carga por bacha`)}</td>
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
    <div class="blend-recipe">${rows || '<p>Agregá los cafés que forman la receta.</p>'}</div>
    <div class="blend-footer">
      <button data-add-component="${index}"${available.length ? '' : ' disabled'}>+ Agregar café a la receta</button>
      <span>Total de la receta <strong id="recipe-sum-${index}">${recipeTotal(blend)}</strong></span>
    </div>
  </div>`;
}

function configView() {
  const blends = draft.products.map((product, index) => product.components ? configBlend(product, index) : '').join('');
  return `<div class="config-toolbar">
    <p>Si cambiás la configuración, el último plan de tueste queda desactualizado.</p>
    <div class="actions"><button id="discard-config">Descartar</button><button id="save-config" class="primary">Guardar cambios</button></div>
  </div>
  <div class="panel">
    <div class="panel-head">
      <div><h2>Cafés</h2><p>La carga por bacha se mide en kg de café verde.</p></div>
      <button id="add-coffee">+ Agregar café</button>
    </div>
    <div class="table-wrap"><table class="coffee-table">
      <thead><tr><th>Café</th><th>Merma · %</th><th>Carga por bacha · kg</th><th><span class="sr-only">Acciones</span></th></tr></thead>
      <tbody>${configCoffeeRows() || '<tr><td colspan="4">Todavía no hay cafés.</td></tr>'}</tbody>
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

function render() {
  $('#content').innerHTML = tab === 'pedidos' ? ordersView() : tab === 'tueste' ? roastView() : configView();
  document.querySelectorAll('[data-tab]').forEach(b => {
    const active = b.dataset.tab === tab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-current', active ? 'page' : 'false');
  });
}

function refreshOrders() {
  const balances = orderBalances(state);
  for (const [field, total] of Object.entries(roast.totals)) {
    $(`#${field}-total`).innerHTML = `${fmt(total)}<small>kg</small>`;
  }
  balances.forEach(({need, surplus}, index) => {
    $(`#need-${index}`).textContent = fmt(need);
    $(`#surplus-${index}`).textContent = surplus ? fmt(surplus) : '—';
  });
}

function setCell(s, row, col, value) {
  if (col === 0) s.products[row].stock = value;
  else if (col === 1) s.products[row].target = value;
  else s.products[row].orders[col - 2] = value;
}

function hasInvalid() {
  return !!$('#content input[aria-invalid="true"]');
}

function go(next) {
  if (next === tab) return;
  if (hasInvalid()) return notice('Corregí el valor marcado antes de continuar.');
  if (dirty && !confirm('Hay cambios de configuración sin guardar. ¿Descartarlos?')) return;
  dirty = false;
  tab = next;
  notice();
  if (tab === 'config') draft = structuredClone(state);
  render();
}

document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
$('.brand').addEventListener('click', e => {
  e.preventDefault();
  go('pedidos');
});

function editConfig(el) {
  dirty = true;
  const {coffee, field, blendName, blend, component} = el.dataset;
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
  } else if (component !== undefined) {
    const product = draft.products[Number(blend)];
    product.components[Number(component)].share = numeric(el.value) / 100;
    $(`#recipe-sum-${blend}`).textContent = recipeTotal(product);
  }
}

$('#content').addEventListener('input', e => {
  const el = e.target;
  if (!el.matches('input')) return;
  try {
    if (el.dataset.row !== undefined) {
      const next = structuredClone(state);
      setCell(next, Number(el.dataset.row), Number(el.dataset.col), numeric(el.value));
      commitOrders(next);
      refreshOrders();
    } else {
      editConfig(el);
    }
    el.removeAttribute('aria-invalid');
    if (!hasInvalid()) notice();
  } catch (err) {
    el.setAttribute('aria-invalid', 'true');
    notice(err.message);
  }
});

$('#content').addEventListener('change', e => {
  const el = e.target;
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

$('#content').addEventListener('paste', e => {
  const el = e.target;
  if (el.dataset.row === undefined) return;
  const text = e.clipboardData.getData('text/plain');
  if (!/[\t\n\r]/.test(text)) return;
  e.preventDefault();
  try {
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(r => r.split('\t').map(numeric));
    const row = Number(el.dataset.row), col = Number(el.dataset.col);
    if (row + rows.length > state.products.length || rows.some(values => col + values.length > state.destinations.length + 2)) {
      throw new Error('El bloque excede la grilla editable. Agregá destinos si hace falta.');
    }
    const next = structuredClone(state);
    rows.forEach((values, i) => values.forEach((v, j) => setCell(next, row + i, col + j, v)));
    commitOrders(next);
    notice();
    render();
    $(`[data-row="${row}"][data-col="${col}"]`).focus();
  } catch (err) {
    notice('No se pegó el bloque: ' + err.message);
  }
});

$('#content').addEventListener('keydown', e => {
  const el = e.target;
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
  }
});

function addProduct(fields) {
  draft.products.push({name: '', stock: 0, target: 0, orders: state.destinations.map(() => 0), ...fields});
}

function confirmProductRemoval(product) {
  if (!product || ![product.stock, product.target, ...product.orders].some(value => value > 0)) return true;
  return confirm(`Al guardar, se quitará ${product.name} junto con su stock y sus pedidos. ¿Continuar?`);
}

function editCatalog(button) {
  const {removeCoffee, removeBlend, addComponent, removeComponent, blend} = button.dataset;
  let focus;
  if (button.id === 'add-coffee') {
    const ids = new Set(draft.origins.map(({id}) => id));
    let id = 1;
    while (ids.has(id)) id++;
    const index = draft.origins.push({id, name: '', loss: 0, batch: 0}) - 1;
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
    addProduct({components: []});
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
  } else return;
  dirty = true;
  notice();
  render();
  if (focus) $(focus).focus();
}

function saveConfig() {
  const next = validate(draft);
  if (JSON.stringify(state) !== JSON.stringify(next)) roast = {...roast, stale: true};
  state = next;
  draft = structuredClone(state);
  dirty = false;
  save('Configuración guardada');
  notice();
  render();
}

$('#content').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'discard-config') {
    if (dirty && !confirm('¿Descartar los cambios de configuración sin guardar?')) return;
    draft = structuredClone(state);
    dirty = false;
    notice();
    render();
    return;
  }
  if (hasInvalid()) return notice('Corregí el valor marcado antes de continuar.');
  try {
    if (tab === 'config') {
      if (b.id === 'save-config') saveConfig();
      else editCatalog(b);
    } else if (b.id === 'generate-roast') {
      roast = generateRoast(state);
      save('Plan de tueste guardado');
      notice();
      render();
      $('#print').focus();
    } else if (b.id === 'print') {
      window.print();
    } else if (b.id === 'add-destination') {
      $('#destination-error').textContent = '';
      $('#destination-name').value = '';
      $('#destination-dialog').showModal();
      $('#destination-name').focus();
    } else if (b.dataset.remove !== undefined) {
      const index = Number(b.dataset.remove);
      if (!confirm(`¿Quitar ${state.destinations[index]} y todas sus cantidades de esta planificación?`)) return;
      const next = structuredClone(state);
      next.destinations.splice(index, 1);
      next.products.forEach(p => p.orders.splice(index, 1));
      commitOrders(next);
      notice();
      render();
    }
  } catch (err) {
    notice(err.message);
  }
});

$('#cancel-destination').onclick = () => $('#destination-dialog').close();
$('#destination-form').onsubmit = e => {
  e.preventDefault();
  try {
    const name = $('#destination-name').value.trim();
    const next = structuredClone(state);
    next.destinations.push(name);
    next.products.forEach(p => p.orders.push(0));
    commitOrders(next);
    $('#destination-dialog').close();
    notice();
    render();
  } catch (err) {
    $('#destination-error').textContent = err.message;
  }
};

$('#export').onclick = () => {
  if (hasInvalid() || dirty) {
    notice('Corregí los valores marcados y guardá los cambios de configuración antes de exportar.');
    return;
  }
  const blob = new Blob([JSON.stringify({...state, roast}, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `produccion-delirante-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 10e6) throw new Error('El respaldo supera el tamaño permitido.');
    const restored = restorePlanning(JSON.parse(await file.text()));
    if (!confirm('Importar reemplazará toda la planificación actual, incluidos los cambios sin guardar. ¿Continuar?')) return;
    ({planning: state, roast} = restored);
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

window.addEventListener('beforeunload', e => {
  if (dirty || hasInvalid()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function loadInitialData() {
  const embedded = $('#initial-data');
  if (embedded) return JSON.parse(embedded.textContent);
  const response = await fetch('./seed.json');
  if (!response.ok) throw new Error('No se pudieron cargar los datos iniciales.');
  return response.json();
}

try {
  ({planning: state, roast} = restorePlanning(await loadInitialData()));
  $('#saved').textContent = 'Datos iniciales cargados';
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    storageUnavailable();
  }
  if (saved === null) {
    save('Datos iniciales cargados');
  } else if (saved) {
    try {
      const data = JSON.parse(saved);
      ({planning: state, roast} = restorePlanning(data));
      if (Object.hasOwn(data, 'roast')) $('#saved').textContent = 'Planificación recuperada';
      else save('Planificación recuperada');
    } catch {
      notice('El guardado local no se pudo leer. Se muestran los datos iniciales.');
      $('#saved').textContent = 'Guardado anterior inválido';
    }
  }
  render();
} catch (err) {
  notice(err.message);
  $('#content').innerHTML = '<div class="empty">No se pudo abrir la planificación. Volvé a abrir el archivo.</div>';
}
