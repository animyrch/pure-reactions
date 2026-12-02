<script>
  import { browser } from '$app/env';
  import { getReaction } from '#lib/helpers/firebase.js';
  import { fullReactionPath, shouldShowFullReactionLink } from '#lib/helpers/momentFromReaction.js';

  export let sourceReactionId = '';

  let href = '';
  let requestSerial = 0;

  const load = async (id) => {
    const serial = ++requestSerial;
    const trimmed = typeof id === 'string' ? id.trim() : '';
    href = '';
    if (!browser || !trimmed) return;
    const reaction = await getReaction(trimmed);
    if (serial !== requestSerial) return;
    href = shouldShowFullReactionLink(reaction) ? fullReactionPath(reaction.id) : '';
  };

  $: if (browser) load(sourceReactionId);
</script>

{#if href}
  <a href={href} class="full-reaction-action">Full reaction</a>
{/if}

<style>
  .full-reaction-action {
    height: 2.2rem;
    padding: 0 0.9rem;
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    background: rgba(26, 31, 41, 0.78);
    color: #f5f7fa;
    font-size: 0.8rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    text-decoration: none;
    white-space: nowrap;
    box-shadow: 0 8px 18px rgba(5, 8, 12, 0.32);
    transition: transform 200ms ease, background-color 200ms ease;
  }

  .full-reaction-action:hover,
  .full-reaction-action:focus-visible {
    transform: translateY(-1px);
    background: rgba(45, 52, 66, 0.9);
  }

  .full-reaction-action:focus-visible {
    outline: 2px solid #5cb2ff;
    outline-offset: 2px;
  }
</style>
