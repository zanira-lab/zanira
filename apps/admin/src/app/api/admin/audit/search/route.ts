import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const body = await req.text();
  const upstream = process.env.API_BASE_URL ?? "http://localhost:4000";
  const res = await fetch(`${upstream}/api/admin/audit/search`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: req.headers.get("cookie") ?? "" },
    body,
    cache: "no-store",
  });
  const text = await res.text();
  return new NextResponse(text, { status: res.status, headers: { "content-type": "application/json" } });
}
