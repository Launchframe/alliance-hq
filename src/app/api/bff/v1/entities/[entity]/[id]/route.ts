import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/bff/audit";
import { resolveEntityPermission } from "@/lib/bff/catalog";
import {
  forwardJson,
  requireBffSession,
  sanitizeUpstreamResponse,
} from "@/lib/bff/session";
import { requireSessionPermission } from "@/lib/rbac/require-permission";
import { loadSession } from "@/lib/session";

type Props = {
  params: Promise<{ entity: string; id: string }>;
};

async function handleById(
  request: Request,
  params: { entity: string; id: string },
  method: "GET" | "PUT" | "DELETE",
) {
  const ctx = await requireBffSession();
  if (ctx instanceof NextResponse) return ctx;

  const permission = resolveEntityPermission(params.entity, method);
  const denied = await requireSessionPermission(ctx.sessionId, permission);
  if (!permission || denied) {
    return denied ?? NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const path = `/entities/${params.entity}/${encodeURIComponent(params.id)}`;
  const body =
    method === "PUT" ? await request.text() : undefined;
  const upstream = await forwardJson(ctx.connection, path, {
    method,
    ...(body !== undefined ? { body } : {}),
  });

  const session = await loadSession(ctx.sessionId);
  await writeAuditLog({
    sessionId: ctx.sessionId,
    allianceId: session?.allianceId ?? undefined,
    hqUserId: session?.hqUserId ?? undefined,
    action: method === "GET" ? "bff.entity.read" : "bff.entity.write",
    resourceType: "entity",
    resourceName: params.entity,
    resourceId: params.id,
    metadata: { method },
  });

  return sanitizeUpstreamResponse(upstream);
}

export async function GET(request: Request, { params }: Props) {
  const resolved = await params;
  return handleById(request, resolved, "GET");
}

export async function PUT(request: Request, { params }: Props) {
  const resolved = await params;
  return handleById(request, resolved, "PUT");
}

export async function DELETE(request: Request, { params }: Props) {
  const resolved = await params;
  return handleById(request, resolved, "DELETE");
}