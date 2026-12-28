// Reports paid orders to Trybe so a sale is credited to the creator whose link
// brought the buyer. Guide:
// https://jointrybe.com/help/brand-guides/trybe-pixel-and-orders-api
const ORDERS_URL = 'https://jointrybe.com/attribution/v1/orders';
// Set by the pixel snippet in index.html and upload.html.
const VISITOR_COOKIE = 'ugc_vid_3d9b87ea-504a-40c1-a2fd-95a0ee89c535';

export function readVisitorId(cookieHeader: string | undefined): string | undefined {
  const match = (cookieHeader || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${VISITOR_COOKIE}=`));
  // Stripe caps metadata values at 500 characters; a real ID is a short token.
  return match?.slice(VISITOR_COOKIE.length + 1).match(/^[\w-]{1,100}$/)?.[0];
}

// Returns false only when sending again could succeed. Trybe de-duplicates on
// orderId, so a repeat is safe.
export async function reportTrybeOrder(order: { orderId: string; vid: string; amountCents: number; currency: string; createdAt: number }): Promise<boolean> {
  const apiKey = process.env.TRYBE_ORDERS_API_KEY;
  if (!apiKey) {
    console.error('TRYBE_ORDERS_API_KEY not set, order not reported', order.orderId);
    return true;
  }

  try {
    const response = await fetch(ORDERS_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey,
        orderId: order.orderId,
        vid: order.vid,
        value: order.amountCents / 100,
        currency: order.currency.toUpperCase(),
        orderTime: new Date(order.createdAt * 1000).toISOString(),
      }),
    });
    if (response.ok) return true;
    console.error('Trybe order rejected', order.orderId, response.status, (await response.text()).slice(0, 200));
    return response.status < 500 && response.status !== 429;
  } catch (err) {
    console.error('Trybe order request failed', order.orderId, err);
    return false;
  }
}
