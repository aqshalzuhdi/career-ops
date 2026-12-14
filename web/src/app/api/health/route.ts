import { NextResponse } from "next/server";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { isU3Enabled } from "@/lib/u3-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let mysqlStatus: "ok" | "disabled" | "error" = "disabled";
  if (isMysqlEnabled()) {
    try {
      await getMysqlPool().query("SELECT 1");
      mysqlStatus = "ok";
    } catch {
      mysqlStatus = "error";
    }
  }

  const u3Status = isU3Enabled() ? "configured" : "disabled";
  const ok = mysqlStatus !== "error";

  return NextResponse.json(
    {
      ok,
      mysql: mysqlStatus,
      u3: u3Status,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 },
  );
}
