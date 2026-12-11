import type {PrismaClient} from '@/generated/prisma/client';
import {claimJob,completeJob,retryJob} from '@/lib/fulfillment/queue';
export async function processSupportNotification(db:PrismaClient,send:(threadId:string)=>Promise<void>,onlyThreadId?:string){
  const job=await claimJob(db,'support.notify',onlyThreadId);if(!job)return false;
  try{const row=await db.supportThread.findUnique({where:{id:job.aggregateId},select:{id:true,status:true,purgeQueuedAt:true}});if(row&&row.status!=='CLOSED'&&!row.purgeQueuedAt)await send(row.id);await completeJob(db,job);}catch{await retryJob(db,job,'SUPPORT_NOTIFICATION_FAILED',60000);}return true;
}
