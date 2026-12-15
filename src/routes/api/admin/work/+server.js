import { json } from '@sveltejs/kit';
import { authorizeStatsRequest, presentedStatsBearer } from '#lib/server/adminStats.js';
import { initializeFirebaseAdmin } from '#lib/server/firebaseAdmin.js';
import { RATE_LIMITS, enforceRateLimit } from '#lib/server/rateLimit.js';
import { loadWorkOverview } from '#lib/server/workBoard.js';

const NO_STORE = { 'Cache-Control': 'no-store' };
const API_TOKEN_RATE_ID = 'admin-work-api-token';

function unauthorized() {
  return new Response(null, { status: 401, headers: NO_STORE });
}

export const GET = async ({ request, fetch }) => {
  const presented = presentedStatsBearer(request.headers.get('authorization'));
  if (!presented) return unauthorized();

  const { adminAuth } = await initializeFirebaseAdmin();
  const auth = await authorizeStatsRequest({ presented, adminAuth });
  if (!auth.ok) return unauthorized();

  const limited = await enforceRateLimit({
    id: auth.uid || API_TOKEN_RATE_ID,
    ...RATE_LIMITS.adminWork,
  });
  if (limited) return limited;

  const loaded = await loadWorkOverview({ fetchImpl: fetch, now: new Date() });
  if (!loaded.ok) {
    return json({ error: 'Could not read the release train.' }, { status: 502, headers: NO_STORE });
  }

  return json({ ...loaded.overview, generated_at: new Date().toISOString() }, { headers: NO_STORE });
};
