import './style.css'
import { AtpAgent } from '@atproto/api';
import Graph from 'graphology';
import Sigma from 'sigma';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import {getAtUri} from "./utils.ts";
import type {RepostNode} from "./interfaces.ts";
import {getRecordsConcurrently, getRepostsFromConstellation} from "./apis.ts";

const uriInput = document.getElementById('uri') as HTMLInputElement;
const getRepostsButton = document.getElementById('get-reposts-button');

const agent = new AtpAgent({
	service: 'https://bsky.social'
});

getRepostsButton?.addEventListener('click', async () => {
	let atUri = await getAtUri(agent, uriInput.value.trim());

	const allReposts = await getRepostsFromConstellation(atUri);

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

// gs72-l7l6-3kdp-hiwt
// 'at://did:plc:r3ke57wfibqm5mpvbtmo4hvq/app.bsky.feed.post/3mcg3zucadc22'
