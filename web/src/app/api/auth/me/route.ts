import { NextResponse, type NextRequest } from "next/server";
import { authenticateCookie, isMultiUserEnabled, loadMasterConfig } from "@/lib/auth-rbac";

export async function GET(req: NextRequest) {
  const masterCfg = loadMasterConfig();
  if (!isMultiUserEnabled()) {
    return NextResponse.json({
      multiUser: false,
      allowRegistration: false,
      user: {
        username: "local",
        displayName: "Local User",
        role: "admin",
        roleName: "Administrator",
        permissions: ["*"],
      },
    });
  }

  const sid = req.cookies.get("cops_sid")?.value;
  const user = authenticateCookie(sid);
  if (!user) {
    return NextResponse.json(
      { multiUser: true, allowRegistration: masterCfg.allowRegistration, user: null },
      { status: 401 },
    );
  }

  return NextResponse.json({
    multiUser: true,
    allowRegistration: masterCfg.allowRegistration,
    user: {
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      roleName: user.roleName,
      permissions: user.permissions,
    },
  });
}
