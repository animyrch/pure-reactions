import {
    collection,
    doc,
    addDoc,
    updateDoc,
    setDoc,
    getDoc,
    getDocs,
    query,
    where,
    serverTimestamp,
    deleteField,
    orderBy,
    or,
    limit,
    startAfter,
    writeBatch,
    increment
} from "firebase/firestore/lite";
import {
    getAuth,
    signOut,
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile,
    updatePassword,
    sendEmailVerification,
    reauthenticateWithCredential,
    EmailAuthProvider,
    verifyBeforeUpdateEmail
} from "firebase/auth";
import { ensureAgeConfirmed } from '#lib/helpers/ageConfirmation.js';
import {
    beginPublishNameCheck,
    endPublishNameCheck,
    ensurePublicDisplayName
} from '#lib/stores/publicDisplayNamePrompt.js';
import {
    COLLECTION_REACTION_BINOMES,
    COLLECTION_USER_DATA,
    COLLECTION_PLAYLISTS,
    COLLECTION_QUEUES,
    COLLECTION_MOMENTS,
    COLLECTION_YOUTUBE_CHANNEL_CLAIMS,
    COLLECTION_YOUTUBE_CHANNEL_VERIFICATIONS,
    app, db, auth, database
} from "#lib/constants/firebase.js";
export { app, db, auth, database };
import { momentAttachmentMomentId, momentGuardCollectionName } from '#lib/helpers/momentAttachment.js';
import { showToast } from '#lib/stores/toast.js';
import { sendAccountVerificationEmail as deliverVerificationEmail } from '#lib/helpers/verificationEmail.js';
import { SORTINGS } from '#lib/constants/sortings.js';
import { FILTERS } from '#lib/constants/filters.js';
import { selectUserMomentReactions } from '#lib/helpers/userMomentReactions.js';
import {
    assignReactionToSequenceIndex,
    createPlaylistDocumentPayload,
    getPlaylistSequenceItems,
} from '#lib/helpers/reactionSequence.js';
import { generateOriginalVideoSlug, safeCreatorProfileHref } from '#lib/helpers/originalVideo.js';
import { canonicalTikTokStorageFields, normalizeOriginalVideoPlatform } from '#lib/helpers/platform.js';
import { normalizeTwitchChannel } from '#lib/helpers/twitchChannel.js';
import { assertMomentReady } from '#lib/helpers/moments.js';
import { affectsWatchDuration } from '#lib/helpers/watchDuration.js';
import {
    syncPlaylistWatchDuration,
    syncReactionWatchDuration,
    watchDurationPatchChanged,
} from '#lib/helpers/watchDurationSync.js';

const createCollection = (db, params, caller) => {
    return collection(db, params);
};

const commitMomentReactionCreate = async (reactionsCollection, dataToAdd, momentId) => {
    const documentRef = doc(reactionsCollection);
    const batch = writeBatch(db);
    batch.set(documentRef, dataToAdd);
    const guardCollection = momentGuardCollectionName(COLLECTION_MOMENTS);
    const guardId = typeof momentId === 'string' ? momentId.trim() : '';
    if (guardCollection && guardId && !guardId.includes('/')) {
        batch.set(doc(db, guardCollection, guardId), { revision: increment(1) }, { merge: true });
    }
    await batch.commit();
    return documentRef;
};

const applyTikTokLinkSafety = (dataToAdd, {
    platform,
    videoId,
    authorHandle,
    authorUrl,
    originalVideoUrl,
}) => {
    if (normalizeOriginalVideoPlatform(platform) !== 'tiktok') {
        return;
    }

    const safe = canonicalTikTokStorageFields({
        videoId,
        authorHandle,
        authorUrl,
        originalVideoUrl,
    });

    if (safe.originalVideoAuthorHandle) {
        dataToAdd.originalVideoAuthorHandle = safe.originalVideoAuthorHandle;
    } else {
        delete dataToAdd.originalVideoAuthorHandle;
    }
    if (safe.originalVideoAuthorUrl) {
        dataToAdd.originalVideoAuthorUrl = safe.originalVideoAuthorUrl;
    } else {
        delete dataToAdd.originalVideoAuthorUrl;
    }
    if (safe.originalVideoUrl) {
        dataToAdd.originalVideoUrl = safe.originalVideoUrl;
    } else {
        delete dataToAdd.originalVideoUrl;
    }
};

const shouldRequestReactionEnrichment = (data) => {
    if (!data || typeof data !== 'object') {
        return false;
    }

    return [
        data.originalVideoId,
        data.reactionVideoId,
        data.youtubeId,
        data?.youtube?.id,
        data?.originalYoutube?.id
    ].some((value) => typeof value === 'string' && value.trim());
};

const hasOwnField = (obj, field) => Object.prototype.hasOwnProperty.call(obj, field);

const normalizeMomentId = (value) => {
    if (typeof value !== 'string') {
        return '';
    }

    const trimmed = value.trim();
    return trimmed || '';
};

const shouldEvaluateMomentReactionCountSync = (dataToUpdate) => {
    if (!dataToUpdate || typeof dataToUpdate !== 'object') {
        return false;
    }

    return ['isPublished', 'isMomentReaction', 'momentId'].some((field) => hasOwnField(dataToUpdate, field));
};

const createClientWatchDurationIo = () => {
    const reactionCache = new Map();
    const playlistCache = new Map();
    const reactionsCollection = () =>
        createCollection(db, COLLECTION_REACTION_BINOMES, 'watchDuration');
    const playlistsCollection = () =>
        createCollection(db, COLLECTION_PLAYLISTS, 'watchDuration');

    return {
        async getReaction(id) {
            if (reactionCache.has(id)) return reactionCache.get(id);
            const snap = await getDoc(doc(reactionsCollection(), id));
            const value = snap.exists() ? { id, data: snap.data() } : null;
            reactionCache.set(id, value);
            return value;
        },

        async getReactions(ids) {
            const missing = ids.filter((id) => id && !reactionCache.has(id));
            for (let index = 0; index < missing.length; index += 10) {
                const batchIds = missing.slice(index, index + 10);
                if (!batchIds.length) continue;
                const snap = await getDocs(
                    query(reactionsCollection(), where('__name__', 'in', batchIds))
                );
                const found = new Set();
                snap.docs.forEach((docSnap) => {
                    found.add(docSnap.id);
                    reactionCache.set(docSnap.id, { id: docSnap.id, data: docSnap.data() });
                });
                batchIds.forEach((id) => {
                    if (!found.has(id)) reactionCache.set(id, null);
                });
            }
            return ids.map((id) => reactionCache.get(id)).filter(Boolean);
        },

        async updateReaction(id, patch, current) {
            if (!watchDurationPatchChanged(current, patch)) return;
            await updateDoc(doc(reactionsCollection(), id), patch);
            reactionCache.set(id, { id, data: { ...(current || {}), ...patch } });
        },

        async getPlaylist(id) {
            if (playlistCache.has(id)) return playlistCache.get(id);
            const snap = await getDoc(doc(playlistsCollection(), id));
            const value = snap.exists() ? { id, data: snap.data() } : null;
            playlistCache.set(id, value);
            return value;
        },

        async updatePlaylist(id, patch, current) {
            if (!watchDurationPatchChanged(current, patch)) return;
            await updateDoc(doc(playlistsCollection(), id), patch);
            playlistCache.set(id, { id, data: { ...(current || {}), ...patch } });
        },
    };
};

