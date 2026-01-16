import type {
	BacklinkRecord,
	BacklinksResponse,
	ProfileRecord,
	RecordOutput,
	RecordResult,
	RecordType,
	RepostRecord
} from './interfaces.ts';
import { Client } from '@atcute/client';
import type { ComAtprotoRepoGetRecord } from '@atcute/atproto';
import type { Did } from '@atcute/lexicons';
import { isLegacyBlob } from '@atcute/lexicons/interfaces';
import type { AppBskyActorGetProfiles } from '@atcute/bluesky';
import type { PlcDidDocumentResolver } from '@atcute/identity-resolver';

export const getRepostsFromConstellation = async (atUri: string) => {
	const allReposts: BacklinkRecord[] = [];
	let cursor: string | undefined = undefined;

	do {
		const url = new URL(
			'https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinks'
		);
		url.searchParams.set('subject', atUri);
		url.searchParams.set('source', 'app.bsky.feed.repost:subject.uri');
		url.searchParams.set('limit', '100');
		if (cursor) {
			url.searchParams.set('cursor', cursor);
		}

		const response = await fetch(url.toString(), {
			headers: {
				'User-Agent': 'bsky-repost-graph @bsky.cigazze.com'
			}
		});

		const data: BacklinksResponse = await response.json();
		allReposts.push(...data.records);
		cursor = data.cursor;
	} while (cursor);

	return allReposts;
};

export const getRecordsConcurrently = async <T extends RecordType>(
	client: Client,
	recordQueries: ComAtprotoRepoGetRecord.$params[],
	concurrency = 10,
	itemTypeForLogging = 'records'
) => {
	const results: RecordResult<T>[] = [];

	await processConcurrently(
		recordQueries.values(),
		async (query) => {
			const result = await client.get('com.atproto.repo.getRecord', {
				params: query
			});
			if (result.ok) {
				results.push({ success: true, query, data: result.data as RecordOutput<T> });
				return;
			}
			results.push({ success: false, query, error: result.data });
			return;
		},
		concurrency,
		itemTypeForLogging
	);

	return results;
};

export const getRepostRecordsConcurrently = async (
	client: Client,
	backlinkRecords: BacklinkRecord[]
) => {
	const recordQueries = backlinkRecords.map((backlinkRecord) => ({
		repo: backlinkRecord.did,
		collection: backlinkRecord.collection,
		rkey: backlinkRecord.rkey
	}));

	const recordResults = await getRecordsConcurrently<BacklinkRecord['collection']>(
		client,
		recordQueries,
		25,
		'reposts'
	);

	return recordResults.flatMap<RepostRecord & { did: Did<'plc'> }>((result) => {
		if ('error' in result) {
			console.error('Error fetching repost record:', result.error, result.query);
			return [];
		}
		return [{ ...result.data, did: result.query.repo as Did<'plc'> }];
	});
};

export const getProfileRecordsConcurrently = async (client: Client, dids: Did<'plc'>[]) => {
	const recordQueries = dids.map((did) => ({
		repo: did,
		collection: 'app.bsky.actor.profile' as const,
		rkey: 'self'
	}));

	const recordResults = await getRecordsConcurrently<'app.bsky.actor.profile'>(
		client,
		recordQueries,
		10,
		'profiles'
	);

	return recordResults.flatMap<ProfileRecord & { did: Did<'plc'> }>((result) => {
		if ('error' in result) {
			console.error(`Error fetching profile record for ${result.query.repo}:`, result.error);
			return [];
		}
		return [{ ...result.data, did: result.query.repo as Did<'plc'> }];
	});
};

// Requires auth, keeping code for if I add optional auth later
export const getChunkedProfilesConcurrently = async (
	client: Client,
	dids: Did<'plc'>[],
	concurrency = 10
) => {
	const results: AppBskyActorGetProfiles.$output['profiles'][] = [];

	const didChunks = chunk(dids, 25);

	await processConcurrently(
		didChunks.values(),
		async (dids) => {
			const result = await client.get('app.bsky.actor.getProfiles', {
				params: { actors: dids }
			});
			if (result.ok) {
				results.push(result.data.profiles);
				return;
			}
			console.error(`Error fetching profiles for ${dids}:`, result.data);
			return;
		},
		concurrency,
		'profiles'
	);

	return results;
};

const chunk = <T>(array: T[], size: number) =>
	array.reduce((acc: T[][], _, i) => {
		if (i % size === 0) {
			acc.push(array.slice(i, i + size));
		}
		return acc;
	}, []);

export const getAvatarURL = async (
	resolver: PlcDidDocumentResolver,
	profile: ProfileRecord & { did: Did<'plc'> }
) => {
	const avatar = profile.value.avatar;
	if (!avatar) {
		return;
	}
	const avatarCid = isLegacyBlob(avatar) ? avatar.cid : avatar.ref.$link;

	const resolvedDID = await resolver.resolve(profile.did);
	const pdsUrl = resolvedDID?.service?.find(
		(service) => service.id === '#atproto_pds'
	)?.serviceEndpoint;

	if (typeof pdsUrl !== 'string') {
		return;
	}

	return `${pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${profile.did}&cid=${avatarCid}`;
};

export const getAvatarURLsConcurrently = async (
	resolver: PlcDidDocumentResolver,
	profiles: MapIterator<ProfileRecord & { did: Did<'plc'> }>,
	concurrency = 25
) => {
	const avatars = new Map<string, string>();

	console.log('Getting avatar URLs...');

	await processConcurrently(
		profiles,
		async (profile) => {
			const avatarURL = await getAvatarURL(resolver, profile);
			if (avatarURL) {
				avatars.set(profile.did, avatarURL);
			}
		},
		concurrency,
		'avatars'
	);

	console.log('Done getting avatar URLs.');

	return avatars;
};

const processConcurrently = async <T>(
	iterator: Iterator<T>,
	processFn: (item: T) => Promise<void>,
	concurrency: number,
	itemTypeForLogging = 'items'
) => {
	const pool = new Set();
	let isDone = false;
	let completed = 0;

	function startNext() {
		const { value, done } = iterator.next();
		if (done) {
			isDone = true;
			return;
		}

		const promise = processFn(value).finally(() => {
			completed++;
			if (completed % 10 === 0) {
				console.log(`Processed ${completed} ${itemTypeForLogging}...`);
			}
			pool.delete(promise);
			if (!isDone) {
				startNext();
			}
		});

		pool.add(promise);
	}

	// Start the initial batch
	for (let i = 0; i < concurrency; i++) {
		startNext();
		if (isDone) break;
	}

	// Wait for all active promises
	while (pool.size > 0) {
		await Promise.race(pool);
	}
};
