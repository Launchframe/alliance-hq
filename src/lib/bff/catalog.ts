/** BFF allowlist — expand from docs/ashed-api-catalog.json as routes grow. */

type EntityOp = { entity: string; method: string; permission: string };

const ENTITY_OPS: EntityOp[] = [
  { entity: "Member", method: "GET", permission: "members:read" },
  { entity: "Member", method: "POST", permission: "members:write" },
  { entity: "Member", method: "PUT", permission: "members:write" },
  { entity: "Alliance", method: "GET", permission: "alliance:read" },
  { entity: "User", method: "GET", permission: "auth:read" },
  { entity: "DesertStormEvent", method: "GET", permission: "events:read" },
  { entity: "DesertStormEvent", method: "POST", permission: "events:write" },
  { entity: "DesertStormEvent", method: "PUT", permission: "events:write" },
  { entity: "DesertStormEvent", method: "DELETE", permission: "events:write" },
  { entity: "DesertStormScore", method: "GET", permission: "events:read" },
  { entity: "DesertStormScore", method: "POST", permission: "events:write" },
  { entity: "DesertStormScore", method: "PUT", permission: "events:write" },
  { entity: "DesertStormScore", method: "DELETE", permission: "events:write" },
  { entity: "DesertStormRoster", method: "GET", permission: "events:read" },
  { entity: "DesertStormRoster", method: "POST", permission: "events:write" },
  { entity: "DesertStormRoster", method: "PUT", permission: "events:write" },
  { entity: "DesertStormRoster", method: "DELETE", permission: "events:write" },
  { entity: "DesertStormPosition", method: "GET", permission: "events:read" },
  { entity: "DesertStormPosition", method: "POST", permission: "events:write" },
  { entity: "DesertStormPosition", method: "DELETE", permission: "events:write" },
  { entity: "DesertStormMapAssignment", method: "GET", permission: "events:read" },
  { entity: "DesertStormMapAssignment", method: "POST", permission: "events:write" },
  { entity: "DesertStormMapAssignment", method: "DELETE", permission: "events:write" },
  { entity: "ExcusedRecord", method: "GET", permission: "members:read" },
  { entity: "ExcusedRecord", method: "POST", permission: "members:write" },
  { entity: "ExcusedRecord", method: "DELETE", permission: "members:write" },
  { entity: "CanyonStormEvent", method: "GET", permission: "events:read" },
  { entity: "CanyonStormScore", method: "GET", permission: "events:read" },
  { entity: "CanyonStormScore", method: "POST", permission: "events:write" },
  { entity: "ZombieSiegeEvent", method: "GET", permission: "events:read" },
  { entity: "ZombieSiegeScore", method: "GET", permission: "events:read" },
  { entity: "ZombieSiegeScore", method: "POST", permission: "events:write" },
  { entity: "SeasonalEvent", method: "GET", permission: "events:read" },
  { entity: "SeasonalEvent", method: "POST", permission: "events:write" },
  { entity: "SeasonalEvent", method: "PUT", permission: "events:write" },
  { entity: "SeasonalScore", method: "GET", permission: "events:read" },
  { entity: "SeasonalScore", method: "POST", permission: "events:write" },
  { entity: "EventSeries", method: "GET", permission: "events:read" },
  { entity: "EventSeries", method: "POST", permission: "events:write" },
  { entity: "AllianceExercise", method: "GET", permission: "scores:read" },
  { entity: "AllianceExerciseScore", method: "GET", permission: "scores:read" },
  { entity: "AllianceExerciseScore", method: "POST", permission: "scores:write" },
  { entity: "VSScore", method: "GET", permission: "scores:read" },
  { entity: "VSScore", method: "POST", permission: "scores:write" },
  { entity: "VSScore", method: "PUT", permission: "scores:write" },
  { entity: "Donation", method: "GET", permission: "scores:read" },
  { entity: "Donation", method: "POST", permission: "scores:write" },
  { entity: "KillScore", method: "GET", permission: "scores:read" },
  { entity: "KillScore", method: "POST", permission: "scores:write" },
  { entity: "Commendation", method: "GET", permission: "members:read" },
  { entity: "Commendation", method: "POST", permission: "members:write" },
  { entity: "Commendation", method: "DELETE", permission: "members:write" },
  { entity: "Violation", method: "GET", permission: "members:read" },
  { entity: "Violation", method: "POST", permission: "members:write" },
  { entity: "Violation", method: "DELETE", permission: "members:write" },
];

const FUNCTION_OPS: Array<{ name: string; permission: string }> = [
  { name: "getSeasonalEvents", permission: "events:read" },
  { name: "bulkUpsertMembers", permission: "members:write" },
  { name: "mergeMembers", permission: "members:write" },
  { name: "bulkMoveByDate", permission: "data:bulk_move" },
];

const INTEGRATION_OPS: Array<{ name: string; permission: string }> = [
  { name: "Core/UploadFile", permission: "upload:write" },
  {
    name: "Core/ExtractDataFromUploadedFile",
    permission: "upload:write",
  },
];

export function resolveEntityPermission(
  entity: string,
  method: string,
): string | null {
  const entry = ENTITY_OPS.find(
    (op) =>
      op.entity === entity &&
      op.method.toUpperCase() === method.toUpperCase(),
  );
  return entry?.permission ?? null;
}

export function resolveBulkPermission(entity: string): string | null {
  return resolveEntityPermission(entity, "POST");
}

export function resolveFunctionPermission(name: string): string | null {
  return FUNCTION_OPS.find((op) => op.name === name)?.permission ?? null;
}

export function resolveIntegrationPermission(action: string): string | null {
  return INTEGRATION_OPS.find((op) => op.name === action)?.permission ?? null;
}

/** @deprecated Use sessionHasPermission from @/lib/rbac/context in route handlers. */
export function isAllowedPermission(permission: string | null): boolean {
  void permission;
  return true;
}

export function decodeIntegrationAction(encoded: string): string {
  return encoded.replace(/--/g, "/");
}

export function encodeIntegrationAction(action: string): string {
  return action.replace(/\//g, "--");
}