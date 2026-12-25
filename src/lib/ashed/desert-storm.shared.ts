/** Ashed Online Desert Storm entity shapes (Base44 / ashed.online). */

export type DesertStormTeamCode = "A" | "B";
export type DesertStormRosterRole = "starter" | "substitute";
export type DesertStormSignupType = "voluntary" | "fill_in";
export type DesertStormMappingMode = "manual" | "auto";

export type AshedDesertStormEvent = {
  id?: string;
  alliance_id?: string;
  event_date?: string | null;
  team_a_result?: "pending" | "win" | "loss" | null;
  team_a_opponent_server?: number | null;
  team_a_opponent_tag?: string | null;
  team_a_opponent_name?: string | null;
  team_a_final_score?: number | null;
  team_a_opponent_final_score?: number | null;
  team_b_result?: "pending" | "win" | "loss" | null;
  team_b_opponent_server?: number | null;
  team_b_opponent_tag?: string | null;
  team_b_opponent_name?: string | null;
  team_b_final_score?: number | null;
  team_b_opponent_final_score?: number | null;
  team_a_total?: number | null;
  team_b_total?: number | null;
  milestones?: unknown[] | null;
};

export type AshedDesertStormScore = {
  id?: string;
  alliance_id?: string;
  event_id?: string;
  member_id?: string;
  member_name?: string;
  team?: DesertStormTeamCode | string | null;
  score?: number | string | null;
  recorded_date?: string | null;
};

export type AshedDesertStormRoster = {
  id?: string;
  event_id?: string;
  member_id?: string;
  member_name?: string;
  team?: DesertStormTeamCode | string | null;
  role?: DesertStormRosterRole | string | null;
  signup_type?: DesertStormSignupType | string | null;
  position?: string | null;
  could_not_enter?: boolean | null;
};

export type AshedDesertStormPosition = {
  id?: string;
  alliance_id?: string;
  name?: string;
  order?: number | null;
};

export type AshedDesertStormMapAssignment = {
  id?: string;
  event_id?: string;
  alliance_id?: string;
  team?: DesertStormTeamCode | string | null;
  phase?: string | null;
  mapping_mode?: DesertStormMappingMode | string | null;
  zone_id?: string | null;
  member_id?: string | null;
  member_name?: string | null;
};