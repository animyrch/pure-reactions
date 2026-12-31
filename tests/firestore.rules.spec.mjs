import { readFileSync } from 'node:fs';
import { before, beforeEach, after, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  deleteDoc,
  deleteField,
  setDoc,
  Timestamp,
  updateDoc,
  where
} from 'firebase/firestore';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const projectId = 'pure-reactions-rules-test';
const ownerId = 'user-owner';
const otherId = 'user-other';
const adminId = 'user-admin';

let testEnv;

const reactionIds = {
  published: 'reaction-public',
  draft: 'reaction-draft'
};

const claimData = {
  userId: ownerId,
  youtubeChannelId: 'channel-handle',
  verificationToken: 'PR-TEST-1234',
  verificationVideoUrl: 'https://www.youtube.com/watch?v=abc123',
  status: 'pending',
  createdAt: '2024-01-01'
};

const claimId = `${claimData.youtubeChannelId}__${claimData.userId}`;
const verificationId = claimData.youtubeChannelId;
const verificationData = {
  status: 'approved',
  claimId,
  approvedAt: '2024-01-02'
};

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'reactions', reactionIds.published), {
      reactorId: ownerId,
      isPublished: true,
      title: 'Published reaction',
      createdAt: '2024-01-01'
    });
    await setDoc(doc(db, 'reactions', reactionIds.draft), {
      reactorId: ownerId,
      isPublished: false,
      title: 'Draft reaction',
      createdAt: '2024-01-02'
    });
  });
});

after(async () => {
  console.log('Running teardown...');
  // Force exit immediately to prevent hanging due to open handles from Firestore SDK
  // We don't wait for cleanup because we're running in ephemeral emulator
  console.log('Force exiting now.');
  process.exit(0);
});

let _ownerDb;
const ownerDb = () => {
  if (!_ownerDb) _ownerDb = testEnv.authenticatedContext(ownerId, { email_verified: true }).firestore();
  return _ownerDb;
};
const unverifiedId = 'user-unverified';
let _unverifiedDb;
const unverifiedDb = () => {
  if (!_unverifiedDb) {
    _unverifiedDb = testEnv.authenticatedContext(unverifiedId, { email_verified: false }).firestore();
  }
  return _unverifiedDb;
};
let _otherDb;
const otherDb = () => {
  if (!_otherDb) _otherDb = testEnv.authenticatedContext(otherId).firestore();
  return _otherDb;
};
let _adminDb;
const adminDb = () => {
  if (!_adminDb) _adminDb = testEnv.authenticatedContext(adminId, { admin: true }).firestore();
  return _adminDb;
};
let _anonDb;
const anonDb = () => {
  if (!_anonDb) _anonDb = testEnv.unauthenticatedContext().firestore();
  return _anonDb;
};

const seedClaim = async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'youtubeChannelClaims', claimId), claimData);
  });
};

const seedVerification = async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'youtubeChannelVerifications', verificationId), verificationData);
  });
};

test('logged out can read published reactions', async () => {
  await assertSucceeds(getDoc(doc(anonDb(), 'reactions', reactionIds.published)));
});

test('logged out can read draft reactions by direct link', async () => {
  await assertSucceeds(getDoc(doc(anonDb(), 'reactions', reactionIds.draft)));
});

test('logged out cannot list draft reactions', async () => {
  const draftsQuery = query(
    collection(anonDb(), 'reactions'),
    where('isPublished', '==', false)
  );
  await assertFails(getDocs(draftsQuery));
});

const seedAgeConfirmation = async (collectionName = 'userData') => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), collectionName, ownerId), {
      ageConfirmedAt: Timestamp.fromDate(new Date('2024-01-01T00:00:00Z'))
    }, { merge: true });
  });
};

test('owner can update reactions', async () => {
  await seedAgeConfirmation();
  await assertSucceeds(
    updateDoc(doc(ownerDb(), 'reactions', reactionIds.published), {
      title: 'Updated title'
    })
  );
});