export const requestReactionEnrichment = async (
    reactionId,
    { force = false, forceReaction = false, forceOriginal = false } = {}
) => {
    if (!reactionId || typeof fetch !== 'function') {
        return false;
    }

    const user = auth?.currentUser;
    if (!user) {
        return false;
    }

    try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/reactions/enrich', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({
                reactionId,
                force: force === true,
                forceReaction: forceReaction === true,
                forceOriginal: forceOriginal === true
            })
        });

        if (response.status === 401 || response.status === 403) {
            return false;
        }

        if (!response.ok) {
            const details = await response.text().catch(() => '');
            console.error('Reaction enrichment request failed', {
                reactionId,
                status: response.status,
                details
            });
            return false;
        }

        return true;
    } catch (error) {
        console.error('Failed to request reaction enrichment', error);
        return false;
    }
};

export const firestoreDeleteField = () => deleteField();

export const slugifyQueueName = (value) =>
    (value || '')
        .toString()
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);

export const createReactionDocument = async ({
    originalVideoId,
    userId,
    originalVideoAuthor,
    originalVideoAuthorHandle,
    originalVideoAuthorUrl,
    originalVideoTitle,
    originalVideoDescription,
    originalVideoThumbnailUrl,
    originalVideoThumbnailWidth,
    originalVideoThumbnailHeight,
    originalVideoProviderName,
    originalVideoProviderUrl,
    originalVideoUrl,
    offsetStartTime,
    originalVideoPlatform
}) => {
    try {
        const reactorDisplayName = auth?.currentUser?.displayName?.trim?.() || '';
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'createReactionDocument');

        // Generate the original video slug for canonical URLs
        const originalVideoSlug = generateOriginalVideoSlug(originalVideoTitle, originalVideoAuthor);

        const dataToAdd = {
            originalVideoId,
            originalVideoAuthor,
            originalVideoTitle,
            originalVideoPlatform: originalVideoPlatform || 'youtube',
            originalVideoSlug,
            reactionConfigs: {},
            playbackRateConfigs: {},
            reactorId: userId,
            reactorDisplayName,
            offsetStartTime,
            fullscreenPrimaryVideo: "original",
            fullscreenOverlayWidthPercent: 35,
            fullscreenOverlayCorner: "top-right",
            createdAt: serverTimestamp()
        };

        if (typeof originalVideoAuthorHandle === 'string' && originalVideoAuthorHandle.trim()) {
            dataToAdd.originalVideoAuthorHandle = originalVideoAuthorHandle.trim();
        }
        const safeAuthorUrl = safeCreatorProfileHref(originalVideoAuthorUrl);
        if (safeAuthorUrl) {
            dataToAdd.originalVideoAuthorUrl = safeAuthorUrl;
        }
        if (typeof originalVideoDescription === 'string' && originalVideoDescription.trim()) {
            dataToAdd.originalVideoDescription = originalVideoDescription.trim();
        }
        if (typeof originalVideoThumbnailUrl === 'string' && originalVideoThumbnailUrl.trim()) {
            dataToAdd.originalVideoThumbnailUrl = originalVideoThumbnailUrl.trim();
        }
        if (typeof originalVideoThumbnailWidth === 'number' && Number.isFinite(originalVideoThumbnailWidth)) {
            dataToAdd.originalVideoThumbnailWidth = originalVideoThumbnailWidth;
        }
        if (typeof originalVideoThumbnailHeight === 'number' && Number.isFinite(originalVideoThumbnailHeight)) {
            dataToAdd.originalVideoThumbnailHeight = originalVideoThumbnailHeight;
        }
        if (typeof originalVideoProviderName === 'string' && originalVideoProviderName.trim()) {
            dataToAdd.originalVideoProviderName = originalVideoProviderName.trim();
        }
        if (typeof originalVideoProviderUrl === 'string' && originalVideoProviderUrl.trim()) {
            dataToAdd.originalVideoProviderUrl = originalVideoProviderUrl.trim();
        }
        if (typeof originalVideoUrl === 'string' && originalVideoUrl.trim()) {
            dataToAdd.originalVideoUrl = originalVideoUrl.trim();
        }
        applyTikTokLinkSafety(dataToAdd, {
            platform: originalVideoPlatform,
            videoId: originalVideoId,
            authorHandle: originalVideoAuthorHandle,
            authorUrl: originalVideoAuthorUrl,
            originalVideoUrl,
        });

        const documentRef = await addDoc(reactionsCollection, dataToAdd);
        window.currentReactionDocumentId = documentRef.id;
        requestReactionEnrichment(documentRef.id).catch((error) => {
            console.error('Failed to enqueue reaction enrichment', error);
        });
        return documentRef.id; // Return the document ID if needed
    } catch (error) {
        console.error("Error adding document:", error);
        throw error; // Ensure errors are properly propagated
    }
};

export const createMomentDocument = async ({
    title,
    slug,
    originalVideoId,
    originalVideoTitle,
    originalVideoPlatform = 'youtube',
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
    momentTimeSeconds,
    tags = [],
    creatorId,
    creatorDisplayName = ''
}) => {
    try {
        const tiktokLinks = normalizeOriginalVideoPlatform(originalVideoPlatform) === 'tiktok'
            ? canonicalTikTokStorageFields({
                videoId: originalVideoId,
                authorHandle: originalVideoAuthorHandle,
                authorUrl: originalVideoAuthorUrl,
                originalVideoUrl,
            })
            : null;
        const ready = assertMomentReady({
            title,
            originalVideoUrl: tiktokLinks ? tiktokLinks.originalVideoUrl : originalVideoUrl,
            momentTimeSeconds,
        });
        if (!ready.ok) {
            throw new Error(ready.error);
        }

        const momentsCollection = createCollection(db, COLLECTION_MOMENTS, 'createMomentDocument');

        // Generate the original video slug for canonical URLs
        const originalVideoSlug = generateOriginalVideoSlug(originalVideoTitle, originalVideoAuthor);

        const dataToAdd = {
            title: ready.value.title,
            slug: slug?.trim?.() || '',
            originalVideoTitle: originalVideoTitle?.trim?.() || '',
            originalVideoPlatform: originalVideoPlatform || 'youtube',
            originalVideoSlug,
            originalVideoUrl: tiktokLinks?.originalVideoUrl || ready.value.originalVideoUrl,
            momentTimeSeconds: ready.value.momentTimeSeconds,
            tags: Array.isArray(tags) ? tags : [],
            reactionCount: 0,
            creatorId,
            creatorDisplayName: creatorDisplayName?.trim?.() || '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        if (typeof originalVideoId === 'string' && originalVideoId.trim()) {
            dataToAdd.originalVideoId = originalVideoId.trim();
        }

        if (typeof originalVideoAuthor === 'string' && originalVideoAuthor.trim()) {
            dataToAdd.originalVideoAuthor = originalVideoAuthor.trim();
        }
        if (typeof originalVideoAuthorHandle === 'string' && originalVideoAuthorHandle.trim()) {
            dataToAdd.originalVideoAuthorHandle = originalVideoAuthorHandle.trim();
        }
        const safeAuthorUrl = safeCreatorProfileHref(originalVideoAuthorUrl);
        if (safeAuthorUrl) {
            dataToAdd.originalVideoAuthorUrl = safeAuthorUrl;
        }
        if (typeof originalVideoDescription === 'string' && originalVideoDescription.trim()) {
            dataToAdd.originalVideoDescription = originalVideoDescription.trim();
        }
        if (typeof originalVideoThumbnailUrl === 'string' && originalVideoThumbnailUrl.trim()) {
            dataToAdd.originalVideoThumbnailUrl = originalVideoThumbnailUrl.trim();
        }
        if (typeof originalVideoThumbnailWidth === 'number' && Number.isFinite(originalVideoThumbnailWidth)) {
            dataToAdd.originalVideoThumbnailWidth = originalVideoThumbnailWidth;
        }
        if (typeof originalVideoThumbnailHeight === 'number' && Number.isFinite(originalVideoThumbnailHeight)) {
            dataToAdd.originalVideoThumbnailHeight = originalVideoThumbnailHeight;
        }
        if (typeof originalVideoProviderName === 'string' && originalVideoProviderName.trim()) {
            dataToAdd.originalVideoProviderName = originalVideoProviderName.trim();
        }
        if (typeof originalVideoProviderUrl === 'string' && originalVideoProviderUrl.trim()) {
            dataToAdd.originalVideoProviderUrl = originalVideoProviderUrl.trim();
        }
        applyTikTokLinkSafety(dataToAdd, {
            platform: originalVideoPlatform,
            videoId: originalVideoId,
            authorHandle: originalVideoAuthorHandle,
            authorUrl: originalVideoAuthorUrl,
            originalVideoUrl,
        });

        const documentRef = await addDoc(momentsCollection, dataToAdd);
        return documentRef.id;
    } catch (error) {
        console.error('Error creating moment document:', error);
        throw error;
    }
};

