import { open, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { hasSupportPending, SupportError } from './service';
const purgeRecord=z.object({id:z.uuid(),requestKeys:z.array(z.uuid()),closedAt:z.iso.datetime(),messageCount:z.number().int().nonnegative(),helpful:z.boolean()}).strict();
type PurgeRecord=z.infer<typeof purgeRecord>;
const lock = async(tx:Prisma.TransactionClient)=> { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('support-purge',0))`; };
// The ledger lives outside PostgreSQL backups. Replay it BEFORE making a restored DB accessible.
export async function replaySupportPurges(db:PrismaClient,file:string) {
  const info=await stat(file).catch(()=>null);
  if(!info){if(await db.supportThread.count()||await db.supportPurge.count())throw new SupportError('unavailable');await mkdir(path.dirname(file),{recursive:true,mode:0o700});const handle=await open(file,'a',0o600);await handle.sync();await handle.close();return;}
  if(info.size>64*1024*1024)throw new SupportError('unavailable');
  const lines=(await readFile(file,'utf8')).split('\n').filter(Boolean),records=lines.map(line=>purgeRecord.parse(JSON.parse(line)));
  await db.$transaction(async tx=>{await lock(tx);for(const row of records){await tx.supportThread.deleteMany({where:{id:row.id}});await tx.supportPurge.upsert({where:{id:row.id},create:{...row,closedAt:new Date(row.closedAt)},update:{}});}}, {timeout:30000});
}
export async function cleanupSupportThreads(db:PrismaClient,file:string,now=new Date()) {
  await replaySupportPurges(db,file);
  const candidates=await db.supportThread.findMany({where:{status:'CLOSED',retention:'NORMAL'},orderBy:{closedAt:'asc'},take:100,select:{id:true}});
  let count=0;
  for(const candidate of candidates){
    const record=await db.$transaction(async tx=>{await lock(tx);const ref=await tx.supportThread.findUnique({where:{id:candidate.id},select:{orderId:true}});if(!ref)return null;if(ref.orderId)await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${ref.orderId}::uuid FOR UPDATE`;await tx.$queryRaw`SELECT id FROM "SupportThread" WHERE id=${candidate.id}::uuid FOR UPDATE`;const row=await tx.supportThread.findUnique({where:{id:candidate.id},include:{actions:{select:{requestKey:true}},_count:{select:{messages:true}}}});if(!row||row.status!=='CLOSED'||row.retention!=='NORMAL'||!row.closedAt||await hasSupportPending(tx,row))return null;await tx.supportThread.update({where:{id:row.id},data:{purgeQueuedAt:now}});return {id:row.id,closedAt:row.closedAt.toISOString(),requestKeys:row.actions.map(a=>a.requestKey),messageCount:row._count.messages,helpful:row.helpful} satisfies PurgeRecord;});
    if(!record)continue;
    await db.$transaction(async tx=>{await lock(tx);if(await tx.supportPurge.count({where:{id:record.id}}))return;const handle=await open(file,'a',0o600);try{await handle.writeFile(JSON.stringify(record)+'\n');await handle.sync();}finally{await handle.close();}await tx.supportThread.deleteMany({where:{id:record.id}});await tx.supportPurge.create({data:{...record,closedAt:new Date(record.closedAt)}});count++;});
  }
  return count;
}
let readySignature='';
export async function prepareSupportPrivacy(db:PrismaClient) {
  const file=process.env.SUPPORT_PURGE_JOURNAL || (process.env.NODE_ENV==='production'?null:path.join(process.cwd(),'.local','support-purges.jsonl'));
  if(!file)throw new SupportError('unavailable');
  const info=await stat(file).catch(()=>null),signature=`${file}:${info?.mtimeMs}:${info?.size}`;
  if(info&&signature===readySignature)return;
  await replaySupportPurges(db,file);const updated=await stat(file);readySignature=`${file}:${updated.mtimeMs}:${updated.size}`;
}
