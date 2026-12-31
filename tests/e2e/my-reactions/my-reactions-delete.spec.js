import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const envOrFile = (name, fallback) => {
	if (process.env[name]) return process.env[name];
	try {
		const line = readFileSync(new URL('../../../.env', import.meta.url), 'utf8')
			.split('\n')
			.find((entry) => entry.startsWith(`${name}=`));
		const value = line?.slice(name.length + 1).trim();
		if (value) return value;
	} catch {
		// CI has no local .env file.
	}
	return fallback;
};

const REACTION_COLLECTION = envOrFile('PUBLIC_FIREBASE_COLLECTION_REACTION_BINOMES', 'reactions-local');
const PLAYLIST_COLLECTION = envOrFile('PUBLIC_FIREBASE_COLLECTION_PLAYLISTS', 'playlists_local');
const MOMENT_COLLECTION = envOrFile('PUBLIC_FIREBASE_COLLECTION_MOMENTS', 'moments_local');

const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086';
const AUTH_PROJECT = process.env.GCLOUD_PROJECT || 'demo-pure-reactions';
const PASSWORD = 'Reactions1!';

const field = {
	str: (value) => ({ stringValue: value }),
	bool: (value) => ({ booleanValue: value }),
	int: (value) => ({ integerValue: String(value) }),
	time: (value) => ({ timestampValue: value }),
	list: (values) => ({ arrayValue: { values } })
};

async function authRequest(path, body) {
	const response = await fetch(
		`http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/${path}?key=fake-api-key`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}
	);
	const payload = await response.json().catch(() => ({}));
	return { ok: response.ok, status: response.status, payload };
}

async function signUp(page, email) {
	await page.goto('/login');
	await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
	await expect(async () => {
		await page.getByRole('button', { name: 'Sign up' }).click();
		await expect(page.getByRole('heading', { name: 'Sign Up' })).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 15000 });
	await page.getByPlaceholder('Email').fill(email);
	await page.getByPlaceholder('Password').fill(PASSWORD);
	await page.getByRole('checkbox', { name: 'I am 15 or older.' }).check();
	await page.getByRole('checkbox', { name: /I have read the Terms/ }).check();
	await page.getByRole('button', { name: 'Sign Up' }).click();
	await expect(page).toHaveURL(/\/account\/verify/, { timeout: 20000 });
}

async function verifyEmail(email) {
	await expect(async () => {
		const oobResponse = await fetch(
			`http://${AUTH_EMULATOR_HOST}/emulator/v1/projects/${AUTH_PROJECT}/oobCodes`
		);
		expect(oobResponse.ok).toBe(true);
		const oobBody = await oobResponse.json();
		const confirmation = (oobBody.oobCodes || []).find((entry) => {
			const requestType = entry.requestType || entry.request_type || '';
			return requestType === 'VERIFY_EMAIL' && JSON.stringify(entry).includes(email);
		});
		expect(confirmation, JSON.stringify(oobBody)).toBeTruthy();
		const applied = await authRequest('accounts:update', { oobCode: confirmation.oobCode });
		expect(applied.ok, JSON.stringify(applied.payload)).toBe(true);
	}).toPass({ timeout: 15000 });
}

async function signInRest(email) {
	const result = await authRequest('accounts:signInWithPassword', {
		email,
		password: PASSWORD,
		returnSecureToken: true
	});
	expect(result.ok, JSON.stringify(result.payload)).toBe(true);
	return result.payload;
}

async function markEmailVerified(localId) {
	const response = await fetch(
		`http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/projects/${AUTH_PROJECT}/accounts:update`,
		{
			method: 'POST',
			headers: {
				Authorization: 'Bearer owner',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ localId, emailVerified: true })
		}
	);
	const payload = await response.json().catch(() => ({}));
	expect(response.ok, JSON.stringify(payload)).toBe(true);
}

