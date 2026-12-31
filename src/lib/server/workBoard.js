import { WORK_GITHUB_REPOSITORY, WORK_GITHUB_TOKEN, WORK_PREVIEW_SITE } from '$app/env/private';
import {
  buildWorkOverview,
  normalizePullRequest,
  resolvePreviewSite,
  resolveWorkRepository,
  selectStackPullRequests,
  selectTrainPullRequest,
} from '#lib/helpers/workBoard.js';

function readEnv(fromKit, name) {
  const trimmed = typeof fromKit === 'string' ? fromKit.trim() : '';
  if (trimmed) return trimmed;
  const fromProcess = process.env[name];
  return typeof fromProcess === 'string' ? fromProcess.trim() : '';
}

async function fetchOpenPulls({ fetchImpl, headers, repository }) {
  const url = `https://api.github.com/repos/${repository}/pulls?state=open&per_page=100`;
  let response;
  try {
    response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
  } catch {
    return { ok: false, pulls: [] };
  }
  if (!response?.ok) return { ok: false, pulls: [] };
  try {
    const payload = await response.json();
    return Array.isArray(payload) ? { ok: true, pulls: payload } : { ok: false, pulls: [] };
  } catch {
    return { ok: false, pulls: [] };
  }
}

async function fetchMergeableState({ fetchImpl, headers, repository, number }) {
  const url = `https://api.github.com/repos/${repository}/pulls/${number}`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
    } catch {
      return '';
    }
    if (!response?.ok) return '';
    let payload;
    try {
      payload = await response.json();
    } catch {
      return '';
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '';
    const state = typeof payload.mergeable_state === 'string' ? payload.mergeable_state : '';
    if (state || attempt === 1) return state;
  }
  return '';
}

async function applyConflictState({ pulls, fetchImpl, headers, repository }) {
  const states = new Map();
  await Promise.all(pulls.map(async (pull) => {
    const state = await fetchMergeableState({
      fetchImpl,
      headers,
      repository,
      number: pull.number,
    });
    states.set(pull.number, state);
  }));
  return pulls.map((pull) => ({ ...pull, conflicts: states.get(pull.number) === 'dirty' }));
}

async function readWorkOverview({ fetchImpl = fetch, now = new Date() } = {}) {
  const repository = resolveWorkRepository(readEnv(WORK_GITHUB_REPOSITORY, 'WORK_GITHUB_REPOSITORY'));
  const site = resolvePreviewSite(readEnv(WORK_PREVIEW_SITE, 'WORK_PREVIEW_SITE'));
  if (!repository || !site) return { ok: false, overview: null };

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'pure-reactions-work-board',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = readEnv(WORK_GITHUB_TOKEN, 'WORK_GITHUB_TOKEN');
  if (token) headers.Authorization = `Bearer ${token}`;

  const openPulls = await fetchOpenPulls({ fetchImpl, headers, repository });
  if (!openPulls.ok) return { ok: false, overview: null };
  const pulls = openPulls.pulls.map(normalizePullRequest).filter((pull) => pull.number);
  if (pulls.some((pull) => pull.basePrivate)) {
    return { ok: false, status: 404, overview: null };
  }
  const selectedTrain = selectTrainPullRequest(
    pulls.filter((pull) => pull.base === 'prod'),
    repository,
  );
  const selectedSlices = selectedTrain?.head
    ? selectStackPullRequests(pulls, selectedTrain.head, selectedTrain.headRepo || repository)
    : [];
  const detailed = await applyConflictState({
    pulls: [selectedTrain, ...selectedSlices].filter((pull) => pull?.number),
    fetchImpl,
    headers,
    repository,
  });
  const byNumber = new Map(detailed.map((pull) => [pull.number, pull]));
  const train = selectedTrain ? byNumber.get(selectedTrain.number) || selectedTrain : null;
  const slices = selectedSlices.map((slice) => byNumber.get(slice.number) || slice);

  return {
    ok: true,
    overview: {
      ...buildWorkOverview({ train, slices, now, site, repository }),
      generated_at: new Date().toISOString(),
    },
  };
}

const overviewCache = new Map();
const overviewLoads = new Map();
const ANONYMOUS_CACHE_MS = 10 * 60 * 1000;
const TOKEN_CACHE_MS = 60 * 1000;

export function clearWorkOverviewCache() {
  overviewCache.clear();
  overviewLoads.clear();
}

export async function loadWorkOverview({ fetchImpl = fetch, now = new Date() } = {}) {
  const repository = resolveWorkRepository(readEnv(WORK_GITHUB_REPOSITORY, 'WORK_GITHUB_REPOSITORY'));
  const site = resolvePreviewSite(readEnv(WORK_PREVIEW_SITE, 'WORK_PREVIEW_SITE'));
  if (!repository || !site) return { ok: false, overview: null };

  const token = readEnv(WORK_GITHUB_TOKEN, 'WORK_GITHUB_TOKEN');
  const key = `${repository}|${site}|${token ? 'token' : 'anon'}`;
  const cached = overviewCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const pending = overviewLoads.get(key);
  if (pending) return pending;

  const load = readWorkOverview({ fetchImpl, now })
    .then((value) => {
      if (value.ok) {
        overviewCache.set(key, {
          expiresAt: Date.now() + (token ? TOKEN_CACHE_MS : ANONYMOUS_CACHE_MS),
          value,
        });
      }
      return value;
    })
    .finally(() => {
      overviewLoads.delete(key);
    });
  overviewLoads.set(key, load);
  return load;
}