export const createMomentReactionDocument = async ({
    momentId,
    momentOriginalTimeSeconds,
    originalVideoId,
    userId,
    originalVideoAuthor,
    originalVideoAuthorHandle,
    originalVideoAuthorUrl,
    originalVideoTitle,
    originalVideoDescription,
    originalVideoThumbnailUrl,
    originalVideoThumbnailWidth,
    originalVideoThumbnailHeight,
    originalVideoProviderName,
    originalVideoProviderUrl,
    originalVideoUrl,
    originalVideoPlatform,
    offsetStartTime = 0
}) => {
    try {
        const reactorDisplayName = auth?.currentUser?.displayName?.trim?.() || '';
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'createMomentReactionDocument');

        // Generate the original video slug for canonical URLs
        const originalVideoSlug = generateOriginalVideoSlug(originalVideoTitle, originalVideoAuthor);

        const dataToAdd = {
            originalVideoId,
            originalVideoAuthor,
            originalVideoTitle,
            originalVideoPlatform: originalVideoPlatform || 'youtube',
            originalVideoSlug,
            reactionConfigs: {},
            playbackRateConfigs: {},
            reactorId: userId,
            reactorDisplayName,
            offsetStartTime,
            fullscreenPrimaryVideo: 'original',
            fullscreenOverlayWidthPercent: 35,
            fullscreenOverlayCorner: 'top-right',
            isMomentReaction: true,
            momentId,
            momentOriginalTimeSeconds: Number(momentOriginalTimeSeconds),
            isPublished: false,
            createdAt: serverTimestamp()
        };

        if (typeof originalVideoAuthorHandle === 'string' && originalVideoAuthorHandle.trim()) {
            dataToAdd.originalVideoAuthorHandle = originalVideoAuthorHandle.trim();
        }
        const safeAuthorUrl = safeCreatorProfileHref(originalVideoAuthorUrl);
        if (safeAuthorUrl) {
            dataToAdd.originalVideoAuthorUrl = safeAuthorUrl;
        }
        if (typeof originalVideoDescription === 'string' && originalVideoDescription.trim()) {
            dataToAdd.originalVideoDescription = originalVideoDescription.trim();
        }
        if (typeof originalVideoThumbnailUrl === 'string' && originalVideoThumbnailUrl.trim()) {
            dataToAdd.originalVideoThumbnailUrl = originalVideoThumbnailUrl.trim();
        }
        if (typeof originalVideoThumbnailWidth === 'number' && Number.isFinite(originalVideoThumbnailWidth)) {
            dataToAdd.originalVideoThumbnailWidth = originalVideoThumbnailWidth;
        }
        if (typeof originalVideoThumbnailHeight === 'number' && Number.isFinite(originalVideoThumbnailHeight)) {
            dataToAdd.originalVideoThumbnailHeight = originalVideoThumbnailHeight;
        }
        if (typeof originalVideoProviderName === 'string' && originalVideoProviderName.trim()) {
            dataToAdd.originalVideoProviderName = originalVideoProviderName.trim();
        }
        if (typeof originalVideoProviderUrl === 'string' && originalVideoProviderUrl.trim()) {
            dataToAdd.originalVideoProviderUrl = originalVideoProviderUrl.trim();
        }
        if (typeof originalVideoUrl === 'string' && originalVideoUrl.trim()) {
            dataToAdd.originalVideoUrl = originalVideoUrl.trim();
        }
        applyTikTokLinkSafety(dataToAdd, {
            platform: originalVideoPlatform,
            videoId: originalVideoId,
            authorHandle: originalVideoAuthorHandle,
            authorUrl: originalVideoAuthorUrl,
            originalVideoUrl,
        });

        const documentRef = await commitMomentReactionCreate(reactionsCollection, dataToAdd, momentId);
        window.currentReactionDocumentId = documentRef.id;
        requestReactionEnrichment(documentRef.id).catch((error) => {
            console.error('Failed to enqueue reaction enrichment', error);
        });
        return documentRef.id;
    } catch (error) {
        console.error('Error creating moment reaction document:', error);
        throw error;
    }
};

const withoutUndefinedFields = (fields) => {
    const next = {};
    for (const [key, value] of Object.entries(fields || {})) {
        if (value !== undefined) next[key] = value;
    }
    return next;
};

/**
 * Publish a moment reaction sliced from a full reaction the caller owns.
 * Age confirmation and a public display name use the same gate as other publishes.
 * Returns null when that gate is declined. The full reaction is not modified.
 */
export const createPublishedMomentSlice = async (fields = {}) => {
    const user = auth?.currentUser;
    if (!user?.uid) {
        throw new Error('Sign in to create a moment.');
    }
    if (user.emailVerified !== true) {
        throw new Error('Verify your email before publishing a moment reaction.');
    }
    if (!fields.momentId) {
        throw new Error('Choose a moment before publishing this reaction.');
    }

    const nameCheck = beginPublishNameCheck();
    try {
        const allowed = await ensureAgeConfirmed(user.uid);
        if (!allowed) return null;
        const nameAllowed = await ensurePublicDisplayName(user, nameCheck);
        if (!nameAllowed) return null;
    } finally {
        endPublishNameCheck();
    }

    const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'createPublishedMomentSlice');
    const dataToAdd = withoutUndefinedFields({
        ...fields,
        reactorId: user.uid,
        reactorDisplayName: user.displayName?.trim?.() || fields.reactorDisplayName || '',
        isMomentReaction: true,
        isPublished: true,
        createdAt: serverTimestamp()
    });
    if (!dataToAdd.reactorDisplayName) {
        delete dataToAdd.reactorDisplayName;
    }

    applyTikTokLinkSafety(dataToAdd, {
        platform: dataToAdd.originalVideoPlatform,
        videoId: dataToAdd.originalVideoId,
        authorHandle: dataToAdd.originalVideoAuthorHandle,
        authorUrl: dataToAdd.originalVideoAuthorUrl,
        originalVideoUrl: dataToAdd.originalVideoUrl,
    });

    const documentRef = await commitMomentReactionCreate(reactionsCollection, dataToAdd, dataToAdd.momentId);
    if (typeof window !== 'undefined') {
        window.currentReactionDocumentId = documentRef.id;
    }

    try {
        const { recountMomentReactionCount } = await import('#lib/helpers/momentsFirestore.js');
        await recountMomentReactionCount(dataToAdd.momentId);
    } catch (error) {
        console.error('Failed to recount moment reactions after publishing a slice', error);
    }

    requestReactionEnrichment(documentRef.id).catch((error) => {
        console.error('Failed to enqueue reaction enrichment', error);
    });

    return documentRef.id;
};

