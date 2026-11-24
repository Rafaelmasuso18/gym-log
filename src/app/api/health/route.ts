import { json } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export function GET() {
  return json({
    ok: true,
    build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
    supabase: !!process.env.NEXT_PUBLIC_SUPABASE_URL,
  });
}
