import type { ComAtprotoRepoGetRecord } from '@atcute/atproto';
import type { XRPCErrorPayload } from '@atcute/client';
import type { Did, InferInput } from '@atcute/lexicons';
import type { Records } from '@atcute/lexicons/ambient';
import type { AppBskyActorProfile, AppBskyFeedRepost } from '@atcute/bluesky';

export type RecordType = keyof Records;

export interface BacklinkRecord {
	did: Did<'plc'>;
	collection: AppBskyFeedRepost.Main['$type'];
	rkey: ComAtprotoRepoGetRecord.$params['rkey'];
}

export interface BacklinksResponse {
	total: number;
	records: BacklinkRecord[];
	cursor: string | undefined;
}

export type RecordResult<T extends RecordType> =
	| {
			success: false;
			query: ComAtprotoRepoGetRecord.$params;
			error: XRPCErrorPayload;
	  }
	| {
			success: true;
			query: ComAtprotoRepoGetRecord.$params;
			data: RecordOutput<T>;
	  };

export type RecordOutput<T extends RecordType> = ComAtprotoRepoGetRecord.$output & {
	value: InferInput<Records[T]>;
};

export type RepostRecord = RecordOutput<AppBskyFeedRepost.Main['$type']>;

export type ProfileRecord = RecordOutput<AppBskyActorProfile.Main['$type']>;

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
