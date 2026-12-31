<script>
  import { buildYouTubeThumbnailUrl } from '#lib/helpers/originalVideo.js';
  import { buildMomentPagePath } from '#lib/helpers/momentsFirestore.js';
  import { canOfferEmptyMomentDelete, displayedMomentReactionCount } from '#lib/helpers/moments.js';
  import { createEventDispatcher } from 'svelte';
  import { PlusOutline } from 'flowbite-svelte-icons';

  const dispatch = createEventDispatcher();

  // Helper to format seconds as mm:ss or hh:mm:ss
  function formatTime(seconds) {
    if (typeof seconds !== 'number' || isNaN(seconds)) return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    } else {
      return `${m}:${s.toString().padStart(2, '0')}`;
    }
  }

  export let moment = {};
  export let showAddReaction = false;
  export let addReactionLoading = false;
  export let onDelete = null;

  $: momentId = moment.objectID || moment.id;
  $: href = buildMomentPagePath(momentId);
  $: title = moment.title || 'Untitled moment';
  $: originalTitle = moment.originalVideoTitle || 'Original video';
  $: thumbnail =
    moment.originalVideoThumbnailUrl ||
    buildYouTubeThumbnailUrl(moment.originalVideoId) ||
    '';
  $: tags = Array.isArray(moment.tags) ? moment.tags.slice(0, 3) : [];
  $: reactionCount = displayedMomentReactionCount(moment);
  $: offerDelete = typeof onDelete === 'function' && canOfferEmptyMomentDelete(moment);

  $: anchorTime = typeof moment.momentTimeSeconds === 'number' ? formatTime(moment.momentTimeSeconds) : '';
</script>

<article class="group flex h-full flex-col overflow-hidden rounded-2xl border border-border-strong/40 bg-surface/80 shadow-surface transition duration-300 ease-cinematic hover:border-border-strong/70 hover:shadow-elevated">
  <a
    {href}
    class="relative block aspect-video overflow-hidden bg-background/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    aria-label={`Open moment: ${title}`}
  >
    {#if thumbnail}
      <img
        src={thumbnail}
        alt=""
        class="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
        loading="lazy"
        decoding="async"
      />
    {:else}
      <div class="flex h-full items-center justify-center text-sm text-text-muted">No preview</div>
    {/if}
    <div class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-4 py-3">
      <p class="text-xs uppercase tracking-wide text-white/70">Original</p>
      <p class="line-clamp-1 text-sm font-medium text-white">{originalTitle}</p>
      {#if anchorTime}
        <p class="mt-1 text-xs text-white/80" aria-label="Moment anchor time">
          <span class="font-semibold">Anchor:</span> {anchorTime}
        </p>
      {/if}
    </div>
  </a>

  <div class="flex flex-1 flex-col gap-3 p-4">
    <a {href} class="focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus rounded-xs">
      <h2 class="line-clamp-2 text-lg font-semibold text-text-primary group-hover:text-white">
        {title}
      </h2>
    </a>
    <p class="text-sm text-text-secondary">
      {reactionCount} {reactionCount === 1 ? 'reaction' : 'reactions'}
    </p>

    {#if tags.length}
      <ul class="flex flex-wrap gap-2" aria-label="Tags">
        {#each tags as tag}
          <li class="rounded-full bg-background/80 px-2.5 py-0.5 text-xs text-text-muted">{tag}</li>
        {/each}
      </ul>
    {/if}

    {#if offerDelete}
      <div class="mt-auto pt-2">
        <button
          type="button"
          class="rounded-full px-3 py-1.5 text-sm font-semibold text-red-400 hover:text-red-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
          aria-label={`Delete moment: ${title}`}
          on:click={() => onDelete(moment)}
        >
          Delete
        </button>
      </div>
    {/if}

    {#if showAddReaction}
      <div class="mt-auto pt-4">
        <button
          type="button"
          class="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent-primary/10 px-4 py-2.5 text-sm font-semibold text-accent-primary transition hover:bg-accent-primary/20 disabled:opacity-60"
          disabled={addReactionLoading}
          on:click|stopPropagation={(e) => {
            e.preventDefault();
            dispatch('addReaction');
          }}
        >
          <PlusOutline class="h-5 w-5" />
          {addReactionLoading ? 'Starting...' : 'Add Reaction to Moment'}
        </button>
      </div>
    {/if}
  </div>
</article>
