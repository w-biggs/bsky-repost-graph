import './style.css'
import { AtpAgent } from '@atproto/api';

const uriInput = document.getElementById('uri') as HTMLInputElement;
const getRepostsButton = document.getElementById('get-reposts-button');

interface BacklinkRecord {
	did: string;
	collection: string;
	rkey: string;
}

interface BacklinksResponse {
	total: number;
	records: BacklinkRecord[];
	cursor: string | undefined;
}

interface RepostNode {
	uri: string;
	via: string;
	createdAt: string;
}

const agent = new AtpAgent({
	service: 'https://bsky.social'
});

getRepostsButton?.addEventListener('click', async () => {
	const allReposts: BacklinkRecord[] = [];
	let cursor: string | undefined = undefined;

	do {
		const url = new URL('https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinks');
		url.searchParams.set('subject', uriInput.value);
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

	const records = await getRecordsConcurrently(agent, allReposts, 25);

	const nodes = records.flatMap((record) => {
		if ('error' in record) {
			return [];
		}

		return {
			uri: record.data.uri,
			via: (record.data.value.via as { cid: string, uri: string })?.uri,
			createdAt: record.data.value.createdAt
		}
	});

	console.log(nodes);
});

const getRecordsConcurrently = async (agent: AtpAgent, backlinkRecords: BacklinkRecord[], concurrency = 10) => {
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

// gs72-l7l6-3kdp-hiwt
// 'at://did:plc:r3ke57wfibqm5mpvbtmo4hvq/app.bsky.feed.post/3mcg3zucadc22'
