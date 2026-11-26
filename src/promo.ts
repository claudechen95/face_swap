// Captures ?promo=<code> from the URL into localStorage so it survives
// navigation between the landing page and wherever signup actually happens.
const STORAGE_KEY = 'bhs_promo';

export function capturePromoCode(): void {
  const promo = new URLSearchParams(location.search).get('promo');
  if (!promo || !promo.trim()) return;
  try {
    localStorage.setItem(STORAGE_KEY, promo.trim().toUpperCase());
  } catch {
    // ignore
  }
}

export function getPromoCode(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}
