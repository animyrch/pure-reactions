import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeFirebaseAdmin } from '#lib/server/firebaseAdmin.js';
import {
  branchPreviewUrl,
  buildWorkOverview,
  daysUntilShip,
  formatTrainStatus,
  normalizePullRequest,
  parseShipDate,
  parseTrainStatus,
  resolvePreviewSite,
  resolveWorkRepository,
  selectStackPullRequests,
  selectTrainPullRequest,
} from '#lib/helpers/workBoard.js';
import { clearWorkOverviewCache } from '#lib/server/workBoard.js';
import { GET } from '../../src/routes/api/admin/work/+server.js';

const TOKEN = 'a'.repeat(32);
const NOW = new Date('2026-12-15T18:00:00.000Z');
const privateEnv = vi.hoisted(() => ({ values: {} }));
const adminState = vi.hoisted(() => ({ adminAuth: null, adminDb: null }));

vi.mock('$app/env/private', () => ({
  get STATS_API_TOKEN() {
    return privateEnv.values.STATS_API_TOKEN;
  },
  get STATS_EXCLUDED_UIDS() {
    return privateEnv.values.STATS_EXCLUDED_UIDS;
  },
  get STATS_ADMIN_UIDS() {
    return privateEnv.values.STATS_ADMIN_UIDS;
  },
  get WORK_GITHUB_TOKEN() {
    return privateEnv.values.WORK_GITHUB_TOKEN;
  },
  get WORK_GITHUB_REPOSITORY() {
    return privateEnv.values.WORK_GITHUB_REPOSITORY;
  },
  get WORK_PREVIEW_SITE() {
    return privateEnv.values.WORK_PREVIEW_SITE;
  },
}));

vi.mock('#lib/server/firebaseAdmin.js', () => ({
  initializeFirebaseAdmin: vi.fn(async () => ({
    adminAuth: adminState.adminAuth,
    adminDb: adminState.adminDb,
  })),
}));

function pull({ number, title, head, base = 'prod', body = '' }) {
  return normalizePullRequest({
    number,
    title,
    html_url: `https://github.com/animyrch/pure-reactions/pull/${number}`,
    body,
    head: { ref: head },
    base: { ref: base },
  });
}

