import { type BlobRef, ComAtprotoRepoGetRecord } from '@atproto/api';
import { XRPCError } from '@atproto/xrpc/src/types.ts';

export interface BacklinkRecord {
	did: string;
	collection: string;
	rkey: string;
}

export interface BacklinksResponse {
	total: number;
	records: BacklinkRecord[];
	cursor: string | undefined;
}

export type RecordResult<
	T extends ComAtprotoRepoGetRecord.OutputSchema = ComAtprotoRepoGetRecord.OutputSchema
> =
	| {
			success: false;
			query: ComAtprotoRepoGetRecord.QueryParams;
			error: XRPCError;
	  }
	| {
			success: boolean;
			query: ComAtprotoRepoGetRecord.QueryParams;
			data: T;
	  };

interface BaseRecord {
	uri: string;
	cid?: string;
}

export interface RepostRecord extends ComAtprotoRepoGetRecord.OutputSchema {
	value: {
		$type: 'app.bsky.feed.repost';
		subject: BaseRecord;
		via?: BaseRecord;
		createdAt: string; // ISO date string, i.e. 2026-01-11T10:37:18.839Z
	};
}

export interface ProfileRecord extends ComAtprotoRepoGetRecord.OutputSchema {
	value: {
		$type: 'app.bsky.actor.profile';
		avatar?: BlobRef;
		banner?: BlobRef;
		description: string;
		displayName: string;
	};
}

export interface RepostNode {
	label: string;
	size: number;
	color: string;
	uri: string;
	via: string;
	createdAt: string;
	profile?: ProfileRecord;
	type: string;
	image?: string;
}
