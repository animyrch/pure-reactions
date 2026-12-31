import { json } from '@sveltejs/kit';
import { RATE_LIMITS, enforceRateLimit } from '#lib/server/rateLimit.js';
import { loadWorkOverview } from '#lib/server/workBoard.js';

const NO_STORE = { 'Cache-Control': 'no-store' };

export const GET = async ({ request, fetch }) => {
  // The train is already public on GitHub. Branch previews do not carry the
  // stats admin allowlist, so this route does not reject a signed-in owner.
  const limited = await enforceRateLimit({
    headers: request.headers,
    ...RATE_LIMITS.adminWork,
  });
  if (limited) return limited;

  const loaded = await loadWorkOverview({ fetchImpl: fetch, now: new Date() });
  if (!loaded.ok) {
    return json(
      { error: 'Could not read the release train.' },
      { status: loaded.status === 404 ? 404 : 502, headers: NO_STORE },
    );
  }

  return json(loaded.overview, { headers: NO_STORE });
};