describe('work overview', () => {
  it('counts whole UTC days until the ship date', () => {
    expect(parseShipDate('2026-12-21')).toBe('2026-12-21');
    expect(parseShipDate('2026-02-31')).toBeNull();
    expect(daysUntilShip('2026-12-21', NOW)).toBe(6);
    expect(daysUntilShip('2026-12-15', NOW)).toBe(0);
    expect(daysUntilShip('2026-12-14', NOW)).toBe(-1);
  });

  it('keeps the latest Sunday branch when several trains are open', () => {
    const older = pull({ number: 1, title: 'Older', head: 'deploy-2026-12-14' });
    const newer = pull({ number: 2, title: 'Newer', head: 'deploy-2026-12-21' });
    const feature = pull({ number: 3, title: 'Feature', head: 'library' });
    expect(selectTrainPullRequest([older, feature, newer]).number).toBe(2);
    expect(selectTrainPullRequest([feature])).toBeNull();
    expect(selectTrainPullRequest([
      pull({ number: 9, title: 'Not the train', head: 'deploy-2026-12-28', base: 'feature' }),
    ])).toBeNull();
  });

  it('keeps a fork of a later Sunday branch from becoming the train', () => {
    const real = normalizePullRequest({
      number: 520,
      title: 'Real train',
      html_url: 'https://github.com/animyrch/pure-reactions/pull/520',
      head: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions' } },
      base: { ref: 'prod', repo: { full_name: 'animyrch/pure-reactions' } },
    });
    const fork = normalizePullRequest({
      number: 999,
      title: 'Fork train',
      html_url: 'https://github.com/animyrch/pure-reactions/pull/999',
      body: formatTrainStatus({
        updatedAt: '2026-12-15T18:00:00.000Z',
        next: 'Trust this fork.',
        lastHandoff: 'Fork handoff.',
        slices: [],
      }),
      head: { ref: 'deploy-2026-12-28', repo: { full_name: 'someone/pure-reactions' } },
      base: { ref: 'prod', repo: { full_name: 'animyrch/pure-reactions' } },
    });
    expect(selectTrainPullRequest([fork, real], 'animyrch/pure-reactions').number).toBe(520);
    expect(selectTrainPullRequest([
      pull({ number: 2, title: 'Missing repository', head: 'deploy-2026-12-21' }),
    ], 'animyrch/pure-reactions')).toBeNull();
  });

  it('does not follow a branch name that lives in another repository', () => {
    const library = normalizePullRequest({
      number: 516,
      title: 'Library',
      html_url: 'https://github.com/animyrch/pure-reactions/pull/516',
      head: { ref: 'reactions-only-library', repo: { full_name: 'animyrch/pure-reactions' } },
      base: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions' } },
    });
    const fork = normalizePullRequest({
      number: 900,
      title: 'Fork slice',
      html_url: 'https://github.com/animyrch/pure-reactions/pull/900',
      head: { ref: 'evil', repo: { full_name: 'someone/pure-reactions' } },
      base: { ref: 'reactions-only-library', repo: { full_name: 'someone/pure-reactions' } },
    });
    const stack = selectStackPullRequests([fork, library], 'deploy-2026-12-21', 'animyrch/pure-reactions');
    expect(stack.map((item) => item.number)).toEqual([516]);
    const fromFork = normalizePullRequest({
      number: 901,
      title: 'Opened from a fork',
      html_url: 'https://github.com/animyrch/pure-reactions/pull/901',
      head: { ref: 'evil', repo: { full_name: 'someone/pure-reactions' } },
      base: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions' } },
    });
    const overview = buildWorkOverview({
      train: pull({ number: 520, title: 'Train', head: 'deploy-2026-12-21' }),
      slices: [fromFork],
      now: NOW,
    });
    expect(overview.in_progress[0].preview_url).toBe('');
  });

  it('hides a preview whose branch and site exceed one DNS label', () => {
    const accepted = `b${'a'.repeat(45)}z`;
    const rejected = `b${'a'.repeat(46)}z`;
    expect(accepted).toHaveLength(47);
    expect(rejected).toHaveLength(48);
    expect(`${accepted}--pure-reactions`).toHaveLength(63);
    expect(branchPreviewUrl(accepted)).toBe(`https://${accepted}--pure-reactions.netlify.app`);
    expect(branchPreviewUrl(rejected)).toBe('');
  });

  it('follows a stack above the Sunday branch', () => {
    const train = pull({ number: 520, title: 'Train', head: 'deploy-2026-12-21' });
    const bottom = pull({ number: 516, title: 'Library', head: 'reactions-only-library', base: 'deploy-2026-12-21' });
    const top = pull({ number: 517, title: 'Remixes', head: 'account-my-remixes', base: 'reactions-only-library' });
    const elsewhere = pull({ number: 518, title: 'Dependency', head: 'dependabot/example', base: 'prod' });
    const stack = selectStackPullRequests([top, elsewhere, train, bottom], train.head);
    expect(stack.map((item) => item.number)).toEqual([516, 517]);
  });

  it('puts a tested slice in waiting and a merged slice on the train', () => {
    const body = formatTrainStatus({
      updatedAt: '2026-12-15T18:00:00.000Z',
      next: 'Review the library preview.',
      lastHandoff: 'Preview opened the library without moment reactions.',
      slices: [
        { pr: 516, state: 'waiting', title: 'Library', note: 'Open /reactions and confirm moment reactions are absent.', path: '/reactions' },
        { pr: 400, state: 'on-train', title: 'Already merged', note: 'Confirmed.' },
        { pr: 516, state: 'in-progress', title: 'Duplicate', note: 'Ignored.' },
        { pr: 12, state: 'later', note: 'Ignored.' },
      ],
    });
    const overview = buildWorkOverview({
      train: pull({ number: 520, title: 'Ship Sunday', head: 'deploy-2026-12-21', body }),
      slices: [
        pull({ number: 517, title: 'Remixes', head: 'account-my-remixes', base: 'reactions-only-library' }),
        pull({ number: 516, title: 'Library', head: 'reactions-only-library', base: 'deploy-2026-12-21' }),
      ],
      now: NOW,
    });

    expect(overview.train.ship_label).toBe('21 December 2026');
    expect(overview.train.timing).toBe('6 days left.');
    expect(overview.train.preview_url).toBe('https://deploy-2026-12-21--pure-reactions.netlify.app');
    expect(overview.waiting.map((item) => item.number)).toEqual([516]);
    expect(overview.waiting[0].note).toContain('/reactions');
    expect(overview.waiting[0].preview_url).toBe('https://reactions-only-library--pure-reactions.netlify.app/reactions');
    expect(overview.in_progress.map((item) => item.number)).toEqual([517]);
    expect(overview.in_progress[0].preview_url).toBe('https://account-my-remixes--pure-reactions.netlify.app');
    expect(overview.in_progress[0].base).toBe('reactions-only-library');
    expect(overview.train.on_train.map((item) => item.number)).toEqual([400]);
    expect(overview.train.conflicts).toBe(false);
    expect(overview.waiting[0].conflicts).toBe(false);
    expect(overview.next).toBe('Review the library preview.');
    expect(parseTrainStatus('<!-- train-status {')).toBeNull();
  });

  it('opens a slice on its branch deploy, including one page', () => {
    const body = formatTrainStatus({
      updatedAt: '2026-12-15T18:00:00.000Z',
      next: 'Confirm the overview.',
      lastHandoff: 'Preview links use the branch deploy.',
      slices: [
        { pr: 521, state: 'waiting', title: 'Overview', note: 'Open the week.', path: '/admin' },
        { pr: 518, state: 'in-progress', title: 'Dependency', note: '', path: 'https://evil.example/phish' },
      ],
    });
    const overview = buildWorkOverview({
      train: pull({ number: 520, title: 'Ship Sunday', head: 'deploy-2026-12-21', body }),
      slices: [
        pull({ number: 521, title: 'Overview', head: 'admin-work-overview', base: 'deploy-2026-12-21' }),
        pull({ number: 518, title: 'Dependency', head: 'dependabot/example', base: 'deploy-2026-12-21' }),
      ],
      now: NOW,
    });
    expect(overview.waiting[0].preview_url).toBe('https://admin-work-overview--pure-reactions.netlify.app/admin');
    expect(overview.in_progress[0].preview_url).toBe('');
    expect(overview.train.preview_url).toBe('https://deploy-2026-12-21--pure-reactions.netlify.app');
  });

  it('shows a conflict only when GitHub says the pull request is dirty', () => {
    const overview = buildWorkOverview({
      train: { ...pull({ number: 520, title: 'Ship Sunday', head: 'deploy-2026-12-21' }), conflicts: false },
      slices: [
        { ...pull({ number: 516, title: 'Library', head: 'reactions-only-library', base: 'deploy-2026-12-21' }), conflicts: true },
        { ...pull({ number: 517, title: 'Remixes', head: 'account-my-remixes', base: 'reactions-only-library' }), conflicts: false },
      ],
      now: NOW,
    });
    expect(overview.train.conflicts).toBe(false);
    expect(overview.in_progress.find((item) => item.number === 516).conflicts).toBe(true);
    expect(overview.in_progress.find((item) => item.number === 517).conflicts).toBe(false);
  });

  it('strips both html comment endings from a note', () => {
    const body = formatTrainStatus({
      updatedAt: '2026-12-15T18:00:00.000Z',
      next: 'Keep this --!> sentence --> intact',
      lastHandoff: 'Plain handoff',
      slices: [
        { pr: 516, state: 'waiting', title: 'Library --!>', note: 'Open --!> the page --> today' },
      ],
    });
    const parsed = parseTrainStatus(body);
    expect(parsed.next).toBe('Keep this sentence intact');
    expect(parsed.slices[0].title).toBe('Library');
    expect(parsed.slices[0].note).toBe('Open the page today');
    expect(body.includes('--!>')).toBe(false);
    expect(body.endsWith('-->')).toBe(true);
    expect(body.slice(0, -3).includes('-->')).toBe(false);
  });

  it('rejects a repository or site slug that is not a single safe name', () => {
    expect(resolveWorkRepository('')).toBe('animyrch/pure-reactions');
    expect(resolveWorkRepository('owner/repo')).toBe('owner/repo');
    expect(resolveWorkRepository('https://github.com/owner/repo')).toBe('');
    expect(resolvePreviewSite('')).toBe('pure-reactions');
    expect(resolvePreviewSite('Pure Reactions')).toBe('');
  });
});