export const createPlaylistDocument = async ({
    reactionDocumentId,
    originalVideoId,
    userId,
    playlistYoutubeId,
    sequenceItems,
}) => {
    try {
        const playlistsCollection = createCollection(db, COLLECTION_PLAYLISTS, 'createPlaylistDocument');
        const payload = createPlaylistDocumentPayload({
            reactionDocumentId,
            originalVideoId,
            userId,
            playlistYoutubeId,
            sequenceItems,
        });
        const dataToAdd = {
            ...payload,
            createdAt: serverTimestamp(),
        };

        const documentRef = await addDoc(playlistsCollection, dataToAdd);
        window.currentPlaylistDocumentId = documentRef.id;
        return documentRef.id; // Return the document ID if needed
    } catch (error) {
        console.error("Error adding document:", error);
        throw error; // Ensure errors are properly propagated
    }
};

// A missing queue and another user's unpublished queue both deny the read.
// Callers that are about to create a slug treat that denial as "nothing readable".
const readQueueSnapshot = async (queueRef) => {
    try {
        return await getDoc(queueRef);
    } catch (error) {
        if (error?.code === 'permission-denied') return null;
        throw error;
    }
};

export const createQueueDocument = async ({ slug, title, description, items, isPublished, userId }) => {
    const sanitizedSlug = slugifyQueueName(slug);
    if (!userId) {
        throw new Error('User must be logged in to create a queue.');
    }
    if (!sanitizedSlug) {
        throw new Error('Queue slug is required.');
    }

    const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'createQueueDocument');
    const queueRef = doc(queuesCollection, sanitizedSlug);

    try {
        const existingSnap = await readQueueSnapshot(queueRef);
        const existingOwner = existingSnap?.data?.()?.ownerId;

        if (existingSnap?.exists() && existingOwner && existingOwner !== userId) {
            throw new Error('You cannot overwrite a queue owned by another user.');
        }

        const payload = {
            slug: sanitizedSlug,
            title: title?.trim?.() || '',
            description: description?.trim?.() || '',
            items: Array.isArray(items) ? items : [],
            isPublished: !!isPublished,
            ownerId: userId,
            ownerName: (auth?.currentUser?.displayName || '').trim(),
            createdAt: existingSnap?.exists() ? existingSnap.data()?.createdAt ?? serverTimestamp() : serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        await setDoc(queueRef, payload, { merge: false });
        return sanitizedSlug;
    } catch (error) {
        console.error('Error creating queue document: ', error);
        throw error;
    }
};

export const updateQueueDocument = async ({ slug, title, description, isPublished, userId }) => {
    if (!userId) {
        throw new Error('User must be logged in to update a queue.');
    }
    if (!slug) {
        throw new Error('Queue slug is required.');
    }

    const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'updateQueueDocument');
    const queueRef = doc(queuesCollection, slug);

    try {
        const snap = await readQueueSnapshot(queueRef);
        if (!snap?.exists()) {
            throw new Error('Queue not found.');
        }

        const data = snap.data();
        if (data.ownerId !== userId) {
            throw new Error('You can only update your own queues.');
        }

        const updates = {
            updatedAt: serverTimestamp()
        };
        
        if (title !== undefined) updates.title = title.trim();
        if (description !== undefined) updates.description = description.trim();
        if (isPublished !== undefined) updates.isPublished = Boolean(isPublished);
        if (isPublished === true) {
            const allowed = await ensureAgeConfirmed(userId);
            if (!allowed) {
                return null;
            }
        }

        await updateDoc(queueRef, updates);
        return slug;
    } catch (error) {
        console.error('Error updating queue document: ', error);
        throw error;
    }
};

export const buildYoutubeChannelClaimDocumentId = (youtubeChannelId, userId) => {
    const safeChannelId = (youtubeChannelId || '').trim();
    const safeUserId = (userId || '').trim();
    if (!safeChannelId || !safeUserId) return '';
    return `${safeChannelId}__${safeUserId}`;
};

export const getYoutubeChannelClaim = async ({ youtubeChannelId, userId }) => {
    const claimId = buildYoutubeChannelClaimDocumentId(youtubeChannelId, userId);
    if (!claimId) {
        return null;
    }
    if (!COLLECTION_YOUTUBE_CHANNEL_CLAIMS) {
        console.error('Missing COLLECTION_YOUTUBE_CHANNEL_CLAIMS env var.');
        return null;
    }
    try {
        const claimsCollection = createCollection(db, COLLECTION_YOUTUBE_CHANNEL_CLAIMS, 'getYoutubeChannelClaim');
        const claimRef = doc(claimsCollection, claimId);
        const claimSnapshot = await getDoc(claimRef);
        if (claimSnapshot.exists()) {
            return { id: claimSnapshot.id, ...claimSnapshot.data() };
        }
        return null;
    } catch (error) {
        console.error('Error getting youtube channel claim: ', error);
        return null;
    }
};

export const getYoutubeChannelVerification = async ({ youtubeChannelId }) => {
    const verificationId = (youtubeChannelId || '').trim();
    if (!verificationId) {
        return null;
    }
    const resolvedCollection =
        COLLECTION_YOUTUBE_CHANNEL_VERIFICATIONS ||
        (COLLECTION_YOUTUBE_CHANNEL_CLAIMS
            ? COLLECTION_YOUTUBE_CHANNEL_CLAIMS.replace('youtubeChannelClaims', 'youtubeChannelVerifications')
            : '');
    if (!resolvedCollection) {
        console.error('Missing COLLECTION_YOUTUBE_CHANNEL_VERIFICATIONS env var.');
        return null;
    }
    try {
        const verificationsCollection = createCollection(
            db,
            resolvedCollection,
            'getYoutubeChannelVerification'
        );
        const verificationRef = doc(verificationsCollection, verificationId);
        const verificationSnapshot = await getDoc(verificationRef);
        if (verificationSnapshot.exists()) {
            return { id: verificationSnapshot.id, ...verificationSnapshot.data() };
        }
        return null;
    } catch (error) {
        console.error('Error getting youtube channel verification: ', error);
        return null;
    }
};

export const createYoutubeChannelClaim = async ({
    youtubeChannelId,
    userId,
    youtubeChannelUrl,
    verificationToken,
    verificationVideoUrl,
    expiresAt
}) => {
    const claimId = buildYoutubeChannelClaimDocumentId(youtubeChannelId, userId);
    if (!claimId) {
        throw new Error('Missing youtubeChannelId or userId for claim creation.');
    }
    if (!COLLECTION_YOUTUBE_CHANNEL_CLAIMS) {
        throw new Error('Missing COLLECTION_YOUTUBE_CHANNEL_CLAIMS env var.');
    }

    try {
        const claimsCollection = createCollection(db, COLLECTION_YOUTUBE_CHANNEL_CLAIMS, 'createYoutubeChannelClaim');
        const claimRef = doc(claimsCollection, claimId);
        const payload = {
            userId,
            youtubeChannelId,
            youtubeChannelUrl: youtubeChannelUrl || '',
            verificationToken,
            verificationVideoUrl,
            status: 'pending',
            createdAt: serverTimestamp(),
            expiresAt: expiresAt || null
        };
        await setDoc(claimRef, payload, { merge: false });
        return { id: claimRef.id, ...payload };
    } catch (error) {
        console.error('Error creating youtube channel claim: ', error);
        throw error;
    }
};

