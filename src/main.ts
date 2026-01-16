import './style.css'
import { AtpAgent } from '@atproto/api';
import Graph from 'graphology';
import Sigma from 'sigma';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import {getAtUri} from "./utils.ts";
import type {RepostNode} from "./interfaces.ts";
import {
	getProfileRecordsConcurrently, getRepostRecordsConcurrently, getRepostsFromConstellation,
	getAvatarURLsConcurrently
} from "./apis.ts";
import {NodeImageProgram} from "@sigma/node-image";
import { DidResolver } from "@atproto/identity";

const uriInput = document.getElementById('uri') as HTMLInputElement;
const getRepostsButton = document.getElementById('get-reposts-button');

// TODO: use AtCute maybe instead
const agent = new AtpAgent({
	service: 'https://bsky.social'
});
const didResolver = new DidResolver({});

getRepostsButton?.addEventListener('click', async () => {
	let atUri = await getAtUri(agent, uriInput.value.trim());

	const allReposts = await getRepostsFromConstellation(atUri);

	const repostRecords = await getRepostRecordsConcurrently(agent, allReposts);

	const repostDIDs = Array.from(new Set(allReposts.map((repost) => repost.did)));

	const repostProfiles = await getProfileRecordsConcurrently(agent, repostDIDs);

	const profileMap = new Map(repostProfiles.map((profile) => [profile.did, profile]));

	const avatarMap = await getAvatarURLsConcurrently(didResolver, profileMap.values());

	const nodes = await Promise.all(repostRecords.map(async (record): Promise<RepostNode> => {
		const profile = profileMap.get(record.did);
		const avatarUrl = avatarMap.get(record.did);
		return {
			label: profile?.value.displayName ?? record.uri,
			size: 30,
			color: '#4dabf7',
			uri: record.uri,
			via: (record.value.via as { cid: string, uri: string })?.uri,
			createdAt: record.value.createdAt as string,
			type: avatarUrl ? 'image' : 'circle',
			image: avatarUrl
		};
	}));

	console.log(nodes);

	// Build graph
	const graph = new Graph();

	// Add the original post as the root node
	graph.addNode(atUri, {
		label: 'Original Post',
		size: 45,
		color: '#ff6b6b',
		uri: atUri,
		createdAt: ''
	});

	// Add nodes and edges
	nodes.forEach((node) => {
		graph.mergeNode(node.uri, node);

		// Determine the source: either via another repost or the original post
		const sourceNode = node.via || atUri;

		/**
		 * If the source is a via node, create that node in case it hasn't been created yet
		 * (mergeNode will ensure this has the needed details later)
		 */
		if (node.via) {
			graph.mergeNode(node.via, {
				label: node.via,
				size: 10,
				color: '#4dabf7',
				uri: node.via,
			});
		}

		// Connect the source to this repost
		graph.mergeEdge(sourceNode, node.uri);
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
		const renderer = new Sigma(graph, container, {
			nodeProgramClasses: {
				image: NodeImageProgram
			}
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