async function seedAgeConfirmation(userId) {
	process.env.FIRESTORE_EMULATOR_HOST ||= FIRESTORE_EMULATOR_HOST;
	const { initializeApp, getApps } = await import('firebase-admin/app');
	const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
	if (!getApps().length) initializeApp({ projectId: AUTH_PROJECT });
	const userDataCollection = envOrFile('PUBLIC_FIREBASE_COLLECTION_USER_DATA', 'userData_local');
	await getFirestore().collection(userDataCollection).doc(userId).set(
		{ ageConfirmedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00.000Z')) },
		{ merge: true }
	);
}

async function createDoc(idToken, collectionName, documentId, fields) {
	const response = await fetch(
		`http://${FIRESTORE_EMULATOR_HOST}/v1/projects/${AUTH_PROJECT}/databases/(default)/documents/${collectionName}?documentId=${encodeURIComponent(documentId)}`,
		{
			method: 'POST',
			headers: {
				Authorization: `Bearer ${idToken}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ fields })
		}
	);
	const payload = await response.json().catch(() => ({}));
	expect(response.ok, JSON.stringify(payload)).toBe(true);
	return documentId;
}

async function readDoc(collectionName, documentId) {
	const response = await fetch(
		`http://${FIRESTORE_EMULATOR_HOST}/v1/projects/${AUTH_PROJECT}/databases/(default)/documents/${collectionName}/${documentId}`
	);
	const payload = await response.json().catch(() => ({}));
	return { status: response.status, payload };
}

test('my reactions can delete a reaction or a playlist', async ({ page }) => {
	test.setTimeout(90000);
	const stamp = Date.now();
	const email = `delete-content-${stamp}@example.com`;
	const otherEmail = `delete-other-${stamp}@example.com`;
	const soloTitle = `Solo reaction ${stamp}`;
	const playlistTitle = `Playlist reaction ${stamp}`;
	const momentTitle = `Drop this moment ${stamp}`;
	const keptTitle = `Retain this moment ${stamp}`;
	const createdAt = '2026-01-01T00:00:00Z';

	await signUp(page, email);
	await verifyEmail(email);
	await page.getByRole('button', { name: 'I’ve verified my account' }).first().click();
	await expect(page).toHaveURL(/\/$/, { timeout: 20000 });
	await expect(page.getByRole('button', { name: 'Delete reaction' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Delete playlist' })).toHaveCount(0);

	const owner = await signInRest(email);
	await seedAgeConfirmation(owner.localId);
	const other = await authRequest('accounts:signUp', {
		email: otherEmail,
		password: PASSWORD,
		returnSecureToken: true
	});
	expect(other.ok, JSON.stringify(other.payload)).toBe(true);
	await markEmailVerified(other.payload.localId);
	const otherSession = await signInRest(otherEmail);

	const soloId = `solo-${stamp}`;
	const playlistId = `playlist-${stamp}`;
	const memberId = `member-${stamp}`;
	const momentId = `moment-${stamp}`;
	const momentReactionId = `moment-reaction-${stamp}`;
	const keptReactionId = `kept-reaction-${stamp}`;
	const otherReactionId = `other-reaction-${stamp}`;

	const reactionFields = (title, { playlist = '', published = false, moment = '' } = {}) => ({
		reactorId: field.str(owner.localId),
		playlistId: field.str(playlist),
		isPublished: field.bool(published),
		isMomentReaction: field.bool(Boolean(moment)),
		...(moment ? { momentId: field.str(moment) } : {}),
		reactionVideoTitle: field.str(title),
		reactionVideoId: field.str('dQw4w9WgxcQ'),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		createdAt: field.time(createdAt)
	});

	await createDoc(owner.idToken, REACTION_COLLECTION, soloId, reactionFields(soloTitle));
	await createDoc(
		owner.idToken,
		REACTION_COLLECTION,
		memberId,
		reactionFields(playlistTitle, { playlist: playlistId })
	);
	await createDoc(owner.idToken, PLAYLIST_COLLECTION, playlistId, {
		userId: field.str(owner.localId),
		reactionBinomeIds: field.list([field.str(memberId)]),
		createdAt: field.time(createdAt)
	});
	await createDoc(owner.idToken, MOMENT_COLLECTION, momentId, {
		creatorId: field.str(owner.localId),
		title: field.str('Delete moment'),
		reactionCount: field.int(2),
		createdAt: field.time(createdAt)
	});
	await createDoc(
		owner.idToken,
		REACTION_COLLECTION,
		momentReactionId,
		reactionFields(momentTitle, { published: true, moment: momentId })
	);
	await createDoc(
		owner.idToken,
		REACTION_COLLECTION,
		keptReactionId,
		reactionFields(keptTitle, { published: true, moment: momentId })
	);
	await createDoc(otherSession.idToken, REACTION_COLLECTION, otherReactionId, {
		reactorId: field.str(otherSession.localId),
		playlistId: field.str(''),
		isPublished: field.bool(false),
		reactionVideoTitle: field.str(`Other reaction ${stamp}`),
		createdAt: field.time(createdAt)
	});

	const forbidden = await page.evaluate(
		async ({ token, id }) => {
			const response = await fetch('/api/content/delete', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ kind: 'reaction', id })
			});
			return response.status;
		},
		{ token: owner.idToken, id: otherReactionId }
	);
	expect(forbidden).toBe(403);

	await page.goto('/my-reactions');
	const soloCard = page.locator('.thumbnail-card', { hasText: soloTitle });
	const playlistCard = page.locator('.thumbnail-card', { hasText: playlistTitle });
	const momentCard = page.locator('.thumbnail-card', { hasText: momentTitle });
	await expect(soloCard).toBeVisible({ timeout: 15000 });
	await expect(playlistCard).toHaveCount(0);
	await expect(momentCard).toBeVisible();
	await expect(page.getByText(keptTitle)).toBeVisible();
	await expect(soloCard.getByRole('button', { name: 'Thumbnail actions' })).toBeVisible();
	await expect(soloCard.getByRole('button', { name: 'Delete reaction' })).toHaveCount(0);

	const openDeleteFromMenu = async (card, actionName) => {
		await card.getByRole('button', { name: 'Thumbnail actions' }).click();
		await expect(card.getByRole('button', { name: actionName })).toBeVisible();
		await card.getByRole('button', { name: actionName }).click();
	};

	await openDeleteFromMenu(soloCard, 'Delete reaction');
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name: 'Delete this reaction?' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();
	await expect(soloCard).toBeVisible();

	await openDeleteFromMenu(soloCard, 'Delete reaction');
	await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByText('Reaction deleted.')).toBeVisible();
	await expect(soloCard).toHaveCount(0);

	await openDeleteFromMenu(momentCard, 'Delete reaction');
	await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(momentCard).toHaveCount(0);
	await expect(page.getByText(keptTitle)).toBeVisible();

	await page.goto('/account');
	await page.getByRole('link', { name: 'See Your Playlists' }).click();
	await expect(page).toHaveURL(/\/my-reactions\?type=playlists$/, { timeout: 15000 });
	await expect(page.getByRole('heading', { name: 'Playlists' })).toBeVisible();
	await expect(playlistCard).toBeVisible({ timeout: 15000 });
	await expect(playlistCard.getByRole('button', { name: 'Delete playlist' })).toHaveCount(0);
	await openDeleteFromMenu(playlistCard, 'Delete playlist');
	await expect(dialog.getByRole('heading', { name: 'Delete this playlist?' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByText('Playlist deleted.')).toBeVisible();
	await expect(playlistCard).toHaveCount(0);

	await expect.poll(async () => (await readDoc(REACTION_COLLECTION, soloId)).status).toBe(404);
	await expect.poll(async () => (await readDoc(REACTION_COLLECTION, memberId)).status).toBe(404);
	await expect.poll(async () => (await readDoc(PLAYLIST_COLLECTION, playlistId)).status).toBe(404);
	await expect.poll(async () => (await readDoc(REACTION_COLLECTION, momentReactionId)).status).toBe(404);
	expect((await readDoc(REACTION_COLLECTION, keptReactionId)).status).toBe(200);
	expect((await readDoc(REACTION_COLLECTION, otherReactionId)).status).toBe(200);

	const moment = await readDoc(MOMENT_COLLECTION, momentId);
	expect(moment.payload.fields?.reactionCount?.integerValue).toBe('1');
});

test('a signed-in user can delete a moment they created when it has no moment reactions', async ({ page }) => {
	test.setTimeout(90000);
	const stamp = Date.now();
	const email = `delete-empty-moment-${stamp}@example.com`;
	const emptyTitle = `Empty moment ${stamp}`;
	const filledTitle = `Filled moment ${stamp}`;
	const createdAt = new Date().toISOString();

	await signUp(page, email);
	await verifyEmail(email);
	await page.getByRole('button', { name: 'I’ve verified my account' }).first().click();
	await expect(page).toHaveURL(/\/$/, { timeout: 20000 });

	const owner = await signInRest(email);
	await seedAgeConfirmation(owner.localId);
	const emptyMomentId = `empty-moment-${stamp}`;
	const filledMomentId = `filled-moment-${stamp}`;
	const momentFields = (title, reactionCount) => ({
		creatorId: field.str(owner.localId),
		title: field.str(title),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		originalVideoUrl: field.str('https://www.youtube.com/watch?v=abcdefghijk'),
		momentTimeSeconds: field.int(12),
		reactionCount: field.int(reactionCount),
		createdAt: field.time(createdAt)
	});
	await createDoc(owner.idToken, MOMENT_COLLECTION, emptyMomentId, momentFields(emptyTitle, 0));
	await createDoc(owner.idToken, MOMENT_COLLECTION, filledMomentId, momentFields(filledTitle, 1));
	await createDoc(owner.idToken, REACTION_COLLECTION, `filled-reaction-${stamp}`, {
		reactorId: field.str(owner.localId),
		isMomentReaction: field.bool(true),
		momentId: field.str(filledMomentId),
		isPublished: field.bool(true),
		reactionVideoTitle: field.str(`Reaction on ${filledTitle}`),
		reactionVideoId: field.str('dQw4w9WgxcQ'),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		createdAt: field.time(createdAt)
	});

	await page.goto('/moments');
	const catalogueCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: emptyTitle }) });
	await expect(catalogueCard).toBeVisible({ timeout: 15000 });
	await expect(catalogueCard.getByRole('button', { name: `Delete moment: ${emptyTitle}` })).toHaveCount(0);
	await expect(catalogueCard.getByRole('button', { name: 'Add Reaction to Moment' })).toBeVisible();

	await page.goto('/account');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
	await page.getByRole('link', { name: 'See Your Moments' }).click();
	await expect(page).toHaveURL(/\/my-reactions\?type=moments$/, { timeout: 15000 });
	await expect(page.getByRole('heading', { name: 'Moments you created' })).toBeVisible();

	const emptyCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: emptyTitle }) });
	const filledCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: filledTitle }) });
	await expect(emptyCard).toBeVisible({ timeout: 15000 });
	await expect(filledCard).toBeVisible();
	await expect(emptyCard.getByRole('button', { name: `Delete moment: ${emptyTitle}` })).toBeVisible();
	await expect(filledCard.getByRole('button', { name: `Delete moment: ${filledTitle}` })).toHaveCount(0);

	await emptyCard.getByRole('button', { name: `Delete moment: ${emptyTitle}` }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name: 'Delete this moment?' })).toBeVisible();
	await expect(dialog.getByText(`${emptyTitle} will be removed, along with your unpublished reactions on it.`)).toBeVisible();
	await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByText('Moment deleted.')).toBeVisible();
	await expect(page.getByRole('heading', { name: emptyTitle })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: filledTitle })).toBeVisible();

	await expect.poll(async () => (await readDoc(MOMENT_COLLECTION, emptyMomentId)).status).toBe(404);
	expect((await readDoc(MOMENT_COLLECTION, filledMomentId)).status).toBe(200);
});