export const addToPlaylistDocument = async ({
    reactionDocumentId,
    originalVideoId,
    playlistDocumentId,
    sequenceIndex,
    sequenceItem,
}) => {
    try {
        const playlistsCollection = createCollection(db, COLLECTION_PLAYLISTS, 'addToPlaylistDocument');
        const playlistDocumentRef = doc(playlistsCollection, playlistDocumentId);

        // Fetch the existing document
        const playlistDocSnap = await getDoc(playlistDocumentRef);
        if (!playlistDocSnap.exists()) {
            throw new Error(`Playlist document with ID ${playlistDocumentId} does not exist.`);
        }

        const playlistData = playlistDocSnap.data();
        const normalizedSequenceItems = getPlaylistSequenceItems(playlistData);
        const fallbackIndex =
            Number.isFinite(Number(sequenceIndex))
                ? Number(sequenceIndex)
                : normalizedSequenceItems.length;
        const existingSequenceItem = normalizedSequenceItems[fallbackIndex];
        const nextSequenceItem = sequenceItem
            ? {
                  ...(existingSequenceItem || {}),
                  ...(originalVideoId && !sequenceItem.originalVideoId
                      ? { originalVideoId }
                      : {}),
                  ...sequenceItem,
              }
            : existingSequenceItem ||
              (originalVideoId
                  ? {
                        originalVideoId,
                    }
                  : undefined);
        const updatedPlaylist = assignReactionToSequenceIndex({
            playlistDocument: playlistData,
            reactionDocumentId,
            sequenceIndex: fallbackIndex,
            sequenceItem: nextSequenceItem,
        });
        await setDoc(playlistDocumentRef, updatedPlaylist, { merge: false });
        try {
            await syncPlaylistWatchDuration(playlistDocumentId, createClientWatchDurationIo());
        } catch (error) {
            console.error('Failed to store playlist watch duration:', error, {
                playlistDocumentId
            });
        }
    } catch (error) {
        console.error('Error updating document: ', error);
    }
};

export const updateFirebaseDocument = async (dataToUpdate, documentId) => {
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'updateFirebaseDocument');
        const targetDocumentId = documentId || (typeof window !== 'undefined' ? window.currentReactionDocumentId : undefined);
        if (!targetDocumentId) {
            console.error('Error updating document: missing reaction document id');
            return false;
        }

        if (dataToUpdate?.isPublished === true) {
            const nameCheck = beginPublishNameCheck();
            try {
                const allowed = await ensureAgeConfirmed(auth?.currentUser?.uid);
                if (!allowed) return false;
                const nameAllowed = await ensurePublicDisplayName(auth?.currentUser, nameCheck);
                if (!nameAllowed) return false;
            } finally {
                endPublishNameCheck();
            }
        }

        const documentRef = doc(reactionsCollection, targetDocumentId);
        const shouldSyncMomentReactionCount = shouldEvaluateMomentReactionCountSync(dataToUpdate);
        const shouldSyncDuration = affectsWatchDuration(dataToUpdate);
        let previousData = null;

        if (shouldSyncMomentReactionCount || shouldSyncDuration) {
            try {
                const previousSnapshot = await getDoc(documentRef);
                if (previousSnapshot.exists()) {
                    previousData = previousSnapshot.data() || {};
                }
            } catch (error) {
                console.error('Failed to load reaction document before update for moment count sync:', error);
            }
        }

        const guardMomentId = momentAttachmentMomentId(previousData, dataToUpdate);
        const guardCollection = momentGuardCollectionName(COLLECTION_MOMENTS);
        if (guardMomentId && guardCollection) {
            const batch = writeBatch(db);
            batch.update(documentRef, dataToUpdate);
            batch.set(doc(db, guardCollection, guardMomentId), { revision: increment(1) }, { merge: true });
            await batch.commit();
        } else {
            await updateDoc(documentRef, dataToUpdate);
        }

        if (shouldSyncMomentReactionCount && previousData) {
            try {
                const previousMomentId = normalizeMomentId(previousData.momentId);
                const nextMomentId = normalizeMomentId(
                    hasOwnField(dataToUpdate, 'momentId') ? dataToUpdate.momentId : previousData.momentId
                );

                const previousIsMomentReaction = Boolean(previousData.isMomentReaction);
                const nextIsMomentReaction = hasOwnField(dataToUpdate, 'isMomentReaction')
                    ? Boolean(dataToUpdate.isMomentReaction)
                    : previousIsMomentReaction;

                const previousIsPublished = Boolean(previousData.isPublished);
                const nextIsPublished = hasOwnField(dataToUpdate, 'isPublished')
                    ? Boolean(dataToUpdate.isPublished)
                    : previousIsPublished;

                const publishStateChanged = previousIsPublished !== nextIsPublished;
                const momentReactionFlagChanged = previousIsMomentReaction !== nextIsMomentReaction;
                const momentIdChanged = previousMomentId !== nextMomentId;

                if (publishStateChanged || momentReactionFlagChanged || momentIdChanged) {
                    const affectedMomentIds = new Set();

                    if (previousIsMomentReaction && previousMomentId) {
                        affectedMomentIds.add(previousMomentId);
                    }

                    if (nextIsMomentReaction && nextMomentId) {
                        affectedMomentIds.add(nextMomentId);
                    }

                    if (affectedMomentIds.size > 0) {
                        const { recountMomentReactionCount } = await import('#lib/helpers/momentsFirestore.js');
                        await Promise.all(
                            Array.from(affectedMomentIds).map((momentId) => recountMomentReactionCount(momentId))
                        );
                    }
                }
            } catch (error) {
                console.error('Failed to sync moment reaction count after reaction update:', error, {
                    targetDocumentId
                });
            }
        }

        if (shouldRequestReactionEnrichment(dataToUpdate)) {
            await requestReactionEnrichment(targetDocumentId);
        }

        if (shouldSyncDuration) {
            try {
                const previousPlaylistId = hasOwnField(dataToUpdate, 'playlistId')
                    ? previousData?.playlistId
                    : '';
                await syncReactionWatchDuration({
                    reactionId: targetDocumentId,
                    previousPlaylistId,
                    io: createClientWatchDurationIo(),
                });
            } catch (error) {
                console.error('Failed to store watch duration after reaction update:', error, {
                    targetDocumentId
                });
            }
        }
        return true;
    } catch (error) {
        console.error('Error updating document: ', error);
        return false;
    }
};

export const getAllReactions = async (sortBy, follows) => {
    let reactions = [];
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getAllReactions');
        let baseQuery = query(reactionsCollection,
            where('isPublished', '==', true),
            orderBy('createdAt', 'desc')
        );
        if (sortBy === SORTINGS.FOLLOWING && follows && follows.length) {
            baseQuery = query(baseQuery, where('reactorId', 'in', follows));
        }
        const querySnapshot = await getDocs(baseQuery);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data()
        }));
    } catch (error) {
        console.error('Error getting documents: ', error);
    }
    return reactions;
};

export const getReactionsByPage = async (lastDoc, limitBy, sortBy, follows) => {
    let reactions = [];
    let lastVisible = null;
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsByPage');
        let baseQuery = query(reactionsCollection,
            where('isPublished', '==', true),
            orderBy('createdAt', 'desc')
        );
        if (sortBy === SORTINGS.FOLLOWING && follows && follows.length) {
            baseQuery = query(baseQuery, where('reactorId', 'in', follows));
        }
        if (lastDoc) {
            baseQuery = query(baseQuery, startAfter(lastDoc));
        }
        baseQuery = query(baseQuery, limit(limitBy));
        const querySnapshot = await getDocs(baseQuery);
        lastVisible = querySnapshot.docs[querySnapshot.docs.length - 1];
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data(),
            type: 'reaction'
        }));
    } catch (error) {
        console.error('Error getting paged documents: ', error);
    }
    return {
        reactions,
        lastVisible
    };
};

