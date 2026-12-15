import { WORK_GITHUB_REPOSITORY, WORK_GITHUB_TOKEN, WORK_PREVIEW_SITE } from '$app/env/private';
import {
  buildWorkOverview,
  normalizePullRequest,
  resolvePreviewSite,
  resolveWorkRepository,
  selectTrainPullRequest,
} from '#lib/helpers/workBoard.js';

function readEnv(fromKit, name) {
  const trimmed = typeof fromKit === 'string' ? fromKit.trim() : '';
  if (trimmed) return trimmed;
  const fromProcess = process.env[name];
  return typeof fromProcess === 'string' ? fromProcess.trim() : '';
}

async function fetchOpenPulls({ fetchImpl, headers, repository, base }) {
  const url = `https://api.github.com/repos/${repository}/pulls?state=open&per_page=100&base=${encodeURIComponent(base)}`;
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

export async function loadWorkOverview({ fetchImpl = fetch, now = new Date() } = {}) {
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

  const prodPulls = await fetchOpenPulls({ fetchImpl, headers, repository, base: 'prod' });
  if (!prodPulls.ok) return { ok: false, overview: null };
  const train = selectTrainPullRequest(prodPulls.pulls.map(normalizePullRequest));
  let slices = [];
  if (train?.head) {
    const slicePulls = await fetchOpenPulls({ fetchImpl, headers, repository, base: train.head });
    if (!slicePulls.ok) return { ok: false, overview: null };
    slices = slicePulls.pulls.map(normalizePullRequest).filter((pull) => pull.number);
  }

  return {
    ok: true,
    overview: buildWorkOverview({ train, slices, now, site, repository }),
  };
}
