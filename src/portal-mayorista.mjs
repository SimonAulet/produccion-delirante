import demo from './portal-mayorista-muestra.json' with {type: 'json'};

// El conector puede obtener el catálogo y los pedidos del portal y devolver este formato.
export async function readWholesaleFeed(mode) {
  if (mode === 'demo') return demo;
  return {source: 'portal-mayorista', variants: [], orders: []};
}
