import {numeric,validate,calculate} from './model.mjs';
const $ = s => document.querySelector(s), key='produccion-delirante';
const fmt = n => n.toLocaleString('es-AR',{maximumFractionDigits:2});
const raw = n => n===0?'':Number(n.toPrecision(12)).toLocaleString('es-AR',{useGrouping:false,maximumFractionDigits:12});
const esc = x => String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state, draft, tab='pedidos', dirty=false, calculatedAt=new Date();
function notice(msg='') { $('#notice').textContent=msg; $('#notice').hidden=!msg; }
function storageUnavailable(){
  $('#saved').textContent = 'Guardado automático no disponible';
  $('#storage-hint').textContent = 'Exportá un respaldo antes de cerrar';
}
function save(){
  try {
    localStorage.setItem(key, JSON.stringify(state));
    $('#saved').textContent = 'Cambios guardados';
    $('#storage-hint').textContent = 'Guardado en este navegador';
  } catch {
    storageUnavailable();
  }
}
function commit(next){validate(next);calculate(next);state=next;calculatedAt=new Date();save();}
function input(value, attrs, label){return `<input type="text" inputmode="decimal" autocomplete="off" value="${raw(value)}" ${attrs} aria-label="${esc(label)}">`;}
function stats(){const t=calculate(state).totals;return `<div class="cards"><div class="card"><span class="label">Pedidos cargados</span><strong id="orders-total">${fmt(t.orders)}<small>kg</small></strong></div><div class="card"><span class="label">Falta producir · tostado</span><strong id="roasted-total">${fmt(t.roasted)}<small>kg</small></strong></div><div class="card accent"><span class="label">Verde necesario</span><strong id="green-total">${fmt(t.green)}<small>kg</small></strong></div></div>`;}
function ordersView(){const c=calculate(state);return stats()+`<div class="panel"><div class="panel-head"><div><h2>Pedidos y stock</h2><p>Cantidades en kg. Las celdas vacías equivalen a cero.</p></div><button id="add-destination">+ Agregar destino</button></div><div class="table-wrap"><table id="orders-table"><thead><tr><th>Producto</th><th>Stock actual</th><th>Stock necesario</th>${state.destinations.map((d,j)=>`<th>${esc(d)}<button class="remove" data-remove="${j}" aria-label="Quitar destino ${esc(d)}" title="Quitar destino">×</button></th>`).join('')}<th>Falta producir</th><th>Excedente</th></tr></thead><tbody>${state.products.map((p,i)=>`<tr><td>${esc(p.name)}</td>${[p.stock,p.target,...p.orders].map((v,j)=>`<td>${input(v,`data-row="${i}" data-col="${j}"`,`${p.name}, ${['Stock actual','Stock necesario',...state.destinations][j]}`)}</td>`).join('')}<td class="computed" id="need-${i}">${fmt(c.products[i].need)}</td><td class="surplus" id="surplus-${i}">${c.products[i].surplus?fmt(c.products[i].surplus):'—'}</td></tr>`).join('')}</tbody></table></div><div class="hint">Stock necesario = cantidad que querés conservar después de cubrir los pedidos. Usá Tab o Enter para navegar y pegá bloques numéricos desde la planilla.</div></div>`;}
function roastView(){const c=calculate(state);return stats()+`<div class="panel"><div class="panel-head"><div><h2>Necesidades de tueste</h2><p>Por origen, incluyendo el café destinado a blends.</p></div><div class="actions"><button id="print" class="primary">Imprimir tueste</button></div><span class="print-date">Café Delirante<br>Cálculo: ${esc(calculatedAt.toLocaleString('es-AR'))}</span></div><div class="table-wrap"><table><thead><tr><th>Origen</th><th>Tostado necesario · kg</th><th>Merma</th><th>Verde necesario · kg</th><th>Carga · kg/bacha</th><th>Bachas equivalentes</th></tr></thead><tbody>${state.origins.map((o,i)=>{const r=c.origins[i];return `<tr><td>${esc(o.name)}</td><td>${fmt(r.roasted)}</td><td>${fmt(o.loss*100)} %</td><td class="computed">${fmt(r.green)}</td><td>${fmt(o.batch)}</td><td>${fmt(r.batches)}</td></tr>`;}).join('')}<tr class="total"><td>Total</td><td>${fmt(c.totals.roasted)}</td><td>—</td><td>${fmt(c.totals.green)}</td><td>—</td><td>—</td></tr></tbody></table></div><div class="hint">Las bachas son equivalentes teóricos, con decimales. Las cargas concretas se deciden manualmente. Verde necesario = tostado necesario ÷ (1 − merma).</div></div>`;}
function configView(){return `<div class="config-toolbar"><p>Modificá los parámetros y aplicá los cambios para recalcular.</p><div class="actions"><button id="discard-config">Descartar</button><button id="apply-config" class="primary">Aplicar cambios</button></div></div><div class="panel"><div class="panel-head"><div><h2>Orígenes y tueste</h2><p>La merma se expresa como porcentaje y la carga en kg de café verde.</p></div></div><div class="table-wrap"><table><thead><tr><th>Origen</th><th>Merma · %</th><th>Carga por bacha · kg</th></tr></thead><tbody>${draft.origins.map((o,i)=>`<tr><td><input class="config-name" data-origin="${i}" data-field="name" value="${esc(o.name)}" maxlength="100" aria-label="Nombre del origen ${i+1}"></td><td>${input(o.loss*100,`data-origin="${i}" data-field="loss"`,`${o.name}, merma en porcentaje`)}</td><td>${input(o.batch,`data-origin="${i}" data-field="batch"`,`${o.name}, carga por bacha`)}</td></tr>`).join('')}</tbody></table></div></div><div class="panel"><div class="panel-head"><div><h2>Productos y recetas</h2><p>Cada fila debe sumar 100 %. Las celdas vacías equivalen a 0 %.</p></div><span class="tag">Porcentajes</span></div><div class="table-wrap"><table class="recipe-table"><thead><tr><th>Producto</th>${draft.origins.map(o=>`<th>${esc(o.name)}</th>`).join('')}<th>Suma</th></tr></thead><tbody>${draft.products.map((p,i)=>`<tr><td><input class="config-name" data-product="${i}" value="${esc(p.name)}" maxlength="100" aria-label="Nombre del producto ${i+1}"></td>${p.recipe.map((v,j)=>`<td>${input(v*100,`data-recipe="${i}" data-origin-index="${j}"`,`${p.name}, ${draft.origins[j].name} en porcentaje`)}</td>`).join('')}<td id="recipe-sum-${i}" class="computed">${fmt(p.recipe.reduce((a,b)=>a+b,0)*100)} %</td></tr>`).join('')}</tbody></table></div></div>`;}
function render(){ $('#content').innerHTML=tab==='pedidos'?ordersView():tab==='tueste'?roastView():configView();document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false');}); }
function refresh(){ const c=calculate(state); for(const [id,v] of [['orders',c.totals.orders],['roasted',c.totals.roasted],['green',c.totals.green]]) {const el=$(`#${id}-total`);if(el)el.innerHTML=`${fmt(v)}<small>kg</small>`;} c.products.forEach((p,i)=>{if($(`#need-${i}`)){$(`#need-${i}`).textContent=fmt(p.need);$(`#surplus-${i}`).textContent=p.surplus?fmt(p.surplus):'—';}}); }
function setCell(s,r,c,v){if(c===0)s.products[r].stock=v;else if(c===1)s.products[r].target=v;else s.products[r].orders[c-2]=v;}
function hasInvalid(){return !!$('#content input[aria-invalid="true"]');}
function canLeave(){if(hasInvalid()){notice('Corregí el valor marcado antes de continuar.');return false;}if(dirty && !confirm('Hay cambios de configuración sin aplicar. ¿Descartarlos?'))return false;dirty=false;return true;}
function go(next){if(next===tab)return;if(!canLeave())return;tab=next;notice();if(tab==='config')draft=structuredClone(state);render();}
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab)));
$('.brand').addEventListener('click',e=>{e.preventDefault();go('pedidos');});
$('#content').addEventListener('input',e=>{
 const el=e.target;if(!el.matches('input'))return;
 try {
  if(el.dataset.row!==undefined){const next=structuredClone(state);setCell(next,+el.dataset.row,+el.dataset.col,numeric(el.value));commit(next);refresh();}
  else {dirty=true;if(el.dataset.origin!==undefined){const o=draft.origins[+el.dataset.origin],f=el.dataset.field;o[f]=f==='name'?el.value.trim():numeric(el.value)/(f==='loss'?100:1);}
   else if(el.dataset.product!==undefined)draft.products[+el.dataset.product].name=el.value.trim();
   else if(el.dataset.recipe!==undefined){const i=+el.dataset.recipe;draft.products[i].recipe[+el.dataset.originIndex]=numeric(el.value)/100;$(`#recipe-sum-${i}`).textContent=fmt(draft.products[i].recipe.reduce((a,b)=>a+b,0)*100)+' %';}
  }
  el.removeAttribute('aria-invalid');if(!hasInvalid())notice();
 }catch(err){el.setAttribute('aria-invalid','true');notice(err.message+' El último valor válido sigue en el cálculo.');}
});
$('#content').addEventListener('paste',e=>{
 const el=e.target;if(el.dataset.row===undefined)return;const text=e.clipboardData.getData('text/plain');if(!/[\t\n\r]/.test(text))return;e.preventDefault();
 try{const rows=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(r=>r.split('\t').map(numeric));const r=+el.dataset.row,c=+el.dataset.col;
 if(r+rows.length>state.products.length || rows.some(row=>c+row.length>state.destinations.length+2))throw new Error('El bloque excede la grilla editable. Agregá destinos si hace falta.');
 const next=structuredClone(state);rows.forEach((row,i)=>row.forEach((v,j)=>setCell(next,r+i,c+j,v)));commit(next);notice();render();$(`[data-row="${r}"][data-col="${c}"]`).focus();
 }catch(err){notice('No se pegó el bloque: '+err.message);}
});
$('#content').addEventListener('keydown',e=>{const el=e.target;if(el.dataset.row===undefined)return;let r=+el.dataset.row,c=+el.dataset.col;if(e.key==='Enter'){r+=e.shiftKey?-1:1;}else if(e.altKey && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){r+=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;c+=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;}else return;e.preventDefault();const target=$(`[data-row="${r}"][data-col="${c}"]`);if(target){target.focus();target.select();}});
$('#content').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='add-destination'){if(hasInvalid())return notice('Corregí el valor marcado antes de agregar un destino.');$('#destination-error').textContent='';$('#destination-name').value='';$('#destination-dialog').showModal();$('#destination-name').focus();}
 if(b.dataset.remove!==undefined){if(hasInvalid())return notice('Corregí el valor marcado antes de quitar un destino.');const j=+b.dataset.remove;if(!confirm(`¿Quitar ${state.destinations[j]} y todas sus cantidades de esta planificación?`))return;const next=structuredClone(state);next.destinations.splice(j,1);next.products.forEach(p=>p.orders.splice(j,1));commit(next);render();}
 if(b.id==='print')window.print();
 if(b.id==='discard-config'){if(dirty&&!confirm('¿Descartar los cambios de configuración sin aplicar?'))return;draft=structuredClone(state);dirty=false;notice();render();}
 if(b.id==='apply-config'){try{if(hasInvalid())throw new Error('Corregí los valores marcados.');commit(structuredClone(draft));dirty=false;notice();render();}catch(err){notice(err.message);}}
});
$('#cancel-destination').onclick=()=>$('#destination-dialog').close();
$('#destination-form').onsubmit=e=>{e.preventDefault();try{const name=$('#destination-name').value.trim();const next=structuredClone(state);next.destinations.push(name);next.products.forEach(p=>p.orders.push(0));commit(next);$('#destination-dialog').close();notice();render();}catch(err){$('#destination-error').textContent=err.message;}};
$('#export').onclick=()=>{if(hasInvalid()||dirty){notice('Corregí los valores y aplicá los cambios de configuración antes de exportar.');return;}const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`produccion-delirante-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('#import').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>2e6)throw new Error('El respaldo supera el tamaño permitido.');const next=validate(JSON.parse(await file.text()));calculate(next);if(!confirm('Importar reemplazará toda la planificación actual, incluidos cambios sin aplicar. ¿Continuar?'))return;commit(next);dirty=false;draft=structuredClone(state);notice();render();}catch(err){notice('No se importó el respaldo: '+err.message);}finally{e.target.value='';}};
window.addEventListener('beforeunload',e=>{if(dirty||hasInvalid()){e.preventDefault();e.returnValue='';}});
async function loadInitialData(){
  const embedded = $('#initial-data');
  if (embedded) return JSON.parse(embedded.textContent);
  const response = await fetch('./seed.json');
  if (!response.ok) throw new Error('No se pudieron cargar los datos iniciales.');
  return response.json();
}

try {
  state = validate(await loadInitialData());
  $('#saved').textContent = 'Datos iniciales cargados';
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch {
    storageUnavailable();
  }
  if (saved) {
    try {
      const restored = validate(JSON.parse(saved));
      calculate(restored);
      state = restored;
      $('#saved').textContent = 'Planificación recuperada';
    } catch {
      notice('El guardado local no se pudo leer. Se muestran los datos iniciales.');
      $('#saved').textContent = 'Guardado anterior inválido';
    }
  }
  draft = structuredClone(state);
  render();
} catch (err) {
  notice(err.message);
  $('#content').innerHTML = '<div class="empty">No se pudo abrir la planificación. Volvé a abrir el archivo.</div>';
}
