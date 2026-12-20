import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

// Unambiguous alphabet (no 0/O/1/I) -- codes get read aloud and retyped.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const CREATOR_PROMO_COUPON_ID = 'creator-link-100'; // 100% off, uncapped -- the promo_links table enforces one-time use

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
export async function getOrCreatePromoLink(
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

// One conditional update: claims the code for this account if it is unclaimed,
// or confirms it if this same account already claimed it (so reopening the
// checkout modal keeps the discount). Anyone else gets false.
export async function claimPromoCode(supabase: SupabaseClient, code: string, profileId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('promo_links')
    .update({ claimed_by: profileId, claimed_at: new Date().toISOString() })
    .eq('code', code)
    .or(`claimed_by.is.null,claimed_by.eq.${profileId}`)
    .select('code')
    .maybeSingle();
  if (error) {
    console.error('promo_links claim failed', error);
    return false;
  }
  return Boolean(data);
}
