import { describe, expect, it } from 'vitest';
import { deleteOwnedContent } from '#lib/server/deleteOwnedContent.js';

const collections = {
	reactions: 'reactions',
	playlists: 'playlists',
	queues: 'queues',
	moments: 'moments',
	userData: 'userData'
};

function createMemoryDb() {
	const docs = new Map();
	let commits = 0;
	let stagedChange = null;

	const refFor = (collectionName, id) => {
		const path = `${collectionName}/${id}`;
		return {
			path,
			id,
			async get() {
				if (!docs.has(path)) {
					return { exists: false, id, data: () => undefined };
				}
				return { exists: true, id, data: () => structuredClone(docs.get(path)) };
			},
			async update(patch) {
				if (!docs.has(path)) {
					throw new Error(`No document to update: ${path}`);
				}
				docs.set(path, { ...docs.get(path), ...structuredClone(patch) });
			}
		};
	};

	const queryFor = (collectionName, filters) => ({
		where(field, _op, value) {
			return queryFor(collectionName, [...filters, [field, value]]);
		},
		async get() {
			const prefix = `${collectionName}/`;
			const found = [];
			for (const [path, data] of docs) {
				if (!path.startsWith(prefix)) continue;
				const id = path.slice(prefix.length);
				if (id.includes('/')) continue;
				if (!filters.every(([field, value]) => data[field] === value)) continue;
				found.push({
					id,
					ref: refFor(collectionName, id),
					data: () => structuredClone(data)
				});
			}
			return { docs: found, size: found.length, empty: found.length === 0 };
		},
		fingerprint() {
			const prefix = `${collectionName}/`;
			const found = [];
			for (const [path, data] of docs) {
				if (!path.startsWith(prefix)) continue;
				const id = path.slice(prefix.length);
				if (id.includes('/')) continue;
				if (!filters.every(([field, value]) => data[field] === value)) continue;
				found.push([path, data]);
			}
			found.sort((left, right) => (left[0] < right[0] ? -1 : 1));
			return JSON.stringify(found);
		}
	});

	return {
		get commits() {
			return commits;
		},
		collection(name) {
			return {
				doc: (id) => refFor(name, id),
				where: (field, _op, value) => queryFor(name, [[field, value]])
			};
		},
		batch() {
			const ops = [];
			return {
				delete(ref) {
					ops.push({ type: 'delete', ref });
				},
				update(ref, patch) {
					ops.push({ type: 'update', ref, patch });
				},
				async commit() {
					commits += 1;
					for (const op of ops) {
						if (op.type === 'delete') {
							docs.delete(op.ref.path);
						} else {
							docs.set(op.ref.path, { ...docs.get(op.ref.path), ...structuredClone(op.patch) });
						}
					}
				}
			};
		},
		seed(collectionName, id, data) {
			docs.set(`${collectionName}/${id}`, structuredClone(data));
		},
		read(collectionName, id) {
			return docs.get(`${collectionName}/${id}`);
		},
		stageChange(change) {
			stagedChange = change;
		},
		async runTransaction(run) {
			for (let attempt = 0; attempt < 5; attempt += 1) {
				const reads = new Map();
				const queries = [];
				const writes = [];
				const transaction = {
					async get(target) {
						if (typeof target.fingerprint === 'function') {
							const snapshot = await target.get();
							queries.push({ target, fingerprint: target.fingerprint() });
							for (const reactionDoc of snapshot.docs) {
								reads.set(reactionDoc.ref.path, JSON.stringify(docs.get(reactionDoc.ref.path) ?? null));
							}
							return snapshot;
						}
						const snapshot = await target.get();
						reads.set(target.path, JSON.stringify(docs.get(target.path) ?? null));
						return snapshot;
					},
					delete(ref) {
						writes.push({ type: 'delete', ref });
					},
					update(ref, patch) {
						writes.push({ type: 'update', ref, patch });
					}
				};
				const result = await run(transaction);
				if (stagedChange) {
					const change = stagedChange;
					stagedChange = null;
					change();
				}
				let stale = false;
				for (const [path, snapshot] of reads) {
					if (JSON.stringify(docs.get(path) ?? null) !== snapshot) stale = true;
				}
				for (const query of queries) {
					if (query.target.fingerprint() !== query.fingerprint) stale = true;
				}
				if (stale) continue;
				commits += 1;
				for (const op of writes) {
					if (op.type === 'delete') docs.delete(op.ref.path);
					else docs.set(op.ref.path, { ...docs.get(op.ref.path), ...structuredClone(op.patch) });
				}
				return result;
			}
			throw new Error('Too much contention');
		}
	};
}

const ownerId = 'owner-1';
const otherId = 'owner-2';

