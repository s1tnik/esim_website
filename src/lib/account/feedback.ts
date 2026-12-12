import type {PrismaClient} from '@/generated/prisma/client';
import {z} from 'zod';
import {purchasedTariff} from '@/lib/fulfillment/presentation';
export const feedbackInput=z.object({rating:z.number().int().min(1).max(5),comment:z.string().trim().max(2000).refine(value=>!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))}).strict();
export class FeedbackError extends Error {constructor(readonly kind:'not_found'|'not_used'|'invalid'){super(kind);}}
export async function ownedFeedback(db:PrismaClient,userId:string,esimId:string) {
 const row=await db.esim.findFirst({where:{id:esimId,orderItem:{order:{userId}}},select:{activatedAt:true,expiresAt:true,usageMb:true,orderItem:{select:{refundedAt:true,order:{select:{paidAt:true,status:true}},feedback:{select:{rating:true,comment:true,updatedAt:true}}}}}});
 if(!row)throw new FeedbackError('not_found');
 return {eligible:!row.orderItem.refundedAt&&Boolean(row.orderItem.order.paidAt)&&!['CANCELED','REFUNDED'].includes(row.orderItem.order.status)&&Boolean(row.activatedAt)&&(Number(row.usageMb??0)>0||Boolean(row.expiresAt&&row.expiresAt<=new Date())),feedback:row.orderItem.feedback};
}
export async function saveFeedback(db:PrismaClient,userId:string,esimId:string,raw:unknown) {
 const input=feedbackInput.safeParse(raw);if(!input.success)throw new FeedbackError('invalid');
 return db.$transaction(async tx=>{
  const row=await tx.esim.findFirst({where:{id:esimId,orderItem:{order:{userId}}},select:{orderItemId:true,activatedAt:true,expiresAt:true,usageMb:true,orderItem:{select:{refundedAt:true,planName:true,durationDays:true,dataAllowanceMb:true,isDaily:true,tariffSnapshot:true,order:{select:{paidAt:true,status:true}}}}}});
  if(!row)throw new FeedbackError('not_found');
  if(row.orderItem.refundedAt||!row.orderItem.order.paidAt||['CANCELED','REFUNDED'].includes(row.orderItem.order.status)||!row.activatedAt||!(Number(row.usageMb??0)>0||row.expiresAt&&row.expiresAt<=new Date()))throw new FeedbackError('not_used');
  const tariff=purchasedTariff(row.orderItem.tariffSnapshot,{...row.orderItem,dataAllowanceMb:row.orderItem.dataAllowanceMb?.toString()??null});
  const data={...input.data,userId,tariffName:row.orderItem.planName,countryNames:tariff.coverages?.map(country=>country.name)??[]};
  return tx.feedback.upsert({where:{orderItemId:row.orderItemId},create:{...data,orderItemId:row.orderItemId},update:data,select:{rating:true,comment:true,updatedAt:true}});
 });
}
