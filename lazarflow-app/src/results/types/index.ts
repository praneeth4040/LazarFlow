export interface ProcessedSlot {
    slot: number;
    mappedTeamId: string | null;
    players: string[];
    url?: string;
}

export interface ExtractedAIResult {
    rank: string | number;
    onDevice?: boolean;
    reviewReason?: string;
    kills?: number;
    players?: { name: string; kills?: number }[];
    verification_urls?: string[];
    cell_request_id?: string;
}

export interface EditableAIData {
    rank: string;
    players: { name: string; kills?: number }[];
    totalKills: number;
}

export interface MatchResult {
    team_id: string;
    team_name: string;
    position: string | number;
    kills: number;
    placement_points: number;
    kill_points: number;
    total_points: number;
    isExtracted?: boolean;
    verification_urls?: string[];
    cell_request_id?: string;
    members?: { name: string; kills: number; isExtracted?: boolean }[];
}

export interface LobbyPointSystemData {
    placement: number;
    points: number;
}

export interface LobbyData {
    id: string;
    game?: string;
    name: string;
    kill_points: number;
    points_system: LobbyPointSystemData[];
}