describe('deleteOwnedContent', () => {
	it('rejects a missing reaction and someone else\'s reaction', async () => {
		const db = createMemoryDb();
		db.seed('reactions', 'theirs', { reactorId: otherId, playlistId: '' });

		const missing = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'reaction',
			id: 'missing',
			collections
		});
		expect(missing).toMatchObject({ ok: false, status: 404 });

		const forbidden = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'reaction',
			id: 'theirs',
			collections
		});
		expect(forbidden).toMatchObject({ ok: false, status: 403 });
		expect(db.read('reactions', 'theirs')?.reactorId).toBe(otherId);
	});

	it('deletes an owned reaction, clears it from the owner playlist, queue, and bookmarks, and recounts the moment', async () => {
		const db = createMemoryDb();
		db.seed('reactions', 'mine', {
			reactorId: ownerId,
			playlistId: 'my-playlist',
			isMomentReaction: true,
			isPublished: true,
			momentId: 'moment-1'
		});
		db.seed('reactions', 'still-there', {
			reactorId: ownerId,
			playlistId: '',
			isMomentReaction: true,
			isPublished: true,
			momentId: 'moment-1'
		});
		db.seed('playlists', 'my-playlist', {
			userId: ownerId,
			reactionBinomeIds: ['mine', 'still-there']
		});
		db.seed('playlists', 'their-playlist', {
			userId: otherId,
			reactionBinomeIds: ['mine']
		});
		db.seed('queues', 'my-queue', {
			ownerId,
			items: [
				{ type: 'reaction', id: 'mine' },
				{ type: 'reaction', id: 'still-there' }
			]
		});
		db.seed('queues', 'their-queue', {
			ownerId: otherId,
			items: [{ type: 'reaction', id: 'mine' }]
		});
		db.seed('moments', 'moment-1', { creatorId: otherId, reactionCount: 9 });
		db.seed('userData', ownerId, { bookmarks: ['mine', 'still-there'] });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'reaction',
			id: 'mine',
			collections
		});

		expect(result.ok).toBe(true);
		expect(db.read('reactions', 'mine')).toBeUndefined();
		expect(db.read('reactions', 'still-there')?.reactorId).toBe(ownerId);
		expect(db.read('playlists', 'my-playlist').reactionBinomeIds).toEqual(['', 'still-there']);
		expect(db.read('playlists', 'their-playlist').reactionBinomeIds).toEqual(['mine']);
		expect(db.read('queues', 'my-queue').items).toEqual([{ type: 'reaction', id: 'still-there' }]);
		expect(db.read('queues', 'their-queue').items).toEqual([{ type: 'reaction', id: 'mine' }]);
		expect(db.read('moments', 'moment-1').reactionCount).toBe(1);
		expect(db.read('userData', ownerId).bookmarks).toEqual(['still-there']);
	});

	it('deletes a playlist and the owner reactions in it', async () => {
		const db = createMemoryDb();
		const deletedIds = [];
		db.seed('playlists', 'my-playlist', {
			userId: ownerId,
			reactionBinomeIds: ['in-list', '']
		});
		db.seed('reactions', 'in-list', {
			reactorId: ownerId,
			playlistId: 'my-playlist',
			isMomentReaction: true,
			isPublished: true,
			momentId: 'moment-1'
		});
		db.seed('reactions', 'linked-only', {
			reactorId: ownerId,
			playlistId: 'my-playlist'
		});
		db.seed('reactions', 'not-mine', {
			reactorId: otherId,
			playlistId: 'my-playlist'
		});
		db.seed('reactions', 'standalone', { reactorId: ownerId, playlistId: '' });
		db.seed('moments', 'moment-1', { reactionCount: 4 });
		db.seed('queues', 'my-queue', {
			ownerId,
			items: [
				{ type: 'playlist', id: 'my-playlist' },
				{ type: 'reaction', id: 'standalone' }
			]
		});
		db.seed('userData', ownerId, { bookmarks: ['my-playlist', 'in-list', 'standalone'] });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'playlist',
			id: 'my-playlist',
			collections,
			batchLimit: 1,
			onDeleted: async (ids) => {
				deletedIds.push(...ids);
			}
		});

		expect(result.ok).toBe(true);
		expect(db.commits).toBeGreaterThan(1);
		expect(db.read('playlists', 'my-playlist')).toBeUndefined();
		expect(db.read('reactions', 'in-list')).toBeUndefined();
		expect(db.read('reactions', 'linked-only')).toBeUndefined();
		expect(db.read('reactions', 'not-mine')?.reactorId).toBe(otherId);
		expect(db.read('reactions', 'standalone')?.reactorId).toBe(ownerId);
		expect(db.read('moments', 'moment-1').reactionCount).toBe(0);
		expect(db.read('queues', 'my-queue').items).toEqual([{ type: 'reaction', id: 'standalone' }]);
		expect(db.read('userData', ownerId).bookmarks).toEqual(['standalone']);
		expect(deletedIds.sort()).toEqual(['in-list', 'linked-only']);
	});

	it('deletes an owned queue and leaves its reactions and other queues', async () => {
		const db = createMemoryDb();
		db.seed('queues', 'my-queue', {
			ownerId,
			title: 'Late night',
			items: [
				{ type: 'reaction', id: 'kept-reaction' },
				{ type: 'playlist', id: 'kept-playlist' }
			]
		});
		db.seed('queues', 'other-queue', {
			ownerId,
			title: 'Keep me',
			items: [{ type: 'reaction', id: 'kept-reaction' }]
		});
		db.seed('queues', 'their-queue', {
			ownerId: otherId,
			title: 'Theirs',
			items: [{ type: 'reaction', id: 'kept-reaction' }]
		});
		db.seed('reactions', 'kept-reaction', { reactorId: ownerId, playlistId: '' });
		db.seed('userData', ownerId, { bookmarks: ['kept-reaction'] });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'queue',
			id: 'my-queue',
			collections
		});

		expect(result.ok).toBe(true);
		expect(result.deletedReactionIds).toEqual([]);
		expect(db.read('queues', 'my-queue')).toBeUndefined();
		expect(db.read('queues', 'other-queue')?.title).toBe('Keep me');
		expect(db.read('queues', 'their-queue')?.ownerId).toBe(otherId);
		expect(db.read('reactions', 'kept-reaction')?.reactorId).toBe(ownerId);
		expect(db.read('userData', ownerId).bookmarks).toEqual(['kept-reaction']);
	});

	it('does not delete another user\'s queue', async () => {
		const db = createMemoryDb();
		db.seed('queues', 'their-queue', {
			ownerId: otherId,
			title: 'Theirs',
			items: [{ type: 'reaction', id: 'theirs' }]
		});

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'queue',
			id: 'their-queue',
			collections
		});

		expect(result).toMatchObject({ ok: false, status: 403 });
		expect(db.read('queues', 'their-queue')?.ownerId).toBe(otherId);
		expect(db.commits).toBe(0);
	});

	it('rejects a missing queue', async () => {
		const db = createMemoryDb();
		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'queue',
			id: 'missing',
			collections
		});
		expect(result).toMatchObject({ ok: false, status: 404 });
		expect(db.commits).toBe(0);
	});

	it('deletes an owned moment that has no moment reactions', async () => {
		const db = createMemoryDb();
		db.seed('moments', 'empty-moment', { creatorId: ownerId, title: 'Quiet', reactionCount: 4 });
		db.seed('reactions', 'plain', {
			reactorId: ownerId,
			momentId: 'empty-moment',
			isMomentReaction: false
		});
		db.seed('userData', ownerId, { bookmarks: ['plain'] });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'empty-moment',
			collections
		});

		expect(result).toMatchObject({ ok: true, deletedReactionIds: [], deletedMomentId: 'empty-moment' });
		expect(db.read('moments', 'empty-moment')).toBeUndefined();
		expect(db.read('reactions', 'plain')?.reactorId).toBe(ownerId);
		expect(db.read('userData', ownerId).bookmarks).toEqual(['plain']);
	});

	it('deletes an owned moment and the owner drafts left on it', async () => {
		const db = createMemoryDb();
		db.seed('moments', 'quiet-moment', { creatorId: ownerId, title: 'Quiet', reactionCount: 0 });
		db.seed('reactions', 'draft', {
			reactorId: ownerId,
			momentId: 'quiet-moment',
			isMomentReaction: true,
			isPublished: false
		});
		db.seed('queues', 'my-queue', {
			ownerId,
			items: [{ type: 'reaction', id: 'draft' }]
		});
		db.seed('userData', ownerId, { bookmarks: ['draft'] });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'quiet-moment',
			collections
		});

		expect(result).toMatchObject({
			ok: true,
			deletedReactionIds: ['draft'],
			deletedMomentId: 'quiet-moment'
		});
		expect(db.read('moments', 'quiet-moment')).toBeUndefined();
		expect(db.read('reactions', 'draft')).toBeUndefined();
		expect(db.read('queues', 'my-queue').items).toEqual([]);
		expect(db.read('userData', ownerId).bookmarks).toEqual([]);
	});

	it('keeps a moment that still has someone else\'s draft', async () => {
		const db = createMemoryDb();
		db.seed('moments', 'busy-moment', { creatorId: ownerId, reactionCount: 0 });
		db.seed('reactions', 'their-draft', {
			reactorId: otherId,
			momentId: 'busy-moment',
			isMomentReaction: true,
			isPublished: false
		});

		const someoneElse = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'busy-moment',
			collections
		});
		expect(someoneElse).toMatchObject({
			ok: false,
			status: 409,
			error: 'This moment still has reactions.'
		});
		expect(db.read('moments', 'busy-moment')?.creatorId).toBe(ownerId);
		expect(db.read('reactions', 'their-draft')?.reactorId).toBe(otherId);
		expect(db.commits).toBe(0);
	});

	it('keeps a moment that still has a published reaction', async () => {
		const db = createMemoryDb();
		db.seed('moments', 'live-moment', { creatorId: ownerId, reactionCount: 1 });
		db.seed('reactions', 'live', {
			reactorId: ownerId,
			momentId: 'live-moment',
			isMomentReaction: true,
			isPublished: true
		});

		const published = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'live-moment',
			collections
		});
		expect(published).toMatchObject({ ok: false, status: 409 });
		expect(db.read('moments', 'live-moment')?.creatorId).toBe(ownerId);
		expect(db.read('reactions', 'live')?.isPublished).toBe(true);
		expect(db.commits).toBe(0);
	});

	it('keeps a moment when a draft is published or a new reaction appears before the delete commits', async () => {
		const publishedDuringDelete = createMemoryDb();
		publishedDuringDelete.seed('moments', 'quiet-moment', { creatorId: ownerId, reactionCount: 0 });
		publishedDuringDelete.seed('reactions', 'draft', {
			reactorId: ownerId,
			momentId: 'quiet-moment',
			isMomentReaction: true,
			isPublished: false
		});
		publishedDuringDelete.stageChange(() => {
			publishedDuringDelete.seed('reactions', 'draft', {
				reactorId: ownerId,
				momentId: 'quiet-moment',
				isMomentReaction: true,
				isPublished: true
			});
		});

		const published = await deleteOwnedContent({
			adminDb: publishedDuringDelete,
			userId: ownerId,
			kind: 'moment',
			id: 'quiet-moment',
			collections
		});
		expect(published).toMatchObject({ ok: false, status: 409 });
		expect(publishedDuringDelete.read('moments', 'quiet-moment')?.creatorId).toBe(ownerId);
		expect(publishedDuringDelete.read('reactions', 'draft')?.isPublished).toBe(true);

		const addedDuringDelete = createMemoryDb();
		addedDuringDelete.seed('moments', 'quiet-moment', { creatorId: ownerId, reactionCount: 0 });
		addedDuringDelete.stageChange(() => {
			addedDuringDelete.seed('reactions', 'intruder', {
				reactorId: otherId,
				momentId: 'quiet-moment',
				isMomentReaction: true,
				isPublished: false
			});
		});
		const intruder = await deleteOwnedContent({
			adminDb: addedDuringDelete,
			userId: ownerId,
			kind: 'moment',
			id: 'quiet-moment',
			collections
		});
		expect(intruder).toMatchObject({ ok: false, status: 409 });
		expect(addedDuringDelete.read('moments', 'quiet-moment')?.creatorId).toBe(ownerId);
		expect(addedDuringDelete.read('reactions', 'intruder')?.reactorId).toBe(otherId);
	});

	it('does not delete another user\'s empty moment', async () => {
		const db = createMemoryDb();
		db.seed('moments', 'their-moment', { creatorId: otherId, reactionCount: 0 });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'their-moment',
			collections
		});

		expect(result).toMatchObject({ ok: false, status: 403 });
		expect(db.read('moments', 'their-moment')?.creatorId).toBe(otherId);
		expect(db.commits).toBe(0);
	});

	it('rejects a missing moment', async () => {
		const db = createMemoryDb();
		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'moment',
			id: 'missing-moment',
			collections
		});
		expect(result).toMatchObject({ ok: false, status: 404, error: 'Moment not found.' });
		expect(db.commits).toBe(0);
	});

	it('does not delete another user\'s playlist', async () => {
		const db = createMemoryDb();
		db.seed('playlists', 'their-playlist', {
			userId: otherId,
			reactionBinomeIds: ['theirs']
		});
		db.seed('reactions', 'theirs', { reactorId: otherId, playlistId: 'their-playlist' });

		const result = await deleteOwnedContent({
			adminDb: db,
			userId: ownerId,
			kind: 'playlist',
			id: 'their-playlist',
			collections
		});

		expect(result).toMatchObject({ ok: false, status: 403 });
		expect(db.read('playlists', 'their-playlist')?.userId).toBe(otherId);
		expect(db.read('reactions', 'theirs')?.reactorId).toBe(otherId);
		expect(db.commits).toBe(0);
	});
});