export const getQueuesByPage = async (lastDoc, limitBy, userId) => {
    let queues = [];
    let lastVisible = null;
    if (!userId) {
        return { queues: [], lastVisible: null };
    }
    try {
        const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'getQueuesByPage');
        let baseQuery = query(queuesCollection,
            where('ownerId', '==', userId),
            orderBy('createdAt', 'desc')
        );
        if (lastDoc) {
            baseQuery = query(baseQuery, startAfter(lastDoc));
        }
        baseQuery = query(baseQuery, limit(limitBy));
        const querySnapshot = await getDocs(baseQuery);
        lastVisible = querySnapshot.docs[querySnapshot.docs.length - 1];
        queues = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data(),
            type: 'queue'
        }));
    } catch (error) {
        console.error('Error getting paged queue documents: ', error);
    }
    return {
        queues,
        lastVisible
    };
};

export const getUserReactions = async (userId, filter = FILTERS.ALL) => {
    let reactions = [];
    if (!userId) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getUserReactions');

        // Build query conditions
        const queryConditions = [
            where("reactorId", "==", userId),
            where("playlistId", "==", ""),
            orderBy('playlistId', 'desc'),
            orderBy('createdAt', 'desc')
        ];

        // Add published filter if specified
        if (filter === FILTERS.PUBLISHED) {
            queryConditions.push(where('isPublished', '==', true));
        } else if (filter === FILTERS.UNPUBLISHED) {
            queryConditions.push(where('isPublished', '==', false));
        }

        const baseQuery = query(reactionsCollection, ...queryConditions);
        const querySnapshot = await getDocs(baseQuery);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data()
        }));
        return reactions;
    } catch (error) {
        console.error('Error getting documents filtered by user: ', error);
        return reactions;
    }
};

/**
 * Moment reactions leave playlistId unset, so getUserReactions misses them.
 * Filter isMomentReaction here. Pairing it with reactorId in the query needs
 * a composite index this project does not ship.
 */
export const getUserMomentReactions = async (userId, filter = FILTERS.ALL) => {
    if (!userId) return [];
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getUserMomentReactions');
        const snapshot = await getDocs(query(
            reactionsCollection,
            where('reactorId', '==', userId)
        ));
        return selectUserMomentReactions(
            snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() })),
            filter
        );
    } catch (error) {
        console.error('Error getting moment reactions for user: ', error);
        return [];
    }
};

export const getPlaylist = async (playlistId) => {
    try {
        const playlistsCollection = createCollection(db, COLLECTION_PLAYLISTS, 'getPlaylist');
        const playlistRef = doc(
            playlistsCollection,
            playlistId
        );
        const playlistSnapshot = await getDoc(playlistRef);
        if (playlistSnapshot.exists()) {
            return playlistSnapshot.data();
        } else {
            return {};
        }
    }
    catch (error) {
        console.error('Error getting playlist: ', error);
    }
};

export const getQueueBySlug = async (slug, userId) => {
    if (!slug || !userId) {
        return null;
    }

    try {
        const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'getQueueBySlug');
        const queueRef = doc(queuesCollection, slug);
        const snapshot = await getDoc(queueRef);

        if (!snapshot.exists()) {
            return null;
        }

        const data = snapshot.data();
        if (data?.ownerId !== userId) {
            return null;
        }

        return {
            id: snapshot.id,
            data
        };
    } catch (error) {
        console.error('Error getting queue by slug: ', error);
        return null;
    }
};

export const getUserQueues = async (userId) => {
    if (!userId) return [];
    try {
        const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'getUserQueues');
        const queryRef = query(queuesCollection, where('ownerId', '==', userId), orderBy('createdAt', 'desc'));
        const snapshot = await getDocs(queryRef);
        return snapshot.docs.map((docSnapshot) => ({ id: docSnapshot.id, data: docSnapshot.data(), type: 'queue' }));
    } catch (error) {
        console.error('Error fetching user queues: ', error);
        return [];
    }
};

export const upsertReactionIntoQueue = async ({ nameOrSlug, reactionId, userId, ownerName = '' }) => {
    const slugFromName = slugifyQueueName(nameOrSlug);
    if (!reactionId) {
        throw new Error('Reaction id missing.');
    }
    if (!userId) {
        throw new Error('User must be logged in to update queues.');
    }
    if (!slugFromName) {
        throw new Error('Queue name is required.');
    }

    const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'upsertReactionIntoQueue');
    const queueRef = doc(queuesCollection, slugFromName);

    try {
        const snap = await readQueueSnapshot(queueRef);
        const existingData = snap?.exists() ? snap.data() : {};
        const existingOwner = existingData?.ownerId;

        if (existingOwner && existingOwner !== userId) {
            throw new Error('You cannot modify a queue owned by another user.');
        }

        const existingItems = Array.isArray(existingData?.items) ? existingData.items : [];
        const alreadyIncluded = existingItems.some((item) => item?.type === 'reaction' && item?.id === reactionId);
        const nextItems = alreadyIncluded
            ? existingItems
            : [...existingItems, { type: 'reaction', id: reactionId }];

        const payload = {
            slug: slugFromName,
            title: existingData?.title || nameOrSlug,
            description: existingData?.description || '',
            items: nextItems,
            ownerId: userId,
            ownerName: (ownerName || existingData?.ownerName || '').trim(),
            createdAt: snap?.exists() ? existingData?.createdAt || serverTimestamp() : serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        await setDoc(queueRef, payload, { merge: false });
        return { slug: slugFromName, created: !snap?.exists() };
    } catch (error) {
        console.error('Error adding reaction to queue: ', error);
        throw error;
    }
};

export const removeReactionFromQueue = async ({ queueSlug, reactionId, userId }) => {
    if (!reactionId) {
        throw new Error('Reaction id missing.');
    }
    if (!userId) {
        throw new Error('User must be logged in to update queues.');
    }
    if (!queueSlug) {
        throw new Error('Queue slug is required.');
    }

    const queuesCollection = createCollection(db, COLLECTION_QUEUES, 'removeReactionFromQueue');
    const queueRef = doc(queuesCollection, queueSlug);

    try {
        const snap = await readQueueSnapshot(queueRef);
        if (!snap?.exists()) {
            throw new Error('Queue not found.');
        }

        const existingData = snap.data();
        const existingOwner = existingData?.ownerId;

        if (existingOwner !== userId) {
            throw new Error('You cannot modify a queue owned by another user.');
        }

        const existingItems = Array.isArray(existingData?.items) ? existingData.items : [];
        const nextItems = existingItems.filter((item) => !(item?.type === 'reaction' && item?.id === reactionId));

        const payload = {
            ...existingData,
            items: nextItems,
            updatedAt: serverTimestamp()
        };

        await setDoc(queueRef, payload, { merge: false });
        return { slug: queueSlug };
    } catch (error) {
        console.error('Error removing reaction from queue: ', error);
        throw error;
    }
};


