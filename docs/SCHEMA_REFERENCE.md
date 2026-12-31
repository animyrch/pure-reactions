# Schema Reference

This document defines the canonical data schemas used across Pure Reactions for Firestore and Algolia. Use this as the single source of truth when implementing features to avoid schema mismatches.

---

## Firestore Collections

### `reactions` (COLLECTION_REACTION_BINOMES)

The main collection for reaction videos.

#### Core Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `reactionVideoId` | string | Yes | YouTube video ID of the reaction |
| `reactionVideoTitle` | string | Yes | Title of the reaction video, copied from YouTube |
| `customReactionTitle` | string | No | Optional title for cards, the reaction page heading, and the SEO title (`<title>`, Open Graph, Twitter). Empty or missing keeps `reactionVideoTitle`. YouTube sync does not write this field |
| `reactionVideoAuthor` | string | No | YouTube channel handle for the reaction video (e.g., `@channel`) |
| `originalVideoId` | string | Yes | Platform-native ID of the original content (YouTube ID or TikTok video ID) |
| `originalVideoTitle` | string | Yes | Title of the original video |
| `originalVideoAuthor` | string | No | Platform-native creator handle for the original video |
| `originalVideoAuthorHandle` | string | No | Platform-native creator handle/unique ID for the original video |
| `originalVideoAuthorUrl` | string | No | Canonical profile URL for the original creator. TikTok values are `https://www.tiktok.com/@handle` |
| `originalVideoDescription` | string | No | Normalized description or caption for the original video |
| `originalVideoThumbnailUrl` | string | No | Canonical thumbnail/poster URL for the original video |
| `originalVideoThumbnailWidth` | number | No | Thumbnail width when known |
| `originalVideoThumbnailHeight` | number | No | Thumbnail height when known |
| `originalVideoUrl` | string | No | Canonical public URL of the original video. TikTok values are `https://www.tiktok.com/@handle/video/{id}` built from the handle and video id |
| `originalVideoSlug` | string | No | SEO-friendly canonical slug for the original video (format: `{title-slugified}-{author-slugified}`) |
| `originalVideoProviderName` | string | No | Source platform display name (for example `YouTube`, `TikTok`) |
| `originalVideoProviderUrl` | string | No | Source platform base URL |
| `originalVideoPlatform` | string | No | Original platform identifier: `youtube` or `tiktok` (defaults to `youtube` when omitted) |
| `slug` | string | No | URL-friendly identifier (falls back to doc ID) |
| `isPublished` | boolean | Yes | Visibility status (true = public, false = draft/unlisted) |
| `createdAt` | Timestamp | Yes | Document creation timestamp |
| `updatedAt` | Timestamp | Yes | Last update timestamp |

#### Timeline & Playback Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `timelines` | object/array | No | Synchronization timeline data (supports legacy object and new array formats) |
| `configs` | object | No | Playback configuration (volume, speed, pause points) |
| `overlayVisibilityTimeline` | array[object] | No | Unified overlay timeline snapshots. Each entry is `{ t: number, visible: boolean, primary: "original" \| "reaction" }`. Legacy entries may omit `primary` and are normalized using carry-forward + `fullscreenPrimaryVideo`. |
| `fullscreenPrimaryVideo` | string | No | Static overlay fallback primary video (`original` or `reaction`) used when no overlay cue exists and as default for first overlay cue. |
| `state` | string | No | Playback state for recording sessions |

#### Metadata Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `tags` | array[string] | No | Categorization tags |
| `description` | string | No | Description or notes |
| `duration` | number | No | Video duration in seconds |
| `reactionWatchDurationSeconds` | number/null | No | This reaction video's watch window in seconds, after start and finish. Written when the reaction is published or edited, and when media duration arrives. Playlist totals add these windows. `null` means the reaction duration is not known yet |
| `watchDurationSeconds` | number/null | No | Watch time shown on the card, in whole seconds. A normal reaction, moment, or queue item stores its reaction window. A remix stores the original time that is actually played. A playlist card stores the playlist total. `null` means it is not known yet |
| `thumbnailUrl` | string | No | Custom thumbnail URL (if not using YouTube default) |

#### Enriched Metadata Fields

