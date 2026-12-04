// Shared by the shop (browser) and the task generator (node).
export const CATALOG = [
  { variantId: 'tee-black-s', title: 'Classic Tee', color: 'black', size: 'S', price: 20 },
  { variantId: 'tee-black-m', title: 'Classic Tee', color: 'black', size: 'M', price: 20 },
  { variantId: 'tee-black-l', title: 'Classic Tee', color: 'black', size: 'L', price: 20 },
  { variantId: 'tee-white-m', title: 'Classic Tee', color: 'white', size: 'M', price: 20 },
  { variantId: 'tee-white-l', title: 'Classic Tee', color: 'white', size: 'L', price: 20 },
  { variantId: 'hoodie-grey-m', title: 'Zip Hoodie', color: 'grey', size: 'M', price: 55 },
  { variantId: 'hoodie-grey-l', title: 'Zip Hoodie', color: 'grey', size: 'L', price: 55 },
  { variantId: 'mug-white', title: 'Ceramic Mug', color: 'white', size: null, price: 12 },
  { variantId: 'socks-pack', title: 'Wool Socks (3-pack)', color: 'mixed', size: null, price: 18 },
  { variantId: 'cap-navy', title: 'Canvas Cap', color: 'navy', size: null, price: 25 },
];
export const byId = Object.fromEntries(CATALOG.map(p => [p.variantId, p]));
export const label = p => [p.title, p.color, p.size].filter(Boolean).join(' / ');