const reactionSensitiveKeys = [
  'isShadowBanned',
  'featured',
  'adminNotes',
  'searchBoost',
  'moderationState',
  'moderationNotes',
  'reviewNotes',
  'verificationStatus',
  'creatorVerified',
  'creatorVerification',
  'isCreatorVerified'
];

const playlistSensitiveKeys = [
  'reactorId',
  'isShadowBanned',
  'featured',
  'adminNotes',
  'searchBoost',
  'moderationState',
  'moderationNotes',
  'reviewNotes',
  'visibilityOverride'
];

const assertDenied = async (write, label) => {
  try {
    await assertFails(write);
  } catch (error) {
    throw new Error(`${label} was allowed`, { cause: error });
  }
};

test('owner cannot create a reaction with a moderation field', async () => {
  for (const key of reactionSensitiveKeys) {
    await assertDenied(
      setDoc(doc(ownerDb(), 'reactions', `sensitive-create-${key}`), {
        reactorId: ownerId,
        isPublished: false,
        title: 'Draft',
        [key]: true
      }),
      `reaction create ${key}`
    );
  }
});

test('owner cannot add a moderation field when updating a reaction', async () => {
  for (const key of reactionSensitiveKeys) {
    await assertDenied(
      updateDoc(doc(ownerDb(), 'reactions', reactionIds.draft), {
        [key]: true
      }),
      `reaction update add ${key}`
    );
  }
});

test('owner cannot change or remove an existing reaction moderation field', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'reactions', 'moderated-reaction'), {
      reactorId: ownerId,
      isPublished: false,
      title: 'Moderated',
      featured: false,
      isShadowBanned: true,
      creatorVerified: false
    });
  });
  await assertDenied(
    updateDoc(doc(ownerDb(), 'reactions', 'moderated-reaction'), {
      featured: true
    }),
    'reaction featured change'
  );
  await assertDenied(
    updateDoc(doc(ownerDb(), 'reactions', 'moderated-reaction'), {
      creatorVerified: true
    }),
    'reaction creatorVerified change'
  );
  await assertDenied(
    updateDoc(doc(ownerDb(), 'reactions', 'moderated-reaction'), {
      isShadowBanned: deleteField()
    }),
    'reaction isShadowBanned delete'
  );
});

test('owner can edit a reaction that already has moderation fields', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'reactions', 'kept-moderation'), {
      reactorId: ownerId,
      isPublished: false,
      title: 'Kept',
      featured: true,
      creatorVerified: true,
      isShadowBanned: false
    });
  });
  await assertSucceeds(
    updateDoc(doc(ownerDb(), 'reactions', 'kept-moderation'), {
      title: 'Retitled'
    })
  );
});

test('unverified owner cannot create a draft reaction', async () => {
  await assertFails(
    setDoc(doc(unverifiedDb(), 'reactions', 'unverified-draft'), {
      reactorId: unverifiedId,
      isPublished: false,
      title: 'Draft'
    })
  );
});

test('unverified owner cannot publish a reaction after age confirmation', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'userData', unverifiedId), {
      ageConfirmedAt: Timestamp.fromDate(new Date('2024-01-01T00:00:00Z'))
    });
  });
  await assertFails(
    setDoc(doc(unverifiedDb(), 'reactions', 'unverified-public'), {
      reactorId: unverifiedId,
      isPublished: true,
      title: 'Public'
    })
  );
});

test('unverified owner can edit an existing reaction without publishing', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'reactions', 'unverified-existing'), {
      reactorId: unverifiedId,
      isPublished: false,
      title: 'Existing'
    });
    await setDoc(doc(context.firestore(), 'reactions', 'unverified-published'), {
      reactorId: unverifiedId,
      isPublished: true,
      title: 'Already public'
    });
  });
  await assertSucceeds(
    updateDoc(doc(unverifiedDb(), 'reactions', 'unverified-existing'), {
      title: 'Retitled'
    })
  );
  await assertFails(
    updateDoc(doc(unverifiedDb(), 'reactions', 'unverified-existing'), {
      isPublished: true
    })
  );
  await assertSucceeds(
    updateDoc(doc(unverifiedDb(), 'reactions', 'unverified-published'), {
      title: 'Retitled public'
    })
  );
});