export const getUserPlaylists = async (userId, filter = FILTERS.ALL) => {
    let playlists = [];
    if (!userId) {
        return playlists;
    }
    try {
        const playlistsCollection = createCollection(db, COLLECTION_PLAYLISTS, 'getUserPlaylists');

        // Build query conditions - note: playlists don't have isPublished field
        // A playlist is considered published if any reaction in it is published
        const queryConditions = [
            where("userId", "==", userId),
            orderBy('createdAt', 'desc')
        ];

        const queryRef = query(playlistsCollection, ...queryConditions);
        const querySnapshot = await getDocs(queryRef);

        // Use Promise.all to handle asynchronous fetching for each playlist
        playlists = await Promise.all(querySnapshot.docs.map(async (docSnapshot) => {
            const playlistData = docSnapshot.data();
            let firstReactionBinomeData = null;
            let hasPublishedReaction = false;

            // Check if reactionBinomeIds exists and has at least one element
            if (playlistData.reactionBinomeIds && playlistData.reactionBinomeIds.length > 0) {
                // Firestore 'in' queries are limited to 10 items, so we batch if needed
                const batchSize = 10;
                const reactionIds = playlistData.reactionBinomeIds.filter(
                    (reactionId) => typeof reactionId === 'string' && reactionId.trim().length > 0
                );
                const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getUserPlaylists_reactions');

                if (!reactionIds.length) {
                    return {
                        id: docSnapshot.id,
                        data: playlistData,
                        firstReactionBinomeData: null
                    };
                }

                // Process reactions in batches of 10
                for (let i = 0; i < reactionIds.length; i += batchSize) {
                    const batchIds = reactionIds.slice(i, i + batchSize);
                    if (!batchIds.length) {
                        continue;
                    }
                    const reactionsQuery = query(
                        reactionsCollection,
                        where('__name__', 'in', batchIds)
                    );
                    const reactionsSnapshot = await getDocs(reactionsQuery);

                    reactionsSnapshot.docs.forEach(doc => {
                        const reactionData = doc.data();
                        if (doc.id === reactionIds[0]) {
                            firstReactionBinomeData = reactionData;
                        } else if (!firstReactionBinomeData) {
                            firstReactionBinomeData = reactionData;
                        }
                        if (reactionData.isPublished) {
                            hasPublishedReaction = true;
                        }
                    });

                    // Early exit optimization: if we found a published reaction and we're filtering for published,
                    // and we already have display data, we can stop
                    if (hasPublishedReaction && filter === FILTERS.PUBLISHED && firstReactionBinomeData) {
                        break;
                    }
                }
            }

            // Apply filter based on whether playlist has published/unpublished reactions
            // A playlist is "published" if it has at least one published reaction
            // A playlist is "unpublished" if it has no published reactions
            if (filter === FILTERS.PUBLISHED && !hasPublishedReaction) {
                return null; // Exclude this playlist
            }
            if (filter === FILTERS.UNPUBLISHED && hasPublishedReaction) {
                return null; // Exclude this playlist
            }

            // Return a new object that includes the playlist data and the first reaction binome data
            return {
                id: docSnapshot.id,
                data: playlistData,
                firstReactionBinomeData
            };
        }));

        // Filter out null entries
        return playlists.filter(p => p !== null);
    } catch (error) {
        console.error('Error getting documents filtered by user: ', error);
        return playlists;
    }
};

export const getReactionsByReactorName = async (reactorName) => {
    let reactions = [];
    if (!reactorName) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsByReactorName');
        const queryRef = query(reactionsCollection,
            where("reactionVideoAuthor", "==", reactorName),
            where('isPublished', '==', true),
            orderBy('createdAt', 'desc')
        );
        const querySnapshot = await getDocs(queryRef);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data()
        }));
        return reactions;
    } catch (error) {
        console.error('Error getting reactor documents: ', error);
    }
};

export const getReactionsByCreatorName = async (creatorName) => {
    let reactions = [];
    if (!creatorName) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsByCreatorName');
        const queryRef = query(reactionsCollection,
            where("originalVideoAuthor", "==", creatorName),
            where('isPublished', '==', true),
            orderBy('createdAt', 'desc')
        );
        const querySnapshot = await getDocs(queryRef);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data()
        }));
        return reactions;
    } catch (error) {
        console.error('Error getting creator documents: ', error);
    }
};

export const getReactionsByUserId = async (userId) => {
    let reactions = [];
    if (!userId) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsByUserId');
        const queryRef = query(reactionsCollection,
            where("reactorId", "==", userId),
            where('isPublished', '==', true),
            orderBy('createdAt', 'desc')
        );
        const querySnapshot = await getDocs(queryRef);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data(),
            type: 'reaction'
        }));
        return reactions;
    } catch (error) {
        console.error('Error getting user reactions: ', error);
    }
};
export const getReactionsToOriginalVideo = async (originalVideoId, exceptReactionVideoId) => {
    let reactions = [];
    if (!originalVideoId) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsToOriginalVideo');
        // Note: This function uses where('reactionVideoId', '!=', exceptReactionVideoId) to exclude a specific reaction.
        // Due to Firestore constraints, inequality filters require ordering by the same field first.
        // Unlike the home page queries, this is intentional here to exclude the current reaction being viewed.
        const queryRef = query(reactionsCollection,
            where("originalVideoId", "==", originalVideoId),
            where('isPublished', '==', true),
            where("reactionVideoId", "!=", exceptReactionVideoId),
            orderBy('reactionVideoId', 'desc'),
            orderBy('createdAt', 'desc')
        );
        const querySnapshot = await getDocs(queryRef);
        reactions = querySnapshot.docs.map((doc) => ({
            id: doc.id,
            data: doc.data()
        }));
        return reactions;
    } catch (error) {
        console.error('Error getting documents filtered by original video: ', error);
    }
};

// Helper to log to the same array used by useTwinPlayers
const log = (msg, data) => {
    if (typeof window !== 'undefined') {
        window.__twinPlayersLog = window.__twinPlayersLog || [];
        window.__twinPlayersLog.push({ ts: Date.now(), msg: `[helpers/firebase] ${msg}`, data });
    }
};

export const getReaction = async (reactionId) => {
    log('getReaction start', { reactionId });
    try {
        const docRef = doc(db, COLLECTION_REACTION_BINOMES, reactionId);
        log('getReaction calling getDoc', { path: docRef.path });
        const docSnap = await getDoc(docRef);
        log('getReaction getDoc returned', { exists: docSnap.exists() });
        if (docSnap.exists()) {
            const data = docSnap.data();
            return {
                ...data,
                id: docSnap.id
            };
        } else {
            console.log("No such document!");
            log('getReaction: No such document');
        }
    } catch (error) {
        log('getReaction error', { error: String(error) });
        console.error('Error getting reaction: ', error);
    }
};

export const getReactionsByIds = async (reactionIds) => {
    let reactions = [];
    if (!reactionIds || !reactionIds.length) {
        return reactions;
    }
    try {
        const reactionsCollection = createCollection(db, COLLECTION_REACTION_BINOMES, 'getReactionsByIds'); // replace 'reactions' with your collection name
        const reactions = [];

        for (const id of reactionIds) {
            const reactionRef = doc(
                reactionsCollection,
                id
            );
            const reactionSnapshot = await getDoc(reactionRef);
            if (reactionSnapshot.exists()) {
                const reactionFound = { id: reactionSnapshot.id, data: { ...reactionSnapshot.data() } };
                reactions.push(reactionFound);
            }
        }
        return reactions;
    } catch (error) {
        console.error('Error getting documents filtered by reaction video ids: ', error);
        return [];
    }
};

export function sendAccountVerificationEmail(user, continueUrl) {
    return deliverVerificationEmail(user, continueUrl, sendEmailVerification);
}

export const createUserWithEmailAndPasswordWrapper = async (email, password) => {
    let successful = false;
    let errorDetails = null;
    try {
        const userCreds = await createUserWithEmailAndPassword(auth, email, password)
        const emailPrefix = typeof email === 'string' ? email.split('@')[0].trim() : '';
        if (emailPrefix) {
            try {
                await updateProfile(userCreds.user, { displayName: emailPrefix });
            } catch (error) {
                console.error('Failed to set fallback display name:', error);
            }
        }
        const verificationUrl = typeof window !== 'undefined'
            ? new URL('/account/verify', window.location.origin).toString()
            : undefined;

        await sendAccountVerificationEmail(userCreds.user, verificationUrl);
        successful = true;
    } catch (error) {
        const errorCode = error?.code || 'auth/error';
        const errorMessage = error?.message || '';
        showToast(errorCode);
        console.log('errorMessage', errorMessage);
        errorDetails = {
            code: error?.code,
            message: errorMessage,
            raw: error
        };
    }
    return { successful, error: errorDetails };
};

