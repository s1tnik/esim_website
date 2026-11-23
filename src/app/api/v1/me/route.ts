import { currentUser, jsonPrivate } from "@/lib/auth/http";
export async function GET() {
  try {
    const user = await currentUser();
    return user
      ? jsonPrivate({ user })
      : jsonPrivate({ code: "UNAUTHORIZED" }, 401);
  } catch {
    return jsonPrivate({ code: "SERVICE_UNAVAILABLE" }, 503);
  }
}
