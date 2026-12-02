import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  updateDoc,
  increment,
  serverTimestamp
} from 'firebase/firestore/lite';
import { db, auth } from '#lib/constants/firebase.js';
import { COLLECTION_MOMENTS, COLLECTION_REACTION_BINOMES } from '#lib/constants/firebase.js';
import { MOMENT_SORT_OPTIONS } from '#lib/constants/moments.js';
import { slugifyMomentTitle } from '#lib/helpers/moments.js';
import { isOwnedSourceReaction, sortMomentsByAnchor } from '#lib/helpers/momentFromReaction.js';

const createMomentsCollection = () => collection(db, COLLECTION_MOMENTS);
const createReactionsCollection = () => collection(db, COLLECTION_REACTION_BINOMES);

export const buildMomentPagePath = (momentId) => `/moments/${momentId}`;

export const buildMomentReactionPath = (momentId, reactionId) => {
  if (!momentId) {
    return '/moments';
  }
  if (!reactionId) {
    return buildMomentPagePath(momentId);
  }
  return `/moments/${momentId}/reaction/${reactionId}`;
};

export const resolveMomentRouteId = (moment) => moment?.slug?.trim?.() || moment?.id || '';

export const getMoment = async (momentId) => {
  if (!momentId || !db) {
    return null;
  }
  try {
    const snap = await getDoc(doc(createMomentsCollection(), momentId));
    if (!snap.exists()) {
      return null;
    }
    return { id: snap.id, ...snap.data() };
  } catch (error) {
    console.error('Error loading moment:', error);
    return null;
  }
};

export const getMomentsByPage = async ({
  lastDoc = null,
  limitBy = 12,
  sortBy = MOMENT_SORT_OPTIONS.NEWEST,
  tag = ''
} = {}) => {
  let moments = [];
  let lastVisible = null;

  if (!db) {
    return { moments, lastVisible };
  }

  try {
    const momentsCollection = createMomentsCollection();
    const constraints = [];

    const normalizedTag = typeof tag === 'string' ? tag.trim() : '';
    if (normalizedTag) {
      constraints.push(where('tags', 'array-contains', normalizedTag));
    }

    if (sortBy === MOMENT_SORT_OPTIONS.MOST_REACTIONS || sortBy === MOMENT_SORT_OPTIONS.TRENDING) {
      constraints.push(orderBy('reactionCount', 'desc'), orderBy('createdAt', 'desc'));
    } else {
      constraints.push(orderBy('createdAt', 'desc'));
    }

    let baseQuery = query(momentsCollection, ...constraints);
    if (lastDoc) {
      baseQuery = query(baseQuery, startAfter(lastDoc));
    }
    baseQuery = query(baseQuery, limit(limitBy));

    const snapshot = await getDocs(baseQuery);
    lastVisible = snapshot.docs[snapshot.docs.length - 1] ?? null;
    moments = snapshot.docs.map((entry) => {
      const data = entry.data();
      const reactionCount = Number(data.reactionCount);
      return {
        id: entry.id,
        objectID: entry.id,
        ...data,
        reactionCount: Number.isFinite(reactionCount) ? reactionCount : 0
      };
    });
  } catch (error) {
    console.error('Error loading moments page:', error);
  }

  return { moments, lastVisible };
};

const createdAtMillis = (value) => {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value && typeof value.seconds === 'number') return value.seconds * 1000;
  return 0;
};

export const listOwnedSourceReactions = async (userId) => {
  if (!userId || !db) return [];
  try {
    const snapshot = await getDocs(query(createReactionsCollection(), where('reactorId', '==', userId)));
    return snapshot.docs
      .map((entry) => ({ id: entry.id, data: entry.data() }))
      .filter((reaction) => isOwnedSourceReaction(reaction, userId))
      .sort((left, right) => createdAtMillis(right.data?.createdAt) - createdAtMillis(left.data?.createdAt));
  } catch (error) {
    console.error('Error loading reactions to create a moment:', error);
    throw error;
  }
};

export const getMomentsByCreator = async (userId) => {
  const creatorId = typeof userId === 'string' ? userId.trim() : '';
  if (!creatorId || !db) return [];
  try {
    const snapshot = await getDocs(query(createMomentsCollection(), where('creatorId', '==', creatorId)));
    return snapshot.docs
      .map((entry) => {
        const data = entry.data();
        const reactionCount = Number(data.reactionCount);
        return {
          id: entry.id,
          objectID: entry.id,
          ...data,
          reactionCount: Number.isFinite(reactionCount) ? reactionCount : 0
        };
      })
      .sort((left, right) => {
        const byTime = createdAtMillis(right.createdAt) - createdAtMillis(left.createdAt);
        if (byTime !== 0) return byTime;
        return String(right.id).localeCompare(String(left.id));
      });
  } catch (error) {
    console.error('Error loading moments created by user:', error);
    return [];
  }
};

