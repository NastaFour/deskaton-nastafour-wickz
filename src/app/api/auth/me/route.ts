/**
 * GET /api/auth/me — returns the authenticated family care state or an empty unauthenticated state.
 */
import { NextResponse } from "next/server";
import type { AccountStateResponse } from "@/public";
import { getSessionUserIdFromRequest } from "@/server/auth";
import { fileCareStore } from "@/server/care-store";
import { checkRateLimit } from "@/server/http-security";

const EMPTY_STATE: AccountStateResponse = {
  authenticated: false,
  user: null,
  plans: [],
  activePlanId: null,
  doseLogs: {},
  contingencyLog: {},
};

export async function GET(request: Request) {
  const limited = checkRateLimit(request, "account");
  if (limited) return limited;

  const userId = await getSessionUserIdFromRequest(request);
  if (!userId) {
    return NextResponse.json(EMPTY_STATE, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const state = await fileCareStore.getAccountState(userId);
    return NextResponse.json(state ?? EMPTY_STATE, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(EMPTY_STATE, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