Optional enrichment payloads populated by the server-side metadata enrichment flow.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `youtube.meta` | object | No | Enriched metadata for the reaction video's YouTube source |
| `youtube.meta.videoId` | string | No | Canonical YouTube video ID for the reaction |
| `youtube.meta.title` | string | No | Enriched reaction title from YouTube |
| `youtube.meta.description` | string | No | Enriched reaction description from YouTube |
| `youtube.meta.thumbnail` | string | No | Best-fit YouTube thumbnail URL for the reaction |
| `youtube.meta.publishedAt` | string | No | ISO timestamp from the YouTube API |
| `youtube.meta.durationSeconds` | number | No | Reaction duration derived from YouTube ISO duration |
| `lastEnrichedAt` | Timestamp | No | Last time the reaction-side YouTube metadata was refreshed |
| `originalYoutube.meta` | object | No | Enriched metadata for the original video when the original platform is YouTube |
| `originalYoutube.meta.videoId` | string | No | Canonical YouTube video ID for the original |
| `originalYoutube.meta.title` | string | No | Enriched original title from YouTube |
| `originalYoutube.meta.description` | string | No | Enriched original description from YouTube |
| `originalYoutube.meta.thumbnail` | string | No | Best-fit YouTube thumbnail URL for the original |
| `originalYoutube.meta.publishedAt` | string | No | ISO timestamp from the YouTube API |
| `originalYoutube.meta.durationSeconds` | number | No | Original duration derived from YouTube ISO duration |
| `originalYoutube.lastEnrichedAt` | Timestamp | No | Last time the original-side YouTube metadata was refreshed |
| `originalTikTok.meta` | object | No | Enriched metadata for the original video when the original platform is TikTok |
| `originalTikTok.meta.videoId` | string | No | Canonical TikTok video ID for the original |
| `originalTikTok.meta.title` | string | No | Enriched TikTok caption/title for the original |
| `originalTikTok.meta.description` | string | No | Normalized TikTok description/caption text |
| `originalTikTok.meta.authorName` | string | No | Creator display name from TikTok oEmbed |
| `originalTikTok.meta.authorHandle` | string | No | Creator handle from TikTok oEmbed |
| `originalTikTok.meta.authorUrl` | string | No | Creator profile URL from TikTok oEmbed |
| `originalTikTok.meta.thumbnail` | string | No | Poster thumbnail URL from TikTok oEmbed |
| `originalTikTok.meta.thumbnailWidth` | number | No | Poster thumbnail width |
| `originalTikTok.meta.thumbnailHeight` | number | No | Poster thumbnail height |
| `originalTikTok.meta.providerName` | string | No | Source platform name (`TikTok`) |
| `originalTikTok.meta.providerUrl` | string | No | Source platform URL (`https://www.tiktok.com`) |
| `originalTikTok.meta.embedType` | string | No | Embed type returned by TikTok oEmbed |
| `originalTikTok.meta.embedHtml` | string | No | Raw embed HTML returned by TikTok oEmbed |
| `originalTikTok.meta.embedProductId` | string | No | TikTok embed product/video ID |
| `originalTikTok.meta.canonicalUrl` | string | No | Canonical TikTok video URL used for enrichment |
| `originalTikTok.lastEnrichedAt` | Timestamp | No | Last time the original-side TikTok metadata was refreshed |

**Platform note**: `originalYoutube.*` is only expected when the original content is on YouTube. `originalTikTok.*` is only expected when the original content is on TikTok. Both platforms should populate the normalized top-level `originalVideo*` fields above so the interface can stay platform-agnostic.

#### User & Ownership

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `reactorId` | string | No | Reactor's Firebase Auth user ID |
| `reactorDisplayName` | string | No | Reactor's display name (from Auth profile) |

#### Moments fields (on `reactions`)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `isMomentReaction` | boolean | No | When true, this reaction is a moment reaction (≤60s subsection) |
| `momentId` | string | No | Firestore document ID of the parent moment anchor |
| `momentOriginalTimeSeconds` | number | No | Original-content timestamp (seconds) the moment reaction must reach during its subsection |
| `sourceReactionId` | string | No | Full reaction this moment reaction was sliced from. Playback of this moment reaction links to `/reaction/{sourceReactionId}` when that reaction exists and is not itself a moment reaction |

**Publishing rule:** moment reactions cannot publish unless subsection duration ≤ 60s and synchronized original playback reaches `momentOriginalTimeSeconds` at least once within `[offsetStartTime, reactionFinishTime]`. Enforced client-side via `validateMomentReaction`.

---

### `moments` (COLLECTION_MOMENTS)

Discoverable emotional/event anchors on original content. A moment is not a clip; it is a shared timestamp reference that many moment reactions can attach to.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `title` | string | Yes | Human-readable moment title (e.g. "Will Ramos Snorting Scream") |
| `slug` | string | No | URL-friendly identifier (falls back to doc ID in routes) |
| `originalVideoId` | string | Yes | Platform-native ID of the original video |
| `originalVideoPlatform` | string | No | `youtube` or `tiktok` (default `youtube`) |
| `originalVideoTitle` | string | Yes | Snapshot title for discovery UI |
| `originalVideoAuthor` | string | No | Creator/channel label snapshot |
| `originalVideoSlug` | string | No | SEO-friendly canonical slug for the original video (format: `{title-slugified}-{author-slugified}`) |
| `originalVideoUrl` | string | No | Canonical original URL. TikTok values use `https://www.tiktok.com/@handle/video/{id}` |
| `momentTimeSeconds` | number | Yes | Anchor time in original content (seconds) |
| `tags` | array[string] | No | Discovery tags/categories |
| `reactionCount` | number | No | Denormalized count of published moment reactions (maintained on publish/unpublish) |
| `creatorId` | string | Yes | Firebase Auth UID of creator |
| `creatorDisplayName` | string | No | Creator display name snapshot |
| `createdAt` | Timestamp | Yes | Creation timestamp |
| `updatedAt` | Timestamp | Yes | Last update timestamp |

**Note:** Moments do not have `isPublished`; they are visible in discovery immediately after creation. The owner can delete a moment from its page, or from See Your Moments, when no published moment reaction points at it. The owner's unpublished moment reactions on that moment are deleted with it. Another person's moment reaction, published or not, keeps the moment. Stored `reactionCount` does not decide. Deletion rechecks those reactions in the same transaction as the delete. Creating or publishing a moment reaction increments `revision` on `momentGuards/{momentId}` and is rejected if the moment is already gone.

### `momentGuards` (suffix follows `moments`)

One document per moment. Its id is the moment id. It exists so a reaction create contends with moment deletion.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `revision` | number | Yes | Incremented by a verified user when they create or publish a moment reaction on this moment |

---

### `userData` (COLLECTION_USER_DATA)

