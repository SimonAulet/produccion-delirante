export function numeric(text) {
  const s = String(text).trim();
  if (!s) return 0;
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) throw new Error('Ingresá un número positivo o cero, sin separadores de miles.');
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error('La cantidad es demasiado grande.');
  return n;
}
export function validate(s) {
  if (!s || !Array.isArray(s.destinations) || !Array.isArray(s.products) || !Array.isArray(s.origins)) throw new Error('El archivo no es un respaldo válido de esta app.');
  if (!s.origins.length || !s.products.length || s.origins.length > 100 || s.products.length > 500 || s.destinations.length > 100) throw new Error('La cantidad de productos, orígenes o destinos no es válida.');
  const names = (a, label) => { if(a.some(n => typeof n !== 'string' || !n.trim() || n.length > 100) || new Set(a.map(n => n.trim().toLowerCase())).size !== a.length) throw new Error(`${label}: usá nombres únicos de hasta 100 caracteres.`); };
  const positive = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  names(s.destinations, 'Destinos'); names(s.origins.map(o => o.name), 'Orígenes'); names(s.products.map(p => p.name), 'Productos');
  s.origins.forEach(o => { if(!positive(o.loss) || o.loss >= 1 || !positive(o.batch) || o.batch === 0) throw new Error(`${o.name}: la merma debe ser menor al 100 % y la carga mayor que cero.`); });
  s.products.forEach(p => {
    if(!positive(p.stock) || !positive(p.target) || !Array.isArray(p.orders) || p.orders.length !== s.destinations.length || !p.orders.every(positive)) throw new Error(`${p.name}: revisá stock y pedidos.`);
    if(!Array.isArray(p.recipe) || p.recipe.length !== s.origins.length || !p.recipe.every(positive) || Math.abs(p.recipe.reduce((a,b)=>a+b,0)-1)>1e-8) throw new Error(`${p.name}: la receta debe sumar 100 %.`);
  });
  const {sourceDate, destinations, origins, products} = s;
  return {sourceDate, destinations, origins, products};
}
export function calculate(s) {
  const products = s.products.map(p => {
    const orders = p.orders.reduce((a,b)=>a+b,0), balance = orders + p.target - p.stock;
    return { orders, need: Math.max(0,balance), surplus: Math.max(0,-balance) };
  });
  const origins = s.origins.map((o,j) => {
    const roasted = products.reduce((sum,p,i)=>sum+p.need*s.products[i].recipe[j],0);
    const green = roasted/(1-o.loss);
    return {roasted,green,batches:green/o.batch};
  });
  const totals = {orders:products.reduce((a,p)=>a+p.orders,0), roasted:origins.reduce((a,o)=>a+o.roasted,0),green:origins.reduce((a,o)=>a+o.green,0)};
  if (![...Object.values(totals),...origins.flatMap(o=>Object.values(o))].every(Number.isFinite)) throw new Error('Las cantidades superan el rango de cálculo.');
  return {products,origins,totals};
}
