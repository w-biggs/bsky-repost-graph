import './style.css';
import Graph from 'graphology';
import Sigma from 'sigma';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import { getAtUri } from './utils.ts';
import type { RepostNode } from './interfaces.ts';
import {
	getAvatarURLsConcurrently,
	getProfileRecordsConcurrently,
	getRepostRecordsConcurrently,
	getRepostsFromConstellation
} from './apis.ts';
import { NodeImageProgram } from '@sigma/node-image';
import { Client, simpleFetchHandler } from '@atcute/client';
import type { Did } from '@atcute/lexicons';
import { PlcDidDocumentResolver } from '@atcute/identity-resolver';

const uriInput = document.getElementById('uri') as HTMLInputElement;
const getRepostsButton = document.getElementById('get-reposts-button');

// TODO: use AtCute maybe instead
const client = new Client({
	handler: simpleFetchHandler({ service: 'https://public.api.bsky.app' })
});

const resolver = new PlcDidDocumentResolver();

getRepostsButton?.addEventListener('click', async () => {
	const atUri = await getAtUri(client, uriInput.value.trim());

	const originDID = atUri.match(/at:\/\/([^/]+)\/.+/)?.[1] as Did<'plc'>;

	const allReposts = await getRepostsFromConstellation(atUri);

	const repostRecords = await getRepostRecordsConcurrently(client, allReposts);

	const repostDIDs = Array.from(new Set(allReposts.map((repost) => repost.did)));

	const allDIDs = originDID ? [...repostDIDs, originDID] : repostDIDs;

	const profiles = await getProfileRecordsConcurrently(client, allDIDs);

	const profileMap = new Map(profiles.map((profile) => [profile.did, profile]));

	// TODO: Only get avatars for nodes > 20px wide on screen
	const avatarMap = await getAvatarURLsConcurrently(resolver, profileMap.values());

	const nodes = await Promise.all(
		repostRecords.map(async (record): Promise<RepostNode> => {
			const profile = profileMap.get(record.did);
			const avatarUrl = avatarMap.get(record.did);
			return {
				label: profile?.value.displayName ?? record.did,
				size: 10,
				color: '#4dabf7',
				uri: record.uri,
				via: (record.value.via as { cid: string; uri: string })?.uri,
				createdAt: record.value.createdAt as string,
				type: avatarUrl ? 'image' : 'circle',
				image: avatarUrl
			};
		})
	);

	console.log(nodes);

	// Build graph
	const graph = new Graph();

	// Add the original post as the root node
	const rootProfile = originDID ? profileMap.get(originDID) : undefined;
	const rootAvatarUrl = originDID ? avatarMap.get(originDID) : undefined;
	graph.addNode(atUri, {
		label: rootProfile?.value.displayName ?? originDID,
		size: (allReposts.length + 1) * 10,
		color: '#ff6b6b',
		uri: atUri,
		createdAt: '',
		type: rootAvatarUrl ? 'image' : 'circle',
		image: rootAvatarUrl
	});

	// Add nodes and edges
	nodes.forEach((node) => {
		graph.mergeNode(node.uri, node);

		// Determine the source: either via another repost or the original post
		const sourceNode = node.via || atUri;

		/**
		 * If the source is a via node, create that node in case it hasn't been created yet
		 * (mergeNode will ensure this has the necessary details later)
		 */
		if (node.via) {
			graph.mergeNode(node.via, {});
		}

		// Connect the source to this repost
		graph.mergeDirectedEdge(sourceNode, node.uri);
	});

	// Calculate downstream node counts (nodes reachable from each node)
	const downstreamCountMap = new Map<string, number>();

	const countDownstream = (nodeUri: string, visited = new Set<string>()): number => {
		if (visited.has(nodeUri)) return 0;
		visited.add(nodeUri);

		let count = 0;
		graph.forEachOutNeighbor(nodeUri, (neighbor) => {
			count += 1 + countDownstream(neighbor, visited);
		});

		return count;
	};

	graph.forEachNode((node) => {
		downstreamCountMap.set(node, countDownstream(node));
	});

	// Get the top 100 nodes by downstream count
	const sortedNodes = Array.from(downstreamCountMap.entries())
		.sort((a, b) => b[1] - a[1])
		.slice(0, 100)
		.map(([nodeUri]) => nodeUri);

	const top100Nodes = new Set(sortedNodes);

	console.log(Array.from(graph.nodeEntries()));

	const maxDownstreamCount = downstreamCountMap.get(sortedNodes[0])!;

	// Initialize random positions for nodes + set size based on influence
	graph.forEachNode((node) => {
		graph.setNodeAttribute(node, 'x', Math.random() * 100);
		graph.setNodeAttribute(node, 'y', Math.random() * 100);

		const downstreamCount = downstreamCountMap.get(node) ?? 0;

		const newSize = 50 * ((downstreamCount + 1) / (maxDownstreamCount + 1));

		graph.setNodeAttribute(node, 'size', newSize);

		// Only show avatars for the top 100 nodes
		if (!top100Nodes.has(node)) {
			graph.setNodeAttribute(node, 'type', 'circle');
			graph.removeNodeAttribute(node, 'image');
		}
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
		const labelColor = window.matchMedia('(prefers-color-scheme: dark)').matches
			? 'rgba(255, 255, 255, 0.87)'
			: '#213547';
		const renderer = new Sigma(graph, container, {
			nodeProgramClasses: {
				image: NodeImageProgram
			},
			labelColor: { color: labelColor }
		});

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