test('unverified owner cannot create a playlist, moment, queue, or claim', async () => {
  await assertFails(
    setDoc(doc(unverifiedDb(), 'playlists', 'unverified-playlist'), {
      userId: unverifiedId,
      reactionBinomeIds: []
    })
  );
  await assertFails(
    setDoc(doc(unverifiedDb(), 'moments', 'unverified-moment'), {
      creatorId: unverifiedId,
      title: 'Moment'
    })
  );
  await assertFails(
    setDoc(doc(unverifiedDb(), 'queues', 'unverified-queue'), {
      ownerId: unverifiedId,
      slug: 'unverified-queue',
      title: 'Queue',
      items: []
    })
  );
  const unverifiedClaimId = `channel-handle__${unverifiedId}`;
  await assertFails(
    setDoc(doc(unverifiedDb(), 'youtubeChannelClaims', unverifiedClaimId), {
      ...claimData,
      userId: unverifiedId
    })
  );
});

test('owner cannot publish a reaction without age confirmation', async () => {
  await assertFails(
    setDoc(doc(ownerDb(), 'reactions', 'new-public-reaction'), {
      reactorId: ownerId,
      isPublished: true,
      title: 'Too young'
    })
  );
});

test('owner can publish a reaction after age confirmation', async () => {
  await seedAgeConfirmation();
  await assertSucceeds(
    setDoc(doc(ownerDb(), 'reactions', 'confirmed-public-reaction'), {
      reactorId: ownerId,
      isPublished: true,
      title: 'Confirmed'
    })
  );
});

test('owner cannot publish a local reaction without the local age confirmation', async () => {
  await assertFails(
    setDoc(doc(ownerDb(), 'reactions-local', 'local-public-reaction'), {
      reactorId: ownerId,
      isPublished: true,
      title: 'Local'
    })
  );
});

test('owner can publish a local reaction from the CI age-confirmation collection', async () => {
  await seedAgeConfirmation('userdata-local');
  await assertSucceeds(
    setDoc(doc(ownerDb(), 'reactions-local', 'ci-confirmed-reaction'), {
      reactorId: ownerId,
      isPublished: true,
      title: 'CI collection'
    })
  );
});

test('owner can publish a local reaction from the local age confirmation', async () => {
  await seedAgeConfirmation('userData_local');
  await assertSucceeds(
    setDoc(doc(ownerDb(), 'reactions-local', 'local-confirmed-reaction'), {
      reactorId: ownerId,
      isPublished: true,
      title: 'Local confirmed'
    })
  );
});

test('non-owner cannot update reactions', async () => {
  await assertFails(
    updateDoc(doc(otherDb(), 'reactions', reactionIds.published), {
      title: 'Nope'
    })
  );
});

test('owner can delete reactions', async () => {
  await assertSucceeds(deleteDoc(doc(ownerDb(), 'reactions', reactionIds.draft)));
});

test('non-owner cannot delete reactions', async () => {
  await assertFails(deleteDoc(doc(otherDb(), 'reactions', reactionIds.published)));
});

test('logged out cannot delete reactions', async () => {
  await assertFails(deleteDoc(doc(anonDb(), 'reactions', reactionIds.published)));
});

const seedPlaylist = async (playlistId = 'owner-playlist') => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'playlists', playlistId), {
      userId: ownerId,
      reactionBinomeIds: ['reaction-public']
    });
  });
};

test('owner can delete playlists', async () => {
  await seedPlaylist();
  await assertSucceeds(deleteDoc(doc(ownerDb(), 'playlists', 'owner-playlist')));
});

