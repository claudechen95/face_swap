import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';

// Unambiguous alphabet (no 0/O/1/I) -- codes get read aloud and retyped.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const CREATOR_PROMO_COUPON_ID = 'creator-link-100'; // 100% off, uncapped -- each promotion code is single-use

// Accepts "@name", "name", or a full instagram.com profile URL and returns the
// bare lowercase handle, or null if it isn't a valid Instagram handle.
export function normalizeHandle(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let value = input.trim().toLowerCase();
  const urlMatch = value.match(/instagram\.com\/([^/?#\s]+)/);
  if (urlMatch?.[1]) value = urlMatch[1];
  value = value.replace(/^@/, '');
  return /^[a-z0-9._]{1,30}$/.test(value) ? value : null;
}

function generateCode(): string {
  const bytes = crypto.randomBytes(10);
  let body = '';
  for (const b of bytes) body += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return `CF-${body}`;
}

// Get-or-create: one code per handle, so repeat requests return the same link.
// Each code also exists in Stripe as a single-use promotion code, so it can be
// typed into Checkout.
export async function getOrCreatePromoLink(
  supabase: SupabaseClient,
  stripe: Stripe,
  handle: string,
): Promise<{ code: string; alreadyIssued: boolean } | null> {
  const link = await getOrCreateRow(supabase, handle);
  if (!link) return null;
  try {
    // Also repairs a link whose Stripe code failed to create the first time.
    // Listing includes used-up codes, so a redeemed one is never re-issued.
    const existing = await stripe.promotionCodes.list({ code: link.code, limit: 1 });
    if (!existing.data.length) {
      await stripe.promotionCodes.create({
        promotion: { type: 'coupon', coupon: CREATOR_PROMO_COUPON_ID },
        code: link.code,
        max_redemptions: 1,
        metadata: { instagram: handle },
      });
    }
  } catch (err) {
    console.error('Stripe promotion code create failed', err);
    return null;
  }
  return link;
}

async function getOrCreateRow(
  supabase: SupabaseClient,
  handle: string,
): Promise<{ code: string; alreadyIssued: boolean } | null> {
  const existing = await supabase.from('promo_links').select('code').eq('handle', handle).maybeSingle();
  if (existing.error) {
    console.error('promo_links lookup failed', existing.error);
    return null;
  }
  if (existing.data) return { code: existing.data.code, alreadyIssued: true };

  const inserted = await supabase
    .from('promo_links')
    .upsert({ handle, code: generateCode() }, { onConflict: 'handle', ignoreDuplicates: true })
    .select('code')
    .maybeSingle();
  if (inserted.error) {
    console.error('promo_links insert failed', inserted.error);
    return null;
  }
  if (inserted.data) return { code: inserted.data.code, alreadyIssued: false };

  // A concurrent request for the same handle won the insert -- read its row.
  const raced = await supabase.from('promo_links').select('code').eq('handle', handle).maybeSingle();
  if (raced.error || !raced.data) return null;
  return { code: raced.data.code, alreadyIssued: true };
}
