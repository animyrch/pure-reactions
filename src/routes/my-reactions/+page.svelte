<script>
	import { onDestroy } from 'svelte';
	import { getUserMomentReactions, getUserReactions, getUserPlaylists } from '#lib/helpers/firebase.js';
	import { getMomentsByCreator } from '#lib/helpers/momentsFirestore.js';
	import { deleteOwnedContent } from '#lib/helpers/deleteOwnedContent.js';
    import PageBackLink from '#lib/components/PageBackLink.svelte';
    import ReactionsList from '#lib/components/ReactionsList.svelte';
	import MomentDiscoveryCard from '#lib/components/Moments/MomentDiscoveryCard.svelte';
	import ReactionFilters from '#lib/components/Navigation/ReactionFilters.svelte';
	import { handlePrivateRoute } from '#lib/helpers/routing.js';
    import { isLoggedIn } from '#lib/stores/user.js';
	import { FILTERS, TYPE_FILTERS } from '#lib/constants/filters.js';
	import {
		myReactionsLoads,
		selectPureReactions,
		selectRemixReactions,
		selectUserMomentReactions,
		withoutMomentReactions
	} from '#lib/helpers/userMomentReactions.js';
	import { canOfferEmptyMomentDelete, momentDeleteConfirmText } from '#lib/helpers/moments.js';
	import { showToast } from '#lib/stores/toast.js';
	import { TOASTS } from '#lib/constants/toasts.js';
	import { pageStore } from "#lib/helpers/pageStore.js";
