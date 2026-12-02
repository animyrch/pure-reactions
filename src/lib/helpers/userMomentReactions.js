import { FILTERS, TYPE_FILTERS } from '#lib/constants/filters.js';
import { isMomentReactionData } from '#lib/helpers/reactionListItem.js';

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

export const myReactionsLoads = (typeFilter = TYPE_FILTERS.ALL) => ({
    reactions: typeFilter === TYPE_FILTERS.ALL || typeFilter === TYPE_FILTERS.REACTIONS_ONLY,
    // Playlists stay on their own account view. The All list is pure reactions.
    playlists: typeFilter === TYPE_FILTERS.PLAYLISTS_ONLY,
    momentReactions: typeFilter === TYPE_FILTERS.ALL || typeFilter === TYPE_FILTERS.MOMENTS_ONLY,
    createdMoments: typeFilter === TYPE_FILTERS.MOMENTS_ONLY
});