User-specific data and preferences.

**Document ID:** Firebase Auth UID (`userId`)

#### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `bookmarks` | array[string] | No | Array of reaction IDs bookmarked by user |
| `follows` | array[string] | No | Array of reactor user IDs the user follows |
| `displayName` | string | No | Optional display name (if stored in Firestore) |
| `email` | string | No | Optional email (if stored in Firestore) |
| `createdAt` | Timestamp | No | Optional creation timestamp |
| `updatedAt` | Timestamp | No | Optional last update timestamp |

**Note**: Core account profile data (email, display name) primarily lives in Firebase Authentication.

---

### `playlists` (COLLECTION_PLAYLISTS)

User-created playlists of reactions.

#### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `reactionBinomeIds` | array[string] | Yes | Array of reaction document IDs in playlist |
| `watchDurationSeconds` | number/null | No | Sum of each member's reaction watch window, rounded per member. Written when membership changes or a member's start, finish, or duration changes. `null` until every filled slot has a known reaction duration |
| `originalVideoIds` | array[string] | Yes | Legacy aligned array of original video IDs. New playlist docs keep it in sync with `sequenceItems` for backward compatibility. |
| `sequenceItems` | array[object] | No | Canonical ordered snapshot for playlist playback/recording. Preserves duplicates and mixed YouTube/TikTok sources. |
| `sequenceItems[].id` | string | No | Deterministic local item identifier for rendering and ordering |
| `sequenceItems[].sourceType` | string | No | Source descriptor: `youtube-video`, `youtube-playlist`, or `tiktok-video` |
| `sequenceItems[].sourceIndex` | number | No | Index of the user-entered source element that produced this item |
| `sequenceItems[].playlistItemIndex` | number/null | No | Index inside the expanded YouTube playlist source when applicable |
| `sequenceItems[].originalVideoId` | string | No | Platform-native original video ID for the sequence slot |
| `sequenceItems[].originalVideoPlatform` | string | No | `youtube` or `tiktok` |
| `sequenceItems[].originalVideoUrl` | string | No | Canonical original URL used by recorder/playback. TikTok values use `https://www.tiktok.com/@handle/video/{id}` |
| `sequenceItems[].youtubePlaylistId` | string | No | Source YouTube playlist ID when the item came from an expanded playlist |
| `sequenceItems[].title` | string | No | Optional snapshot title for playlist UI |
| `sequenceItems[].channelTitle` | string | No | Optional snapshot creator/channel label for playlist UI |
| `sequenceItems[].thumbnailUrl` | string | No | Optional snapshot thumbnail for playlist UI |
| `userId` | string | Yes | Creator's user ID |
| `youtubePlaylistId` | string | No | Legacy reference to a source YouTube playlist when applicable |
| `title` | string | No | Optional playlist title (legacy) |
| `description` | string | No | Optional playlist description (legacy) |
| `slug` | string | No | URL-friendly identifier |
| `createdAt` | Timestamp | Yes | Creation timestamp |
| `updatedAt` | Timestamp | No | Last update timestamp |

**Note**: Playlists do NOT have an `isPublished` field.
**Legacy**: Older playlists may store `reactions` instead of `reactionBinomeIds` and may omit `sequenceItems` entirely. New code should prefer `sequenceItems` when present and fall back to `originalVideoIds` only for legacy reads.

---

### `youtubePlaylistCache` (COLLECTION_YOUTUBE_PLAYLIST_CACHE)

Server-only catalog of a YouTube playlist, keyed by YouTube playlist id. `GET /api/youtube/playlist/[id]` reads it before calling the YouTube Data API. Client Firestore rules deny every read and write. The Admin SDK is the only writer.

A stored page is reused at any age. Nothing refreshes it on a timer. A future reactor-controlled refresh replaces these documents.

The manifest document id is the YouTube playlist id. Pages live in the `pages` subcollection. The first page is `page-first`. Any later page id is `page-` plus the first 32 hex characters of the SHA-256 of YouTube's `pageToken`.

#### Manifest fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `playlistId` | string | Yes | YouTube playlist id. Matches the document id |
| `playlistTitle` | string | No | Playlist title from `playlists.list`. Empty when YouTube has no title |
| `titleFetchedAt` | number | No | Epoch milliseconds of the title lookup. Absent until that lookup succeeds |
| `fetchedAt` | number | No | Epoch milliseconds of the latest stored page |
| `updatedAt` | number | No | Epoch milliseconds of the latest manifest write |
| `complete` | boolean | No | True once a stored page has no further `nextPageToken`. Stays true after that |

#### `pages` fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `status` | string | Yes | `pending` while a fetch holds the lock, then `ready` |
| `pageToken` | string | Yes | YouTube page token. Empty for the first page |
| `nextPageToken` | string | No | Token for the following page. Empty on the last page |
| `items` | array[object] | Yes | Trimmed playlist entries for this page, at most 50 |
| `items[].videoId` | string | Yes | YouTube video id |
| `items[].title` | string | No | Video title snapshot |
| `items[].channelTitle` | string | No | Channel name snapshot |
| `items[].thumbnailUrl` | string | No | One thumbnail URL. The route copies it onto the snippet thumbnail sizes the UI already reads |
| `items[].itemId` | string | No | YouTube playlist item id when YouTube sent one |
| `fetchedAt` | number | No | Epoch milliseconds when this page was stored |
| `lockedAt` | number | No | Epoch milliseconds of an in-flight fetch lock. `0` after the page is ready |
| `lockId` | string | No | Lock owner. Empty after the page is ready |

