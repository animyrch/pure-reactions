import { describe, expect, it } from 'vitest';
import { FILTERS, TYPE_FILTERS } from '#lib/constants/filters.js';
import {
    myReactionsLoads,
    selectPureReactions,
    selectRemixReactions,
    selectUserMomentReactions,
    withoutMomentReactions
} from '#lib/helpers/userMomentReactions.js';

const reaction = (id, data) => ({ id, data });

describe('my moment reactions', () => {
    const owned = [
        reaction('full', {
            reactorId: 'owner',
            playlistId: '',
            isPublished: true,
            createdAt: { seconds: 30 }
        }),
        reaction('slice', {
            reactorId: 'owner',
            isMomentReaction: true,
            momentId: 'moment-1',
            isPublished: true,
            customReactionTitle: 'The scream',
            createdAt: { seconds: 20 }
        }),
        reaction('draft-slice', {
            reactorId: 'owner',
            isMomentReaction: true,
            momentId: 'moment-2',
            isPublished: false,
            createdAt: { seconds: 10 }
        }),
        reaction('flag-only', {
            reactorId: 'owner',
            playlistId: '',
            isMomentReaction: true,
            momentId: '   ',
            isPublished: true
        }),
        reaction('slice', {
            reactorId: 'owner',
            playlistId: '',
            isMomentReaction: true,
            momentId: 'moment-1',
            isPublished: true,
            createdAt: { seconds: 20 }
        })
    ];

    it('keeps moment reactions that have no playlist id', () => {
        expect(selectUserMomentReactions(owned).map((item) => item.id)).toEqual([
            'slice',
            'draft-slice'
        ]);
        expect(withoutMomentReactions(owned).map((item) => item.id)).toEqual(['full', 'flag-only']);
    });

    it('follows the published filter', () => {
        expect(selectUserMomentReactions(owned, FILTERS.PUBLISHED).map((item) => item.id)).toEqual(['slice']);
        expect(selectUserMomentReactions(owned, FILTERS.UNPUBLISHED).map((item) => item.id)).toEqual(['draft-slice']);
    });

    it('loads moments for the all and moments views, and playlists on their own view', () => {
        expect(myReactionsLoads(TYPE_FILTERS.ALL)).toMatchObject({
            reactions: true,
            playlists: false,
            momentReactions: true,
            createdMoments: false
        });
        expect(myReactionsLoads(TYPE_FILTERS.MOMENTS_ONLY)).toEqual({
            reactions: false,
            playlists: false,
            momentReactions: true,
            createdMoments: true
        });
        expect(myReactionsLoads(TYPE_FILTERS.PLAYLISTS_ONLY)).toEqual({
            reactions: false,
            playlists: true,
            momentReactions: false,
            createdMoments: false
        });
        expect(myReactionsLoads(TYPE_FILTERS.REACTIONS_ONLY).momentReactions).toBe(false);
        expect(myReactionsLoads(TYPE_FILTERS.REACTIONS_ONLY).playlists).toBe(false);
        expect(myReactionsLoads(TYPE_FILTERS.REMIXES_ONLY)).toEqual({
            reactions: true,
            playlists: false,
            momentReactions: false,
            createdMoments: false
        });
    });

    it('keeps remixes off the pure reaction list', () => {
        const items = [
            reaction('full', { playlistId: '', isPublished: true }),
            reaction('remix', { playlistId: '', remixMode: true, isPublished: true }),
            reaction('moment-remix', {
                isMomentReaction: true,
                momentId: 'moment-1',
                remixMode: true,
                isPublished: true
            })
        ];

        expect(selectPureReactions(items).map((item) => item.id)).toEqual(['full']);
        expect(selectRemixReactions(items).map((item) => item.id)).toEqual(['remix']);
        expect(selectUserMomentReactions(items).map((item) => item.id)).toEqual(['moment-remix']);
    });
});