test('the owner can delete an empty moment from its page, including their unpublished draft', async ({ page }) => {
	test.setTimeout(90000);
	const stamp = Date.now();
	const email = `delete-moment-page-${stamp}@example.com`;
	const momentTitle = `Page moment ${stamp}`;
	const createdAt = new Date().toISOString();

	await signUp(page, email);
	await verifyEmail(email);
	await page.getByRole('button', { name: 'I’ve verified my account' }).first().click();
	await expect(page).toHaveURL(/\/$/, { timeout: 20000 });

	const owner = await signInRest(email);
	await seedAgeConfirmation(owner.localId);
	const momentId = `page-moment-${stamp}`;
	const draftId = `page-draft-${stamp}`;
	await createDoc(owner.idToken, MOMENT_COLLECTION, momentId, {
		creatorId: field.str(owner.localId),
		title: field.str(momentTitle),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		originalVideoUrl: field.str('https://www.youtube.com/watch?v=abcdefghijk'),
		momentTimeSeconds: field.int(12),
		reactionCount: field.int(0),
		createdAt: field.time(createdAt)
	});
	await createDoc(owner.idToken, REACTION_COLLECTION, draftId, {
		reactorId: field.str(owner.localId),
		isMomentReaction: field.bool(true),
		momentId: field.str(momentId),
		isPublished: field.bool(false),
		reactionVideoTitle: field.str(`Draft on ${momentTitle}`),
		reactionVideoId: field.str('dQw4w9WgxcQ'),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		createdAt: field.time(createdAt)
	});

	await page.goto(`/moments/${momentId}`);
	await expect(page.getByRole('heading', { name: momentTitle })).toBeVisible({ timeout: 15000 });
	await expect(page.getByText('No reactions yet. Add the first reaction for this moment.')).toBeVisible();
	await page.getByRole('button', { name: `Delete moment: ${momentTitle}` }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('heading', { name: 'Delete this moment?' })).toBeVisible();
	await expect(dialog.getByText(`${momentTitle} will be removed, along with your unpublished reactions on it.`)).toBeVisible();
	await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByText('Moment deleted.')).toBeVisible();
	await expect(page).toHaveURL(/\/moments$/, { timeout: 15000 });

	await expect.poll(async () => (await readDoc(MOMENT_COLLECTION, momentId)).status).toBe(404);
	await expect.poll(async () => (await readDoc(REACTION_COLLECTION, draftId)).status).toBe(404);
});
