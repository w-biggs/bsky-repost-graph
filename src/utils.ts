import type { AtpAgent } from '@atproto/api';

// Validate and convert URI to at:// URI
export const getAtUri = async (agent: AtpAgent, uri: string) => {
	if (uri.startsWith('https://')) {
		// Validate it's a Bluesky post URL
		const bskyUrlMatch = uri.match(/https:\/\/bsky\.app\/profile\/([^\/]+)\/post\/([^\/\?]+)/);
		if (!bskyUrlMatch) {
			throw new Error(
				`Invalid Bluesky post URL. Expected format: https://bsky.app/profile/{handle}/post/{postId}. Received: ${uri}`
			);
		}

		const handle = bskyUrlMatch[1];
		const postId = bskyUrlMatch[2];

		// Resolve handle to DID
		try {
			const resolveResponse = await agent.resolveHandle({ handle });
			const did = resolveResponse.data.did;
			return `at://${did}/app.bsky.feed.post/${postId}`;
		} catch (error) {
			throw new Error(`Failed to resolve handle: ${error}`);
		}
	}
	if (uri.startsWith('at://')) {
		// Basic validation for at:// URI
		const atUriMatch = uri.match(
			/^at:\/\/did:plc:[a-z0-9]+\/app\.bsky\.feed\.post\/[a-z0-9]+$/
		);
		if (!atUriMatch) {
			throw new Error(
				`Invalid AT URI. Expected format: at://did:plc:{did}/app.bsky.feed.post/{postId}. Received: ${uri}`
			);
		}
		return uri;
	}
	throw new Error(`URI must start with either "at://" or "https://". Received: ${uri}`);
};
