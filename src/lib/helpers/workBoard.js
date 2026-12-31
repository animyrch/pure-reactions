const TRAIN_BRANCH_PATTERN = /^deploy-(\d{4}-\d{2}-\d{2})$/;
const STATUS_START = '<!-- train-status';
const SLICE_STATES = new Set(['waiting', 'in-progress', 'on-train']);
const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SITE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const BRANCH_HOST_PATTERN = SITE_PATTERN;
const PREVIEW_PATH_PATTERN = /^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/;
const DEFAULT_REPOSITORY = 'animyrch/pure-reactions';
const DEFAULT_SITE = 'pure-reactions';
const DEFAULT_NEXT_WITH_TRAIN = 'Confirm a slice that is waiting, or say which ticket to slice next.';
const DEFAULT_NEXT_WITHOUT_TRAIN = 'Cut this Sunday’s branch from prod and open the train pull request.';
const DEFAULT_HANDOFF = 'No handoff has been written on the train pull request yet.';

// HTML comments end at "-->" and also at "--!>". Both have to be removed
// before a note is written into the train-status comment.
const HTML_COMMENT_END = /--!?>/g;

function cap(value, limit) {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(HTML_COMMENT_END, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= limit) return cleaned;
  return cleaned.slice(0, limit).trim();
}

export function parseShipDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function daysUntilShip(shipDate, now) {
  const ship = parseShipDate(shipDate);
  if (!ship || !(now instanceof Date) || Number.isNaN(now.getTime())) return null;
  const shipTime = Date.parse(`${ship}T00:00:00.000Z`);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((shipTime - today) / 86400000);
}