---

### `youtubeCommentCache` (COLLECTION_YOUTUBE_COMMENT_CACHE)

Server-only preview of YouTube's top comments, keyed by YouTube video id. `GET /api/youtube/comments/[videoId]` reads it before calling the YouTube Data API. Client Firestore rules deny every read and write. The Admin SDK is the only reader and writer. The browser never queries this collection. It calls the comments route.

The route calls `commentThreads.list` only when the video id is already `reactionVideoId` on a published reaction, or `originalVideoId` on a published reaction whose original platform is YouTube. `isPublished` must be `true`. A draft returns an empty preview and is not stored. A missing `originalVideoPlatform` counts as YouTube.

A fresh `ok` snapshot lasts one day. `empty` and `commentsDisabled` last seven days. `error` lasts ten minutes. Expiry is `expiresAt`. Nothing refreshes the document on a timer. The next request after `expiresAt` fetches YouTube again when the id is still on a published reaction.

The document id is the YouTube video id.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `videoId` | string | Yes | YouTube video id. Matches the document id |
| `status` | string | Yes | `pending` while a fetch holds the lock, then `ready` |
| `outcome` | string | Yes on ready | `ok`, `empty`, `commentsDisabled`, or `error` |
| `comments` | array[object] | Yes on ready | At most 10 plain-text top-level comments. Empty unless `outcome` is `ok` |
| `comments[].threadId` | string | Yes | YouTube comment thread id |
| `comments[].commentId` | string | Yes | YouTube comment id |
| `comments[].authorDisplayName` | string | Yes | Author name shown on the card |
| `comments[].authorProfileUrl` | string | No | Author channel URL. Omitted when YouTube did not send one |
| `comments[].authorAvatarUrl` | string | No | Author avatar URL. Omitted when YouTube did not send one |
| `comments[].textDisplay` | string | Yes | Plain-text comment body |
| `comments[].publishedAt` | string | No | ISO timestamp |
| `comments[].updatedAt` | string | No | ISO timestamp |
| `comments[].likeCount` | number | Yes | Like count from YouTube. `0` when missing |
| `comments[].replyCount` | number | Yes | Reply count from YouTube. `0` when missing |
| `canonicalVideoUrl` | string | Yes on ready | `https://www.youtube.com/watch?v={videoId}` |
| `sectionActionUrl` | string | Yes on ready | The same watch URL with `&lc=comments` |
| `fetchedAt` | number | Yes on ready | Epoch milliseconds of the YouTube call |
| `expiresAt` | number | Yes on ready | Epoch milliseconds when this snapshot stops being fresh |
| `errorKind` | string | No | `quota`, `timeout`, or `upstream` on an error snapshot. Never sent to the browser |
| `lockedAt` | number | No | Epoch milliseconds of an in-flight fetch lock. `0` after the snapshot is ready |
| `lockId` | string | No | Lock owner. Empty after the snapshot is ready |

The route rebuilds each comment's outbound thread URL from `videoId` and `commentId`. That URL is not stored.

---

### `tiktokMetadataCache` (COLLECTION_TIKTOK_METADATA_CACHE)

Server-only copy of a successful TikTok oEmbed answer, keyed by TikTok video id. `GET /api/original-video/metadata` reads it before calling `https://www.tiktok.com/oembed` when `platform` is `tiktok`. Client Firestore rules deny every read and write. The Admin SDK is the only reader and writer. The browser never queries this collection. It calls the metadata route.

This lookup happens while a creator is still pasting a link, before a reaction exists, so it is not limited to published reactions. The watch URL is still checked first: only `https://www.tiktok.com/@handle/video/{id}` is sent to TikTok. A failed oEmbed response is not stored, and the upstream body is never written.

A fresh `ok` snapshot lasts one day. Expiry is `expiresAt`. Nothing refreshes the document on a timer. The next request after `expiresAt` calls TikTok again. When Firebase Admin is not configured, the route calls TikTok directly and stores nothing.

The document id is the TikTok video id.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `videoId` | string | Yes | TikTok video id. Matches the document id |
| `status` | string | Yes | `pending` while a fetch holds the lock, then `ready` |
| `outcome` | string | Yes on ready | `ok`. Failures are not stored |
| `canonicalUrl` | string | Yes on ready | `https://www.tiktok.com/@handle/video/{id}` that was fetched |
| `meta` | object | Yes on ready | The same filtered oEmbed fields stored on `originalTikTok.meta` |
| `fetchedAt` | number | Yes on ready | Epoch milliseconds when TikTok was called |
| `expiresAt` | number | Yes on ready | Epoch milliseconds when this answer stops being reused |
| `lockedAt` | number | No | Epoch milliseconds of an in-flight fetch lock. `0` after the snapshot is ready |
| `lockId` | string | No | Lock owner. Empty after the snapshot is ready |

---

### `rateLimits` (COLLECTION_RATE_LIMITS)

Server-only fixed-window counters for expensive routes. Client Firestore rules deny every read and write. The Admin SDK is the only reader and writer. The browser never queries this collection.

A public route counts the visitor address. A signed-in route counts the Firebase user id. The stored document id is the route bucket plus a hash, so the raw address is not stored. One document is reused for that caller and route. When the window changes, the count starts again.