const page = pageStore();

	export let data;

	let destroyed = false;
	let loadTimeout;

	onDestroy(() => {
		destroyed = true;
		clearTimeout(loadTimeout);
	});

	let combinedItems = [];
	let playlistItems = [];
	let remixItems = [];
	let momentReactionItems = [];
	let createdMoments = [];
	let isLoading = false;
	let loadRequest = 0;
	let deleteDialog;
	let pendingDelete = null;
	let isDeleting = false;
	let deleteError = '';
	const deletedKeys = new Set();

	const itemKindName = (item) =>
		item?.type === 'playlist' ? 'playlist' : item?.type === 'moment' ? 'moment' : 'reaction';

	const itemKey = (item) => `${itemKindName(item)}:${item?.id || ''}`;

	const itemTitle = (item) => {
		const data = item?.data || {};
		const title =
			(typeof data.title === 'string' && data.title.trim()) ||
			(typeof data.customReactionTitle === 'string' && data.customReactionTitle.trim()) ||
			(typeof data.reactionVideoTitle === 'string' && data.reactionVideoTitle.trim()) ||
			(typeof data.originalVideoTitle === 'string' && data.originalVideoTitle.trim());
		if (title) return title;
		if (item?.type === 'playlist') return 'this playlist';
		if (item?.type === 'moment') return 'this moment';
		return 'this reaction';
	};

	$: pendingKind = itemKindName(pendingDelete);
	
	$: publishedFilter = $page.url.searchParams.get("published") || FILTERS.ALL;
	$: typeFilter = $page.url.searchParams.get("type") || TYPE_FILTERS.ALL;
	$: showingMoments = typeFilter === TYPE_FILTERS.MOMENTS_ONLY;
	$: showingPlaylists = typeFilter === TYPE_FILTERS.PLAYLISTS_ONLY;
	$: showingRemixes = typeFilter === TYPE_FILTERS.REMIXES_ONLY;

	const askDelete = (item) => {
		if (!item?.id || isDeleting) return;
		pendingDelete = item;
		deleteError = '';
		deleteDialog?.showModal();
	};

	const closeDeleteDialog = () => {
		pendingDelete = null;
		deleteError = '';
		isDeleting = false;
		if (deleteDialog?.open) deleteDialog.close();
	};

	const handleDialogCancel = (event) => {
		if (isDeleting) event.preventDefault();
	};

	const handleDialogClose = () => {
		if (isDeleting) return;
		pendingDelete = null;
		deleteError = '';
	};

	const confirmDelete = async () => {
		const target = pendingDelete;
		if (!target?.id || isDeleting) return;

		const kind = itemKindName(target);
		isDeleting = true;
		deleteError = '';
		try {
			await deleteOwnedContent({ kind, id: target.id });
			if (destroyed) return;
			const removedKey = itemKey(target);
			deletedKeys.add(removedKey);
			combinedItems = combinedItems.filter((item) => itemKey(item) !== removedKey);
			playlistItems = playlistItems.filter((item) => itemKey(item) !== removedKey);
			remixItems = remixItems.filter((item) => itemKey(item) !== removedKey);
			momentReactionItems = momentReactionItems.filter((item) => itemKey(item) !== removedKey);
			createdMoments = createdMoments.filter(
				(moment) => itemKey({ type: 'moment', id: moment.id }) !== removedKey
			);
			if (kind === 'moment') {
				const onDeletedMoment = (item) => item?.data?.momentId === target.id;
				momentReactionItems = momentReactionItems.filter((item) => !onDeletedMoment(item));
				combinedItems = combinedItems.filter((item) => !onDeletedMoment(item));
			}
			const deletedMessage =
				kind === 'playlist' ? 'Playlist deleted.' : kind === 'moment' ? 'Moment deleted.' : 'Reaction deleted.';
			showToast(deletedMessage, TOASTS.SUCCESS);
			closeDeleteDialog();
		} catch (error) {
			console.error('Failed to delete content', error);
			if (destroyed) return;
			deleteError = error?.message || 'Could not delete this.';
			showToast(deleteError, TOASTS.WARNING);
			isDeleting = false;
		}
	};

	const loadReactions = async () => {
		if (!$isLoggedIn) {
			return;
		}
		const request = ++loadRequest;
		const requestedType = typeFilter;
		const loads = myReactionsLoads(requestedType);
		isLoading = true;
		combinedItems = [];
		playlistItems = [];
		remixItems = [];
		momentReactionItems = [];
		createdMoments = [];
		clearTimeout(loadTimeout);
        loadTimeout = setTimeout(async () => {
				if (destroyed || request !== loadRequest) return;
				const [reactions, playlists, momentReactions, moments] = await Promise.all([
					loads.reactions ? getUserReactions(data.userId, publishedFilter) : Promise.resolve([]),
					loads.playlists ? getUserPlaylists(data.userId, publishedFilter) : Promise.resolve([]),
					loads.momentReactions ? getUserMomentReactions(data.userId, publishedFilter) : Promise.resolve([]),
					loads.createdMoments ? getMomentsByCreator(data.userId) : Promise.resolve([])
				]);
				if (destroyed || request !== loadRequest) return;

				// Transform playlists to match reaction structure
				// Filter out playlists without required data to prevent broken rendering
				const transformedPlaylists = playlists.filter((playlist) => playlist.firstReactionBinomeData).map((playlist) => ({
					id: playlist.id,
					type: 'playlist',
					data: {
						playlistId: playlist.id,
						reactionVideoId: playlist.firstReactionBinomeData.reactionVideoId,
						originalVideoId: playlist.firstReactionBinomeData.originalVideoId,
						reactionVideoTitle: playlist.firstReactionBinomeData.reactionVideoTitle,
						customReactionTitle: playlist.firstReactionBinomeData.customReactionTitle,
						reactionVideoAuthor: playlist.firstReactionBinomeData.reactionVideoAuthor,
						originalVideoTitle: playlist.firstReactionBinomeData.originalVideoTitle,
					}
				}));

				const visibleMomentReactions = selectUserMomentReactions(
					[...reactions, ...momentReactions],
					publishedFilter
				).filter((item) => !deletedKeys.has(itemKey(item)));
				const standaloneReactions = withoutMomentReactions(reactions).filter(
					(item) => !deletedKeys.has(itemKey(item))
				);
				const pureReactions = selectPureReactions(standaloneReactions);
				const remixReactions = selectRemixReactions(standaloneReactions);

				momentReactionItems = visibleMomentReactions;
				createdMoments = moments.filter(
					(moment) => !deletedKeys.has(itemKey({ type: 'moment', id: moment.id }))
				);
				playlistItems = transformedPlaylists.filter((item) => !deletedKeys.has(itemKey(item)));
				remixItems = remixReactions;
				const reactionCards = requestedType === TYPE_FILTERS.ALL
					? [...standaloneReactions, ...visibleMomentReactions]
					: pureReactions;
				combinedItems = reactionCards.filter((item) => !deletedKeys.has(itemKey(item)));
				isLoading = false;
        }, 100);
    }

	$: (loadReactions(), publishedFilter, typeFilter);
</script>

<PageBackLink path="/my-reactions" />

