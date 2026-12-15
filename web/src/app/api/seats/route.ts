// GET /api/seats?table=ID: who sits where (public data, mirrored from the chain).
// POST /api/seats { tableId, tx? }: refresh the mirror from a confirmed seating receipt and the contract's views.
import { isHex } from "viem";

import { readSeats, syncSeats } from "@/server/seats";

export const dynamic = "force-dynamic";

const tableIdOf = (v: unknown): bigint | null => (typeof v === "string" && /^\d{1,20}$/.test(v) ? BigInt(v) : null);

export async function GET(req: Request): Promise<Response> {
  const id = tableIdOf(new URL(req.url).searchParams.get("table"));
  if (id === null) return Response.json({ error: "Bad table." }, { status: 400 });
  try {
    return Response.json(await readSeats(id));
  } catch {
    return Response.json({ error: "Seats are not available right now." }, { status: 503 });
  }
}

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { tableId?: unknown; tx?: unknown } | null;
  const id = tableIdOf(body?.tableId);
  const tx = typeof body?.tx === "string" && isHex(body.tx) && body.tx.length === 66 ? body.tx : null;
  if (id === null) return Response.json({ error: "Bad table." }, { status: 400 });
  try {
    await syncSeats(id, tx);
    return Response.json(await readSeats(id));
  } catch {
    return Response.json({ error: "Seats are not available right now." }, { status: 503 });
  }
}
