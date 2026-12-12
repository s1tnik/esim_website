import {FeedbackForm} from '@/components/feedback-form';
import {SupportButton} from '@/components/site/support';
import { z } from 'zod';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { buyerAccess } from '@/lib/checkout/http';
import { ownedEsimRow } from '@/lib/fulfillment/access';
import { EsimPanel } from '@/components/esim-panel';
export const metadata = { title: 'Ваша eSIM', robots: { index: false, follow: false } };
export default async function EsimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { access } = await buyerAccess();
  const row=await ownedEsimRow(getDb(),access,id);if(!row)notFound();
  return <main className="shell py-10"><Link href="/account" className="text-sm underline">Мои eSIM</Link><h1 className="my-5 text-3xl font-semibold">Ваша eSIM</h1><EsimPanel id={id} /><div className="mt-6"><FeedbackForm esimId={id}/></div><SupportButton className="leto-button mt-5" orderId={row.orderItem.orderId} orderItemId={row.orderItemId}>Вопрос по этой eSIM</SupportButton></main>;
}