test('non-owner cannot delete playlists', async () => {
  await seedPlaylist();
  await assertFails(deleteDoc(doc(otherDb(), 'playlists', 'owner-playlist')));
});

test('owner cannot create a playlist with a moderation field', async () => {
  for (const key of playlistSensitiveKeys) {
    await assertDenied(
      setDoc(doc(ownerDb(), 'playlists', `sensitive-playlist-${key}`), {
        userId: ownerId,
        reactionBinomeIds: [],
        [key]: true
      }),
      `playlist create ${key}`
    );
  }
});

test('owner cannot add a moderation field when updating a playlist', async () => {
  await seedPlaylist('playlist-add-moderation');
  for (const key of playlistSensitiveKeys) {
    await assertDenied(
      updateDoc(doc(ownerDb(), 'playlists', 'playlist-add-moderation'), {
        [key]: true
      }),
      `playlist update add ${key}`
    );
  }
});

test('owner cannot change or remove an existing playlist moderation field', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'playlists', 'moderated-playlist'), {
      userId: ownerId,
      reactionBinomeIds: ['reaction-public'],
      featured: false,
      isShadowBanned: true
    });
  });
  await assertDenied(
    updateDoc(doc(ownerDb(), 'playlists', 'moderated-playlist'), {
      featured: true
    }),
    'playlist featured change'
  );
  await assertDenied(
    updateDoc(doc(ownerDb(), 'playlists', 'moderated-playlist'), {
      isShadowBanned: deleteField()
    }),
    'playlist isShadowBanned delete'
  );
  await assertDenied(
    setDoc(doc(ownerDb(), 'playlists', 'moderated-playlist'), {
      userId: ownerId,
      reactionBinomeIds: ['reaction-public'],
      featured: false
    }),
    'playlist rewrite dropped isShadowBanned'
  );
});

test('owner can edit a playlist that already has moderation fields', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'playlists', 'kept-playlist'), {
      userId: ownerId,
      reactionBinomeIds: ['reaction-public'],
      featured: true,
      isShadowBanned: false
    });
  });
  await assertSucceeds(
    updateDoc(doc(ownerDb(), 'playlists', 'kept-playlist'), {
      reactionBinomeIds: ['reaction-public', 'reaction-draft']
    })
  );
  await assertSucceeds(
    setDoc(doc(ownerDb(), 'playlists', 'kept-playlist'), {
      userId: ownerId,
      reactionBinomeIds: ['reaction-draft'],
      featured: true,
      isShadowBanned: false
    })
  );
});

test('owner can create claims', async () => {
  await assertSucceeds(setDoc(doc(ownerDb(), 'youtubeChannelClaims', claimId), claimData));
});

test('owner can get claims', async () => {
  await seedClaim();
  await assertSucceeds(getDoc(doc(ownerDb(), 'youtubeChannelClaims', claimId)));
});

test('owner can check missing claims', async () => {
  await assertSucceeds(getDoc(doc(ownerDb(), 'youtubeChannelClaims', claimId)));
});

test('claims list is denied', async () => {
  await seedClaim();
  const claimsQuery = query(
    collection(ownerDb(), 'youtubeChannelClaims'),
    where('userId', '==', ownerId)
  );
  await assertFails(getDocs(claimsQuery));
});

test('admin can approve claims', async () => {
  await seedClaim();
  await assertSucceeds(
    updateDoc(doc(adminDb(), 'youtubeChannelClaims', claimId), {
      status: 'approved',
      reviewNotes: 'ok'
    })
  );
});

test('anonymous can get channel verification', async () => {
  await seedVerification();
  await assertSucceeds(getDoc(doc(anonDb(), 'youtubeChannelVerifications', verificationId)));
});

test('anonymous cannot list channel verifications', async () => {
  await seedVerification();
  await assertFails(getDocs(collection(anonDb(), 'youtubeChannelVerifications')));
});