A saved YouTube or TikTok answer does not count. The route spends an allowance only when it is about to call YouTube or TikTok. Signed-in delete, enrich, and age-confirmation calls count after the login token is valid. `GET /api/admin/stats` uses the `admin-stats` bucket after its credential is valid: thirty calls an hour for each allowed Firebase UID, and thirty for the shared bearer token. The route stores nothing except that counter. Account deletion removes that user's signed-in counters. Visitor counters and the shared bearer-token counter stay in place.

If the counter cannot be read, the request continues. A caller over the allowance receives HTTP 429.

Account export is the exception to the fixed window. `POST /api/account/export` takes a two-minute `exportLeaseUntil` on `account-export` before it reads the account. Overlapping requests cannot all pass while that lease is current. The 24-hour `lastExportAt` stamp is written only after the file is built. A failed export removes the lease and leaves a completed stamp in place. An expired lease can be replaced without clearing that stamp. The account owner cannot read or write this document. User documents do not keep an export stamp. The export deletes a leftover `userData.lastExportAt` and omits it from the file.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `bucket` | string | Yes | Route name, such as `youtube-comments`, `account-export`, or `admin-stats` |
| `count` | number | Yes for fixed windows | Calls already allowed in the current window |
| `windowStart` | number | Yes for fixed windows | Epoch milliseconds when this window began |
| `lastExportAt` | number | After a successful export | Epoch milliseconds when the export file was built. A second export waits 24 hours from this stamp |
| `exportLeaseAt` | number | While an export is in progress | Epoch milliseconds when this request took the in-progress lease |
| `exportLeaseUntil` | number | While an export is in progress | Epoch milliseconds when the in-progress lease expires. Two minutes after `exportLeaseAt` |
| `updatedAt` | number | Yes | Epoch milliseconds of the latest allowed call |

---

### `queues` (COLLECTION_QUEUES)

Temporary playback queues for sequential viewing.

#### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slug` | string | Yes | Queue identifier (also used as document ID) |
| `title` | string | Yes | Queue title |
| `description` | string | No | Queue description |
| `items` | array[object] | Yes | Ordered queue items ({ type: 'reaction' | 'playlist', id: string }) |
| `ownerId` | string | Yes | Owner's user ID |
| `ownerName` | string | No | Owner display name |
| `createdAt` | Timestamp | Yes | Creation timestamp |
| `updatedAt` | Timestamp | Yes | Last update timestamp |
| `expiresAt` | Timestamp | No | Optional expiration timestamp (if used) |

**Legacy**: Older queues may store `reactions`, `currentIndex`, or `autoplay`.

---

### `youtubeChannelClaims` (COLLECTION_YOUTUBE_CHANNEL_CLAIMS)

Manual verification claims for YouTube channels. Document IDs are deterministic: `{youtubeChannelId}__{userId}`.

#### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `userId` | string | Yes | Firebase Auth user ID submitting the claim |
| `youtubeChannelId` | string | Yes | YouTube channel identifier being claimed (channel handle when ID is unavailable in V1) |
| `youtubeChannelUrl` | string | No | YouTube channel URL for reference |
| `verificationToken` | string | Yes | Token placed in the claimant's YouTube video description |
| `verificationVideoUrl` | string | Yes | Link to the verification video |
| `status` | string | Yes | `pending` \| `approved` \| `rejected` |
| `createdAt` | Timestamp | Yes | Claim creation timestamp |
| `expiresAt` | Timestamp | Yes | When the verification token expires |
| `reviewNotes` | string | No | Admin-only review notes |

---

### `youtubeChannelVerifications` (COLLECTION_YOUTUBE_CHANNEL_VERIFICATIONS)

Public verification state for YouTube channels. Document IDs are the channel identifier (handle in V1).

#### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `status` | string | Yes | `approved` (future: other states) |
| `approvedAt` | Timestamp | No | When the claim was approved |
| `claimId` | string | No | Claim document ID that triggered verification |

## Algolia Index

### `reactions` Index (ALGOLIA_REACTIONS_INDEX)

Minimal, cost-optimized search index for reactions.

#### Indexed Fields

| Field | Type | Searchable | Retrievable | Description |
|-------|------|------------|-------------|-------------|
| `objectID` | string | No | Yes | Firestore document ID |
| `reactionVideoId` | string | No | Yes | YouTube video ID (reaction) |
| `customReactionTitle` | string | Yes | Yes | Optional card title. Search cards use it when it is filled in |
| `reactionVideoTitle` | string | Yes | Yes | Title of reaction video (primary search field) |
| `originalVideoId` | string | No | Yes | YouTube video ID (original) |
| `originalVideoTitle` | string | Yes | Yes | Title of original video (secondary search field) |
| `playlistId` | string | No | Yes | Playlist document ID when the reaction belongs to a playlist, used to preserve playlist navigation semantics in search results |
| `isMomentReaction` | boolean | No | Yes | True when the published reaction is a moment reaction, so search cards can use moment theming instead of a normal reaction card |
| `momentId` | string | No | Yes | Parent moment document ID. Search and home cards link moment reactions to `/moments/{momentId}/reaction/{reactionId}` |
| `remixMode` | boolean | No | Yes | True when the published reaction is a remix. Search and home cards badge it and keep the link on `/reaction/{reactionId}` |
| `watchDurationSeconds` | number | No | Yes | Stored card watch time in whole seconds. Home and search read this instead of recomputing timelines. Omitted until it is known |
| `reactionVideoAuthor` | string | Yes | Yes | Reactor's YouTube channel handle (tertiary search field) |
| `tags` | array[string] | Yes | Yes | Categorization tags (filterable) |
| `slug` | string | No | Yes | URL-friendly identifier |
| `createdAt` | number | No | Yes | Timestamp in milliseconds (for sorting) |
| `updatedAt` | number | No | Yes | Last update timestamp |

