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
const MOMENT_COLLECTION = envOrFile('PUBLIC_FIREBASE_COLLECTION_MOMENTS', 'moments-local');
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086';
const AUTH_PROJECT = process.env.GCLOUD_PROJECT || 'demo-pure-reactions';
const PASSWORD = 'Reactions1!';

const field = {
	str: (value) => ({ stringValue: value }),
	bool: (value) => ({ booleanValue: value }),
	int: (value) => ({ integerValue: String(value) }),
	time: (value) => ({ timestampValue: value })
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
}

test('a signed-in user can find their moment reactions from account', async ({ page }) => {
	test.setTimeout(90000);
	const stamp = Date.now();
	const email = `my-moments-${stamp}@example.com`;
	const soloTitle = `Standalone reaction ${stamp}`;
	const momentReactionTitle = `My moment reaction ${stamp}`;
	const createdMomentTitle = `Anchor moment ${stamp}`;
	const createdAt = '2026-01-01T00:00:00Z';

	await signUp(page, email);
	await verifyEmail(email);
	await page.getByRole('button', { name: 'I’ve verified my account' }).first().click();
	await expect(page).toHaveURL(/\/$/, { timeout: 20000 });

	const owner = await signInRest(email);
	await seedAgeConfirmation(owner.localId);
	const momentId = `moment-${stamp}`;
	await createDoc(owner.idToken, MOMENT_COLLECTION, momentId, {
		creatorId: field.str(owner.localId),
		title: field.str(createdMomentTitle),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		originalVideoUrl: field.str('https://www.youtube.com/watch?v=abcdefghijk'),
		momentTimeSeconds: field.int(42),
		reactionCount: field.int(1),
		createdAt: field.time(createdAt)
	});
	await createDoc(owner.idToken, REACTION_COLLECTION, `solo-${stamp}`, {
		reactorId: field.str(owner.localId),
		playlistId: field.str(''),
		isPublished: field.bool(true),
		reactionVideoTitle: field.str(soloTitle),
		reactionVideoId: field.str('dQw4w9WgxcQ'),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		createdAt: field.time(createdAt)
	});
	// Production moment reactions omit playlistId. The My Reactions query that
	// requires playlistId == "" cannot see them.
	await createDoc(owner.idToken, REACTION_COLLECTION, `moment-reaction-${stamp}`, {
		reactorId: field.str(owner.localId),
		isMomentReaction: field.bool(true),
		momentId: field.str(momentId),
		isPublished: field.bool(true),
		reactionVideoTitle: field.str(momentReactionTitle),
		reactionVideoId: field.str('dQw4w9WgxcQ'),
		originalVideoId: field.str('abcdefghijk'),
		originalVideoTitle: field.str('Original video'),
		createdAt: field.time(createdAt)
	});

	await page.goto('/account');
	await page.getByRole('link', { name: 'See Your Moments' }).click();
	await expect(page).toHaveURL(/\/my-reactions\?type=moments$/, { timeout: 15000 });
	await expect(page.locator('#type-filter option[value="moments"]')).toHaveText('Moments Only');
	await expect(page.getByRole('heading', { name: 'Moment reactions' })).toBeVisible();
	await expect(page.getByRole('link', { name: `Open moment reaction: ${momentReactionTitle}` })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Moments you created' })).toBeVisible();
	await expect(page.getByRole('heading', { name: createdMomentTitle })).toBeVisible();
	await expect(page.getByRole('link', { name: `Open reaction: ${soloTitle}` })).toHaveCount(0);

	await page.locator('#type-filter').selectOption('all');
	await expect(page).toHaveURL(/\/my-reactions\?type=all$/, { timeout: 15000 });
	await expect(page.getByRole('link', { name: `Open moment reaction: ${momentReactionTitle}` })).toBeVisible();
	await expect(page.getByRole('link', { name: `Open reaction: ${soloTitle}` })).toBeVisible();

	await page.locator('#type-filter').selectOption('reactions');
	await expect(page).toHaveURL(/type=reactions/, { timeout: 15000 });
	await expect(page.getByRole('link', { name: `Open reaction: ${soloTitle}` })).toBeVisible();
	await expect(page.getByRole('link', { name: `Open moment reaction: ${momentReactionTitle}` })).toHaveCount(0);
});