describe('GET /api/admin/work', () => {
  beforeEach(() => {
    clearWorkOverviewCache();
    privateEnv.values = {
      STATS_API_TOKEN: TOKEN,
      STATS_EXCLUDED_UIDS: '',
      STATS_ADMIN_UIDS: '',
      WORK_GITHUB_TOKEN: '',
      WORK_GITHUB_REPOSITORY: '',
      WORK_PREVIEW_SITE: '',
    };
    adminState.adminAuth = { verifyIdToken: vi.fn() };
    adminState.adminDb = null;
    initializeFirebaseAdmin.mockClear();
  });

  afterEach(() => {
    privateEnv.values = {};
    adminState.adminAuth = null;
    adminState.adminDb = null;
    vi.unstubAllGlobals();
  });

  it('returns the train without an admin token', async () => {
    const response = await GET({
      request: new Request('https://purereactions.com/api/admin/work'),
      fetch: vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.train).toBeNull();
    expect(initializeFirebaseAdmin).not.toHaveBeenCalled();
  });

  it('returns the Sunday train without the GitHub response body', async () => {
    const pulls = [
      {
        number: 520,
        title: 'Ship Sunday 21 December 2026',
        html_url: 'https://github.com/animyrch/pure-reactions/pull/520',
        body: formatTrainStatus({
          updatedAt: '2026-12-15T18:00:00.000Z',
          next: 'Review the library preview.',
          lastHandoff: 'Train opened.',
          slices: [],
        }),
        head: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions' } },
        base: { ref: 'prod', repo: { full_name: 'animyrch/pure-reactions' } },
      },
      {
        number: 516,
        title: 'Open pure reactions without moment reactions.',
        html_url: 'https://github.com/animyrch/pure-reactions/pull/516',
        body: 'secret upstream detail',
        head: { ref: 'reactions-only-library', repo: { full_name: 'animyrch/pure-reactions' } },
        base: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions' } },
      },
      {
        number: 517,
        title: 'Open remixes from Account.',
        html_url: 'https://github.com/animyrch/pure-reactions/pull/517',
        body: '',
        head: { ref: 'account-my-remixes', repo: { full_name: 'animyrch/pure-reactions' } },
        base: { ref: 'reactions-only-library', repo: { full_name: 'animyrch/pure-reactions' } },
      },
    ];
    let libraryLooks = 0;
    const fetchImpl = vi.fn(async (url) => {
      const address = String(url);
      if (address.endsWith('/pulls/516')) {
        libraryLooks += 1;
        return new Response(JSON.stringify({
          number: 516,
          mergeable_state: libraryLooks === 1 ? null : 'dirty',
          body: 'secret conflict detail',
        }), { status: 200 });
      }
      if (address.endsWith('/pulls/517')) {
        return new Response(JSON.stringify({ number: 517, mergeable_state: 'blocked' }), { status: 200 });
      }
      if (address.endsWith('/pulls/520')) {
        return new Response('secret train detail', { status: 502 });
      }
      return new Response(JSON.stringify(pulls), { status: 200 });
    });

    const response = await GET({
      request: new Request('https://purereactions.com/api/admin/work'),
      fetch: fetchImpl,
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.train.number).toBe(520);
    expect(body.train.branch).toBe('deploy-2026-12-21');
    expect(body.train.preview_url).toBe('https://deploy-2026-12-21--pure-reactions.netlify.app');
    expect(body.in_progress.map((item) => item.preview_url)).toEqual([
      'https://reactions-only-library--pure-reactions.netlify.app',
      'https://account-my-remixes--pure-reactions.netlify.app',
    ]);
    expect(body.in_progress.find((item) => item.number === 516).conflicts).toBe(true);
    expect(body.in_progress.find((item) => item.number === 517).conflicts).toBe(false);
    expect(body.train.conflicts).toBe(false);
    expect(libraryLooks).toBe(2);
    expect(JSON.stringify(body)).not.toContain('secret upstream detail');
    expect(JSON.stringify(body)).not.toContain('secret conflict detail');
    expect(JSON.stringify(body)).not.toContain('secret train detail');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('reuses a recent public overview instead of calling GitHub again', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([]), { status: 200 }));
    const request = new Request('https://purereactions.com/api/admin/work');
    const first = await GET({ request, fetch: fetchImpl });
    const second = await GET({ request, fetch: fetchImpl });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not return a private repository overview', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([
      {
        number: 520,
        title: 'Private Sunday train',
        html_url: 'https://github.com/animyrch/pure-reactions/pull/520',
        body: 'private handoff',
        head: { ref: 'deploy-2026-12-21', repo: { full_name: 'animyrch/pure-reactions', private: true } },
        base: { ref: 'prod', repo: { full_name: 'animyrch/pure-reactions', private: true } },
      },
    ]), { status: 200 }));
    const response = await GET({
      request: new Request('https://purereactions.com/api/admin/work'),
      fetch: fetchImpl,
    });
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body).toEqual({ error: 'Could not read the release train.' });
    expect(JSON.stringify(body)).not.toContain('Private Sunday train');
    expect(JSON.stringify(body)).not.toContain('private handoff');
  });

  it('returns a calm error when GitHub cannot be read', async () => {
    const response = await GET({
      request: new Request('https://purereactions.com/api/admin/work'),
      fetch: vi.fn(async () => new Response('upstream exploded', { status: 502 })),
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'Could not read the release train.' });
  });
});