#### Searchable Attributes (in priority order)

1. `customReactionTitle` (highest priority)
2. `reactionVideoTitle`
3. `originalVideoTitle`
4. `reactionVideoAuthor`
5. `tags`

#### Attributes for Faceting

- `reactionVideoAuthor` (searchable facet)
- `tags` (searchable facet)

#### Custom Ranking

- `desc(createdAt)` - Most recent reactions ranked higher

#### Intentionally EXCLUDED from Index

To minimize cost and payload size:

- `timelines` - Large arrays, not needed for search
- `configs` - Playback settings, not searchable
- `description` - Long text, not indexed
- `thumbnailUrl` - Derivable from video IDs
- `state` - Recording session data, temporary
- `reactorId` / `reactorDisplayName` - Privacy, not needed for search
- `duration` - Raw media duration. The stored card value `watchDurationSeconds` is retrieved instead, because start, finish, remix skips, and playlist totals are not derivable from the search payload

`playlistId` is intentionally retained even though it is not searchable because shared card components use it to route playlist-backed reactions into the playlist playback experience.

`isMomentReaction` and `momentId` are retained for the same reason. Published moment reactions stay in the reactions index, and shared cards use these fields to badge them as moments and open `/moments/{momentId}/reaction/{reactionId}` instead of `/reaction/{reactionId}`.

`remixMode` is retained so shared cards can badge a remix and outline it in teal. A remix still opens `/reaction/{reactionId}`. Moment and playlist identity stay ahead of remix when those fields are also set. Existing hits stay ordinary reactions until the next reactions reindex.

`watchDurationSeconds` is the thumbnail watch time already calculated on the reaction. Search does not receive timelines or start/finish configs. Existing hits omit the badge until the next reactions reindex after the stored field is written.

#### Indexing Rules

- **Only `isPublished === true` reactions** are indexed
- Index updated on:
  - Reaction created and published
  - Reaction updated (if published)
  - Reaction unpublished (removed from index)

---

## Firebase Realtime Database

### Shared Sessions (`sharedSessions/{sessionId}`)

Real-time co-watching sessions.

#### Structure

```javascript
{
  reactorId: string,        // Firebase Auth UID of the session host
  activeReactionDocumentId: string, // Current reaction document being watched
  originalVideoId: string,  // Current original video ID
  originalVideoPlatform: string, // 'youtube' | 'tiktok'
  originalVideoUrl: string, // Canonical original video URL when known
  state: string,            // 'waiting' | 'playing' | 'paused' | 'ended'
  currentTime: number,      // Playback position in seconds
  duration: number,         // Original media duration in seconds
  volume: number,           // Volume level (0-100)
  playbackRate: number,     // Playback speed (0.25-2.0)
  createdAt: timestamp,     // Server timestamp
  lastUpdated: timestamp,   // Server timestamp
  viewers: {                // Anonymous presence slots. Keys are random 32-char hex ids.
    [slotId]: {
      joinedAt: timestamp,
      name: string,          // Always "Anonymous Viewer"
      isActive: boolean
    }
  }
}
```

### Session viewer owners (`sessionViewerOwners/{sessionId}/{uid}/{index}`)

Unreadable claim that ties one public presence slot to the signed-in account that created it. `index` is `"0"` through `"2"`. The value is the public slot id (`^[0-9a-f]{32}$`). Clients cannot read this path. The public `viewers` map does not contain the account id.

#### Access Pattern

- Reads are public for anyone with the share URL.
- Session writes require `auth.uid === reactorId`.
- A viewer writes `sessionViewerOwners/{sessionId}/{auth.uid}/{index}` with the new slot id only while `sharedSessions/{sessionId}` exists and that index is empty, then writes `sharedSessions/{sessionId}/viewers/{slotId}`.
- The public slot id must match `^[0-9a-f]{32}$`. The viewer write is allowed only when one of that account's three indexes stores the same id.
- Realtime Database rules cannot count children. The three indexes are the cap. A fourth index is rejected, and an existing index cannot be overwritten. A claim can be deleted only after its public viewer row is gone, so replacing an index cannot leave an extra viewer behind.
- Only that same account can remove its public slot and its owner claim. Deleting the claim stays allowed after the session node is gone.
- The session host can delete the whole `sessionViewerOwners/{sessionId}` node while the session still exists. Expired-session cleanup does that before it deletes the session.

---

## Common Patterns & Conventions

### Timestamps

- Use Firestore `serverTimestamp()` for `createdAt` and `updatedAt`
- Algolia stores timestamps as **milliseconds** (number)
- Realtime DB uses Firebase server timestamps

### Boolean Flags

- Use consistent naming: `isPublished`, `isPublic`, `isActive`, etc.
- Default to `false` when not specified
- **Important**: The app uses `isPublished` for visibility, NOT `isPublic`

### IDs & References

- Document IDs: Auto-generated by Firestore or custom slugs
- YouTube IDs: Always 11 characters (e.g., `dQw4w9WgXcQ`)
- TikTok video IDs: Numeric platform IDs, typically 15-20 digits
- User IDs: Firebase Auth UIDs
- Slugs: Lowercase, hyphenated, URL-safe strings

### Arrays vs Objects

