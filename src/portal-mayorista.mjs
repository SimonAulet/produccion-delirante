import demo from './portal-mayorista-muestra.json' with {type: 'json'};

// El conector puede obtener el catálogo y los pedidos del portal y devolver este formato.
export async function readWholesaleFeed(mode) {
  if (mode === 'demo') return {...demo, demo: true};
  const source = 'portal-mayorista';
  if (mode === 'web-demo') {
    return {
      ...demo, source, demo: true,
      orders: demo.orders.map(order => ({...order, id: `muestra:${order.id}`})),
    };
  }
  return {source, variants: [], orders: [], demo: false};
}
