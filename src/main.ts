import './style.css'
import { AtpAgent } from '@atproto/api';
import Graph from 'graphology';
import Sigma from 'sigma';
import forceAtlas2 from 'graphology-layout-forceatlas2';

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
	let atUri = uriInput.value.trim();

	// Validate and convert URI
	if (atUri.startsWith('https://')) {
		// Validate it's a Bluesky post URL
		const bskyUrlMatch = atUri.match(/https:\/\/bsky\.app\/profile\/([^\/]+)\/post\/([^\/\?]+)/);
		if (!bskyUrlMatch) {
			alert('Invalid Bluesky post URL. Expected format: https://bsky.app/profile/{handle}/post/{postId}');
			return;
		}

		const handle = bskyUrlMatch[1];
		const postId = bskyUrlMatch[2];

		// Resolve handle to DID
		try {
			const resolveResponse = await agent.resolveHandle({ handle });
			const did = resolveResponse.data.did;
			atUri = `at://${did}/app.bsky.feed.post/${postId}`;
		} catch (error) {
			alert(`Failed to resolve handle: ${error}`);
			return;
		}
	} else if (atUri.startsWith('at://')) {
		// Basic validation for at:// URI
		const atUriMatch = atUri.match(/^at:\/\/did:plc:[a-z0-9]+\/app\.bsky\.feed\.post\/[a-z0-9]+$/);
		if (!atUriMatch) {
			alert('Invalid AT URI. Expected format: at://did:plc:{did}/app.bsky.feed.post/{postId}');
			return;
		}
	} else {
		alert('URI must start with either "at://" or "https://"');
		return;
	}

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

	const records = await getRecordsConcurrently(agent, allReposts, 25);

	const nodes = records.flatMap((record): RepostNode[] => {
		if ('error' in record) {
			return [];
		}

		return [{
			uri: record.data.uri,
			via: (record.data.value.via as { cid: string, uri: string })?.uri,
			createdAt: record.data.value.createdAt as string
		}];
	});

	console.log(nodes);

	// Build graph
	const graph = new Graph();

	// Add the original post as the root node
	graph.addNode(atUri, {
		label: 'Original Post',
		size: 15,
		color: '#ff6b6b',
		uri: atUri,
		createdAt: ''
	});

	// Add nodes and edges
	nodes.forEach((node) => {
		// Add this repost node if it doesn't exist
		if (!graph.hasNode(node.uri)) {
			graph.addNode(node.uri, {
				label: node.uri,
				size: 10,
				color: '#4dabf7',
				uri: node.uri,
				createdAt: node.createdAt
			});
		}

		// Determine the source: either via another repost or the original post
		const sourceNode = node.via || atUri;

		// If the source is a via node and doesn't exist yet, create it
		if (node.via && !graph.hasNode(node.via)) {
			graph.addNode(node.via, {
				label: node.via,
				size: 10,
				color: '#4dabf7',
				uri: node.via,
				createdAt: ''
			});
		}

		// Connect source to this repost
		if (!graph.hasEdge(sourceNode, node.uri)) {
			graph.addEdge(sourceNode, node.uri);
		}
	});

	// Initialize random positions for nodes
	graph.forEachNode((node) => {
		graph.setNodeAttribute(node, 'x', Math.random() * 100);
		graph.setNodeAttribute(node, 'y', Math.random() * 100);
	});

	// Apply force-directed layout
	forceAtlas2.assign(graph, {
		iterations: 50,
		settings: {
			gravity: 1,
			scalingRatio: 10
		}
	});

	// Render the graph
	const container = document.getElementById('graph-container');
	if (container) {
		container.innerHTML = '';
		const renderer = new Sigma(graph, container);

		// Add hover functionality to display URIs and createdAt
		renderer.on('enterNode', ({ node }) => {
			const nodeData = graph.getNodeAttributes(node);
			container.title = `${nodeData.uri}${nodeData.createdAt ? '\nCreated: ' + nodeData.createdAt : ''}`;
		});

		renderer.on('leaveNode', () => {
			container.title = '';
		});
	}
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