- Modern fields use **arrays** (e.g., `tags`, `bookmarks`, `reactions`)
- Legacy timeline data may be in **object** format (support both)
- When adding new fields, prefer arrays for lists

### Visibility & Privacy

- Use `isPublished` to control visibility
- `isPublished: true` = public, searchable, indexed
- `isPublished: false` = draft/unlisted, not indexed (direct-link access allowed)
- Playlists and queues currently have no visibility flag (considered public if accessible)

---

## Migration Notes

### Timeline Format Evolution

**Legacy format** (object):
```javascript
timelines: {
  state: { /* ... */ },
  volume: { /* ... */ }
}
```

**Modern format** (array):
```javascript
timelines: [
  { t: 0, type: 'state', value: 'playing' },
  { t: 5.2, type: 'volume', value: 80 }
]
```

Helper functions in `lib/helpers/reaction.js` auto-detect and handle both formats.

---

## Validation Rules

### Required Field Combinations

**Minimum for a valid reaction:**
- `reactionVideoId` + `reactionVideoTitle`
- `originalVideoId` + `originalVideoTitle`
- `isPublished` (explicitly set)
- `createdAt` + `updatedAt`

**Minimum for Algolia indexing:**
- All of the above, plus:
- `isPublished === true`
- Valid `objectID` (Firestore doc ID)

---

## Usage Examples

### Querying Published Reactions (Firestore)

```javascript
import { collection, query, where, orderBy, getDocs } from 'firebase/firestore/lite';

const q = query(
  collection(db, 'reactions'),
  where('isPublished', '==', true),
  orderBy('createdAt', 'desc')
);
const snapshot = await getDocs(q);
```

### Searching Reactions (Algolia)

```javascript
import { getSearchProvider } from '#lib/services/search/index.js';

const provider = getSearchProvider();
const results = await provider.search('metal reaction', {
  index: 'reactions'
});
```

### Creating a Reaction (Firestore)

```javascript
import { collection, addDoc, serverTimestamp } from 'firebase/firestore/lite';

const docRef = await addDoc(collection(db, 'reactions'), {
  reactionVideoId: 'abc123',
  reactionVideoTitle: 'My Reaction',
  originalVideoId: 'xyz789',
  originalVideoTitle: 'Original Video',
  originalVideoPlatform: 'youtube',
  reactionVideoAuthor: '@mychannel',
  isPublished: false, // Start as draft
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp()
});
```

---

## Anti-Patterns (Common Mistakes)

❌ **Don't use `isPublic`** - The field is `isPublished`

❌ **Don't index unpublished reactions** - Only `isPublished === true` should be in Algolia

❌ **Don't include large data in Algolia** - Keep `timelines`, `configs`, `description` out

❌ **Don't assume playlists have `isPublished`** - They don't have this field

❌ **Don't hardcode index names** - Use `ALGOLIA_REACTIONS_INDEX` constant

