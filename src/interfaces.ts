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

export interface RepostNode {
	uri: string;
	via: string;
	createdAt: string;
}