const seedQueue = async (queueId = 'owner-queue') => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'queues', queueId), {
      ownerId,
      slug: queueId,
      title: 'Owner queue',
      items: [],
      createdAt: '2024-01-01'
    });
  });
};

test('owner can create a queue', async () => {
  await assertSucceeds(
    setDoc(doc(ownerDb(), 'queues', 'owner-created-queue'), {
      ownerId,
      slug: 'owner-created-queue',
      title: 'Created by owner',
      items: [],
      createdAt: '2024-01-01'
    })
  );
});

test('owner can read their queue', async () => {
  await seedQueue('owner-queue');
  await assertSucceeds(getDoc(doc(ownerDb(), 'queues', 'owner-queue')));
});

test('non-owner cannot read another user\'s queue', async () => {
  await seedQueue('owner-queue');
  await assertFails(getDoc(doc(otherDb(), 'queues', 'owner-queue')));
});

test('non-owner cannot create a queue claiming another owner', async () => {
  await assertFails(
    setDoc(doc(otherDb(), 'queues', 'malicious-queue'), {
      ownerId,
      slug: 'malicious-queue',
      title: 'Not theirs',
      items: [],
      createdAt: '2024-01-01'
    })
  );
});

test('owner can add valid items to queue', async () => {
  await seedQueue('owner-update-queue');
  await assertSucceeds(
    updateDoc(doc(ownerDb(), 'queues', 'owner-update-queue'), {
      items: [
        { type: 'reaction', id: 'some-reaction-id' },
        { type: 'reaction', id: 'reaction-not-owned-by-me' }
      ]
    })
  );
});

test('a missing queue id is denied like a private queue', async () => {
  await seedQueue('private-queue');
  await assertFails(getDoc(doc(anonDb(), 'queues', 'missing-queue')));
  await assertFails(getDoc(doc(ownerDb(), 'queues', 'missing-queue')));
  await assertFails(getDoc(doc(otherDb(), 'queues', 'private-queue')));
});

test('owner can list their own queues', async () => {
  await seedQueue('owner-queue');
  const ownQueues = query(collection(ownerDb(), 'queues'), where('ownerId', '==', ownerId));
  await assertSucceeds(getDocs(ownQueues));
});

test('owner cannot publish a queue without age confirmation', async () => {
  await seedQueue('owner-publish-queue');
  await assertFails(
    updateDoc(doc(ownerDb(), 'queues', 'owner-publish-queue'), {
      isPublished: true
    })
  );
});

test('owner can publish a queue after age confirmation', async () => {
  await seedQueue('owner-confirmed-queue');
  await seedAgeConfirmation();
  await assertSucceeds(
    updateDoc(doc(ownerDb(), 'queues', 'owner-confirmed-queue'), {
      isPublished: true
    })
  );
});

test('owner cannot publish a local queue without the local age confirmation', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'queues_local', 'local-queue'), {
      ownerId,
      slug: 'local-queue',
      title: 'Local queue',
      items: []
    });
  });
  await assertFails(
    updateDoc(doc(ownerDb(), 'queues_local', 'local-queue'), {
      isPublished: true
    })
  );
});

test('unverified owner can edit a published queue without publishing a draft', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'queues', 'unverified-published-queue'), {
      ownerId: unverifiedId,
      slug: 'unverified-published-queue',
      title: 'Public queue',
      isPublished: true,
      items: []
    });
    await setDoc(doc(db, 'queues', 'unverified-draft-queue'), {
      ownerId: unverifiedId,
      slug: 'unverified-draft-queue',
      title: 'Draft queue',
      isPublished: false,
      items: []
    });
  });
  await assertSucceeds(
    updateDoc(doc(unverifiedDb(), 'queues', 'unverified-published-queue'), {
      title: 'Renamed public queue'
    })
  );
  await assertFails(
    updateDoc(doc(unverifiedDb(), 'queues', 'unverified-draft-queue'), {
      isPublished: true
    })
  );
});