❌ **Don't forget timestamps** - Always set `createdAt` and `updatedAt`

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.40 | 2026-12-31 | The Sunday train overview is no longer in the app. `/admin` and `GET /api/admin/work` are removed, and the `admin-work` allowance is no longer written |
| 1.39 | 2026-12-31 | `GET /api/admin/work` refuses a private repository. A warm server reuses the last successful read for ten minutes without `WORK_GITHUB_TOKEN`, and for one minute with it. A preview label longer than 63 characters is omitted. The Sunday train head has to belong to the configured repository |
| 1.38 | 2026-12-31 | `momentGuards` (same suffix as `moments`) stores `revision`. A verified user increments it when creating or publishing a moment reaction. Moment deletion reads that document, the moment, and its reactions in one transaction, and deletes the owner's unpublished drafts with the moment. A moment reaction whose moment no longer exists is rejected |
| 1.37 | 2026-12-17 | `GET /api/admin/work` adds `conflicts` on the train and on each open slice. It is true only when GitHub reports `mergeable_state` `dirty`. The route still stores nothing |
| 1.36 | 2026-12-17 | An owner can delete a moment when no published moment reaction points at it. The owner's unpublished moment reactions on that moment are deleted with it. Another person's moment reaction keeps the moment. Stored `reactionCount` does not decide |
| 1.35 | 2026-12-17 | `preview_url` on `GET /api/admin/work` is the branch deploy, `https://<branch>--<site>.netlify.app`, plus an optional `path` from the train status. The route still stores nothing |
| 1.34 | 2026-12-15 | `GET /api/admin/work` reads the open Sunday train from GitHub and stores nothing of its own. The response is the public train, so it does not use the stats admin allowlist. Its allowance is the `admin-work` bucket on the existing `rateLimits` collection |
| 1.33 | 2026-12-02 | Moment playback links to `sourceReactionId` when that reaction exists and is not itself a moment reaction. The source does not have to be published |
| 1.32 | 2026-11-21 | A moment reaction may store `sourceReactionId`, the full reaction it was sliced from. Moment playback links there when that reaction is published |
| 1.31 | 2026-11-12 | `GET /api/admin/stats` leaves out `emirtablet@outlook.com` |
| 1.30 | 2026-11-12 | `GET /api/admin/stats` leaves out accounts whose email contains `purereactions` |
| 1.29 | 2026-11-12 | `GET /api/admin/stats` includes `outside_reactions_published_ids` and `outside_reactions_unpublished_ids` only when `ids` asks for `published`, `unpublished`, or both |
| 1.28 | 2026-11-12 | `GET /api/admin/stats` leaves out accounts and reactions named Animy… or Demo by Admin. Those are owner channels, not outside reactions |
| 1.27 | 2026-11-12 | `GET /api/admin/stats` also returns `outside_reactions_published_ids`, the document ids of published reactions whose creator is outside |
| 1.26 | 2026-11-12 | `GET /api/admin/stats` reads account and reaction counts. It stores nothing of its own. Its allowance is the existing `admin-stats` bucket on `rateLimits` |
| 1.25 | 2026-11-09 | Account export holds a two-minute lease and writes `lastExportAt` only after the file is built. An expired lease can be replaced without clearing a completed export |
| 1.24 | 2026-11-09 | Added server-only `tiktokMetadataCache`. A successful TikTok oEmbed answer is reused until `expiresAt`, one day after it was fetched |
| 1.23 | 2026-11-09 | `sessionViewerOwners/{sessionId}/{uid}/{index}` stores one public slot id at indexes `0` through `2`. The host deletes that session's claims before deleting an expired session |
| 1.22 | 2026-11-08 | Removed `userData.lastExportAt`. Export deletes a leftover value and the file omits it. Firestore rules do not mention the key |
| 1.21 | 2026-11-08 | Account export claims a 24-hour `lastExportAt` stamp on server-only `rateLimits` before building the file. `userData.lastExportAt` is no longer the limit |
| 1.20 | 2026-11-07 | Added server-only `rateLimits` (`COLLECTION_RATE_LIMITS`). Expensive routes share one counter with a per-route allowance. Account deletion removes that user's counters |
| 1.19 | 2026-11-06 | Comment lookups call YouTube only when a published reaction already has that video id. Drafts return an empty preview and are not stored |
| 1.18 | 2026-11-06 | Added server-only `youtubeCommentCache`. The public comments route reads one snapshot per video id and calls `commentThreads.list` only for a reaction video whose snapshot is missing or stale |
| 1.17 | 2026-11-05 | TikTok `originalVideoUrl` and `originalVideoAuthorUrl` are canonical `https://www.tiktok.com/...` addresses built from the handle and video id. A stored string is not opened unless it parses as that shape |
| 1.16 | 2026-11-05 | Owning account can delete `sessionViewerOwners/{sessionId}/{slotId}` after the shared session is removed. Creating a claim still requires the session |
| 1.15 | 2026-11-05 | Shared-session `viewers` keys are random 32-char hex slot ids. Account ids live only in unreadable `sessionViewerOwners/{sessionId}/{slotId}` |
| 1.14 | 2026-11-04 | Added server-only `youtubePlaylistCache` catalog. Playlist route reads a stored YouTube page before calling the Data API. Stored pages do not expire |
| 1.13 | 2026-10-10 | Reactions store `watchDurationSeconds` for thumbnail badges. Playlist docs store the summed reaction-window total. The reactions index retrieves `watchDurationSeconds` |
| 1.12 | 2026-10-10 | Reactions index retrieves `remixMode` so remix cards can use the teal REMIX badge. Remixes stay on `/reaction/{reactionId}` |
| 1.11 | 2026-10-10 | Added optional `customReactionTitle` on reactions. Cards, the reaction page heading, and the SEO title use it only when filled in. The YouTube `reactionVideoTitle` is unchanged. The reactions index retrieves and searches the custom title |
| 1.10 | 2026-09-23 | Reactions index now retrieves `isMomentReaction` and `momentId` so published moment reactions can be badged and linked to `/moments/{momentId}/reaction/{reactionId}` |
| 1.9 | 2026-06-10 | Added `originalVideoSlug` field to `reactions` and `moments` collections for SEO-friendly canonical URLs (format: `{title-slugified}-{author-slugified}`) |
| 1.8 | 2026-05-22 | Added `moments` collection, moment reaction fields on `reactions`, discovery routes (`/moments`), and Algolia moments index env `PUBLIC_ALGOLIA_MOMENTS_INDEX` |
| 1.7 | 2026-04-22 | Documented unified overlay snapshot timeline schema (`overlayVisibilityTimeline` now stores `visible` + `primary`) and static `fullscreenPrimaryVideo` fallback semantics |
| 1.6 | 2026-04-21 | Documented Realtime Database shared-session access pattern, anonymous viewer auth, and aligned shared-session field names with the live implementation |
| 1.5 | 2026-04-18 | Added YouTube Discussion Mirror API response schema (`/api/youtube/comments/[videoId]`) — see `docs/YOUTUBE_DISCUSSION_MIRROR.md` |
| 1.4 | 2026-03-07 | Added ordered playlist `sequenceItems` snapshot schema for duplicate-safe mixed YouTube/TikTok recording and playback, plus legacy compatibility notes for `originalVideoIds` |
| 1.3 | 2026-03-07 | Added normalized original-video author/description/thumbnail/url fields, documented `originalTikTok` enrichment metadata, and extended shared-session schema with original platform/url |
| 1.2 | 2026-03-07 | Documented `originalVideoPlatform`, clarified cross-platform original IDs, and added optional `originalYoutube`/`youtube` enrichment metadata for reaction docs |
| 1.1 | 2026-01-30 | Updated user data, playlist, and queue fields; documented export timestamp |
| 1.0 | 2026-01-22 | Initial schema documentation |

---

## Maintenance

This schema reference should be updated whenever:
- New fields are added to Firestore collections
- Algolia index schema changes
- Field types or validation rules change
- New collections are created

**Maintainer**: Keep this doc in sync with actual implementation. Run schema validation tests after updates.
