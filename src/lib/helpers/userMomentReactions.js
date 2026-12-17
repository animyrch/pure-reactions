import { FILTERS, TYPE_FILTERS } from '#lib/constants/filters.js';
import { isMomentReactionData, isRemixReactionData } from '#lib/helpers/reactionListItem.js';

const createdAtMillis = (value) => {
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value && typeof value.seconds === 'number') return value.seconds * 1000;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    return 0;
};

export const matchesPublishedFilter = (data, filter = FILTERS.ALL) => {
    if (filter === FILTERS.PUBLISHED) return data?.isPublished === true;
    if (filter === FILTERS.UNPUBLISHED) return data?.isPublished !== true;
    return true;
};

/**
 * Moment reactions the signed-in user recorded.
 * A missing playlistId is normal. getUserReactions requires playlistId == "".
 */
export const selectUserMomentReactions = (reactions, filter = FILTERS.ALL) => {
    const seen = new Set();
    return (Array.isArray(reactions) ? reactions : [])
        .filter((reaction) => {
            if (!reaction?.id || seen.has(reaction.id)) return false;
            if (!isMomentReactionData(reaction.data)) return false;
            if (!matchesPublishedFilter(reaction.data, filter)) return false;
            seen.add(reaction.id);
            return true;
        })
        .sort((left, right) => {
            const byTime = createdAtMillis(right.data?.createdAt) - createdAtMillis(left.data?.createdAt);
            if (byTime !== 0) return byTime;
            return String(right.id).localeCompare(String(left.id));
        });
};

export const withoutMomentReactions = (reactions) =>
    (Array.isArray(reactions) ? reactions : []).filter((reaction) => !isMomentReactionData(reaction?.data));

/** Standalone reactions. Moment reactions and remixes have their own account lists. */
export const selectPureReactions = (reactions) =>
    withoutMomentReactions(reactions).filter((reaction) => !isRemixReactionData(reaction?.data));

/**
 * Remixes the signed-in user recorded as their own reaction.
 * A moment reaction stays on the moments list even when remix mode is on.
 */
export const selectRemixReactions = (reactions) =>
    withoutMomentReactions(reactions).filter((reaction) => isRemixReactionData(reaction?.data));

export const myReactionsLoads = (typeFilter = TYPE_FILTERS.ALL) => ({
    reactions:
        typeFilter === TYPE_FILTERS.ALL
        || typeFilter === TYPE_FILTERS.REACTIONS_ONLY
        || typeFilter === TYPE_FILTERS.REMIXES_ONLY,
    // Playlists stay on their own account view.
    // Remixes stay off See Your Pure Reactions. All still includes them.
    playlists: typeFilter === TYPE_FILTERS.PLAYLISTS_ONLY,
    momentReactions: typeFilter === TYPE_FILTERS.ALL || typeFilter === TYPE_FILTERS.MOMENTS_ONLY,
    createdMoments: typeFilter === TYPE_FILTERS.MOMENTS_ONLY
});