test('non-owner can read published queue', async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'queues', 'public-queue'), {
      ownerId,
      slug: 'public-queue',
      title: 'Public Queue',
      isPublished: true,
      items: [],
      createdAt: '2024-01-01'
    });
  });
  await assertSucceeds(getDoc(doc(otherDb(), 'queues', 'public-queue')));
});

test('non-owner cannot read unpublished queue', async () => {
  await seedQueue('private-queue'); // isPublished is missing/false by default in seedQueue
  await assertFails(getDoc(doc(otherDb(), 'queues', 'private-queue')));
});

test('owner can delete their queue', async () => {
  await seedQueue('owner-delete-queue');
  await assertSucceeds(deleteDoc(doc(ownerDb(), 'queues', 'owner-delete-queue')));
});

test('non-owner cannot delete another user\'s queue', async () => {
  await seedQueue('owner-protected-queue');
  await assertFails(deleteDoc(doc(otherDb(), 'queues', 'owner-protected-queue')));
});

test('owner can save a twitch channel on userData_local', async () => {
  const ref = doc(ownerDb(), 'userData_local', ownerId);
  await assertSucceeds(setDoc(ref, { twitchChannel: 'nightbot' }, { merge: true }));
  await assertSucceeds(getDoc(ref));
});

test('another user cannot read or write a twitch channel', async () => {
  const ref = doc(otherDb(), 'userData_local', ownerId);
  await assertFails(getDoc(ref));
  await assertFails(setDoc(ref, { twitchChannel: 'nightbot' }));
});

test('logged out users cannot read userData_local', async () => {
  await assertFails(getDoc(doc(anonDb(), 'userData_local', ownerId)));
});

test('clients cannot read or write the youtube comment cache', async () => {
  const videoId = 'abcdefghijk';
  await assertFails(getDoc(doc(anonDb(), 'youtubeCommentCache_local', videoId)));
  await assertFails(setDoc(doc(anonDb(), 'youtubeCommentCache_local', videoId), { videoId }));
  await assertFails(getDoc(doc(ownerDb(), 'youtubeCommentCache', videoId)));
  await assertFails(setDoc(doc(adminDb(), 'youtubeCommentCache_local', videoId), { videoId, comments: [] }));
  await assertFails(setDoc(doc(ownerDb(), 'youtubeCommentCache-prod', videoId), { status: 'ready' }));
});

test('clients cannot read or write the tiktok metadata cache', async () => {
  const videoId = '7056208472144235823';
  await assertFails(getDoc(doc(anonDb(), 'tiktokMetadataCache_local', videoId)));
  await assertFails(setDoc(doc(anonDb(), 'tiktokMetadataCache_local', videoId), { videoId }));
  await assertFails(getDoc(doc(ownerDb(), 'tiktokMetadataCache', videoId)));
  await assertFails(setDoc(doc(adminDb(), 'tiktokMetadataCache_local', videoId), { videoId, outcome: 'ok' }));
  await assertFails(setDoc(doc(ownerDb(), 'tiktokMetadataCache-prod', videoId), { status: 'ready' }));
});

test('clients cannot read or write rate limit counters', async () => {
  const id = 'original-video-metadata_abc';
  await assertFails(getDoc(doc(anonDb(), 'rateLimits_local', id)));
  await assertFails(setDoc(doc(anonDb(), 'rateLimits_local', id), { count: 1 }));
  await assertFails(getDoc(doc(ownerDb(), 'rateLimits', id)));
  await assertFails(setDoc(doc(adminDb(), 'rateLimits_local', id), { count: 99 }));
  await assertFails(setDoc(doc(ownerDb(), 'rateLimits-prod', id), { count: 1 }));
});

