import { NextRequest, NextResponse } from "next/server";
import { PENDING_SCAN_COOKIE } from "@/lib/pending-scan";

// Destinazione dopo login o registrazione: se c'è una scansione in sospeso
// assegna il timbro, altrimenti porta all'area personale.
export async function GET(request: NextRequest) {
  const token = request.cookies.get(PENDING_SCAN_COOKIE)?.value;
  const location = token ? `/scan/go?token=${encodeURIComponent(token)}` : "/protected";

  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
  if (token) response.cookies.delete(PENDING_SCAN_COOKIE);
  return response;
}
