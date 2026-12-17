<script>
  import { onMount } from 'svelte';
  import { onAuthStateChanged } from 'firebase/auth';
  import SEO from '#lib/components/SEO.svelte';
  import { auth } from '#lib/helpers/firebase.js';
  import { handlePrivateRoute, isLogoutRedirectInProgress } from '#lib/helpers/routing.js';

  let status = 'loading';
  let error = '';
  let board = null;
  let requestId = 0;
  let signedInUser = null;

  async function loadBoard() {
    const id = ++requestId;
    status = 'loading';
    error = '';
    try {
      const response = await fetch('/api/admin/work');
      if (id !== requestId) return;
      if (response.status === 401) {
        status = 'denied';
        board = null;
        return;
      }
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        status = 'error';
        error = body.error || 'Could not load the week.';
        return;
      }
      board = body;
      status = 'ready';
    } catch {
      if (id !== requestId) return;
      status = 'error';
      error = 'Could not load the week.';
    }
  }

  function refresh() {
    if (signedInUser) loadBoard();
  }

  onMount(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      signedInUser = user;
      if (!user) {
        if (!isLogoutRedirectInProgress()) handlePrivateRoute();
        return;
      }
      if (!user.emailVerified) {
        handlePrivateRoute();
        return;
      }
      loadBoard();
    });
    return unsubscribe;
  });
</script>

<SEO
  title="Work"
  description="Private overview of the weekly release train."
  robots="noindex, nofollow"
/>

<main class="mx-auto w-full max-w-3xl px-4 pb-16 pt-24">
  <header class="mb-8 flex items-end justify-between gap-4">
    <div>
      <p class="text-sm uppercase tracking-wide text-text-muted">Pure Reactions</p>
      <h1 class="mt-2 text-4xl font-semibold text-text-primary">Work</h1>
    </div>
    {#if status === 'ready' || status === 'error' || status === 'denied'}
      <button
        type="button"
        class="rounded-full px-4 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
        on:click={refresh}
      >
        Refresh
      </button>
    {/if}
  </header>

  {#if status === 'loading'}
    <p class="text-text-secondary" role="status">Loading the week.</p>
  {:else if status === 'denied'}
    <p class="text-text-secondary" role="status">This overview is limited to the site admin.</p>
  {:else if status === 'error'}
    <p class="text-danger" role="alert">{error}</p>
  {:else if board}
    <div class="space-y-6">
      <section class="rounded-md border border-border-subtle bg-surface p-5" aria-labelledby="train-heading">
        <h2 id="train-heading" class="text-xl font-semibold text-text-primary">Sunday train</h2>
        {#if board.train}
          <p class="mt-3 text-lg text-text-primary">{board.train.ship_label}</p>
          <p class="mt-1 text-sm text-text-secondary">{board.train.timing}</p>
          <p class="mt-3 text-sm text-text-muted">{board.train.branch}</p>
          {#if board.train.conflicts}
            <p class="mt-3 text-sm text-danger" role="status">This pull request has conflicts.</p>
          {/if}
          <div class="mt-4 flex flex-wrap gap-4 text-sm">
            <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={board.train.url}>Train pull request {board.train.number}</a>
            <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={board.train.preview_url}>Train preview</a>
          </div>
          {#if board.train.on_train.length}
            <h3 class="mt-6 text-sm font-semibold uppercase tracking-wide text-text-muted">On the train</h3>
            <ul class="mt-3 space-y-3">
              {#each board.train.on_train as item (item.number)}
                <li>
                  <a class="text-text-primary underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={item.url}>{item.title}</a>
                  {#if item.note}
                    <p class="mt-1 text-sm text-text-secondary">{item.note}</p>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        {:else}
          <p class="mt-3 text-text-secondary">No Sunday train is open.</p>
        {/if}
      </section>

      <section class="rounded-md border border-border-subtle bg-surface p-5" aria-labelledby="waiting-heading">
        <h2 id="waiting-heading" class="text-xl font-semibold text-text-primary">Waiting on you</h2>
        {#if board.waiting.length}
          <ul class="mt-4 space-y-5">
            {#each board.waiting as item (item.number)}
              <li>
                <p class="text-text-primary">{item.title}</p>
                {#if item.conflicts}
                  <p class="mt-2 text-sm text-danger" role="status">This pull request has conflicts.</p>
                {/if}
                <div class="mt-2 flex flex-wrap gap-4 text-sm">
                  <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={item.url}>Pull request {item.number}</a>
                  {#if item.preview_url}
                    <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={item.preview_url}>Preview</a>
                  {/if}
                </div>
                {#if item.base}
                  <p class="mt-2 text-sm text-text-muted">Based on {item.base}</p>
                {/if}
                {#if item.note}
                  <p class="mt-2 text-sm text-text-secondary">{item.note}</p>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="mt-3 text-text-secondary">Nothing is waiting on you.</p>
        {/if}
      </section>

      <section class="rounded-md border border-border-subtle bg-surface p-5" aria-labelledby="progress-heading">
        <h2 id="progress-heading" class="text-xl font-semibold text-text-primary">In progress</h2>
        {#if board.in_progress.length}
          <ul class="mt-4 space-y-5">
            {#each board.in_progress as item (item.number)}
              <li>
                <p class="text-text-primary">{item.title}</p>
                {#if item.conflicts}
                  <p class="mt-2 text-sm text-danger" role="status">This pull request has conflicts.</p>
                {/if}
                <div class="mt-2 flex flex-wrap gap-4 text-sm">
                  <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={item.url}>Pull request {item.number}</a>
                  {#if item.preview_url}
                    <a class="text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus" href={item.preview_url}>Preview</a>
                  {/if}
                </div>
                {#if item.base}
                  <p class="mt-2 text-sm text-text-muted">Based on {item.base}</p>
                {/if}
                {#if item.note}
                  <p class="mt-2 text-sm text-text-secondary">{item.note}</p>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="mt-3 text-text-secondary">Nothing is in progress.</p>
        {/if}
      </section>

      <section class="rounded-md border border-border-subtle bg-surface p-5" aria-labelledby="next-heading">
        <h2 id="next-heading" class="text-xl font-semibold text-text-primary">Next</h2>
        <p class="mt-3 text-text-primary">{board.next}</p>
        <h3 class="mt-6 text-sm font-semibold uppercase tracking-wide text-text-muted">Last handoff</h3>
        <p class="mt-3 text-sm text-text-secondary">{board.last_handoff}</p>
      </section>
    </div>
  {/if}
</main>