test('clients cannot read or write the youtube playlist cache', async () => {
  const playlistId = 'PL1234567890ab';
  await assertFails(getDoc(doc(anonDb(), 'youtubePlaylistCache_local', playlistId)));
  await assertFails(setDoc(doc(anonDb(), 'youtubePlaylistCache_local', playlistId), { playlistId }));
  await assertFails(getDoc(doc(ownerDb(), 'youtubePlaylistCache', playlistId)));
  await assertFails(setDoc(doc(adminDb(), 'youtubePlaylistCache_local', playlistId), { playlistId }));
  await assertFails(
    getDoc(doc(anonDb(), 'youtubePlaylistCache_local', playlistId, 'pages', 'page-first')),
  );
  await assertFails(
    setDoc(doc(ownerDb(), 'youtubePlaylistCache-prod', playlistId, 'pages', 'page-first'), {
      status: 'ready',
      items: [],
    }),
  );
});

const momentCollections = ['moments', 'moments-local', 'moments-prod'];

const seedMoment = async (collectionName, momentId) => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), collectionName, momentId), {
      creatorId: ownerId,
      title: 'Owner moment',
      reactionCount: 1,
      createdAt: '2024-01-01'
    });
  });
};

test('signed-in non-owner cannot set reactionCount on a moment', async () => {
  for (const collectionName of momentCollections) {
    const momentId = `count-${collectionName}`;
    await seedMoment(collectionName, momentId);
    await assertFails(
      updateDoc(doc(otherDb(), collectionName, momentId), {
        reactionCount: 999,
        updatedAt: '2024-02-01'
      })
    );
  }
});

test('moment owner can update reactionCount', async () => {
  for (const collectionName of momentCollections) {
    const momentId = `owner-count-${collectionName}`;
    await seedMoment(collectionName, momentId);
    await assertSucceeds(
      updateDoc(doc(ownerDb(), collectionName, momentId), {
        reactionCount: 2
      })
    );
  }
});

test('a moment reaction requires a moment that still exists', async () => {
  await assertFails(setDoc(doc(ownerDb(), 'reactions', 'orphan-moment-reaction'), {
    reactorId: ownerId,
    isMomentReaction: true,
    momentId: 'missing-moment',
    isPublished: false
  }));
  await seedMoment('moments', 'live-moment');
  await assertSucceeds(setDoc(doc(ownerDb(), 'reactions', 'attached-moment-reaction'), {
    reactorId: ownerId,
    isMomentReaction: true,
    momentId: 'live-moment',
    isPublished: false
  }));
});

test('a verified user can increment a moment guard and cannot store anything else', async () => {
  await assertSucceeds(setDoc(doc(ownerDb(), 'momentGuards', 'live-moment'), { revision: 1 }));
  await assertFails(setDoc(doc(ownerDb(), 'momentGuards', 'live-moment'), { revision: 2, note: 'nope' }));
  await assertFails(setDoc(doc(anonDb(), 'momentGuards-local', 'live-moment'), { revision: 1 }));
  await assertFails(deleteDoc(doc(ownerDb(), 'momentGuards', 'live-moment')));
});

test('logged-out user cannot set reactionCount on moments-local', async () => {
  await seedMoment('moments-local', 'public-moment-count');
  await assertFails(
    updateDoc(doc(anonDb(), 'moments-local', 'public-moment-count'), {
      reactionCount: 999,
      updatedAt: '2024-02-01'
    })
  );
});

test('owner cannot write ageConfirmedAt on user data', async () => {
  const ref = doc(ownerDb(), 'userData_local', ownerId);
  await assertFails(setDoc(ref, {
    ageConfirmedAt: Timestamp.fromDate(new Date('2024-01-01T00:00:00Z'))
  }));
  await seedAgeConfirmation('userData_local');
  await assertFails(updateDoc(ref, {
    ageConfirmedAt: Timestamp.fromDate(new Date('2024-02-01T00:00:00Z'))
  }));
  await assertSucceeds(setDoc(ref, { twitchChannel: 'nightbot' }, { merge: true }));
});
