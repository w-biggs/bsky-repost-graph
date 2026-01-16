import {type AtpAgent, ComAtprotoRepoGetRecord} from "@atproto/api";
import type {
	BacklinkRecord,
	BacklinksResponse,
	ProfileRecord,
	RecordResult,
	RepostRecord
} from "./interfaces.ts";
import type * as AppBskyActorDefs from "@atproto/api/src/client/types/app/bsky/actor/defs.ts";
import {XRPCError} from "@atproto/xrpc/src/types.ts";
import type {DidResolver} from "@atproto/identity";

export const getRepostsFromConstellation = async (atUri: string) => {
	const allReposts: BacklinkRecord[] = [];
	let cursor: string | undefined = undefined;

	do {
		const url = new URL('https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinks');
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

export const getRecordsConcurrently = async <T extends ComAtprotoRepoGetRecord.OutputSchema>(agent: AtpAgent, recordQueries: ComAtprotoRepoGetRecord.QueryParams[], concurrency = 10) => {
	const results: RecordResult<T>[] = [];

	for (let i = 0; i < recordQueries.length; i += concurrency) {
		const batch = recordQueries.slice(i, i + concurrency);

		console.log(`Starting records batch ${i / concurrency} of ${Math.ceil(recordQueries.length / concurrency)}`);

		const batchResults = await Promise.all(batch.map((query) =>
			agent.com.atproto.repo.getRecord(query)
				.then((result) => ({ success: result.success, query, data: result.data as T }))
				.catch((err: XRPCError) => ({ success: false as const, query, error: err }))
		));

		console.log(`Done records batch ${i / concurrency}`);

		results.push(...batchResults);
	}

	return results;
}

export const getRepostRecordsConcurrently = async (agent: AtpAgent, backlinkRecords: BacklinkRecord[]) => {
	const recordQueries = backlinkRecords.map((backlinkRecord) => ({
		repo: backlinkRecord.did,
		collection: backlinkRecord.collection,
		rkey: backlinkRecord.rkey
	}));

	const recordResults = await getRecordsConcurrently<RepostRecord>(agent, recordQueries, 25);

	return recordResults.flatMap<RepostRecord & { did: string }>((result) => {
		if ('error' in result) {
			console.error('Error fetching repost record:', result.error, result.query);
			return [];
		}
		return [{ ...result.data, did: result.query.repo }];
	});
};

export const getProfileRecordsConcurrently = async (agent: AtpAgent, dids: string[]) => {
	const recordQueries = dids.map((did) => ({
		repo: did,
		collection: 'app.bsky.actor.profile',
		rkey: 'self'
	}));

	const recordResults = await getRecordsConcurrently<ProfileRecord>(agent, recordQueries, 10);

	return recordResults.flatMap<ProfileRecord & { did: string }>((result) => {
		if ('error' in result) {
			console.error(`Error fetching profile record for ${result.query.repo}:`, result.error);
			return [];
		}
		return [{ ...result.data, did: result.query.repo }];
	});
};

// Requires auth, keeping code for if I add optional auth later
export const getChunkedProfilesConcurrently = async (agent: AtpAgent, dids: string[], concurrency = 10) => {
	const results: AppBskyActorDefs.ProfileViewDetailed[] = [];

	const didChunks = chunk(dids, 25);

	for (let i = 0; i < didChunks.length; i += concurrency) {
		const batch = didChunks.slice(i, i + concurrency);

		console.log(`Starting profiles batch ${i / concurrency} of ${Math.ceil(didChunks.length / concurrency)}`);

		const batchResults = (await Promise.all(
			batch.map((batchDids) => agent.getProfiles({ actors: batchDids })
				.then((result) => result.data.profiles)
				.catch((err: XRPCError) => {
					console.error(`Error fetching profiles for ${batchDids}:`, err);
				})
			)
		)).flatMap((result) => result ? [...result] : []);

		console.log(`Done profiles batch ${i / concurrency}`);

		results.push(...batchResults);
	}

	return results;
}

const chunk = <T>(array: T[], size: number) =>
	array.reduce((acc: T[][], _, i) => {
		if (i % size === 0) {
			acc.push(array.slice(i, i + size));
		}
		return acc;
	}, []);

const getAvatarURL = async (resolver: DidResolver, profile: ProfileRecord & {did: string}, avatarMap: Map<string, string>) => {
	const avatarCid = profile.value.avatar?.ref.toString();
	if (!avatarCid) {
		return;
	}

	const resolvedDID = await resolver.resolve(profile.did);
	const pdsUrl = resolvedDID?.service?.find((service) => service.id === '#atproto_pds')?.serviceEndpoint;

	if (typeof pdsUrl !== 'string') {
		return;
	}

	avatarMap.set(profile.did, `${pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${profile.did}&cid=${avatarCid}`);
}

export const getAvatarURLsConcurrently = async (resolver: DidResolver, profiles: MapIterator<ProfileRecord & {did: string}>, concurrency = 25) => {
	const avatars = new Map<string, string>();

	console.log('Getting avatar URLs...');

	await processConcurrently(profiles, async (profile) => getAvatarURL(resolver, profile, avatars), concurrency);

	console.log('Done getting avatar URLs.');

	return avatars;
}

const processConcurrently = async <T>(iterator: MapIterator<T>, processFn: (item: T) => Promise<void>, concurrency: number) => {
	const pool = new Set();
	let isDone = false;

	function startNext() {
		const { value, done } = iterator.next();
		if (done) {
			isDone = true;
			return;
		}

		const promise = processFn(value)
			.finally(() => {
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
}