{#if $isLoggedIn}
	<div>
		<ReactionFilters />
		{#if showingMoments}
			<section class="mb-10" aria-labelledby="my-moment-reactions-heading">
				<h2 id="my-moment-reactions-heading" class="mb-4 px-4 text-xs uppercase tracking-[0.35em] text-text-muted">
					Moment reactions
				</h2>
				{#if isLoading}
					<ReactionsList reactions={[]} loading={true} heading="" />
				{:else if momentReactionItems.length}
					<ReactionsList reactions={momentReactionItems} heading="" onDelete={askDelete} />
				{:else}
					<p class="px-4 text-sm text-text-muted">No moment reactions yet.</p>
				{/if}
			</section>
			<section aria-labelledby="my-created-moments-heading">
				<h2 id="my-created-moments-heading" class="mb-4 px-4 text-xs uppercase tracking-[0.35em] text-text-muted">
					Moments you created
				</h2>
				{#if isLoading}
					<p class="px-4 text-sm text-text-muted">Loading...</p>
				{:else if createdMoments.length}
					<div class="grid grid-cols-1 gap-6 px-4 sm:grid-cols-2 lg:grid-cols-3">
						{#each createdMoments as moment (moment.id)}
							<MomentDiscoveryCard
								{moment}
								onDelete={canOfferEmptyMomentDelete(moment)
									? () =>
											askDelete({
												id: moment.id,
												type: 'moment',
												data: { title: moment.title }
											})
									: null}
							/>
						{/each}
					</div>
				{:else}
					<p class="px-4 text-sm text-text-muted">No moments yet.</p>
				{/if}
			</section>
		{:else if showingPlaylists}
			<section aria-labelledby="my-playlists-heading">
				<h2 id="my-playlists-heading" class="mb-4 px-4 text-xs uppercase tracking-[0.35em] text-text-muted">
					Playlists
				</h2>
				{#if isLoading}
					<ReactionsList reactions={[]} loading={true} heading="" />
				{:else if playlistItems.length}
					<ReactionsList reactions={playlistItems} heading="" onDelete={askDelete} />
				{:else}
					<p class="px-4 text-sm text-text-muted">No playlists yet.</p>
				{/if}
			</section>
		{:else if showingRemixes}
			<section aria-labelledby="my-remixes-heading">
				<h2 id="my-remixes-heading" class="mb-4 px-4 text-xs uppercase tracking-[0.35em] text-text-muted">
					Remixes
				</h2>
				{#if isLoading}
					<ReactionsList reactions={[]} loading={true} heading="" />
				{:else if remixItems.length}
					<ReactionsList reactions={remixItems} heading="" onDelete={askDelete} />
				{:else}
					<p class="px-4 text-sm text-text-muted">No remixes yet.</p>
				{/if}
			</section>
		{:else if isLoading}
			<ReactionsList reactions={[]} loading={true} />
		{:else}
			<ReactionsList reactions={combinedItems} onDelete={askDelete} />
		{/if}
	</div>

	<dialog
		bind:this={deleteDialog}
		class="w-[min(28rem,calc(100%-2rem))] rounded-2xl border border-white/10 bg-surface p-6 text-text-primary shadow-elevated backdrop:bg-black/60"
		aria-labelledby="delete-content-title"
		on:cancel={handleDialogCancel}
		on:close={handleDialogClose}
	>
		<h2 id="delete-content-title" class="text-lg font-semibold">
			{pendingKind === 'playlist'
				? 'Delete this playlist?'
				: pendingKind === 'moment'
					? 'Delete this moment?'
					: 'Delete this reaction?'}
		</h2>
		<p class="mt-3 text-sm text-text-muted">
			{#if pendingKind === 'playlist'}
				{itemTitle(pendingDelete)} and the reactions in it will be removed. This cannot be undone.
			{:else if pendingKind === 'moment'}
				{momentDeleteConfirmText(itemTitle(pendingDelete))}
			{:else}
				{itemTitle(pendingDelete)} will be removed. This cannot be undone.
			{/if}
		</p>
		{#if deleteError}
			<p class="mt-3 text-sm text-red-400">{deleteError}</p>
		{/if}
		<div class="mt-6 flex justify-end gap-3">
			<button
				type="button"
				class="rounded-full px-4 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
				on:click={closeDeleteDialog}
				disabled={isDeleting}
			>
				Cancel
			</button>
			<button
				type="button"
				class="rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60"
				on:click={confirmDelete}
				disabled={isDeleting}
			>
				{isDeleting ? 'Deleting…' : 'Delete'}
			</button>
		</div>
	</dialog>
{:else}{handlePrivateRoute()}{/if}
