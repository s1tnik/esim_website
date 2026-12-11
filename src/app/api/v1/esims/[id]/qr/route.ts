import QRCode from 'qrcode';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { buyerAccess } from '@/lib/checkout/http';
import { jsonPrivate, privateHeaders } from '@/lib/auth/http';
import { ownedEsimRow, decryptProfile } from '@/lib/fulfillment/access';
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    const { access } = await buyerAccess();
    const row = await ownedEsimRow(getDb(), access, id);
    if (!row) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    const profile = decryptProfile(row);
    const svg = await QRCode.toString(profile.lpa, { type: 'svg', margin: 3, errorCorrectionLevel: 'M' });
    await getDb().auditLog.create({ data: { actorId: access.userId, action: 'esim.qr_viewed', entityType: 'Esim', entityId: row.id } });
    return new Response(svg, { headers: { ...privateHeaders, 'Content-Type': 'image/svg+xml', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  } catch { return jsonPrivate({ message: 'QR временно недоступен.' }, 503); }
}
