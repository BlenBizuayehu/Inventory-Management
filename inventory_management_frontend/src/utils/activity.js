// One-line, human description of an inventory activity record.
export const describeActivity = (a) => {
  const qty = a.quantity ? `${a.quantity} × ` : '';
  const product = a.product?.name || 'a product';
  const shop = a.shop?.name;
  const store = a.store?.name;
  switch (a.type) {
    case 'sale': return `Sold ${qty}${product}${shop ? ` at ${shop}` : ''}`;
    case 'transfer':
      if (a.transferCorrection) return `Returned ${qty}${product}${store ? ` to ${store}` : ''} (correction)`;
      return `Transferred ${qty}${product}${store ? ` from ${store}` : ''}${shop ? ` to ${shop}` : ''}`;
    case 'receipt': return `Received ${qty}${product}${shop ? ` at ${shop}` : ''}`;
    case 'placement': return `Placed ${qty}${product}${store ? ` in ${store}` : ''}`;
    default: return `Stock update for ${product}`;
  }
};
