import type { SupabaseClient } from '@supabase/supabase-js';
import { USER_PHOTOS_BUCKET } from './constants.js';

const SIGNED_URL_TTL = 60 * 60;

export const EDIT_REQUESTS_CSS = `
      h2.section { font-size: 16px; margin: 0 0 12px; }
      .requests { list-style: none; padding: 0; margin: 0 0 32px; display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
      .request { display: flex; gap: 12px; background: #fff; padding: 12px; box-shadow: 0 1px 3px rgba(16,22,42,.08); }
      .request-photo { flex-shrink: 0; width: 96px; height: 96px; display: flex; align-items: center; justify-content: center; background: var(--paper); font-size: 11px; color: #747b8d; text-align: center; }
      .request-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .request-body { min-width: 0; font-size: 13px; }
      .request-meta { color: #747b8d; font-size: 11px; margin-top: 2px; }
      .request-text { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
`;

// The "Edit requests" section of the admin Leads page: every written change
// request a customer has sent, newest first, next to the result it's about.
export async function renderEditRequests(
  supabase: SupabaseClient,
  ownerName: (row: { user_id: string | null; submission_id: number | null }) => string,
  escapeHtml: (value: unknown) => string,
  formatDate: (value: string) => string
): Promise<string> {
  const heading = '<h2 class="section">Edit requests</h2>';
  const failed = `${heading}<p class="sub">Could not load edit requests.</p>`;

  const { data: requests, error } = await supabase
    .from('swap_feedback')
    .select('target_photo_id, user_id, submission_id, liked, comment, created_at')
    .not('comment', 'is', null)
    .order('created_at', { ascending: false });
  if (error) {
    console.error('admin swap_feedback query failed', error);
    return failed;
  }
  if (!requests.length) return `${heading}<p class="sub">No edit requests.</p>`;

  const { data: jobs, error: jobsError } = await supabase
    .from('swap_jobs')
    .select('target_photo_id, result_storage_path')
    .in('target_photo_id', requests.map((r) => r.target_photo_id))
    .eq('status', 'done');
  if (jobsError) {
    console.error('admin swap_jobs (edit requests) query failed', jobsError);
    return failed;
  }
  const pathByTarget = new Map(jobs.filter((j) => j.result_storage_path).map((j) => [j.target_photo_id, j.result_storage_path as string]));

  // A thumbnail that can't be signed must not hide the request's text.
  const urlByPath = new Map<string, string>();
  if (pathByTarget.size) {
    const paths = [...pathByTarget.values()];
    const { data: signed, error: signError } = await supabase.storage.from(USER_PHOTOS_BUCKET).createSignedUrls(paths, SIGNED_URL_TTL);
    if (signError) console.error('admin createSignedUrls (edit requests) failed', signError);
    else signed.forEach((s, i) => s.signedUrl && urlByPath.set(paths[i]!, s.signedUrl));
  }

  const items = requests.map((r) => {
    const url = urlByPath.get(pathByTarget.get(r.target_photo_id) ?? '');
    const photo = url
      ? `<a class="request-photo" href="${escapeHtml(url)}" target="_blank" rel="noopener"><img src="${escapeHtml(url)}" alt="Result for photo #${escapeHtml(r.target_photo_id)}"></a>`
      : '<span class="request-photo">No result photo</span>';
    const thumb = r.liked === true ? ' · 👍' : r.liked === false ? ' · 👎' : '';
    return `<li class="request">${photo}<div class="request-body">
        <strong>${escapeHtml(ownerName(r))}</strong>
        <div class="request-meta">Photo #${escapeHtml(r.target_photo_id)} · ${escapeHtml(formatDate(r.created_at))}${thumb}</div>
        <p class="request-text">${escapeHtml(r.comment)}</p>
      </div></li>`;
  });

  return `${heading}<ul class="requests">${items.join('')}</ul>`;
}