export const signInWithEmailAndPasswordWrapper = async (email, password) => {
    let successful = false;
    try {
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        successful = true;
    } catch (error) {
        const errorCode = error.code;
        const errorMessage = error.message;
        showToast(errorCode);
        console.log('errorMessage', errorMessage);
    }
    return successful;
};

export const checkUserSignInStatusWrapper = () => {
    return new Promise((resolve, reject) => {
        try {
            const unsubscribe = onAuthStateChanged(auth, (user) => {
                // Unsubscribe immediately after the first invocation
                unsubscribe();

                if (user) {
                    // User is signed in
                    resolve(user);
                } else {
                    // User is signed out
                    resolve(null);
                }
            });
        } catch (error) {
            reject('Sign in status check failed');
        }
    });
};

export const signOutWrapper = async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error('Sign-out error:', error);
    }
};

export async function updateDisplayNameHelper(user, displayName) {
    try {
        await updateProfile(user, { displayName });
    } catch (error) {
        console.error('Error updating display name:', error.message);
        throw error;
    }
}

export const updateReactorDisplayNameForUser = async ({ userId, displayName }) => {
    const trimmedName = typeof displayName === 'string' ? displayName.trim() : '';
    if (!userId || !trimmedName) {
        return { updated: 0, skipped: true };
    }
    try {
        const reactionsCollection = createCollection(
            db,
            COLLECTION_REACTION_BINOMES,
            'updateReactorDisplayNameForUser'
        );
        const queryRef = query(reactionsCollection, where('reactorId', '==', userId));
        const snapshot = await getDocs(queryRef);
        if (snapshot.empty) {
            return { updated: 0 };
        }

        const docs = snapshot.docs;
        const batchSize = 500;
        let updated = 0;

        for (let i = 0; i < docs.length; i += batchSize) {
            const batch = writeBatch(db);
            const chunk = docs.slice(i, i + batchSize);
            chunk.forEach((docSnap) => {
                const docRef = doc(reactionsCollection, docSnap.id);
                batch.update(docRef, { reactorDisplayName: trimmedName });
            });
            await batch.commit();
            updated += chunk.length;
        }

        return { updated };
    } catch (error) {
        console.error('Error updating reactor display name in reactions:', error);
        return { updated: 0, error: true };
    }
};
export async function updatePhotoHelper(user, photoURL) {
    try {
        await updateProfile(user, { photoURL });
    } catch (error) {
        console.error('Error updating user photo:', error.message);
        throw error;
    }
}
export async function updateEmailHelper(user, newEmail) {
    try {
        const continueUrl = typeof window !== 'undefined'
            ? new URL('/account/edit', window.location.origin).toString()
            : undefined;
        await verifyBeforeUpdateEmail(
            user,
            newEmail,
            continueUrl ? { url: continueUrl } : undefined
        );
    } catch (error) {
        console.error('Error sending email confirmation:', error.message);
        throw error;
    }
}
export async function updatePasswordHelper(user, newPassword) {
    try {
        await updatePassword(user, newPassword);
    } catch (error) {
        console.error('Error updating password:', error.message);
        throw error;
    }
}

export const reauthenticateUserHelper = async (user, message) => {
    const password = prompt(message || 'Please enter your password to continue:');
    if (typeof password !== 'string') {
        const cancelError = new Error('Password entry was canceled.');
        cancelError.code = 'auth/user-cancelled';
        throw cancelError;
    }

    try {
        const credential = EmailAuthProvider.credential(user.email, password);
        await reauthenticateWithCredential(auth.currentUser, credential);
    } catch (error) {
        console.error('Error reauthenticating user:', error.message);
        throw error;
    }
};

export const addBookmarkWrapper = async (userId, reactionBinomeId) => {
    try {
        const userExtraData = await getUserExtraData(userId);
        const userBookmarks = userExtraData.bookmarks ? [...userExtraData.bookmarks] : [];
        if (!userBookmarks.includes(reactionBinomeId)) {
            userBookmarks.push(reactionBinomeId);
        }
        const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'addBookmarkWrapper');
        const userExtraDataRef = doc(userExtraDataCollection, userId);
        await setDoc(userExtraDataRef, {
            ...userExtraData,
            bookmarks: userBookmarks
        });
        console.log("User bookmarks saved successfully");
    } catch (error) {
        console.error("Error setting user bookmarks: ", error);
    }
};

export const removeBookmarkWrapper = async (userId, reactionBinomeId) => {
    try {
        const userExtraData = await getUserExtraData(userId);
        let userBookmarks = [...userExtraData.bookmarks];
        if (userBookmarks.includes(reactionBinomeId)) {
            userBookmarks = userBookmarks.filter(currentReactionBinomeId => currentReactionBinomeId !== reactionBinomeId);
        }
        const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'removeBookmarkWrapper');
        const userExtraDataRef = doc(userExtraDataCollection, userId);
        await setDoc(userExtraDataRef, {
            ...userExtraData,
            bookmarks: userBookmarks
        });
        console.log("User bookmarks saved successfully");
    } catch (error) {
        console.error("Error removing user bookmarks: ", error);
    }
};

export const addFollowWrapper = async (userId, reactorId) => {
    try {
        const userExtraData = await getUserExtraData(userId);
        const userFollows = userExtraData.follows ? [...userExtraData.follows] : [];
        if (!userFollows.includes(reactorId) && userId !== reactorId) {
            userFollows.push(reactorId);
        }
        const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'addFollowWrapper');
        const userExtraDataRef = doc(userExtraDataCollection, userId);
        await setDoc(userExtraDataRef, {
            ...userExtraData,
            follows: userFollows
        });
        console.log("User follows saved successfully");
    } catch (error) {
        console.error("Error setting user follows: ", error);
    }
};

export const removeFollowWrapper = async (userId, reactorId) => {
    try {
        const userExtraData = await getUserExtraData(userId);
        let userFollows = [...userExtraData.follows];
        if (userFollows.includes(reactorId)) {
            userFollows = userFollows.filter(currentReactorId => currentReactorId !== reactorId);
        }
        const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'removeFollowWrapper');
        const userExtraDataRef = doc(userExtraDataCollection, userId);
        await setDoc(userExtraDataRef, {
            ...userExtraData,
            follows: userFollows
        });
        console.log("User follow removed successfully");
    } catch (error) {
        console.error("Error removing user follows: ", error);
    }
};

export const updateTwitchChannelForUser = async ({ userId, twitchChannel }) => {
    if (!userId) {
        throw new Error('You must be logged in to set a Twitch channel.');
    }

    const normalized = normalizeTwitchChannel(twitchChannel);
    if (normalized === null) {
        throw new Error('Enter a Twitch channel name or a twitch.tv link.');
    }

    const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'updateTwitchChannelForUser');
    const userExtraDataRef = doc(userExtraDataCollection, userId);
    await setDoc(userExtraDataRef, { twitchChannel: normalized }, { merge: true });
    return normalized;
};

export const getUserExtraData = async (userId) => {
    if (!userId) {
        return {};
    }
    try {
        const userExtraDataCollection = createCollection(db, COLLECTION_USER_DATA, 'getUserExtraData');
        const userExtraDataRef = doc(
            userExtraDataCollection,
            userId
        );
        const userExtraDataSnapshot = await getDoc(userExtraDataRef);
        if (userExtraDataSnapshot.exists()) {
            return userExtraDataSnapshot.data();
        } else {
            return {};
        }
    } catch (error) {
        console.error("Error getting userdata: ", error);
    }
};