export function formatShipDate(shipDate) {
  const ship = parseShipDate(shipDate);
  if (!ship) return '';
  const [year, month, day] = ship.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function timingLabel(daysLeft) {
  if (!Number.isInteger(daysLeft)) return '';
  if (daysLeft < 0) return 'The ship date has passed.';
  if (daysLeft === 0) return 'Ships today.';
  if (daysLeft === 1) return '1 day left.';
  return `${daysLeft} days left.`;
}

export function resolveWorkRepository(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return DEFAULT_REPOSITORY;
  return REPOSITORY_PATTERN.test(trimmed) ? trimmed : '';
}

export function resolvePreviewSite(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return DEFAULT_SITE;
  return SITE_PATTERN.test(trimmed) ? trimmed : '';
}

export function previewPath(value) {
  if (typeof value !== 'string') return '';
  const path = value.trim();
  if (!path || path === '/' || path.length > 200 || path.includes('..')) return '';
  return PREVIEW_PATH_PATTERN.test(path) ? path : '';
}

export function branchHost(value) {
  const ref = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BRANCH_HOST_PATTERN.test(ref) ? ref : '';
}

export function branchPreviewUrl(branch, site = DEFAULT_SITE, path = '') {
  const slug = resolvePreviewSite(site);
  const ref = branchHost(branch);
  if (!slug || !ref) return '';
  // Netlify puts the branch and the site in one DNS label: branch--site.
  // A label longer than 63 characters cannot resolve, so the link stays hidden.
  const label = `${ref}--${slug}`;
  if (label.length > 63) return '';
  return `https://${label}.netlify.app${previewPath(path)}`;
}

function githubPullUrl(repository, number) {
  if (!resolveWorkRepository(repository) || repository !== resolveWorkRepository(repository)) return '';
  if (!Number.isInteger(number) || number < 1) return '';
  return `https://github.com/${repository}/pull/${number}`;
}

export function parseTrainStatus(body) {
  if (typeof body !== 'string') return null;
  const start = body.indexOf(STATUS_START);
  if (start < 0) return null;
  const end = body.indexOf('-->', start);
  if (end < 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(body.slice(start + STATUS_START.length, end).trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const slices = [];
  const seen = new Set();
  if (Array.isArray(parsed.slices)) {
    for (const entry of parsed.slices) {
      const pr = Number(entry?.pr);
      if (!Number.isInteger(pr) || pr < 1 || seen.has(pr) || !SLICE_STATES.has(entry?.state)) continue;
      seen.add(pr);
      slices.push({
        pr,
        state: entry.state,
        title: cap(entry.title, 200),
        note: cap(entry.note, 500),
        path: previewPath(entry.path),
        branch: branchHost(entry.branch),
      });
      if (slices.length >= 30) break;
    }
  }
  return {
    updatedAt: cap(parsed.updatedAt, 40),
    next: cap(parsed.next, 500),
    lastHandoff: cap(parsed.lastHandoff, 500),
    slices,
  };
}

export function formatTrainStatus(status) {
  const json = JSON.stringify({
    updatedAt: status?.updatedAt || '',
    next: status?.next || '',
    lastHandoff: status?.lastHandoff || '',
    slices: Array.isArray(status?.slices) ? status.slices : [],
  }).replace(HTML_COMMENT_END, '');
  const parsed = parseTrainStatus(`${STATUS_START}\n${json}\n-->`)
    || { updatedAt: '', next: '', lastHandoff: '', slices: [] };
  return `${STATUS_START}\n${JSON.stringify(parsed, null, 2)}\n-->`;
}

function repositoryFullName(repo) {
  if (!repo || typeof repo !== 'object') return '';
  const name = typeof repo.full_name === 'string' ? repo.full_name.trim() : '';
  return REPOSITORY_PATTERN.test(name) ? name : '';
}

export function normalizePullRequest(pull) {
  const number = Number(pull?.number);
  const head = typeof pull?.head?.ref === 'string' ? pull.head.ref : typeof pull?.head === 'string' ? pull.head : '';
  const base = typeof pull?.base?.ref === 'string' ? pull.base.ref : typeof pull?.base === 'string' ? pull.base : '';
  const rawUrl = typeof pull?.html_url === 'string' ? pull.html_url : '';
  return {
    number: Number.isInteger(number) && number > 0 ? number : 0,
    title: cap(pull?.title, 200),
    url: rawUrl.startsWith('https://github.com/') ? rawUrl : '',
    body: typeof pull?.body === 'string' ? pull.body : '',
    head: cap(head, 200),
    base: cap(base, 200),
    headRepo: repositoryFullName(pull?.head?.repo),
    baseRepo: repositoryFullName(pull?.base?.repo),
    basePrivate: pull?.base?.repo?.private === true,
    conflicts: pull?.mergeable_state === 'dirty' || pull?.conflicts === true,
  };
}

function branchKey(repository, ref) {
  if (!ref) return '';
  return repository ? `${repository}:${ref}` : ref;
}

function previewHead(pull) {
  if (!pull?.head) return '';
  if (pull.headRepo && pull.baseRepo && pull.headRepo !== pull.baseRepo) return '';
  return pull.head;
}

export function selectStackPullRequests(pulls, trainBranch, repository = '') {
  if (!trainBranch) return [];
  const repo = typeof repository === 'string' ? repository : '';
  const keyFor = (branchRepo, ref) => {
    if (!ref) return '';
    if (branchRepo) return branchKey(branchRepo, ref);
    return repo ? '' : ref;
  };
  const trainKey = repo ? branchKey(repo, trainBranch) : trainBranch;
  const included = [];
  const heads = new Set([trainKey]);
  const remaining = (pulls || []).filter((pull) => pull?.number && keyFor(pull.headRepo, pull.head) !== trainKey);
  let grew = true;
  while (grew) {
    grew = false;
    for (let index = 0; index < remaining.length; index += 1) {
      const pull = remaining[index];
      const baseKey = keyFor(pull.baseRepo, pull.base);
      const headKey = keyFor(pull.headRepo, pull.head);
      if (!baseKey || !headKey || !heads.has(baseKey) || heads.has(headKey)) continue;
      included.push(pull);
      heads.add(headKey);
      remaining.splice(index, 1);
      index -= 1;
      grew = true;
    }
  }
  return included;
}

export function selectTrainPullRequest(pulls, repository = '') {
  const repo = typeof repository === 'string' ? repository : '';
  const trains = [];
  for (const pull of pulls || []) {
    if (pull?.base !== 'prod') continue;
    if (repo && (pull.headRepo !== repo || pull.baseRepo !== repo)) continue;
    const match = TRAIN_BRANCH_PATTERN.exec(pull?.head || '');
    const ship = match ? parseShipDate(match[1]) : null;
    if (!ship || !pull?.number) continue;
    trains.push({ pull, ship });
  }
  trains.sort((left, right) => {
    if (left.ship !== right.ship) return left.ship < right.ship ? 1 : -1;
    return right.pull.number - left.pull.number;
  });
  return trains[0]?.pull || null;
}

function sliceRow(slice, mark, site) {
  return {
    number: slice.number,
    title: slice.title || mark?.title || `Pull request #${slice.number}`,
    url: slice.url,
    preview_url: branchPreviewUrl(previewHead(slice), site, mark?.path),
    base: slice.base || '',
    note: mark?.note || '',
    conflicts: slice.conflicts === true,
  };
}

export function buildWorkOverview({
  train = null,
  slices = [],
  now = new Date(),
  site = DEFAULT_SITE,
  repository = DEFAULT_REPOSITORY,
} = {}) {
  const previewSite = resolvePreviewSite(site) || DEFAULT_SITE;
  const repo = resolveWorkRepository(repository) || DEFAULT_REPOSITORY;
  const status = parseTrainStatus(train?.body) || { updatedAt: '', next: '', lastHandoff: '', slices: [] };
  const marks = new Map(status.slices.map((slice) => [slice.pr, slice]));
  const openNumbers = new Set();
  const waiting = [];
  const inProgress = [];
  const ordered = [...slices].filter((slice) => slice?.number).sort((left, right) => left.number - right.number);

  for (const slice of ordered) {
    openNumbers.add(slice.number);
    const mark = marks.get(slice.number);
    const row = sliceRow(slice, mark, previewSite);
    if (mark?.state === 'waiting') waiting.push(row);
    else inProgress.push(row);
  }

  for (const mark of status.slices) {
    if (mark.state !== 'waiting' || openNumbers.has(mark.pr)) continue;
    waiting.push({
      number: mark.pr,
      title: mark.title || `Pull request #${mark.pr}`,
      url: githubPullUrl(repo, mark.pr),
      preview_url: branchPreviewUrl(mark.branch, previewSite, mark.path),
      base: '',
      note: mark.note,
      conflicts: false,
    });
  }

  const onTrain = status.slices
    .filter((mark) => mark.state === 'on-train' && !openNumbers.has(mark.pr))
    .map((mark) => ({
      number: mark.pr,
      title: mark.title || `Pull request #${mark.pr}`,
      url: githubPullUrl(repo, mark.pr),
      note: mark.note,
    }));

  const ship = parseShipDate((TRAIN_BRANCH_PATTERN.exec(train?.head || '') || [])[1] || '');
  const daysLeft = ship ? daysUntilShip(ship, now) : null;
  const trainView = train?.number && train.head
    ? {
      branch: train.head,
      ship_date: ship || '',
      ship_label: ship ? formatShipDate(ship) : train.head,
      days_left: daysLeft,
      timing: timingLabel(daysLeft),
      number: train.number,
      title: train.title || train.head,
      url: train.url || githubPullUrl(repo, train.number),
      preview_url: branchPreviewUrl(previewHead(train), previewSite),
      on_train: onTrain,
      conflicts: train.conflicts === true,
    }
    : null;

  return {
    train: trainView,
    waiting,
    in_progress: inProgress,
    next: status.next || (trainView ? DEFAULT_NEXT_WITH_TRAIN : DEFAULT_NEXT_WITHOUT_TRAIN),
    last_handoff: status.lastHandoff || DEFAULT_HANDOFF,
  };
}
