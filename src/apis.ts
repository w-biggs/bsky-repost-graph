import type {AtpAgent} from "@atproto/api";
import type {BacklinkRecord, BacklinksResponse} from "./interfaces.ts";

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

export const getRecordsConcurrently = async (agent: AtpAgent, backlinkRecords: BacklinkRecord[], concurrency = 10) => {
	const results = [];

	for (let i = 0; i < backlinkRecords.length; i += concurrency) {
		const batch = backlinkRecords.slice(i, i + concurrency);

		console.log(`Starting batch ${i / concurrency} of ${Math.ceil(backlinkRecords.length / concurrency)}`);

		const batchResults = await Promise.all(
			batch.map((backlinkRecord) =>
				agent.com.atproto.repo.getRecord({
					repo: backlinkRecord.did,
					collection: backlinkRecord.collection,
					rkey: backlinkRecord.rkey
				}).catch((err) => ({ error: err, backlinkRecord }))
			)
		);

		console.log(`Done batch ${i / concurrency}`);

		results.push(...batchResults);
	}

	return results;
};