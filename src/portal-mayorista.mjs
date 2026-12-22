import demo from './portal-mayorista-muestra.json' with {type: 'json'};

// Devuelve el catálogo y los pedidos del Portal Mayorista en este formato.
// En modo live los lee de la API de solo lectura del portal: últimos 30 días, con notas y adicionales.
// Configuración: PORTAL_MAYORISTA_URL (p. ej. https://portal.cafedelirante.com.ar) y el secreto PORTAL_MAYORISTA_TOKEN.
export async function readWholesaleFeed(mode, {PORTAL_MAYORISTA_URL: url, PORTAL_MAYORISTA_TOKEN: token} = {}) {
  if (mode === 'demo') return {...demo, demo: true};
  const source = 'portal-mayorista';
  if (mode === 'web-demo') {
    return {
      ...demo, source, demo: true,
      orders: demo.orders.map(order => ({...order, id: `muestra:${order.id}`})),
    };
  }
  if (!url || !token) throw new Error('Falta configurar la conexión con el Portal Mayorista.');
  const response = await fetch(new URL('/api/public/produccion/pedidos?dias=30&adicionales=1', url), {
    headers: {Authorization: `Bearer ${token}`, Accept: 'application/json'},
  });
  if (!response.ok) throw new Error(`El Portal Mayorista respondió ${response.status}.`);
  const feed = await response.json();
  if (feed?.source !== source || !Array.isArray(feed.variants) || !Array.isArray(feed.orders)) {
    throw new Error('El Portal Mayorista devolvió un formato inesperado.');
  }
  return {...feed, demo: false};
}