export const getMomentsByOriginalVideoId = async (originalVideoId) => {
  const videoId = typeof originalVideoId === 'string' ? originalVideoId.trim() : '';
  if (!videoId || !db) return [];
  try {
    const snapshot = await getDocs(query(createMomentsCollection(), where('originalVideoId', '==', videoId)));
    return sortMomentsByAnchor(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
  } catch (error) {
    console.error('Error loading moments for an original video:', error);
    throw error;
  }
};

export const getPublishedMomentReactions = async (momentId) => {
  if (!momentId || !db) {
    return [];
  }

  try {
    const reactionsCollection = createReactionsCollection();
    const queryRef = query(
      reactionsCollection,
      where('momentId', '==', momentId),
      where('isMomentReaction', '==', true),
      where('isPublished', '==', true),
      orderBy('createdAt', 'desc')
    );
    const snapshot = await getDocs(queryRef);
    return snapshot.docs.map((entry) => ({
      id: entry.id,
      data: entry.data()
    }));
  } catch (error) {
    console.error('Error loading moment reactions:', error);
    return [];
  }
};

export const recountMomentReactionCount = async (momentId) => {
  if (!momentId || !db) {
    return null;
  }

  try {
    const reactionsCollection = createReactionsCollection();
    const queryRef = query(
      reactionsCollection,
      where('momentId', '==', momentId),
      where('isMomentReaction', '==', true),
      where('isPublished', '==', true)
    );

    const snapshot = await getDocs(queryRef);
    const nextReactionCount = snapshot.size;
    const momentRef = doc(createMomentsCollection(), momentId);

    await updateDoc(momentRef, {
      reactionCount: nextReactionCount,
      updatedAt: serverTimestamp()
    });

    return nextReactionCount;
  } catch (error) {
    console.error('Failed to recount moment reaction count:', error, { momentId });
    throw error;
  }
};

export const adjustMomentReactionCount = async (momentId, delta) => {
  const numericDelta = Number(delta);
  if (!momentId || !db || !Number.isFinite(numericDelta) || numericDelta === 0) {
    return;
  }

  try {
    const momentRef = doc(createMomentsCollection(), momentId);
    await updateDoc(momentRef, {
      reactionCount: increment(numericDelta),
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    console.error('Failed to adjust moment reaction count:', error, { momentId, numericDelta });
  }
};


export const incrementMomentReactionCount = async (momentId) => {
  return adjustMomentReactionCount(momentId, 1);
};

export const decrementMomentReactionCount = async (momentId) =>
  adjustMomentReactionCount(momentId, -1);

export const createMomentWithSlug = async (payload) => {
  const { createMomentDocument } = await import('#lib/helpers/firebase.js');
  const slug = slugifyMomentTitle(payload.title) || `moment-${Date.now()}`;
  const momentId = await createMomentDocument({ ...payload, slug, reactionCount: 0 });
  return { momentId, slug };
};

export const updateMomentDocument = async (momentId, fields = {}) => {
  if (!momentId || !db) {
    return;
  }

  const updates = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || key === 'reactionCount' || key === 'creatorId') {
      continue;
    }
    updates[key] = value;
  }
  if (!Object.keys(updates).length) {
    return;
  }

  await updateDoc(doc(createMomentsCollection(), momentId), {
    ...updates,
    updatedAt: serverTimestamp()
  });
};

export const startMomentReactionDraft = async ({
  momentId,
  momentOriginalTimeSeconds,
  originalVideoId,
  originalVideoPlatform,
  originalVideoTitle,
  originalVideoAuthor,
  originalVideoAuthorHandle,
  originalVideoAuthorUrl,
  originalVideoDescription,
  originalVideoThumbnailUrl,
  originalVideoThumbnailWidth,
  originalVideoThumbnailHeight,
  originalVideoProviderName,
  originalVideoProviderUrl,
  originalVideoUrl
}) => {
  const userId = auth?.currentUser?.uid;
  if (!userId) {
    throw new Error('Sign in to add a moment reaction.');
  }

  const { createMomentReactionDocument } = await import('#lib/helpers/firebase.js');
  return createMomentReactionDocument({
    momentId,
    momentOriginalTimeSeconds,
    originalVideoId,
    originalVideoPlatform,
    originalVideoTitle,
    originalVideoAuthor,
    originalVideoAuthorHandle,
    originalVideoAuthorUrl,
    originalVideoDescription,
    originalVideoThumbnailUrl,
    originalVideoThumbnailWidth,
    originalVideoThumbnailHeight,
    originalVideoProviderName,
    originalVideoProviderUrl,
    originalVideoUrl,
    userId,
    offsetStartTime: 0
  });
};
